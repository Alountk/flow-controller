import { useContext, useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchDownloads } from '../../../shared/api/downloads.ts'
import { EventStreamContext } from '../../../shared/hooks/useEventStream.ts'
import type { DownloadEntry } from '../../../shared/types.ts'

/** The active queue indexed by episode, on the dashboard's own query key. A
 *  failed read yields an empty map so the file pills stay as they are. */
export function useEpisodeQueue(): Map<number, DownloadEntry> {
  const { connected } = useContext(EventStreamContext)
  const query = useQuery({
    queryKey: ['downloads'],
    queryFn: fetchDownloads,
    refetchInterval: connected ? false : 10000,
  })
  return useMemo(() => {
    const byEpisode = new Map<number, DownloadEntry>()
    for (const d of query.data?.downloads ?? []) {
      if (d.episode_id != null) byEpisode.set(d.episode_id, d)
    }
    return byEpisode
  }, [query.data])
}
