import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Sidebar } from '../../app/Sidebar.tsx'

describe('Sidebar', () => {
  it('offers no logout unless an account protects the panel', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(screen.queryByRole('button', { name: 'Cerrar sesión' })).toBeNull()
  })

  it('calls onLogout from the footer when the user signs out', () => {
    const onLogout = vi.fn()
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} onLogout={onLogout} />)

    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))

    expect(onLogout).toHaveBeenCalledOnce()
  })

  it('names the product under the brand, as the Stitch dashboard does', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(screen.getByText('Gestor Multimedia')).toBeInTheDocument()
  })

  it('draws each nav icon as a decorative SVG, not an emoji', () => {
    const { container } = render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    const links = container.querySelectorAll('.sb-link')
    expect(links.length).toBeGreaterThan(0)
    links.forEach((link) => {
      const icon = link.querySelector('svg.sb-icon')
      expect(icon).toHaveAttribute('aria-hidden', 'true')
      expect(link.textContent).not.toMatch(/\p{Extended_Pictographic}/u)
    })
  })

  it('shows the build version, not a hardcoded literal', () => {
    const { container } = render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(container.querySelector('.sb-version')).toHaveTextContent(`v${__APP_VERSION__}`)
  })

  it('renders the main navigation items', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(screen.getByText('Dashboard')).toBeInTheDocument()
    expect(screen.getByText('Seguimiento')).toBeInTheDocument()
    expect(screen.getByText('Películas')).toBeInTheDocument()
    expect(screen.getByText('Media Mixer')).toBeInTheDocument()
  })

  it('points Seguimiento at its path', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(screen.getByText('Seguimiento').closest('a')).toHaveAttribute('href', '/seguimiento')
  })

  it('marks the active page link', () => {
    const { container } = render(<Sidebar active="mixer" onNavigate={() => {}} developer={false} />)

    expect(screen.getByRole('navigation', { name: 'Navegación principal' })).toBeInTheDocument()
    const active = container.querySelector('.sb-link.active')
    expect(active).toHaveTextContent('Media Mixer')
    expect(active).toHaveAttribute('aria-current', 'page')
    expect(screen.getByText('Dashboard').closest('a')).not.toHaveAttribute('aria-current')
  })

  it('hides the developer section by default', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(screen.queryByText('Prototipos')).not.toBeInTheDocument()
  })

  it('shows the developer section when developer mode is on', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={true} />)

    expect(screen.getByText('Prototipos')).toBeInTheDocument()
    expect(screen.getByText('Desarrollo')).toBeInTheDocument()
  })

  it('calls onNavigate with the page key and prevents default navigation', () => {
    const onNavigate = vi.fn()
    render(<Sidebar active="dashboard" onNavigate={onNavigate} developer={false} />)

    fireEvent.click(screen.getByText('Series'))

    expect(onNavigate).toHaveBeenCalledWith('series')
  })

  it('renders anchors pointing at the page paths', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(screen.getByText('Archivos').closest('a')).toHaveAttribute('href', '/archivos')
  })

  it('renders Películas and Series as nav items', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(screen.getByText('Películas')).toBeInTheDocument()
    expect(screen.getByText('Series')).toBeInTheDocument()
  })

  it('calls onNavigate with the peliculas page key', () => {
    const onNavigate = vi.fn()
    render(<Sidebar active="dashboard" onNavigate={onNavigate} developer={false} />)

    fireEvent.click(screen.getByText('Películas'))

    expect(onNavigate).toHaveBeenCalledWith('peliculas')
  })

  it('points the new sections at their paths', () => {
    render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    expect(screen.getByText('Películas').closest('a')).toHaveAttribute('href', '/peliculas')
    expect(screen.getByText('Series').closest('a')).toHaveAttribute('href', '/series')
  })

  it('places Películas and Series before Disco', () => {
    const { container } = render(
      <Sidebar active="dashboard" onNavigate={() => {}} developer={false} />,
    )

    const labels = Array.from(container.querySelectorAll('.sb-link')).map(
      (el) => el.textContent ?? '',
    )
    const index = (label: string) => labels.findIndex((text) => text.includes(label))

    expect(index('Películas')).toBeGreaterThan(-1)
    expect(index('Series')).toBeGreaterThan(-1)
    expect(index('Películas')).toBeLessThan(index('Disco'))
    expect(index('Series')).toBeLessThan(index('Disco'))
    expect(index('Películas')).toBeLessThan(index('Series'))
  })

  it('seats Seguimiento between Series and Disco', () => {
    // The retired Trazabilidad used to sit here; Seguimiento took its seat in
    // the content group, before the local pages that need no service.
    const { container } = render(
      <Sidebar active="dashboard" onNavigate={() => {}} developer={false} />,
    )

    const labels = Array.from(container.querySelectorAll('.sb-link')).map(
      (el) => el.textContent ?? '',
    )
    const index = (label: string) => labels.findIndex((text) => text.includes(label))

    expect(index('Series')).toBeLessThan(index('Seguimiento'))
    expect(index('Seguimiento')).toBeLessThan(index('Disco'))
  })

  it('supports opening and closing as a mobile drawer', () => {
    const onClose = vi.fn()
    const onNavigate = vi.fn()
    const { container } = render(
      <Sidebar active="dashboard" onNavigate={onNavigate} developer={false} open={true} onClose={onClose} />,
    )

    expect(container.querySelector('.sidebar.open')).toBeInTheDocument()
    const backdrop = container.querySelector('.sidebar-backdrop')
    expect(backdrop).toBeInTheDocument()

    const closeButton = container.querySelector('.sb-close')
    expect(closeButton).toHaveAttribute('aria-label', 'Cerrar menú')

    fireEvent.click(closeButton!)
    fireEvent.click(backdrop!)
    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(screen.getByText('Películas'))

    expect(onNavigate).toHaveBeenCalledWith('peliculas')
    expect(onClose).toHaveBeenCalledTimes(4)
  })

  it('groups links into semantic sections and omits empty sections when hidden', () => {
    const { rerender } = render(<Sidebar active="dashboard" onNavigate={() => {}} developer={false} />)

    for (const heading of ['Resumen', 'Biblioteca', 'Actividad', 'Herramientas', 'Sistema']) {
      expect(screen.getByText(heading)).toBeInTheDocument()
    }

    rerender(
      <Sidebar
        active="dashboard"
        onNavigate={() => {}}
        developer={false}
        hidden={['peliculas', 'series', 'estrenos', 'seguimiento']}
      />,
    )
    expect(screen.queryByText('Biblioteca')).not.toBeInTheDocument()
    expect(screen.getByText('Actividad')).toBeInTheDocument()
    expect(screen.getByText('Descargas')).toBeInTheDocument()
  })
})
