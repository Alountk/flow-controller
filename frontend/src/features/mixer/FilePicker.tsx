import { useState } from 'react'
import { Icon } from '../../shared/ui/Icon.tsx'
import { FileExplorer } from '../../shared/ui/FileExplorer.tsx'
import { ScanFrame } from './MixerCards.tsx'

export interface SlotAlternative {
  enabled: boolean
  busy: boolean
  onSearch: () => void
}

interface FilePickerProps {
  label: string
  value: string
  onSelect: (path: string) => void
  roots: { path: string; name: string }[]
  alternative?: SlotAlternative
}

export function FilePicker({ label, value, onSelect, roots, alternative }: FilePickerProps) {
  const [open, setOpen] = useState(false)
  // Remember last visited folder for this session so reopening skips the root list.
  const [lastPath, setLastPath] = useState<string | undefined>(
    roots[0]?.path || undefined,
  )
  const [selected, setSelected] = useState<string | null>(null)

  return (
    <>
      <div className="mixer-file-input">
        <div className="mixer-file-input-head">
          <span className="mixer-file-badge">{label.slice(-1)}</span>
          <span className="mixer-file-label">{label}</span>
          <button className="fm-action-btn" onClick={() => setOpen(true)}>
            Examinar…
          </button>
          {value && (
            <button className="fm-action-btn" onClick={() => onSelect('')}>
              Quitar
            </button>
          )}
        </div>
        <div className="mixer-file-row">
          <span className="mixer-file-path" title={value || 'Sin seleccionar'}>
            {value || 'Sin seleccionar'}
          </span>
        </div>
        {alternative &&
          !value &&
          alternative.enabled && (
            <button
              type="button"
              className="mixer-btn-indexer"
              disabled={alternative.busy}
              onClick={alternative.onSearch}
            >
              Buscar y descargar alternativa
            </button>
          )}
      </div>

      {open && (
        <ScanFrame label={`Seleccionar ${label}`} onClose={() => setOpen(false)}>
          <div className="scan-modal-header">
            <div className="scan-selected-info">
              <span className="scan-selected-type"><Icon name="folder_open" size={18} /></span>
              <strong>Seleccionar {label}</strong>
            </div>
            <button className="scan-modal-close" onClick={() => setOpen(false)}>×</button>
          </div>
          <div className="scan-modal-body">
            <div className="scan-controls">
              <FileExplorer
                accept="both"
                rootLabel="Volumen:"
                onlyVideo
                initialPath={lastPath}
                onNavigate={(p) => {
                  setSelected(null)
                  setLastPath(p)
                }}
                onSelect={setSelected}
                onConfirm={(p) => {
                  onSelect(p)
                  setOpen(false)
                }}
              />
            </div>

            <div className="scan-actions">
              <button
                className="action-btn"
                disabled={!selected}
                onClick={() => {
                  if (selected) {
                    onSelect(selected)
                    setOpen(false)
                  }
                }}
              >
                Seleccionar archivo
              </button>
            </div>
          </div>
        </ScanFrame>
      )}
    </>
  )
}
