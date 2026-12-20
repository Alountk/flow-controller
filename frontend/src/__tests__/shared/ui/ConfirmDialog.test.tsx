import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import { ConfirmDialog } from '../../../shared/ui/ConfirmDialog.tsx'

describe('ConfirmDialog', () => {
  it('renders an accessible modal dialog with confirm and cancel actions', () => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <ConfirmDialog
        title="Eliminar indexador"
        description="¿Eliminar «Indexer A»?"
        confirmLabel="Eliminar"
        destructive
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )

    expect(screen.getByRole('dialog', { name: 'Eliminar indexador' })).toBeInTheDocument()
    expect(screen.getByText('¿Eliminar «Indexer A»?')).toBeInTheDocument()

    const confirmBtn = screen.getByRole('button', { name: 'Eliminar' })
    expect(confirmBtn).toHaveClass('destructive')
    fireEvent.click(confirmBtn)
    expect(onConfirm).toHaveBeenCalledOnce()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    expect(onCancel).toHaveBeenCalledOnce()
  })

  it('cancels on Escape and backdrop click', () => {
    const onCancel = vi.fn()
    const { container } = render(
      <ConfirmDialog
        title="Confirmar"
        description="Texto"
        onConfirm={() => {}}
        onCancel={onCancel}
      />,
    )

    fireEvent.keyDown(window, { key: 'Escape' })
    fireEvent.click(container.querySelector('.modal-backdrop')!)

    expect(onCancel).toHaveBeenCalledTimes(2)
  })
})
