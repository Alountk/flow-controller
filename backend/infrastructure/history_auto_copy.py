"""Auto-copy marker, first-seen window, and decision-log persistence.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import logging
import sqlite3
import threading
import time

log = logging.getLogger("flow-controller")

DECISION_ACTIONED = "copy"
_AUTO_COPY_LOG_SELECT = "id, key, source, title, decision, reason, at"


def mark(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    key: str,
    *,
    source: str,
    title: str | None = None,
    decision: str,
    reason: str | None = None,
) -> None:
    if not key:
        return
    with lock:
        if conn is None:
            return
        try:
            conn.execute(
                "INSERT INTO auto_copy_handled "
                "(key, source, title, decision, reason, handled_at) "
                "VALUES (?, ?, ?, ?, ?, ?) "
                "ON CONFLICT(key) DO UPDATE SET "
                "    source=excluded.source, "
                "    title=COALESCE(excluded.title, auto_copy_handled.title), "
                "    decision=excluded.decision, "
                "    reason=COALESCE(excluded.reason, auto_copy_handled.reason), "
                "    handled_at=excluded.handled_at",
                (key, source, title, decision, reason, time.time()),
            )
            conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not mark auto-copy %s: %s", key, exc)


def is_handled(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    key: str,
) -> bool:
    if not key:
        return False
    with lock:
        if conn is None:
            return False
        try:
            row = conn.execute(
                "SELECT 1 FROM auto_copy_handled WHERE key = ? AND decision = ?",
                (key, DECISION_ACTIONED),
            ).fetchone()
            return row is not None
        except sqlite3.Error as exc:
            log.warning("Could not read auto-copy marker %s: %s", key, exc)
            return False


def note_seen(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    key: str,
    stage: str,
    *,
    seen_at: float | None = None,
) -> float:
    when = time.time() if seen_at is None else seen_at
    if not key:
        return when
    with lock:
        if conn is None:
            return when
        try:
            row = conn.execute(
                "INSERT INTO auto_copy_seen (key, stage, first_seen_at) "
                "VALUES (?, ?, ?) "
                "ON CONFLICT(key) DO UPDATE SET "
                "    first_seen_at = CASE "
                "        WHEN auto_copy_seen.stage = excluded.stage "
                "        THEN auto_copy_seen.first_seen_at "
                "        ELSE excluded.first_seen_at "
                "    END, "
                "    stage = excluded.stage "
                "RETURNING first_seen_at",
                (key, stage, when),
            ).fetchone()
            conn.commit()
            return float(row[0])
        except sqlite3.Error as exc:
            log.warning("Could not note auto-copy first seen %s: %s", key, exc)
            return when


def latest_decisions(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
) -> dict[str, str]:
    with lock:
        if conn is None:
            return {}
        try:
            rows = conn.execute(
                "SELECT key, decision FROM auto_copy_log "
                "WHERE id IN (SELECT MAX(id) FROM auto_copy_log GROUP BY key)"
            ).fetchall()
            return {row["key"]: row["decision"] for row in rows}
        except sqlite3.Error as exc:
            log.warning("Could not read last auto-copy decisions: %s", exc)
            return {}


def log_decision(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    key: str,
    *,
    source: str,
    title: str | None = None,
    decision: str,
    reason: str | None = None,
) -> None:
    if not key:
        return
    with lock:
        if conn is None:
            return
        try:
            conn.execute(
                "INSERT INTO auto_copy_log (key, source, title, decision, reason, at) "
                "SELECT ?, ?, ?, ?, ?, ? "
                "WHERE NOT EXISTS ("
                "    SELECT 1 FROM ("
                "        SELECT key, decision FROM auto_copy_log "
                "        WHERE id IN (SELECT MAX(id) FROM auto_copy_log GROUP BY key)"
                "    ) AS latest "
                "    WHERE latest.key = ? AND latest.decision = ?"
                ")",
                (key, source, title, decision, reason, time.time(), key, decision),
            )
            conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not log auto-copy decision %s: %s", key, exc)


def recent_log(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    limit: int = 20,
) -> list[dict]:
    limit = max(1, min(int(limit), 200))
    with lock:
        if conn is None:
            return []
        try:
            rows = conn.execute(
                f"SELECT {_AUTO_COPY_LOG_SELECT} FROM auto_copy_log ORDER BY at DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read auto-copy log: %s", exc)
            return []
