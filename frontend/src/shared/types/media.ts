/* ---- Wanted / Missing Content ---- */

export interface WantedMovie {
  id: number
  title: string
  year: number | null
  overview: string
  remotePoster: string
  has_file: boolean
  altTitles: string[]
  /** Unix seconds when this app asked to download the title, or null when it
   *  never did (or the grab is older than the backend's lookback window). */
  grabbed_at?: number | null
  /** Folder the grab was sent to, or null when it went to the arr's library. */
  grabbed_destination?: string | null
}

export interface AllMovie {
  id: number
  title: string
  year: number | null
  remotePoster: string
  has_file: boolean
  /** The movie's folder as Radarr knows it. The Calidad view reads the
   *  path_4k/path_3d membership off it; "" means Radarr sent no path. */
  path: string
  /** Quality of the file Radarr owns (`movieFile.quality.quality.name`, e.g.
   *  "Bluray-2160p"), or "" when unknown — no file, or an odd payload shape.
   *  "" must read as unknown on screen, never as a guessed class. */
  quality: string
  /** The class Radarr's own probe of that file yields (`"2160"`, `"1080"`,
   *  `"720"`…), or "" when Radarr never probed it. The measurement outranks
   *  `quality`: a file named `720p` whose frame is 1920×800 is a 1080 file, and
   *  only the probe can say so. */
  resolution?: string
  /** The file Radarr owns, by its own `movieFile.relativePath`. Optional: a
   *  settings/response written before this field existed has none, and "" (or
   *  a missing key) means "no name available here" — never a title-derived
   *  name the app would pass off as the file on disk. */
  file_name?: string
  /** Languages OF THAT FILE (`movieFile.languages` → names), or [] when the
   *  payload carries none. An empty list renders nothing; it is never [""] and
   *  an entry Radarr sent without a `name` never becomes "undefined". */
  languages?: string[]
  path_exists: boolean
  monitored: boolean
  /** What the disk proves the movie holds (S1): its own class plus the copies
   *  found in the configured 4K/3D roots, in chip order. Resolved by the
   *  backend — the browser has no disk to look at. Missing means "not
   *  answered", which lights nothing, never a guess. */
  libraries?: string[]
  /** The physical 1080 file's name in the movie's folder, per the backend's
   *  1080-o-nada rule (S2): "" or missing means none was proven. */
  file_1080?: string
  /** Radarr has NOT imported a file for this title, but its folder holds a
   *  video — read off disk by the backend, only when `has_file` is false.
   *  True is direct evidence of bytes on disk; false means "checked, no
   *  video found", "folder unreadable/missing", or "already imported" (the
   *  backend never lists an imported title's folder). Optional because a
   *  response written before this field existed has none. */
  has_unimported_file?: boolean
  /** Design-03 enrichment (stitch-peliculas-03): serialized only when
   *  Radarr sent a real value — the backend OMITS the key otherwise, so an
   *  absent field reads as unknown and renders nothing (no `Dir: `, no
   *  `tt` chip, no size standing in for a payload this app never got). */
  imdb_id?: string
  runtime?: number
  size_on_disk?: number
  directors?: string[]
  /** Unix seconds when this app asked to download the title, or null when it
   *  never did (or the grab is older than the backend's lookback window). */
  grabbed_at?: number | null
  /** Folder the grab was sent to, or null when it went to the arr's library. */
  grabbed_destination?: string | null
}

export interface AllSeries {
  id: number
  title: string
  year: number | null
  remotePoster: string
  has_file: boolean
  /** The series' folder as Sonarr knows it. Sonarr's list carries no quality,
   *  so the Calidad view derives the class of a series from this path alone
   *  (path_4k → 4K, path_3d → 3D, anything else → en biblioteca). */
  path: string
  path_exists: boolean
  monitored: boolean
  episode_count: number
  episode_file_count: number
  /** Seasons Sonarr counted for the series (`statistics.seasonCount`), when
   *  the payload carries it: the row appends "· N temporadas" to its
   *  episodes line. Optional because a response without the field must keep
   *  the legacy line exactly as it reads today. */
  season_count?: number
  /** Unix seconds when this app asked to download ANY of the series' episodes,
   *  or null when it never did (or the grab is outside the lookback window). */
  grabbed_at?: number | null
  /** Folder the newest episode grab was sent to, or null for the arr's library. */
  grabbed_destination?: string | null
}

export interface WantedEpisode {
  id: number
  title: string
  series_title: string
  series_id: number | null
  season_number: number | null
  episode_number: number | null
  air_date: string
  overview: string
  has_file: boolean
  /** Unix seconds when this app asked to download the episode, or null when it
   *  never did (or the grab is older than the backend's lookback window). */
  grabbed_at?: number | null
  /** Folder the grab was sent to, or null when it went to the arr's library. */
  grabbed_destination?: string | null
}

/** One episode of a series, as returned by /api/wanted/series/{id}/episodes.
 *  Used to resolve the `S##E##` in a file name to its title and air date, and
 *  listed by the detail panel's Episodios tab. */
export interface SeriesEpisode {
  id: number | null
  season_number: number | null
  episode_number: number | null
  title: string
  air_date: string
  has_file: boolean
  /** Quality of the episode's file, or null when it could not be read — a
   *  null beside `has_file: true` means the file IS there and we could not
   *  inspect it, never that there is no file. */
  quality: string | null
  /** Folder holding the episode's file, under the same null contract. */
  path: string | null
}

export interface WantedService {
  items: (WantedMovie | WantedEpisode)[]
  total: number
  page?: number
  page_size?: number
}

export interface PaginatedResponse<T> {
  items: T[]
  total: number
  page?: number
  page_size?: number
  /** Present when the backend could not reach Radarr/Sonarr. An empty list
   *  means "nothing missing" only when this is absent. */
  error?: string
  error_kind?: string
}

export interface WantedResponse {
  wanted: {
    radarr?: WantedService
    sonarr?: WantedService
  }
  updated_at: number
}

/* ---- Scan for misplaced files ---- */

export interface ScanMatch {
  file_path: string
  file_name: string
  movie_id: number
  movie_title: string
  movie_year: number | null
  target_path: string
  score: number
  matched_title: string
}

export interface ScanResult {
  ok: boolean
  matches: ScanMatch[]
  scanned_files: number
  total_wanted?: number
  /** True when every video was listed for a manual pick, not only the matches. */
  listed_all?: boolean
  detail?: string
}

