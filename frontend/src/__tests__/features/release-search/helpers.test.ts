import { describe, expect, it } from 'vitest'
import {
  SD_QUALITY,
  baseName,
  grabsIdKindOf,
  inFolder,
  ownEntryClass,
} from '../../../features/release-search/helpers.ts'
import type { FileItem } from '../../../shared/types.ts'

const file = (name: string, overrides: Partial<FileItem> = {}): FileItem => ({
  name,
  path: `/movies/${name}`,
  size: 1000,
  is_dir: false,
  is_video: true,
  modified: 0,
  ...overrides,
})

describe('release-search helpers', () => {
  it('resolves grabsIdKindOf with explicit override before type fallback', () => {
    expect(grabsIdKindOf({ type: 'movie' })).toBe('movie')
    expect(grabsIdKindOf({ type: 'episode' })).toBe('episode')
    expect(grabsIdKindOf({ type: 'episode', idKind: 'series' })).toBe('series')
  })

  it('matches folder membership strictly and treats empty folder as unconfigured', () => {
    expect(inFolder('/movies/4k/Dune', '/movies/4k')).toBe(true)
    expect(inFolder('/movies/4k', '/movies/4k/')).toBe(true)
    expect(inFolder('/movies/4k-extra/Dune', '/movies/4k')).toBe(false)
    expect(inFolder('/movies/4k/Dune', '')).toBe(false)
    expect(inFolder('', '/movies/4k')).toBe(false)
  })

  it('extracts baseName ignoring trailing slashes', () => {
    expect(baseName('/movies/Dune (2021)/')).toBe('Dune (2021)')
    expect(baseName('Dune.mkv')).toBe('Dune.mkv')
    expect(baseName('')).toBe('')
  })

  it('classifies video entries into 3D, 4K, 1080, SD and skips non-videos/dirs', () => {
    expect(ownEntryClass(file('Movie.3D.SBS.mkv'))).toBe('3D')
    expect(ownEntryClass(file('Movie.2160p.mkv'))).toBe('4K')
    expect(ownEntryClass(file('Movie.1080p.mkv'))).toBe('1080')
    expect(ownEntryClass(file('Movie.720p.mkv'))).toBe('SD')
    expect(ownEntryClass(file('Movie.mkv'))).toBe('1080')
    expect(ownEntryClass(file('Subs', { is_dir: true }))).toBeNull()
    expect(ownEntryClass(file('Movie.srt', { is_video: false }))).toBeNull()
  })

  it('flags below-1080 quality spellings', () => {
    expect(SD_QUALITY.test('WEBDL-720p')).toBe(true)
    expect(SD_QUALITY.test('SDTV')).toBe(true)
    expect(SD_QUALITY.test('Bluray-1080p')).toBe(false)
  })
})
