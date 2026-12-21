import type { Trace, TraceStage } from '../../shared/types.ts'
import type { QueueOp } from '../../shared/api/files.ts'
import type { MuxTask } from '../../shared/api/mixer.ts'

export type Bucket = 'active' | 'done' | 'error'
export type Origin = 'all' | 'radarr' | 'sonarr' | 'copy' | 'mix'
export type StageFilter = 'all' | TraceStage

export const ORIGIN_LABELS: Record<Origin, string> = {
  all: 'Todos los orígenes',
  radarr: 'Radarr',
  sonarr: 'Sonarr',
  copy: 'Copias',
  mix: 'Mixer',
}

export interface TraceRowData {
  kind: 'trace'
  rowKey: string
  bucket: Bucket
  trace: Trace
}

export interface CopyRowData {
  kind: 'copy'
  rowKey: string
  bucket: Bucket
  op: QueueOp
  archived: boolean
}

export interface MixRowData {
  kind: 'mix'
  rowKey: string
  bucket: Bucket
  task: MuxTask
}

export type RowData = TraceRowData | CopyRowData | MixRowData

export function traceBucket(stage: TraceStage): Bucket {
  if (stage === 'sent') return 'done'
  if (stage === 'import_blocked' || stage === 'failed') return 'error'
  return 'active'
}

export function copyBucket(status: string): Bucket {
  if (status === 'done') return 'done'
  if (status === 'failed' || status === 'cancelled') return 'error'
  return 'active'
}

export function mixBucket(status: string): Bucket {
  if (status === 'done') return 'done'
  if (status === 'error' || status === 'cancelled') return 'error'
  return 'active'
}

export function buildRows(
  traces: Trace[],
  queue: { queue: QueueOp[]; completed: QueueOp[] } | undefined,
  mixes: MuxTask[],
): RowData[] {
  const rows: RowData[] = []
  for (const t of traces) {
    rows.push({
      kind: 'trace',
      rowKey: `trace:${t.download_id}`,
      bucket: traceBucket(t.stage),
      trace: t,
    })
  }
  for (const op of queue?.queue ?? []) {
    rows.push({
      kind: 'copy',
      rowKey: `copy:${op.id}`,
      bucket: copyBucket(op.status),
      op,
      archived: false,
    })
  }
  for (const op of (queue?.completed ?? []).slice(-10).reverse()) {
    rows.push({
      kind: 'copy',
      rowKey: `copy:${op.id}`,
      bucket: copyBucket(op.status),
      op,
      archived: true,
    })
  }
  for (const task of mixes) {
    rows.push({
      kind: 'mix',
      rowKey: `mix:${task.task_id}`,
      bucket: mixBucket(task.status),
      task,
    })
  }
  return rows
}

export function rowTitle(row: RowData): string {
  if (row.kind === 'trace') return row.trace.title
  if (row.kind === 'copy') return row.op.name
  return row.task.detail || row.task.task_id
}

export function matchesFilters(
  row: RowData,
  query: string,
  origin: Origin,
  stage: StageFilter,
): boolean {
  if (origin !== 'all') {
    const own = row.kind === 'trace' ? row.trace.source : row.kind
    if (own !== origin) return false
  }
  if (stage !== 'all' && (row.kind !== 'trace' || row.trace.stage !== stage)) return false
  const q = query.trim().toLowerCase()
  return q === '' || rowTitle(row).toLowerCase().includes(q)
}

export function hoistHighlight(rows: RowData[], rowKey: string | null): RowData[] {
  if (rowKey === null) return rows
  const index = rows.findIndex((row) => row.rowKey === rowKey)
  if (index <= 0) return rows
  return [rows[index], ...rows.slice(0, index), ...rows.slice(index + 1)]
}

export function cardPath(trace: Trace): string {
  if (trace.stage === 'sent') {
    return trace.destination ?? trace.queue?.output_path ?? trace.torrent?.current_path ?? ''
  }
  if (trace.stage === 'import_blocked' || trace.stage === 'failed') {
    return trace.queue?.output_path ?? trace.torrent?.content_path ?? trace.torrent?.current_path ?? ''
  }
  return trace.destination ?? trace.torrent?.save_path ?? ''
}

export function qualityOf(title: string): string {
  const res = /\b(2160p|1080p|720p|480p)\b/i.exec(title)?.[1]
  const src = /\b(WEB-?DL|WEBRip|Blu-?Ray|BDRip|HDTV|Remux)\b/i.exec(title)?.[1]
  return [res, src].filter(Boolean).join(' ')
}
