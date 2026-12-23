import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { MediaSelection } from '../features/media-pane/MediaPane.tsx'
import { catalogSeriesDetail, catalogSeriesRelease } from '../features/media-pane/rowData.ts'
import type { ScanItem } from '../features/media-pane/components/ScanModal.tsx'
import { fetchWholeSeriesCatalog, seriesClass } from '../features/quality/seriesClass.ts'
import { fetchRoutingFolders, type RoutingFolders } from '../features/release-search/helpers.ts'
import type { ReleaseSearchItem } from '../features/release-search/ReleaseSearchModal.tsx'
import { Icon } from '../shared/ui/Icon.tsx'
import type { AllSeries } from '../shared/types.ts'
import { errorMessage } from '../shared/utils/text.ts'
import { hasOpenDialog } from '../shared/hooks/useDialog.ts'
import { QuickActionsMenu } from './QuickActionsMenu.tsx'
import './PeliculasV2.css'

/** The series catalogue as a full page: the twin of PeliculasV2List. The whole
 *  list arrives in one read, so chips and search filter it here. */

type Filter = 'todas' | 'faltantes' | '4K' | '3D' | 'en biblioteca'

const FILTERS: { id: Filter; label: string }[] = [
  { id: 'todas', label: 'Todas' },
  { id: 'faltantes', label: 'Con faltantes' },
  { id: '4K', label: '4K' },
  { id: '3D', label: '3D' },
  { id: 'en biblioteca', label: 'En biblioteca' },
]

function missingEpisodes(series: AllSeries): number {
  return Math.max(0, (series.episode_count ?? 0) - (series.episode_file_count ?? 0))
}

/** Without the routing folders no class can be stated, so none matches. */
function matches(series: AllSeries, filter: Filter, folders: RoutingFolders | undefined): boolean {
  if (filter === 'todas') return true
  if (filter === 'faltantes') return missingEpisodes(series) > 0
  return folders != null && seriesClass(series, folders) === filter
}

function summaryLine(series: AllSeries): string {
  const parts = [String(series.year ?? '—')]
  if (series.episode_count > 0) {
    parts.push(`${series.episode_file_count}/${series.episode_count} episodios`)
  }
  if (typeof series.season_count === 'number' && series.season_count >= 1) {
    parts.push(`${series.season_count} ${series.season_count === 1 ? 'temporada' : 'temporadas'}`)
  }
  return parts.join(' · ')
}

export function SeriesV2List({
  selectedId,
  onSelect,
  onOpen,
  onReleases,
  onScan,
}: {
  selectedId: number | null
  onSelect: (selection: MediaSelection) => void
  onOpen: (selection: MediaSelection) => void
  onReleases: (item: ReleaseSearchItem) => void
  onScan: (item: ScanItem) => void
}) {
  const [filter, setFilter] = useState<Filter>('todas')
  const [search, setSearch] = useState('')
  const searchRef = useRef<HTMLInputElement>(null)
  const rowsRef = useRef(new Map<number, HTMLDivElement>())
  const query = useQuery({ queryKey: ['v2-series'], queryFn: fetchWholeSeriesCatalog })
  const folders = useQuery({
    queryKey: ['routing-folders'],
    queryFn: fetchRoutingFolders,
    staleTime: 5 * 60_000,
  }).data

  const catalog = query.data?.items ?? []
  const needle = search.trim().toLowerCase()
  const items = catalog.filter(
    (s) => matches(s, filter, folders) && s.title.toLowerCase().includes(needle),
  )
  const count = (id: Filter) => catalog.filter((s) => matches(s, id, folders)).length
  const selected = catalog.find((s) => s.id === selectedId) ?? null
  const listError = query.isError ? errorMessage(query.error) : query.data?.error

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if ((event.key !== 'k' && event.key !== 'K') || (!event.ctrlKey && !event.metaKey)) return
      if (hasOpenDialog()) return
      event.preventDefault()
      searchRef.current?.focus()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  function pick(series: AllSeries): MediaSelection {
    return { id: series.id, detail: catalogSeriesDetail(series), release: catalogSeriesRelease(series) }
  }

  function onListKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const index = items.findIndex((s) => s.id === selectedId)
    const next = items[index < 0 ? 0 : index + (event.key === 'ArrowDown' ? 1 : -1)]
    if (!next) return
    onSelect(pick(next))
    rowsRef.current.get(next.id)?.focus()
  }

  function emptyMessage(): string {
    if (query.isPending) return 'Cargando series...'
    if (listError) return `No se pudo leer el catálogo de Sonarr: ${listError}`
    if (catalog.length === 0) return 'No hay series en el catálogo'
    if (needle) return `Ninguna serie coincide con «${search.trim()}».`
    return `Ninguna serie en ${FILTERS.find((f) => f.id === filter)?.label}.`
  }

  return (
    <div className="sec-v2">
      <div className="sec-l2-head">
        <div className="sec-l2-titles">
          <h2 className="sec-l2-title">Series</h2>
          <p className="sec-l2-sub">
            {catalog.length} {catalog.length === 1 ? 'serie' : 'series'} · {count('faltantes')} con
            faltantes
          </p>
        </div>
        <div className="sec-l2-tools">
          <div className="sec-l2-search">
            <span className="sec-l2-search-icon" aria-hidden="true">
              <Icon name="search" size={16} />
            </span>
            <input
              ref={searchRef}
              type="search"
              className="sec-l2-search-input"
              aria-label="Buscar serie"
              placeholder="Buscar serie..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
            <kbd className="sec-l2-kbd" aria-hidden="true">
              Ctrl+K
            </kbd>
          </div>
          <button
            type="button"
            className="sec-l2-btn"
            disabled={query.isFetching}
            onClick={() => void query.refetch()}
          >
            <Icon name="sync" size={16} />
            {query.isFetching ? 'Actualizando…' : 'Actualizar'}
          </button>
          {selected && (
            <QuickActionsMenu
              primary
              items={[
                { label: 'Ver detalle', onSelect: () => onOpen(pick(selected)) },
                { label: 'Buscar releases', onSelect: () => onReleases(catalogSeriesRelease(selected)) },
                {
                  label: 'Escanear carpeta',
                  onSelect: () =>
                    onScan({ type: 'series', id: selected.id, title: selected.title, source: 'sonarr' }),
                },
              ]}
            />
          )}
        </div>
      </div>

      <div className="sec-class-filters" role="group" aria-label="Filtrar series">
        {FILTERS.map(({ id, label }) => (
          <button
            key={id}
            type="button"
            aria-pressed={filter === id}
            className={`sec-class-chip${filter === id ? ' is-active' : ''}`}
            onClick={() => setFilter(id)}
          >
            {label} <span className="sec-class-count">{count(id)}</span>
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <p className="sec-empty">{emptyMessage()}</p>
      ) : (
        <div className="sec-movie-list" role="list" aria-label="Series" onKeyDown={onListKeyDown}>
          {items.map((series) => {
            const missing = missingEpisodes(series)
            const isSelected = series.id === selectedId
            return (
              <div
                key={series.id}
                role="listitem"
                ref={(node) => {
                  if (node) rowsRef.current.set(series.id, node)
                  else rowsRef.current.delete(series.id)
                }}
                className={`sec-movie-row${isSelected ? ' is-selected' : ''}`}
                tabIndex={0}
                aria-current={isSelected ? 'true' : undefined}
                onClick={() => onSelect(pick(series))}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') {
                    event.preventDefault()
                    onOpen(pick(series))
                  } else if (event.key === ' ') {
                    event.preventDefault()
                    onSelect(pick(series))
                  }
                }}
              >
                {series.remotePoster ? (
                  <img className="sec-movie-poster" src={series.remotePoster} alt="" loading="lazy" />
                ) : (
                  <span className="sec-movie-poster" aria-hidden="true" />
                )}
                <span className="sec-movie-main">
                  <span className="sec-movie-titlerow">
                    <span className="sec-movie-title">{series.title}</span>
                    {isSelected && <span className="sec-selected-tag">Seleccionado</span>}
                  </span>
                  <span className="sec-movie-sub">{summaryLine(series)}</span>
                  <span className="sec-movie-path" title={series.path || undefined}>
                    {series.path || '—'}
                  </span>
                </span>
                <span className="sec-movie-side">
                  {missing > 0 && (
                    <span className="sec-class-badge is-missing">Faltan {missing}</span>
                  )}
                  <button
                    type="button"
                    className="sec-movie-open"
                    aria-label={`Abrir ${series.title}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      onOpen(pick(series))
                    }}
                  >
                    ›
                  </button>
                </span>
              </div>
            )
          })}
        </div>
      )}

      <footer className="sec-v2-foot">
        <div className="sec-v2-foot-left">
          <span className="sec-v2-shown">
            Mostrando {items.length} de {catalog.length}
          </span>
          <span className="sec-v2-keys">
            <kbd>↑↓</kbd> Navegar <kbd>Enter</kbd> Detalle <kbd>Espacio</kbd> Selección
          </span>
        </div>
      </footer>
    </div>
  )
}
