import { describe, expect, it } from 'vitest'
import {
  SEARCHABLE_STATUSES,
  audioKey,
  subtitleRowState,
} from '../../../features/mixer/trackHelpers.ts'
import type { TaskSubtitle } from '../../../shared/api/mixer.ts'

const sub = (overrides: Partial<TaskSubtitle> = {}): TaskSubtitle => ({
  language_code: 'spa',
  language: 'spa',
  path: null,
  track_index: null,
  codec: null,
  extractable: false,
  status: 'pending',
  sidecar: '',
  detail: '',
  ...overrides,
})

describe('mixer trackHelpers', () => {
  it('builds stable audioKey from file and track_index', () => {
    expect(audioKey({ file: 'a', track_index: 2 })).toBe('a:2')
  })

  it('keeps expected searchable subtitle statuses', () => {
    expect(SEARCHABLE_STATUSES).toEqual(['missing', 'not_extractable', 'failed'])
  })

  it('prioritizes searching state over task entry and candidate', () => {
    expect(subtitleRowState(sub({ status: 'extracted' }), { extractable: true, codec: 'subrip' }, true))
      .toEqual({ chip: 'Buscando…', tone: 'dim', detail: 'consultando hash…' })
  })

  it('maps extracted, downloaded, failed and bitmap entries', () => {
    expect(subtitleRowState(sub({ status: 'extracted', sidecar: '/movies/a.es.srt' }), null, false))
      .toEqual({ chip: 'Extraído', tone: 'ok', detail: 'a.es.srt' })
    expect(subtitleRowState(sub({ status: 'downloaded', sidecar: '' }), null, false))
      .toEqual({ chip: 'OpenSubtitles', tone: 'info', detail: 'descargado' })
    expect(subtitleRowState(sub({ status: 'failed' }), null, false))
      .toEqual({ chip: 'No encontrado', tone: 'dim', detail: '' })
    expect(subtitleRowState(sub({ status: 'not_extractable', detail: 'codec:hdmv_pgs_subtitle' }), null, false).tone)
      .toBe('warn')
  })

  it('falls back to probe candidate when no task entry exists', () => {
    expect(subtitleRowState(undefined, { extractable: true, codec: 'subrip' }, false))
      .toEqual({ chip: 'Extraíble', tone: 'info', detail: 'subrip' })
    expect(subtitleRowState(undefined, { extractable: false, codec: 'dvd_subtitle' }, false).tone)
      .toBe('warn')
    expect(subtitleRowState(undefined, null, false))
      .toEqual({ chip: 'Sin pista embebida', tone: 'dim', detail: '' })
  })
})
