import type { TaskSubtitle } from '../../shared/api/mixer.ts'
import { baseName, bitmapFamily, detailCodec } from './formatters.ts'

export interface SubtitleRowState {
  chip: string
  tone: 'ok' | 'info' | 'warn' | 'dim'
  detail: string
}

export const SEARCHABLE_STATUSES = ['missing', 'not_extractable', 'failed']

export function subtitleRowState(
  entry: TaskSubtitle | undefined,
  candidate: { extractable: boolean; codec: string } | null,
  searching: boolean,
): SubtitleRowState {
  if (searching) return { chip: 'Buscando…', tone: 'dim', detail: 'consultando hash…' }
  if (entry) {
    if (entry.status === 'failed' || entry.detail === 'not_found') {
      return { chip: 'No encontrado', tone: 'dim', detail: '' }
    }
    switch (entry.status) {
      case 'extracted':
        return { chip: 'Extraído', tone: 'ok', detail: baseName(entry.sidecar) }
      case 'downloaded':
        return { chip: 'OpenSubtitles', tone: 'info', detail: baseName(entry.sidecar) || 'descargado' }
      case 'not_extractable':
        return {
          chip: `No extraíble (bitmap ${bitmapFamily(detailCodec(entry.detail))})`,
          tone: 'warn',
          detail: 'requiere OCR',
        }
      case 'missing':
        return { chip: 'Sin pista embebida', tone: 'dim', detail: '' }
      case 'skipped':
        return { chip: 'Omitida', tone: 'dim', detail: '' }
      case 'pending':
      default:
        return { chip: 'Pendiente', tone: 'dim', detail: '' }
    }
  }
  if (candidate?.extractable) return { chip: 'Extraíble', tone: 'info', detail: candidate.codec }
  if (candidate) {
    return {
      chip: `No extraíble (bitmap ${bitmapFamily(candidate.codec)})`,
      tone: 'warn',
      detail: 'requiere OCR',
    }
  }
  return { chip: 'Sin pista embebida', tone: 'dim', detail: '' }
}

export function audioKey(entry: { file: string; track_index: number }): string {
  return `${entry.file}:${entry.track_index}`
}
