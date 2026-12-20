import { readFileSync } from 'node:fs'

const IMPORT_RE = /^\s*@import\s+(?:url\()?['"](\.[^'"]+)['"]\)?\s*;\s*$/gm

function resolveRelative(fromFile: string, spec: string): string {
  const parts = fromFile.replace(/\\/g, '/').split('/').slice(0, -1)
  for (const segment of spec.replace(/\\/g, '/').split('/')) {
    if (!segment || segment === '.') continue
    if (segment === '..') parts.pop()
    else parts.push(segment)
  }
  return parts.join('/')
}

/** Read a stylesheet and recursively inline relative `@import` partials in cascade order. */
export function readCssBundle(relPath: string, seen = new Set<string>()): string {
  const normalized = relPath.replace(/\\/g, '/')
  if (seen.has(normalized)) return ''
  seen.add(normalized)
  const source = readFileSync(normalized, 'utf8')
  return source.replace(IMPORT_RE, (_match, spec: string) =>
    readCssBundle(resolveRelative(normalized, spec), seen),
  )
}
