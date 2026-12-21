import { NO_RELEASE_FILTERS, toggleInSet, type ReleaseFilters } from '../../shared/utils/releaseFilters.ts'

interface ReleaseFiltersBarProps {
  filters: ReleaseFilters
  qualityOptions: string[]
  languageOptions: string[]
  filtersActive: boolean
  onChange: (updater: (prev: ReleaseFilters) => ReleaseFilters) => void
}

export function ReleaseFiltersBar({
  filters,
  qualityOptions,
  languageOptions,
  filtersActive,
  onChange,
}: ReleaseFiltersBarProps) {
  return (
    <div className="release-filters">
      <input
        type="text"
        className="release-filter-text"
        placeholder="Filtrar por título..."
        value={filters.text}
        onChange={(e) => onChange((f) => ({ ...f, text: e.target.value }))}
      />

      <label className="release-filter-peers" htmlFor="release-filter-peers">
        Pares mín.
        <input
          type="number"
          id="release-filter-peers"
          name="release-filter-peers"
          min={0}
          value={filters.minPeers || ''}
          placeholder="0"
          onChange={(e) =>
            onChange((f) => ({
              ...f,
              minPeers: Math.max(0, Number(e.target.value) || 0),
            }))
          }
        />
      </label>

      {qualityOptions.length > 0 && (
        <div className="release-filter-group">
          <span className="release-filter-label">Calidad</span>
          <div className="release-filter-chips">
            {qualityOptions.map((quality) => (
              <button
                key={quality}
                type="button"
                className={`release-chip ${filters.qualities.has(quality) ? 'active' : ''}`}
                onClick={() =>
                  onChange((f) => ({ ...f, qualities: toggleInSet(f.qualities, quality) }))
                }
              >
                {quality}
              </button>
            ))}
          </div>
        </div>
      )}

      {languageOptions.length > 0 && (
        <div className="release-filter-group">
          <span className="release-filter-label">Idioma</span>
          <div className="release-filter-chips">
            {languageOptions.map((language) => (
              <button
                key={language}
                type="button"
                className={`release-chip ${filters.languages.has(language) ? 'active' : ''}`}
                onClick={() =>
                  onChange((f) => ({ ...f, languages: toggleInSet(f.languages, language) }))
                }
              >
                {language}
              </button>
            ))}
          </div>
        </div>
      )}

      {filtersActive && (
        <button
          type="button"
          className="release-filter-clear"
          onClick={() => onChange(() => NO_RELEASE_FILTERS)}
        >
          ✕ Limpiar filtros
        </button>
      )}
    </div>
  )
}
