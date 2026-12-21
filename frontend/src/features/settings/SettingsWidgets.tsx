import { useEffect, useRef, useState, type ReactNode } from 'react'
import { apiFetch } from '../../shared/api/auth.ts'
import {
  probeService,
  testNotification,
  type ServiceCandidate,
} from '../../shared/api/services.ts'
import { Icon } from '../../shared/ui/Icon.tsx'
import type { IconName } from '../../shared/ui/iconPaths.ts'
import { toast } from '../../shared/utils/toast.ts'

interface LogEntry {
  time: string
  level: string
  message: string
}

export function Section({
  icon,
  title,
  subtitle,
  children,
}: {
  icon: IconName
  title: string
  subtitle: string
  children: ReactNode
}) {
  return (
    <div className="settings-section">
      <div className="settings-section-header">
        <span className="settings-section-icon" aria-hidden="true"><Icon name={icon} size={18} /></span>
        <div>
          <h3 className="settings-section-title">{title}</h3>
          <p className="settings-section-subtitle">{subtitle}</p>
        </div>
      </div>
      {children}
    </div>
  )
}

export function LogsSection() {
  const [logs, setLogs] = useState<LogEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [autoRefresh, setAutoRefresh] = useState(false)
  const scrollRef = useRef<HTMLDivElement>(null)
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null)

  async function fetchLogs() {
    setLoading(true)
    try {
      const res = await apiFetch('/api/logs', {})
      if (res.ok) {
        const data = await res.json() as { logs: LogEntry[] }
        setLogs(data.logs)
      }
    } catch {
      // Best-effort log refresh.
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchLogs()
  }, [])

  useEffect(() => {
    if (autoRefresh) {
      intervalRef.current = setInterval(fetchLogs, 3000)
    } else if (intervalRef.current) {
      clearInterval(intervalRef.current)
      intervalRef.current = null
    }
    return () => {
      if (intervalRef.current) clearInterval(intervalRef.current)
    }
  }, [autoRefresh])

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [logs])

  return (
    <Section
      icon="history"
      title="Logs del Sistema"
      subtitle="Últimas líneas del registro del panel, para ver qué hizo el orquestador."
    >
      <div className="settings-logs-controls">
        <button className="action-btn" onClick={fetchLogs} disabled={loading}>
          {loading ? 'Cargando...' : <><Icon name="sync" size={16} /> Actualizar</>}
        </button>
        <label className="settings-toggle-label" htmlFor="settings-auto-refresh">
          <button
            className={`settings-toggle ${autoRefresh ? 'on' : 'off'}`}
            id="settings-auto-refresh"
            name="settings-auto-refresh"
            onClick={() => setAutoRefresh(!autoRefresh)}
          >
            {autoRefresh ? 'Sí' : 'No'}
          </button>
          Auto-refresh (3s)
        </label>
      </div>
      <div className="settings-logs-scroll" ref={scrollRef}>
        {logs.length === 0 ? (
          <div className="settings-logs-empty">No hay logs recientes (solo se muestran WARN+)</div>
        ) : (
          logs.map((entry, i) => (
            <div key={i} className={`settings-log-entry log-${entry.level.toLowerCase()}`}>
              <span className="log-time">{entry.time}</span>
              <span className={`log-level log-level-${entry.level.toLowerCase()}`}>{entry.level}</span>
              <span className="log-message">{entry.message}</span>
            </div>
          ))
        )}
      </div>
    </Section>
  )
}

export function ServiceProbeButton({
  service,
  values,
}: {
  service: string
  values: Omit<ServiceCandidate, 'service'>
}) {
  const [pending, setPending] = useState(false)

  async function probe() {
    setPending(true)
    try {
      const candidate: ServiceCandidate = { service }
      const url = (values.url ?? '').trim()
      if (url) candidate.url = url
      const apiKey = (values.api_key ?? '').trim()
      if (apiKey && !apiKey.startsWith('****')) candidate.api_key = apiKey
      const user = (values.user ?? '').trim()
      if (user) candidate.user = user
      const port = (values.port ?? '').trim()
      if (port) candidate.port = port
      // Never trim passwords: leading/trailing spaces are valid.
      const password = values.password ?? ''
      if (password !== '' && !password.startsWith('****')) candidate.password = password
      const result = await probeService(candidate)
      toast(result.detail, result.ok ? 'ok' : 'error')
    } catch {
      toast('No se pudo probar la conexión con el backend.', 'error')
    } finally {
      setPending(false)
    }
  }

  return (
    <button
      type="button"
      className="settings-btn settings-btn-secondary"
      onClick={pending ? undefined : probe}
    >
      {pending ? 'Probando…' : 'Probar conexión'}
    </button>
  )
}

export function NotificationTestButton() {
  const [pending, setPending] = useState(false)
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null)

  async function run() {
    setPending(true)
    try {
      const answer = await testNotification()
      if (answer.ok) {
        setResult({ ok: true, text: `Aviso enviado en ${answer.elapsed_ms} ms.` })
      } else if (answer.error === 'not-configured') {
        setResult({ ok: false, text: 'Canal sin configurar: hacen falta la URL y el topic.' })
      } else {
        setResult({ ok: false, text: `No se pudo enviar: ${answer.error}` })
      }
    } catch {
      setResult({ ok: false, text: 'No se pudo enviar: el backend no respondió.' })
    } finally {
      setPending(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="settings-btn settings-btn-secondary"
        onClick={pending ? undefined : run}
      >
        {pending ? 'Enviando…' : 'Probar aviso'}
      </button>
      {result && (
        <span className={result.ok ? 'settings-hint' : 'settings-hint settings-hint-error'} role={result.ok ? 'status' : 'alert'}>
          {result.text}
        </span>
      )}
    </>
  )
}
