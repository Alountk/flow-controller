"""Rename-history persistence backed by ``rename_log``.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import logging
import os
import sqlite3
import threading
import time

log = logging.getLogger("flow-controller")


def record(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    src: str,
    dst: str,
    *,
    movie_id: int | None = None,
    origin: str = "lote",
) -> None:
    with lock:
        if conn is None:
            return
        try:
            conn.execute(
                "INSERT INTO rename_log (src, dst, movie_id, origin, renamed_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (src, dst, movie_id, origin, time.time()),
            )
            conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not record rename (%s -> %s): %s", src, dst, exc)


def recent(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    limit: int = 200,
) -> list[dict]:
    with lock:
        if conn is None:
            return []
        try:
            rows = conn.execute(
                "SELECT src, dst, movie_id, origin, renamed_at FROM rename_log "
                "ORDER BY renamed_at DESC, id DESC LIMIT ?",
                (int(limit),),
            ).fetchall()
        except sqlite3.Error as exc:
            log.warning("Could not read rename log: %s", exc)
            return []
    return [
        {
            "src": row[0],
            "dst": row[1],
            "movie_id": row[2],
            "origin": row[3],
            "renamed_at": float(row[4]),
            "exists": os.path.isfile(row[1]),
        }
        for row in rows
    ]
