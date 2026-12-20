import { describe, it, expect } from 'vitest'
import {
  buildRows,
  cardPath,
  copyBucket,
  hoistHighlight,
  matchesFilters,
  mixBucket,
  qualityOf,
  traceBucket,
} from '../../../features/seguimiento/model.ts'
import type { Trace } from '../../../shared/types.ts'
import type { QueueOp } from '../../../shared/api/files.ts'
import type { MuxTask } from '../../../shared/api/mixer.ts'

const baseTrace: Trace = {
  source: 'radarr',
  title: 'Dune.Part.Two.2024.2160p.WEB-DL.mkv',
  date: null,
  indexer: null,
  download_client: null,
  download_client_host: null,
  download_id: 'dl-1',
  matched_hash: null,
  stage: 'downloading',
  torrent: {
    state: null,
    progress: 50,
    category: null,
    save_path: '/downloads',
    current_path: '/current',
    content_path: '/content',
    size: 1000,
  },
  expected_category: null,
  category_ok: null,
  paused: false,
  ids: { queue_id: null, episode_id: null, movie_id: null, series_id: null },
  destination: '/media/movies/Dune',
  queue: { state: null, status: null, output_path: '/queue-out', messages: [] },
}

const baseOp: QueueOp = {
  id: 'op-1',
  type: 'copy',
  name: 'Movie.mkv',
  src: '/src',
  dst: '/dst',
  status: 'running',
  detail: '',
  progress: 0,
  copied_bytes: 0,
  total_bytes: 100,
  files_done: 0,
  files_total: 1,
  import_status: '',
}

const baseMix: MuxTask = {
  task_id: 'mix-1',
  status: 'queued',
  detail: 'Mix Dune',
} as MuxTask

describe('seguimiento model', () => {
  it('classifies trace, copy, and mix states into the three buckets', () => {
    expect(traceBucket('downloading')).toBe('active')
    expect(traceBucket('import_blocked')).toBe('error')
    expect(traceBucket('sent')).toBe('done')
    expect(copyBucket('pending')).toBe('active')
    expect(copyBucket('cancelled')).toBe('error')
    expect(copyBucket('done')).toBe('done')
    expect(mixBucket('paused')).toBe('active')
    expect(mixBucket('error')).toBe('error')
    expect(mixBucket('done')).toBe('done')
  })

  it('builds stable rows, filters by origin/stage/query, and hoists highlighted row', () => {
    const rows = buildRows([baseTrace], { queue: [baseOp], completed: [] }, [baseMix])
    expect(rows.map((r) => r.rowKey)).toEqual(['trace:dl-1', 'copy:op-1', 'mix:mix-1'])

    expect(matchesFilters(rows[0], 'dune', 'radarr', 'downloading')).toBe(true)
    expect(matchesFilters(rows[1], '', 'all', 'downloading')).toBe(false)
    expect(matchesFilters(rows[2], 'mix', 'mix', 'all')).toBe(true)

    const hoisted = hoistHighlight(rows, 'mix:mix-1')
    expect(hoisted.map((r) => r.rowKey)).toEqual(['mix:mix-1', 'trace:dl-1', 'copy:op-1'])
    expect(hoistHighlight(rows, 'missing')).toBe(rows)
  })

  it('picks the right card path per stage and extracts release quality', () => {
    expect(cardPath({ ...baseTrace, stage: 'sent' })).toBe('/media/movies/Dune')
    expect(cardPath({ ...baseTrace, stage: 'import_blocked' })).toBe('/queue-out')
    expect(qualityOf(baseTrace.title)).toBe('2160p WEB-DL')
    expect(qualityOf('NoTagsHere')).toBe('')
  })
})
