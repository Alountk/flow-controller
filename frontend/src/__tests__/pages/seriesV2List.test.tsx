import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { SeriesV2List } from '../../pages/SeriesV2List.tsx'

const base = {
  year: 2020,
  remotePoster: '',
  has_file: true,
  path_exists: true,
  monitored: true,
  grabbed_at: null,
  grabbed_destination: null,
}
const series = [
  { ...base, id: 1, title: 'Alpha', path: '/tv/Alpha', episode_count: 10, episode_file_count: 10, season_count: 2 },
  { ...base, id: 2, title: 'Beta', path: '/tv4k/Beta', episode_count: 8, episode_file_count: 5, season_count: 1 },
]

function ok(body: unknown) {
  return Promise.resolve({ ok: true, json: async () => body } as Response)
}

function renderList(catalog: unknown = { items: series, total: 2 }) {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: RequestInfo | URL) =>
      String(input).includes('/api/settings')
        ? ok({ paths: { path_4k: '/tv4k', path_3d: '' } })
        : ok(catalog),
    ),
  )
  const handlers = { onSelect: vi.fn(), onOpen: vi.fn(), onReleases: vi.fn(), onScan: vi.fn() }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <SeriesV2List selectedId={null} {...handlers} />
    </QueryClientProvider>,
  )
  return handlers
}

const chip = (name: RegExp) => screen.getByRole('button', { name })
const titles = () =>
  Array.from(document.querySelectorAll('.sec-movie-title')).map((node) => node.textContent)

describe('SeriesV2List', () => {
  beforeEach(() => vi.stubGlobal('scrollTo', vi.fn()))
  afterEach(() => vi.unstubAllGlobals())

  it('states the catalogue and each row from the payload alone', async () => {
    renderList()
    await screen.findByText('Alpha')

    expect(screen.getByText('2 series · 1 con faltantes')).toBeInTheDocument()
    expect(screen.getByText('2020 · 10/10 episodios · 2 temporadas')).toBeInTheDocument()
    expect(screen.getByText('2020 · 5/8 episodios · 1 temporada')).toBeInTheDocument()
    expect(screen.getByText('Faltan 3')).toBeInTheDocument()
    expect(screen.getByText('/tv4k/Beta')).toBeInTheDocument()
  })

  it('filters by chip and by name', async () => {
    renderList()
    await screen.findByText('Alpha')

    fireEvent.click(chip(/^Con faltantes/))
    expect(titles()).toEqual(['Beta'])
    fireEvent.click(chip(/^4K/))
    expect(titles()).toEqual(['Beta'])
    fireEvent.click(chip(/^En biblioteca/))
    expect(titles()).toEqual(['Alpha'])
    fireEvent.click(chip(/^Todas/))
    fireEvent.change(screen.getByRole('searchbox', { name: 'Buscar serie' }), {
      target: { value: 'bet' },
    })
    expect(titles()).toEqual(['Beta'])
  })

  it('selects with the row and opens only with the chevron', async () => {
    const handlers = renderList()
    fireEvent.click(await screen.findByText('Alpha'))
    expect(handlers.onSelect).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }))
    expect(handlers.onOpen).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Abrir Alpha' }))
    expect(handlers.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 1 }))
  })

  it('says Sonarr failed instead of an empty catalogue', async () => {
    renderList({ items: [], total: 0, error: 'Sonarr caído' })

    expect(await screen.findByText('No se pudo leer el catálogo de Sonarr: Sonarr caído')).toBeInTheDocument()
  })
})
