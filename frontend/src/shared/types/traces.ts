import type { ServiceKey } from './services.ts'

/* ---- Trazas · el dato de Seguimiento (antes: Trazabilidad) ---- */

export type TraceStage =
  | 'downloading'
  | 'downloaded'
  | 'import_blocked'
  | 'importing'
  | 'sent'
  | 'failed'

export interface TraceTorrent {
  state: string | null
  progress: number
  category: string | null
  save_path: string | null
  current_path: string | null
  content_path: string | null
  size: number | null
}

export interface TraceQueue {
  state: string | null
  status: string | null
  output_path: string | null
  messages: string[]
}

export interface TraceIds {
  queue_id: number | null
  episode_id: number | null
  movie_id: number | null
  series_id: number | null
}

export interface Trace {
  source: ServiceKey
  title: string
  date: string | null
  indexer: string | null
  download_client: string | null
  download_client_host: string | null
  download_id: string
  matched_hash: string | null
  stage: TraceStage
  torrent: TraceTorrent | null
  expected_category: string | null
  category_ok: boolean | null
  paused: boolean
  ids: TraceIds
  destination: string | null
  queue: TraceQueue | null
}

/* ---- Acciones ---- */

export type ActionKey =
  | 'fix_category'
  | 'retry_import'
  | 'research'
  | 'pause'
  | 'resume'
  | 'cancel_download'
  | 'remove_queue'
  | 'delete_torrent'
  | 'fix_path_mapping'
  | 'copy_files'

export interface ActionMeta {
  key: ActionKey
  label: string
  description: string
  destructive: boolean
  scope: string
}

export interface ActionsResponse {
  actions: ActionMeta[]
  safe_mode: boolean
  available: ActionKey[]
}

export interface ActionStep {
  target: string
  ok: boolean
  detail: string
}

/** A copy refused before touching anything: the file does not belong in that folder. */
export interface CopyMismatch {
  file: string
  resolution: string
  destination: string
  suggested: string
}

export interface ActionResult {
  needs_confirmation?: boolean
  mismatch?: CopyMismatch
  action?: ActionKey
  label?: string
  destructive?: boolean
  ok: boolean
  steps?: ActionStep[]
  error?: string
  safe_mode?: boolean
}

export interface TraceSummary {
  downloading: number
  downloaded: number
  import_blocked: number
  failed: number
  sent: number
  category_mismatches: number
}

export interface TraceResponse {
  traces: Trace[]
  summary: TraceSummary
  indexer: string
  updated_at: number
}

export const STAGE_LABELS: Record<TraceStage, string> = {
  downloading: 'Descargando',
  downloaded: 'Descargada',
  import_blocked: 'Import bloqueado',
  importing: 'Importando',
  sent: 'Enviada',
  failed: 'Fallida',
}

/* ---- Auto-copy sweep ---- */

/** Per-trace verdict of the auto-copy policy (`auto_copy.py`). `copy` means the
 *  policy wants the download in the library; whether it acted depends on
 *  `safe_mode` and is read from the entry's `action`. */
export type AutoCopyDecision = 'copy' | 'wait' | 'skip'

/** What the driver did for an entry. `null` when it only decided (wait/skip). */
export type AutoCopyAction = 'copied' | 'proposed' | 'failed'

/** Mirrors `_zero_counts()` in `backend/auto_copy_driver.py`. `copy` counts the
 *  traces the policy wanted to copy; `copied`/`proposed`/`failed` break that
 *  set into what actually happened. */
export interface AutoCopySweepCounts {
  traces: number
  copy: number
  copied: number
  proposed: number
  wait: number
  skip: number
  failed: number
}

/** Mirrors `_entry()` in `backend/auto_copy_driver.py`. `reason` is user-facing
 *  Spanish text written to be read by a human. */
export interface AutoCopySweepEntry {
  key: string
  source: string
  title: string
  decision: AutoCopyDecision
  reason: string
  action: AutoCopyAction | null
  detail: string | null
}

/** Mirrors `_summary()` in `backend/auto_copy_driver.py`. `started_at` and
 *  `finished_at` are absent in the route's last-resort error body, and
 *  `counts` may be `{}` there, so callers must read counts defensively. */
export interface AutoCopySweepResult {
  ok: boolean
  running: boolean
  safe_mode: boolean | null
  detail: string
  counts: AutoCopySweepCounts
  entries: AutoCopySweepEntry[]
  errors: string[]
  started_at?: number | null
  finished_at?: number | null
  /** Unix seconds + which trigger ran it — the meta line Seguimiento paints. */
  swept_at?: number | null
  trigger?: 'manual' | 'auto' | null
}

/* ---- Auto-copy decision history ---- */

/** The sweep's OUTCOME for one candidate, as stored in `auto_copy_log`. The
 *  action when there is one (`copied`/`proposed`/`failed`) and the policy's
 *  decision otherwise (`wait`/`skip`). One field, so the UI needs no second
 *  lookup. */
export type AutoCopyLogDecision = 'copied' | 'proposed' | 'wait' | 'skip' | 'failed'

/** Mirrors one `auto_copy_log` row. It exists only when the outcome CHANGED, so
 *  the list reads as a timeline of transitions, not a sweep-by-sweep dump.
 *  `reason` is the same user-facing Spanish text the sweep panel shows. */
export interface AutoCopyLogEntry {
  id: number
  key: string
  source: string | null
  title: string | null
  decision: AutoCopyLogDecision
  reason: string | null
  at: number
}

/** Mirrors GET /api/auto-copy/history. `error` is present when the store could
 *  not be read, so the panel can tell "nothing happened" from "unreadable". */
export interface AutoCopyHistoryResponse {
  items: AutoCopyLogEntry[]
  error?: string
}


