"""aMule download first-seen persistence backed by ``amule_downloads``.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import logging
import sqlite3
import threading
import time

log = logging.getLogger("flow-controller")


def remember(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    paths: list[str],
    *,
    now: float | None = None,
) -> dict[str, float]:
    if not paths:
        return {}
    stamp = time.time() if now is None else now
    with lock:
        if conn is None:
            return {}
        try:
            conn.executemany(
                "INSERT OR IGNORE INTO amule_downloads (path, first_seen_at) VALUES (?, ?)",
                [(p, stamp) for p in paths],
            )
            conn.commit()
            out: dict[str, float] = {}
            # Chunked because SQLite caps bound parameters per statement.
            for i in range(0, len(paths), 400):
                chunk = paths[i:i + 400]
                rows = conn.execute(
                    "SELECT path, first_seen_at FROM amule_downloads "
                    f"WHERE path IN ({','.join('?' * len(chunk))})",
                    chunk,
                ).fetchall()
                out.update((r[0], float(r[1])) for r in rows)
            return out
        except sqlite3.Error as exc:
            log.warning("Could not record download first-seen: %s", exc)
            return {}


def prune(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    directory: str,
    keep: set[str],
) -> None:
    prefix = directory.rstrip("/") + "/"
    with lock:
        if conn is None:
            return
        try:
            rows = conn.execute("SELECT path FROM amule_downloads").fetchall()
            stale = [(r[0],) for r in rows if r[0].startswith(prefix) and r[0] not in keep]
            if stale:
                conn.executemany("DELETE FROM amule_downloads WHERE path = ?", stale)
                conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not prune download first-seen rows: %s", exc)
