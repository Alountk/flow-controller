import { describe, it, expect } from 'vitest'

const CSS_FILES = import.meta.glob('/src/**/*.css', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>

describe('CSS transition hygiene', () => {
  it('avoids broad `transition: all` declarations across stylesheets', () => {
    const offenders: string[] = []
    for (const [path, source] of Object.entries(CSS_FILES)) {
      const clean = source.replace(/\/\*[\s\S]*?\*\//g, '')
      if (/transition\s*:\s*all\b/i.test(clean)) {
        offenders.push(path)
      }
    }
    expect(offenders).toEqual([])
  })
})
