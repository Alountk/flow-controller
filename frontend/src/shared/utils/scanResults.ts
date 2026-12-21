import type { ScanMatch } from '../types.ts'
import { normalizeForFilter } from './text.ts'

/**
 * Fields a filter query is matched against. The movie's own title is the same
 * on every row of a one-movie scan, so it only tells rows apart when the scan
 * mixed several movies.
 */
function searchableFields(match: ScanMatch, mixed: boolean): string[] {
  const own = [match.file_name, match.file_path, match.matched_title]
  return mixed ? [...own, match.movie_title] : own
}

/**
 * Filter scan matches by a free-text query.
 *
 * The scan returns its full result set in one response (it is not paginated),
 * so filtering here cannot hide matches the user has not loaded yet.
 */
export function filterScanMatches(matches: ScanMatch[], query: string): ScanMatch[] {
  const words = fold(query).split(' ').filter(Boolean)
  if (words.length === 0) return matches

  const mixed = new Set(matches.map((m) => m.movie_id)).size > 1
  return matches.filter((match) => {
    const tokens = fold(searchableFields(match, mixed).join(' ')).split(' ')
    return words.every((word) => tokens.some((t) => (word.length < 3 ? t === word : t.startsWith(word))))
  })
}

/** Release names use dots, dashes and underscores where people type spaces. */
function fold(value: string): string {
  return normalizeForFilter(value).replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

/** Selection key for scan matches: the file path. */
export const scanMatchKey = (match: ScanMatch): string => match.file_path

