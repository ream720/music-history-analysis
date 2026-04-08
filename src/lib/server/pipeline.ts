import { mkdtemp, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";

import Database from "better-sqlite3";

import type {
  ActiveDatasetPointer,
  ArtistsExploreRow,
  DatasetStateResponse,
  DatasetSummary,
  DiscoveryCard,
  DiscoveryResponse,
  EnrichedGenreResult,
  EraProfile,
  ErasResponse,
  ExploreResponse,
  GenresExploreRow,
  ImportFileDescriptor,
  ImportManifest,
  TracksExploreRow,
} from "@/lib/types";
import { enrichGenresForArtists } from "@/lib/server/genre-enrichment";
import { ObjectStore, getObjectStore } from "@/lib/server/object-store";
import {
  RawSpotifyRowSchema,
  detectSourceKindFromFileName,
  normalizeSpotifyRow,
} from "@/lib/server/spotify-schema";
import {
  activeDatasetPath,
  artistsExplorePath,
  datasetSummaryPath,
  derivedDatasetPrefix,
  discoveryArtistsPath,
  discoveryGenresPath,
  discoveryTracksPath,
  erasSummaryPath,
  genresExplorePath,
  importManifestPath,
  rawImportFilePath,
  rawImportPrefix,
  sqliteArtifactPath,
  tracksExplorePath,
} from "@/lib/server/storage-paths";

const MEANINGFUL_PLAY_MS = Number.isFinite(Number(process.env.MEANINGFUL_PLAY_MS))
  ? Number(process.env.MEANINGFUL_PLAY_MS)
  : 30000;
const MAX_GENRE_LOOKUPS = Number.isFinite(Number(process.env.MAX_GENRE_LOOKUPS))
  ? Number(process.env.MAX_GENRE_LOOKUPS)
  : 600;

type ExploreEntity = "tracks" | "artists" | "genres";

interface FinalizeResult {
  datasetId: string;
  summary: DatasetSummary;
}

interface SqlNumberRow {
  value: number;
}

function generateImportId(): string {
  return `imp_${Date.now()}_${randomUUID().slice(0, 8)}`;
}

function generateDatasetId(): string {
  return `ds_${Date.now()}_${randomUUID().slice(0, 8)}`;
}

function daysSince(isoDate: string): number {
  const ts = new Date(isoDate).getTime();
  if (Number.isNaN(ts)) {
    return 0;
  }

  return Math.max(0, Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000)));
}

function safeNumber(value: number | null | undefined): number {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return 0;
  }

  return value;
}

function toHours(ms: number): number {
  return Math.round((ms / 3_600_000) * 100) / 100;
}

function buildCreateTableStatements(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      ts TEXT NOT NULL,
      ts_unix INTEGER NOT NULL,
      year INTEGER NOT NULL,
      month INTEGER NOT NULL,
      day INTEGER NOT NULL,
      content_kind TEXT NOT NULL,
      ms_played INTEGER NOT NULL,
      platform TEXT,
      conn_country TEXT,
      reason_start TEXT,
      reason_end TEXT,
      shuffle INTEGER NOT NULL,
      skipped INTEGER NOT NULL,
      offline INTEGER NOT NULL,
      incognito_mode INTEGER NOT NULL,
      track_uri TEXT,
      track_name TEXT,
      artist_name TEXT,
      album_name TEXT,
      episode_name TEXT,
      episode_show_name TEXT,
      episode_uri TEXT,
      audiobook_title TEXT,
      audiobook_uri TEXT,
      audiobook_chapter_title TEXT,
      audiobook_chapter_uri TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_events_content_kind ON events(content_kind);
    CREATE INDEX IF NOT EXISTS idx_events_track_uri ON events(track_uri);
    CREATE INDEX IF NOT EXISTS idx_events_artist_name ON events(artist_name);
    CREATE INDEX IF NOT EXISTS idx_events_ts_unix ON events(ts_unix);

    CREATE TABLE IF NOT EXISTS tracks (
      track_uri TEXT PRIMARY KEY,
      track_name TEXT NOT NULL,
      album_name TEXT,
      total_ms INTEGER NOT NULL,
      play_count INTEGER NOT NULL,
      meaningful_play_count INTEGER NOT NULL,
      first_played TEXT NOT NULL,
      last_played TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS track_artists (
      track_uri TEXT NOT NULL,
      artist_name TEXT NOT NULL,
      PRIMARY KEY(track_uri, artist_name)
    );

    CREATE TABLE IF NOT EXISTS artists (
      artist_name TEXT PRIMARY KEY,
      total_ms INTEGER NOT NULL,
      play_count INTEGER NOT NULL,
      meaningful_play_count INTEGER NOT NULL,
      first_played TEXT NOT NULL,
      last_played TEXT NOT NULL,
      genre_primary TEXT NOT NULL DEFAULT 'Unknown',
      genres_json TEXT NOT NULL DEFAULT '["Unknown"]'
    );

    CREATE TABLE IF NOT EXISTS artist_genres (
      artist_name TEXT NOT NULL,
      genre_name TEXT NOT NULL,
      source TEXT NOT NULL,
      confidence REAL NOT NULL,
      PRIMARY KEY(artist_name, genre_name)
    );

    CREATE TABLE IF NOT EXISTS genres (
      genre_name TEXT PRIMARY KEY,
      total_ms INTEGER NOT NULL,
      play_count INTEGER NOT NULL,
      recent_90d_ms INTEGER NOT NULL,
      prior_ms INTEGER NOT NULL,
      dominant_era TEXT NOT NULL
    );
  `);
}

function aggregateTrackAndArtistTables(db: Database.Database): void {
  db.prepare("DELETE FROM tracks").run();
  db.prepare("DELETE FROM track_artists").run();
  db.prepare("DELETE FROM artists").run();

  db.prepare(
    `
      INSERT INTO tracks (
        track_uri,
        track_name,
        album_name,
        total_ms,
        play_count,
        meaningful_play_count,
        first_played,
        last_played
      )
      SELECT
        track_uri,
        COALESCE(MAX(track_name), 'Unknown Track') AS track_name,
        MAX(album_name) AS album_name,
        SUM(ms_played) AS total_ms,
        COUNT(*) AS play_count,
        SUM(CASE WHEN ms_played >= ? THEN 1 ELSE 0 END) AS meaningful_play_count,
        MIN(ts) AS first_played,
        MAX(ts) AS last_played
      FROM events
      WHERE content_kind IN ('track', 'video')
        AND track_uri IS NOT NULL
      GROUP BY track_uri
    `,
  ).run(MEANINGFUL_PLAY_MS);

  db.exec(`
    INSERT INTO track_artists (track_uri, artist_name)
    SELECT DISTINCT track_uri, artist_name
    FROM events
    WHERE content_kind IN ('track', 'video')
      AND track_uri IS NOT NULL
      AND artist_name IS NOT NULL;
  `);

  db.prepare(
    `
      INSERT INTO artists (
        artist_name,
        total_ms,
        play_count,
        meaningful_play_count,
        first_played,
        last_played
      )
      SELECT
        artist_name,
        SUM(ms_played) AS total_ms,
        COUNT(*) AS play_count,
        SUM(CASE WHEN ms_played >= ? THEN 1 ELSE 0 END) AS meaningful_play_count,
        MIN(ts) AS first_played,
        MAX(ts) AS last_played
      FROM events
      WHERE content_kind IN ('track', 'video')
        AND artist_name IS NOT NULL
      GROUP BY artist_name
    `,
  ).run(MEANINGFUL_PLAY_MS);
}

function upsertArtistGenres(
  db: Database.Database,
  artistName: string,
  enriched: EnrichedGenreResult,
): void {
  const genres = enriched.genres.length > 0 ? enriched.genres : ["Unknown"];

  db.prepare(`
    UPDATE artists
    SET genre_primary = ?, genres_json = ?
    WHERE artist_name = ?
  `).run(genres[0], JSON.stringify(genres), artistName);

  for (const genreName of genres) {
    db.prepare(
      `
      INSERT OR REPLACE INTO artist_genres (artist_name, genre_name, source, confidence)
      VALUES (?, ?, ?, ?)
    `,
    ).run(artistName, genreName, enriched.source, enriched.confidence);
  }
}

function buildGenreTable(db: Database.Database): void {
  db.prepare("DELETE FROM genres").run();

  const recentCutoff = Math.floor(Date.now() / 1000) - 90 * 24 * 60 * 60;

  const baseRows = db
    .prepare<
      [number, number],
      {
        genre_name: string;
        total_ms: number;
        play_count: number;
        recent_90d_ms: number;
        prior_ms: number;
      }
    >(
      `
      SELECT
        ag.genre_name AS genre_name,
        SUM(e.ms_played) AS total_ms,
        COUNT(*) AS play_count,
        SUM(CASE WHEN e.ts_unix >= ? THEN e.ms_played ELSE 0 END) AS recent_90d_ms,
        SUM(CASE WHEN e.ts_unix < ? THEN e.ms_played ELSE 0 END) AS prior_ms
      FROM events e
      JOIN artist_genres ag ON ag.artist_name = e.artist_name
      WHERE e.content_kind IN ('track', 'video')
      GROUP BY ag.genre_name
    `,
    )
    .all(recentCutoff, recentCutoff);

  const dominantEraRows = db
    .prepare<
      [],
      {
        genre_name: string;
        year: number;
        total_ms: number;
      }
    >(
      `
      SELECT
        ag.genre_name AS genre_name,
        e.year AS year,
        SUM(e.ms_played) AS total_ms
      FROM events e
      JOIN artist_genres ag ON ag.artist_name = e.artist_name
      WHERE e.content_kind IN ('track', 'video')
      GROUP BY ag.genre_name, e.year
      ORDER BY ag.genre_name ASC, total_ms DESC
    `,
    )
    .all();

  const dominantEraByGenre = new Map<string, string>();
  for (const row of dominantEraRows) {
    if (!dominantEraByGenre.has(row.genre_name)) {
      dominantEraByGenre.set(row.genre_name, String(row.year));
    }
  }

  const insertGenre = db.prepare(
    `
      INSERT OR REPLACE INTO genres (
        genre_name,
        total_ms,
        play_count,
        recent_90d_ms,
        prior_ms,
        dominant_era
      ) VALUES (?, ?, ?, ?, ?, ?)
    `,
  );

  for (const row of baseRows) {
    insertGenre.run(
      row.genre_name,
      safeNumber(row.total_ms),
      safeNumber(row.play_count),
      safeNumber(row.recent_90d_ms),
      safeNumber(row.prior_ms),
      dominantEraByGenre.get(row.genre_name) ?? "Unknown",
    );
  }
}

function buildTracksExploreRows(
  db: Database.Database,
  genresByArtist: Map<string, string[]>,
): TracksExploreRow[] {
  const rows = db
    .prepare<
      [],
      {
        track_uri: string;
        track_name: string;
        album_name: string | null;
        total_ms: number;
        play_count: number;
        meaningful_play_count: number;
        first_played: string;
        last_played: string;
        artist_name: string | null;
      }
    >(
      `
      SELECT
        t.track_uri,
        t.track_name,
        t.album_name,
        t.total_ms,
        t.play_count,
        t.meaningful_play_count,
        t.first_played,
        t.last_played,
        MIN(ta.artist_name) AS artist_name
      FROM tracks t
      LEFT JOIN track_artists ta ON ta.track_uri = t.track_uri
      GROUP BY t.track_uri
      ORDER BY t.total_ms DESC
    `,
    )
    .all();

  return rows.map((row) => {
    const artistName = row.artist_name ?? "Unknown Artist";

    return {
      trackUri: row.track_uri,
      trackName: row.track_name,
      artistName,
      albumName: row.album_name ?? "Unknown Album",
      totalMs: safeNumber(row.total_ms),
      playCount: safeNumber(row.play_count),
      meaningfulPlayCount: safeNumber(row.meaningful_play_count),
      firstPlayed: row.first_played,
      lastPlayed: row.last_played,
      genres: genresByArtist.get(artistName) ?? ["Unknown"],
    };
  });
}

function buildArtistsExploreRows(db: Database.Database): ArtistsExploreRow[] {
  const topTracksByArtist = db
    .prepare<
      [],
      {
        artist_name: string;
        track_name: string;
        total_ms: number;
      }
    >(
      `
      SELECT
        e.artist_name AS artist_name,
        COALESCE(e.track_name, 'Unknown Track') AS track_name,
        SUM(e.ms_played) AS total_ms
      FROM events e
      WHERE e.content_kind IN ('track', 'video')
        AND e.artist_name IS NOT NULL
      GROUP BY e.artist_name, e.track_name
      ORDER BY e.artist_name ASC, total_ms DESC
    `,
    )
    .all();

  const topTrackNames = new Map<string, string[]>();
  for (const row of topTracksByArtist) {
    const list = topTrackNames.get(row.artist_name) ?? [];
    if (list.length < 5) {
      list.push(row.track_name);
      topTrackNames.set(row.artist_name, list);
    }
  }

  const artists = db
    .prepare<
      [],
      {
        artist_name: string;
        total_ms: number;
        play_count: number;
        meaningful_play_count: number;
        first_played: string;
        last_played: string;
        genres_json: string;
      }
    >(
      `
      SELECT
        artist_name,
        total_ms,
        play_count,
        meaningful_play_count,
        first_played,
        last_played,
        genres_json
      FROM artists
      ORDER BY total_ms DESC
    `,
    )
    .all();

  return artists.map((row) => ({
    artistName: row.artist_name,
    totalMs: safeNumber(row.total_ms),
    playCount: safeNumber(row.play_count),
    meaningfulPlayCount: safeNumber(row.meaningful_play_count),
    firstPlayed: row.first_played,
    lastPlayed: row.last_played,
    genres: JSON.parse(row.genres_json) as string[],
    topTrackNames: topTrackNames.get(row.artist_name) ?? [],
  }));
}

function buildGenresExploreRows(db: Database.Database): GenresExploreRow[] {
  const topArtistsByGenre = db
    .prepare<
      [],
      {
        genre_name: string;
        artist_name: string;
        total_ms: number;
      }
    >(
      `
      SELECT
        ag.genre_name AS genre_name,
        ag.artist_name AS artist_name,
        SUM(e.ms_played) AS total_ms
      FROM artist_genres ag
      JOIN events e ON e.artist_name = ag.artist_name
      WHERE e.content_kind IN ('track', 'video')
      GROUP BY ag.genre_name, ag.artist_name
      ORDER BY ag.genre_name ASC, total_ms DESC
    `,
    )
    .all();

  const topTracksByGenre = db
    .prepare<
      [],
      {
        genre_name: string;
        track_name: string;
        total_ms: number;
      }
    >(
      `
      SELECT
        ag.genre_name AS genre_name,
        COALESCE(e.track_name, 'Unknown Track') AS track_name,
        SUM(e.ms_played) AS total_ms
      FROM artist_genres ag
      JOIN events e ON e.artist_name = ag.artist_name
      WHERE e.content_kind IN ('track', 'video')
      GROUP BY ag.genre_name, e.track_name
      ORDER BY ag.genre_name ASC, total_ms DESC
    `,
    )
    .all();

  const topArtistNames = new Map<string, string[]>();
  for (const row of topArtistsByGenre) {
    const list = topArtistNames.get(row.genre_name) ?? [];
    if (list.length < 5) {
      list.push(row.artist_name);
      topArtistNames.set(row.genre_name, list);
    }
  }

  const topTrackNames = new Map<string, string[]>();
  for (const row of topTracksByGenre) {
    const list = topTrackNames.get(row.genre_name) ?? [];
    if (list.length < 5) {
      list.push(row.track_name);
      topTrackNames.set(row.genre_name, list);
    }
  }

  const genres = db
    .prepare<
      [],
      {
        genre_name: string;
        total_ms: number;
        play_count: number;
        recent_90d_ms: number;
        prior_ms: number;
        dominant_era: string;
      }
    >(
      `
      SELECT
        genre_name,
        total_ms,
        play_count,
        recent_90d_ms,
        prior_ms,
        dominant_era
      FROM genres
      ORDER BY total_ms DESC
    `,
    )
    .all();

  return genres.map((row) => ({
    genreName: row.genre_name,
    totalMs: safeNumber(row.total_ms),
    playCount: safeNumber(row.play_count),
    recent90dMs: safeNumber(row.recent_90d_ms),
    priorMs: safeNumber(row.prior_ms),
    dominantEra: row.dominant_era,
    topArtistNames: topArtistNames.get(row.genre_name) ?? [],
    topTrackNames: topTrackNames.get(row.genre_name) ?? [],
  }));
}

function generateTrackDiscoveryCards(tracks: TracksExploreRow[]): DiscoveryCard[] {
  const candidates = tracks.map((track) => {
    const gapDays = daysSince(track.lastPlayed);
    const firstTs = new Date(track.firstPlayed).getTime();
    const lastTs = new Date(track.lastPlayed).getTime();
    const spanDays =
      Number.isNaN(firstTs) || Number.isNaN(lastTs)
        ? 0
        : Math.max(0, Math.floor((lastTs - firstTs) / (24 * 60 * 60 * 1000)));
    const meaningfulRatio = track.playCount > 0 ? track.meaningfulPlayCount / track.playCount : 0;
    const playDepth = Math.log1p(track.playCount);
    const listeningDepth = Math.log1p(track.totalMs / 60_000);
    const affinityScore = meaningfulRatio * playDepth * listeningDepth;
    const obsessionScore = Math.log1p(track.totalMs / 60_000) * Math.log1p(track.playCount);

    return {
      track,
      gapDays,
      spanDays,
      meaningfulRatio,
      affinityScore,
      obsessionScore,
    };
  });

  const forgottenTracks = candidates
    .filter((item) => item.gapDays >= 120 && item.track.playCount >= 2 && item.track.meaningfulPlayCount >= 1)
    .sort((a, b) => {
      if (b.gapDays !== a.gapDays) {
        return b.gapDays - a.gapDays;
      }

      return b.track.totalMs - a.track.totalMs;
    })
    .slice(0, 40)
    .map(
      (item): DiscoveryCard => ({
        id: `forgotten-track-${item.track.trackUri}`,
        module: "Forgotten Tracks",
        kind: "track",
        title: item.track.trackName,
        subtitle: `${item.track.artistName} • ${toHours(item.track.totalMs)}h listened`,
        reason: `${item.gapDays} days since last play • ${item.track.playCount} total plays`,
        confidence: Math.min(1, item.gapDays / 365),
        recencyGapDays: item.gapDays,
        stats: {
          playCount: item.track.playCount,
          meaningfulPlayCount: item.track.meaningfulPlayCount,
          meaningfulRatio: Number((item.meaningfulRatio * 100).toFixed(1)),
          totalHours: toHours(item.track.totalMs),
        },
      }),
    );

  const oldFavorites = candidates
    .filter((item) => item.gapDays >= 60 && item.track.playCount >= 4 && item.meaningfulRatio >= 0.65)
    .sort((a, b) => {
      if (b.gapDays !== a.gapDays) {
        return b.gapDays - a.gapDays;
      }

      return b.affinityScore - a.affinityScore;
    })
    .slice(0, 40)
    .map(
      (item): DiscoveryCard => ({
        id: `old-favorite-${item.track.trackUri}`,
        module: "Old Favorites",
        kind: "track",
        title: item.track.trackName,
        subtitle: `${item.track.artistName} • ${toHours(item.track.totalMs)}h listened`,
        reason: `${item.gapDays} days since last play • ${(item.meaningfulRatio * 100).toFixed(0)}% meaningful plays`,
        confidence: Math.min(1, item.affinityScore / 8),
        recencyGapDays: item.gapDays,
        stats: {
          playCount: item.track.playCount,
          meaningfulPlayCount: item.track.meaningfulPlayCount,
          meaningfulRatio: Number((item.meaningfulRatio * 100).toFixed(1)),
          totalHours: toHours(item.track.totalMs),
        },
      }),
    );

  const slowBurnFavorites = candidates
    .filter((item) => item.spanDays >= 180 && item.track.playCount >= 8 && item.meaningfulRatio >= 0.7)
    .sort((a, b) => {
      if (b.spanDays !== a.spanDays) {
        return b.spanDays - a.spanDays;
      }

      return b.affinityScore - a.affinityScore;
    })
    .slice(0, 30)
    .map(
      (item): DiscoveryCard => ({
        id: `slow-burn-${item.track.trackUri}`,
        module: "Slow Burn Favorites",
        kind: "track",
        title: item.track.trackName,
        subtitle: `${item.track.artistName} • ${item.track.playCount} plays over ${item.spanDays} days`,
        reason: `${(item.meaningfulRatio * 100).toFixed(0)}% meaningful plays across a long listening window`,
        confidence: Math.min(1, (Math.log1p(item.spanDays) * item.meaningfulRatio) / 4),
        recencyGapDays: item.gapDays,
        stats: {
          playCount: item.track.playCount,
          meaningfulPlayCount: item.track.meaningfulPlayCount,
          meaningfulRatio: Number((item.meaningfulRatio * 100).toFixed(1)),
          listeningSpanDays: item.spanDays,
          totalHours: toHours(item.track.totalMs),
        },
      }),
    );

  const underratedGems = candidates
    .filter(
      (item) =>
        item.meaningfulRatio >= 0.9 &&
        item.track.playCount >= 2 &&
        item.track.playCount <= 8 &&
        item.track.totalMs >= MEANINGFUL_PLAY_MS * 2,
    )
    .sort((a, b) => {
      if (b.meaningfulRatio !== a.meaningfulRatio) {
        return b.meaningfulRatio - a.meaningfulRatio;
      }

      return b.track.totalMs - a.track.totalMs;
    })
    .slice(0, 30)
    .map(
      (item): DiscoveryCard => ({
        id: `underrated-gem-${item.track.trackUri}`,
        module: "Underrated Gems",
        kind: "track",
        title: item.track.trackName,
        subtitle: `${item.track.artistName} • ${item.track.playCount} plays`,
        reason: `High hit rate: ${(item.meaningfulRatio * 100).toFixed(0)}% meaningful plays`,
        confidence: Math.min(1, item.meaningfulRatio * 0.85 + Math.min(item.track.playCount / 10, 0.15)),
        recencyGapDays: item.gapDays,
        stats: {
          playCount: item.track.playCount,
          meaningfulPlayCount: item.track.meaningfulPlayCount,
          meaningfulRatio: Number((item.meaningfulRatio * 100).toFixed(1)),
          totalHours: toHours(item.track.totalMs),
        },
      }),
    );

  const formerObsessions = candidates
    .filter((item) => item.gapDays >= 30 && item.track.playCount >= 10 && item.meaningfulRatio >= 0.55)
    .sort((a, b) => {
      const aScore = a.obsessionScore * Math.log1p(a.gapDays);
      const bScore = b.obsessionScore * Math.log1p(b.gapDays);
      return bScore - aScore;
    })
    .slice(0, 30)
    .map(
      (item): DiscoveryCard => ({
        id: `former-obsession-${item.track.trackUri}`,
        module: "Former Obsessions",
        kind: "track",
        title: item.track.trackName,
        subtitle: `${item.track.artistName} • ${item.track.playCount} plays`,
        reason: `${toHours(item.track.totalMs)}h total listening with a ${item.gapDays}-day gap`,
        confidence: Math.min(1, item.obsessionScore / 10),
        recencyGapDays: item.gapDays,
        stats: {
          playCount: item.track.playCount,
          meaningfulPlayCount: item.track.meaningfulPlayCount,
          meaningfulRatio: Number((item.meaningfulRatio * 100).toFixed(1)),
          totalHours: toHours(item.track.totalMs),
        },
      }),
    );

  return [...forgottenTracks, ...oldFavorites, ...slowBurnFavorites, ...underratedGems, ...formerObsessions];
}

function generateArtistDiscoveryCards(artists: ArtistsExploreRow[]): DiscoveryCard[] {
  const revival = artists
    .filter((artist) => daysSince(artist.lastPlayed) >= 60 && artist.playCount >= 8)
    .map((artist) => {
      const gapDays = daysSince(artist.lastPlayed);
      const score = Math.log1p(artist.totalMs) * Math.log1p(artist.playCount) * Math.max(1, gapDays / 60);

      return {
        score,
        card: {
          id: `artist-revival-${artist.artistName}`,
          module: "Artist Revival",
          kind: "artist",
          title: artist.artistName,
          subtitle: `${toHours(artist.totalMs)}h listened • ${artist.genres.join(", ")}`,
          reason: `${gapDays} days since last play`,
          confidence: Math.min(1, score / 240),
          recencyGapDays: gapDays,
          stats: {
            playCount: artist.playCount,
            meaningfulPlayCount: artist.meaningfulPlayCount,
            topTrack: artist.topTrackNames[0] ?? null,
          },
        } satisfies DiscoveryCard,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 25)
    .map((item) => item.card);

  const stillInRotation = artists
    .map((artist) => {
      const gapDays = daysSince(artist.lastPlayed);
      const meaningfulRatio = artist.playCount > 0 ? artist.meaningfulPlayCount / artist.playCount : 0;
      const engagementScore = Math.log1p(artist.totalMs) * Math.log1p(artist.playCount) * meaningfulRatio;
      const rotationScore = engagementScore / Math.max(1, Math.log1p(gapDays + 1));

      return {
        rotationScore,
        gapDays,
        meaningfulRatio,
        card: {
          id: `still-rotation-${artist.artistName}`,
          module: "Still in Rotation",
          kind: "artist",
          title: artist.artistName,
          subtitle: `${toHours(artist.totalMs)}h listened • ${artist.playCount} plays`,
          reason: `${Math.max(1, gapDays)} day recency gap • ${(meaningfulRatio * 100).toFixed(0)}% meaningful plays`,
          confidence: Math.min(1, rotationScore / 20),
          recencyGapDays: gapDays,
          stats: {
            playCount: artist.playCount,
            meaningfulPlayCount: artist.meaningfulPlayCount,
            meaningfulRatio: Number((meaningfulRatio * 100).toFixed(1)),
            totalHours: toHours(artist.totalMs),
          },
        } satisfies DiscoveryCard,
      };
    })
    .filter((item) => item.gapDays <= 21 && item.card.stats.playCount >= 12 && item.meaningfulRatio >= 0.55)
    .sort((a, b) => b.rotationScore - a.rotationScore)
    .slice(0, 25)
    .map((item) => item.card);

  const crossGenreBridge = artists
    .filter((artist) => artist.genres.length > 1)
    .slice()
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 20)
    .map(
      (artist): DiscoveryCard => ({
        id: `bridge-artist-${artist.artistName}`,
        module: "Cross-Genre Bridge",
        kind: "artist",
        title: artist.artistName,
        subtitle: artist.genres.join(", "),
        reason: "Strong listening history across multiple genres",
        confidence: 0.72,
        recencyGapDays: daysSince(artist.lastPlayed),
        stats: {
          playCount: artist.playCount,
          totalHours: toHours(artist.totalMs),
          genreCount: artist.genres.length,
        },
      }),
    );

  return [...revival, ...stillInRotation, ...crossGenreBridge];
}

function generateGenreDiscoveryCards(genres: GenresExploreRow[]): DiscoveryCard[] {
  const currentYear = new Date().getUTCFullYear();

  const timeCapsule = genres
    .filter((genre) => genre.dominantEra !== "Unknown" && Number(genre.dominantEra) < currentYear - 1)
    .slice()
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 20)
    .map(
      (genre): DiscoveryCard => ({
        id: `time-capsule-${genre.genreName}`,
        module: "Genre Time Capsule",
        kind: "genre",
        title: genre.genreName,
        subtitle: `Peak era: ${genre.dominantEra}`,
        reason: `You spent ${toHours(genre.totalMs)}h with this genre`,
        confidence: 0.65,
        recencyGapDays: 0,
        stats: {
          dominantEra: genre.dominantEra,
          topArtist: genre.topArtistNames[0] ?? null,
          totalHours: toHours(genre.totalMs),
        },
      }),
    );

  const genreDrift = genres
    .filter((genre) => genre.priorMs > genre.recent90dMs * 2 && genre.priorMs > 3_600_000)
    .slice()
    .sort((a, b) => b.priorMs - a.priorMs)
    .slice(0, 20)
    .map(
      (genre): DiscoveryCard => ({
        id: `genre-drift-${genre.genreName}`,
        module: "Genre Drift",
        kind: "genre",
        title: genre.genreName,
        subtitle: `${toHours(genre.priorMs)}h earlier vs ${toHours(genre.recent90dMs)}h recent`,
        reason: "A genre you used to play heavily, now much less",
        confidence: 0.7,
        recencyGapDays: 0,
        stats: {
          priorHours: toHours(genre.priorMs),
          recentHours: toHours(genre.recent90dMs),
          topArtist: genre.topArtistNames[0] ?? null,
        },
      }),
    );

  const genreMomentum = genres
    .map((genre) => {
      const momentumRatio = genre.recent90dMs / Math.max(genre.priorMs, 1);
      return {
        momentumRatio,
        genre,
      };
    })
    .filter((item) => item.genre.recent90dMs >= Math.max(3_600_000, item.genre.priorMs * 1.35))
    .sort((a, b) => {
      if (b.momentumRatio !== a.momentumRatio) {
        return b.momentumRatio - a.momentumRatio;
      }

      return b.genre.recent90dMs - a.genre.recent90dMs;
    })
    .slice(0, 20)
    .map(
      (item): DiscoveryCard => ({
        id: `genre-momentum-${item.genre.genreName}`,
        module: "Genre Momentum",
        kind: "genre",
        title: item.genre.genreName,
        subtitle: `${toHours(item.genre.recent90dMs)}h recent vs ${toHours(item.genre.priorMs)}h prior`,
        reason: "Recent listening has accelerated for this genre",
        confidence: Math.min(1, item.momentumRatio / 3),
        recencyGapDays: 0,
        stats: {
          recentHours: toHours(item.genre.recent90dMs),
          priorHours: toHours(item.genre.priorMs),
          momentumRatio: Number(item.momentumRatio.toFixed(2)),
          topArtist: item.genre.topArtistNames[0] ?? null,
        },
      }),
    );

  const genreStaples = genres
    .map((genre) => {
      const balanceRatio = genre.recent90dMs / Math.max(genre.priorMs, 1);
      const consistencyScore = Math.min(genre.recent90dMs, genre.priorMs) / Math.max(genre.recent90dMs, genre.priorMs, 1);
      return {
        balanceRatio,
        consistencyScore,
        genre,
      };
    })
    .filter(
      (item) =>
        item.genre.priorMs >= 14_400_000 &&
        item.genre.recent90dMs >= 3_600_000 &&
        item.balanceRatio >= 0.5 &&
        item.balanceRatio <= 2.5,
    )
    .sort((a, b) => {
      if (b.consistencyScore !== a.consistencyScore) {
        return b.consistencyScore - a.consistencyScore;
      }

      return b.genre.totalMs - a.genre.totalMs;
    })
    .slice(0, 20)
    .map(
      (item): DiscoveryCard => ({
        id: `genre-staples-${item.genre.genreName}`,
        module: "Genre Staples",
        kind: "genre",
        title: item.genre.genreName,
        subtitle: `${toHours(item.genre.priorMs)}h prior • ${toHours(item.genre.recent90dMs)}h recent`,
        reason: "Consistent long-term listening across both past and recent periods",
        confidence: Math.min(1, item.consistencyScore * 0.9 + Math.min(toHours(item.genre.totalMs) / 200, 0.1)),
        recencyGapDays: 0,
        stats: {
          priorHours: toHours(item.genre.priorMs),
          recentHours: toHours(item.genre.recent90dMs),
          consistencyScore: Number(item.consistencyScore.toFixed(2)),
          topArtist: item.genre.topArtistNames[0] ?? null,
        },
      }),
    );

  return [...timeCapsule, ...genreDrift, ...genreMomentum, ...genreStaples];
}

function buildErasSummary(db: Database.Database, summary: DatasetSummary): ErasResponse {
  const yearsSorted = [...summary.yearBreakdown]
    .map((row) => row.year)
    .filter((year) => Number.isFinite(year))
    .sort((a, b) => a - b);

  if (yearsSorted.length === 0) {
    return {
      generatedAt: new Date().toISOString(),
      eras: [],
    };
  }

  const eraCount = Math.min(3, yearsSorted.length);
  const yearsPerEra = Math.ceil(yearsSorted.length / eraCount);
  const labelsByCount: Record<number, string[]> = {
    1: ["All Years"],
    2: ["Earlier Era", "Recent Era"],
    3: ["Early Era", "Middle Era", "Recent Era"],
  };
  const labels = labelsByCount[eraCount] ?? ["All Years"];

  const eras: EraProfile[] = [];

  for (let index = 0; index < eraCount; index += 1) {
    const eraYears = yearsSorted.slice(index * yearsPerEra, (index + 1) * yearsPerEra);
    if (eraYears.length === 0) {
      continue;
    }

    const startYear = eraYears[0];
    const endYear = eraYears[eraYears.length - 1];
    const placeholders = eraYears.map(() => "?").join(", ");
    const whereYears = `e.year IN (${placeholders})`;

    const topTrackRows = db
      .prepare(
        `
          SELECT
            COALESCE(e.track_name, 'Unknown Track') AS track_name,
            COALESCE(e.artist_name, 'Unknown Artist') AS artist_name,
            SUM(e.ms_played) AS total_ms
          FROM events e
          WHERE ${whereYears}
            AND e.content_kind IN ('track', 'video')
            AND e.track_name IS NOT NULL
          GROUP BY e.track_name, e.artist_name
          ORDER BY total_ms DESC
          LIMIT 5
        `,
      )
      .all(...eraYears) as Array<{
      track_name: string;
      artist_name: string;
      total_ms: number;
    }>;

    const topArtistRows = db
      .prepare(
        `
          SELECT
            e.artist_name AS artist_name,
            SUM(e.ms_played) AS total_ms
          FROM events e
          WHERE ${whereYears}
            AND e.content_kind IN ('track', 'video')
            AND e.artist_name IS NOT NULL
          GROUP BY e.artist_name
          ORDER BY total_ms DESC
          LIMIT 5
        `,
      )
      .all(...eraYears) as Array<{
      artist_name: string;
      total_ms: number;
    }>;

    const topGenreRows = db
      .prepare(
        `
          SELECT
            ag.genre_name AS genre_name,
            SUM(e.ms_played) AS total_ms
          FROM events e
          JOIN artist_genres ag ON ag.artist_name = e.artist_name
          WHERE ${whereYears}
            AND e.content_kind IN ('track', 'video')
          GROUP BY ag.genre_name
          ORDER BY total_ms DESC
          LIMIT 5
        `,
      )
      .all(...eraYears) as Array<{
      genre_name: string;
      total_ms: number;
    }>;

    const yearRows = summary.yearBreakdown.filter((row) => row.year >= startYear && row.year <= endYear);
    const totalRows = yearRows.reduce((sum, row) => sum + row.rows, 0);
    const totalHours = Number(yearRows.reduce((sum, row) => sum + row.hoursPlayed, 0).toFixed(2));

    eras.push({
      id: `era-${index + 1}`,
      label: labels[index] ?? `Era ${index + 1}`,
      startYear,
      endYear,
      totalRows,
      totalHours,
      years: yearRows,
      topTracks: topTrackRows.map((row) => ({
        trackName: row.track_name,
        artistName: row.artist_name,
        hoursPlayed: toHours(safeNumber(row.total_ms)),
      })),
      topArtists: topArtistRows.map((row) => ({
        artistName: row.artist_name,
        hoursPlayed: toHours(safeNumber(row.total_ms)),
      })),
      topGenres: topGenreRows.map((row) => ({
        genreName: row.genre_name,
        hoursPlayed: toHours(safeNumber(row.total_ms)),
      })),
    });
  }

  return {
    generatedAt: new Date().toISOString(),
    eras,
  };
}

function buildSummary(db: Database.Database, datasetId: string, importId: string, invalidRows: number): DatasetSummary {
  const totals = db
    .prepare<
      [],
      {
        total_rows: number;
        total_ms: number;
        first_ts: string | null;
        last_ts: string | null;
        meaningful_rows: number;
      }
    >(
      `
      SELECT
        COUNT(*) AS total_rows,
        SUM(ms_played) AS total_ms,
        MIN(ts) AS first_ts,
        MAX(ts) AS last_ts,
        SUM(CASE WHEN ms_played >= ${MEANINGFUL_PLAY_MS} THEN 1 ELSE 0 END) AS meaningful_rows
      FROM events
    `,
    )
    .get();

  const contentKindCounts = db
    .prepare<
      [],
      {
        content_kind: string;
        count: number;
      }
    >(
      `
      SELECT content_kind, COUNT(*) AS count
      FROM events
      GROUP BY content_kind
    `,
    )
    .all();

  const countsByKind = new Map<string, number>();
  for (const row of contentKindCounts) {
    countsByKind.set(row.content_kind, safeNumber(row.count));
  }

  const uniqueTracks = db.prepare<[], SqlNumberRow>("SELECT COUNT(*) AS value FROM tracks").get()?.value ?? 0;
  const uniqueArtists = db.prepare<[], SqlNumberRow>("SELECT COUNT(*) AS value FROM artists").get()?.value ?? 0;
  const uniqueGenres = db.prepare<[], SqlNumberRow>("SELECT COUNT(*) AS value FROM genres").get()?.value ?? 0;

  const yearBreakdown = db
    .prepare<
      [],
      {
        year: number;
        rows: number;
        ms: number;
      }
    >(
      `
      SELECT year, COUNT(*) AS rows, SUM(ms_played) AS ms
      FROM events
      GROUP BY year
      ORDER BY year ASC
    `,
    )
    .all()
    .map((row) => ({
      year: row.year,
      rows: safeNumber(row.rows),
      hoursPlayed: toHours(safeNumber(row.ms)),
    }));

  return {
    datasetId,
    importId,
    createdAt: new Date().toISOString(),
    totalRows: safeNumber(totals?.total_rows),
    trackRows: countsByKind.get("track") ?? 0,
    videoRows: countsByKind.get("video") ?? 0,
    episodeRows: countsByKind.get("episode") ?? 0,
    audiobookRows: countsByKind.get("audiobook") ?? 0,
    unknownRows: countsByKind.get("unknown") ?? 0,
    meaningfulRows: safeNumber(totals?.meaningful_rows),
    invalidRows,
    firstTs: totals?.first_ts ?? null,
    lastTs: totals?.last_ts ?? null,
    totalMsPlayed: safeNumber(totals?.total_ms),
    uniqueTracks,
    uniqueArtists,
    uniqueGenres,
    yearBreakdown,
  };
}

function filterAndPaginate<T>(
  rows: T[],
  q: string,
  offset: number,
  limit: number,
): ExploreResponse<T> {
  const query = q.trim().toLowerCase();

  const filtered =
    query.length === 0
      ? rows
      : rows.filter((row) => JSON.stringify(row).toLowerCase().includes(query));

  const safeOffset = Math.max(0, offset);
  const safeLimit = Math.min(200, Math.max(1, limit));

  return {
    rows: filtered.slice(safeOffset, safeOffset + safeLimit),
    total: filtered.length,
    offset: safeOffset,
    limit: safeLimit,
    q,
  };
}

async function buildDatasetFromRawFiles(
  params: {
    uid: string;
    importId: string;
    datasetId: string;
    rawFilePaths: string[];
    objectStore: ObjectStore;
  },
): Promise<FinalizeResult> {
  const { uid, importId, datasetId, rawFilePaths, objectStore } = params;

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "spotify-farewell-"));
  const sqlitePath = path.join(tempDir, "spotify.db");

  const db = new Database(sqlitePath);
  buildCreateTableStatements(db);

  const insertEvent = db.prepare(
    `
    INSERT INTO events (
      ts,
      ts_unix,
      year,
      month,
      day,
      content_kind,
      ms_played,
      platform,
      conn_country,
      reason_start,
      reason_end,
      shuffle,
      skipped,
      offline,
      incognito_mode,
      track_uri,
      track_name,
      artist_name,
      album_name,
      episode_name,
      episode_show_name,
      episode_uri,
      audiobook_title,
      audiobook_uri,
      audiobook_chapter_title,
      audiobook_chapter_uri
    ) VALUES (
      @ts,
      @tsUnix,
      @year,
      @month,
      @day,
      @contentKind,
      @msPlayed,
      @platform,
      @connCountry,
      @reasonStart,
      @reasonEnd,
      @shuffle,
      @skipped,
      @offline,
      @incognitoMode,
      @trackUri,
      @trackName,
      @artistName,
      @albumName,
      @episodeName,
      @episodeShowName,
      @episodeUri,
      @audiobookTitle,
      @audiobookUri,
      @audiobookChapterTitle,
      @audiobookChapterUri
    )
  `,
  );

  let invalidRows = 0;

  for (const rawFilePath of rawFilePaths) {
    const filePayload = await objectStore.getObject(rawFilePath);
    if (!filePayload) {
      continue;
    }

    let json: unknown;
    try {
      json = JSON.parse(filePayload.toString("utf8"));
    } catch {
      invalidRows += 1;
      continue;
    }

    if (!Array.isArray(json)) {
      invalidRows += 1;
      continue;
    }

    const sourceKind = detectSourceKindFromFileName(path.basename(rawFilePath));

    const transaction = db.transaction((rows: unknown[]) => {
      for (const row of rows) {
        const parsed = RawSpotifyRowSchema.safeParse(row);
        if (!parsed.success) {
          invalidRows += 1;
          continue;
        }

        const normalized = normalizeSpotifyRow(parsed.data, sourceKind);
        insertEvent.run({
          ...normalized,
          shuffle: normalized.shuffle ? 1 : 0,
          skipped: normalized.skipped ? 1 : 0,
          offline: normalized.offline ? 1 : 0,
          incognitoMode: normalized.incognitoMode ? 1 : 0,
        });
      }
    });

    transaction(json);
  }

  aggregateTrackAndArtistTables(db);

  const artistsForEnrichment = db
    .prepare<
      [],
      {
        artist_name: string;
      }
    >(
      `
      SELECT artist_name
      FROM artists
      ORDER BY total_ms DESC
    `,
    )
    .all()
    .map((row) => row.artist_name);

  const enrichedGenresByArtist = await enrichGenresForArtists({
    uid,
    artistNamesInPriorityOrder: artistsForEnrichment,
    maxArtistsToLookup: MAX_GENRE_LOOKUPS,
    objectStore,
  });

  db.prepare("DELETE FROM artist_genres").run();

  for (const artistName of artistsForEnrichment) {
    upsertArtistGenres(db, artistName, enrichedGenresByArtist[artistName] ?? {
      genres: ["Unknown"],
      source: "fallback",
      confidence: 0,
    });
  }

  buildGenreTable(db);

  const genresByArtist = new Map<string, string[]>();
  for (const artistName of artistsForEnrichment) {
    genresByArtist.set(artistName, enrichedGenresByArtist[artistName]?.genres ?? ["Unknown"]);
  }

  const tracksExplore = buildTracksExploreRows(db, genresByArtist);
  const artistsExplore = buildArtistsExploreRows(db);
  const genresExplore = buildGenresExploreRows(db);

  const discoveryTracks: DiscoveryResponse = {
    generatedAt: new Date().toISOString(),
    cards: generateTrackDiscoveryCards(tracksExplore),
  };

  const discoveryArtists: DiscoveryResponse = {
    generatedAt: new Date().toISOString(),
    cards: generateArtistDiscoveryCards(artistsExplore),
  };

  const discoveryGenres: DiscoveryResponse = {
    generatedAt: new Date().toISOString(),
    cards: generateGenreDiscoveryCards(genresExplore),
  };

  const summary = buildSummary(db, datasetId, importId, invalidRows);
  const eras = buildErasSummary(db, summary);

  db.pragma("optimize");
  db.close();

  const sqliteBuffer = await readFile(sqlitePath);

  await objectStore.putObject(sqliteArtifactPath(uid, datasetId), sqliteBuffer, "application/x-sqlite3");
  await objectStore.putJson(datasetSummaryPath(uid, datasetId), summary);
  await objectStore.putJson(tracksExplorePath(uid, datasetId), tracksExplore);
  await objectStore.putJson(artistsExplorePath(uid, datasetId), artistsExplore);
  await objectStore.putJson(genresExplorePath(uid, datasetId), genresExplore);
  await objectStore.putJson(erasSummaryPath(uid, datasetId), eras);
  await objectStore.putJson(discoveryTracksPath(uid, datasetId), discoveryTracks);
  await objectStore.putJson(discoveryArtistsPath(uid, datasetId), discoveryArtists);
  await objectStore.putJson(discoveryGenresPath(uid, datasetId), discoveryGenres);

  await rm(tempDir, { recursive: true, force: true });

  return {
    datasetId,
    summary,
  };
}

function validateImportFiles(files: ImportFileDescriptor[]): ImportFileDescriptor[] {
  return files.filter((file) => /\.json$/i.test(file.name)).slice(0, 20);
}

export async function createImportSession(
  uid: string,
  files: ImportFileDescriptor[],
  objectStore = getObjectStore(),
): Promise<ImportManifest> {
  const validFiles = validateImportFiles(files);
  if (validFiles.length === 0) {
    throw new Error("No JSON files were provided.");
  }

  const importId = generateImportId();
  const uploadTargets = validFiles.map((file) => ({
    fileName: file.name,
    storagePath: rawImportFilePath(uid, importId, file.name),
  }));

  const manifest: ImportManifest = {
    importId,
    uid,
    createdAt: new Date().toISOString(),
    files: validFiles,
    uploadTargets,
  };

  await objectStore.putJson(importManifestPath(uid, importId), manifest);
  return manifest;
}

export async function finalizeImportSession(
  uid: string,
  importId: string,
  objectStore = getObjectStore(),
): Promise<FinalizeResult> {
  const manifest = await objectStore.getJson<ImportManifest>(importManifestPath(uid, importId));
  if (!manifest) {
    throw new Error("Import manifest not found.");
  }

  const prefix = rawImportPrefix(uid, importId);
  const uploadedFiles = (await objectStore.list(prefix)).filter((filePath) => filePath.endsWith(".json"));

  if (uploadedFiles.length === 0) {
    throw new Error("No uploaded JSON files found for this import.");
  }

  const datasetId = generateDatasetId();
  const result = await buildDatasetFromRawFiles({
    uid,
    importId,
    datasetId,
    rawFilePaths: uploadedFiles,
    objectStore,
  });

  const activePointer: ActiveDatasetPointer = {
    datasetId,
    updatedAt: new Date().toISOString(),
  };

  await objectStore.putJson(activeDatasetPath(uid), activePointer);

  return result;
}

export async function getCurrentDatasetState(
  uid: string,
  objectStore = getObjectStore(),
): Promise<DatasetStateResponse> {
  const pointer = await objectStore.getJson<ActiveDatasetPointer>(activeDatasetPath(uid));
  if (!pointer) {
    return {
      hasDataset: false,
      datasetId: null,
      summary: null,
    };
  }

  const summary = await objectStore.getJson<DatasetSummary>(datasetSummaryPath(uid, pointer.datasetId));

  if (!summary) {
    return {
      hasDataset: false,
      datasetId: null,
      summary: null,
    };
  }

  return {
    hasDataset: true,
    datasetId: pointer.datasetId,
    summary,
  };
}

export async function getDiscoveryByType(
  uid: string,
  type: "tracks" | "artists" | "genres",
  objectStore = getObjectStore(),
): Promise<DiscoveryResponse> {
  const current = await getCurrentDatasetState(uid, objectStore);
  if (!current.hasDataset || !current.datasetId) {
    return {
      generatedAt: new Date(0).toISOString(),
      cards: [],
    };
  }

  const storagePath =
    type === "tracks"
      ? discoveryTracksPath(uid, current.datasetId)
      : type === "artists"
        ? discoveryArtistsPath(uid, current.datasetId)
        : discoveryGenresPath(uid, current.datasetId);

  const discovery = await objectStore.getJson<DiscoveryResponse>(storagePath);
  return (
    discovery ?? {
      generatedAt: new Date(0).toISOString(),
      cards: [],
    }
  );
}

export async function getErasSummary(
  uid: string,
  objectStore = getObjectStore(),
): Promise<ErasResponse> {
  const current = await getCurrentDatasetState(uid, objectStore);
  if (!current.hasDataset || !current.datasetId) {
    return {
      generatedAt: new Date(0).toISOString(),
      eras: [],
    };
  }

  const eras = await objectStore.getJson<ErasResponse>(erasSummaryPath(uid, current.datasetId));
  return (
    eras ?? {
      generatedAt: new Date(0).toISOString(),
      eras: [],
    }
  );
}

export async function getExploreData(
  uid: string,
  entity: ExploreEntity,
  q: string,
  offset: number,
  limit: number,
  objectStore = getObjectStore(),
): Promise<ExploreResponse<TracksExploreRow | ArtistsExploreRow | GenresExploreRow>> {
  const current = await getCurrentDatasetState(uid, objectStore);
  if (!current.hasDataset || !current.datasetId) {
    return {
      rows: [],
      total: 0,
      offset: 0,
      limit,
      q,
    };
  }

  const storagePath =
    entity === "tracks"
      ? tracksExplorePath(uid, current.datasetId)
      : entity === "artists"
        ? artistsExplorePath(uid, current.datasetId)
        : genresExplorePath(uid, current.datasetId);

  const rows =
    (await objectStore.getJson<Array<TracksExploreRow | ArtistsExploreRow | GenresExploreRow>>(storagePath)) ?? [];
  return filterAndPaginate(rows, q, offset, limit);
}

export function getDerivedDatasetPrefix(uid: string, datasetId: string): string {
  return derivedDatasetPrefix(uid, datasetId);
}
