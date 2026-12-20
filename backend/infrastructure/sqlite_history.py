"""Durable record of file operations, backed by SQLite.

The in-memory queue in ``state.py`` is the live execution queue; this module is
the durable record of what happened. Without it, the last 50 operations vanish
on every restart — the opposite of what an app whose job is spotting pipeline
breakage should do.

Why SQLite: it is in the standard library, it is a single file next to
``settings.json``, it gives real queries and transactions, and it needs no
service to run. Writes are rare (a few per operation), so the synchronous
``sqlite3`` API is used and callers hand it to ``asyncio.to_thread``.

Schema changes go through ``PRAGMA user_version`` so future migrations — a
``users`` table if app-level accounts are ever wanted — are possible without a
rewrite.
"""

import json
import logging
import os
import sqlite3
import threading
import time
from pathlib import Path

from domain.library_class import RESOLUTIONS, copy_matches, overlaps
from infrastructure import credentials

log = logging.getLogger("flow-controller")

SCHEMA_VERSION = 15

SCHEMA = """
CREATE TABLE IF NOT EXISTS operations (
    id            TEXT PRIMARY KEY,
    type          TEXT NOT NULL,
    name          TEXT NOT NULL,
    src           TEXT NOT NULL,
    dst           TEXT NOT NULL,
    status        TEXT NOT NULL,
    detail        TEXT,
    import_status TEXT,
    arr_source    TEXT,
    movie_id      INTEGER,
    series_id     INTEGER,
    size_bytes    INTEGER DEFAULT 0,
    copied_bytes  INTEGER DEFAULT 0,
    files_total   INTEGER DEFAULT 0,
    files_done    INTEGER DEFAULT 0,
    created_at    REAL NOT NULL,
    started_at    REAL,
    finished_at   REAL
);
CREATE INDEX IF NOT EXISTS idx_operations_created ON operations (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_operations_status ON operations (status);
-- v2: a new table lands on an existing database WITHOUT an ALTER. init_db runs
-- this whole script on every start and `CREATE TABLE IF NOT EXISTS` is a no-op
-- once the table exists, so a v1 file simply gains the table. Bumping
-- SCHEMA_VERSION only records that the migration happened; it does not drive
-- it. That is why this table needs no per-version ALTER block.
CREATE TABLE IF NOT EXISTS auto_copy_handled (
    key         TEXT PRIMARY KEY,
    source      TEXT NOT NULL,
    title       TEXT,
    decision    TEXT NOT NULL,
    reason      TEXT,
    handled_at  REAL NOT NULL
);
-- v3: registry of the grabs this app itself launched (decision D3: act only on
-- our own grabs). Same migration discipline as v2 — `CREATE TABLE IF NOT
-- EXISTS` inside the script `init_db` runs on every start, so a real v2 file
-- gains the table with no ALTER and the version bump only records it.
--
-- `guid` is stored for AUDIT ONLY, and this is the trap: in a grabbed history
-- record `data.guid` is the DOWNLOAD CLIENT's hash, NOT the indexer's release
-- guid (measured against the real API, 2026-09-22). So the release guid cannot
-- be joined against the arr's history. The own-grab match is by (title id +
-- time); `auto_copy.matches_own_grab` implements it. Do not "optimise" this
-- into a guid join.
-- v6: `own_grabs` gains `destination`, the folder the user picked for the
-- release (NULL = the arr's library, which is the only other meaning). This is
-- the one column the CREATE-IF-NOT-EXISTS discipline cannot deliver: the table
-- already exists in a v5 file, so `CREATE TABLE IF NOT EXISTS` is a no-op and
-- the column has to arrive through the explicit ALTER in `_apply_migrations`.
-- The column stays in this definition too so a FRESH database is created at v6
-- directly. `_has_column` guards the ALTER so that fresh path is a no-op
-- instead of a duplicate-column error.
CREATE TABLE IF NOT EXISTS own_grabs (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    source      TEXT NOT NULL,
    movie_id    INTEGER,
    episode_id  INTEGER,
    series_id   INTEGER,
    guid        TEXT,
    indexer_id  INTEGER,
    grabbed_at  REAL NOT NULL,
    destination TEXT,
    -- v8: what was grabbed. Nothing else carries it — the trace has none and
    -- the request drops it after routing — so a name built from Radarr's
    -- pattern would have no `{Quality Full}` to read from.
    quality     TEXT,
    -- v9: the download was added DIRECTLY to the client (category `flow`),
    -- outside any arr: the arr never tracked it, so there is no queue item,
    -- no history record and no import to race. `client_name`/`client_hash`
    -- are the identity the CLIENT will know the download by — the trace
    -- builder matches the client's torrent against them to synthesise the
    -- row the arr's history will never carry. A NULL hash is honest: for an
    -- ed2k link the client's infohash is a translation we cannot predict.
    direct      INTEGER NOT NULL DEFAULT 0,
    client_name TEXT,
    client_hash TEXT
);
CREATE INDEX IF NOT EXISTS idx_own_grabs_title ON own_grabs (source, movie_id, episode_id);
CREATE INDEX IF NOT EXISTS idx_own_grabs_grabbed_at ON own_grabs (grabbed_at DESC);
-- v4: the "first time we saw this candidate in this condition" reference. Same
-- migration discipline as v2/v3: `CREATE TABLE IF NOT EXISTS` inside the script
-- `init_db` runs on every start, so a real v3 file gains the table with no ALTER
-- and the version bump only records it.
--
-- Why it exists: the sweep's grace window ("the download finished and the arr
-- never noticed") cannot be measured from the trace. Its only timestamp is the
-- grab `date`, which PRECEDES the download, so starting the clock there would
-- race the arr (D2). The reference has to be persisted the first time we observe
-- the condition. Ours, unlike the arr's, starts where it should.
--
-- `stage` is part of the identity, not decoration: a download that moves from
-- `downloading` to `downloaded` is a NEW condition, and its window must start at
-- that transition. `note_auto_copy_seen` resets `first_seen_at` when it changes.
CREATE TABLE IF NOT EXISTS auto_copy_seen (
    key           TEXT PRIMARY KEY,
    stage         TEXT NOT NULL,
    first_seen_at REAL NOT NULL
);
-- v5: append-only log of auto-copy DECISION TRANSITIONS — one row each time a
-- candidate's outcome CHANGES. Same migration discipline as v2/v3/v4:
-- `CREATE TABLE IF NOT EXISTS` inside the script `init_db` runs on every start,
-- so a real v4 file gains the table with no ALTER and the version bump only
-- records it.
--
-- Why a transition log and not a row per sweep: a sweep can run every 15
-- minutes, so a row per sweep would bury the interesting line under thousands
-- of identical "wait" rows. One row per change keeps the history readable.
--
-- Why `wait` and `skip` are logged too: they are the answer to "why did it NOT
-- copy this?", which is the most common outcome and the least explained. This
-- does NOT contradict "`WAIT` writes nothing": that rule governs the handled
-- MARKER (`auto_copy_handled`), which exists to stop a second copy. A log row
-- claims nothing and blocks nothing — it only records that the outcome was
-- observed to be `wait`/`skip` at that instant. The marker and the log have
-- different jobs and the difference is deliberate.
--
-- The stored `decision` is the sweep's OUTCOME, not the raw policy verdict: the
-- action when there is one (`copied`/`proposed`/`failed`) and the policy's
-- decision otherwise (`wait`/`skip`). One field, so the UI needs no second
-- lookup — and the `proposed` -> `copied` transition (safe mode turned off) is
-- exactly the kind of change worth a row.
CREATE TABLE IF NOT EXISTS auto_copy_log (
    id        INTEGER PRIMARY KEY AUTOINCREMENT,
    key       TEXT NOT NULL,
    source    TEXT,
    title     TEXT,
    decision  TEXT NOT NULL,
    reason    TEXT,
    at        REAL NOT NULL
);

-- v7: retention clock for downloaded files. One row per file we have ever
-- observed, written the FIRST time only: `first_seen_at` is the reference the
-- retention window measures from, and refreshing it on every observation would
-- mean nothing ever reaches the window. Rows are pruned when the file is gone,
-- so the table tracks the disk instead of accumulating every download ever made.
--
-- Same migration discipline as v2-v6: `CREATE TABLE IF NOT EXISTS` inside a
-- script `init_db` runs on every start, so an older file simply gains the
-- table and the version bump only records it.
CREATE TABLE IF NOT EXISTS amule_downloads (
    path          TEXT PRIMARY KEY,
    first_seen_at REAL NOT NULL
);

-- v10: one row per acknowledged blocked-import incident (C-02 "limpiar").
-- The stage is derived from the arr queue on every poll, so the arr keeps
-- reporting the block however the operator feels about it; what can be
-- durable is the acknowledgement itself. Keyed by the incident key the
-- route derives (identity + queue entry), never by stage, so a re-block
-- under a new queue entry is a new incident and shows again.
--
-- Same migration discipline as v2-v9: `CREATE TABLE IF NOT EXISTS` inside the
-- script `init_db` runs on every start, so an older file simply gains the
-- table and the version bump only records it.
CREATE TABLE IF NOT EXISTS blocked_acks (
    key         TEXT PRIMARY KEY,
    acked_at    REAL NOT NULL
);
-- v11: the direct Torznab indexer registry («indexadores-directos» T3/S2).
-- Same migration discipline as v2-v10: `CREATE TABLE IF NOT EXISTS` inside
-- the script `init_db` runs on every start, so an older file simply gains the
-- table and the version bump only records it.
--
-- `api_key` is the indexer's third-party key: sealed at rest with the
-- `credentials.py` primitives whenever `FC_SECRET` is set (HANDOFF #209
-- precedent), plaintext otherwise — the same degradation
-- `prepare_for_storage` chooses. `key_salt` is the per-row salt it was
-- sealed with, stored here on purpose: the registry never touches
-- `settings.json` (S2), so its salt cannot live there either. The salt is
-- not secret (a password hash's salt never is). Every RESPONSE masks the
-- key regardless of the cipher — see the indexers section below.
CREATE TABLE IF NOT EXISTS indexers (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    name        TEXT NOT NULL,
    url         TEXT NOT NULL,
    api_key     TEXT DEFAULT '',
    key_salt    TEXT DEFAULT '',
    categories  TEXT DEFAULT '',
    enabled     INTEGER NOT NULL DEFAULT 1,
    created_at  REAL NOT NULL,
    updated_at  REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_auto_copy_log_newest ON auto_copy_log (at DESC, id DESC);
-- v12: persisted ffprobe results («ffprobe-masivo» T1/S1), keyed by the file's
-- identity (path + mtime + size): a row is served only while that identity holds.
-- Same migration discipline as v2-v11: `CREATE TABLE IF NOT EXISTS` inside the
-- script `init_db` runs on every start, so an older file simply gains the table
-- and the version bump only records it.
CREATE TABLE IF NOT EXISTS probe_results (path TEXT PRIMARY KEY, mtime REAL NOT NULL, size INTEGER NOT NULL, probe_json TEXT NOT NULL, analyzed_at REAL NOT NULL);
-- v13: what was already announced («avisos-descargas» S6). One row per
-- (download key, notice): `a` = the client finished, `b` = it landed in the
-- library. `attempts` is what makes a broken channel bounded — three tries and
-- it is given up on — and the row stays as the trace of the attempt.
-- Same migration discipline as v2-v12: `CREATE TABLE IF NOT EXISTS` inside the
-- script `init_db` runs on every start, so an older file simply gains the table
-- and the version bump only records it.
CREATE TABLE IF NOT EXISTS download_notices (
    key         TEXT NOT NULL,
    notice      TEXT NOT NULL,
    ok          INTEGER NOT NULL DEFAULT 0,
    attempts    INTEGER NOT NULL DEFAULT 0,
    updated_at  REAL NOT NULL,
    PRIMARY KEY (key, notice)
);
-- v14: what a rename turned a file INTO. The candidate list only shows files
-- that are out of template, so a renamed file leaves the screen entirely; no
-- row here would mean "it is gone" and "it was never there" look the same.
-- `src` is kept because the old name is the only way to recognise the change,
-- and `origin` because a hand rename and a batch rename are different acts.
CREATE TABLE IF NOT EXISTS rename_log (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    src        TEXT NOT NULL,
    dst        TEXT NOT NULL,
    movie_id   INTEGER,
    origin     TEXT NOT NULL,
    renamed_at REAL NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_rename_log_at ON rename_log (renamed_at DESC);
-- v15: the movie ↔ class ↔ proving-file relation («release-chips» S4): the
-- catalogue answers from here instead of re-walking the folders every load.
-- The sentinel `label=''` row is «verificado sin clases» — without it a
-- chipless movie would look like a miss and be re-walked forever. Same
-- migration discipline as v2-v14: `CREATE TABLE IF NOT EXISTS` inside the
-- script `init_db` runs on every start; the version bump only records it.
CREATE TABLE IF NOT EXISTS movie_classes (
    movie_path  TEXT NOT NULL,
    label       TEXT NOT NULL,
    file_path   TEXT NOT NULL,
    verified_at REAL NOT NULL,
    PRIMARY KEY (movie_path, label)
);
"""

# Columns mirrored from the in-memory op. Kept explicit so an unexpected key
# cannot silently reshape the table.
_COLUMNS = (
    "id", "type", "name", "src", "dst", "status", "detail", "import_status",
    "arr_source", "movie_id", "series_id", "size_bytes", "copied_bytes",
    "files_total", "files_done", "created_at", "started_at", "finished_at",
)
_OPERATIONS_SELECT = ", ".join(_COLUMNS)
_OWN_GRAB_SELECT = (
    "id, source, movie_id, episode_id, series_id, guid, indexer_id, "
    "grabbed_at, destination, quality, direct, client_name, client_hash"
)
_AUTO_COPY_LOG_SELECT = "id, key, source, title, decision, reason, at"
_INDEXER_SELECT = (
    "id, name, url, api_key, key_salt, categories, enabled, created_at, updated_at"
)

_conn: sqlite3.Connection | None = None
_lock = threading.RLock()


def _default_path() -> Path:
    return Path(os.environ.get("CONFIG_DIR", "/app/config")) / "history.db"


def _has_column(conn: sqlite3.Connection, table: str, column: str) -> bool:
    """Whether ``table`` already carries ``column``. PRAGMA rows are
    ``(cid, name, type, notnull, dflt_value, pk)``.

    `table` is never user input — it is a literal from this module — so the
    interpolation cannot be an injection path.
    """
    return any(row[1] == column for row in conn.execute(f"PRAGMA table_info({table})"))


def _apply_migrations(conn: sqlite3.Connection, from_version: int) -> None:
    """Apply the per-version changes ``SCHEMA`` cannot express.

    Tables added by later versions arrive for free: ``executescript(SCHEMA)``
    runs ``CREATE TABLE IF NOT EXISTS`` on every start, so an older file simply
    gains them and the version bump only records it. A new COLUMN on an existing
    table is different — ``CREATE TABLE IF NOT EXISTS`` is a no-op once the table
    exists — so v6 needs the explicit ``ALTER`` below. The ``_has_column`` guard
    makes it idempotent: a fresh database, whose ``SCHEMA`` already created the
    table WITH the column, skips it instead of raising duplicate-column.
    """
    if from_version < 6 and not _has_column(conn, "own_grabs", "destination"):
        conn.execute("ALTER TABLE own_grabs ADD COLUMN destination TEXT")
    if from_version < 8 and not _has_column(conn, "own_grabs", "quality"):
        conn.execute("ALTER TABLE own_grabs ADD COLUMN quality TEXT")
    if from_version < 9 and not _has_column(conn, "own_grabs", "direct"):
        conn.execute("ALTER TABLE own_grabs ADD COLUMN direct INTEGER NOT NULL DEFAULT 0")
    if from_version < 9 and not _has_column(conn, "own_grabs", "client_name"):
        conn.execute("ALTER TABLE own_grabs ADD COLUMN client_name TEXT")
    if from_version < 9 and not _has_column(conn, "own_grabs", "client_hash"):
        conn.execute("ALTER TABLE own_grabs ADD COLUMN client_hash TEXT")


def init_db(path: Path | None = None) -> None:
    """Open the database and apply the schema. Safe to call more than once."""
    global _conn

    target = Path(path) if path else _default_path()
    with _lock:
        if _conn is not None:
            return
        conn = None
        try:
            # The mkdir can raise OSError (unwritable or missing config
            # directory) and connect can raise sqlite3.Error. Both must degrade,
            # never raise: this runs in the app lifespan, so an escaping error
            # would stop the whole server from starting over a HISTORY database.
            target.parent.mkdir(parents=True, exist_ok=True)
            conn = sqlite3.connect(target, check_same_thread=False)
            # WAL lets readers work while a write is in flight.
            conn.execute("PRAGMA journal_mode=WAL")
            conn.execute("PRAGMA synchronous=NORMAL")
            # row_factory is a sqlite3 hook: it makes every row subscriptable by
            # column name, which `dict(row)` below depends on. Static analysis
            # cannot see the call, so vulture reports it as unused.
            conn.row_factory = sqlite3.Row  # noqa
            conn.executescript(SCHEMA)

            version = conn.execute("PRAGMA user_version").fetchone()[0]
            if version < SCHEMA_VERSION:
                _apply_migrations(conn, version)
                conn.execute(f"PRAGMA user_version={SCHEMA_VERSION}")
            conn.commit()
            _conn = conn
            log.info("History database ready at %s (schema v%d)", target, SCHEMA_VERSION)
        except (OSError, sqlite3.Error) as exc:
            # Never take the app down over history: it is a record, not a
            # requirement for copying files.
            log.warning("History database unavailable at %s: %s", target, exc)
            if conn is not None:
                conn.close()
            _conn = None


def record_operation(op: dict) -> None:
    """Insert or update one operation. Missing fields default sensibly."""
    with _lock:
        if _conn is None:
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
        # A finished operation gets an end timestamp unless one is already set.
        if row["status"] in ("done", "failed", "cancelled") and not row["finished_at"]:
            row["finished_at"] = time.time()

        placeholders = ", ".join(f":{c}" for c in _COLUMNS)
        # COALESCE keeps a stored value when the incoming one is NULL, so a
        # partial update can never silently wipe data (for example dropping the
        # movie_id that links the operation to its library entry). The live op
        # dict is always complete today; this guards the next caller.
        updates = ", ".join(
            f"{c}=COALESCE(excluded.{c}, operations.{c})" for c in _COLUMNS if c != "id"
        )
        try:
            _conn.execute(
                f"INSERT INTO operations ({', '.join(_COLUMNS)}) VALUES ({placeholders}) "
                f"ON CONFLICT(id) DO UPDATE SET {updates}",
                row,
            )
            _conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not record operation %s: %s", row["id"], exc)


def recent_operations(limit: int = 10, offset: int = 0, status: str | None = None) -> list[dict]:
    """Most recent operations, newest first."""
    with _lock:
        if _conn is None:
            return []
        sql = f"SELECT {_OPERATIONS_SELECT} FROM operations"
        params: list = []
        if status:
            sql += " WHERE status = ?"
            params.append(status)
        sql += " ORDER BY created_at DESC LIMIT ? OFFSET ?"
        params.extend([limit, offset])
        try:
            return [dict(row) for row in _conn.execute(sql, params).fetchall()]
        except sqlite3.Error as exc:
            log.warning("Could not read operation history: %s", exc)
            return []


def get_operation(op_id: str) -> dict | None:
    """One operation by id, or None. How the complete-route reaches a row whose
    in-memory queue died with the process."""
    with _lock:
        if _conn is None:
            return None
        try:
            row = _conn.execute(
                f"SELECT {_OPERATIONS_SELECT} FROM operations WHERE id = ?", (str(op_id),)
            ).fetchone()
            return dict(row) if row else None
        except sqlite3.Error as exc:
            log.warning("Could not read operation %s: %s", op_id, exc)
            return None


# ── Auto-copy idempotency markers ────────────────────────────────────────────
#
# One row per candidate the app evaluated. The key is `auto_copy_key`'s output.
# Without a durable record, the window between "copied" and "the arr sees it" (a
# rescan/refresh is not instant) would make the next sweep copy the same file
# again. The module that fails must never be the reason the app goes down, so
# both functions follow the same degrade-not-raise discipline as the rest of the
# module.

#: Stored `decision` value that means the app ACTUALLY acted.
#:
#: `is_auto_copy_handled` counts only rows carrying this value. The marker's
#: question is "did the app actually copy this?", not "is there a row?". A
#: SAFE_MODE sweep records its proposal under a different decision, and a failed
#: dispatch under another; neither may count as handled:
#:
#:   - If a proposal counted, turning safe mode off would make the next sweep
#:     believe the work was done and silently never act — the proposal would
#:     become a permanent lie.
#:   - If a failed dispatch counted, one transient failure would forbid the
#:     retry the operation needs.
#:
#: Before this, `is_auto_copy_handled` returned True for ANY row. The driver
#: (T6) needs the distinction, so the semantics were corrected here. The driver
#: owns the labels it writes for the other two outcomes.
DECISION_ACTIONED = "copy"


def mark_auto_copy(
    key: str,
    *,
    source: str,
    title: str | None = None,
    decision: str,
    reason: str | None = None,
) -> None:
    """Record the outcome for this key. Re-marking is an upsert, not an error.

    `decision` distinguishes an action taken (`DECISION_ACTIONED`) from a
    proposal made under safe mode (`DECISION_PROPOSED`) or a failed dispatch
    (`DECISION_FAILED`); only the first counts as handled when read back.
    """
    if not key:
        return
    with _lock:
        if _conn is None:
            return
        try:
            _conn.execute(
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
            _conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not mark auto-copy %s: %s", key, exc)


def is_auto_copy_handled(key: str) -> bool:
    """Whether an ACTIONED marker exists for this key.

    Only a row recorded as `DECISION_ACTIONED` counts. A SAFE_MODE proposal or
    a failed dispatch must not read as handled, or the earlier sweep's intent
    would suppress the later copy that is actually due — exactly the failure the
    marker exists to prevent.

    Degrades to False when the store is unreadable: the honest reading is "not
    handled", whose worst case is a repeated copy. Reporting True would silently
    skip a copy that is actually due.
    """
    if not key:
        return False
    with _lock:
        if _conn is None:
            return False
        try:
            row = _conn.execute(
                "SELECT 1 FROM auto_copy_handled WHERE key = ? AND decision = ?",
                (key, DECISION_ACTIONED),
            ).fetchone()
            return row is not None
        except sqlite3.Error as exc:
            log.warning("Could not read auto-copy marker %s: %s", key, exc)
            return False


# ── Own-grab registry (T5) ───────────────────────────────────────────────────
#
# One row per grab the APP launched, so a later sweep can tell whether a grab in
# the arr's history is one we asked for (decision D3). Same degrade-not-raise
# discipline as the rest of the module: this runs inside a request handler, and
# a history failure must never take the app down nor turn a successful grab into
# a failed response.
#
# The reader T5 deliberately left out lives below: its only consumer is the T6
# driver, so it was not written until the driver existed. The contract T5 wrote
# down is honoured exactly: `list_own_grabs(...) -> list[dict]` with the
# own_grabs columns (id, source, movie_id, episode_id, series_id, guid,
# indexer_id, grabbed_at, destination) as plain dicts, newest first, ready to
# hand straight to `auto_copy.matches_own_grab(trace, own_grabs)`.


def list_own_grabs(since: float, limit: int = 200) -> list[dict]:
    """Own-grab rows grabbed at or after `since`, newest first, as plain dicts.

    `since` bounds the read: a trace's `date` is fixed at the arr's grab instant,
    so a grab the app launched can still be matched hours later, and the caller
    chooses how far back that is worth loading. Degrades to [] when the store is
    unavailable — the caller treats that as "no grab is provably ours", and the
    policy then skips instead of copying something nobody asked for (D3).
    """
    with _lock:
        if _conn is None:
            return []
        try:
            rows = _conn.execute(
                f"SELECT {_OWN_GRAB_SELECT} FROM own_grabs WHERE grabbed_at >= ? "
                "ORDER BY grabbed_at DESC LIMIT ?",
                (since, limit),
            ).fetchall()
            return [dict(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read own grabs: %s", exc)
            return []


def own_grabs_latest_rows(since: float) -> dict[tuple[str, str, int], dict]:
    """Newest own-grab row per title, carrying both WHEN and WHERE.

    The single reader behind every own-grab mark. It returns full rows rather
    than only the instant so a surface can render the date and the destination
    from ONE row: mixing a date from one grab with a folder from another is the
    exact wrong answer this shape makes impossible.

    There is deliberately NO ``LIMIT``: the sibling reader `list_own_grabs` caps
    at 200 rows, and applying a cap here would silently drop marks for every
    title past it. A dropped mark reads as "never requested", which is a wrong
    answer on screen, and a wrong answer is worse than a slower query. The
    result is bounded by how many distinct titles were grabbed in the window,
    not by the raw number of grabs.

    Keys are ``(source, kind, id)`` with ``kind`` in ``{"movie", "episode",
    "series"}``. The kind is part of the key because a movie, an episode and a
    series can carry the same numeric id and must not collide.

    One row can contribute MORE THAN ONE key: an episode grab records both the
    episode and its series, because the "Todas" tab shows series cards and a
    series card has to read "we asked for something from this series". Rows are
    read oldest-first and a later row overwrites an earlier one, so the series
    mark is the newest episode grab for that series even though one series is a
    single key shared by many episodes; `id` breaks same-instant ties so the
    winner is deterministic.

    A row with no movie, episode or series id cannot be keyed and is skipped.

    Degrades to ``{}`` when the store is unavailable: the caller treats that as
    "no marks", which is the safe direction — an unmarked card is the status quo
    and never a claim that the title was not requested.
    """
    with _lock:
        if _conn is None:
            return {}
        try:
            rows = _conn.execute(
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
        # movie_id wins when both are set, matching how the app records a grab:
        # a movie grab carries no episode.
        if row["movie_id"] is not None:
            keys.append((source, "movie", int(row["movie_id"])))
        elif row["episode_id"] is not None:
            keys.append((source, "episode", int(row["episode_id"])))
        # Independent of the branch above: an episode grab also marks its series.
        if row["series_id"] is not None:
            keys.append((source, "series", int(row["series_id"])))
        for key in keys:
            marks[key] = {"grabbed_at": grabbed_at, "destination": destination}
    return marks


def own_grabs_latest_map(
    since: float,
    *,
    rows: dict[tuple[str, str, int], dict] | None = None,
) -> dict[tuple[str, str, int], float]:
    """Latest own-grab instant per title, for callers that only need the date.

    A projection of `own_grabs_latest_rows`, not a second query, so the instant
    and the destination a surface renders can never come from two different
    rows. Pass `rows` when the caller already read them (a route that also
    renders the destination) so one request reads the store once instead of
    twice; the default re-reads for the date-only callers.
    """
    if rows is None:
        rows = own_grabs_latest_rows(since)
    return {key: row["grabbed_at"] for key, row in rows.items()}


def own_grabs_for(source: str, kind: str, item_id: int) -> list[dict]:
    """Every own-grab row for ONE title, oldest first, as plain dicts.

    The full history behind a single mark: a movie can have been grabbed at
    1080p into the library and later at 2160p into `path_4k`, and a surface
    answering "what do we already have?" must see BOTH — collapsing to the
    newest row would hide the first grab, and a missing grab reads as "we
    never downloaded this", which authorizes downloading it again. The reader
    returns full rows rather than a projection because the caller renders
    `quality`, `destination` and `grabbed_at` from the SAME row, for the reason
    `own_grabs_latest_rows` gives: mixing a field from one grab with a field
    from another is exactly the wrong answer that shape makes impossible.

    Keyed identically to `own_grabs_latest_rows`: ``(source, kind, id)`` with
    ``kind`` in ``{"movie", "episode", "series"}``. ``movie_id`` wins when a
    row somehow carries both ids, and a series key matches every episode grab
    of that series — so a row is findable under exactly the keys that reader
    would assign it, and the two surfaces can never disagree about which rows
    belong to a title. An unknown ``kind`` raises ValueError: returning ``[]``
    would claim "never grabbed", and that is the wrong answer a typo must not
    be able to produce.

    There is deliberately NO ``LIMIT`` and NO time window: every other reader
    bounds its read (`list_own_grabs` caps at 200 rows, the mark readers bound
    themselves to a lookback), and any bound here would silently drop a grab
    of THIS title. A dropped grab reads as "we never downloaded this" — the
    wrong answer that lets someone download it twice. The result is bounded by
    how many times this title was grabbed, which is small.

    Degrades to ``[]`` when the store is unavailable or the read fails, like
    every other reader here — never raises.
    """
    column = {
        "movie": "movie_id = ?",
        # `movie_id` wins when both are set, matching the keying above: a row
        # keyed as a movie must not ALSO surface under an episode key.
        "episode": "movie_id IS NULL AND episode_id = ?",
        "series": "series_id = ?",
    }.get(kind)
    if column is None:
        raise ValueError(f"unknown own-grab kind: {kind!r}")
    with _lock:
        if _conn is None:
            return []
        try:
            rows = _conn.execute(
                f"SELECT {_OWN_GRAB_SELECT} FROM own_grabs WHERE source = ? AND {column} "
                "ORDER BY grabbed_at ASC, id ASC",
                (source, item_id),
            ).fetchall()
            return [dict(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read own grabs for %s/%s/%s: %s", source, kind, item_id, exc)
            return []


def record_own_grab(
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
    """Record one grab this app launched. Best-effort: never raises.

    `guid` is audit only: the release guid cannot be matched against the arr's
    history (see the schema comment). Matching is by title id + time.

    `destination` is the folder the user picked for THIS release, or ``None``
    for the arr's library. ``None``/NULL is the whole "library" meaning — there
    is deliberately no sentinel string, so a later reader can treat a missing
    value as the default without decoding a magic word. The route validates the
    path before it reaches here; this writer only stores it.

    `quality` is Radarr's quality name for the grabbed release. ``None`` means
    unknown and MUST stay unknown: substituting a guess would put it in a
    filename later, which is far harder to notice than an empty cell.

    ``direct`` marks a download added straight to the client under this app's
    own category: the arr never saw it. ``client_name``/``client_hash`` are how
    the client will know it — the trace builder joins the client's torrent on
    them, because no arr history row will ever exist for it.
    """
    with _lock:
        if _conn is None:
            return
        try:
            _conn.execute(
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
            _conn.commit()
        except (sqlite3.Error, TypeError, ValueError) as exc:
            # Broader than the other writers on purpose: the caller is a request
            # handler that has ALREADY grabbed successfully, so an escaping error
            # would turn a completed grab into an HTTP 500.
            log.warning("Could not record own grab (%s/%s): %s", source, guid, exc)


# ── First-seen reference for the grace window (T10) ──────────────────────────
#
# The durable half of "wait N minutes before acting". The sweep cannot derive
# this instant from the trace (its `date` is the grab, which precedes the
# download), so the reference is persisted here the first time a candidate is
# seen in a given condition. See the schema comment on `auto_copy_seen`.


def remember_downloads(paths: list[str], *, now: float | None = None) -> dict[str, float]:
    """First-seen instant for each of `paths`, recording `now` for the new ones.

    Existing rows are **never** updated, and that is the whole point: a sweep
    that refreshed the clock on every observation would mean nothing ever
    reached the retention window.

    Returns `{}` when the store is unavailable, so the caller reports no ages
    rather than inventing them — the safe direction, because an invented age
    could justify deleting a file that was never actually kept for a week.
    """
    if not paths:
        return {}
    stamp = time.time() if now is None else now
    with _lock:
        if _conn is None:
            return {}
        try:
            _conn.executemany(
                "INSERT OR IGNORE INTO amule_downloads (path, first_seen_at) VALUES (?, ?)",
                [(p, stamp) for p in paths],
            )
            _conn.commit()
            out: dict[str, float] = {}
            # Chunked: SQLite caps bound parameters per statement.
            for i in range(0, len(paths), 400):
                chunk = paths[i:i + 400]
                rows = _conn.execute(
                    "SELECT path, first_seen_at FROM amule_downloads "
                    f"WHERE path IN ({','.join('?' * len(chunk))})",
                    chunk,
                ).fetchall()
                out.update((r[0], float(r[1])) for r in rows)
            return out
        except sqlite3.Error as exc:
            log.warning("Could not record download first-seen: %s", exc)
            return {}


def prune_downloads(directory: str, keep: set[str]) -> None:
    """Drop the rows under `directory` whose file no longer exists.

    Without this the table would outlive every download ever made. One pass
    over the (already small, because it is pruned) table keeps it tracking
    the disk instead of accumulating history nobody asked for.
    """
    prefix = directory.rstrip("/") + "/"
    with _lock:
        if _conn is None:
            return
        try:
            rows = _conn.execute("SELECT path FROM amule_downloads").fetchall()
            stale = [(r[0],) for r in rows
                     if r[0].startswith(prefix) and r[0] not in keep]
            if stale:
                _conn.executemany("DELETE FROM amule_downloads WHERE path = ?", stale)
                _conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not prune download first-seen rows: %s", exc)


def note_auto_copy_seen(
    key: str, stage: str, *, seen_at: float | None = None
) -> float:
    """Record and return the instant `key` was first seen in `stage`.

    The return value is the reference the caller must measure the grace window
    from, and its semantics are the whole point:

      - new key            → store `seen_at` (default: now) and return it;
      - same key, same stage → keep the stored instant and return THAT, so a
        later sweep can still see that the window has elapsed;
      - same key, different stage → the condition changed, so reset the instant
        to `seen_at` and return it: a download moving from `downloading` to
        `downloaded` starts its window at the transition, not when it was first
        seen at all.

    One atomic upsert, not a read then a write: two concurrent sweeps must not
    both see "new" and reset each other's window. The single statement below
    both stores and returns the effective value.

    Degrades to `seen_at` when the store is unavailable. That reads as "the
    window just started", so the caller waits instead of acting — the safe
    direction, because acting on a missing reference would race the arr (D2).
    """
    when = time.time() if seen_at is None else seen_at
    if not key:
        return when
    with _lock:
        if _conn is None:
            return when
        try:
            row = _conn.execute(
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
            _conn.commit()
            return float(row[0])
        except sqlite3.Error as exc:
            log.warning("Could not note auto-copy first seen %s: %s", key, exc)
            return when


# ── Decision-transition log (T7) ─────────────────────────────────────────────
#
# The append-only counterpart of the marker above. The marker answers "is the
# work done?" and is state; this log answers "what changed, and why?" and is
# history. Same degrade-not-raise discipline as the rest of the module: a store
# failure must never take down a sweep nor turn the endpoint into a 500.


def latest_auto_copy_decisions() -> dict[str, str]:
    """The most recent logged outcome per key, in ONE grouped query for all keys.

    The sweep reads this once per run, so the transition check costs one query
    per sweep instead of one per trace. Keys with no row yet are simply absent,
    which the caller reads as "no previous outcome".

    Degrades to ``{}`` when the store is unavailable: the caller then treats
    every candidate as new, and because the writer is a no-op too, nothing is
    silently lost by the missing map.
    """
    with _lock:
        if _conn is None:
            return {}
        try:
            rows = _conn.execute(
                "SELECT key, decision FROM auto_copy_log "
                "WHERE id IN (SELECT MAX(id) FROM auto_copy_log GROUP BY key)"
            ).fetchall()
            return {row["key"]: row["decision"] for row in rows}
        except sqlite3.Error as exc:
            log.warning("Could not read last auto-copy decisions: %s", exc)
            return {}


def log_auto_copy_decision(
    key: str,
    *,
    source: str,
    title: str | None = None,
    decision: str,
    reason: str | None = None,
) -> None:
    """Append one row when this key's last logged decision differs.

    An identical repeated outcome appends NOTHING. Without that rule a sweep
    every 15 minutes would bury the interesting transition under thousands of
    identical rows — the whole reason this is a transition log and not a row per
    sweep.

    One statement, not a read followed by a write: the "last decision per key"
    is a grouped subquery inside the INSERT, so two writers cannot both observe
    the old value and both append. The subquery covers all keys — the same shape
    the sweep's batched read uses — while the writer keeps its own check so its
    contract holds for any caller.
    """
    if not key:
        return
    with _lock:
        if _conn is None:
            return
        try:
            _conn.execute(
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
            _conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not log auto-copy decision %s: %s", key, exc)


def recent_auto_copy_log(limit: int = 20) -> list[dict]:
    """The log's newest-first rows as plain dicts.

    ``limit`` is clamped to a sane range: a negative value means "no limit" in
    SQLite, so an unchecked query parameter could dump the whole log. Degrades
    to ``[]`` when the store is unavailable; the endpoint reports that honestly
    instead of turning it into a 500.
    """
    limit = max(1, min(int(limit), 200))
    with _lock:
        if _conn is None:
            return []
        try:
            rows = _conn.execute(
                f"SELECT {_AUTO_COPY_LOG_SELECT} FROM auto_copy_log ORDER BY at DESC, id DESC LIMIT ?",
                (limit,),
            ).fetchall()
            return [dict(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read auto-copy log: %s", exc)
            return []


def store_available() -> bool:
    """Whether the history database is open.

    The reader's ``[]`` cannot tell "nothing logged yet" from "store down", and
    the endpoint must report those differently, so it asks this instead of
    guessing from an empty list.
    """
    with _lock:
        return _conn is not None


def acknowledge_blocked(key: str) -> bool:
    """Record that the operator cleared one blocked-import incident (C-02).

    Idempotent: re-acknowledging the same incident refreshes nothing but the
    timestamp, which is what "one click" should cost. Returns ``False`` when
    the store is unavailable — the route reports that honestly instead of
    claiming a clear that would not survive the next poll.
    """
    with _lock:
        if _conn is None:
            return False
        try:
            _conn.execute(
                "INSERT OR REPLACE INTO blocked_acks (key, acked_at) VALUES (?, ?)",
                (key, time.time()),
            )
            _conn.commit()
            return True
        except sqlite3.Error as exc:
            log.warning("Could not acknowledge blocked trace %s: %s", key, exc)
            return False


def blocked_acks() -> set[str]:
    """Every acknowledged blocked-import incident key.

    Degrades to ``set()`` when the store is down: an unreadable acknowledgement
    list must show the blocked traces again, never hide them — hiding what you
    cannot read is the failure mode that loses a real blockage.
    """
    with _lock:
        if _conn is None:
            return set()
        try:
            return {row[0] for row in _conn.execute("SELECT key FROM blocked_acks")}
        except sqlite3.Error as exc:
            log.warning("Could not read blocked acknowledgements: %s", exc)
            return set()


# ── Probe results («ffprobe-masivo» T1/S1) ───────────────────────────────────


def save_probe_result(path: str, probe: dict) -> None:
    """Persist one successful probe against the file's identity (S1).

    Best-effort: a vanished file or a down store drops the record silently.
    """
    with _lock:
        if _conn is None:
            return
        try:
            stat = os.stat(path)
        except OSError:
            return
        try:
            _conn.execute(
                "INSERT OR REPLACE INTO probe_results (path, mtime, size, probe_json, analyzed_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (path, stat.st_mtime, stat.st_size, json.dumps(probe), time.time()),
            )
            _conn.commit()
        except (sqlite3.Error, TypeError, ValueError) as exc:
            log.warning("Could not persist probe result %s: %s", path, exc)


def get_probe_result(path: str) -> dict | None:
    """The persisted probe for ``path``, served only while its identity holds (S1).

    Stale, missing and corrupt rows answer None — the caller re-probes.
    """
    with _lock:
        if _conn is None:
            return None
        try:
            stat = os.stat(path)
        except OSError:
            return None
        try:
            row = _conn.execute(
                "SELECT mtime, size, probe_json FROM probe_results WHERE path = ?",
                (path,),
            ).fetchone()
        except sqlite3.Error as exc:
            log.warning("Could not read probe result %s: %s", path, exc)
            return None
        # Exact == is the staleness test on purpose: float64 mtime and int size
        # roundtrip REAL/INTEGER unchanged, so any difference is a real change.
        if row is None or row["mtime"] != stat.st_mtime or row["size"] != stat.st_size:
            return None
        try:
            return json.loads(row["probe_json"])
        except (json.JSONDecodeError, TypeError, ValueError):
            return None


# ── indexers — the direct Torznab registry («indexadores-directos» T3) ────────
#
# Two views of the same rows, and the difference is load-bearing (risk 2:
# these are THIRD-PARTY api keys). Everything that builds an API response
# reads through the masked view; the only function that hands out a plaintext
# key is `indexers_raw`, which exists for the CALL paths (the `t=caps` probe
# today, T4's search fan-out next) and must never be used to build a
# response. No public/list path returns a raw key — that is pinned by tests.


def _seal_api_key(raw: str) -> tuple[str, str]:
    """The stored form of a key and the per-row salt it was sealed with.

    Generic `credentials.py` primitives (the HANDOFF #209 precedent). Without
    `FC_SECRET` nothing is encrypted — exactly what `prepare_for_storage`
    chooses — and the key still never leaves in a response, because the mask
    is independent of the cipher. The salt is per-row, like a password
    hash's: the registry must not touch `settings.json` (S2), so it cannot
    borrow `ensure_encryption_salt`'s salt from there either.
    """
    if not raw:
        return "", ""
    secret = credentials.encryption_secret()
    if not secret:
        return raw, ""
    salt = credentials.new_salt()
    return credentials.encrypt_secret(raw, secret, salt), salt


def _open_api_key(stored: str, salt: str) -> str | None:
    """The plaintext key, `""` when there is none, `None` when unreadable.

    `None` rather than a wrong value: a rotated `FC_SECRET` must surface as
    "cannot decrypt", never as a credential sent to an indexer — the
    `decrypt_secret` contract, where `None` forces the caller to decide.
    A legacy plaintext row (written before any secret existed) stays
    readable, same as `prepare_for_use`.
    """
    if not stored:
        return ""
    if not credentials.is_encrypted(stored):
        return stored
    return credentials.decrypt_secret(stored, credentials.encryption_secret(), salt)


def _mask_api_key(raw: str | None) -> str:
    """The `routes/settings.py:122-128` mask: `****` plus the last characters.

    `None` (unreadable ciphertext) masks as a plain `****`: the UI may show
    that a key EXISTS, never anything derived from what is stored.
    """
    if raw is None:
        return "****"
    if not raw:
        return ""
    return "****" + raw[-4:] if len(raw) > 4 else "****"


def _indexer_public(row: sqlite3.Row) -> dict:
    """One row as every API consumer may see it: key masked, fields explicit.

    The dict is built key by key on purpose — a `dict(row)` would let a
    future column (a second secret, a token) leak into responses by default.
    """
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
    """One row as the CALL path needs it — plaintext key included."""
    return {
        "id": row["id"],
        "name": row["name"],
        "url": row["url"],
        "api_key": _open_api_key(row["api_key"] or "", row["key_salt"] or ""),
        "categories": row["categories"] or "",
    }


def indexers_list() -> list[dict]:
    """Every registered indexer, api_key MASKED — the public view."""
    with _lock:
        if _conn is None:
            return []
        try:
            rows = _conn.execute(f"SELECT {_INDEXER_SELECT} FROM indexers ORDER BY id").fetchall()
            return [_indexer_public(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read indexers: %s", exc)
            return []


def indexer_create(
    name: str,
    url: str,
    api_key: str = "",
    categories: str = "",
    enabled: int = 1,
) -> dict | None:
    """Register one indexer and answer its MASKED row, or `None`.

    `None` means the row was not written (store down or SQL failure); the
    route turns that into an honest 503 instead of claiming a save.
    """
    stored, salt = _seal_api_key(api_key)
    now = time.time()
    with _lock:
        if _conn is None:
            return None
        try:
            cursor = _conn.execute(
                "INSERT INTO indexers "
                "(name, url, api_key, key_salt, categories, enabled, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
                (name, url, stored, salt, categories, 1 if enabled else 0, now, now),
            )
            _conn.commit()
            row = _conn.execute(
                f"SELECT {_INDEXER_SELECT} FROM indexers WHERE id = ?", (cursor.lastrowid,)
            ).fetchone()
            return _indexer_public(row) if row is not None else None
        except sqlite3.Error as exc:
            log.warning("Could not create indexer %s: %s", name, exc)
            return None


def indexer_update(
    indexer_id: int,
    *,
    name: str | None = None,
    url: str | None = None,
    api_key: str | None = None,
    categories: str | None = None,
    enabled: int | None = None,
) -> dict | None:
    """Partial update, answering the MASKED row (or `None`).

    `api_key=None` keeps the stored key — the empty/masked-keep rule lives in
    the route, here "not given" simply means untouched. Passing one re-seals
    it with a fresh salt. The column names below are this module's own
    literals, never caller input, so the f-string cannot be an injection.
    """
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
    with _lock:
        if _conn is None:
            return None
        try:
            if _conn.execute(
                "SELECT id FROM indexers WHERE id = ?", (indexer_id,)
            ).fetchone() is None:
                return None
            assignments = [f"{column} = ?" for column in fields]
            assignments.append("updated_at = ?")
            params = [*fields.values(), time.time(), indexer_id]
            _conn.execute(
                f"UPDATE indexers SET {', '.join(assignments)} WHERE id = ?", params
            )
            _conn.commit()
            row = _conn.execute(
                f"SELECT {_INDEXER_SELECT} FROM indexers WHERE id = ?", (indexer_id,)
            ).fetchone()
            return _indexer_public(row) if row is not None else None
        except sqlite3.Error as exc:
            log.warning("Could not update indexer %s: %s", indexer_id, exc)
            return None


def indexer_delete(indexer_id: int) -> bool:
    """Drop one indexer. `False` when there was nothing to drop."""
    with _lock:
        if _conn is None:
            return False
        try:
            cursor = _conn.execute("DELETE FROM indexers WHERE id = ?", (indexer_id,))
            _conn.commit()
            return cursor.rowcount > 0
        except sqlite3.Error as exc:
            log.warning("Could not delete indexer %s: %s", indexer_id, exc)
            return False


def indexers_raw(*, indexer_id: int | None = None) -> list[dict]:
    """INTERNAL — rows WITH their plaintext api_key: the CALL paths only.

    Without `indexer_id`, the ENABLED rows only — a disabled indexer must
    never be queried, and this is the list T4 fans searches out to.
    `indexer_id` is the one deliberate opt-out: the «Probar» button has to
    work before (re-)enabling, and it answers that single row whatever its
    state.

    `api_key` is `""` when no key is configured and `None` when stored
    ciphertext cannot be decrypted (a rotated `FC_SECRET`): callers must
    treat `None` as a hard failure — never send it, never fall back to the
    ciphertext. Nothing may build an HTTP response from these rows.
    """
    with _lock:
        if _conn is None:
            return []
        try:
            if indexer_id is not None:
                rows = _conn.execute(
                    f"SELECT {_INDEXER_SELECT} FROM indexers WHERE id = ?", (indexer_id,)
                ).fetchall()
            else:
                rows = _conn.execute(
                    f"SELECT {_INDEXER_SELECT} FROM indexers WHERE enabled = 1 ORDER BY id"
                ).fetchall()
            return [_indexer_raw_row(row) for row in rows]
        except sqlite3.Error as exc:
            log.warning("Could not read indexers: %s", exc)
            return []


def mark_interrupted() -> int:
    """Mark operations left running by a restart as failed.

    An operation cannot survive the process that was copying the file, so
    leaving it "running" forever would be a lie. This is the honest record.
    """
    with _lock:
        if _conn is None:
            return 0
        try:
            cursor = _conn.execute(
                "UPDATE operations "
                "SET status='failed', "
                "    detail=COALESCE(detail, '') || ' (interrumpida por reinicio)', "
                "    finished_at=COALESCE(finished_at, ?) "
                "WHERE status IN ('pending', 'running')",
                (time.time(),),
            )
            _conn.commit()
            if cursor.rowcount:
                log.info("Marked %d interrupted operation(s) as failed", cursor.rowcount)
            return cursor.rowcount
        except sqlite3.Error as exc:
            log.warning("Could not mark interrupted operations: %s", exc)
            return 0


def notice_states(keys: list[tuple[str, str]]) -> dict[tuple[str, str], tuple[int, int]]:
    """`{(key, notice): (ok, attempts)}` for the ones this process has tried.

    `{}` when the store is unavailable, and that is the safe direction: an
    unknown notice is planned again. The worst case is one extra aviso; the
    opposite — treating "I don't know" as "already sent" — would swallow the
    aviso silently.
    """
    if not keys:
        return {}
    with _lock:
        if _conn is None:
            return {}
        try:
            out: dict[tuple[str, str], tuple[int, int]] = {}
            for chunk_start in range(0, len(keys), 200):
                chunk = keys[chunk_start:chunk_start + 200]
                rows = _conn.execute(
                    "SELECT key, notice, ok, attempts FROM download_notices WHERE "
                    + " OR ".join("(key = ? AND notice = ?)" for _ in chunk),
                    [value for pair in chunk for value in pair],
                ).fetchall()
                out.update({(r[0], r[1]): (int(r[2]), int(r[3])) for r in rows})
            return out
        except sqlite3.Error as exc:
            log.warning("Could not read download notices: %s", exc)
            return {}


def record_notice_attempt(key: str, notice: str, *, ok: bool) -> None:
    """Add one attempt. A success sticks; attempts keep counting either way."""
    with _lock:
        if _conn is None:
            return
        try:
            _conn.execute(
                "INSERT INTO download_notices (key, notice, ok, attempts, updated_at) "
                "VALUES (?, ?, ?, 1, ?) "
                "ON CONFLICT(key, notice) DO UPDATE SET "
                "  ok = MAX(ok, excluded.ok), "
                "  attempts = attempts + 1, "
                "  updated_at = excluded.updated_at",
                (key, notice, 1 if ok else 0, time.time()),
            )
            _conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not record download notice: %s", exc)


def record_rename(
    src: str, dst: str, *, movie_id: int | None = None, origin: str = "lote"
) -> None:
    """Guarda que `src` pasó a ser `dst` (S2). Nunca lanza.

    Un registro que poder perder es un registro que no se consulta: si la base
    no está, se avisa en el log y la operación sigue; el renombrado del disco ya
    ocurrió y no se deshace por no poder anotarlo.
    """
    with _lock:
        if _conn is None:
            return
        try:
            _conn.execute(
                "INSERT INTO rename_log (src, dst, movie_id, origin, renamed_at) "
                "VALUES (?, ?, ?, ?, ?)",
                (src, dst, movie_id, origin, time.time()),
            )
            _conn.commit()
        except sqlite3.Error as exc:
            log.warning("Could not record rename (%s -> %s): %s", src, dst, exc)


def recent_renames(limit: int = 200) -> list[dict]:
    """Los últimos renombrados, el más reciente primero. Sin base, `[]`.

    `exists` se mira aquí y no en la ruta: la vista tiene que decir que el
    destino ya no está en vez de ofrecer abrir una carpeta que no existe (S7).
    """
    with _lock:
        if _conn is None:
            return []
        try:
            rows = _conn.execute(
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


# ── Movie classes — the chips' relation («release-chips» S4) ─────────────────
#
# These helpers RAISE instead of degrading: the route fails open around them,
# and a swallow here would blur "the store is down" into "verified, nothing".
# The single exception is the event seam `invalidate_movie_classes_for`: a
# cache invalidation must never fail the file operation that triggered it.

#: The out-of-band safety net on top of the event invalidation (T8).
MOVIE_CLASSES_MAX_AGE = 24 * 3600


def fetch_movie_classes(paths) -> dict[str, dict]:
    """`{movie_path: {"verified_at": float, "files": {label: file_path}}}` for
    the paths that HAVE rows; an absent path is a miss. Unknown labels are
    dropped, never served — a corrupt row must not light a chip."""
    wanted = list(paths)
    if not wanted:
        return {}
    out: dict[str, dict] = {}
    with _lock:
        if _conn is None:
            raise sqlite3.Error("movie classes store unavailable")
        # Chunked: SQLite caps bound parameters per statement.
        for i in range(0, len(wanted), 400):
            chunk = wanted[i:i + 400]
            rows = _conn.execute(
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


def save_movie_classes(movie_path: str, files: dict, *, verified_at: float | None = None) -> None:
    """Replace `movie_path`'s rows atomically. `files` must map labels in
    `RESOLUTIONS` to proving paths; an empty mapping stores the sentinel row
    («verificado sin clases»). Anything else raises ValueError — an unvalidated
    label is never persisted."""
    unknown = set(files) - set(RESOLUTIONS)
    if unknown:
        raise ValueError(f"unknown movie-class labels: {sorted(unknown)}")
    stamp = time.time() if verified_at is None else float(verified_at)
    rows = (
        [(movie_path, label, files[label], stamp) for label in RESOLUTIONS if label in files]
        if files
        else [(movie_path, "", "", stamp)]
    )
    with _lock:
        if _conn is None:
            raise sqlite3.Error("movie classes store unavailable")
        try:
            _conn.execute("DELETE FROM movie_classes WHERE movie_path = ?", (movie_path,))
            _conn.executemany(
                "INSERT INTO movie_classes (movie_path, label, file_path, verified_at) "
                "VALUES (?, ?, ?, ?)",
                rows,
            )
            _conn.commit()
        except sqlite3.Error:
            _conn.rollback()
            raise


def invalidate_movie_classes(*paths: str) -> None:
    """Drop EVERY row of the movies whose relation `paths` may have changed.

    `paths` are the paths a file event just touched, as given. A movie is
    affected when its folder overlaps one of them (rule: its files changed),
    when a path its rows CITE does (the provenance was touched), or when one of
    them is named after its folder (`copy_matches` — a new copy arriving at a
    routing root, which cites nothing yet). Whole-movie deletes only: a single
    label row left behind would read later as «verified, that class is absent»
    and blank a chip. RAISES like `fetch_movie_classes`; the event seam wraps
    it.
    """
    touched = [p for p in paths if p]
    if not touched:
        return
    with _lock:
        if _conn is None:
            raise sqlite3.Error("movie classes store unavailable")
        rows = _conn.execute(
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
            # Chunked: SQLite caps bound parameters per statement.
            for i in range(0, len(dead), 400):
                chunk = dead[i:i + 400]
                _conn.execute(
                    "DELETE FROM movie_classes WHERE movie_path IN "
                    f"({','.join('?' * len(chunk))})",
                    chunk,
                )
            if dead:
                _conn.commit()
        except sqlite3.Error:
            _conn.rollback()
            raise


def invalidate_movie_classes_for(*paths: str) -> None:
    """The event seam (T8): invalidate after a file event, or nothing.

    NEVER raises — `sqlite3.Error`/`OSError` become a warning and a skip: a
    cache must never fail the file operation that triggered it.
    """
    try:
        invalidate_movie_classes(*paths)
    except (sqlite3.Error, OSError) as exc:
        log.warning("movie-classes invalidation skipped: %s", exc)


def close() -> None:
    global _conn
    with _lock:
        if _conn is not None:
            _conn.close()
            _conn = None
