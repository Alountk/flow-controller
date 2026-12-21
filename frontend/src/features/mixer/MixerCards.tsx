import { useRef, type ReactNode } from 'react'
import { useDialog } from '../../shared/hooks/useDialog.ts'
import { formatSize } from '../../shared/hooks/useFilesNavigator.ts'
import type { ProbeFile, ProbeResult } from '../../shared/api/mixer.ts'
import { formatDelta, formatDuration, formatDurationLong, formatFps } from './formatters.ts'

export function ScanFrame({
  label,
  onClose,
  children,
}: {
  label: string
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useDialog(ref, onClose)
  return (
    <div
      className="scan-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="scan-modal" ref={ref} role="dialog" aria-modal="true" aria-label={label}>
        {children}
      </div>
    </div>
  )
}

export function FileCard({
  file,
  label,
  mismatch,
}: {
  file: ProbeFile
  label: 'A' | 'B'
  mismatch: { fps: boolean; duration: boolean }
}) {
  const fps = file.video_tracks[0]?.fps ?? 0
  return (
    <div className="mixer-file-card">
      <div className="mixer-file-card-head">
        <span className="mixer-file-badge">{label}</span>
        <span className="mixer-file-card-title">Archivo {label}</span>
        <span className="mixer-file-format">{file.format}</span>
      </div>
      <p className="mixer-file-card-path">{file.path}</p>
      <div className="mixer-file-meta-grid">
        <div className="mixer-file-meta-row">
          <span className="mixer-meta-label">Duración:</span>
          <span className={`mixer-meta-value ${mismatch.duration ? 'bad' : ''}`}>
            {formatDurationLong(file.duration)}
          </span>
        </div>
        <div className="mixer-file-meta-row">
          <span className="mixer-meta-label">FPS:</span>
          <span className={`mixer-meta-value ${mismatch.fps ? 'bad' : ''}`}>
            {formatFps(fps)}
          </span>
        </div>
        <div className="mixer-file-meta-row">
          <span className="mixer-meta-label">Tamaño:</span>
          <span className="mixer-meta-value">{formatSize(file.size_bytes)}</span>
        </div>
        <div className="mixer-file-meta-row">
          <span className="mixer-meta-label">Streams:</span>
          <span className="mixer-meta-value">
            {file.video_tracks.length} vídeo · {file.audio_tracks.length} audio ·{' '}
            {(file.subtitle_tracks ?? []).length} subs
          </span>
        </div>
      </div>
    </div>
  )
}

function warnValue(type: string, value: string | number): string {
  if (type === 'duration_mismatch') return formatDuration(Number(value))
  if (type === 'fps_mismatch') return Number(value).toFixed(3)
  return String(value)
}

export function CompatibilityStrip({ probe, ok }: { probe: ProbeResult; ok: boolean }) {
  const { file_a, file_b, compatibility } = probe
  const warnings = compatibility.warnings

  if (ok) {
    const fpsA = formatFps(file_a.video_tracks[0]?.fps ?? 0)
    const fpsB = formatFps(file_b.video_tracks[0]?.fps ?? 0)
    return (
      <section className="mixer-compat mixer-compat-ok">
        <div className="mixer-compat-head">
          <span className="mixer-badge mixer-badge-ok">
            <span className="mixer-badge-dot" aria-hidden="true" />
            Compatible
          </span>
          <span className="mixer-compat-note">Cotejo temporal y cadencia de fotogramas validado:</span>
        </div>
        <div className="mixer-compat-values">
          <span>{`fps A ${fpsA} · B ${fpsB}`}</span>
          <span className="mixer-compat-sep">|</span>
          <span>
            {`duración A ${formatDurationLong(file_a.duration)} · B ${formatDurationLong(file_b.duration)} `}
            <span className="mixer-delta">(Δ {formatDelta(file_a.duration - file_b.duration)})</span>
          </span>
        </div>
      </section>
    )
  }

  const reasonWarnings = warnings.filter(
    (w) =>
      (w.type === 'fps_mismatch' || w.type === 'duration_mismatch') &&
      (!(compatibility.reasons ?? []).length || (compatibility.reasons ?? []).includes(w.type)),
  )
  return (
    <section className="mixer-compat mixer-compat-bad">
      <div className="mixer-compat-head">
        <span className="mixer-badge mixer-badge-bad">
          <span className="mixer-badge-dot" aria-hidden="true" />
          No compatible
        </span>
        <span className="mixer-compat-note-strong">Cotejo temporal y cadencia de fotogramas fallido</span>
        <p className="mixer-compat-help">
          El mezclado se bloquea si los fps no coinciden o la duración difiere demasiado
        </p>
      </div>
      <div className="mixer-compat-cards">
        {reasonWarnings.map((w, i) => (
          <div key={i} className="mixer-compare-card">
            <span className="mixer-compare-label">{w.type === 'fps_mismatch' ? 'fps:' : 'duración:'}</span>
            <div className="mixer-compare-values">
              <span>A {warnValue(w.type, w.file_a_value)}</span>
              <span className="mixer-compat-sep">|</span>
              <span className="mixer-compare-bad">
                {`B ${warnValue(w.type, w.file_b_value)}${
                  w.type === 'duration_mismatch'
                    ? ` (Δ ${formatDelta(Number(w.file_a_value) - Number(w.file_b_value))})`
                    : ''
                }`}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
