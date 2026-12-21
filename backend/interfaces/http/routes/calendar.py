"""Calendar routes — upcoming episodes and movies."""

import asyncio
import logging
import time
from collections import Counter
from datetime import date, timedelta
from functools import partial

import aiohttp
from fastapi import APIRouter, Depends, HTTPException

from config import ALLOWED_ROOTS, destination_for_quality, find_service, path_is_allowed, service_unavailable_reason
from application import gateways
from application.gateways import direct_link_identity, record_own_grab
from application.use_cases.disk_report import disk_report
from application.gateways import (
    fetch_radarr_calendar,
    fetch_sonarr_calendar,
    arr_search_movie,
    arr_search_episode,
    arr_episode_metadata,
    arr_add_movie,
    arr_add_series,
    arr_indexers,
    arr_root_folders,
    arr_movie_lookup,
    arr_series_lookup,
    arr_movie_exists,
    arr_series_exists,
)
from application.use_cases.grab_release import category_for, grab_tasks, start_grab
from application.use_cases.release_search import release_tasks, start_release_search
from domain.release_tokens import languages_from_title, quality_from_title
from models import (
    CalendarSearchRequest,
    CalendarAddRequest,
    CalendarReleasesRequest,
    CalendarGrabRequest,
    CalendarGrabBatchRequest,
)
from interfaces.http.deps import verify_api_key
from interfaces.http.route_helpers import attach_grabbed_at
from interfaces.http.routes.indexers import (
    dispatch_direct,
    search_sources,
    selected_indexer_ids,
    selected_sources,
)
from state import http_session

log = logging.getLogger("flow-controller")
router = APIRouter()


@router.get("/api/calendar")
async def get_calendar(start: str = "", end: str = "", _key: str = Depends(verify_api_key)):
    """Calendario de próximos episodios y películas."""
    if not start:
        start = date.today().isoformat()
    if not end:
        end = (date.today() + timedelta(days=30)).isoformat()

    radarr = find_service("radarr", "arr")
    sonarr = find_service("sonarr", "arr")

    all_items = []
    async with http_session() as session:
        tasks = []
        if radarr:
            tasks.append(fetch_radarr_calendar(session, radarr, start, end))
        if sonarr:
            tasks.append(fetch_sonarr_calendar(session, sonarr, start, end))
        if tasks:
            results = await asyncio.gather(*tasks)
            for r in results:
                all_items.extend(r)

    all_items.sort(key=lambda x: x.get("date") or "9999")
    # Each item carries its own `source` and `type`, so the shared helper reads
    # the mark key from the item instead of being told which one it is.
    return await attach_grabbed_at({"items": all_items, "start": start, "end": end})


@router.post("/api/calendar/search")
async def calendar_search(req: CalendarSearchRequest, _key: str = Depends(verify_api_key)):
    """Busca contenido en los indexadores de Radarr/Sonarr."""
    service = find_service(req.source, "arr")
    if not service:
        return {"ok": False, "detail": service_unavailable_reason(req.source)}

    async with http_session() as session:
        if req.type == "movie":
            result = await arr_search_movie(session, service, req.id)
        elif req.type == "episode":
            result = await arr_search_episode(session, service, req.id)
        else:
            return {"ok": False, "detail": f"Tipo desconocido: {req.type}"}

    return {"ok": result.get("ok", False), "detail": result.get("detail", "")}


@router.post("/api/calendar/add")
async def calendar_add(req: CalendarAddRequest, _key: str = Depends(verify_api_key)):
    """Agrega una película/serie a Radarr/Sonarr y lanza búsqueda."""
    service = find_service(req.source, "arr")
    if not service:
        return {"ok": False, "id": None, "detail": f"Servicio desconocido: {req.source}"}

    try:
        async with http_session() as session:
            root_folders = await arr_root_folders(session, service)
            root_path = root_folders[0] if root_folders else ""

            if not root_path:
                return {"ok": False, "id": None, "detail": "No hay carpetas raíz configuradas en Radarr/Sonarr. Configúralas en Settings > Media Management."}

            if req.type == "movie":
                lookup = await arr_movie_lookup(session, service, req.title)
                tmdb_id = lookup.get("tmdbId", 0)
                if not tmdb_id:
                    return {"ok": False, "id": None, "detail": f"No se encontró '{req.title}' en Radarr. Verifica el título."}

                existing_id = await arr_movie_exists(session, service, tmdb_id)
                if existing_id:
                    await arr_search_movie(session, service, existing_id)
                    return {
                        "ok": True,
                        "id": existing_id,
                        "detail": "Película ya está en Radarr. Búsqueda lanzada.",
                    }

                movie_payload = {
                    "title": lookup.get("title") or req.title,
                    "tmdbId": tmdb_id,
                    "year": lookup.get("year") or req.year or 0,
                    "qualityProfileId": lookup.get("qualityProfileId", 1),
                    "rootFolderPath": root_path,
                    "monitored": True,
                }
                add_result = await arr_add_movie(session, service, movie_payload)
                if add_result.get("ok") and add_result.get("id"):
                    await arr_search_movie(session, service, add_result["id"])
                    return {
                        "ok": True,
                        "id": add_result["id"],
                        "detail": "Película agregada y búsqueda lanzada",
                    }
                return {"ok": False, "id": None, "detail": add_result.get("detail", "Error desconocido")}

            elif req.type == "episode":
                lookup = await arr_series_lookup(session, service, req.title)
                tvdb_id = lookup.get("tvdbId", 0)
                if not tvdb_id:
                    return {"ok": False, "id": None, "detail": f"No se encontró '{req.title}' en Sonarr. Verifica el título."}

                existing_id = await arr_series_exists(session, service, tvdb_id)
                if existing_id:
                    return {
                        "ok": True,
                        "id": existing_id,
                        "detail": "Serie ya está en Sonarr. Puedes buscar releases directamente.",
                    }

                series_payload = {
                    "title": lookup.get("title") or req.title,
                    "tvdbId": tvdb_id,
                    "year": lookup.get("year") or req.year or 0,
                    "qualityProfileId": lookup.get("qualityProfileId", 1),
                    "rootFolderPath": root_path,
                    "monitored": True,
                    "seasonFolder": lookup.get("seasonFolder", True),
                }
                add_result = await arr_add_series(session, service, series_payload)
                if add_result.get("ok") and add_result.get("id"):
                    return {
                        "ok": True,
                        "id": add_result["id"],
                        "detail": "Serie agregada a Sonarr",
                    }
                return {"ok": False, "id": None, "detail": add_result.get("detail", "Error desconocido")}

            else:
                return {"ok": False, "id": None, "detail": f"Tipo desconocido: {req.type}"}
    except Exception as exc:
        log.exception("calendar_add error: %s", exc)
        return {"ok": False, "id": None, "detail": f"Error interno: {exc}"}


# The indexers are a small, very stable list, and it is asked for on every modal
# open. 300s is long
# enough that a list already fetched for Radarr is not fetched again a few
# minutes later — the point of the bug — and short enough that adding an indexer
# shows up without restarting anything. Failures are never cached: that would
# keep the modal broken for the whole TTL.
_INDEXERS_TTL = 300.0
_indexers_cache: dict[str, tuple[float, list[dict]]] = {}


async def _indexers_for(source: str) -> dict:
    """Indexadores de una fuente, cached per source, with the failure preserved."""
    cached = _indexers_cache.get(source)
    if cached and time.time() - cached[0] < _INDEXERS_TTL:
        return {"indexers": cached[1]}

    service = find_service(source, "arr")
    if not service:
        return {
            "indexers": [],
            "error_kind": "unknown",
            "error": f"{source}: servicio no configurado",
        }

    async with http_session() as session:
        result = await arr_indexers(session, service)

    if result.get("error"):
        return result

    _indexers_cache[source] = (time.time(), result.get("indexers", []))
    return result


def _release_row(row: dict) -> dict:
    """One direct-source row → the release shape the modal renders (S1).

    Only what the sources really said: title/name, guid (falling back to the
    link so the grab always has a target), link, size, seeders or sources when
    the source stated one, and indexer/source. The arr's fields (indexerId, leechers,
    protocol, releaseGroup, indexerFlags) are NEVER invented. `quality` and
    `languages` are derived from the tokens the source's own title declares
    (`domain/release_tokens.py`) — the chips died moving off the arr
    (odd/tasks/filtros-directos.md S1) — and a title with no token leaves the
    keys absent so the UI paints nothing.
    """
    mapped = {
        "title": row.get("name") or "",
        "guid": row.get("guid") or row.get("link") or "",
        "link": row.get("link") or "",
        "size": row.get("size") or 0,
        "indexer": row.get("indexer") or row.get("source") or "",
        "source": row.get("source") or "",
    }
    if row.get("seeders") is not None:
        mapped["seeders"] = row.get("seeders")
    # aMule's ED2K source count travels as `sources`, never as `seeders`: the
    # magnitudes differ, and the table renders whichever one the row declared.
    if row.get("sources") is not None:
        mapped["sources"] = row.get("sources")
    quality = quality_from_title(mapped["title"])
    if quality:
        mapped["quality"] = quality
    languages = languages_from_title(mapped["title"])
    if languages:
        mapped["languages"] = languages
    return mapped


_SPANISH_LANGUAGES = frozenset({"es", "es-es", "spa", "spanish", "español", "castellano"})
_MAX_EXTRA_QUERIES = 2


def _language_name(lang) -> str:
    if isinstance(lang, dict):
        lang = lang.get("name") or ""
    return lang.strip().casefold() if isinstance(lang, str) else ""


def _pick_spanish_titles(entries, primary_query: str) -> list[str]:
    """Extract up to 2 Spanish alternate titles from Radarr/Sonarr entries."""
    if not entries:
        return []
    seen = {primary_query.strip().casefold()}
    has_any_language = any(
        isinstance(e, dict) and _language_name(e.get("language")) for e in entries
    )
    picked: list[str] = []
    for entry in entries:
        if isinstance(entry, dict):
            title = (entry.get("title") or "").strip()
            lang = _language_name(entry.get("language"))
        elif isinstance(entry, str):
            title, lang = entry.strip(), ""
        else:
            continue
        if not title:
            continue
        key = title.casefold()
        if key in seen:
            continue
        if has_any_language and lang not in _SPANISH_LANGUAGES:
            continue
        seen.add(key)
        picked.append(title)
        if len(picked) >= _MAX_EXTRA_QUERIES:
            break
    return picked


async def _resolve_extra_queries(
    service: dict | None,
    req_type: str | None,
    req_id: int | None,
    primary_query: str,
) -> list[str]:
    """Best-effort Spanish (and series) titles from Radarr/Sonarr metadata."""
    if not service or not req_id or req_type not in ("movie", "episode"):
        return []

    async def _fetch() -> list[str]:
        async with http_session() as session:
            if req_type == "movie":
                meta = await gateways.arr_movie_metadata(session, service, req_id)
                return _pick_spanish_titles(
                    (meta or {}).get("alternateTitles") or [], primary_query
                )
            ep_meta = await gateways.arr_episode_metadata(session, service, req_id)
            series_id = (ep_meta or {}).get("series_id") or req_id
            series_meta = await gateways.arr_series_metadata(session, service, series_id)
            extra = _pick_spanish_titles(
                (series_meta or {}).get("alternateTitles") or [], primary_query
            )
            series_title = ((series_meta or {}).get("title") or "").strip()
            if (
                series_title
                and series_title.casefold() != primary_query.strip().casefold()
                and series_title.casefold() not in {q.casefold() for q in extra}
            ):
                extra = [series_title, *extra][:_MAX_EXTRA_QUERIES]
            return extra

    try:
        return await asyncio.wait_for(_fetch(), timeout=1.0)
    except Exception:  # noqa: BLE001 — metadata lookup must never block release search
        return []


async def _direct_release_fetch(
    query: str,
    *,
    service: dict | None = None,
    req_type: str | None = None,
    req_id: int | None = None,
    sources: list[str] | None = None,
    indexer_ids: list[int] | None = None,
) -> dict:
    """The job's fetcher: ONE fan-out over our own sources (S1), rows mapped.

    `search_sources` is the exact fan-out of `POST /api/indexers/search`; its
    `ok: False` envelope means EVERY selected source failed, and those reasons
    travel as this fetcher's `detail` so the job settles as an error instead of
    a silent empty list. When some source answered, the detail counts the rows
    and appends the skipped sources and why — the same honesty `skipped` gives
    the free search.
    """
    extra_queries = await _resolve_extra_queries(service, req_type, req_id, query)
    if extra_queries:
        answer = await search_sources(
            query,
            sources=sources,
            indexer_ids=indexer_ids,
            raw_counts=True,
            extra_queries=extra_queries,
        )
    else:
        answer = await search_sources(
            query, sources=sources, indexer_ids=indexer_ids, raw_counts=True
        )
    if not answer.get("ok"):
        return {
            "ok": False,
            "releases": [],
            "detail": answer.get("detail") or "ninguna fuente de nuestras fuentes respondió",
        }
    results = answer.get("results", [])
    releases = [_release_row(row) for row in results]
    segments = [f"{len(releases)} releases"]
    skipped = answer.get("skipped") or []
    skipped_sources = {entry.get("source") for entry in skipped}
    kept = Counter(row.get("source") for row in results)
    # raw_counts is rows BEFORE the relevance filter, so a source that kept
    # nothing distinguishes «0 resultados» from «sin coincidencias» (the amule report).
    for source, raw in (answer.get("raw_counts") or {}).items():
        if source in skipped_sources or kept.get(source, 0):
            continue
        if raw:
            noun = "resultado" if raw == 1 else "resultados"
            segments.append(f"{source}: {raw} {noun} sin coincidencias con la búsqueda")
        else:
            segments.append(f"{source}: 0 resultados")
    if skipped:
        segments.append(
            "fuentes omitidas: "
            + "; ".join(
                f"{entry.get('source')}: {entry.get('reason')}" for entry in skipped
            )
        )
    return {"ok": True, "releases": releases, "detail": " — ".join(segments)}


@router.post("/api/calendar/releases")
async def calendar_releases(req: CalendarReleasesRequest, _key: str = Depends(verify_api_key)):
    """Lanza la búsqueda de releases como job y devuelve el task_id (C-10).

    This handler used to await Radarr × 20 indexers inline — 91.6 s measured,
    against a proxy that cuts at ~60 s, so the request died as a 504 before
    any release could come back (masked once by raising `proxy_read_timeout`
    to 250 s by hand in nginx). The search now runs in a worker behind
    `release_tasks` and this route answers in milliseconds; the result is
    collected at `GET /api/calendar/releases/{task_id}`, which serves the
    payload the synchronous handler used to return.

    Validation still answers synchronously and in the old shape: a request
    that could never run (unknown service, unknown type, a missing title)
    never gets a job id.
    """
    service = find_service(req.source, "arr")
    if not service:
        return {"releases": [], "detail": f"Servicio desconocido: {req.source}"}
    if req.type not in ("movie", "episode"):
        return {"releases": [], "detail": f"Tipo desconocido: {req.type}"}
    query = (req.title or "").strip()
    if not query:
        return {"releases": [], "detail": "Falta el título del ítem para buscar en nuestras fuentes"}
    if req.sources == []:
        return {"releases": [], "detail": "Selecciona al menos un sitio para buscar"}
    try:
        # the job must never start on an impossible selection: validate here,
        # in the same synchronous honest shape as service/type/title.
        selected_sources(req.sources)
        selected_indexer_ids(req.indexer_ids)
    except HTTPException as exc:
        return {"releases": [], "detail": str(exc.detail)}
    return start_release_search(
        req.source,
        req.type,
        req.id,
        query=query,
        fetcher=partial(
            _direct_release_fetch,
            service=service,
            req_type=req.type,
            req_id=req.id,
            sources=req.sources,
            indexer_ids=req.indexer_ids,
        ),
    )


@router.get("/api/calendar/releases/{task_id}")
async def calendar_release_status(task_id: str, _key: str = Depends(verify_api_key)):
    """Estado y resultado del job de búsqueda.

    The same `{"ok": True, **task}` answer `GET /api/tasks/{task_id}` gives
    for copy/mixer tasks, so polling reads one shape across the app. Once the
    job is `done`, the `releases` + `detail` fields inside the task ARE the
    payload the synchronous POST used to return.
    """
    task = release_tasks.get(task_id)
    if not task:
        return {"ok": False, "error": "tarea no encontrada"}
    return {"ok": True, **task}


async def _resolve_series_id(
    session: aiohttp.ClientSession, service: dict, source: str, episode_id: int
) -> int | None:
    """Best-effort series id for a Sonarr episode grab.

    The "Todas" series card is marked from the `series_id` an own-grab row
    carries, so an episode grab has to resolve it while it still has the arr
    open. This runs AFTER a grab already succeeded, which fixes its failure
    contract: it must never raise, because a completed grab reaching the user as
    an error is a worse lie than a missing series mark. Any failure — timeout,
    malformed body, arr that does not know the episode — degrades to None, and
    that only skips the series mark; the grab itself is already recorded.
    """
    if source != "sonarr" or not episode_id:
        return None
    try:
        meta = await arr_episode_metadata(session, service, episode_id)
    except Exception as exc:
        log.warning("Series lookup failed for episode %s: %s", episode_id, exc)
        return None
    return meta.get("series_id")


class GrabBody(CalendarGrabRequest):
    """The grab body plus what a direct add needs.

    `title` is the release's own title: the fallback `direct_link_identity`
    uses when the row's link carries no file name of its own (calendario-
    directo T2: nothing is re-searched — the row already carries `link`/`guid`
    — so the title no longer keys any resolve; it only names the download
    honestly in the own-grab registry).

    `library` is the explicit "the arr's own path" choice of the per-card
    buttons: without it, an absent destination still means *derived* routing
    (a 2160p release would be sent to `path_4k` even though the operator
    pressed → Biblioteca). Library wins over any folder; quality and is3d
    still ride for the registry.

    `size` stays accepted for wire compatibility (the frontend payload carries
    it) but nothing reads it since S2: the size tiebreak only existed to pick
    among re-search results, and there is no re-search anymore.
    """
    title: str = ""
    library: bool = False
    size: int = 0


@router.post("/api/calendar/grab")
async def calendar_grab(req: GrabBody, _key: str = Depends(verify_api_key)):
    """Descarga un release como job y devuelve el task_id (async-grab).

    This handler used to await the whole chain inline — the ED2K resolve
    alone measures 30-60 s against a proxy that cuts at ~60 s, so the request
    died as a 504 while the download was already on its way (masked once by
    raising `proxy_read_timeout` by hand in nginx). The grab now runs in a
    worker behind `grab_tasks` and this route answers in milliseconds; the
    result is collected at `GET /api/calendar/grab/{task_id}`, which serves
    the payload the synchronous handler used to return.

    Validation still answers synchronously and in the old shape: a request
    that could never run (unknown service, destination outside the allowed
    roots) never gets a job id. Everything that needs a session — the shape
    dispatch, the registry row, the series lookup — runs in the worker,
    because that is where the slow phases live.
    """
    service = find_service(req.source, "arr")
    if not service:
        return {"ok": False, "detail": service_unavailable_reason(req.source)}

    # Resolve the destination BEFORE the grab, so nothing is sent to the arr
    # and no own-grab row is written. The explicit library choice of the
    # per-card buttons wins over everything (it IS the decision); then a folder
    # chosen by hand; then the release's own quality class picks one (`quality`
    # is only a hint — it must never override a decision the operator already
    # made). The effective path is then checked against the app's configured
    # allowed roots (`path_is_allowed`); it is never trusted to be safe. Absent
    # (None) is the library default and skips the check entirely.
    destination = None
    if not req.library:
        destination = req.destination or destination_for_quality(
            req.quality, is3d=req.is3d
        )
    if destination is not None and not path_is_allowed(destination):
        return {"ok": False, "detail": f"Destino no permitido: {destination}"}

    return start_grab(
        req.source,
        service,
        destination=destination,
        guid=req.guid,
        link=req.link,
        indexer_id=req.indexerId,
        movie_id=req.movieId,
        episode_id=req.episodeId,
        quality=req.quality,
        title=req.title,
        session_factory=http_session,
        resolve_series=_resolve_series_id,
        dispatch=dispatch_direct,
    )


@router.get("/api/calendar/grab/{task_id}")
async def calendar_grab_status(task_id: str, _key: str = Depends(verify_api_key)):
    """Estado y resultado del job de descarga.

    The same `{"ok": True, **task}` answer `GET /api/tasks/{task_id}` gives
    for copy/mixer tasks, so polling reads one shape across the app. Once the
    job is `done`, the `ok`/`detail`/`direct` fields inside the task ARE the
    payload the synchronous POST used to return — a settled `ok: false` is a
    refusal the worker produced, while a status read that cannot find the
    task answers `error` and carries no `status` at all.
    """
    task = grab_tasks.get(task_id)
    if not task:
        return {"ok": False, "error": "tarea no encontrada"}
    return {"ok": True, **task}


@router.post("/api/calendar/grab-batch")
async def calendar_grab_batch(req: CalendarGrabBatchRequest, _key: str = Depends(verify_api_key)):
    """Descarga múltiples releases en lote — despacho directo fila a fila.

    S4 (calendario-directo T2): the old refusal for a destination outside the
    arr roots is GONE — it reasoned a falsehood («va directa al cliente sin
    pasar por el arr» was false THEN). With the dispatch no longer passing
    through the arr at all (S2), a batch with a destination allowed by
    `path_is_allowed` dispatches row by row exactly like the single grab: the
    ONLY denial left is `path_is_allowed`, checked once above.

    Each row is dispatched by the shape of its own target — `links[i]` paired
    with `guids[i]` by index (the `indexerIds` pattern), a missing/short entry
    falling back to that row's guid (S2: no re-search, the row already carries
    `link`/`guid`). The category is the batch's, chosen by destination (S3).
    """
    service = find_service(req.source, "arr")
    if not service:
        return {"ok": False, "detail": service_unavailable_reason(req.source)}

    # Same resolution and guard as the single grab, applied once for the whole
    # batch: an invalid destination rejects the request before anything is
    # sent to a client, so no own-grab row is written either. The frontend
    # groups rows by destination and calls this once per group, so one value
    # covers the batch — and one quality covers it for the same reason,
    # because the derived destination is what put these rows in the same group.
    destination = req.destination or destination_for_quality(
        req.quality, is3d=req.is3d
    )
    if destination is not None and not path_is_allowed(destination):
        return {
            "ok": False,
            "detail": f"Destino no permitido: {destination}",
            "downloaded": [],
            "errors": [],
        }

    results = []
    errors = []
    category = category_for(req.source, destination)
    # Every row in one batch targets the same title, so the series is resolved
    # once for the request and reused. `series_resolved` is the "already asked"
    # flag on purpose: `series_id is None` would re-ask the arr per row after a
    # lookup that legitimately found no series, turning a slow arr into N slow
    # lookups. A failed lookup still leaves every successful grab recorded.
    series_id: int | None = None
    series_resolved = False
    async with http_session() as session:
        for i, guid in enumerate(req.guids):
            idx_id = req.indexerIds[i] if i < len(req.indexerIds) else 0
            link = req.links[i] if i < len(req.links) else ""
            target = link or guid
            try:
                result = await dispatch_direct(target, category)
                if result.get("ok"):
                    results.append(guid)
                    if not series_resolved:
                        series_id = await _resolve_series_id(
                            session, service, req.source, req.episodeId
                        )
                        series_resolved = True
                    # One row per row that succeeded, not one per request.
                    # `direct=True` and the client identity on every success
                    # (S2): nothing here rode `arr_grab_release`, so no arr
                    # grab-history row will ever exist for these downloads.
                    client_name, client_hash = direct_link_identity(target, "")
                    await asyncio.to_thread(record_own_grab, 
                        req.source,
                        movie_id=req.movieId or None,
                        episode_id=req.episodeId or None,
                        series_id=series_id,
                        guid=guid,
                        indexer_id=idx_id,
                        destination=destination,
                        quality=req.quality or None,
                        direct=True,
                        client_name=client_name,
                        client_hash=client_hash,
                    )
                else:
                    errors.append({"guid": guid, "detail": result.get("detail", "Error desconocido")})
            except Exception as exc:
                errors.append({"guid": guid, "detail": str(exc)})

    ok = len(errors) == 0
    if ok:
        detail = f"{len(results)} descargados"
        if destination is not None:
            # The same honesty the single grab's success detail carries (S2):
            # out of the library, the arr will neither see nor import these.
            detail += " — directa: el arr no la verá ni la importará"
    else:
        # Surface the actual reason, not just a count. "0 OK, 1 errores" tells the
        # user nothing about what went wrong.
        first = errors[0].get("detail", "Error desconocido") if errors else "Error desconocido"
        detail = f"{len(results)} OK, {len(errors)} errores: {first}"
        if len(errors) > 1:
            detail += f" (+{len(errors) - 1} más)"
    return {"ok": ok, "detail": detail, "downloaded": results, "errors": errors}


@router.get("/api/calendar/indexers")
async def calendar_indexers(source: str = "radarr", _key: str = Depends(verify_api_key)):
    """Lista de indexadores de una fuente, o el motivo de no haberla podido obtener.

    `radarr` y `sonarr` son dos listas distintas y se cachean por separado: una
    ya pedida para Radarr no se vuelve a pedir a los pocos minutos.
    """
    return await _indexers_for(source)


def _merge_destination_folders(arr_roots: list[str], app_roots: list[str]) -> list[str]:
    """Merge the arr's root folders and the app's allowed roots, in that order.

    The arr's own roots come first because that is the library the user already
    knows; the app's roots follow, but only when they were not already offered.
    Empty entries are dropped and duplicates collapse, so the combo never lists
    the same folder twice and never offers a blank value.
    """
    merged: list[str] = []
    seen: set[str] = set()
    for folder in (*arr_roots, *app_roots):
        name = (folder or "").strip()
        if not name or name in seen:
            continue
        seen.add(name)
        merged.append(name)
    return merged


@router.get("/api/calendar/destinations")
async def calendar_destinations(source: str = "radarr", _key: str = Depends(verify_api_key)):
    """Carpetas destino que el usuario puede elegir para sus descargas.

    Combines the arr's real root folders (`/api/v3/rootfolder`) with the app's
    configured allowed roots. The arr's roots come first, then the app roots
    that were not already listed. Never invents a folder and never fails the
    modal: if the arr is unavailable it still returns the app's allowed roots
    and reports the degradation in `detail`.
    """
    service = find_service(source, "arr")
    if not service:
        return {
            "folders": _merge_destination_folders([], ALLOWED_ROOTS),
            "arr_available": False,
            "detail": service_unavailable_reason(source),
        }

    async with http_session() as session:
        arr_roots = await arr_root_folders(session, service)

    folders = _merge_destination_folders(arr_roots, ALLOWED_ROOTS)
    if not arr_roots:
        # Either the arr is unreachable or it has no root folder configured;
        # `arr_root_folders` cannot tell them apart and neither can we. Say what
        # actually happened instead of claiming success with a short list.
        return {
            "folders": folders,
            "arr_available": False,
            "detail": f"{source} no devolvió carpetas raíz; se muestran solo las raíces de la app.",
        }
    return {"folders": folders, "arr_available": True, "detail": ""}


@router.get("/api/disk")
async def get_volumes(_key: str = Depends(verify_api_key)):
    """Uso de disco de cada volumen configurado.

    The roots, the mount-point rule and the numbers live in
    `application.use_cases.disk_report` behind an injected probe (T3): this
    handler hands over what the deployment configured and maps the returned
    dict to its response — parse, call, map, nothing else.
    """
    return disk_report(ALLOWED_ROOTS, probe=gateways.system)
