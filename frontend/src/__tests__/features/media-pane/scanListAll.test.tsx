import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ScanModal, type ScanItem } from '../../../features/media-pane/components/ScanModal.tsx'

/**
 * A file named in a language no known title covers is invisible to the scan:
 * the operator who knows which file it is must be able to pick it by hand.
 */

const FILE = {
  file_path: '/mnt/storage/Tu nombre castellano.mkv',
  file_name: 'Tu nombre castellano.mkv',
  movie_id: 7,
  movie_title: 'Your Name.',
  movie_year: 2016,
  target_path: '',
  score: 0,
  matched_title: '',
}

function stubFetch() {
  const fn = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    let body: unknown = {}
    if (url.includes('/api/files/roots')) body = { roots: [{ path: '/mnt/storage', name: 'storage' }] }
    else if (url.includes('/api/files/browse')) body = { ok: true, path: '/mnt/storage', items: [] }
    else if (url.includes('/api/wanted/scan')) {
      const all = String(init?.body ?? '').includes('list_all')
      body = {
        ok: true,
        matches: all ? [FILE] : [],
        scanned_files: 1,
        listed_all: all,
        detail: all ? 'todos' : 'nada',
      }
    }
    return Promise.resolve({ ok: true, status: 200, json: async () => body } as Response)
  })
  vi.stubGlobal('fetch', fn)
  return fn
}

const item: ScanItem = { type: 'movie', id: 7, title: 'Your Name.', source: 'radarr' }

afterEach(() => vi.unstubAllGlobals())

describe('ScanModal — pick a file by hand', () => {
  it('offers every video of the folder when no title matched', async () => {
    const fn = stubFetch()
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <ScanModal item={item} onClose={() => {}} />
      </QueryClientProvider>,
    )

    await screen.findByRole('option', { name: 'storage' })
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '/mnt/storage' } })
    // Always available: no need to run a title search first.
    fireEvent.click(await screen.findByRole('button', { name: /Ver todos los vídeos/ }))

    expect((await screen.findAllByText(/Tu nombre castellano\.mkv/)).length).toBeGreaterThan(0)
    const scans = fn.mock.calls.filter((c) => String(c[0]).includes('/api/wanted/scan'))
    expect(scans).toHaveLength(1)
    expect(JSON.parse(String(scans[0][1]?.body)).ids).toMatchObject({ movie_id: 7, list_all: true })
    expect(screen.getByRole('button', { name: /Ver todos los vídeos/ })).toBeDisabled()
    expect(screen.getByText('Sin coincidencia por título')).toBeInTheDocument()
  })
})
