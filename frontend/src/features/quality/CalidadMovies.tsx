import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { MediaDetail, MediaSelection } from '../media-pane/MediaPane.tsx'
import type { ReleaseSearchItem } from '../release-search/ReleaseSearchModal.tsx'
import { fetchRoutingFolders, inFolder, type RoutingFolders } from '../release-search/helpers.ts'
import { apiFetch } from '../../shared/api/auth.ts'
import { formatGrabMark } from '../../shared/utils/grabMark.ts'
import { errorMessage } from '../../shared/utils/text.ts'
import type { AllMovie, PaginatedResponse } from '../../shared/types.ts'
import { QualityBelowList } from './QualityBelowList.tsx'

type QualityClass = '4K' | '3D' | 'en biblioteca' | 'desconocida'

const QUALITY_CLASSES: QualityClass[] = ['4K', '3D', 'en biblioteca', 'desconocida']

function routedIn(path: string, folders: RoutingFolders): string[] {
  const routed: string[] = []
  if (inFolder(path, folders.path4k)) routed.push('path_4k')
  if (inFolder(path, folders.path3d)) routed.push('path_3d')
  return routed
}

function movieClass(movie: AllMovie, folders: RoutingFolders): QualityClass {
  const quality = (movie.quality ?? '').trim()
  if (!quality) return 'desconocida'
  if (inFolder(movie.path, folders.path3d)) return '3D'
  if (quality.toLowerCase().endsWith('2160p')) return '4K'
  return 'en biblioteca'
}

async function fetchCalidadMovies(): Promise<PaginatedResponse<AllMovie>> {
  const res = await apiFetch('/api/wanted/all?page=1&page_size=0', {})
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { detail?: string }
    return {
      items: [],
      total: 0,
      error: typeof body.detail === 'string' ? body.detail : `HTTP ${res.status}`,
    }
  }
  const body = (await res.json()) as PaginatedResponse<AllMovie>
  return { ...body, items: body.items ?? [] }
}

function calidadMovieDetail(movie: AllMovie, folders: RoutingFolders): MediaDetail {
  const routed = routedIn(movie.path, folders)
  const meta: { label: string; value: string }[] = []
  if (movie.year != null) meta.push({ label: 'Año', value: String(movie.year) })
  meta.push({ label: 'Clase', value: movieClass(movie, folders) })
  meta.push({ label: 'Calidad', value: movie.quality || '—' })
  meta.push({ label: 'Ruta', value: movie.path || '—' })
  meta.push({ label: 'Enrutado', value: routed.join(' · ') || '—' })
  return {
    title: movie.title,
    poster: movie.remotePoster || undefined,
    meta,
    grab: formatGrabMark(movie.grabbed_at, movie.grabbed_destination) ?? undefined,
  }
}

function calidadMovieRelease(movie: AllMovie): ReleaseSearchItem {
  return {
    type: 'movie',
    id: movie.id,
    title: movie.title,
    year: movie.year,
    source: 'radarr',
    remotePoster: movie.remotePoster,
    has_file: movie.has_file,
    idKind: 'movie',
  }
}

export function CalidadMovies({
  selectedId,
  onSelect,
}: {
  selectedId: number | null
  onSelect: (selection: MediaSelection) => void
}) {
  const [classFilter, setClassFilter] = useState<QualityClass | 'todas'>('todas')
  const titles = useQuery({ queryKey: ['calidad-movies'], queryFn: fetchCalidadMovies })
  const foldersQuery = useQuery({
    queryKey: ['routing-folders'],
    queryFn: fetchRoutingFolders,
    staleTime: 5 * 60_000,
  })

  const listError = titles.isError
    ? errorMessage(titles.error)
    : (titles.data?.error ?? null)

  if (foldersQuery.isError) {
    return (
      <div className="wanted-error" role="alert">
        <strong>No se pudo leer la configuración de carpetas</strong>
        <span>{errorMessage(foldersQuery.error)}</span>
      </div>
    )
  }

  if (listError) {
    return (
      <div className="wanted-error" role="alert">
        <strong>No se pudo consultar Radarr</strong>
        <span>{listError}</span>
      </div>
    )
  }

  const folders = foldersQuery.data
  if (!folders) {
    return (
      <p className="sec-empty">Cargando títulos...</p>
    )
  }

  const items = titles.data?.items ?? []
  const counts = { '4K': 0, '3D': 0, 'en biblioteca': 0, 'desconocida': 0 } as Record<QualityClass, number>
  for (const movie of items) counts[movieClass(movie, folders)] += 1
  const visible = classFilter === 'todas' ? items : items.filter((m) => movieClass(m, folders) === classFilter)

  function emptyMessage(): string {
    if (titles.isPending) return 'Cargando títulos...'
    if (items.length === 0) return 'No hay películas en el catálogo'
    return `Ninguna película en la clase ${classFilter}.`
  }

  return (
    <div className="sec-calidad">
      <QualityBelowList />
      <div className="sec-class-filters" role="group" aria-label="Filtrar por clase">
        <button
          type="button"
          aria-pressed={classFilter === 'todas'}
          className={`sec-class-chip${classFilter === 'todas' ? ' is-active' : ''}`}
          onClick={() => setClassFilter('todas')}
        >
          Todas ({items.length})
        </button>
        {QUALITY_CLASSES.map((cls) => (
          <button
            key={cls}
            type="button"
            aria-pressed={classFilter === cls}
            className={`sec-class-chip${classFilter === cls ? ' is-active' : ''}`}
            onClick={() => setClassFilter(cls)}
          >
            {cls} ({counts[cls]})
          </button>
        ))}
      </div>

      <p className="sec-q-note">
        La clase sale de la calidad del archivo que Radarr tiene (vacío = desconocida) y de la
        carpeta en la que vive: 3D manda sobre la resolución.
      </p>

      {titles.isPending || visible.length === 0 ? (
        <p className="sec-empty">{emptyMessage()}</p>
      ) : (
        <div className="sec-movie-list" role="list">
          {visible.map((movie) => {
            const cls = movieClass(movie, folders)
            const routed = routedIn(movie.path, folders)
            const choose = () => onSelect({
              id: movie.id,
              detail: calidadMovieDetail(movie, folders),
              release: calidadMovieRelease(movie),
            })
            return (
              <div
                key={movie.id}
                role="listitem"
                className={`sec-movie-row${selectedId === movie.id ? ' is-selected' : ''}`}
                tabIndex={0}
                aria-current={selectedId === movie.id ? 'true' : undefined}
                onClick={choose}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    choose()
                  }
                }}
              >
                {movie.remotePoster ? (
                  <img
                    className="sec-movie-poster"
                    src={movie.remotePoster}
                    alt=""
                    loading="lazy"
                  />
                ) : (
                  <span className="sec-movie-poster" aria-hidden="true" />
                )}
                <span className="sec-movie-main">
                  <span className="sec-movie-title">{movie.title}</span>
                  <span className="sec-movie-sub">
                    {movie.year ?? '—'} · {movie.quality || '—'}
                  </span>
                  <span className="sec-movie-path" title={movie.path || undefined}>
                    {movie.path || '—'}
                  </span>
                </span>
                <span className="sec-movie-side">
                  <span className="sec-class-badge">{cls}</span>
                  <span className="sec-movie-dest">{routed.join(' · ') || '—'}</span>
                  <button
                    type="button"
                    className="sec-movie-open"
                    aria-label={`Abrir ${movie.title}`}
                    onClick={(event) => {
                      event.stopPropagation()
                      choose()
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
    </div>
  )
}
