import type { IconName } from '../../shared/ui/iconPaths.ts'
import type {
  IndexerCaps,
  IndexerSearchRow,
  IndexerSearchSource,
} from '../../shared/api/indexers.ts'

export function groupBySource(rows: IndexerSearchRow[]): Map<string, IndexerSearchRow[]> {
  const map = new Map<string, IndexerSearchRow[]>()
  for (const row of rows) {
    const key = row.source
    if (!map.has(key)) map.set(key, [])
    map.get(key)!.push(row)
  }
  return map
}

export const GROUP_TITLE: Record<string, string> = {
  torznab: 'Resultados Torznab directos',
  prowlarr: 'Resultados de Prowlarr',
  amule: 'Resultados daemon aMule (eD2k/Kad)',
}

export const CHIP_ICON: Record<IndexerSearchSource, IconName> = {
  torznab: 'language',
  amule: 'download',
  prowlarr: 'search',
}

export function formatSize(size: number | null): string {
  if (size == null) return ''
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = size
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit++
  }
  return `${unit === 0 || value >= 10 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`
}

export function capsCategories(caps: IndexerCaps | undefined): string {
  const categories = caps?.categories
  if (!Array.isArray(categories) || categories.length === 0) return ''
  const names = categories.map((c) => c?.name).filter(Boolean)
  return names.length > 0 ? ` · Categorías: ${names.join(', ')}` : ''
}

export const EMPTY_FORM = { name: '', url: '', api_key: '', categories: '' }

export const CATEGORY_ITEMS = [
  { id: '2000', name: 'Películas' },
  { id: '2010', name: 'Películas HD' },
  { id: '2020', name: '3D' },
  { id: '2045', name: 'Remux' },
  { id: '5000', name: 'Series' },
  { id: '5010', name: 'Series HD' },
  { id: '5070', name: 'Anime' },
  { id: '5040', name: 'Documentales' },
  { id: '3000', name: 'Música' },
  { id: '3030', name: 'Audiolibros' },
  { id: '4000', name: 'Libros' },
  { id: '1000', name: 'Consola' },
]

export const CATEGORY_IDS = new Set(CATEGORY_ITEMS.map((c) => c.id))

export function parseCategories(csv: string | undefined): string[] {
  return (csv ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
}

// Keep standard IDs ordered and preserve custom IDs so edits never drop user data.
export function buildCategoriesCsv(ids: string[]): string {
  const ordered: string[] = []
  const seen = new Set<string>()
  for (const item of CATEGORY_ITEMS) {
    if (ids.includes(item.id) && !seen.has(item.id)) {
      ordered.push(item.id)
      seen.add(item.id)
    }
  }
  for (const id of ids) {
    if (!CATEGORY_IDS.has(id) && !seen.has(id)) {
      ordered.push(id)
      seen.add(id)
    }
  }
  return ordered.join(',')
}

export const INTEGRATED_SOURCES = [
  { key: 'amule', name: 'aMule (EC)', action: 'Configurar en la pestaña aMule (EC directo)' },
  { key: 'prowlarr', name: 'Prowlarr', action: null },
] as const
