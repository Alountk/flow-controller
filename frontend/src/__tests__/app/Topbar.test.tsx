import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { Topbar } from '../../app/Topbar.tsx'

describe('Topbar', () => {
  it('renders the title and the live indicator', () => {
    render(<Topbar title="Dashboard" loading={false} lastUpdated={null} />)

    expect(screen.getByRole('banner')).toBeInTheDocument()
    expect(screen.getByText('Dashboard')).toBeInTheDocument()
    expect(screen.getByText('En vivo')).toBeInTheDocument()
  })

  it('shows the connecting label and hides the live dot styling while loading', () => {
    const { container } = render(<Topbar title="Dashboard" loading={true} lastUpdated={null} />)

    expect(screen.getByText('Conectando…')).toBeInTheDocument()
    expect(container.querySelector('.topbar-dot.live')).not.toBeInTheDocument()
  })

  it('renders the last update time when provided', () => {
    const timestamp = new Date('2026-09-20T14:30:00').getTime()
    render(<Topbar title="Dashboard" loading={false} lastUpdated={timestamp} />)

    expect(screen.getByText(new Date(timestamp).toLocaleTimeString())).toBeInTheDocument()
  })

  it('renders no time when lastUpdated is null', () => {
    const { container } = render(<Topbar title="Dashboard" loading={false} lastUpdated={null} />)

    expect(container.querySelector('.topbar-time')).not.toBeInTheDocument()
  })

  it('renders the design subtitle when provided and omits it otherwise', () => {
    const { rerender, container } = render(
      <Topbar
        title="Dashboard"
        subtitle="Vista general del servidor multimedia"
        loading={false}
        lastUpdated={null}
      />,
    )

    expect(screen.getByText('Vista general del servidor multimedia')).toBeInTheDocument()
    rerender(<Topbar title="Películas" loading={false} lastUpdated={null} />)
    expect(container.querySelector('.topbar-subtitle')).not.toBeInTheDocument()
  })

  it('renders the right slot content', () => {
    render(
      <Topbar
        title="Dashboard"
        loading={false}
        lastUpdated={null}
        right={<button type="button">Acción</button>}
      />,
    )

    expect(screen.getByRole('button', { name: 'Acción' })).toBeInTheDocument()
  })

  it('renders a mobile menu trigger only when onOpenMenu is provided', () => {
    const onOpenMenu = vi.fn()
    const { container, rerender } = render(<Topbar title="Dashboard" loading={false} lastUpdated={null} />)

    expect(container.querySelector('.topbar-menu')).toBeNull()

    rerender(
      <Topbar title="Dashboard" loading={false} lastUpdated={null} onOpenMenu={onOpenMenu} menuOpen={true} />,
    )
    const button = container.querySelector('.topbar-menu')
    expect(button).toHaveAttribute('aria-label', 'Abrir menú')
    expect(button).toHaveAttribute('aria-expanded', 'true')
    fireEvent.click(button!)
    expect(onOpenMenu).toHaveBeenCalledOnce()
  })
})
