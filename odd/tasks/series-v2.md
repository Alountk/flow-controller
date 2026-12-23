# Series V2 — page layout like Películas V2
Branch `feat/series-v2` · delivery: ask-on-risk · tests: `pnpm -C frontend test` (vitest)

## Specs
- **S1** — `/series` shows a full-width list like Películas V2 ("podrias coger el diseño que tenemos de peliculas [...] con la seccion de series? recuerda los flows de esa seccion son algo diferentes a peliculas"): counter, search, rows with poster, season/episode progress and path.
- **S2** — Filter chips replace the sub-tabs: all, with missing episodes, 4K, 3D, in library (folder-derived; keeps the old Calidad classes reachable). Estrenos has its own page.
- **S3** — Opening a series replaces the list with the detail; tabs "Episodios", "Releases", "Archivos", "Historial"; lands on Episodios; closing restores the list state.
- **S4** — Episodios pills also carry the queue state ("Descargando", "Colocado", blocked), as the old tree did.
- **S5** — No invented data and no buttons without a backend. V1 split stays behind the default prop, as in Películas.

## Tasks
- T1 · S4 · inline · queue states in `PanelEpisodes` · done (RED 1 fail → GREEN 21/21)
- T2 · S1,S2,S5 · inline · `SeriesV2List` · done (4/4; tests written with the component)
- T3 · S3 · inline · page mode in `Series` and route · done (vitest 1241/1241, build, lint)

## Log
- L1 (2026-12-23) "dale" — approving: build `SeriesV2` directly in React copying the Películas V2 pattern, skipping the Stitch mock.
