"""ffprobe result cache persistence backed by ``probe_results``.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import json
import logging
import os
import sqlite3
import threading
import time

log = logging.getLogger("flow-controller")


def save(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    path: str,
    probe: dict,
) -> None:
    with lock:
        if conn is None:
            return
        try:
            stat = os.stat(path)
        except OSError:
            return
        try:
            conn.execute(
                "INSERT OR REPLACE INTO probe_results (path, mtime, size, probe_json, analyzed_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (path, stat.st_mtime, stat.st_size, json.dumps(probe), time.time()),
            )
            conn.commit()
        except (sqlite3.Error, TypeError, ValueError) as exc:
            log.warning("Could not persist probe result %s: %s", path, exc)


def get(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    path: str,
) -> dict | None:
    with lock:
        if conn is None:
            return None
        try:
            stat = os.stat(path)
        except OSError:
            return None
        try:
            row = conn.execute(
                "SELECT mtime, size, probe_json FROM probe_results WHERE path = ?",
                (path,),
            ).fetchone()
        except sqlite3.Error as exc:
            log.warning("Could not read probe result %s: %s", path, exc)
            return None
        # Exact equality is intentional: float64 mtime and int size roundtrip unchanged.
        if row is None or row["mtime"] != stat.st_mtime or row["size"] != stat.st_size:
            return None
        try:
            return json.loads(row["probe_json"])
        except (json.JSONDecodeError, TypeError, ValueError):
            return None
