"""Own-grab registry persistence backed by the ``own_grabs`` SQLite table.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import logging
import sqlite3
import threading
import time

log = logging.getLogger("flow-controller")

_OWN_GRAB_SELECT = (
    "id, source, movie_id, episode_id, series_id, guid, indexer_id, "
    "grabbed_at, destination, quality, direct, client_name, client_hash"
)


def list_grabs(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    since: float,
    limit: int = 200,
) -> list[dict]:
    with lock:
        if conn is None:
            return []
        try:
            rows = conn.execute(
                f"SELECT {_OWN_GRAB_SELECT} FROM own_grabs WHERE grabbed_at >= ? "
                "ORDER BY grabbed_at DESC LIMIT ?",
                (since, limit),
            ).fetchall()
            return [dict(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read own grabs: %s", exc)
            return []


def latest_rows(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    since: float,
) -> dict[tuple[str, str, int], dict]:
    with lock:
        if conn is None:
            return {}
        try:
            rows = conn.execute(
                "SELECT source, movie_id, episode_id, series_id, "
                "       grabbed_at, destination "
                "FROM own_grabs WHERE grabbed_at >= ? "
                "ORDER BY grabbed_at ASC, id ASC",
                (since,),
            ).fetchall()
        except sqlite3.Error as exc:
            log.warning("Could not read own grab marks: %s", exc)
            return {}

    marks: dict[tuple[str, str, int], dict] = {}
    for row in rows:
        source = row["source"]
        grabbed_at = float(row["grabbed_at"])
        destination = row["destination"]
        keys: list[tuple[str, str, int]] = []
        if row["movie_id"] is not None:
            keys.append((source, "movie", int(row["movie_id"])))
        elif row["episode_id"] is not None:
            keys.append((source, "episode", int(row["episode_id"])))
        if row["series_id"] is not None:
            keys.append((source, "series", int(row["series_id"])))
        for key in keys:
            marks[key] = {"grabbed_at": grabbed_at, "destination": destination}
    return marks


def list_for(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    source: str,
    kind: str,
    item_id: int,
) -> list[dict]:
    column = {
        "movie": "movie_id = ?",
        "episode": "movie_id IS NULL AND episode_id = ?",
        "series": "series_id = ?",
    }.get(kind)
    if column is None:
        raise ValueError(f"unknown own-grab kind: {kind!r}")
    with lock:
        if conn is None:
            return []
        try:
            rows = conn.execute(
                f"SELECT {_OWN_GRAB_SELECT} FROM own_grabs WHERE source = ? AND {column} "
                "ORDER BY grabbed_at ASC, id ASC",
                (source, item_id),
            ).fetchall()
            return [dict(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read own grabs for %s/%s/%s: %s", source, kind, item_id, exc)
            return []


def record(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    source: str,
    *,
    movie_id: int | None = None,
    episode_id: int | None = None,
    series_id: int | None = None,
    guid: str = "",
    indexer_id: int = 0,
    grabbed_at: float | None = None,
    destination: str | None = None,
    quality: str | None = None,
    direct: bool = False,
    client_name: str = "",
    client_hash: str = "",
) -> None:
    with lock:
        if conn is None:
            return
        try:
            conn.execute(
                "INSERT INTO own_grabs "
                "(source, movie_id, episode_id, series_id, guid, indexer_id, "
                " grabbed_at, destination, quality, direct, client_name, client_hash) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                (
                    source,
                    movie_id,
                    episode_id,
                    series_id,
                    guid or "",
                    indexer_id or 0,
                    time.time() if grabbed_at is None else grabbed_at,
                    destination or None,
                    quality or None,
                    1 if direct else 0,
                    client_name or None,
                    client_hash or None,
                ),
            )
            conn.commit()
        except (sqlite3.Error, TypeError, ValueError) as exc:
            log.warning("Could not record own grab (%s/%s): %s", source, guid, exc)
