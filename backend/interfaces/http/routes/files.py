"""File browser, queue, copy/move routes.

Placement policy (hardlink-first, rename-or-fallback, the seed guard, the
queue trim) lives in `domain.policy.placement`; the filesystem orchestration
lives in `application.use_cases.place_file`. What remains here is HTTP: parse
the request, call, map the result.
"""

import asyncio
import logging
import os
import time
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel

import state
from config import find_service
from traces import host_path
from application import gateways
from application.gateways import (
    arr_command,
    arr_naming_config,
    arr_root_folders,
    fetch_all_movies_detailed,
)
from application.use_cases import destination_guard, library_rename, place_file
from application.use_cases.file_provenance import file_provenance
from import_service import post_move_import
from models import ActionRequest
from domain.naming import MEDIA_EXTENSIONS
from interfaces.http.deps import verify_api_key
from media_mixer import probe_file
from state import file_queue, queue_lock, http_session
import config

log = logging.getLogger("flow-controller")
router = APIRouter()


def _validate_path(path: str) -> str:
    """Valida que la ruta esté dentro de los volúmenes permitidos."""
    if not path:
        return ""
    normalized = host_path(path)
    resolved = os.path.realpath(normalized)
    # The configured roots, not a copy: a root added in Configuración has
    # to be the one this validator accepts.
    for root in config.ALLOWED_ROOTS:
        if resolved == root or resolved.startswith(root + "/"):
            return resolved
    raise HTTPException(status_code=403, detail=f"Ruta no permitida: {path}")


def _require_path(path: str) -> str:
    """`_validate_path` for mutations: an empty path must not reach the disk.

    `Path("")` is `.`, so an empty delete would rmtree the working directory.
    """
    if not path:
        raise HTTPException(status_code=400, detail="Ruta requerida")
    return _validate_path(path)


def _require_inside_root(path: str) -> str:
    """Like `_require_path`, but a whole allowed root is not touchable."""
    resolved = _require_path(path)
    if resolved in {os.path.realpath(r) for r in config.ALLOWED_ROOTS}:
        raise HTTPException(status_code=403, detail=f"No se puede modificar un volumen: {path}")
    return resolved


def _reject_into_itself(src: str, dst: str) -> None:
    """A folder cannot be copied or moved under itself: the tree recurses."""
    if dst.startswith(src.rstrip("/") + "/"):
        raise HTTPException(status_code=400, detail="El destino está dentro del origen")


def _file_entry(p: Path) -> dict:
    """Construye la información de un archivo/directorio."""
    stat = p.stat()
    is_dir = p.is_dir()
    return {
        "name": p.name,
        "path": str(p),
        "is_dir": is_dir,
        # `naming.MEDIA_EXTENSIONS` is the repo's single definition of "this
        # file is a video" (promoted public in #128 so a second list cannot
        # drift): a `.srt`/`.nfo` sitting in path_4k must not read as "we
        # have the 4K copy" — the Dune false positive. A directory is never a
        # video: the nested layout is proved by `is_dir` alone.
        "is_video": (not is_dir) and p.suffix.lower() in MEDIA_EXTENSIONS,
        "size": 0 if is_dir else stat.st_size,
        "modified": int(stat.st_mtime),
    }


# ── File Manager ──────────────────────────────────────────────────────────────

#: Why the library label is per-service: the picker offers Radarr's movies and
#: Sonarr's series side by side, and "Biblioteca" alone would not say WHICH
#: library an option points at.
LIBRARY_LABELS = {
    "radarr": "Biblioteca (películas) · 1080 y por debajo",
    "sonarr": "Biblioteca (series) · 1080 y por debajo",
}


@router.get("/api/files/roots")
async def file_roots(_key: str = Depends(verify_api_key)):
    """Raíces del explorador: navegación, bibliotecas de los arrs y destinos.

    Three kinds of root, each labelled: the allowed mounts to navigate, every
    configured arr's library, and the quality folders (4K / 3D). A path is
    offered only when it exists on disk, and no path is ever listed twice.

    **Order is behaviour**: the dual pane defaults to `roots[0]`/`roots[1]`,
    so the mounts have to stay first. The quality folders are skipped in the
    navigation pass on purpose — `config.rebuild()` puts them INSIDE
    `ALLOWED_ROOTS` (the copy engine must be allowed to write there), and
    without the exclusion they would render as plain navigation and their
    destination entry would be deduplicated away.

    The configured arrs are asked in parallel: two dead arrs cost one
    `REQUEST_TIMEOUT`, not two. `detail` names every configured arr that
    answered with no root folders — `arr_root_folders` returns `[]` both when
    the arr is unreachable and when it genuinely has none, and claiming success
    with a short list would be the same lie `calendar_destinations` refuses to
    tell. No arr configured at all means nothing failed: `detail` stays empty.
    """
    arrs = [s for s in config.SERVICES if s.get("kind") == "arr" and s.get("configured")]
    libraries: list[tuple[str, str, list[str]]] = []  # (key, label, root folders)
    failed: list[str] = []
    if arrs:
        async with http_session() as session:
            results = await asyncio.gather(*(arr_root_folders(session, s) for s in arrs))
        for service, paths in zip(arrs, results):
            key = service["key"]
            if not paths:
                failed.append(key)
                continue
            label = LIBRARY_LABELS.get(key, f"Biblioteca ({key}) · 1080 y por debajo")
            libraries.append((key, label, paths))

    # Claimed by the destination passes below, so navigation never lists them.
    destinations = {p for p in (config.PATH_4K, config.PATH_3D) if p}
    for _, _, paths in libraries:
        destinations.update(paths)

    roots: list[dict] = []
    seen: set[str] = set()

    def _add(path: str, entry: dict) -> None:
        """Append `path` once, and only while it exists on disk."""
        if not path or path in seen or not os.path.isdir(path):
            return
        seen.add(path)
        roots.append({**entry, "path": path})

    # Navigation first — the two mounts the panes start from.
    for root in config.ALLOWED_ROOTS:
        if root in destinations:
            continue
        name = os.path.basename(root) or root
        _add(root, {"name": name, "label": name, "role": "navigation"})

    for key, label, paths in libraries:
        for path in paths:
            _add(path, {
                "name": os.path.basename(path.rstrip("/")) or path,
                "role": "library",
                "service": key,
                "label": label,
            })

    for path, entry in (
        (config.PATH_4K, {"role": "4k", "label": "4K · 2160p"}),
        (config.PATH_3D, {"role": "3d", "label": "3D"}),
    ):
        _add(path, {"name": os.path.basename(path.rstrip("/")) or path, **entry})

    detail = ""
    if failed:
        detail = "; ".join(f"{key} no devolvió carpetas raíz" for key in failed)
        detail += "; se muestran solo los destinos disponibles."

    return {"roots": roots, "detail": detail}


@router.get("/api/files/browse")
async def file_browse(path: str = "/", _key: str = Depends(verify_api_key)):
    """Lista el contenido de un directorio."""
    target = _validate_path(path)
    if not os.path.isdir(target):
        return {"ok": False, "error": "No es un directorio", "items": [], "path": target}
    try:
        entries = sorted(Path(target).iterdir(), key=lambda p: (not p.is_dir(), p.name.lower()))
        items = [_file_entry(p) for p in entries]
        return {"ok": True, "items": items, "path": target}
    except PermissionError:
        return {"ok": False, "error": "Sin permisos de lectura", "items": [], "path": target}


@router.get("/api/files/retention")
async def file_retention(path: str = "/", _key: str = Depends(verify_api_key)):
    """How long each file in `path` has been here, and is it past the window.

    **Marking only — this endpoint never deletes anything.** Deletion is the
    maintainer's decision, taken behind an explicit irreversible-data warning
    in the UI; a read endpoint that also cleaned up would take that decision
    by itself.

    The clock is persisted the first time a file is observed and never
    refreshed: recomputing it per sweep would mean nothing ever expires. Rows
    whose file has disappeared are pruned here so the table tracks the disk.

    **Provenance (F-07) rides on the same rows**: each file says where it
    came from — `cola · importando`, `histórico`, `lo pedimos nosotros` — via
    `application.use_cases.file_provenance`, which crosses the arr queue, the
    arr history and our own-grab registry behind a shared TTL. Display-only:
    the answer may be seconds stale and degrades to `null` (no chip) when a
    source is unreachable; it never blocks the listing and never claims what
    it could not prove. The file-list flow already joins these rows by path
    in the frontend, so a parallel endpoint would double the round trip to
    answer a question this one is already asked.
    """
    target = _validate_path(path)
    if not os.path.isdir(target):
        return {"ok": False, "detail": f"No es un directorio: {target}",
                "path": target, "days": config.RETENTION_AMULE_DAYS, "files": []}

    entries = sorted(
        (e for e in Path(target).iterdir() if e.is_file()),
        key=lambda p: p.name.lower(),
    )
    full = [str(e) for e in entries]
    seen = await asyncio.to_thread(gateways.history.remember_downloads, full)
    await asyncio.to_thread(gateways.history.prune_downloads, target, set(full))

    # One provenance answer per name, from the three sources behind the one
    # seam. Empty directory → the service short-circuits without a single
    # outbound call; a dead arr degrades its chips to null inside the seam.
    provenance: dict[str, dict] = {}
    if entries:
        async with http_session() as session:
            provenance = await file_provenance(
                (entry.name for entry in entries),
                session=session,
                services=config.configured_services("arr"),
                # Resolved per request off the gateway module (the disk_report
                # pattern): a test can re-stub the source without patching a
                # name this module bound at import.
                queue_loader=gateways.fetch_arr_queue,
                history_loader=gateways.fetch_arr_grabbed,
                own_loader=gateways.list_own_grabs,
            )

    now = time.time()
    days = config.RETENTION_AMULE_DAYS
    files = []
    for entry in entries:
        # Explicit nulls for the unclaimed: the key is always present, the
        # chip renders only when a source actually named the file.
        claim = provenance.get(entry.name) or {
            "provenance": None,
            "provenance_label": None,
        }
        first = seen.get(str(entry))
        if first is None:
            # The store is unavailable: report the file without an age rather
            # than inventing one — a made-up age could justify a deletion.
            files.append({"name": entry.name, "first_seen_at": None,
                          "age_days": None, "expired": False, **claim})
            continue
        age_days = max(0.0, (now - first) / 86400.0)
        files.append({
            "name": entry.name,
            "first_seen_at": first,
            "age_days": round(age_days, 2),
            "expired": age_days >= days,
            **claim,
        })

    return {"ok": True, "path": target, "days": days, "files": files}


@router.post("/api/files/mkdir")
async def file_mkdir(req: ActionRequest, _key: str = Depends(verify_api_key)):
    """Crea un directorio."""
    target = _validate_path(req.remote_path or "")
    try:
        Path(target).mkdir(parents=True, exist_ok=True)
        return {"ok": True, "detail": f"Directorio creado: {target}"}
    except Exception as exc:
        return {"ok": False, "detail": f"{type(exc).__name__}: {exc}"}
    finally:
        # A new folder entry can itself light a chip (the copy-name rule).
        invalidate = getattr(gateways.history, "invalidate_movie_classes_for", None)
        if invalidate is not None:
            invalidate(target)


@router.post("/api/files/rename")
async def file_rename(req: ActionRequest, _key: str = Depends(verify_api_key)):
    """Renombra un archivo o directorio."""
    src = _require_inside_root(req.remote_path or "")
    dst = _require_path(req.local_path or "")
    blocked = place_file.seed_block_reason(src, config.FOLDER_DOWNLOAD_TORRENT, "renombrar")
    if blocked:
        return {"ok": False, "detail": blocked}
    return await asyncio.to_thread(place_file.rename_path, src, dst)


class RenameRequest(BaseModel):
    """A rename the dialog confirmed: where the file goes, and what it is called.

    The sidecars are absent on purpose: the route re-reads the folder, so the
    client cannot name the files that travel with the video. `origin` says who
    asked — the batch page or a hand-picked file — and `movie_id` is the movie
    the operator chose when the filename alone could not identify it.
    """

    remote_path: str = ""
    folder: str = ""
    name: str = ""
    origin: str = "lote"
    movie_id: int = 0


def _quality_roots() -> list[str]:
    """The roots a library rename may touch: the 4K and 3D destinations."""
    return [p for p in (config.PATH_4K, config.PATH_3D) if p]


def _folder_names(directory: str) -> list[str]:
    """The names in `directory`, or [] — a listing that cannot be read proposes nothing."""
    try:
        return sorted(os.listdir(directory))
    except OSError:
        return []


@router.get("/api/files/rename-candidates")
async def file_rename_candidates(_key: str = Depends(verify_api_key)):
    """Every 4K/3D copy that does not follow Radarr's template yet. Writes nothing."""
    roots = _quality_roots()
    if not roots:
        return {
            "ok": True,
            "items": [],
            "scanned": 0,
            "detail": "No hay raíces 4K/3D configuradas",
        }

    movies, naming_cfg = await _radarr_catalog()

    # S6: without Radarr there is no identity to propose — say so instead of
    # listing every file with a guessed name.
    if not movies:
        return {
            "ok": True,
            "items": [],
            "scanned": 0,
            "detail": (
                "Radarr no está configurado o su catálogo está vacío: sin identificar "
                "las películas no se propone ningún nombre"
            ),
        }

    return await asyncio.to_thread(
        library_rename.candidates,
        roots=roots,
        movies=movies,
        naming_cfg=naming_cfg or {},
        probe=probe_file,
    )


async def _radarr_catalog() -> tuple[list[dict], dict]:
    """Every movie Radarr knows, plus its naming config. Empty without a service."""
    service = find_service("radarr", "arr")
    if not service:
        return [], {}
    async with http_session() as session:
        page, naming_cfg = await asyncio.gather(
            fetch_all_movies_detailed(session, service, page_size=0),
            arr_naming_config(session, service),
        )
    return [m for m in (page.get("items") or []) if isinstance(m, dict)], naming_cfg or {}


@router.get("/api/files/rename-movies")
async def file_rename_movies(q: str = "", _key: str = Depends(verify_api_key)):
    """The catalog rows the rename dialog can offer when auto-match fails."""
    movies, _cfg = await _radarr_catalog()
    return {"ok": True, "items": library_rename.search_movies(q, movies), "detail": ""}


@router.get("/api/files/rename-preview")
async def file_rename_preview(
    remote_path: str = "", movie_id: int = 0, _key: str = Depends(verify_api_key)
):
    """What the rename dialog should prefill for a 4K/3D copy. Writes nothing.

    `movie_id` carries the movie the user picked by hand, for the copies the
    filename alone cannot identify.
    """
    src = _validate_path(remote_path)
    roots = _quality_roots()
    if not src:
        return {"ok": False, "detail": "Ruta no válida"}
    # Un fichero del catálogo vive dentro de la carpeta de su película, no de las
    # raíces 4K/3D. Se puede renombrar a mano, pero sólo sabiendo QUÉ película
    # es: sin eso no hay nombre que proponer ni a quién avisar después.
    outside = bool(roots) and not library_rename.in_root(src, roots)

    movies, naming_cfg = await _radarr_catalog()
    chosen = None
    if movie_id:
        chosen = library_rename.find_movie(movie_id, movies)
        if chosen is None:
            return {"ok": False, "detail": "Esa película no está en el catálogo de Radarr"}

    siblings = await asyncio.to_thread(_folder_names, os.path.dirname(src))
    body = await asyncio.to_thread(
        library_rename.proposal,
        video_path=src,
        movies=movies,
        naming_cfg=naming_cfg,
        siblings=siblings,
        roots=roots,
        chosen_movie=chosen,
        # One file, on demand: the dialog can afford the probe the list cannot.
        probe=probe_file,
    )
    if outside and body.get("ok") and body.get("movie") is None:
        return {
            "ok": False,
            "detail": (
                "Este fichero está fuera de las raíces 4K/3D y no se pudo identificar su "
                "película: elige la película para poder proponer un nombre"
            ),
        }
    if body.get("ok"):
        body["outside_roots"] = outside
    return body


@router.post("/api/files/rename-apply")
async def file_rename_apply(req: RenameRequest, _key: str = Depends(verify_api_key)):
    """Apply a confirmed rename: the video and its sidecars, or nothing.

    The sidecars are re-read from disk instead of trusted from the request, so a
    client can never name the files that move with it.
    """
    src = _validate_path(req.remote_path or "")
    roots = _quality_roots()
    if not src:
        return {"ok": False, "detail": "Ruta no válida"}
    # Fuera de las raíces 4K/3D hace falta la película: es la prueba de que
    # sabemos de quién es el fichero y a quién hay que avisar del nombre nuevo.
    require_root = not req.movie_id
    if require_root and not library_rename.in_root(src, roots):
        return {"ok": False, "detail": "Solo se renombran las copias de las raíces 4K/3D"}

    siblings = await asyncio.to_thread(_folder_names, os.path.dirname(src))
    result = await asyncio.to_thread(
        library_rename.apply_rename,
        require_root=require_root,
        video_path=src,
        folder=req.folder or "",
        stem=req.name or "",
        siblings=siblings,
        roots=roots,
        blocked=lambda path, verb: place_file.seed_block_reason(
            path, config.FOLDER_DOWNLOAD_TORRENT, verb
        ),
    )
    for moved in result.get("moved") or []:
        log.info("rename-apply %s -> %s", moved["from"], moved["to"])
        # The log records the VIDEO, not each sidecar: the row answers "what did
        # this copy become", and a subtitle is not a copy.
        if os.path.basename(moved["from"]) == os.path.basename(src):
            await asyncio.to_thread(
                gateways.history.record_rename,
                moved["from"],
                moved["to"],
                movie_id=req.movie_id or None,
                origin=req.origin or "lote",
            )
    if result.get("ok") and req.movie_id:
        # Radarr conoce el fichero por su ruta: renombrarlo sin esto lo deja
        # huérfano y la película «sin archivo» hasta el próximo escaneo (S5).
        result["rescan"] = await _rescan_movie(req.movie_id)
    return result


async def _rescan_movie(movie_id: int) -> dict:
    """Pide a Radarr que vuelva a mirar esa película. Nunca lanza."""
    service = find_service("radarr", "arr")
    if not service:
        return {
            "ok": False,
            "detail": "Radarr no está configurado: el fichero se renombró, pero no se le avisó",
        }
    async with http_session() as session:
        answer = await arr_command(
            session, service, {"name": "RescanMovie", "movieIds": [int(movie_id)]}
        )
    return {
        "ok": bool(answer.get("ok")),
        "detail": str(answer.get("detail") or ""),
    }


@router.get("/api/files/renames")
async def file_renames(limit: int = 200, _key: str = Depends(verify_api_key)):
    """Lo que cada renombrado convirtió el fichero, el más reciente primero.

    Sin filas, la lista de candidatos no distingue "se renombró" de "nunca
    estuvo": el candidato desaparece de esa pantalla en cuanto cumple la
    plantilla.
    """
    items = await asyncio.to_thread(gateways.history.recent_renames, max(1, min(limit, 1000)))
    return {"ok": True, "items": items}


@router.post("/api/files/delete")
async def file_delete(req: ActionRequest, _key: str = Depends(verify_api_key)):
    """Elimina un archivo o directorio."""
    target = _require_inside_root(req.remote_path or "")
    return await asyncio.to_thread(place_file.delete_path, target)


@router.post("/api/files/copy")
async def file_copy(req: ActionRequest, _key: str = Depends(verify_api_key)):
    """Copia un archivo o directorio."""
    src = _require_path(req.remote_path or "")
    dst = _require_path(req.local_path or "")
    _reject_into_itself(src, dst)
    return await asyncio.to_thread(place_file.copy_path, src, dst)


# ── Copy + Queue ──────────────────────────────────────────────────────────────


async def _ensure_consumer() -> None:
    """Arranca el consumidor de la cola solo si no hay uno vivo.

    Sin esto, cada POST lanzaba un consumidor nuevo: al elegir, cada uno tomaba
    una operación distinta (la pone en `running` bajo el lock) y las copiaban
    **a la vez**, contradiciendo el propio docstring de `_consume_queue`.

    Dos señales en lugar de una, ambas bajo `queue_lock`:
    - `consumer_active` despejado *dentro* del lock por el propio consumidor →
      un POST que llega justo cuando la cola se vacía no se pierde.
    - `task.done()` → un consumidor que murió sin despejar la bandera (o una
      bandera huérfana sin tarea) no deja la cola bloqueada para siempre.
    """
    async with queue_lock:
        task = state.queue_consumer_task
        if state.consumer_active and task is not None and not task.done():
            return
        state.consumer_active = True
        # Hold a reference on the shared state object: an unreferenced asyncio
        # task may be garbage-collected mid-execution, silently aborting the
        # queue.
        state.queue_consumer_task = asyncio.create_task(_consume_queue())


async def _consume_queue():
    """Ejecuta operaciones de la cola secuencialmente."""
    while True:
        async with queue_lock:
            pending = [op for op in file_queue if op["status"] == "pending"]
            if not pending:
                # Cleared under the lock on purpose: a POST holding the same
                # lock either appends before we look (we see it) or after we
                # release (it sees the flag already down and starts us again).
                state.consumer_active = False
                return
            op = pending[0]
            op["status"] = "running"
            op["started_at"] = time.time()
            op["progress"] = 0
            op["copied_bytes"] = 0
            op["total_bytes"] = 0
            op["files_done"] = 0
            op["files_total"] = 0

        await asyncio.to_thread(gateways.history.record_operation, op)

        try:
            src = op["src"]
            dst = op["dst"]
            if op["type"] == "copy":
                await asyncio.to_thread(place_file.place_path, src, dst, op)
            else:
                await asyncio.to_thread(place_file.move_path, src, dst, op)
            async with queue_lock:
                if op.get("cancelled"):
                    op["status"] = "cancelled"
                    op["detail"] = "Cancelado por el usuario"
                else:
                    op["status"] = "done"
                    op["progress"] = 100
                    op["detail"] = f"Completado: {Path(src).name}"

            await asyncio.to_thread(gateways.history.record_operation, op)

            # Post-move import: tell Radarr/Sonarr to import the moved file
            if not op.get("cancelled") and op.get("arr_source"):
                service = find_service(op["arr_source"], "arr")
                if service:
                    async with queue_lock:
                        op["import_status"] = "importing"
                    try:
                        async with http_session() as session:
                            movie_id = int(op["movie_id"]) if op.get("movie_id") else None
                            series_id = int(op.get("series_id") or op.get("movie_id")) if (op.get("series_id") or (service["key"] == "sonarr" and op.get("movie_id"))) else None
                            res = await post_move_import(
                                session,
                                service,
                                dst,
                                movie_id=movie_id,
                                series_id=series_id,
                            )
                            imported = res.get("imported", False)
                            verb = "Copiado" if op["type"] == "copy" else "Movido"
                            async with queue_lock:
                                op["import_status"] = "imported" if imported else "import_failed"
                                op["detail"] = (
                                    f"Completado + importado: {Path(src).name}"
                                    if imported
                                    else f"{verb} (import pendiente): {Path(src).name}"
                                )
                            await asyncio.to_thread(gateways.history.record_operation, op)
                    except Exception as exc:
                        log.error("Import failed: %s", exc)
                        async with queue_lock:
                            op["import_status"] = "import_failed"
        except InterruptedError:
            async with queue_lock:
                op["status"] = "cancelled"
                op["detail"] = "Cancelado por el usuario"
        except Exception as exc:
            async with queue_lock:
                op["status"] = "failed"
                op["detail"] = f"{type(exc).__name__}: {exc}"
            await asyncio.to_thread(gateways.history.record_operation, op)


async def _misfit(src: str, dst: str) -> dict | None:
    """Why the file does not fit the folder it is going to; only a 4K folder can be suggested."""
    return await destination_guard.check(
        src, os.path.dirname(dst), path_4k=host_path(config.PATH_4K),
        path_3d=host_path(config.PATH_3D), probe=probe_file,
    )


@router.get("/api/files/main-video")
async def file_main_video(path: str = "", _key: str = Depends(verify_api_key)):
    """The video a copied file or folder is about: itself, or its biggest video."""
    src = _require_path(path)
    video = await asyncio.to_thread(destination_guard.main_video, Path(src))
    if video is None:
        return {"ok": False, "detail": "No hay ningún vídeo en esa ruta"}
    return {"ok": True, "path": str(video), "size": video.stat().st_size}


@router.post("/api/files/queue/add")
async def queue_add(req: ActionRequest, _key: str = Depends(verify_api_key)):
    """Agrega una operación de copy/move a la cola."""
    op_type = req.source  # "copy" o "move"
    if op_type not in ("copy", "move"):
        return {"ok": False, "detail": "source debe ser 'copy' o 'move'"}
    src = _validate_path(req.remote_path or "")
    dst = _validate_path(req.local_path or "")
    if not src or not dst:
        return {"ok": False, "detail": "Se requieren remote_path y local_path"}
    if op_type == "move":
        _require_inside_root(src)
    _reject_into_itself(src, dst)
    if op_type == "move":
        blocked = place_file.seed_block_reason(src, config.FOLDER_DOWNLOAD_TORRENT, "mover")
        if blocked:
            return {"ok": False, "detail": blocked}
    # Arr flows (`host`) have no confirmation step, so only the explorer is judged.
    if not req.host and (found := await _misfit(src, dst)):
        return {"ok": False, "needs_confirmation": True, "mismatch": found}

    op = {
        "id": str(int(time.time() * 1000)),
        "type": op_type,
        "src": src,
        "dst": dst,
        "name": Path(src).name,
        "status": "pending",
        "created_at": time.time(),
        "started_at": None,
        "detail": None,
        "progress": 0,
        "copied_bytes": 0,
        "total_bytes": 0,
        "files_done": 0,
        "files_total": 0,
        "cancelled": False,
        "arr_source": req.host or "",
        "movie_id": (req.ids or {}).get("movie_id"),
        "series_id": (req.ids or {}).get("series_id"),
    }
    async with queue_lock:
        file_queue.append(op)
        place_file.trim_queue(file_queue)

    # Durable from the moment it is accepted, so a restart still shows it.
    await asyncio.to_thread(gateways.history.record_operation, op)

    await _ensure_consumer()

    return {"ok": True, "detail": f"Agregado a la cola: {op['name']}", "op": op}


@router.get("/api/files/queue/status")
async def queue_status(_key: str = Depends(verify_api_key)):
    """Estado actual de la cola de operaciones."""
    async with queue_lock:
        ops = [
            {
                "id": o["id"],
                "type": o["type"],
                "name": o["name"],
                "src": o["src"],
                "dst": o["dst"],
                "status": o["status"],
                "detail": o["detail"],
                "progress": o.get("progress", 0),
                "copied_bytes": o.get("copied_bytes", 0),
                "total_bytes": o.get("total_bytes", 0),
                "files_done": o.get("files_done", 0),
                "files_total": o.get("files_total", 0),
                "import_status": o.get("import_status", ""),
            }
            for o in file_queue
            if o["status"] in ("pending", "running")
        ]
        completed = [
            {
                "id": o["id"],
                "type": o["type"],
                "name": o["name"],
                "status": o["status"],
                "detail": o["detail"],
                "progress": o.get("progress", 0),
                "import_status": o.get("import_status", ""),
            }
            for o in file_queue
            if o["status"] in ("done", "failed", "cancelled")
        ]

    # Prefer the durable record so history survives a restart; fall back to the
    # in-memory list if the database is unavailable.
    durable = await asyncio.to_thread(gateways.history.recent_operations, 10)
    if durable:
        completed = [
            {
                "id": row["id"],
                "type": row["type"],
                "name": row["name"],
                "status": row["status"],
                "detail": row["detail"],
                "progress": 100 if row["status"] == "done" else 0,
                "import_status": row["import_status"] or "",
            }
            for row in durable
        ]

    return {"queue": ops, "completed": completed[-10:], "running": False}


@router.post("/api/files/queue/cancel/{op_id}")
async def queue_cancel(op_id: str, _key: str = Depends(verify_api_key)):
    """Cancela una operación en la cola."""
    async with queue_lock:
        for op in file_queue:
            if op["id"] == op_id:
                if op["status"] == "pending":
                    op["status"] = "cancelled"
                    op["detail"] = "Cancelado por el usuario"
                    await asyncio.to_thread(gateways.history.record_operation, op)
                    return {"ok": True, "detail": "Operación cancelada"}
                elif op["status"] == "running":
                    op["cancelled"] = True
                    return {"ok": True, "detail": "Cancelación en progreso..."}
                else:
                    return {"ok": False, "detail": f"Operación en estado: {op['status']}"}
    return {"ok": False, "detail": "Operación no encontrada"}


@router.post("/api/files/queue/complete/{op_id}")
async def queue_complete(op_id: str, _key: str = Depends(verify_api_key)):
    """T1/S3 — marca manualmente como completada una operación bloqueada.

    Override humano para ops que ya terminaron por detrás pero siguen
    `pending`/`running` en la UI (consumidor muerto, reinicio que deja la fila
    SQLite atascada, import nunca re-comprobado). Igual contrato que cancel:
    200 siempre con `{ok, detail}`; solo estados activos aceptan el cambio, y
    la escritura toca AMBAS fuentes: el `file_queue` en memoria y su fila
    durable (si existe) vía `record_operation`, que rellena `finished_at`.
    """
    async with queue_lock:
        for op in file_queue:
            if op["id"] == op_id:
                if op["status"] not in ("pending", "running"):
                    return {"ok": False, "detail": f"Operación en estado: {op['status']}"}
                op["status"] = "done"
                op["detail"] = "Completada manualmente"
                op["progress"] = 100
                await asyncio.to_thread(gateways.history.record_operation, op)
                return {"ok": True, "detail": "Operación marcada como completada"}

    # Not in memory: a restart wipes the queue but the SQLite row survives,
    # and /status keeps surfacing it through recent_operations (no filter).
    row = await asyncio.to_thread(gateways.history.get_operation, op_id)
    if row is None:
        return {"ok": False, "detail": "Operación no encontrada"}
    if row["status"] not in ("pending", "running"):
        return {"ok": False, "detail": f"Operación en estado: {row['status']}"}
    row["status"] = "done"
    row["detail"] = "Completada manualmente"
    await asyncio.to_thread(gateways.history.record_operation, row)
    return {"ok": True, "detail": "Operación marcada como completada"}
