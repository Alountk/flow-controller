import { useEffect } from 'react'
import { STAGE_LABELS, type Trace } from '../../shared/types.ts'
import { formatBytes } from '../../shared/utils/text.ts'

function DetailRow({
  label,
  value,
  mono = false,
}: {
  label: string
  value: string | number | null | undefined
  mono?: boolean
}) {
  return (
    <>
      <dt>{label}</dt>
      <dd className={mono ? 'sg-det-mono' : undefined}>{value ?? '—'}</dd>
    </>
  )
}

// Overlay sibling of `.sg` inside `.sg-frame` so opening it never re-flows the list.
export function TraceDetailPanel({ trace, onClose }: { trace: Trace; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const torrent = trace.torrent
  const queue = trace.queue
  const messages = queue?.messages ?? []

  return (
    <aside className="sg-det" aria-label={`Detalle de ${trace.title}`}>
      <div className="sg-det-head">
        <h3 className="sg-det-title">{trace.title}</h3>
        <span className={`sg-svc sg-${trace.source}`}>{trace.source}</span>
        <span className={`sg-pill sg-pill-${trace.stage}`}>{STAGE_LABELS[trace.stage]}</span>
        {trace.category_ok === false && (
          <span className="sg-chip sg-chip-warn" title={trace.expected_category ?? undefined}>
            Cat. incorrecta
          </span>
        )}
        {trace.paused && <span className="sg-chip">En pausa</span>}
        <button
          type="button"
          className="sg-det-close"
          aria-label="Cerrar detalle"
          onClick={onClose}
          autoFocus
        >
          ×
        </button>
      </div>

      <section className="sg-det-group">
        <h4 className="sg-det-group-title">General</h4>
        <dl className="sg-det-meta">
          <DetailRow label="Etapa" value={STAGE_LABELS[trace.stage]} />
          <DetailRow label="Fecha" value={trace.date} />
          <DetailRow label="Índice" value={trace.indexer} />
          <DetailRow label="Cliente de descarga" value={trace.download_client} />
          <DetailRow label="Host del cliente" value={trace.download_client_host} />
          <DetailRow label="ID de descarga" value={trace.download_id} mono />
          <DetailRow label="Hash emparejado" value={trace.matched_hash} mono />
          <DetailRow label="Pausa" value={trace.paused ? 'Sí' : 'No'} />
          <dt>Progreso</dt>
          <dd className="sg-det-progress">
            {torrent ? (
              <>
                <div
                  className="sg-bar"
                  role="progressbar"
                  aria-valuenow={torrent.progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Progreso de ${trace.title} (detalle)`}
                >
                  <i style={{ width: `${torrent.progress}%` }} />
                </div>
                <span>{torrent.progress}%</span>
              </>
            ) : (
              '—'
            )}
          </dd>
        </dl>
      </section>

      <section className="sg-det-group">
        <h4 className="sg-det-group-title">Ficheros</h4>
        <dl className="sg-det-meta">
          {torrent && (
            <>
              <DetailRow label="Estado del torrent" value={torrent.state} />
              <DetailRow label="Categoría" value={torrent.category} />
              <DetailRow label="Tamaño" value={torrent.size === null ? null : formatBytes(torrent.size)} />
              <DetailRow label="Guardado en" value={torrent.save_path} mono />
              <DetailRow label="Ruta actual" value={torrent.current_path} mono />
              <DetailRow label="Contenido" value={torrent.content_path} mono />
            </>
          )}
          <DetailRow label="Destino" value={trace.destination} mono />
          {queue && <DetailRow label="Ruta de salida" value={queue.output_path} mono />}
        </dl>
      </section>

      <section className="sg-det-group">
        <h4 className="sg-det-group-title">Bloqueo/Cola</h4>
        <dl className="sg-det-meta">
          {queue && (
            <>
              <DetailRow label="Estado de la cola" value={queue.state} />
              <DetailRow label="Estado de importación" value={queue.status} />
            </>
          )}
          <DetailRow label="Categoría esperada" value={trace.expected_category} />
          <DetailRow label="ID de cola" value={trace.ids.queue_id} mono />
          <DetailRow label="ID de episodio" value={trace.ids.episode_id} mono />
          <DetailRow label="ID de película" value={trace.ids.movie_id} mono />
          <DetailRow label="ID de serie" value={trace.ids.series_id} mono />
        </dl>
      </section>

      {messages.length > 0 && (
        <div className="sg-det-why">
          <span className="sg-det-why-label">Motivo</span>
          <ol className="sg-det-why-list">
            {messages.map((m, i) => (
              <li key={`${i}-${m}`}>{m}</li>
            ))}
          </ol>
        </div>
      )}
    </aside>
  )
}
