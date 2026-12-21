import { useState, type CSSProperties } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Icon } from '../../shared/ui/Icon.tsx'
import { STAGE_LABELS, type ActionKey, type ActionMeta } from '../../shared/types.ts'
import { fetchMainVideo, type QueueOp } from '../../shared/api/files.ts'
import { formatBytes } from '../../shared/utils/text.ts'
import { relativeTime } from '../../shared/utils/time.ts'
import { TraceActions, type TaskProgress } from '../trace-actions/TraceActions.tsx'
import {
  cardPath,
  qualityOf,
  type CopyRowData,
  type MixRowData,
  type TraceRowData,
} from './model.ts'
import { rowProgress } from '../../pages/rowProgress.ts'
import { TraceStepper, type CopyPhase } from '../../pages/TraceStepper.tsx'

// Inline so the one-shot highlight border appears and clears with the URL marker logic.
const HIGHLIGHT_STYLE: CSSProperties = { borderLeft: '3px solid var(--accent)' }

export function TraceRow({
  row,
  meta,
  safeMode,
  onDone,
  onDetails,
  highlighted,
}: {
  row: TraceRowData
  meta: Record<ActionKey, ActionMeta>
  safeMode: boolean
  onDone: () => void
  onDetails: () => void
  highlighted?: boolean
}) {
  const trace = row.trace
  const [copyTask, setCopyTask] = useState<TaskProgress | null>(null)
  const copyPhase: CopyPhase = copyTask ? (copyTask.status === 'importing' ? 'importing' : 'copying') : null
  const bar = rowProgress(trace, copyTask)
  const showBar =
    trace.torrent !== null &&
    (trace.stage === 'downloading' || trace.stage === 'downloaded' || trace.stage === 'importing')
  const reasons: string[] =
    trace.queue?.messages.length
      ? trace.queue.messages
      : trace.category_ok === false && trace.torrent?.category
        ? [`Categoría «${trace.torrent.category}»; se esperaba «${trace.expected_category ?? '—'}»`]
        : []
  const quality = qualityOf(trace.title)
  const path = cardPath(trace)
  // Fallback to live disk size because finished downloads may drop out of the client listing.
  const diskQuery = useQuery({
    queryKey: ['trace-disk-size', path],
    queryFn: () => fetchMainVideo(path),
    enabled: !!path && trace.stage !== 'downloading',
    staleTime: 60_000,
  })
  const onDisk = diskQuery.data?.ok ? (diskQuery.data.size ?? 0) : 0
  const size = onDisk || trace.torrent?.size || 0

  return (
    <article
      className={`sg-row sg-row-trace sg-${row.bucket}${highlighted ? ' sg-row-highlight' : ''}`}
      style={highlighted ? HIGHLIGHT_STYLE : undefined}
      aria-label={trace.title}
    >
      <div className="sg-trace-grid">
        <div className="sg-col-id">
          <div className="sg-id-meta">
            <span className={`sg-svc sg-${trace.source}`}>{trace.source}</span>
            {quality && <span className="sg-quality">{quality}</span>}
            {trace.category_ok === false && (
              <span className="sg-chip sg-chip-warn" title={trace.expected_category ?? undefined}>
                Cat. incorrecta
              </span>
            )}
            {trace.paused && <span className="sg-chip">En pausa</span>}
          </div>
          <span className="sg-title" title={trace.title}>
            {trace.title}
          </span>
          {path && (
            <div className="sg-path" title={path}>
              <Icon name="folder" size={13} />
              <span>{path}</span>
            </div>
          )}
          {size > 0 && (
            <div className="sg-path sg-size" title={onDisk ? 'Tamaño en disco' : 'Tamaño de la descarga'}>
              <Icon name="hard_drive" size={13} />
              <span>{formatBytes(size)}</span>
            </div>
          )}
        </div>
        <div className="sg-col-life">
          <TraceStepper trace={trace} phase={copyPhase} />
          {showBar && (
            <div className="sg-row-prog">
              <div
                className="sg-bar"
                role="progressbar"
                aria-valuenow={bar.pct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={`Progreso de ${trace.title}`}
              >
                <i style={{ width: `${bar.pct}%` }} />
              </div>
              <span className="sg-pct">{bar.label}</span>
            </div>
          )}
        </div>
        <div className="sg-col-state">
          <span className={`sg-pill sg-pill-${trace.stage}`}>
            <i className="sg-dot" aria-hidden="true" />
            {STAGE_LABELS[trace.stage]}
          </span>
          <span className="sg-age">{relativeTime(trace.date)}</span>
        </div>
        <div className="sg-col-actions">
          <TraceActions
            trace={trace}
            meta={meta}
            safeMode={safeMode}
            onDone={onDone}
            onCopyTask={setCopyTask}
          />
          <button type="button" className="sg-detail-btn" onClick={onDetails}>
            Ver detalles
            <Icon name="chevron_right" size={14} />
          </button>
        </div>
      </div>
      {reasons.length > 0 && (
        <div className="sg-why">
          <Icon name="warning" size={16} />
          <div className="sg-why-text">
            <strong>{reasons[0]}</strong>
            {reasons.slice(1).map((m, i) => (
              <span key={i}>{m}</span>
            ))}
          </div>
        </div>
      )}
    </article>
  )
}

function opStatusLabel(op: QueueOp): string {
  if (op.status === 'running') return 'en curso'
  if (op.status === 'pending') return 'en cola'
  if (op.status === 'failed') return 'fallida'
  if (op.import_status === 'importing') return 'importando'
  if (op.import_status === 'import_failed') return 'import fallido'
  if (op.status === 'done') return 'hecha'
  return op.status
}

export function CopyRow({
  row,
  onCancel,
  onComplete,
  highlighted,
}: {
  row: CopyRowData
  onCancel: (id: string) => void
  onComplete: (id: string) => void
  highlighted?: boolean
}) {
  const op = row.op
  return (
    <article
      className={`sg-row sg-row-copy sg-${row.bucket}${highlighted ? ' sg-row-highlight' : ''}`}
      style={highlighted ? HIGHLIGHT_STYLE : undefined}
      aria-label={op.name}
    >
      <div className="sg-trace-grid">
        <div className="sg-col-id">
          <div className="sg-id-meta">
            <span className={`sg-op-kind sg-op-${op.type}`}>
              {op.type === 'copy' ? 'Copiar' : 'Mover'}
            </span>
          </div>
          <span className="sg-title sg-op-name" title={op.name}>
            {op.name}
          </span>
          <div className="sg-path" title={`${op.src} → ${op.dst}`}>
            <Icon name="drive_file_move" size={13} />
            <span>
              {op.src} → {op.dst}
            </span>
          </div>
        </div>
        <div className="sg-col-life">
          <div className="sg-row-prog">
            <div
              className="sg-bar"
              role="progressbar"
              aria-valuenow={op.progress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Progreso de ${op.name}`}
            >
              <i style={{ width: `${op.progress}%` }} />
            </div>
            <span className="sg-pct sg-op-progress">
              {op.total_bytes > 0
                ? `${op.progress}% · ${formatBytes(op.copied_bytes)} / ${formatBytes(op.total_bytes)}`
                : `${op.progress}%`}
            </span>
          </div>
          {op.detail && row.bucket !== 'error' && <span className="sg-sub">{op.detail}</span>}
        </div>
        <div className="sg-col-state">
          <span className={`sg-op-status ${op.status}`}>
            <i className="sg-dot" aria-hidden="true" />
            {opStatusLabel(op)}
          </span>
        </div>
        <div className="sg-col-actions sg-actions-stack">
          {(op.status === 'running' || op.status === 'pending') && (
            <>
              <button
                type="button"
                className="action-btn"
                onClick={() => onComplete(op.id)}
                title="Marcar como completada"
              >
                <Icon name="check" size={14} /> Marcar como completada
              </button>
              {!row.archived && (
                <button
                  type="button"
                  className="action-btn destructive"
                  onClick={() => onCancel(op.id)}
                  title="Cancelar operación"
                >
                  <Icon name="close" size={14} /> Cancelar operación
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {op.detail && row.bucket === 'error' && (
        <div className="sg-why">
          <Icon name="warning" size={16} />
          <div className="sg-why-text">
            <strong>{op.detail}</strong>
          </div>
        </div>
      )}
    </article>
  )
}

const MIX_STATUS_LABELS: Record<string, string> = {
  queued: 'En cola',
  running: 'En curso',
  paused: 'Pausada',
  done: 'Completada',
  error: 'Error',
  cancelled: 'Cancelada',
  pending: 'Pendiente',
  unknown: 'Desconocida',
}

function mixChipClass(status: string): string {
  return ['queued', 'running', 'paused', 'done', 'error', 'cancelled'].includes(status)
    ? status
    : 'pending'
}

export function MixRow({
  row,
  onPause,
  onResume,
  onCancel,
  highlighted,
}: {
  row: MixRowData
  onPause: (id: string) => void
  onResume: (id: string) => void
  onCancel: (id: string) => void
  highlighted?: boolean
}) {
  const task = row.task
  return (
    <article
      className={`sg-row sg-row-mix sg-${row.bucket}${highlighted ? ' sg-row-highlight' : ''}`}
      style={highlighted ? HIGHLIGHT_STYLE : undefined}
      aria-label={task.detail || task.task_id}
    >
      <div className="sg-trace-grid">
        <div className="sg-col-id">
          <div className="sg-id-meta">
            <span className="sg-op-kind sg-op-mix">Mixer</span>
          </div>
          <span className="sg-title sg-mix-detail" title={task.detail}>
            {task.detail}
          </span>
          {task.output_path && (
            <div className="sg-path sg-mix-output" title={task.output_path}>
              <Icon name="description" size={13} />
              <span>{task.output_path.split('/').pop()}</span>
            </div>
          )}
        </div>
        <div className="sg-col-life">
          {(task.status === 'running' || task.status === 'paused') && (
            <div className="sg-row-prog">
              <div className="mixer-progress-bar">
                <div
                  className="mixer-progress-fill"
                  style={{ width: `${Math.round(task.progress * 100)}%` }}
                />
              </div>
              <span className="mixer-progress-pct">{Math.round(task.progress * 100)}%</span>
            </div>
          )}
        </div>
        <div className="sg-col-state">
          <span className={`mixer-task-status mixer-status-${mixChipClass(task.status)}`}>
            <i className="sg-dot" aria-hidden="true" />
            {MIX_STATUS_LABELS[task.status] || task.status}
          </span>
          {task.created_at > 0 && (
            <span className="sg-age">{relativeTime(new Date(task.created_at * 1000).toISOString())}</span>
          )}
        </div>
        <div className="sg-col-actions sg-actions-stack">
          {task.status === 'running' && (
            <button type="button" className="action-btn" onClick={() => onPause(task.task_id)}>
              <Icon name="pause" size={14} /> Pausar
            </button>
          )}
          {task.status === 'paused' && (
            <button type="button" className="action-btn" onClick={() => onResume(task.task_id)}>
              <Icon name="play_arrow" size={14} /> Reanudar
            </button>
          )}
          {(task.status === 'running' || task.status === 'paused' || task.status === 'queued') && (
            <button
              type="button"
              className="action-btn destructive"
              onClick={() => onCancel(task.task_id)}
            >
              <Icon name="close" size={14} /> Cancelar tarea
            </button>
          )}
        </div>
      </div>
    </article>
  )
}
