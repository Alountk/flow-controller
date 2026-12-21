import { describe, expect, it } from 'vitest'
import {
  buildCategoriesCsv,
  capsCategories,
  formatSize,
  groupBySource,
  parseCategories,
} from '../../../features/settings/indexersHelpers.ts'
import type { IndexerSearchRow } from '../../../shared/api/indexers.ts'

const row = (source: IndexerSearchRow['source'], name: string): IndexerSearchRow => ({
  source,
  indexer: source,
  name,
  size: 1024,
  seeders: 1,
  guid: name,
})

describe('indexersHelpers', () => {
  it('groups search rows by source preserving first-seen order', () => {
    const grouped = groupBySource([
      row('amule', 'A'),
      row('torznab', 'B'),
      row('amule', 'C'),
    ])
    expect([...grouped.keys()]).toEqual(['amule', 'torznab'])
    expect(grouped.get('amule')?.map((r) => r.name)).toEqual(['A', 'C'])
  })

  it('formats sizes cleanly and returns empty string for null', () => {
    expect(formatSize(null)).toBe('')
    expect(formatSize(512)).toBe('512 B')
    expect(formatSize(1536)).toBe('1.5 KB')
    expect(formatSize(12 * 1024 * 1024)).toBe('12 MB')
  })

  it('formats caps categories when present', () => {
    expect(capsCategories(undefined)).toBe('')
    expect(capsCategories({ categories: [{ id: 2000, name: 'Movies' }, { id: 5000, name: 'TV' }] }))
      .toBe(' · Categorías: Movies, TV')
  })

  it('parses and rebuilds category CSV keeping standard order and custom IDs', () => {
    expect(parseCategories(' 5000 , 100123 , , 2000 ')).toEqual(['5000', '100123', '2000'])
    expect(buildCategoriesCsv(['100123', '5000', '2000', '2000', '100999'])).toBe(
      '2000,5000,100123,100999',
    )
  })
})
