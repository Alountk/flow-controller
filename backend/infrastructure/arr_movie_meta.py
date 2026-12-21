"""Pure Radarr movie-item metadata and disk-presence helpers."""

import os

from domain.media_info import compose, language_token
from domain.naming import MEDIA_EXTENSIONS
from domain.resolution import from_dimensions, parse_dimensions


def movie_quality(movie: dict) -> str:
    movie_file = movie.get("movieFile")
    if not isinstance(movie_file, dict):
        return ""
    quality = movie_file.get("quality")
    if not isinstance(quality, dict):
        return ""
    inner = quality.get("quality")
    if not isinstance(inner, dict):
        return ""
    name = inner.get("name")
    return name if isinstance(name, str) else ""


def movie_file_name(movie: dict) -> str:
    movie_file = movie.get("movieFile")
    if not isinstance(movie_file, dict):
        return ""
    relative_path = movie_file.get("relativePath")
    return relative_path if isinstance(relative_path, str) else ""


def movie_resolution(movie: dict) -> str:
    movie_file = movie.get("movieFile")
    if not isinstance(movie_file, dict):
        return ""
    info = movie_file.get("mediaInfo")
    if not isinstance(info, dict):
        return ""
    width, height = parse_dimensions(info.get("resolution") or "")
    return from_dimensions(width, height)


def movie_media_info(movie: dict) -> dict:
    movie_file = movie.get("movieFile")
    if not isinstance(movie_file, dict):
        return {}
    info = movie_file.get("mediaInfo")
    if not isinstance(info, dict):
        return {}

    channels = info.get("audioChannels")
    facts = {
        "video_codec": info.get("videoCodec") or "",
        "video_bit_depth": str(info.get("videoBitDepth") or ""),
        "video_dynamic_range": info.get("videoDynamicRange") or "",
        "video_dynamic_range_type": info.get("videoDynamicRangeType") or "",
        "audio_codec": info.get("audioCodec") or "",
        "audio_channels": str(channels) if channels not in (None, "") else "",
        "audio_languages": language_token(
            info.get("audioLanguages") or "", skip_english_only=True
        ),
        "subtitle_languages": language_token(info.get("subtitles") or ""),
        "release_group": movie_file.get("releaseGroup") or "",
    }
    return compose({k: v for k, v in facts.items() if v})


def movie_languages(movie: dict) -> list[str]:
    movie_file = movie.get("movieFile")
    if not isinstance(movie_file, dict):
        return []
    languages = movie_file.get("languages")
    if not isinstance(languages, list):
        return []
    names = []
    for entry in languages:
        if not isinstance(entry, dict):
            continue
        name = entry.get("name")
        if isinstance(name, str) and name:
            names.append(name)
    return names


def folder_has_video(path: str) -> bool:
    try:
        with os.scandir(path) as entries:
            for entry in entries:
                if entry.is_file() and os.path.splitext(entry.name)[1].lower() in MEDIA_EXTENSIONS:
                    return True
    except OSError:
        return False
    return False


def movie_identity(m: dict) -> dict:
    # Omit missing/zero tmdb_id so unrelated titles never group under 0.
    out: dict = {}
    tmdb_id = m.get("tmdbId")
    if isinstance(tmdb_id, int) and not isinstance(tmdb_id, bool) and tmdb_id > 0:
        out["tmdb_id"] = tmdb_id
    titles: list[str] = []
    main = m.get("title")
    if isinstance(main, str) and main.strip():
        titles.append(main)
    for entry in m.get("alternateTitles") or []:
        if not isinstance(entry, dict):
            continue
        title = entry.get("title")
        if isinstance(title, str) and title.strip() and title not in titles:
            titles.append(title)
    if titles:
        out["titles"] = titles
    return out


def movie_enrichment(m: dict) -> dict:
    out: dict = {}
    imdb = m.get("imdbId")
    if isinstance(imdb, str) and imdb:
        out["imdb_id"] = imdb
    runtime = m.get("runtime")
    if isinstance(runtime, int) and not isinstance(runtime, bool):
        out["runtime"] = runtime
    size = m.get("sizeOnDisk")
    if isinstance(size, (int, float)) and not isinstance(size, bool):
        out["size_on_disk"] = int(size)
    directors = m.get("directors")
    if isinstance(directors, list):
        clean = [d for d in directors if isinstance(d, str) and d.strip()]
        if clean:
            out["directors"] = clean
    return out
