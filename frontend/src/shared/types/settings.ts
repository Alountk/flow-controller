/* ---- Config / Developer ---- */

export interface ConfigResponse {
  developer: boolean
  /** Whether the backend requires an API key. The key itself is never sent. */
  auth_required: boolean
  /** False when the stored service credentials could not be decrypted. */
  encryption_ok?: boolean
  /** Why they could not be decrypted, ready to show. */
  encryption_error?: string
}

export interface Settings {
  services: {
    radarr: { url: string; api_key: string }
    sonarr: { url: string; api_key: string }
    /** aMule 3.x REST daemon (amule-32 T2): no api_key — password auth. */
    amuleapi: { url: string; port: string; password: string }
    /** Native qBittorrent (qbit-nativo S3): no api_key — login/password auth. */
    qbit: { url: string; user: string; password: string }
    /** Clave de OpenSubtitles (mixer-redesign S6): Configuración → Servicios. */
    opensubtitles: { api_key: string }
  }
  security: { api_key: string; safe_mode: boolean }
  developer: boolean
  paths: {
    download_amule: string
    download_torrent: string
    allowed_roots: string[]
    // Folders a release is routed to when nobody picked one by hand.
    // Optional because a settings file written before this feature simply
    // does not have the keys — absent and "" mean the same thing: no routing.
    path_4k?: string
    path_3d?: string
  }
  intervals: {
    check: number
    max_retries: number
    retry_delay: number
    request_timeout: number
    import_timeout: number
  }
  tracing: { limit: number }
  /** Mirrors `DEFAULTS["retention"]` in backend/settings.py. Read live through
   *  `config.rebuild()`, so a change needs no restart. */
  retention: { amule_days: number }
  /** Mirrors `DEFAULTS["quality"]` («umbral-calidad» S2): the minimum
   *  acceptable class and an optional manual width (0 = use the class). */
  quality: { min_class: string; min_width: number }
  /** Avisos por ntfy (C-01, S1). `token` llega enmascarado del backend
   *  (`****` + cola) y se devuelve tal cual si no se toca. */
  notifications: { ntfy: { url: string; topic: string; token: string; enabled: boolean } }
  server: { port: number }
}

export interface SaveSettingsResponse {
  ok: boolean
  restart_required: string[]
}

/** Whether a design made the cut, and why or why not. */
export type PrototypeStatus = 'selected' | 'discarded' | 'candidate' | 'unlisted'

export interface PrototypeFile {
  name: string
  file: string
  /** Grouping key: `setup`, `landing`, `peliculas`, `series`, `otros`. */
  section: string
  status: PrototypeStatus
  /** True only where the manifest says so — never inferred from status. */
  recommend: boolean
  /** For a discarded design, WHY it was discarded. Empty otherwise. */
  note: string
}

