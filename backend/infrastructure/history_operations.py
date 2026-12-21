"""File-operation queue history persistence backed by ``operations``.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import logging
import sqlite3
import threading
import time

log = logging.getLogger("flow-controller")

_COLUMNS = (
    "id", "type", "name", "src", "dst", "status", "detail", "import_status",
    "arr_source", "movie_id", "series_id", "size_bytes", "copied_bytes",
    "files_total", "files_done", "created_at", "started_at", "finished_at",
)
_OPERATIONS_SELECT = ", ".join(_COLUMNS)


def record(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    op: dict,
) -> None:
    with lock:
        if conn is None:
            return
        row = {column: op.get(column) for column in _COLUMNS}
        row["id"] = str(row["id"] or "")
        if not row["id"]:
            return
        row["type"] = row["type"] or "copy"
        row["name"] = row["name"] or ""
        row["src"] = row["src"] or ""
        row["dst"] = row["dst"] or ""
        row["status"] = row["status"] or "pending"
        row["created_at"] = row["created_at"] or 0
        if row["status"] in ("done", "failed", "cancelled") and not row["finished_at"]:
            row["finished_at"] = time.time()

        placeholders = ", ".join(f":{c}" for c in _COLUMNS)
        # COALESCE prevents partial updates from overwriting stored columns with NULL.
        updates = ", ".join(
            f"{c}=COALESCE(excluded.{c}, operations.{c})" for c in _COLUMNS if c != "id"
        )
        try:
            conn.execute(
                f"INSERT INTO operations ({', '.join(_COLUMNS)}) VALUES ({placeholders}) "
                f"ON CONFLICT(id) DO UPDATE SET {updates}",
                row,
            )
            conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not record operation %s: %s", row["id"], exc)


def recent(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    limit: int = 10,
    offset: int = 0,
    status: str | None = None,
) -> list[dict]:
    with lock:
        if conn is None:
            return []
        sql = f"SELECT {_OPERATIONS_SELECT} FROM operations"
        params: list = []
        if status:
            sql += " WHERE status = ?"
            params.append(status)
        sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
        params.extend([limit, offset])
        try:
            return [dict(row) for row in conn.execute(sql, params).fetchall()]
        except sqlite3.Error as exc:
            log.warning("Could not read operation history: %s", exc)
            return []


def get(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    op_id: str,
) -> dict | None:
    with lock:
        if conn is None:
            return None
        try:
            row = conn.execute(
                f"SELECT {_OPERATIONS_SELECT} FROM operations WHERE id = ?", (str(op_id),)
            ).fetchone()
            return dict(row) if row else None
        except sqlite3.Error as exc:
            log.warning("Could not read operation %s: %s", op_id, exc)
            return None


def mark_interrupted(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
) -> int:
    with lock:
        if conn is None:
            return 0
        try:
            cursor = conn.execute(
                "UPDATE operations "
                "SET status='failed', "
                "    detail=COALESCE(detail, '') || ' (interrumpida por reinicio)', "
                "    finished_at=COALESCE(finished_at, ?) "
                "WHERE status IN ('pending', 'running')",
                (time.time(),),
            )
            conn.commit()
            if cursor.rowcount:
                log.info("Marked %d interrupted operation(s) as failed", cursor.rowcount)
            return cursor.rowcount
        except sqlite3.Error as exc:
            log.warning("Could not mark interrupted operations: %s", exc)
            return 0
