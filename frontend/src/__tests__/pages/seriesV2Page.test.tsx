import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { Series } from '../../pages/Series.tsx'

const show = {
  id: 3,
  title: 'Some Show',
  year: 2006,
  remotePoster: '',
  has_file: true,
  path: '/series/Some Show',
  path_exists: true,
  monitored: true,
  episode_count: 1,
  episode_file_count: 1,
  grabbed_at: null,
  grabbed_destination: null,
}

function ok(body: unknown) {
  return Promise.resolve({ ok: true, json: async () => body } as Response)
}

describe('Series page layout', () => {
  beforeEach(() => {
    vi.stubGlobal('scrollTo', vi.fn())
    vi.stubGlobal(
      'fetch',
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input)
        if (url.includes('/api/wanted/series/3/episodes')) {
          return ok({ episodes: [{ id: 1, season_number: 1, episode_number: 1, title: 'Piloto', air_date: '2006-01-01', has_file: true }] })
        }
        if (url.includes('/api/wanted/series/all')) return ok({ items: [show], total: 1 })
        if (url.includes('/api/settings')) return ok({ paths: {} })
        if (url.includes('/api/grabs')) return ok({ grabs: [{ grabbed_at: 1_759_468_800, quality: 'WEBDL-720p', destination: null }] })
        return ok({})
      }),
    )
  })

  afterEach(() => vi.unstubAllGlobals())

  function renderPage() {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <Series layout="page" />
      </QueryClientProvider>,
    )
  }

  const detail = () => screen.queryByRole('region', { name: 'Panel de detalle' })

  it('replaces the list with the detail on open and brings it back on close', async () => {
    renderPage()
    fireEvent.click(await screen.findByText('Some Show'))
    expect(detail()).not.toBeInTheDocument()
    expect(screen.queryByRole('tablist')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Some Show' }))
    expect(document.querySelector('.sec-dtab.is-active')?.textContent).toBe('Episodios')
    expect(await screen.findByText('Piloto')).toBeInTheDocument()
    expect(document.querySelector('.sec-master')).not.toBeVisible()

    fireEvent.click(screen.getByRole('button', { name: 'Historial' }))
    expect(await screen.findByText('WEBDL-720p')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar detalle' }))
    expect(detail()).not.toBeInTheDocument()
    expect(document.querySelector('.sec-master')).toBeVisible()
  })
})
