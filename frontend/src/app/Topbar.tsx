import type { ReactNode } from 'react'
import { Icon } from '../shared/ui/Icon.tsx'
import './Topbar.css'

interface Props {
  title: string
  /** Stitch 01: the design keeps a one-line subtitle under the title. */
  subtitle?: string
  loading: boolean
  lastUpdated: number | null
  right?: ReactNode
  onOpenMenu?: () => void
  menuOpen?: boolean
}

export function Topbar({ title, subtitle, loading, lastUpdated, right, onOpenMenu, menuOpen = false }: Props) {
  return (
    <header className="topbar">
      <div className="topbar-start">
        {onOpenMenu && (
          <button
            type="button"
            className="topbar-menu"
            onClick={onOpenMenu}
            aria-label="Abrir menú"
            aria-expanded={menuOpen}
          >
            <Icon name="menu" size={20} />
          </button>
        )}
        <div className="topbar-left">
          <h1 className="topbar-title">{title}</h1>
          {subtitle && <p className="topbar-subtitle">{subtitle}</p>}
        </div>
      </div>
      <div className="topbar-right">
        <span className="topbar-status">
          <span className={`topbar-dot ${loading ? '' : 'live'}`} />
          {loading ? 'Conectando…' : 'En vivo'}
        </span>
        {lastUpdated && (
          <span className="topbar-time">
            {new Date(lastUpdated).toLocaleTimeString()}
          </span>
        )}
        {right}
      </div>
    </header>
  )
}
