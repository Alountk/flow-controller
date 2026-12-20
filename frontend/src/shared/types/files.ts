/* ---- File Manager ---- */

export interface FileItem {
  name: string
  path: string
  is_dir: boolean
  /** The backend's classification of a FILE as video
   *  (`_file_entry.is_video`, from `naming.MEDIA_EXTENSIONS`). Absent on a
   *  payload that was never classified (an older build, a test stub): absent
   *  is UNKNOWN — never read as "not a video". */
  is_video?: boolean
  size: number
  modified: number
}

export interface BrowseResponse {
  ok: boolean
  items: FileItem[]
  path: string
  error?: string
}

/** F-07 — where a file came from: the arr's import queue, the arr's history,
 *  or a grab this app made itself (`own_grabs`). `null` means no source
 *  claims the file — the UI shows no chip rather than guessing. */
export type FileProvenance = 'own' | 'queue' | 'history'

/** One file in GET /api/files/retention's `files` (backend `file_retention`).
 *  Marking only — the endpoint never deletes. `age_days: null` means the clock
 *  store could not be read: an UNKNOWN age, never a zero one, so the UI shows
 *  nothing rather than a number nobody measured.
 *
 *  `provenance`/`provenance_label` (F-07) follow the same honesty: the key is
 *  the machine value, the label the Spanish text the backend chose, and both
 *  are null together when nothing attributes the file. */
export interface RetentionFile {
  name: string
  first_seen_at: number | null
  age_days: number | null
  expired: boolean
  provenance: FileProvenance | null
  provenance_label: string | null
}

export interface RetentionResponse {
  ok: boolean
  /** The resolved directory the rows belong to — the same resolution
   *  `/browse` uses, so `path + '/' + name` is the browse `item.path`. */
  path: string
  days: number
  files: RetentionFile[]
}

export interface RootsResponse {
  roots: {
    path: string
    name: string
    /** Where the root sits: the mounts the panes navigate, an arr's library,
     *  or a quality folder. Absent on an older backend — consumers must treat
     *  its absence as plain navigation. */
    role?: 'navigation' | 'library' | '4k' | '3d'
    /** The words the picker shows when they say more than the name. */
    label?: string
    /** Which arr owns this library root (`radarr` / `sonarr`). */
    service?: string
  }[]
  /** Non-empty when a configured arr reported no root folders: the Spanish
   *  reason the libraries are missing, never a silent short list. */
  detail?: string
}

