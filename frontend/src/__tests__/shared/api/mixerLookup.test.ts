import { describe, it, expect, vi, afterEach } from 'vitest'
import { lookupIndexerMovie } from '../../../shared/api/mixer.ts'

describe('lookupIndexerMovie', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('posts filename to /api/mixer/lookup and returns parsed JSON', async () => {
    const payload = { ok: true, found: true, movie: { id: 1, title: 'Dune' } }
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => payload,
    })
    vi.stubGlobal('fetch', fetchMock)

    const result = await lookupIndexerMovie('Dune.2021.mkv')

    expect(result).toEqual(payload)
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/mixer/lookup',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ filename: 'Dune.2021.mkv' }),
      }),
    )
  })

  it('throws backend detail on non-ok response and falls back to HTTP status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 502,
        json: async () => ({ detail: 'Radarr unavailable' }),
      }),
    )
    await expect(lookupIndexerMovie('Bad.mkv')).rejects.toThrow('Radarr unavailable')

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValueOnce({
        ok: false,
        status: 500,
        json: async () => {
          throw new Error('bad json')
        },
      }),
    )
    await expect(lookupIndexerMovie('Bad.mkv')).rejects.toThrow('HTTP 500')
  })
})
