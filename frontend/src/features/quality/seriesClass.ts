import { apiFetch } from '../../shared/api/auth.ts'
import type { AllSeries, PaginatedResponse } from '../../shared/types.ts'
import type { RoutingFolders } from '../release-search/helpers.ts'

/** A series' class is the folder it lives in: Sonarr's list carries no quality. */
export type SeriesClass = '4K' | '3D' | 'en biblioteca' | 'desconocida'

/** True when `path` is `folder` or lives under it. An unconfigured folder ("")
 *  matches nothing: empty means "not configured", never "everything". */
export function inFolder(path: string, folder: string): boolean {
  if (!path || !folder) return false
  const root = folder.endsWith('/') ? folder.slice(0, -1) : folder
  return path === root || path.startsWith(`${root}/`)
}

export function seriesClass(series: AllSeries, folders: RoutingFolders): SeriesClass {
  if (inFolder(series.path, folders.path4k)) return '4K'
  if (inFolder(series.path, folders.path3d)) return '3D'
  return 'en biblioteca'
}

/** The whole catalogue (page_size=0 means "do not slice"), with every failure
 *  carried on the body so it never renders as an empty catalogue. */
export async function fetchWholeSeriesCatalog(): Promise<PaginatedResponse<AllSeries>> {
  const res = await apiFetch('/api/wanted/series/all?page=1&page_size=0', {})
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { detail?: string }
    return {
      items: [],
      total: 0,
      error: typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`,
    }
  }
  const body = (await res.json()) as PaginatedResponse<AllSeries>
  return { ...body, items: body.items ?? [] }
}
