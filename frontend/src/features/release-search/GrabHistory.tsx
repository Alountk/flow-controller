import { Fragment } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchOwnGrabs, grabsIdKindOf, type ReleaseSearchItem } from './ReleaseSearchModal.tsx'
import { ROW_MISSING } from '../../shared/ui/PanelFiles.tsx'

export type HistoryFacts =
  | { state: 'empty' }
  | { state: 'missing' }
  | { state: 'ready'; grabbedAt: number | null; grabbedDestination: string | null }

/** The Historial tab: THIS app's own request log for the title
 *  (GET /api/grabs — every download we asked for), never
 *  /api/auto-copy/history, a global log that would imply a per-item history
 *  that does not exist. The row's own record stands in only while the log
 *  loads; a failed read is unknown, never "we never asked". */
export function GrabHistory({
  facts,
  release,
}: {
  facts: HistoryFacts
  release: ReleaseSearchItem
}) {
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
