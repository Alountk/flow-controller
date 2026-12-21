import { describe, it, expect } from 'vitest'
import { filterScanMatches } from '../../../shared/utils/scanResults.ts'
import type { ScanMatch } from '../../../shared/types.ts'

function match(file_name: string, over: Partial<ScanMatch> = {}): ScanMatch {
  return {
    file_path: `/mnt/downloads/${file_name}`,
    file_name,
    movie_id: 1,
    movie_title: 'Kill Bill: Vol. 2',
    movie_year: 2004,
    target_path: '',
    score: 0,
    matched_title: '',
    ...over,
  }
}

const files = [
  match('Kill.Bill.Vol.2.2004.1080p.BluRay.x264-GRP.mkv'),
  match('Kill_Bill_Vol_1_(2003).mkv'),
  match('Amélie.2001.mkv', { movie_title: 'Amélie' }),
]

describe('filterScanMatches', () => {
  it('finds a dotted release name from words typed with spaces', () => {
    expect(filterScanMatches(files, 'kill bill vol 2').map((m) => m.file_name)).toEqual([
      'Kill.Bill.Vol.2.2004.1080p.BluRay.x264-GRP.mkv',
    ])
  })

  it('treats underscores, dashes and brackets as separators too', () => {
    expect(filterScanMatches(files, 'bill vol 1 2003')).toHaveLength(1)
  })

  it('ignores case and accents, and matches words in any order', () => {
    expect(filterScanMatches(files, 'AMELIE').map((m) => m.file_name)).toEqual(['Amélie.2001.mkv'])
    expect(filterScanMatches(files, '2 vol bill')).toHaveLength(1)
  })

  it('returns everything for an empty or punctuation-only query', () => {
    expect(filterScanMatches(files, '  ')).toHaveLength(3)
    expect(filterScanMatches(files, '...')).toHaveLength(3)
  })
})
