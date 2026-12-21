import { describe, it, expect } from 'vitest'
import {
  baseName,
  bitmapFamily,
  channelLabel,
  codecLabel,
  defaultOutputName,
  detailCodec,
  displayTitle,
  folderOf,
  formatBitrate,
  formatDelta,
  formatDuration,
  formatDurationLong,
  formatFps,
  langName,
} from '../../../features/mixer/formatters.ts'

describe('mixer formatters', () => {
  it('formats durations and deltas concisely and in long form', () => {
    expect(formatDuration(0)).toBe('—')
    expect(formatDuration(6942)).toBe('1h 55m 42s')
    expect(formatDuration(125)).toBe('2m 05s')
    expect(formatDurationLong(6942)).toBe('1 h 55 min 42 s')
    expect(formatDelta(-45)).toBe('45 s')
    expect(formatDelta(125)).toBe('2 min 5 s')
  })

  it('formats bitrates, fps, codecs, channels, and subtitle families', () => {
    expect(formatBitrate(0)).toBe('—')
    expect(formatBitrate(640_000)).toBe('640 kbps')
    expect(formatBitrate(12_500_000)).toBe('12.5 Mbps')
    expect(formatFps(23.9762)).toBe('23.976')
    expect(codecLabel('hevc')).toBe('HEVC')
    expect(channelLabel(6)).toBe('5.1')
    expect(bitmapFamily('hdmv_pgs_subtitle')).toBe('PGS')
    expect(detailCodec('bitmap: hdmv_pgs_subtitle')).toBe('hdmv_pgs_subtitle')
    expect(langName('spa')).toBe('Castellano')
    expect(langName('jpn')).toBe('Japonés')
    expect(langName('zzz')).toBe('ZZZ')
  })

  it('derives base names, folders, output names, and display titles', () => {
    expect(baseName('/media/movies/Dune.mkv')).toBe('Dune.mkv')
    expect(folderOf('/media/movies/Dune.mkv')).toBe('/media/movies')
    expect(folderOf('/Dune.mkv')).toBe('/')
    expect(displayTitle('Dune.Part.Two.2024.2160p.WEB-DL.mkv')).toBe('Dune Part Two 2024')
    expect(defaultOutputName('/media/Dune.mkv', new Date(2026, 0, 2, 3, 4, 5))).toBe(
      'Dune_20260102T030405_mixed.mkv',
    )
  })
})
