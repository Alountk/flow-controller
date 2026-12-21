"""Torznab indexer persistence and API-key sealing helpers.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import logging
import sqlite3
import threading
import time

from infrastructure import credentials

log = logging.getLogger("flow-controller")

_INDEXER_SELECT = (
    "id, name, url, api_key, key_salt, categories, enabled, created_at, updated_at"
)


def _seal_api_key(raw: str) -> tuple[str, str]:
    if not raw:
        return "", ""
    secret = credentials.encryption_secret()
    if not secret:
        return raw, ""
    salt = credentials.new_salt()
    return credentials.encrypt_secret(raw, secret, salt), salt


def _open_api_key(stored: str, salt: str) -> str | None:
    if not stored:
        return ""
    if not credentials.is_encrypted(stored):
        return stored
    return credentials.decrypt_secret(stored, credentials.encryption_secret(), salt)


def _mask_api_key(raw: str | None) -> str:
    if raw is None:
        return "****"
    if not raw:
        return ""
    return "****" + raw[-4:] if len(raw) > 4 else "****"


def _indexer_public(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "url": row["url"],
        "api_key": _mask_api_key(_open_api_key(row["api_key"] or "", row["key_salt"] or "")),
        "categories": row["categories"] or "",
        "enabled": int(row["enabled"] or 0),
        "created_at": row["created_at"],
        "updated_at": row["updated_at"],
    }


def _indexer_raw_row(row: sqlite3.Row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "url": row["url"],
        "api_key": _open_api_key(row["api_key"] or "", row["key_salt"] or ""),
        "categories": row["categories"] or "",
    }


def list_public(conn: sqlite3.Connection | None, lock: threading.RLock) -> list[dict]:
    with lock:
        if conn is None:
            return []
        try:
            rows = conn.execute(f"SELECT {_INDEXER_SELECT} FROM indexers ORDER BY id").fetchall()
            return [_indexer_public(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read indexers: %s", exc)
            return []


def create(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    name: str,
    url: str,
    api_key: str = "",
    categories: str = "",
    enabled: int = 1,
) -> dict | None:
    stored, salt = _seal_api_key(api_key)
    now = time.time()
    with lock:
        if conn is None:
            return None
        try:
            cursor = conn.execute(
                "INSERT INTO indexers "
                "(name, url, api_key, key_salt, categories, enabled, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (name, url, stored, salt, categories, 1 if enabled else 0, now, now),
            )
            conn.commit()
            row = conn.execute(
                f"SELECT {_INDEXER_SELECT} FROM indexers WHERE id = ?", (cursor.lastrowid,)
            ).fetchone()
            return _indexer_public(row) if row is not None else None
        except sqlite3.Error as exc:
            log.warning("Could not create indexer %s: %s", name, exc)
            return None


def update(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    indexer_id: int,
    *,
    name: str | None = None,
    url: str | None = None,
    api_key: str | None = None,
    categories: str | None = None,
    enabled: int | None = None,
) -> dict | None:
    fields: dict[str, object] = {}
    if name is not None:
        fields["name"] = name
    if url is not None:
        fields["url"] = url
    if categories is not None:
        fields["categories"] = categories
    if enabled is not None:
        fields["enabled"] = 1 if enabled else 0
    if api_key is not None:
        stored, salt = _seal_api_key(api_key)
        fields["api_key"] = stored
        fields["key_salt"] = salt
    with lock:
        if conn is None:
            return None
        try:
            if conn.execute(
                "SELECT id FROM indexers WHERE id = ?", (indexer_id,)
            ).fetchone() is None:
                return None
            assignments = [f"{column} = ?" for column in fields]
            assignments.append("updated_at = ?")
            params = [*fields.values(), time.time(), indexer_id]
            conn.execute(
                f"UPDATE indexers SET {', '.join(assignments)} WHERE id = ?", params
            )
            conn.commit()
            row = conn.execute(
                f"SELECT {_INDEXER_SELECT} FROM indexers WHERE id = ?", (indexer_id,)
            ).fetchone()
            return _indexer_public(row) if row is not None else None
        except sqlite3.Error as exc:
            log.warning("Could not update indexer %s: %s", indexer_id, exc)
            return None


def delete(conn: sqlite3.Connection | None, lock: threading.RLock, indexer_id: int) -> bool:
    with lock:
        if conn is None:
            return False
        try:
            cursor = conn.execute("DELETE FROM indexers WHERE id = ?", (indexer_id,))
            conn.commit()
            return cursor.rowcount > 0
        except sqlite3.Error as exc:
            log.warning("Could not delete indexer %s: %s", indexer_id, exc)
            return False


def list_raw(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    *,
    indexer_id: int | None = None,
) -> list[dict]:
    with lock:
        if conn is None:
            return []
        try:
            if indexer_id is not None:
                rows = conn.execute(
                    f"SELECT {_INDEXER_SELECT} FROM indexers WHERE id = ?", (indexer_id,)
                ).fetchall()
            else:
                rows = conn.execute(
                    f"SELECT {_INDEXER_SELECT} FROM indexers WHERE enabled = 1 ORDER BY id"
                ).fetchall()
            return [_indexer_raw_row(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read indexers: %s", exc)
            return []
