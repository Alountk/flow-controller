"""Movie-class relation cache persistence backed by ``movie_classes``.

Connection and lock ownership remain in ``sqlite_history``; every function
accepts ``(conn, lock)`` explicitly so no duplicate mutable globals exist.
"""

import sqlite3
import threading
import time

from domain.library_class import RESOLUTIONS, copy_matches, overlaps


def fetch(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    paths,
) -> dict[str, dict]:
    wanted = list(paths)
    if not wanted:
        return {}
    out: dict[str, dict] = {}
    with lock:
        if conn is None:
            raise sqlite3.Error("movie classes store unavailable")
        for i in range(0, len(wanted), 400):
            chunk = wanted[i:i + 400]
            rows = conn.execute(
                "SELECT movie_path, label, file_path, verified_at FROM movie_classes "
                f"WHERE movie_path IN ({','.join('?' * len(chunk))})",
                chunk,
            ).fetchall()
            for movie_path, label, file_path, verified_at in rows:
                sentinel = (label, file_path) == ("", "")
                if not sentinel and (label not in RESOLUTIONS or not file_path):
                    continue
                entry = out.setdefault(movie_path, {"verified_at": 0.0, "files": {}})
                if label:
                    entry["files"][label] = file_path
                entry["verified_at"] = max(entry["verified_at"], float(verified_at))
        return out


def save(
    conn: sqlite3.Connection | None,
    lock: threading.RLock,
    movie_path: str,
    files: dict,
    *,
    verified_at: float | None = None,
) -> None:
    unknown = set(files) - set(RESOLUTIONS)
    if unknown:
        raise ValueError(f"unknown movie-class labels: {sorted(unknown)}")
    stamp = time.time() if verified_at is None else float(verified_at)
    rows = (
        [(movie_path, label, files[label], stamp) for label in RESOLUTIONS if label in files]
        if files
        else [(movie_path, "", "", stamp)]
    )
    with lock:
        if conn is None:
            raise sqlite3.Error("movie classes store unavailable")
        try:
            conn.execute("DELETE FROM movie_classes WHERE movie_path = ?", (movie_path,))
            conn.executemany(
                "INSERT INTO movie_classes (movie_path, label, file_path, verified_at) "
                "VALUES (?, ?, ?, ?)",
                rows,
            )
            conn.commit()
        except sqlite3.Error:
            conn.rollback()
            raise


def invalidate(conn: sqlite3.Connection | None, lock: threading.RLock, *paths: str) -> None:
    touched = [p for p in paths if p]
    if not touched:
        return
    with lock:
        if conn is None:
            raise sqlite3.Error("movie classes store unavailable")
        rows = conn.execute(
            "SELECT DISTINCT movie_path, file_path FROM movie_classes"
        ).fetchall()
        doomed: set[str] = set()
        for movie_path, file_path in rows:
            if movie_path in doomed:
                continue
            folder = movie_path.rstrip("/").split("/")[-1]
            for p in touched:
                if (
                    overlaps(movie_path, p)
                    or (file_path and overlaps(file_path, p))
                    or copy_matches(folder, p.rstrip("/").split("/")[-1])
                ):
                    doomed.add(movie_path)
                    break
        dead = sorted(doomed)
        try:
            for i in range(0, len(dead), 400):
                chunk = dead[i:i + 400]
                conn.execute(
                    "DELETE FROM movie_classes WHERE movie_path IN "
                    f"({','.join('?' * len(chunk))})",
                    chunk,
                )
            if dead:
                conn.commit()
        except sqlite3.Error:
            conn.rollback()
            raise
