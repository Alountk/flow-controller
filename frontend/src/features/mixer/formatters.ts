export function formatDuration(seconds: number): string {
  if (!seconds) return '—'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  const mm = String(m).padStart(2, '0')
  const ss = String(s).padStart(2, '0')
  if (h > 0) return `${h}h ${mm}m ${ss}s`
  if (m > 0) return `${m}m ${ss}s`
  return `${s}s`
}

export function formatDurationLong(seconds: number): string {
  if (!seconds) return '—'
  const h = Math.floor(seconds / 3600)
  const m = Math.floor((seconds % 3600) / 60)
  const s = Math.floor(seconds % 60)
  if (h > 0) return `${h} h ${m} min ${s} s`
  if (m > 0) return `${m} min ${s} s`
  return `${s} s`
}

export function formatDelta(seconds: number): string {
  const d = Math.round(Math.abs(seconds))
  if (d < 60) return `${d} s`
  return `${Math.floor(d / 60)} min ${d % 60} s`
}

export function formatBitrate(bps: number): string {
  if (!bps) return '—'
  const kbps = bps / 1000
  if (kbps >= 1000) return `${(kbps / 1000).toFixed(1)} Mbps`
  return `${Math.round(kbps)} kbps`
}

export function formatFps(fps: number): string {
  return fps ? fps.toFixed(3) : '—'
}

export const LANGUAGE_LABELS: Record<string, string> = {
  spa: 'Castellano', eng: 'Inglés', rus: 'Ruso', cat: 'Catalán',
  fra: 'Francés', deu: 'Alemán', ita: 'Italiano', por: 'Portugués',
  jpn: 'Japonés', kor: 'Coreano', zho: 'Chino', und: 'Desconocido',
}

export function langName(code: string): string {
  return LANGUAGE_LABELS[code] || code.toUpperCase()
}

const CODEC_LABELS: Record<string, string> = {
  h264: 'H.264', hevc: 'HEVC', av1: 'AV1', vp9: 'VP9', mpeg2video: 'MPEG-2',
  eac3: 'E-AC-3', ac3: 'AC-3', dts: 'DTS', aac: 'AAC', flac: 'FLAC',
  truehd: 'TrueHD', mp3: 'MP3', opus: 'Opus', vorbis: 'Vorbis',
}

export function codecLabel(codec: string): string {
  return CODEC_LABELS[codec.toLowerCase()] || codec.toUpperCase()
}

export function channelLabel(channels: number): string {
  const known: Record<number, string> = { 1: '1.0', 2: '2.0', 6: '5.1', 8: '7.1' }
  return known[channels] || String(channels)
}

export function bitmapFamily(codec: string): string {
  const c = codec.toLowerCase()
  if (c.includes('pgs')) return 'PGS'
  if (c.includes('dvd') || c.includes('vobsub')) return 'VobSub'
  return codec.toUpperCase()
}

export function detailCodec(detail: string): string {
  const idx = detail.indexOf(':')
  return idx >= 0 ? detail.slice(idx + 1).trim() : detail.trim()
}

export function baseName(path: string | null): string {
  return path ? path.split('/').pop() || path : ''
}

export function folderOf(path: string): string {
  const idx = path.lastIndexOf('/')
  return idx <= 0 ? '/' : path.slice(0, idx)
}

export function defaultOutputName(videoPath: string, now = new Date()): string {
  const name = baseName(videoPath)
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  const p = (n: number) => String(n).padStart(2, '0')
  const stamp = `${now.getFullYear()}${p(now.getMonth() + 1)}${p(now.getDate())}T${
    p(now.getHours())}${p(now.getMinutes())}${p(now.getSeconds())}`
  return `${stem}_${stamp}_mixed${ext}`
}

const RELEASE_TAG_RE = /\b(?:2160p|1080p|720p|x26[45]|h26[45]|hevc|web-?dl|webrip|bluray|bdrip|hdtv|dts|aac|ddp?5?[.\s]?1)\b/i

export function displayTitle(filename: string): string {
  const stem = filename.replace(/\.[^.]+$/, '').replace(/[._]/g, ' ').replace(/\s+/g, ' ').trim()
  const match = RELEASE_TAG_RE.exec(stem)
  const cut = (match ? stem.slice(0, match.index) : stem).replace(/\s+/g, ' ').trim().replace(/ -$/, '')
  return cut || stem
}

export const ORDERED_LANGUAGES = ['spa', 'eng', 'rus', 'cat']
