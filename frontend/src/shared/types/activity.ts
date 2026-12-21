import type { ServiceKey } from './services.ts'

export interface CalendarItem {
  type: 'movie' | 'episode'
  id: number
  title: string
  date: string
  year: number | null
  has_file: boolean
  remotePoster: string
  series_title: string | null
  season_number: number | null
  episode_number: number | null
  source: string
  /** Unix seconds when this app asked to download this movie or episode, or
   *  null when it never did (or the grab is outside the lookback window). */
  grabbed_at?: number | null
  /** Folder the grab was sent to, or null when it went to the arr's library. */
  grabbed_destination?: string | null
}

export interface CalendarResponse {
  items: CalendarItem[]
  start: string
  end: string
}

/** Mirrors GET /api/calendar/destinations. `folders` is the ordered, deduped
 *  list the release-search combo offers (arr roots first). `arr_available` is
 *  false when the arr's root folders could not be read, so only the app's
 *  allowed roots are present; `detail` is the Spanish reason for that
 *  degradation, empty when nothing degraded. */
export interface DestinationOptions {
  folders: string[]
  arr_available: boolean
  detail: string
}

/** Mirrors `_build_download()` / `collect_downloads()` in
 *  `backend/application/use_cases/downloads_cache.py`. `problem` is the arr's
 *  own verdict (importBlocked/failed/downloadFailed or a warning status).
 *  `speed`/`eta_seconds` exist in the payload but the UI never renders them
 *  (honesty rule: only what the app can know is shown). */
export interface DownloadEntry {
  id: string
  source: ServiceKey
  title: string
  status: string
  tracked_state: string
  tracked_status: string
  problem: boolean
  messages: string[]
  progress: number
  size: number
  sizeleft: number
  timeleft: string
  download_client: string
  indexer: string
  matched: boolean
  speed: number | null
  eta_seconds: number | null
  seeders: number | null
  leechers: number | null
  torrent_state: string | null
  /** Sonarr queue records carry the episode these ids belong to (Radarr's
   *  do not — key omitted, never null; backend
   *  `downloads_cache._build_download`). The episode tree crosses the
   *  active queue by `episode_id`. */
  series_id?: number
  episode_id?: number
}

/* ---- Descargas · la cola de aMule en vivo (pagina-descargas S2/S4) ---- */

/** S4's seam: the provider a row came from. Only aMule in this feature;
 *  qBittorrent joins the union later without rewriting the page. */
export type DownloadSource = 'amule'

/** Derived server-side (S2); the chip paints this, never the raw code. */
export type AmuleDownloadState = 'completed' | 'paused' | 'downloading' | 'waiting'

/** One `EC_TAG_PARTFILE` row of `GET /api/amule/downloads`. `eta_seconds` is
 *  null when `speed` is 0 (nothing is moving, so no one measured a time). */
export interface AmuleDownloadRow {
  source: DownloadSource
  hash: string
  name: string
  size_full: number
  size_done: number
  progress_pct: number
  speed: number
  eta_seconds: number | null
  state: AmuleDownloadState
  stopped: boolean
  status_code: number
  priority: number
  category: number | null
  sources: number
  ed2k_link: string
}

/** Mirrors GET /api/downloads (snapshot behind `downloads_cache`). */
export interface DownloadsResponse {
  downloads: DownloadEntry[]
  errors: Array<{ source: string; detail?: string }>
  updated_at: number
}

/** Mirrors GET /api/activity (the dashboard's recent-activity table,
 *  Stitch 01 §3). `kind` selects which optional fields carry meaning:
 *  operations own `op_type`/`import_status`, downloads own `problem`; the
 *  frontend owns the labels (states arrive raw). */
export interface ActivityItem {
  kind: 'operation' | 'download'
  at: number
  service: string | null
  name: string
  destination: string | null
  size_bytes: number
  status: string
  import_status: string
  op_type: string
  problem?: boolean
}

export interface ActivityResponse {
  items: ActivityItem[]
  updated_at: number
}

export interface DiskVolume {
  name: string
  path: string
  total_bytes: number
  used_bytes: number
  free_bytes: number
  percent: number
  error?: string
}

export interface DiskResponse {
  volumes: DiskVolume[]
}

/* ── Media Mixer — probe extras and indexer lookup (S7/T7) ─────────────────── */

/** One required language's availability over the A+B union — the
 *  `language_check` `/api/mixer/probe` returns. `ok: false` blocks the mux
 *  (T4) and asks for the indexer (S7). */
export interface MixerLanguageCheck {
  ok: boolean
  missing: string[]
  required: string[]
}

/** The movie `POST /api/mixer/lookup` resolved — non-null only when Radarr
 *  already owns it, i.e. exactly what `ReleaseSearchModal` opens with. */
export interface MixerLookupMovie {
  id: number
  title: string
  year?: number | null
  source: string
}

export interface MixerLookupResponse {
  ok: boolean
  /** The title parsed from the filename — the «añádela primero» copy names it. */
  title: string
  movie: MixerLookupMovie | null
}
