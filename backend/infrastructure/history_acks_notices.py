"""Blocked-incident acknowledgements and download-notice persistence.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import logging
import sqlite3
import threading
import time

log = logging.getLogger("flow-controller")


def acknowledge_blocked(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    key: str,
) -> bool:
    with lock:
        if conn is None:
            return False
        try:
            conn.execute(
                "INSERT OR REPLACE INTO blocked_acks (key, acked_at) VALUES (?, ?)",
                (key, time.time()),
            )
            conn.commit()
            return True
        except sqlite3.Error as exc:
            log.warning("Could not acknowledge blocked trace %s: %s", key, exc)
            return False


def blocked_acks(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
) -> set[str]:
    with lock:
        if conn is None:
            return set()
        try:
            return {row[0] for row in conn.execute("SELECT key FROM blocked_acks")}
        except sqlite3.Error as exc:
            log.warning("Could not read blocked acknowledgements: %s", exc)
            return set()


def notice_states(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    keys: list[tuple[str, str]],
) -> dict[tuple[str, str], tuple[int, int]]:
    if not keys:
        return {}
    with lock:
        if conn is None:
            return {}
        try:
            out: dict[tuple[str, str], tuple[int, int]] = {}
            for chunk_start in range(0, len(keys), 200):
                chunk = keys[chunk_start:chunk_start + 200]
                rows = conn.execute(
                    "SELECT key, notice, ok, attempts FROM download_notices WHERE "
                    + " OR ".join("(key = ? AND notice = ?)" for _ in chunk),
                    [value for pair in chunk for value in pair],
                ).fetchall()
                out.update({(r[0], r[1]): (int(r[2]), int(r[3])) for r in rows})
            return out
        except sqlite3.Error as exc:
            log.warning("Could not read download notices: %s", exc)
            return {}


def record_notice_attempt(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    key: str,
    notice: str,
    *,
    ok: bool,
) -> None:
    with lock:
        if conn is None:
            return
        try:
            conn.execute(
                "INSERT INTO download_notices (key, notice, ok, attempts, updated_at) "
                "VALUES (?, ?, ?, 1, ?) "
                "ON CONFLICT(key, notice) DO UPDATE SET "
                "  ok = MAX(ok, excluded.ok), "
                "  attempts = attempts + 1, "
                "  updated_at = excluded.updated_at",
                (key, notice, 1 if ok else 0, time.time()),
            )
            conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not record download notice: %s", exc)
