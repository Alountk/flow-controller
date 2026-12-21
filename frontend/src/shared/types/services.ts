export type ServiceKey = 'radarr' | 'sonarr' | 'qbit'

export type ServiceState =
  | 'online'
  | 'offline'
  /** Reachable, but the API key was rejected. A different fix from "offline". */
  | 'misconfigured'
  | 'unknown'

export interface TorrentStats {
  total: number
  downloading: number
  completed: number
  errors: number
}

export interface ServiceStatus {
  key: ServiceKey
  label: string
  state: ServiceState
  reason: string
}

export interface StatusResponse {
  radarr: string
  sonarr: string
  flow: string
  updated_at: number
  checking: boolean
  [key: string]: unknown
}

export function parseStatus(raw: unknown): { state: ServiceState; reason: string } {
  if (typeof raw !== 'string' || !raw) return { state: 'unknown', reason: 'Sin datos' }
  const [state, ...rest] = raw.split(':')
  const reason = rest.join(':').trim() || raw
  if (state === 'online' || state === 'offline' || state === 'misconfigured') {
    return { state, reason }
  }
  return { state: 'unknown', reason: raw }
}

