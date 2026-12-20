import { useQuery } from '@tanstack/react-query'
import { apiFetch } from '../shared/api/auth.ts'
import type { Page } from '../shared/hooks/usePageRoute.ts'
import type {
  ActionsResponse,
  ActivityResponse,
  DiskResponse,
  DownloadsResponse,
  StatusResponse,
  TraceResponse,
} from '../shared/types.ts'

export async function fetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await apiFetch(url, init)
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json() as Promise<T>
}

interface UseDashboardDataOptions {
  authenticated: boolean
  page: Page
  streamConnected: boolean
}

export function useDashboardData({
  authenticated,
  page,
  streamConnected,
}: UseDashboardDataOptions) {
  const statusQuery = useQuery<StatusResponse>({
    queryKey: ['status'],
    queryFn: () => fetchJson('/api/status'),
    // B2: on the stream `kind:"status"` invalidates after every check.
    refetchInterval: streamConnected ? false : 5000,
    enabled: authenticated,
  })

  const traceQuery = useQuery<TraceResponse>({
    queryKey: ['trace'],
    queryFn: () => fetchJson('/api/trace'),
    refetchInterval: streamConnected ? false : 15000,
    enabled: authenticated,
  })

  const actionsQuery = useQuery<ActionsResponse>({
    queryKey: ['actions'],
    queryFn: () => fetchJson('/api/actions'),
    refetchInterval: 60000,
    enabled: authenticated && page === 'seguimiento',
  })

  const downloadsQuery = useQuery<DownloadsResponse>({
    queryKey: ['downloads'],
    queryFn: () => fetchJson('/api/downloads'),
    refetchInterval: streamConnected ? false : 10000,
    enabled: authenticated && page === 'dashboard',
  })

  const diskQuery = useQuery<DiskResponse>({
    queryKey: ['disk'],
    queryFn: () => fetchJson('/api/disk'),
    refetchInterval: 30000,
    enabled: authenticated && page === 'dashboard',
  })

  const activityQuery = useQuery<ActivityResponse>({
    queryKey: ['activity'],
    // B-12: abort stale GET requests when a refetch is cancelled.
    queryFn: ({ signal }) => fetchJson('/api/activity', { signal }),
    refetchInterval: streamConnected ? false : 10000,
    enabled: authenticated && page === 'dashboard',
  })

  return {
    data: statusQuery.data,
    statusUpdatedAt: statusQuery.dataUpdatedAt,
    error: statusQuery.error,
    isPending: statusQuery.isPending,
    traceData: traceQuery.data,
    traceLoading: traceQuery.isPending,
    actionsData: actionsQuery.data,
    downloadsData: downloadsQuery.data,
    diskData: diskQuery.data,
    activityData: activityQuery.data,
    activityFetching: activityQuery.isFetching,
  }
}
