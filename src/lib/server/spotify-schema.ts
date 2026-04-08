import { z } from "zod";

import type { ContentKind, NormalizedPlayEvent } from "@/lib/types";

export const RawSpotifyRowSchema = z.object({
  ts: z.string(),
  platform: z.string().nullable().optional(),
  ms_played: z.number().int().nonnegative().catch(0),
  conn_country: z.string().nullable().optional(),
  ip_addr: z.string().nullable().optional(),
  master_metadata_track_name: z.string().nullable().optional(),
  master_metadata_album_artist_name: z.string().nullable().optional(),
  master_metadata_album_album_name: z.string().nullable().optional(),
  spotify_track_uri: z.string().nullable().optional(),
  episode_name: z.string().nullable().optional(),
  episode_show_name: z.string().nullable().optional(),
  spotify_episode_uri: z.string().nullable().optional(),
  audiobook_title: z.string().nullable().optional(),
  audiobook_uri: z.string().nullable().optional(),
  audiobook_chapter_uri: z.string().nullable().optional(),
  audiobook_chapter_title: z.string().nullable().optional(),
  reason_start: z.string().nullable().optional(),
  reason_end: z.string().nullable().optional(),
  shuffle: z.boolean().nullable().optional(),
  skipped: z.boolean().nullable().optional(),
  offline: z.boolean().nullable().optional(),
  offline_timestamp: z.number().nullable().optional(),
  incognito_mode: z.boolean().nullable().optional(),
});

export type RawSpotifyRow = z.infer<typeof RawSpotifyRowSchema>;

export function detectSourceKindFromFileName(fileName: string): "video" | "audio" {
  return /video/i.test(fileName) ? "video" : "audio";
}

function normalizeDate(ts: string): { iso: string; unix: number; year: number; month: number; day: number } {
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) {
    const fallback = new Date(0);
    return {
      iso: fallback.toISOString(),
      unix: 0,
      year: 1970,
      month: 1,
      day: 1,
    };
  }

  return {
    iso: date.toISOString(),
    unix: Math.floor(date.getTime() / 1000),
    year: date.getUTCFullYear(),
    month: date.getUTCMonth() + 1,
    day: date.getUTCDate(),
  };
}

function inferContentKind(row: RawSpotifyRow, sourceKind: "video" | "audio"): ContentKind {
  if (row.master_metadata_track_name) {
    return sourceKind === "video" ? "video" : "track";
  }

  if (row.episode_name) {
    return "episode";
  }

  if (row.audiobook_title) {
    return "audiobook";
  }

  return "unknown";
}

function normalizeText(value: string | null | undefined): string | null {
  if (!value) {
    return null;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function normalizeSpotifyRow(row: RawSpotifyRow, sourceKind: "video" | "audio"): NormalizedPlayEvent {
  const normalizedDate = normalizeDate(row.ts);

  return {
    ts: normalizedDate.iso,
    tsUnix: normalizedDate.unix,
    year: normalizedDate.year,
    month: normalizedDate.month,
    day: normalizedDate.day,
    contentKind: inferContentKind(row, sourceKind),
    msPlayed: row.ms_played ?? 0,
    platform: normalizeText(row.platform ?? null),
    connCountry: normalizeText(row.conn_country ?? null),
    reasonStart: normalizeText(row.reason_start ?? null),
    reasonEnd: normalizeText(row.reason_end ?? null),
    shuffle: Boolean(row.shuffle),
    skipped: Boolean(row.skipped),
    offline: Boolean(row.offline),
    incognitoMode: Boolean(row.incognito_mode),
    trackUri: normalizeText(row.spotify_track_uri ?? null),
    trackName: normalizeText(row.master_metadata_track_name ?? null),
    artistName: normalizeText(row.master_metadata_album_artist_name ?? null),
    albumName: normalizeText(row.master_metadata_album_album_name ?? null),
    episodeName: normalizeText(row.episode_name ?? null),
    episodeShowName: normalizeText(row.episode_show_name ?? null),
    episodeUri: normalizeText(row.spotify_episode_uri ?? null),
    audiobookTitle: normalizeText(row.audiobook_title ?? null),
    audiobookUri: normalizeText(row.audiobook_uri ?? null),
    audiobookChapterTitle: normalizeText(row.audiobook_chapter_title ?? null),
    audiobookChapterUri: normalizeText(row.audiobook_chapter_uri ?? null),
  };
}
