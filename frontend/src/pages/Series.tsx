import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Calendar } from '../features/calendar/Calendar.tsx'
import { MediaPane, type MediaDetail, type MediaSelection } from '../features/media-pane/MediaPane.tsx'
import { PanelEpisodes } from '../features/media-pane/SeriesEpisodesPanel.tsx'
import { ReleaseSearchModal, type ReleaseSearchItem } from '../features/release-search/ReleaseSearchModal.tsx'
import { GrabHistory } from '../features/release-search/GrabHistory.tsx'
import { ScanModal, type ScanItem } from '../features/media-pane/components/ScanModal.tsx'
import { SeriesV2List } from './SeriesV2List.tsx'
import { QuickActionsMenu } from './QuickActionsMenu.tsx'
import { fetchRoutingFolders, type RoutingFolders } from '../features/release-search/helpers.ts'
import { fetchWholeSeriesCatalog, inFolder, seriesClass, type SeriesClass } from '../features/quality/seriesClass.ts'
import { episodeTagKey } from '../shared/utils/episodeTag.ts'
import { episodeIdentity } from '../shared/utils/episodeView.ts'
import { formatGrabMark } from '../shared/utils/grabMark.ts'
import { errorMessage } from '../shared/utils/text.ts'
import { PanelFiles, ROW_MISSING } from '../shared/ui/PanelFiles.tsx'
import type { AllSeries, CalendarItem, SeriesEpisode } from '../shared/types.ts'
import './Sections.css'

/**
 * Series — master–detail (F-08).
 *
 * PR 6 of the plan: the detail panel's tabs all carry real data. Releases
 * (PR 5) holds the release search inline; Episodios lists the series'
 * episodes through GET /api/wanted/series/{id}/episodes; Archivos lists the
 * selected row's folder read-only through GET /api/files/browse; Historial
 * reads the row's own `grabbed_at`/`grabbed_destination`. The sub-views are
 * unchanged: Biblioteca and Faltantes render MediaPane, Estrenos the
 * calendar, Calidad the folder-derived class list. The twin of Películas:
 * same model, different words.
 */

type SubView = 'biblioteca' | 'faltantes' | 'estrenos' | 'calidad'

interface SubViewDef {
  id: SubView
  label: string
}

const SUB_VIEWS: SubViewDef[] = [
  { id: 'biblioteca', label: 'Biblioteca' },
  // 'Faltantes' is not a tab any more: it lives in the filter buttons beside
  // the name search (PR #150). The view itself is unchanged — only the
  // control that reaches it. `SUB_VIEWS[0]` stays biblioteca.
  { id: 'estrenos', label: 'Estrenos' },
  { id: 'calidad', label: 'Calidad' },
]

const DETAIL_TABS = ['Episodios', 'Releases', 'Archivos', 'Historial']

const NOTES: { pr: string; text: string }[] = [
  { pr: 'PR 1 ✅', text: 'techo: navegación, rutas y la envoltura maestro–detalle.' },
  { pr: 'PR 2 ✅', text: 'Biblioteca y Faltantes muestran las listas reales, extraídas de la sección Faltantes; la selección rellena el panel de detalle.' },
  { pr: 'PR 3 ✅', text: 'Estrenos muestra el calendario: solo episodios aquí, solo películas en Películas.' },
  { pr: 'PR 4 ✅', text: 'Calidad agrupa por clase: aquí la clase sale de la carpeta en la que vive cada serie (Sonarr no da calidad en su lista); en Películas sale de la calidad del archivo de Radarr.' },
  { pr: 'PR 5 ✅', text: 'buscar releases vive en la pestaña Releases del panel y las filas adoptan la forma del prototipo (mini póster, estado, calidad y ruta); desde la lista y desde el calendario de Estrenos ya no se abre ningún modal.' },
  { pr: 'PR 6 ✅', text: 'Episodios, Archivos e Historial dejan de ser marcadores: los episodios salen de /api/wanted/series/{id}/episodes, la ruta de la selección se lista con browsePath (solo lectura) y Historial enseña el grabbed_at/grabbed_destination de la propia fila.' },
  { pr: 'PR 7 (este) ✅', text: 'los menús Faltantes y Calendario se retiran del lateral y sus tests migran a las secciones.' },
]

const PANEL_EMPTY = 'Selecciona un elemento de la lista para ver su detalle.'
const PANEL_NOTE =
  'La búsqueda de releases vive en la pestaña Releases de este panel (PR 5): las filas del calendario de Estrenos seleccionan aquí como cualquier otra. Las pestañas Episodios, Archivos e Historial se llenan con datos reales desde el PR 6.'

/* ── Calidad (PR 4) ─────────────────────────────────────────────────────────
 * The same four classes as in Películas, derived from a different fact: a
 * series' class is the folder it lives in, which is what F-01's routing
 * produces. Sonarr's series list has NO quality and this view never pretends
 * otherwise — the note on screen says so.
 */

const QUALITY_CLASSES: SeriesClass[] = ['4K', '3D', 'en biblioteca', 'desconocida']

const CALIDAD_COLUMNS = ['Título', 'Año', 'Clase', 'Calidad', 'Ruta', 'Enrutado']

/** Which routing folders hold the series, named by their settings keys; the
 *  cell renders "—" when it lives in neither. */
function routedIn(path: string, folders: RoutingFolders): string[] {
  const routed: string[] = []
  if (inFolder(path, folders.path4k)) routed.push('path_4k')
  if (inFolder(path, folders.path3d)) routed.push('path_3d')
  return routed
}

function calidadSeriesDetail(series: AllSeries, folders: RoutingFolders): MediaDetail {
  const routed = routedIn(series.path, folders)
  const meta: { label: string; value: string }[] = []
  if (series.year != null) meta.push({ label: 'Año', value: String(series.year) })
  meta.push({ label: 'Clase', value: seriesClass(series, folders) })
  meta.push({ label: 'Ruta', value: series.path || '—' })
  meta.push({ label: 'Enrutado', value: routed.join(' · ') || '—' })
  return {
    title: series.title,
    poster: series.remotePoster || undefined,
    meta,
    grab: formatGrabMark(series.grabbed_at, series.grabbed_destination) ?? undefined,
  }
}

/** What a Calidad row hands the panel's Releases tab: the same item the
 *  release-search modal would open for this series. */
function calidadSeriesRelease(series: AllSeries): ReleaseSearchItem {
  return {
    type: 'episode',
    id: series.id,
    title: series.title,
    series_title: series.title,
    year: series.year,
    source: 'sonarr',
    remotePoster: series.remotePoster,
    has_file: series.has_file,
    // Typed episode (what Sonarr grabs) but keyed as the SERIES it is: the
    // grabs history asked for `episode_id=<seriesId>` would return another
    // show's episode with the same number and light a class we do not have.
    idKind: 'series',
  }
}

/* ── Estrenos (the calendar selects, PR 5's last gap) ───────────────────────
 * A CalendarItem carries only its own fields: the episode's air date, the
 * series year Sonarr reported, the has_file flag and the grab mark. Nothing
 * else — no path, no series id (Sonarr's calendar payload omits it) — so
 * nothing else is built here.
 */

function estrenoDetail(item: CalendarItem): MediaDetail {
  const s = String(item.season_number ?? 0).padStart(2, '0')
  const e = String(item.episode_number ?? 0).padStart(2, '0')
  const meta: { label: string; value: string }[] = [
    { label: 'Episodio', value: `S${s}E${e} · ${item.title}` },
  ]
  // The date Sonarr's calendar put the card on is the episode's air date —
  // the only date the item knows.
  if (item.date) meta.push({ label: 'Emitido', value: item.date })
  // Straight from the flag the card's own ✓ badge reads: the calendar has no
  // path_exists, so a folder-based claim would be a guess.
  meta.push({ label: 'Estado', value: item.has_file ? 'Con archivo' : 'Sin archivo' })
  return {
    title: item.series_title || item.title,
    poster: item.remotePoster || undefined,
    meta,
    grab: formatGrabMark(item.grabbed_at, item.grabbed_destination) ?? undefined,
  }
}

/** What a calendar card hands the panel's Releases tab: exactly the item the
 *  overlay modal used to open for it — every field read off the item itself. */
function estrenoRelease(item: CalendarItem): ReleaseSearchItem {
  return {
    type: item.type,
    id: item.id,
    title: item.title,
    source: item.source,
    date: item.date,
    year: item.year,
    series_title: item.series_title,
    season_number: item.season_number,
    episode_number: item.episode_number,
    has_file: item.has_file,
    remotePoster: item.remotePoster,
    // A calendar item's id is its own kind — the card says which one, and
    // the grabs history must be asked under exactly that key.
    idKind: item.type,
  }
}

/* ── An episode marked in the Episodios tab ──────────────────────────────────
 * The twin of the two builders above, fed by ONE row of the episodes table
 * instead of a calendar card. `seriesTitle` travels as an argument because a
 * SeriesEpisode payload carries no series title of its own — it is read off
 * the selected series' detail, the row the episodes belong to.
 */

function episodeDetail(ep: SeriesEpisode, seriesTitle: string): MediaDetail {
  const meta: { label: string; value: string }[] = [
    {
      label: 'Episodio',
      value: `${episodeTagKey(ep.season_number ?? 0, ep.episode_number ?? 0)} · ${ep.title}`,
    },
  ]
  if (ep.air_date) meta.push({ label: 'Emitido', value: ep.air_date.slice(0, 10) })
  // Only the flag states anything: an episode whose file exists but could not
  // be read is still "Con archivo", and a payload that carries no flag at all
  // renders unknown — never a "Sin archivo" nobody reported.
  meta.push({
    label: 'Estado',
    value:
      ep.has_file === true ? 'Con archivo' : ep.has_file === false ? 'Sin archivo' : '—',
  })
  return { title: seriesTitle, meta }
}

function episodeRelease(ep: SeriesEpisode, seriesTitle: string): ReleaseSearchItem {
  return {
    type: 'episode',
    id: ep.id ?? 0,
    title: ep.title,
    series_title: seriesTitle,
    season_number: ep.season_number,
    episode_number: ep.episode_number,
    date: ep.air_date ? ep.air_date.slice(0, 10) : undefined,
    source: 'sonarr',
    has_file: ep.has_file === true,
    // The id IS this episode's: the grabs history must be asked under
    // `episode_id=<ep.id>` — under the series id it would answer with some
    // other show's episode carrying the same number.
    idKind: 'episode',
  }
}

function CalidadSeries({
  selectedId,
  onSelect,
}: {
  selectedId: number | null
  onSelect: (selection: MediaSelection) => void
}) {
  const [classFilter, setClassFilter] = useState<SeriesClass | 'todas'>('todas')
  const titles = useQuery({ queryKey: ['calidad-series'], queryFn: fetchWholeSeriesCatalog })
  const foldersQuery = useQuery({
    queryKey: ['routing-folders'],
    queryFn: fetchRoutingFolders,
    // The folders are settings, not live data: a save invalidates the page anyway.
    staleTime: 5 * 60_000,
  })

  const listError = titles.isError
    ? errorMessage(titles.error)
    : (titles.data?.error ?? null)

  if (foldersQuery.isError) {
    // Without the folders no class can be derived honestly, so the view says
    // why it cannot show anything rather than filing every series as library.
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
        <strong>No se pudo consultar Sonarr</strong>
        <span>{listError}</span>
      </div>
    )
  }

  const folders = foldersQuery.data
  if (!folders) {
    return (
      <table className="sec-table sec-q-table">
        <TableHead />
        <tbody>
          <tr>
            <td className="sec-empty" colSpan={CALIDAD_COLUMNS.length}>
              Cargando títulos...
            </td>
          </tr>
        </tbody>
      </table>
    )
  }

  const items = titles.data?.items ?? []
  const counts = { '4K': 0, '3D': 0, 'en biblioteca': 0, 'desconocida': 0 } as Record<SeriesClass, number>
  for (const series of items) counts[seriesClass(series, folders)] += 1
  const visible = classFilter === 'todas' ? items : items.filter((s) => seriesClass(s, folders) === classFilter)

  function emptyMessage(): string {
    if (titles.isPending) return 'Cargando títulos...'
    if (items.length === 0) return 'No hay series en el catálogo'
    return `Ninguna serie en la clase ${classFilter}.`
  }

  return (
    <div className="sec-calidad">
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
        La clase de una serie sale de la carpeta en la que vive (path_4k → 4K, path_3d → 3D,
        resto → en biblioteca): la lista de Sonarr no trae la calidad por episodio y no se
        consulta, así que esto no es un juicio de calidad como el de Radarr.
      </p>

      <table className="sec-table sec-q-table">
        <TableHead />
        <tbody>
          {titles.isPending || visible.length === 0 ? (
            <tr>
              <td className="sec-empty" colSpan={CALIDAD_COLUMNS.length}>
                {emptyMessage()}
              </td>
            </tr>
          ) : (
            visible.map((series) => {
              const cls = seriesClass(series, folders)
              const routed = routedIn(series.path, folders)
              return (
                <tr
                  key={series.id}
                  className="sec-q-row"
                  tabIndex={0}
                  aria-current={selectedId === series.id ? 'true' : undefined}
                  onClick={() => onSelect({
                    id: series.id,
                    detail: calidadSeriesDetail(series, folders),
                    release: calidadSeriesRelease(series),
                  })}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      onSelect({
                        id: series.id,
                        detail: calidadSeriesDetail(series, folders),
                        release: calidadSeriesRelease(series),
                      })
                    }
                  }}
                >
                  <td>{series.title}</td>
                  <td>{series.year ?? '—'}</td>
                  <td>
                    <span className="sec-class-badge">{cls}</span>
                  </td>
                  {/* Sonarr's list has no quality: the cell says unknown, the
                      note above says why — never an invented value. */}
                  <td>—</td>
                  <td className="sec-q-path" title={series.path || undefined}>
                    {series.path || '—'}
                  </td>
                  <td>{routed.join(' · ') || '—'}</td>
                </tr>
              )
            })
          )}
        </tbody>
      </table>
    </div>
  )
}

function TableHead() {
  return (
    <thead>
      <tr>
        {CALIDAD_COLUMNS.map((c) => (
          <th key={c} scope="col">
            {c}
          </th>
        ))}
      </tr>
    </thead>
  )
}

/* ── Detail-panel tabs (PR 6) ──────────────────────────────────────────────
 * The tabs read facts the SELECTION does not carry: MediaPane hands the panel
 * only { id, detail, release } — MediaDetail deliberately holds no path (its
 * docstring says the panel must not invent one), no raw grab fields and no
 * series id. So the tabs re-read the very list the sub-view rendered the row
 * from, by that list's own query keys: the clicked row is always in one of
 * those loaded pages (a pane listing, or in Estrenos the calendar's own
 * cache), and this join issues no request of its own.
 */

type RowFacts =
  | { state: 'empty' }
  | { state: 'missing' }
  | {
      state: 'ready'
      /** The row's folder, or null when the row carries none (a Faltantes
       *  row: the queue's payload has no path — never a guess). */
      path: string | null
      grabbedAt: number | null
      grabbedDestination: string | null
      /** The series whose episodes the Episodios tab lists. Null when the
       *  row cannot name one (a wanted episode whose payload omitted
       *  `series_id`): the tab says so instead of guessing. */
      seriesId: number | null
    }

/** Every cached row of the lists a sub-view reads from, pages flattened. */
function loadedRows(queryClient: QueryClient, prefix: string): Record<string, unknown>[] {
  const entries = queryClient.getQueriesData<{
    pages?: { items?: Record<string, unknown>[] }[]
    items?: Record<string, unknown>[]
  }>({ queryKey: [prefix] })
  const rows: Record<string, unknown>[] = []
  for (const [, data] of entries) {
    if (!data) continue
    const pages = data.pages ?? [data]
    for (const page of pages) rows.push(...(page.items ?? []))
  }
  return rows
}

function selectedRowFacts(
  queryClient: QueryClient,
  view: SubView,
  selected: MediaSelection | null,
  pageMode: boolean,
): RowFacts {
  if (!selected) return { state: 'empty' }
  if (view === 'estrenos') {
    // Estrenos renders the CALENDAR: its rows live in the ['calendar', ...]
    // cache the Calendar itself fills, and in NONE of the pane's listings —
    // looking there would report "missing" for a row we hold in full. The
    // type filter keeps an episode from matching a movie of the same id: the
    // cache holds BOTH types.
    const row = loadedRows(queryClient, 'calendar').find(
      (r) => r.id === selected.id && r.type === 'episode',
    )
    if (!row) return { state: 'missing' }
    return {
      state: 'ready',
      // A CalendarItem carries no folder and no series id (Sonarr's calendar
      // payload omits it): null is what the item said — never a guess, so
      // Archivos answers "no tiene ruta" and Episodios cannot name a series.
      path: null,
      grabbedAt: typeof row.grabbed_at === 'number' ? row.grabbed_at : null,
      grabbedDestination:
        typeof row.grabbed_destination === 'string' ? row.grabbed_destination : null,
      seriesId: null,
    }
  }
  const prefix = pageMode
    ? 'v2-series'
    : view === 'faltantes'
      ? 'wanted-episodes-infinite'
      : view === 'calidad'
        ? 'calidad-series'
        : 'all-series-infinite'
  const row = loadedRows(queryClient, prefix).find((r) => r.id === selected.id)
  if (!row) return { state: 'missing' }
  const grabbedAt = typeof row.grabbed_at === 'number' ? row.grabbed_at : null
  const grabbedDestination =
    typeof row.grabbed_destination === 'string' ? row.grabbed_destination : null
  if (view === 'faltantes') {
    // A WantedEpisode: no path field at all, and its series id (what the
    // Episodios tab needs) may be null in the payload — never inferred.
    return {
      state: 'ready',
      path: null,
      grabbedAt,
      grabbedDestination,
      seriesId: typeof row.series_id === 'number' ? row.series_id : null,
    }
  }
  // AllSeries: the id IS the series id, and the folder is its own.
  const rawPath = typeof row.path === 'string' ? row.path : ''
  return {
    state: 'ready',
    path: rawPath || null,
    grabbedAt,
    grabbedDestination,
    seriesId: selected.id,
  }
}

/** The Historial tab: the row's own grab record — grabbed_at and
 *  grabbed_destination — never /api/auto-copy/history, which is a global log
 *  and would imply a per-item history that does not exist. */
function PanelHistory({ facts }: { facts: RowFacts }) {
  if (facts.state === 'empty') return null
  if (facts.state === 'missing') return <p className="sec-tab-note">{ROW_MISSING}</p>
  if (facts.grabbedAt == null) return <p className="sec-tab-note">Nunca se pidió desde la app</p>
  return (
    <dl className="sec-history">
      <dt>Pedido el</dt>
      <dd>{new Date(facts.grabbedAt * 1000).toLocaleDateString('es-ES')}</dd>
      <dt>Enviado a</dt>
      {/* null destination means the arr's own library, per the type's contract. */}
      <dd>{facts.grabbedDestination ?? 'Biblioteca del arr'}</dd>
    </dl>
  )
}

interface SeriesProps {
  /** `'split'` is Series V1: no route reaches it, only its tests (grep `DEPRECATED(v1-split)`). */
  layout?: 'split' | 'page'
}

export function Series({ layout = 'split' }: SeriesProps) {
  // As in Películas: `page` is what the route serves — the detail REPLACES the list.
  const pageMode = layout === 'page'
  const [detailOpen, setDetailOpen] = useState(false)
  // The list stays mounted while hidden; only the window scroll needs restoring.
  const scrollY = useRef(0)
  const [quickRelease, setQuickRelease] = useState<ReleaseSearchItem | null>(null)
  const [quickScan, setQuickScan] = useState<ScanItem | null>(null)
  const [view, setView] = useState<SubView>('biblioteca')
  const [selected, setSelected] = useState<MediaSelection | null>(null)
  // Which detail tab is on screen. A row selection lands on Episodios — the
  // operator opens a series on its episodes — and every other tab is live.
  const [detailTab, setDetailTab] = useState<string>('Episodios')
  // The episode marked INSIDE the panel, never folded into `selected`: that
  // selection is the SERIES, and PanelEpisodes renders from facts.seriesId
  // derived from it — an episode's id would null that id and unmount the
  // very list that marked it. Cleared wherever `selected` changes.
  const [markedEpisode, setMarkedEpisode] = useState<SeriesEpisode | null>(null)
  const queryClient = useQueryClient()
  const uid = useId()
  const active = SUB_VIEWS.find((s) => s.id === view) ?? SUB_VIEWS[0]
  const facts = selectedRowFacts(queryClient, view, selected, pageMode)
  // The header speaks for the marked episode when there is one, and for the
  // selection otherwise — `selected` itself is only read, never rewritten.
  const detail = selected
    ? markedEpisode
      ? episodeDetail(markedEpisode, selected.detail.title)
      : selected.detail
    : null

  useEffect(() => {
    if (!pageMode || detailOpen) return
    window.scrollTo({ top: scrollY.current })
  }, [pageMode, detailOpen])

  function changeView(next: SubView) {
    setView(next)
    // The selection belongs to the list it came from: a switch resets it and
    // the mark it carried, and with it the tab that was showing that row's
    // data — back to Releases, where a fresh view waits for its own selection.
    setSelected(null)
    setMarkedEpisode(null)
    setDetailTab('Releases')
  }

  /** A row of the LIST becomes the selection. The tab follows it to
   *  Episodios, and any episode mark dies with the row that carried it. */
  function selectRow(selection: MediaSelection) {
    setSelected(selection)
    setMarkedEpisode(null)
    setDetailTab('Episodios')
  }

  /** Page mode: selecting marks the row, only opening replaces the list. */
  function markRow(selection: MediaSelection) {
    selectRow(selection)
    setDetailOpen(false)
  }

  function openDetail(selection: MediaSelection) {
    scrollY.current = window.scrollY
    selectRow(selection)
    setDetailOpen(true)
  }

  /** Marking an episode keeps the series selected and sends the panel to the
   *  search that episode needs — the Releases block keys its item on the mark,
   *  not on the series row. */
  function markEpisode(ep: SeriesEpisode) {
    setMarkedEpisode(ep)
    setDetailTab('Releases')
  }

  const showDetail = !pageMode || (selected !== null && detailOpen)

  return (
    <section className="section-shell sec-series">
      {/* DEPRECATED(v1-split): V1-only (drawn when `!pageMode`). */}
      {!pageMode && <div className="sec-subtabs" role="tablist" aria-label="Sub-vistas de Series">
        {SUB_VIEWS.map((s) => (
          <button
            key={s.id}
            type="button"
            role="tab"
            id={`${uid}-tab-${s.id}`}
            aria-selected={view === s.id}
            aria-controls={`${uid}-list`}
            className={`sec-subtab${view === s.id ? ' is-active' : ''}`}
            onClick={() => changeView(s.id)}
          >
            {s.label}
          </button>
        ))}
      </div>}

      <div className={pageMode ? 'sec-page' : 'sec-split'}>
        <section
          className="sec-master"
          role="tabpanel"
          id={`${uid}-list`}
          aria-labelledby={pageMode ? undefined : `${uid}-tab-${active.id}`}
          hidden={pageMode && detailOpen}
        >
          {/* DEPRECATED(v1-split): V1-only (drawn when `!pageMode`). */}
          {!pageMode && (
            <div className="sec-master-head">
              <span className="sec-master-title">Series</span>
              <span className="sec-master-sub">{active.label}</span>
            </div>
          )}

          {pageMode ? (
            <SeriesV2List
              selectedId={selected?.id ?? null}
              onSelect={markRow}
              onOpen={openDetail}
              onReleases={setQuickRelease}
              onScan={setQuickScan}
            />
          ) : view === 'estrenos' ? (
            // The calendar IS the list of this sub-view — episode items only.
            // It keeps its own date range and navigation; a card click
            // reports the selection instead of opening the release search
            // as a modal, which is what the other sub-views' rows do.
            <Calendar
              type="episode"
              onSelect={(item) => {
                // A calendar card is not a row of the list: it is an episode
                // with no series id to list (see selectedRowFacts), so it
                // selects without landing on Episodios — Releases stays on
                // duty, as it has since the view switch put it there.
                setMarkedEpisode(null)
                setSelected({
                  id: item.id,
                  detail: estrenoDetail(item),
                  release: estrenoRelease(item),
                })
              }}
            />
          ) : view === 'calidad' ? (
            // PR 4: the class list. Its rows are selectable like the pane's.
            <CalidadSeries selectedId={selected?.id ?? null} onSelect={selectRow} />
          ) : (
            // The pane styles its rows under a `.wanted` ancestor (its action
            // buttons are `.wanted .search-item`), so the column provides it.
            // 'section' is what gives them the prototype's dense shape.
            <div className="wanted">
              <MediaPane
                kind="episodes"
                namespace="series"
                filter={view === 'biblioteca' ? 'all' : 'missing'}
                // The two buttons ARE the two sub-views: "Faltantes" and
                // "Todas" are the same choice as the tab above, so they are
                // wired to it rather than holding a second filter the tabs
                // would contradict. The name search beside them is independent.
                showFilterButtons
                onFilterChange={(f) => changeView(f === 'missing' ? 'faltantes' : 'biblioteca')}
                selectedId={selected?.id ?? null}
                onSelect={selectRow}
                variant="section"
              />
            </div>
          )}
        </section>

        {showDetail && (
        <section
          className={pageMode ? 'sec-detail sec-detail-page' : 'sec-detail'}
          aria-label="Panel de detalle"
        >
          <div className="sec-detail-sticky">
          {pageMode && selected && (
            <div className="sec-detail-actions">
              <QuickActionsMenu
                items={[
                  { label: 'Buscar releases', onSelect: () => setDetailTab('Releases') },
                  {
                    label: 'Escanear carpeta',
                    onSelect: () =>
                      setQuickScan({
                        type: 'series',
                        id: selected.id,
                        title: selected.detail.title,
                        source: 'sonarr',
                      }),
                  },
                ]}
              />
              <button
                type="button"
                className="sec-detail-close"
                aria-label="Cerrar detalle"
                onClick={() => setDetailOpen(false)}
              >
                ✕
              </button>
            </div>
          )}
          <div className="sec-detail-head">
            {detail?.poster ? (
              <img
                className="sec-poster sec-poster-img"
                src={detail.poster}
                alt=""
              />
            ) : (
              <span className="sec-poster" aria-hidden="true" />
            )}
            <div className="sec-detail-titles">
              <h3>{detail ? detail.title : 'Sin selección'}</h3>
              <dl className="sec-meta">
                {detail ? (
                  <>
                    {detail.meta.map((m) => (
                      <Fragment key={m.label}>
                        <dt>{m.label}</dt>
                        <dd>{m.value}</dd>
                      </Fragment>
                    ))}
                    {detail.grab && (
                      <>
                        <dt>Descarga</dt>
                        <dd className="sec-grabbed">{detail.grab}</dd>
                      </>
                    )}
                  </>
                ) : (
                  <>
                    <dt>Año</dt>
                    <dd>—</dd>
                    <dt>Estado</dt>
                    <dd>—</dd>
                    <dt>Calidad</dt>
                    <dd>—</dd>
                    <dt>Ruta</dt>
                    <dd>—</dd>
                  </>
                )}
              </dl>
            </div>
          </div>

          <div className="sec-detail-tabs" role="group" aria-label="Pestañas del detalle">
            {DETAIL_TABS.map((t) => (
              <button
                key={t}
                type="button"
                className={`sec-dtab${t === detailTab ? ' is-active' : ''}`}
                // Every tab is real since PR 6: Releases holds the search
                // (PR 5), Episodios the series' episodes, Archivos the folder
                // listing, Historial the row's own grab record. None is a
                // disabled placeholder any more.
                onClick={() => setDetailTab(t)}
              >
                {t}
              </button>
            ))}
          </div>
          </div>

          {!selected && (
            <p className="sec-empty sec-empty-detail">{PANEL_EMPTY}</p>
          )}

          {/* The release search, inline in the panel: for the row the
              operator selected — or, once an episode is marked, for THAT
              episode. A different key is a different search: no state
              (results, filters, marks) may leak from one to the next, which
              is why marking an episode changes the key as a row change does. */}
          {selected && detailTab === 'Releases' && (
            <ReleaseSearchModal
              key={markedEpisode ? episodeIdentity(markedEpisode) : selected.id}
              item={
                markedEpisode
                  ? episodeRelease(markedEpisode, selected.detail.title)
                  : selected.release
              }
              presentation="panel"
            />
          )}

          {/* PR 6: the three tabs that used to be markers. Each renders its
              own honest states; with no selection the panel shows PANEL_EMPTY
              above and no tab content at all. */}
          {selected && detailTab === 'Episodios' && (
            <PanelEpisodes facts={facts} marked={markedEpisode} onMark={markEpisode} />
          )}
          {selected && detailTab === 'Archivos' && <PanelFiles facts={facts} />}
          {selected && detailTab === 'Historial' &&
            (pageMode ? (
              <GrabHistory facts={facts} release={selected.release} />
            ) : (
              <PanelHistory facts={facts} />
            ))}

          {!pageMode && <p className="sec-panel-note">{PANEL_NOTE}</p>}
        </section>
        )}
      </div>

      {quickRelease && (
        <ReleaseSearchModal item={quickRelease} onClose={() => setQuickRelease(null)} />
      )}
      {quickScan && <ScanModal item={quickScan} onClose={() => setQuickScan(null)} />}

      {/* DEPRECATED(v1-split): V1-only (drawn when `!pageMode`). */}
      {!pageMode && (
      <section className="sec-notes">
        <h3>Notas de implementación</h3>
        <ol>
          {NOTES.map((n) => (
            <li key={n.pr}>
              <strong>{n.pr}</strong> — {n.text}
            </li>
          ))}
        </ol>
      </section>
      )}
    </section>
  )
}
