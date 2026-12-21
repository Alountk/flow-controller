# Changelog

Registro de cambios relevantes del proyecto. Formato basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/).

## [Unreleased] — Oleadas 1–5 de auditoría técnica (v1.3.0+)

### Added
- Menú drawer móvil con botón en `Topbar`, backdrop y cierre con `Escape` ([#387](https://github.com/Alountk/flow-controller/pull/387)).
- Navegación lateral agrupada en secciones lógicas (`Resumen`, `Biblioteca`, `Actividad`, `Herramientas`, `Sistema` y `Desarrollo` cuando aplica), ocultando secciones vacías ([#391](https://github.com/Alountk/flow-controller/pull/391)).
- Semántica HTML y accesibilidad en el shell: `<header>` en `Topbar`, `aria-label` en `<aside>`/`<nav>` y `aria-current="page"` en la ruta activa ([#392](https://github.com/Alountk/flow-controller/pull/392)).
- Diálogo accesible `ConfirmDialog` (`useDialog`) sustituyendo `confirm()` nativo en `IndexadoresSection` y `FileManager` ([#393](https://github.com/Alountk/flow-controller/pull/393)).
- Tarjeta *Importaciones bloqueadas* del Dashboard convertida en botón con navegación a `Seguimiento` ([#399](https://github.com/Alountk/flow-controller/pull/399)).
- Proyecto E2E móvil (`mobile-chromium`, `390x844`) y spec `e2e/specs/mobile-nav.spec.ts` verificando apertura/navegación/cierre del drawer y ausencia de scroll horizontal, conectado a CI ([#400](https://github.com/Alountk/flow-controller/pull/400)).
- Índice SQLite `idx_own_grabs_grabbed_at` para acelerar consultas por ventana temporal en `own_grabs` ([#394](https://github.com/Alountk/flow-controller/pull/394)).
- Filtro de resultados del escaneo por palabras normalizadas (separadores `.`, `_`, `-`) y barra de resultados compacta ([#383](https://github.com/Alountk/flow-controller/pull/383)).
- Restablecimiento de contraseña desde `FC_RESET_PASSWORD`, con marcador guardado en `scrypt`, migración desde SHA-256 heredado y `_ready = True` diferido hasta completar el reset ([#384](https://github.com/Alountk/flow-controller/pull/384)).
- Alertas `ntfy` de prioridad alta (`priority=4`, `tags=["warning"]`) para `importBlocked`, `failed` y `downloadFailed` con dedup persistente y tope de 3 intentos (`NOTICE_BLOCKED = "blocked"`), corrigiendo además `notifier.send(..., priority: int | None)` según la API JSON de `ntfy` ([#434](https://github.com/Alountk/flow-controller/pull/434)).

### Changed
- Layout principal actualizado a `100dvh` (con fallback `100vh`), eliminada regla muerta `grid-template-columns: 1fr` y añadidas etiquetas `color-scheme`/`theme-color` light/dark en `index.html` ([#388](https://github.com/Alountk/flow-controller/pull/388)).
- Rejilla del Dashboard migrada a breakpoints mobile-first (`1fr` → `640px` 2 columnas → `900px` 4 columnas) con padding móvil ajustado ([#401](https://github.com/Alountk/flow-controller/pull/401)).
- Reemplazadas las 7 declaraciones `transition: all` por propiedades explícitas, con test de contrato `noTransitionAll.contract.test.ts` ([#395](https://github.com/Alountk/flow-controller/pull/395)).
- `scripts/verify.sh` actualizado con `BASH_SOURCE[0]` y `set -euo pipefail` para ejecutar `npm run lint`, `npm test`, `npm run build` y `pytest -q` sobre `backend/` ([#386](https://github.com/Alountk/flow-controller/pull/386)).
- Reemplazados todos los `SELECT *` de `sqlite_history.py` por proyecciones explícitas de columnas con guard en `tests_history.py` ([#402](https://github.com/Alountk/flow-controller/pull/402)).
- `vite.config.ts` configurado con `manualChunks` (`react-vendor`, `query-vendor`), reduciendo el chunk inicial de entrada de `314.53 kB` a `58.71 kB` ([#397](https://github.com/Alountk/flow-controller/pull/397)).
- Sondeo `/api/actions` restringido a `enabled: authenticated && page === 'seguimiento'` ([#390](https://github.com/Alountk/flow-controller/pull/390)).
- Filtrado y claves de fila de `ActivityTable` estabilizados con `useMemo` y claves derivadas del contenido ([#396](https://github.com/Alountk/flow-controller/pull/396)).
- Refactorizaciones modulares en frontend:
  - `lookupIndexerMovie` movido a `shared/api/mixer.ts` ([#398](https://github.com/Alountk/flow-controller/pull/398)).
  - `shared/types.ts` dividido por dominio bajo `shared/types/` con barrel de re-exportación ([#403](https://github.com/Alountk/flow-controller/pull/403)).
  - `useDashboardData` extraído de `App.tsx` ([#404](https://github.com/Alountk/flow-controller/pull/404)).
  - Formateadores puros extraídos de `MediaMixer.tsx` a `features/mixer/formatters.ts` ([#405](https://github.com/Alountk/flow-controller/pull/405)).
  - `Sections.css` dividido en parciales bajo `pages/sections/` junto con `readCssBundle.ts` ([#406](https://github.com/Alountk/flow-controller/pull/406)).
  - `Settings.css` dividido en parciales bajo `features/settings/styles/` ([#407](https://github.com/Alountk/flow-controller/pull/407)).
  - `ScanFrame`, `FileCard`, `warnValue` y `CompatibilityStrip` extraídos de `MediaMixer.tsx` a `features/mixer/MixerCards.tsx` ([#409](https://github.com/Alountk/flow-controller/pull/409)).
  - Modelo puro de filas, pestañas y filtros extraído de `Seguimiento.tsx` a `features/seguimiento/model.ts` ([#410](https://github.com/Alountk/flow-controller/pull/410)).
  - `TraceDetailPanel` y `DetailRow` extraídos de `Seguimiento.tsx` a `features/seguimiento/TraceDetailPanel.tsx` ([#414](https://github.com/Alountk/flow-controller/pull/414)).
  - `TraceRow`, `CopyRow` y `MixRow` extraídos de `Seguimiento.tsx` a `features/seguimiento/TaskRows.tsx` (`Seguimiento.tsx` pasa de 752 a 377 líneas) ([#416](https://github.com/Alountk/flow-controller/pull/416)).
  - `FilePicker` y `SlotAlternative` extraídos de `MediaMixer.tsx` a `features/mixer/FilePicker.tsx` ([#420](https://github.com/Alountk/flow-controller/pull/420)).
  - Helpers y fetchers puros extraídos de `ReleaseSearchModal.tsx` a `features/release-search/helpers.ts` con tests unitarios en `helpers.test.ts` ([#421](https://github.com/Alountk/flow-controller/pull/421)).
  - `subtitleRowState`, `SEARCHABLE_STATUSES` y `audioKey` extraídos de `MediaMixer.tsx` a `features/mixer/trackHelpers.ts` con tests unitarios en `trackHelpers.test.ts` ([#425](https://github.com/Alountk/flow-controller/pull/425)).
  - `ReleaseFiltersBar` extraído de `ReleaseSearchModal.tsx` a `features/release-search/ReleaseFiltersBar.tsx` ([#426](https://github.com/Alountk/flow-controller/pull/426)).
  - `indexersHelpers.ts` extraído de `IndexadoresSection.tsx` (991 → 888 líneas) con tests unitarios ([#429](https://github.com/Alountk/flow-controller/pull/429)).
  - `SeriesEpisodesPanel.tsx` extraído de `Series.tsx` (978 → 783 líneas) ([#430](https://github.com/Alountk/flow-controller/pull/430)).
  - `CalidadMovies.tsx` extraído de `Peliculas.tsx` (897 → 627 líneas), reutilizando `fetchRoutingFolders`/`inFolder`/`errorMessage` y reduciendo el chunk `Peliculas` de `25.39 kB` a `25.02 kB` ([#431](https://github.com/Alountk/flow-controller/pull/431)).
  - `SettingsWidgets.tsx` (`Section`, `LogsSection`, `ServiceProbeButton`, `NotificationTestButton`) extraído de `Settings.tsx` (912 → 706 líneas) ([#432](https://github.com/Alountk/flow-controller/pull/432)).
- `arr_movie_meta.py` extraído de `backend/infrastructure/arr_client.py` (1.932 → 1.733 líneas) ([#428](https://github.com/Alountk/flow-controller/pull/428)).
- Refactorizaciones modulares en `backend/infrastructure/sqlite_history.py` (1.603 → 825 líneas) con inyección explícita de `(conn, lock)` — todos los repositorios SQLite viven ya en módulos `history_*.py`:
  - `history_indexers.py` ([#408](https://github.com/Alountk/flow-controller/pull/408)).
  - `history_own_grabs.py` ([#411](https://github.com/Alountk/flow-controller/pull/411)).
  - `history_movie_classes.py` ([#412](https://github.com/Alountk/flow-controller/pull/412)).
  - `history_auto_copy.py` ([#413](https://github.com/Alountk/flow-controller/pull/413)).
  - `history_operations.py` ([#417](https://github.com/Alountk/flow-controller/pull/417)).
  - `history_probes.py` ([#418](https://github.com/Alountk/flow-controller/pull/418)).
  - `history_renames.py` ([#419](https://github.com/Alountk/flow-controller/pull/419)).
  - `history_amule_downloads.py` ([#423](https://github.com/Alountk/flow-controller/pull/423)).
  - `history_acks_notices.py` ([#424](https://github.com/Alountk/flow-controller/pull/424)).
- Documentación sincronizada (`README.md`, `ROADMAP.md`, `CHANGELOG.md`) ([#415](https://github.com/Alountk/flow-controller/pull/415), [#422](https://github.com/Alountk/flow-controller/pull/422), [#427](https://github.com/Alountk/flow-controller/pull/427)).

### Fixed
- `Topbar` usa el timestamp real `dataUpdatedAt` de React Query y `ActivityTable` usa `activityData?.updated_at ?? null` con estado `Sin sincronizar` en lugar de `Date.now()` ([#389](https://github.com/Alountk/flow-controller/pull/389)).
- Timeout de carga en frío ampliado a `5000ms` en `seguimientoJump.test.tsx` para evitar fallos intermitentes al importar `MediaMixer` en CI ([#421](https://github.com/Alountk/flow-controller/pull/421)).

## [1.3.0] — Previo a la auditoría técnica
- Búsqueda unificada por título principal y español en todas las fuentes de releases ([#385](https://github.com/Alountk/flow-controller/pull/385)).
- Coincidencias de escaneo mejoradas y lista manual enlazada a su carpeta ([#382](https://github.com/Alountk/flow-controller/pull/382)).
- Historial completo de arquitectura hexagonal, aMule EC directo, cliente qBittorrent nativo, análisis ffprobe masivo, umbral de calidad y vista Seguimiento unificada (ver `BACKLOG.md`, `ROADMAP.md` y `odd/tasks/`).
