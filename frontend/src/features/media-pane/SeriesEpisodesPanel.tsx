import { Fragment, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { fetchSeriesEpisodes } from '../../shared/api/wanted.ts'
import { episodeTagKey } from '../../shared/utils/episodeTag.ts'
import {
  episodeFileState,
  episodeIdentity,
  episodeState,
  groupBySeason,
  qualityBadge,
  queueEpisodeState,
  seasonLabel,
} from '../../shared/utils/episodeView.ts'
import { errorMessage } from '../../shared/utils/text.ts'
import { useEpisodeQueue } from './hooks/useEpisodeQueue.ts'
import { ROW_MISSING } from '../../shared/ui/PanelFiles.tsx'
import type { SeriesEpisode } from '../../shared/types.ts'

export type EpisodePanelFacts =
  | { state: 'empty' }
  | { state: 'missing' }
  | { state: 'ready'; seriesId: number | null }

function pillTone(ep: SeriesEpisode): string {
  const state = episodeFileState(ep.has_file)
  if (state === 'in-library') return ' is-ok'
  if (state === 'missing') return ' is-missing'
  return ''
}

function seasonHeader(episodes: SeriesEpisode[], season: number) {
  const year = episodes.find((ep) => ep.air_date)?.air_date.slice(0, 4)
  const clauses: string[] = []
  const inLibrary = episodes.filter((ep) => ep.has_file === true).length
  const missing = episodes.filter((ep) => ep.has_file === false).length
  if (inLibrary > 0) clauses.push(`${inLibrary} en biblioteca`)
  if (missing > 0) clauses.push(`${missing} falta`)
  return (
    <>
      <span className="sec-season-name">{seasonLabel(season)}</span>
      {year && <span className="sec-season-year">{year}</span>}
      {clauses.length > 0 && <span className="sec-season-counts">· {clauses.join(' · ')}</span>}
    </>
  )
}

function EpisodesList({
  seriesId,
  marked,
  onMark,
}: {
  seriesId: number
  marked: SeriesEpisode | null
  onMark: (ep: SeriesEpisode) => void
}) {
  const [season, setSeason] = useState<number | 'todas'>('todas')
  const query = useQuery({
    queryKey: ['series-episodes', seriesId],
    queryFn: () => fetchSeriesEpisodes(seriesId),
  })
  const queueByEpisode = useEpisodeQueue()
  if (query.isPending) return <p className="sec-tab-note">Cargando episodios…</p>
  if (query.isError) {
    return (
      <div className="wanted-error" role="alert">
        <strong>No se pudieron leer los episodios</strong>
        <span>{errorMessage(query.error)}</span>
      </div>
    )
  }
  // Backend reports arr failures on HTTP 200 with an `error` field.
  if (query.data.error) {
    return (
      <div className="wanted-error" role="alert">
        <strong>No se pudieron leer los episodios</strong>
        <span>{query.data.error}</span>
      </div>
    )
  }
  if (query.data.episodes.length === 0) {
    return <p className="sec-tab-note">Esta serie no tiene episodios</p>
  }

  const episodes = query.data.episodes
  const seasons = [...new Set(episodes.map((ep) => ep.season_number ?? 0))].sort((a, b) => a - b)
  const activeSeason = season !== 'todas' && seasons.includes(season) ? season : 'todas'
  const visible =
    activeSeason === 'todas'
      ? episodes
      : episodes.filter((ep) => (ep.season_number ?? 0) === activeSeason)
  const groups = groupBySeason(visible)
  const markedKey = marked ? episodeIdentity(marked) : null
  const seasonTotal = (value: number) =>
    episodes.filter((ep) => (ep.season_number ?? 0) === value).length

  return (
    <>
      <div className="eseasons" role="group" aria-label="Filtrar por temporada">
        <button
          type="button"
          aria-pressed={activeSeason === 'todas'}
          className={`sec-class-chip${activeSeason === 'todas' ? ' is-active' : ''}`}
          onClick={() => setSeason('todas')}
        >
          Todas ({episodes.length})
        </button>
        {seasons.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={activeSeason === value}
            className={`sec-class-chip${activeSeason === value ? ' is-active' : ''}`}
            onClick={() => setSeason(value)}
          >
            {seasonLabel(value)} ({seasonTotal(value)})
          </button>
        ))}
      </div>

      <div className="sec-table sec-ep-table" role="listbox" aria-label="Episodios">
        {groups.map(({ season: groupSeason, episodes: groupEpisodes }) => (
          <Fragment key={groupSeason}>
            <div className="sec-season-head" role="group" aria-label={seasonLabel(groupSeason)}>
              {seasonHeader(groupEpisodes, groupSeason)}
            </div>
            {groupEpisodes.map((ep) => {
              const key = episodeIdentity(ep)
              const isMarked = key === markedKey
              const badge = qualityBadge(ep.quality)
              const entry = ep.id != null ? queueByEpisode.get(ep.id) : undefined
              const queued = entry ? queueEpisodeState(entry) : null
              return (
                <div
                  key={key}
                  className={`sec-ep-row${isMarked ? ' is-marked' : ''}`}
                  role="option"
                  tabIndex={0}
                  aria-selected={isMarked}
                  onClick={() => onMark(ep)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      onMark(ep)
                    }
                  }}
                >
                  <div className="sec-ep-top">
                    <span className="sec-ep-code">
                      {episodeTagKey(ep.season_number ?? 0, ep.episode_number ?? 0)}
                    </span>
                    <span className="sec-ep-name">{ep.title}</span>
                    <span className={`sec-ep-pill${queued ? ` is-${queued.tone}` : pillTone(ep)}`}>
                      {queued?.label ?? episodeState(ep)}
                    </span>
                  </div>
                  <div className="sec-ep-bot">
                    <span className="sec-ep-date">
                      {ep.air_date ? ep.air_date.slice(0, 10) : '—'}
                    </span>
                    {badge ? (
                      <span className={`sec-q-tag${badge.tone}`}>{badge.label}</span>
                    ) : (
                      <span className="sec-ep-qual">—</span>
                    )}
                    <span className="sec-ep-path" title={ep.path || undefined}>
                      {ep.path || '—'}
                    </span>
                  </div>
                </div>
              )
            })}
          </Fragment>
        ))}
      </div>
    </>
  )
}

export function PanelEpisodes({
  facts,
  marked,
  onMark,
}: {
  facts: EpisodePanelFacts
  marked: SeriesEpisode | null
  onMark: (ep: SeriesEpisode) => void
}) {
  if (facts.state === 'empty') return null
  if (facts.state === 'missing') return <p className="sec-tab-note">{ROW_MISSING}</p>
  if (facts.seriesId == null) {
    return <p className="sec-tab-note">Esta entrada no tiene serie asociada</p>
  }
  return <EpisodesList seriesId={facts.seriesId} marked={marked} onMark={onMark} />
}
