import type { ActionResult, ScanResult, PaginatedResponse, WantedMovie, WantedEpisode, AllMovie, AllSeries, SeriesEpisode } from '../types.ts'
import { apiFetch } from './auth.ts'

/** Only include the filter when it has content, so an empty box is a no-op. */
function queryParam(query: string): string {
  const trimmed = query.trim()
  return trimmed ? `&q=${encodeURIComponent(trimmed)}` : ''
}

async function handleResponse(res: Response): Promise<ActionResult> {
  if (!res.ok) {
    const body = await res.json().catch(() => ({})) as Record<string, unknown>
    const msg = (typeof body.detail === 'string' ? body.detail : null) || `HTTP ${res.status}`
    return { ok: false, error: msg }
  }
  return (await res.json()) as ActionResult
}

export async function fetchWantedMovies(page = 1, pageSize = 50, query = ''): Promise<PaginatedResponse<WantedMovie>> {
  const res = await apiFetch(`/api/wanted?source=radarr&page=${page}&page_size=${pageSize}${queryParam(query)}`, {})
  const data = await res.json()
  const radarr = data?.wanted?.radarr
  return {
    items: (radarr?.items ?? []) as WantedMovie[],
    total: radarr?.total ?? 0,
    page,
    page_size: pageSize,
    // Carry the failure through: without it a timeout renders as "no missing".
    error: radarr?.error,
    error_kind: radarr?.error_kind,
  }
}

export async function fetchWantedEpisodes(page = 1, pageSize = 50, query = ''): Promise<PaginatedResponse<WantedEpisode>> {
  const res = await apiFetch(`/api/wanted?source=sonarr&page=${page}&page_size=${pageSize}${queryParam(query)}`, {})
  const data = await res.json()
  const sonarr = data?.wanted?.sonarr
  return {
    items: (sonarr?.items ?? []) as WantedEpisode[],
    total: sonarr?.total ?? 0,
    page,
    page_size: pageSize,
    error: sonarr?.error,
    error_kind: sonarr?.error_kind,
  }
}

export async function fetchAllMovies(page = 1, pageSize = 50, query = ''): Promise<PaginatedResponse<AllMovie>> {
  const res = await apiFetch(`/api/wanted/all?page=${page}&page_size=${pageSize}${queryParam(query)}`, {})
  return (await res.json()) as PaginatedResponse<AllMovie>
}

export async function fetchAllSeries(page = 1, pageSize = 50, query = ''): Promise<PaginatedResponse<AllSeries>> {
  const res = await apiFetch(`/api/wanted/series/all?page=${page}&page_size=${pageSize}${queryParam(query)}`, {})
  return (await res.json()) as PaginatedResponse<AllSeries>
}

/** Every episode of a series, for enriching the "En carpeta" navigator.
 *
 *  One call per series, not per file: the browser resolves each file's `S##E##`
 *  against this map locally. A failure carries `error` so the UI degrades to no
 *  annotation instead of a wrong one.
 */
export async function fetchSeriesEpisodes(seriesId: number): Promise<{ episodes: SeriesEpisode[]; error?: string }> {
  const res = await apiFetch(`/api/wanted/series/${seriesId}/episodes`, {})
  const data = await res.json()
  return {
    episodes: (data?.episodes ?? []) as SeriesEpisode[],
    error: data?.error,
  }
}

/**
 * The MASS missing-content search (`MissingMoviesSearch` / `MissingEpisodeSearch`).
 *
 * The backend launches nothing without `confirm: true` — one careless call
 * fired grabs for 24 movies at once (2026-10-07) with no way to stop them.
 * The confirmation UI (with its count) belongs to the caller; this helper only
 * passes the flag through honestly.
 */
export interface BulkSearchResult extends ActionResult {
  /** The backend asked for permission and launched NOTHING (C-09). */
  needs_confirm?: boolean
  /** The command that would run / did run: MissingMoviesSearch or its twin. */
  command?: string
  /** The backend's own sentence: the ack of the launch, or the reason. */
  detail?: string
  /** Radarr's/Sonarr's handle for the launched command — cancel's argument. */
  command_id?: number
}

export async function searchWanted(source: string, confirm = false): Promise<BulkSearchResult> {
  const res = await apiFetch('/api/wanted/search', {
    method: 'POST',
    body: JSON.stringify({ source, confirm }),
  })
  return (await handleResponse(res)) as BulkSearchResult
}

/**
 * Hand the command id back so the arr stops that specific command.
 *
 * Only meaningful ONCE a launch happened — the `command_id` the confirmed
 * search returned. A command that already finished answers 404 at the arr,
 * which comes back as `ok: false` with its own detail (C-09 contract).
 */
export async function cancelWantedSearch(
  source: string,
  commandId: number,
): Promise<BulkSearchResult> {
  const res = await apiFetch('/api/wanted/search/cancel', {
    method: 'POST',
    body: JSON.stringify({ source, command_id: commandId }),
  })
  return (await handleResponse(res)) as BulkSearchResult
}

export async function searchWantedItem(
  source: string,
  ids: Record<string, number | null>,
): Promise<ActionResult> {
  const res = await apiFetch('/api/wanted/search/item', {
    method: 'POST',
    body: JSON.stringify({ source, ids }),
  })
  return handleResponse(res)
}

export async function scanForMovies(
  source: string,
  folderPath: string,
  movieId?: number,
  seriesId?: number,
  customTitle?: string,
  listAll?: boolean,
): Promise<ScanResult> {
  const body: Record<string, unknown> = {
    source,
    remote_path: folderPath,
  }
  if (movieId || seriesId || customTitle || listAll) {
    body.ids = {
      ...(movieId ? { movie_id: movieId } : {}),
      ...(seriesId ? { series_id: seriesId } : {}),
      ...(customTitle ? { custom_title: customTitle } : {}),
      ...(listAll ? { list_all: true } : {}),
    }
  }

  const res = await apiFetch('/api/wanted/scan', {
    method: 'POST',
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const resp = await res.json().catch(() => ({})) as Record<string, unknown>
    const msg = (typeof resp.detail === 'string' ? resp.detail : null) || `HTTP ${res.status}`
    return { ok: false, matches: [], scanned_files: 0, detail: msg }
  }
  return (await res.json()) as ScanResult
}
