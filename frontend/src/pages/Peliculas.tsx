import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { Calendar } from '../features/calendar/Calendar.tsx'
import { MediaPane, type MediaDetail, type MediaSelection } from '../features/media-pane/MediaPane.tsx'
import { ReleaseSearchModal, fetchOwnGrabs, grabsIdKindOf, type ReleaseSearchItem } from '../features/release-search/ReleaseSearchModal.tsx'
import { fetchRoutingFolders } from '../features/release-search/helpers.ts'
import { PeliculasV2List } from './PeliculasV2List.tsx'
import { QuickActionsMenu } from './QuickActionsMenu.tsx'
import { ScanModal, type ScanItem } from '../features/media-pane/components/ScanModal.tsx'
import { formatGrabMark } from '../shared/utils/grabMark.ts'
import { errorMessage } from '../shared/utils/text.ts'
import { PanelFiles, ROW_MISSING } from '../shared/ui/PanelFiles.tsx'
import { ProbeLibraryCard } from '../shared/ui/ProbeLibraryCard.tsx'
import { CalidadMovies } from '../features/quality/CalidadMovies.tsx'
import type { CalendarItem } from '../shared/types.ts'
import './Sections.css'

/**
 * Películas — master–detail (F-08).
 *
 * PR 6 of the plan: the detail panel's tabs all carry real data. Releases
 * (PR 5) holds the release search inline; Archivos lists the selected row's
 * folder read-only through GET /api/files/browse; Historial lists THIS
 * app's own requests for the title (GET /api/grabs), never the global
 * auto-copy log — the row's own record only stands in while the log loads.
 * The sub-views are unchanged: Biblioteca and Faltantes render MediaPane,
 * Estrenos the calendar, and Calidad the class list — movies grouped by the
 * quality of the file Radarr owns.
 */

type SubView = 'biblioteca' | 'faltantes' | 'estrenos' | 'calidad'

interface SubViewDef {
  id: SubView
  label: string
}

// DEPRECATED(v1-split): sub-view tabs are drawn only when `!pageMode`.
const SUB_VIEWS: SubViewDef[] = [
  { id: 'biblioteca', label: 'Biblioteca' },
  // 'Faltantes' is not a tab any more: it lives in the filter buttons beside
  // the name search (PR #150). The view itself is unchanged — only the
  // control that reaches it. `SUB_VIEWS[0]` stays biblioteca.
  { id: 'estrenos', label: 'Estrenos' },
  { id: 'calidad', label: 'Calidad' },
]

const DETAIL_TABS = ['Releases', 'Archivos', 'Historial']

// DEPRECATED(v1-split): the PR checklist is drawn only when `!pageMode`.
const NOTES: { pr: string; text: string }[] = [
  { pr: 'PR 1 ✅', text: 'techo: navegación, rutas y la envoltura maestro–detalle.' },
  { pr: 'PR 2 ✅', text: 'Biblioteca y Faltantes muestran las listas reales, extraídas de la sección Faltantes; la selección rellena el panel de detalle.' },
  { pr: 'PR 3 ✅', text: 'Estrenos muestra el calendario: solo películas aquí, solo episodios en Series.' },
  { pr: 'PR 4 ✅', text: 'Calidad agrupa por clase: aquí la clase sale de la calidad del archivo de Radarr, con la carpeta como confirmación; en Series sale de su carpeta (Sonarr no da calidad en su lista).' },
  { pr: 'PR 5 ✅', text: 'buscar releases vive en la pestaña Releases del panel y las filas adoptan la forma del prototipo (mini póster, estado, calidad y ruta); desde la lista y desde el calendario de Estrenos ya no se abre ningún modal.' },
  { pr: 'PR 6 ✅', text: 'Archivos e Historial dejan de ser marcadores: la pestaña Archivos lista la ruta de la selección con browsePath (solo lectura) y Historial enseña el grabbed_at/grabbed_destination de la propia fila.' },
  { pr: 'PR 7 (este) ✅', text: 'los menús Faltantes y Calendario se retiran del lateral y sus tests migran a las secciones.' },
]

const PANEL_EMPTY = 'Selecciona un elemento de la lista para ver su detalle.'
const PANEL_NOTE =
  'La búsqueda de releases vive en la pestaña Releases de este panel (PR 5): las filas del calendario de Estrenos seleccionan aquí como cualquier otra. Las pestañas Archivos e Historial se llenan con datos reales desde el PR 6.'

/* ── Calidad (PR 4) ─────────────────────────────────────────────────────────
/* ── Estrenos (the calendar selects, PR 5's last gap) ───────────────────────
 * A CalendarItem carries only its own fields: the release date Radarr
 * reported, the movie's year, the has_file flag and the grab mark. Nothing
 * else — no path, no quality — so nothing else is built here.
 */

function estrenoDetail(item: CalendarItem): MediaDetail {
  const meta: { label: string; value: string }[] = []
  if (item.year != null) meta.push({ label: 'Año', value: String(item.year) })
  // The date Radarr's calendar put the card on: physicalRelease (or the
  // closest date it has) — the only date the item knows.
  if (item.date) meta.push({ label: 'Fecha', value: item.date })
  // Straight from the flag the card's own ✓ badge reads: the calendar has no
  // path_exists, so "En biblioteca" (which needs it) would be a guess.
  meta.push({ label: 'Estado', value: item.has_file ? 'Con archivo' : 'Sin archivo' })
  return {
    title: item.title,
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

/* ── Detail-panel tabs (PR 6) ──────────────────────────────────────────────
 * The tabs read facts the SELECTION does not carry: MediaPane hands the panel
 * only { id, detail, release } — MediaDetail deliberately holds no path (its
 * docstring says the panel must not invent one) and no raw grab fields. So
 * the tabs re-read the very list the sub-view rendered the row from, by that
 * list's own query keys: the clicked row is always in one of those loaded
 * pages (a pane listing, or in Estrenos the calendar's own cache), and this
 * join issues no request of its own.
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
  pageMode = false,
): RowFacts {
  if (!selected) return { state: 'empty' }
  if (view === 'estrenos') {
    // Estrenos renders the CALENDAR: its rows live in the ['calendar', ...]
    // cache the Calendar itself fills, and in NONE of the pane's listings —
    // looking there would report "missing" for a row we hold in full. The
    // type filter keeps a movie from matching an episode of the same id: the
    // cache holds BOTH types.
    const row = loadedRows(queryClient, 'calendar').find(
      (r) => r.id === selected.id && r.type === 'movie',
    )
    if (!row) return { state: 'missing' }
    return {
      state: 'ready',
      // A CalendarItem carries no folder and no series id: null is what the
      // item said, and Archivos renders it as the honest "no tiene ruta".
      path: null,
      grabbedAt: typeof row.grabbed_at === 'number' ? row.grabbed_at : null,
      grabbedDestination:
        typeof row.grabbed_destination === 'string' ? row.grabbed_destination : null,
      seriesId: null,
    }
  }
  // The V2 page keeps its page of the catalogue under its own key, so the panel
  // has to look THERE first — searching the V1 listings reports "missing" for a
  // row the page is showing.
  const prefix = pageMode
    ? 'v2-movies'
    : view === 'faltantes'
      ? 'wanted-movies-infinite'
      : view === 'calidad'
        ? 'calidad-movies'
        : 'all-movies-infinite'
  const row = loadedRows(queryClient, prefix).find((r) => r.id === selected.id)
  if (!row) return { state: 'missing' }
  const rawPath = typeof row.path === 'string' ? row.path : ''
  return {
    state: 'ready',
    // A WantedMovie has no `path` field at all: "" here is what the row said,
    // and the Archivos tab renders it as the honest "no tiene ruta".
    path: view === 'faltantes' || !rawPath ? null : rawPath,
    grabbedAt: typeof row.grabbed_at === 'number' ? row.grabbed_at : null,
    grabbedDestination:
      typeof row.grabbed_destination === 'string' ? row.grabbed_destination : null,
    seriesId: null,
  }
}

/** The Historial tab: THIS app's own request log for the title
 *  (GET /api/grabs — every download we asked for), never
 *  /api/auto-copy/history, a global log that would imply a per-item history
 *  that does not exist. The row's own record stands in only while the log
 *  loads; a failed read is unknown, never "we never asked". */
function PanelHistory({ facts, release }: { facts: RowFacts; release: ReleaseSearchItem }) {
  const kind = grabsIdKindOf(release)
  const historyQuery = useQuery({
    queryKey: ['grabs', release.source, kind, release.id],
    queryFn: () => fetchOwnGrabs(release.source, kind, release.id),
    retry: false,
  })

  if (facts.state === 'empty') return null
  if (facts.state === 'missing') return <p className="sec-tab-note">{ROW_MISSING}</p>
  if (historyQuery.isLoading) {
    // The row's own record is a fact from the same log — fine to show while
    // the full list loads; with no record there is nothing known yet.
    if (facts.grabbedAt == null) return <p className="sec-tab-note">Cargando peticiones…</p>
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
  if (historyQuery.isError) return <p className="sec-tab-note">No se pudo leer el historial de peticiones</p>
  const requests = historyQuery.data ?? []
  if (requests.length === 0) return <p className="sec-tab-note">Nunca se pidió desde la app</p>
  return (
    <>
      {requests.map((grab, index) => (
        <dl className="sec-history" key={`${grab.grabbed_at ?? 'x'}-${index}`}>
          {grab.grabbed_at != null && (
            <Fragment>
              <dt>Pedido el</dt>
              <dd>{new Date(grab.grabbed_at * 1000).toLocaleDateString('es-ES')}</dd>
            </Fragment>
          )}
          {grab.quality && (
            <Fragment>
              <dt>Calidad</dt>
              <dd>{grab.quality}</dd>
            </Fragment>
          )}
          <dt>Enviado a</dt>
          {/* null destination means the arr's own library, per the type's contract. */}
          <dd>{grab.destination ?? 'Biblioteca del arr'}</dd>
        </dl>
      ))}
    </>
  )
}

interface PeliculasProps {
  /** @deprecated `'split'` is Películas V1: no route reaches it, only its tests. Marked 2026-11-14 to analyse and remove (grep `DEPRECATED(v1-split)`). */
  layout?: 'split' | 'page'
}

export function Peliculas({ layout = 'split' }: PeliculasProps) {
  // S1/S3 («detalle-pantalla»): `split` is the deprecated V1 — no route reaches
  // it any more (its tests keep it honest); `page` is the V2 the routes serve:
  // no tabs, and the detail REPLACES the list instead of sitting beside it.
  const pageMode = layout === 'page'
  const [view, setView] = useState<SubView>('biblioteca')
  const [selected, setSelected] = useState<MediaSelection | null>(null)
  // S3 (corrección 2026-11-02): selecting and opening are two gestures. The
  // row marks the selection — what the quick actions act on — and only the
  // arrow sets this flag, which is what replaces the list with the detail.
  const [detailOpen, setDetailOpen] = useState(false)
  // S8 («peliculas-v2-pulido»): the list stays MOUNTED while the detail is on
  // screen and is only hidden, so the way back keeps its chips, its search, its
  // page and its scroll. The window's own scroll is saved here and restored on
  // return, since hiding the list shortens the document.
  const scrollY = useRef(0)
  // Which detail tab is on screen. Releases first: it is the tab the panel
  // has opened with since PR 5, and every other tab is live since PR 6.
  const [detailTab, setDetailTab] = useState<string>('Releases')
  // Two modals, one owner: the V2 list's menu and the detail's menu open the
  // same search and the same scan, so the state cannot live in either of them.
  const [quickRelease, setQuickRelease] = useState<ReleaseSearchItem | null>(null)
  const [quickScan, setQuickScan] = useState<ScanItem | null>(null)
  const queryClient = useQueryClient()
  const uid = useId()
  const active = SUB_VIEWS.find((s) => s.id === view) ?? SUB_VIEWS[0]
  const facts = selectedRowFacts(queryClient, view, selected, pageMode)
  // T3: the Archivos tab aggregates the routing folders with the movie's own
  // folder, and the V2 list needs them for its destination chips.
  const foldersQuery = useQuery({
    queryKey: ['routing-folders'],
    queryFn: fetchRoutingFolders,
    // The folders are settings, not live data: a save invalidates the page anyway.
    staleTime: 5 * 60_000,
    enabled: pageMode || (detailTab === 'Archivos' && !!selected),
  })

  // The detail is gone and the list is back: put the scroll where it was.
  useEffect(() => {
    if (!pageMode || detailOpen) return
    window.scrollTo({ top: scrollY.current })
  }, [pageMode, detailOpen])

  function changeView(next: SubView) {
    setView(next)
    // The selection belongs to the list it came from: a switch resets it,
    // and with it the tab that was showing the deselected row's data.
    setSelected(null)
    setDetailOpen(false)
    setDetailTab('Releases')
  }

  function selectRow(selection: MediaSelection | null) {
    setSelected(selection)
    setDetailOpen(false)
  }

  function openDetail(selection: MediaSelection) {
    scrollY.current = window.scrollY
    setSelected(selection)
    setDetailOpen(true)
  }

  /** V2 draws the detail only while it is open; V1 always has its column. */
  const showDetail = !pageMode || (selected !== null && detailOpen)

  return (
    <section className="section-shell sec-peliculas">
      {/* DEPRECATED(v1-split): V1-only (drawn when `!pageMode`). */}
      {!pageMode && <div className="sec-subtabs" role="tablist" aria-label="Sub-vistas de Películas">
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
          aria-labelledby={`${uid}-tab-${active.id}`}
          // Hidden, never unmounted: the detail replaces the list on screen but
          // the list keeps its own state for the way back (S8).
          hidden={pageMode && detailOpen}
        >
          {/* DEPRECATED(v1-split): V1-only (drawn when `!pageMode`). */}
          {!pageMode && (
            <div className="sec-master-head">
              <span className="sec-master-title">Películas</span>
              <span className="sec-master-sub">{active.label}</span>
            </div>
          )}

          {pageMode ? (
            <PeliculasV2List
              selectedId={selected?.id ?? null}
              onSelect={selectRow}
              onOpen={openDetail}
              onReleases={setQuickRelease}
              onScan={setQuickScan}
            />
          ) : view === 'estrenos' ? (
            // The calendar IS the list of this sub-view — movie items only.
            // It keeps its own date range and navigation; a card click
            // reports the selection instead of opening the release search
            // as a modal, which is what the other sub-views' rows do.
            <Calendar
              type="movie"
              onSelect={(item) =>
                setSelected({
                  id: item.id,
                  detail: estrenoDetail(item),
                  release: estrenoRelease(item),
                })
              }
            />
          ) : view === 'calidad' ? (
            // PR 4: the class list. Its rows are selectable like the pane's.
            <CalidadMovies selectedId={selected?.id ?? null} onSelect={setSelected} />
          ) : (
            // The pane styles its rows under a `.wanted` ancestor (its action
            // buttons are `.wanted .search-item`), so the column provides it.
            // 'section' is what gives them the prototype's dense shape.
            <div className="wanted">
              <MediaPane
                kind="movies"
                namespace="peliculas"
                filter={view === 'biblioteca' ? 'all' : 'missing'}
                // The two buttons ARE the two sub-views: "Faltantes" and
                // "Todas" are the same choice as the tab above, so they are
                // wired to it rather than holding a second filter the tabs
                // would contradict. The name search beside them is independent.
                showFilterButtons
                onFilterChange={(f) => changeView(f === 'missing' ? 'faltantes' : 'biblioteca')}
                selectedId={selected?.id ?? null}
                onSelect={setSelected}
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
          {pageMode && (
            <div className="sec-detail-actions">
              {pageMode && selected && (
                <QuickActionsMenu
                  items={[
                    // The search already lives in the Releases tab: the
                    // action takes you there instead of opening a second,
                    // identical search over the same panel.
                    { label: 'Buscar releases', onSelect: () => setDetailTab('Releases') },
                    {
                      label: 'Escanear carpeta',
                      onSelect: () =>
                        setQuickScan({
                          type: 'movie',
                          id: selected.id,
                          title: selected.detail.title,
                          source: 'radarr',
                        }),
                    },
                  ]}
                />
              )}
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
            {selected?.detail.poster ? (
              <img
                className="sec-poster sec-poster-img"
                src={selected.detail.poster}
                alt=""
              />
            ) : (
              <span className="sec-poster" aria-hidden="true" />
            )}
            <div className="sec-detail-titles">
              <div className="sec-detail-titlerow">
                <h3>{selected ? selected.detail.title : 'Sin selección'}</h3>
                {selected?.detail.monitored != null && (
                  <span
                    className={`sec-detail-mon${selected.detail.monitored ? ' on' : ''}`}
                  >
                    <span className="sec-detail-mon-dot" aria-hidden="true" />
                    {selected.detail.monitored ? 'Monitoreada' : 'Sin monitorear'}
                  </span>
                )}
              </div>
              {selected?.detail.year != null && selected.detail.runtime != null && (
                <p className="sec-detail-sub">
                  {selected.detail.year} • {selected.detail.runtime} min
                </p>
              )}
              <dl className="sec-meta">
                {selected ? (
                  <>
                    {selected.detail.meta.map((m) => (
                      <Fragment key={m.label}>
                        <dt>{m.label}</dt>
                        <dd>{m.value}</dd>
                      </Fragment>
                    ))}
                    {selected.detail.grab && (
                      <>
                        <dt>Descarga</dt>
                        <dd className="sec-grabbed">{selected.detail.grab}</dd>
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
              {selected &&
                (selected.detail.imdb_id || selected.detail.radarr_id != null) && (
                  <div className="sec-detail-chips">
                    {selected.detail.imdb_id && (
                      <span className="sec-detail-chip">{selected.detail.imdb_id}</span>
                    )}
                    {selected.detail.radarr_id != null && (
                      <span className="sec-detail-id">
                        Radarr ID: #{selected.detail.radarr_id}
                      </span>
                    )}
                  </div>
                )}
            </div>
          </div>

          <div className="sec-detail-tabs" role="group" aria-label="Pestañas del detalle">
            {DETAIL_TABS.map((t) => (
              <button
                key={t}
                type="button"
                className={`sec-dtab${t === detailTab ? ' is-active' : ''}`}
                // Every tab is real since PR 6: Releases holds the search
                // (PR 5), Archivos the folder listing, Historial the row's
                // own grab record. None is a disabled placeholder any more.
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

          {/* The release search, inline in the panel, for the row the
              operator selected — Releases tab since PR 5. A different row is
              a different search: keyed so no state (results, filters, marks)
              leaks from one title to the next. */}
          {selected && detailTab === 'Releases' && (
            <ReleaseSearchModal
              key={selected.id}
              item={selected.release}
              presentation="panel"
            />
          )}

          {/* PR 6: the two tabs that used to be markers. Each renders its own
              honest states; with no selection the panel shows PANEL_EMPTY
              above and no tab content at all. */}
          {selected && detailTab === 'Archivos' &&
            (foldersQuery.isError ? (
              <div className="wanted-error" role="alert">
                <strong>No se pudieron leer las carpetas de enrutado</strong>
                <span>{errorMessage(foldersQuery.error)}</span>
              </div>
            ) : foldersQuery.data ? (
              // The sweep belongs to the library, not to one movie: in the V2
              // it lives in the list's Acciones rápidas, so the detail keeps
              // only the files (S4). V1 has no such menu and keeps it here.
              <>
                {/* DEPRECATED(v1-split): V1-only (drawn when `!pageMode`). */}
                {!pageMode && <ProbeLibraryCard />}
                <PanelFiles
                  facts={facts}
                  folders={foldersQuery.data}
                  // S3 (corrected): the card head's chip opens the flow at the
                  // card's folder. V2 only: V1/Series keep the plain listing.
                  onSearchInFolder={
                    pageMode && selected
                      ? (target) =>
                          setQuickScan({
                            type: 'movie',
                            id: selected.id,
                            title: selected.detail.title,
                            source: 'radarr',
                            initialPath: target.path || undefined,
                            replacePath: target.replaceVideo,
                          })
                      : undefined
                  }
                />
              </>
            ) : (
              <p className="sec-tab-note">Cargando carpetas…</p>
            ))}
          {selected && detailTab === 'Historial' && <PanelHistory facts={facts} release={selected.release} />}

          <p className="sec-panel-note">{PANEL_NOTE}</p>
        </section>
        )}
      </div>

      {/* The implementation notes are for whoever builds this screen, not for
          whoever uses it: the V2 page is the design, so it leaves them to V1. */}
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
