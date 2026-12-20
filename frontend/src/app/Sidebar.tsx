import { useEffect, type ReactNode } from 'react'
import { PAGE_PATHS, type Page } from '../shared/hooks/usePageRoute.ts'
import { Icon } from '../shared/ui/Icon.tsx'
import type { IconName } from '../shared/ui/iconPaths.ts'
import './Sidebar.css'

const BUILD = import.meta.env.VITE_APP_BUILD
const APP_VERSION_LABEL = `v${__APP_VERSION__}${BUILD ? ` · ${BUILD.slice(0, 7)}` : ''}`

// `Page` is owned by hooks/usePageRoute.ts (the router needs it too). Re-exported
// here so existing `import type { Page } from './Sidebar.tsx'` keeps compiling.
export type { Page }

interface NavItem {
  key: Page
  label: string
  icon: IconName
}

interface NavSection {
  title: string
  items: NavItem[]
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Resumen',
    items: [{ key: 'dashboard', label: 'Dashboard', icon: 'dashboard' }],
  },
  {
    title: 'Biblioteca',
    items: [
      { key: 'peliculas', label: 'Películas', icon: 'movie' },
      { key: 'series', label: 'Series', icon: 'tv' },
      { key: 'estrenos', label: 'Estrenos', icon: 'calendar_month' },
    ],
  },
  {
    title: 'Actividad',
    items: [
      { key: 'seguimiento', label: 'Seguimiento', icon: 'notifications' },
      { key: 'descargas', label: 'Descargas', icon: 'download' },
    ],
  },
  {
    title: 'Herramientas',
    items: [
      { key: 'disk', label: 'Disco', icon: 'hard_drive' },
      { key: 'files', label: 'Archivos', icon: 'folder' },
      { key: 'renombrar', label: 'Renombrar', icon: 'label' },
      { key: 'duplicados', label: 'Duplicados', icon: 'difference' },
      { key: 'mixer', label: 'Media Mixer', icon: 'tune' },
    ],
  },
  {
    title: 'Sistema',
    items: [{ key: 'config', label: 'Configuración', icon: 'settings' }],
  },
]

const NAV_SYSTEM: NavItem[] = [
  { key: 'prototypes', label: 'Prototipos', icon: 'palette' },
]

interface Props {
  active: Page
  onNavigate: (page: Page) => void
  developer: boolean
  /** Pages that depend on a service the user has not configured. */
  hidden?: Page[]
  children?: ReactNode
  /** Present only when a login account protects the panel. */
  onLogout?: () => void
  open?: boolean
  onClose?: () => void
}

export function Sidebar({
  active,
  onNavigate,
  developer,
  hidden = [],
  onLogout,
  open = false,
  onClose,
}: Props) {
  useEffect(() => {
    if (!open || !onClose) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose?.()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  const visibleSections = NAV_SECTIONS
    .map((section) => ({
      ...section,
      items: section.items.filter((item) => !hidden.includes(item.key)),
    }))
    .filter((section) => section.items.length > 0)
  function handleNavClick(page: Page) {
    onNavigate(page)
    onClose?.()
  }

  return (
    <>
      {open && onClose && (
        <div className="sidebar-backdrop" aria-hidden="true" onClick={onClose} />
      )}
      <aside className={open ? 'sidebar open' : 'sidebar'} aria-label="Menú lateral">
        <div className="sb-header">
          <div className="sb-header-text">
            <div className="sb-brand">Flow<span>Controller</span></div>
            <div className="sb-tagline">Gestor Multimedia</div>
            <div className="sb-version">{APP_VERSION_LABEL}</div>
          </div>
          {onClose && (
            <button
              type="button"
              className="sb-close"
              onClick={onClose}
              aria-label="Cerrar menú"
            >
              <Icon name="close" size={18} />
            </button>
          )}
        </div>

        <nav className="sb-nav" aria-label="Navegación principal">
          {visibleSections.map((section) => (
            <div key={section.title} className="sb-group">
              <div className="sb-section">{section.title}</div>
              {section.items.map((item) => (
                <a
                  key={item.key}
                  href={PAGE_PATHS[item.key]}
                  className={`sb-link ${active === item.key ? 'active' : ''}`}
                  aria-current={active === item.key ? 'page' : undefined}
                  onClick={(e) => { e.preventDefault(); handleNavClick(item.key) }}
                >
                  <Icon name={item.icon} size={20} className="sb-icon" />
                  {item.label}
                </a>
              ))}
            </div>
          ))}

          {developer && (
            <div className="sb-group">
              <div className="sb-section">Desarrollo</div>
              {NAV_SYSTEM.map((item) => (
                <a
                  key={item.key}
                  href={PAGE_PATHS[item.key]}
                  className={`sb-link ${active === item.key ? 'active' : ''}`}
                  aria-current={active === item.key ? 'page' : undefined}
                  onClick={(e) => { e.preventDefault(); handleNavClick(item.key) }}
                >
                  <Icon name={item.icon} size={20} className="sb-icon" />
                  {item.label}
                </a>
              ))}
            </div>
          )}
        </nav>

        {onLogout && (
          <div className="sb-actions">
            <button type="button" className="sb-action" onClick={onLogout}>
              <Icon name="logout" size={18} /> Cerrar sesión
            </button>
          </div>
        )}

        <div className="sb-footer">
          <div className="sb-avatar">FC</div>
          <div className="sb-user-info">
            <div className="sb-user-name">Flow Controller</div>
            <div className="sb-user-role">Home Server</div>
          </div>
        </div>
      </aside>
    </>
  )
}
