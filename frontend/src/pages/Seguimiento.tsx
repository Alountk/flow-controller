import { useEffect, useMemo, useRef, useState } from 'react'
import { Icon } from '../shared/ui/Icon.tsx'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useHashState } from '../shared/hooks/useHashState.ts'
import {
  STAGE_LABELS,
  type ActionKey,
  type ActionMeta,
  type ActionsResponse,
  type TraceResponse,
  type TraceStage,
} from '../shared/types.ts'
import { completeQueueOp, queueCancel, queueStatus } from '../shared/api/files.ts'
import {
  listTasks,
  cancelTask,
  pauseTask,
  resumeTask,
} from '../shared/api/mixer.ts'
import { AutoCopyPanel } from '../features/auto-copy/AutoCopyPanel.tsx'
import {
  ORIGIN_LABELS,
  buildRows,
  hoistHighlight,
  matchesFilters,
  type Bucket,
  type Origin,
  type StageFilter,
} from '../features/seguimiento/model.ts'
import { CopyRow, MixRow, TraceRow } from '../features/seguimiento/TaskRows.tsx'
import { TraceDetailPanel } from '../features/seguimiento/TraceDetailPanel.tsx'
import './Seguimiento.css'

/**
 * S2's unified task list (decision L3: «Vista única con filtros»): ONE list of
 * rows — the arr's downloads (traces), OUR copy / move operations and the
 * mixer's tasks — under filter tabs «Activas (n)» / «Completadas» /
 * «Errores», with one global counter. The board+tail stacking this view
 * carried is gone on purpose: "el nuevo diseño del seguimiento es muy malo,
 * crea mucho ruido y no puedo ver nada" — less panels, one reading.
 *
 * The rows carry the same per-trace actions Trazabilidad offered (that page
 * was their only door until now), the copy queue's cancel and T1/S3's
 * «Marcar como completada», and the mix tasks' pause / resume / cancel —
 * consolidating the bands must lose none of the controls. The auto-copy sweep
 * rides below the list. Every number a row draws comes from the payloads
 * (`/api/trace`, `/api/queue`, `/api/mixer/tasks`) — no speed, no ETA: a
 * guessed number would be the first lie the screen tells.
 *
 * The queue poll is also where the retired QueueSidebar's two duties landed:
 * cancelling an operation and noticing when an operation finished importing
 * (the list invalidation below). The sidebar paid for both with a /api/queue
 * poll every 2-10 s ON EVERY PAGE — the noise this consolidation removes.
 */

interface Props {
  data: TraceResponse | null
  loading: boolean
  /** The app's action catalogue + safe mode — what each row's buttons need. */
  actions: ActionsResponse | null
  /** Called after an action or sweep changed server state; refreshes the data. */
  onActionDone: () => void
}

const TAB_LABELS: Record<Bucket, string> = {
  active: 'Activas',
  done: 'Completadas',
  error: 'Errores',
}

const TAB_EMPTY: Record<Bucket, string> = {
  active: 'Sin tareas activas.',
  done: 'Sin tareas completadas.',
  error: 'Sin tareas con errores.',
}

export function Seguimiento({ data, loading, actions, onActionDone }: Props) {
  const queryClient = useQueryClient()
  const traces = data?.traces ?? []
  const [tab, setTab] = useState<Bucket>('active')
  const [query, setQuery] = useState('')
  const [origin, setOrigin] = useState<Origin>('all')
  const [stage, setStage] = useState<StageFilter>('all')
  const filtering = query.trim() !== '' || origin !== 'all' || stage !== 'all'

  // T3/S1 — the just-submitted mix's highlight (S1 «borde de acento»). The
  // hash carries the mix TASK id (`#/seguimiento?highlight=<task id>`, the
  // hash contract useHashState serves elsewhere); App writes it on the way to
  // this page after an accepted «Mezclar», and the target row is keyed
  // `mix:<task id>` like buildRows keys it.
  //
  // LIFETIME (pinned by tests): one-shot per visit — the FIRST tab change
  // consumes it (state latch and URL param cleared together), so the hoist
  // can never resurrect after the filter changes, not even from a restored
  // hash; leaving the page drops the param with the route push. A target
  // outside «Activas» gets no special casing: its row keeps living under its
  // own tab, and the pending highlight dies with the first tab change.
  const [highlightTask, setHighlightTask] = useHashState<string>('seguimiento', 'highlight', '')
  const [highlightConsumed, setHighlightConsumed] = useState(false)
  const highlightRowKey =
    highlightTask !== '' && !highlightConsumed ? `mix:${highlightTask}` : null

  function selectTab(next: Bucket) {
    if (next === tab) return
    setHighlightConsumed(true)
    if (highlightTask !== '') setHighlightTask('')
    setTab(next)
  }

  const queueQuery = useQuery({
    queryKey: ['queue'],
    queryFn: queueStatus,
    // The ONLY queue poll left in the app: it lives on this view alone, not
    // mounted shell-wide like the sidebar's was.
    refetchInterval: (query) => ((query.state.data?.queue?.length ?? 0) > 0 ? 2000 : 10000),
  })

  // S11-3: the mixer poll IS the mix rows' progress refresh (~2 s active,
  // ~10 s idle) on the shared `['mixer-tasks']` cache every console reads.
  const mixerQuery = useQuery({
    queryKey: ['mixer-tasks'],
    queryFn: listTasks,
    refetchInterval: (query) => {
      const tasks = query.state.data?.tasks ?? []
      const active = tasks.some((t) => t.status === 'running' || t.status === 'queued')
      return active ? 2000 : 10000
    },
  })

  const cancelMutation = useMutation({
    mutationFn: queueCancel,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] })
    },
  })

  // T1/S3 — the human's override: the copy may be done on disk while the state
  // stayed blocked (dead consumer, stale row after a restart). Flipping it
  // writes BOTH sources of truth server-side; we only refetch the view.
  const completeMutation = useMutation({
    mutationFn: completeQueueOp,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['queue'] })
    },
  })

  const mixCancelMut = useMutation({
    mutationFn: cancelTask,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mixer-tasks'] }),
  })
  const mixPauseMut = useMutation({
    mutationFn: pauseTask,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mixer-tasks'] }),
  })
  const mixResumeMut = useMutation({
    mutationFn: resumeTask,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mixer-tasks'] }),
  })

  // Moved from the retired QueueSidebar: once OUR operation reports that the
  // arr imported (or failed to import) what it placed, the grabbed-marks the
  // Faltantes/Biblioteca lists draw are stale. Coverage is honest: this runs
  // while this view is open — the sidebar's answer was a shell-wide poll
  // every 2-10 s, which is exactly the noise being removed. Focus and
  // navigation refetches cover the rest.
  const importedIdsRef = useRef<Set<string>>(new Set())
  useEffect(() => {
    const completed = queueQuery.data?.completed ?? []
    let shouldRefresh = false
    for (const op of completed) {
      if (
        !importedIdsRef.current.has(op.id)
        && (op.import_status === 'imported' || op.import_status === 'import_failed')
      ) {
        importedIdsRef.current.add(op.id)
        shouldRefresh = true
      }
    }
    if (shouldRefresh) {
      queryClient.invalidateQueries({ queryKey: ['wanted-movies-infinite'] })
      queryClient.invalidateQueries({ queryKey: ['wanted-episodes-infinite'] })
      queryClient.invalidateQueries({ queryKey: ['all-movies-infinite'] })
      queryClient.invalidateQueries({ queryKey: ['all-series-infinite'] })
      queryClient.invalidateQueries({ queryKey: ['wanted'] })
      queryClient.invalidateQueries({ queryKey: ['all-movies'] })
    }
  }, [queueQuery.data, queryClient])

  const actionMeta = useMemo(() => {
    const map = {} as Record<ActionKey, ActionMeta>
    for (const a of actions?.actions ?? []) map[a.key] = a
    return map
  }, [actions])

  const rows = useMemo(
    () => buildRows(traces, queueQuery.data, mixerQuery.data?.tasks ?? []),
    [traces, queueQuery.data, mixerQuery.data],
  )

  const counts = useMemo(() => {
    const c: Record<Bucket, number> = { active: 0, done: 0, error: 0 }
    for (const row of rows) c[row.bucket] += 1
    return c
  }, [rows])

  // T3/S1 — the hoist applies to the VISIBLE tab: with a highlight target
  // present that row reads first, without one this is the T2 order.
  const visible = hoistHighlight(
    rows.filter((row) => row.bucket === tab && matchesFilters(row, query, origin, stage)),
    highlightRowKey,
  )

  // Which record the overlay shows, keyed by the download's own id: a poll
  // that reorders rows (a stage change moves them between tabs) must never
  // swap the open panel's content. A record that leaves the payload closes
  // the panel with it — no stale detail of a download that is gone.
  const [detailId, setDetailId] = useState<string | null>(null)
  const detail = detailId === null ? null : traces.find((t) => t.download_id === detailId) ?? null

  if (!data && loading) {
    return <div className="sg-empty">Cargando seguimiento…</div>
  }

  // The top of this page is the task list and its filters — no in-page
  // header, no summary strip, no board: the retired Trazabilidad must not
  // resurface here. The page title lives in the topbar; the sweep rides below
  // the list.
  //
  // The frame is the overlay's positioned box: 100% of the very content `.sg`
  // takes directly, so opening the panel changes neither the list nor the
  // sweep — the unit contract, held by construction.
  return (
    <div className="sg-frame">
      <section className="sg">
        <div className="sg-tabs" role="tablist" aria-label="Filtrar tareas">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'active'}
            className={`sg-tab${tab === 'active' ? ' sg-tab-on' : ''}`}
            onClick={() => selectTab('active')}
          >
            Activas ({counts.active})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'done'}
            className={`sg-tab${tab === 'done' ? ' sg-tab-on' : ''}`}
            onClick={() => selectTab('done')}
          >
            Completadas
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'error'}
            className={`sg-tab${tab === 'error' ? ' sg-tab-on' : ''}${counts.error > 0 ? ' sg-tab-alert' : ''}`}
            onClick={() => selectTab('error')}
          >
            {counts.error > 0 ? `Errores (${counts.error})` : 'Errores'}
          </button>
          <span className="sg-total">{rows.length === 1 ? '1 tarea' : `${rows.length} tareas`}</span>
        </div>

        <div className="sg-filters" role="search">
          <label className="sg-search">
            <Icon name="search" size={16} />
            <input
              type="search"
              value={query}
              placeholder="Buscar release…"
              aria-label="Buscar en el seguimiento"
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select
            className="sg-select"
            aria-label="Origen"
            value={origin}
            onChange={(e) => setOrigin(e.target.value as Origin)}
          >
            {(Object.keys(ORIGIN_LABELS) as Origin[]).map((key) => (
              <option key={key} value={key}>
                {ORIGIN_LABELS[key]}
              </option>
            ))}
          </select>
          <select
            className="sg-select"
            aria-label="Fase"
            value={stage}
            onChange={(e) => setStage(e.target.value as StageFilter)}
          >
            <option value="all">Todas las fases</option>
            {(Object.keys(STAGE_LABELS) as TraceStage[]).map((key) => (
              <option key={key} value={key}>
                {STAGE_LABELS[key]}
              </option>
            ))}
          </select>
        </div>

        <div className="sg-list" role="tabpanel" aria-label={TAB_LABELS[tab]}>
          {rows.length === 0 ? (
            // The whole view is empty (every source, every state): the message
            // the dashboard's "Descargas atascadas" door has always landed on.
            <div className="sg-empty">Sin descargas registradas.</div>
          ) : visible.length === 0 ? (
            <div className="sg-empty">
              {filtering ? 'Ninguna tarea coincide con los filtros.' : TAB_EMPTY[tab]}
              {filtering && (
                <button
                  type="button"
                  className="sg-clear"
                  onClick={() => {
                    setQuery('')
                    setOrigin('all')
                    setStage('all')
                  }}
                >
                  Quitar filtros
                </button>
              )}
            </div>
          ) : (
            visible.map((row) => {
              const highlighted = row.rowKey === highlightRowKey
              if (row.kind === 'trace') {
                return (
                  <TraceRow
                    key={row.rowKey}
                    row={row}
                    meta={actionMeta}
                    safeMode={Boolean(actions?.safe_mode)}
                    onDone={onActionDone}
                    onDetails={() => setDetailId(row.trace.download_id)}
                    highlighted={highlighted}
                  />
                )
              }
              if (row.kind === 'copy') {
                return (
                  <CopyRow
                    key={row.rowKey}
                    row={row}
                    onCancel={(id) => cancelMutation.mutate(id)}
                    onComplete={(id) => completeMutation.mutate(id)}
                    highlighted={highlighted}
                  />
                )
              }
              return (
                <MixRow
                  key={row.rowKey}
                  row={row}
                  onPause={(id) => mixPauseMut.mutate(id)}
                  onResume={(id) => mixResumeMut.mutate(id)}
                  onCancel={(id) => mixCancelMut.mutate(id)}
                  highlighted={highlighted}
                />
              )
            })
          )}
        </div>

        {/* The sweep is the page's footer: one status line (Stitch 05), its
            detail folded away so the list keeps the height. */}
        <div className="sg-sweep">
          <AutoCopyPanel compact safeMode={Boolean(actions?.safe_mode)} onDone={onActionDone} />
        </div>
      </section>

      {detail && <TraceDetailPanel trace={detail} onClose={() => setDetailId(null)} />}
    </div>
  )
}
