import { apiFetch } from '../../shared/api/auth.ts'
import type { BrowseResponse, FileItem } from '../../shared/types.ts'
import { looksThreeD } from '../../shared/utils/threeD.ts'
import { fromName } from '../../shared/utils/resolution.ts'
import type { ReleaseIdKind, ReleaseSearchItem } from './ReleaseSearchModal.tsx'

export const SD_QUALITY = /\b(720p|576p|480p|360p)\b|\bsdtv\b|\bdvd/i

export interface RoutingFolders {
  path4k: string
  path3d: string
}

export interface OwnGrab {
  quality: string | null
  destination: string | null
  grabbed_at: number | null
}

export type OwnClass = '1080' | '4K' | '3D' | 'SD'

const GRABS_ID_PARAM: Record<ReleaseIdKind, string> = {
  movie: 'movie_id',
  episode: 'episode_id',
  series: 'series_id',
}

export function grabsIdKindOf(item: Pick<ReleaseSearchItem, 'type' | 'idKind'>): ReleaseIdKind {
  return item.idKind ?? (item.type === 'movie' ? 'movie' : 'episode')
}

export async function fetchRoutingFolders(): Promise<RoutingFolders> {
  const res = await apiFetch('/api/settings', {})
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const body = (await res.json()) as { paths?: { path_4k?: string; path_3d?: string } }
  return {
    path4k: (body.paths?.path_4k ?? '').trim(),
    path3d: (body.paths?.path_3d ?? '').trim(),
  }
}

export async function fetchOwnGrabs(
  source: string,
  kind: ReleaseIdKind,
  id: number,
): Promise<OwnGrab[]> {
  const res = await apiFetch(
    `/api/grabs?source=${encodeURIComponent(source)}&${GRABS_ID_PARAM[kind]}=${id}`,
    {},
  )
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const body = (await res.json()) as { grabs?: OwnGrab[]; error?: string }
  if (body.error || !Array.isArray(body.grabs)) {
    throw new Error(body.error || `HTTP ${res.status}`)
  }
  return body.grabs
}

export async function fetchRoutingListing(folder: string): Promise<FileItem[]> {
  const res = await apiFetch(`/api/files/browse?path=${encodeURIComponent(folder)}`, {})
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const body = (await res.json()) as BrowseResponse
  if (!body.ok || !Array.isArray(body.items)) throw new Error(body.error || `HTTP ${res.status}`)
  return body.items
}

// Empty folder means unconfigured, never a wildcard match.
export function inFolder(path: string, folder: string): boolean {
  if (!path || !folder) return false
  const root = folder.endsWith('/') ? folder.slice(0, -1) : folder
  return path === root || path.startsWith(`${root}/`)
}

export function baseName(path: string): string {
  const clean = path.replace(/\/+$/, '')
  const at = clean.lastIndexOf('/')
  return at === -1 ? clean : clean.slice(at + 1)
}

export function ownEntryClass(entry: FileItem): OwnClass | null {
  if (entry.is_dir || entry.is_video === false) return null
  if (looksThreeD(entry.name)) return '3D'
  switch (fromName(entry.name)) {
    case '2160':
      return '4K'
    case '1080':
      return '1080'
    case '720':
    case '576':
    case '480':
      return 'SD'
    default:
      return '1080'
  }
}
