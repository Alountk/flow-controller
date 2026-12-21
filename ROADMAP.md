# Flow Controller — Roadmap

Control del flujo de descargas **Radarr → aMule (EC) / qBittorrent → Sonarr**, con detección
visual de dónde se corta el flujo y acciones directas de remediación.

> Para el historial detallado de cambios entregados, ver [`CHANGELOG.md`](CHANGELOG.md).
> Para el backlog vivo de bugs/features de producto, ver [`BACKLOG.md`](BACKLOG.md).

## Estado actual

- [x] **Fase 0 — Estabilizar base**
  - Frontend en React 19 + TypeScript + Vite 7 + TanStack Query
  - Backend async con arquitectura por capas (`domain`, `application`, `infrastructure`, `interfaces`)
  - Sincronización en tiempo real mediante SSE con fallback de polling
  - Tests estáticos y de contrato (`pyflakes`, `vulture`, arquitectura, CSS, E2E)
- [x] **Fase 1 — MVP visual y trazabilidad**
  - Dashboard de estado de servicios, incidencias y actividad reciente
  - Vista unificada `Seguimiento.tsx` (trazas de descargas, cola de copias y tareas de mixer)
  - Panel de detalle `TraceDetailPanel` sin reflujo de la lista
- [x] **Fase 2 — Operación y seguridad**
  - Autenticación con sesión `HttpOnly` (`scrypt` en `config/auth.db`) + API key opcional para scripts
  - Rate limiting por IP (`FORWARDED_ALLOW_IPS` para reverse proxy)
  - Watchdog automático de aMule vía `docker-socket-proxy` (fail-closed)
- [x] **Fase 3 — Calidad y mantenimiento de biblioteca**
  - **ffprobe masivo** en la vista de ficheros de películas (sondas persistidas en SQLite, «Analizar biblioteca», chip de calidad desde datos medidos; ver `odd/tasks/ffprobe-masivo.md`).
  - **Lista de upgrades de calidad** con umbral configurable en Ajustes (`odd/tasks/umbral-calidad.md`).
  - Sección **Renombrar** y **Duplicados** con selección explícita.
- [x] **Fase 4 — Responsive, accesibilidad y E2E**
  - Drawer móvil funcional (`390x844`) con backdrop y cierre con `Escape`
  - Breakpoints mobile-first en Dashboard y `100dvh` con `theme-color` light/dark
  - Shell accesible (`<header>`, `<nav aria-label>`, `aria-current="page"`, `ConfirmDialog`)
  - E2E con Playwright en dos fases (desktop + proyecto móvil `mobile-chromium` en CI)
  - `manualChunks` en Vite (`react-vendor`, `query-vendor`) y `scripts/verify.sh` alineado con CI

## Oleadas de refactorización técnica

### Oleada 1 (completada — PRs #386–#408)
- [x] `scripts/verify.sh` con lint, Vitest, build y pytest
- [x] Drawer móvil, `100dvh`, `theme-color`, breakpoints mobile-first en Dashboard y E2E móvil
- [x] Sidebar agrupado, semántica ARIA, `ConfirmDialog`, tarjeta *Importaciones bloqueadas* accionable y `transition: all` eliminado
- [x] Timestamps reales de React Query, gating de `/api/actions`, `useMemo` + claves estables en `ActivityTable`
- [x] `idx_own_grabs_grabbed_at`, proyecciones explícitas en SQLite y `manualChunks` en Vite
- [x] Splits de `shared/types.ts`, `useDashboardData.ts`, `features/mixer/formatters.ts`, `Sections.css`, `Settings.css` y `history_indexers.py`

### Oleada 2 (completada — PRs #409–#414)
- [x] `features/mixer/MixerCards.tsx` (`ScanFrame`, `FileCard`, `warnValue`, `CompatibilityStrip`)
- [x] `features/seguimiento/model.ts` (modelo puro de filas, pestañas y filtros + tests unitarios)
- [x] `features/seguimiento/TraceDetailPanel.tsx` (`TraceDetailPanel` + `DetailRow`)
- [x] Repositorios extraídos de `sqlite_history.py` con `(conn, lock)` inyectados: `history_own_grabs.py`, `history_movie_classes.py`, `history_auto_copy.py`

### Oleada 3 (completada — PRs #415–#421)
- [x] Sincronizar `README.md`, `CHANGELOG.md` y `ROADMAP.md` (#415)
- [x] Extraer filas (`TraceRow`, `CopyRow`, `MixRow`) de `Seguimiento.tsx` a `features/seguimiento/TaskRows.tsx` (#416) — `Seguimiento.tsx` baja a 377 líneas
- [x] Extraer `history_operations.py` desde `sqlite_history.py` (#417)
- [x] Extraer `history_probes.py` desde `sqlite_history.py` (#418)
- [x] Extraer `history_renames.py` desde `sqlite_history.py` (#419)
- [x] Extraer `FilePicker.tsx` desde `MediaMixer.tsx` (#420)
- [x] Extraer `features/release-search/helpers.ts` + `helpers.test.ts` desde `ReleaseSearchModal.tsx` y estabilizar timeout de `seguimientoJump.test.tsx` (#421)

### Oleada 4 y PRs pendientes (completada — PRs #383, #384, #422–#426)
- [x] `fix(scan)`: filtrado por palabras a través de separadores y barra de resultados compacta (#383)
- [x] `feat(auth)`: reset de contraseña vía `FC_RESET_PASSWORD` con marcador `scrypt` y `_ready` diferido (#384)
- [x] Documentación de oleada 3 sincronizada (#422)
- [x] Extraer `history_amule_downloads.py` (#423) y `history_acks_notices.py` (#424) — todos los repositorios SQLite viven ya en `history_*.py` (`sqlite_history.py` baja a 825 líneas)
- [x] Extraer `features/mixer/trackHelpers.ts` + `trackHelpers.test.ts` (#425) — `MediaMixer.tsx` baja a 1.035 líneas
- [x] Extraer `features/release-search/ReleaseFiltersBar.tsx` (#426) — `ReleaseSearchModal.tsx` baja a 1.213 líneas

### Oleada 5 (completada — PRs #427–#432)
- [x] Documentación de oleada 4 sincronizada (#427)
- [x] Extraer helpers puros de metadatos de película a `arr_movie_meta.py` desde `arr_client.py` (#428) — `1.932 → 1.733` líneas
- [x] Extraer `indexersHelpers.ts` + `indexersHelpers.test.ts` desde `IndexadoresSection.tsx` (#429) — `991 → 888` líneas
- [x] Extraer `SeriesEpisodesPanel.tsx` desde `Series.tsx` (#430) — `978 → 783` líneas
- [x] Extraer `CalidadMovies.tsx` desde `Peliculas.tsx` (#431) — `897 → 627` líneas, chunk `25.39 → 25.02 kB`
- [x] Extraer `SettingsWidgets.tsx` (`Section`, `LogsSection`, botones de prueba) desde `Settings.tsx` (#432) — `912 → 706` líneas

## Próximas fases de producto

- [x] **Notificaciones (`ntfy`)** para descargas terminadas, importadas, `importBlocked` y descargas con error (`failed` / `downloadFailed`, prioridad alta y dedup persistente en `download_notices`; #434)
- [ ] **Métricas históricas** (uptime, latencia por servicio, tasa de éxito de imports)

## Trazabilidad del flujo

El endpoint `/api/trace` correlaciona, por cada descarga, los tres saltos del flujo usando `downloadId` de *arr y el `hash` del cliente:

| Fase | Fuente | Campos |
|------|--------|--------|
| Grab | `*/api/v3/history?eventType=1` | `sourceTitle`, `indexer`, `downloadId` |
| Descarga | aMule (EC directo) / qBittorrent nativo | `state`, `progress`, `category`, `save_path` |
| Import | `*/api/v3/queue` | `trackedDownloadState`, `outputPath`, mensajes |

Cada traza se clasifica en una etapa (`downloading`, `downloaded`, `import_blocked`, `importing`, `sent`, `failed`) y marca si la **categoría** coincide con la esperada (`radarr` / `tv-sonarr`). La UI (`Seguimiento.tsx`) unifica trazas, copias propias y tareas del mixer bajo pestañas de estado con detalle superpuesto en `TraceDetailPanel.tsx`.
