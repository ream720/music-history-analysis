import { setTimeout as sleep } from "node:timers/promises";

import type { EnrichedGenreResult } from "@/lib/types";
import type { ObjectStore } from "@/lib/server/object-store";
import { genreCachePath } from "@/lib/server/storage-paths";

interface GenreCacheRecord {
  genres: string[];
  source: string;
  confidence: number;
  updatedAt: string;
}

type GenreCache = Record<string, GenreCacheRecord>;

const DEFAULT_UNKNOWN_RESULT: EnrichedGenreResult = {
  genres: ["Unknown"],
  source: "fallback",
  confidence: 0,
};

const CACHE_STALE_DAYS = 180;
const USER_AGENT = "SpotifyFarewellStudio/1.0 (https://github.com/)";

function normalizeArtistKey(artistName: string): string {
  return artistName.trim().toLowerCase();
}

function normalizeComparableName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function toTitleCase(value: string): string {
  return value
    .split(/\s+/)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join(" ");
}

function normalizeGenreName(genre: string): string {
  const normalized = genre
    .trim()
    .replace(/[_/]+/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\b(metalcore|hardcore|hip hop|lo fi|r&b|djent)\b/gi, (match) => match.toLowerCase());

  if (!normalized) {
    return "Unknown";
  }

  return toTitleCase(normalized);
}

function uniqueGenres(input: string[]): string[] {
  const seen = new Set<string>();
  const output: string[] = [];

  for (const item of input) {
    const normalized = normalizeGenreName(item);
    const key = normalized.toLowerCase();

    if (!seen.has(key)) {
      seen.add(key);
      output.push(normalized);
    }
  }

  return output;
}

function isFresh(updatedAt: string): boolean {
  const updated = new Date(updatedAt).getTime();
  if (Number.isNaN(updated)) {
    return false;
  }

  const ageMs = Date.now() - updated;
  return ageMs < CACHE_STALE_DAYS * 24 * 60 * 60 * 1000;
}

async function fetchJsonWithRetry<T>(url: string, init: RequestInit, retries = 2): Promise<T | null> {
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const response = await fetch(url, init);
      if (!response.ok) {
        if (response.status >= 500 && attempt < retries) {
          await sleep(250 * (attempt + 1));
          continue;
        }

        return null;
      }

      return (await response.json()) as T;
    } catch {
      if (attempt < retries) {
        await sleep(250 * (attempt + 1));
        continue;
      }

      return null;
    }
  }

  return null;
}

interface MusicBrainzArtistTag {
  name: string;
  count?: number;
}

interface MusicBrainzArtist {
  id: string;
  score?: number | string;
  tags?: MusicBrainzArtistTag[];
}

interface MusicBrainzResponse {
  artists?: MusicBrainzArtist[];
}

async function queryMusicBrainzGenres(artistName: string): Promise<EnrichedGenreResult | null> {
  const query = encodeURIComponent(`artist:${artistName}`);
  const url = `https://musicbrainz.org/ws/2/artist/?query=${query}&fmt=json&limit=5`;

  const payload = await fetchJsonWithRetry<MusicBrainzResponse>(url, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  if (!payload?.artists || payload.artists.length === 0) {
    return null;
  }

  const sorted = [...payload.artists].sort((a, b) => {
    const scoreA = Number(a.score ?? 0);
    const scoreB = Number(b.score ?? 0);
    return scoreB - scoreA;
  });

  const top = sorted[0];
  const topScore = Number(top.score ?? 0);
  if (topScore < 60) {
    return null;
  }

  const tags = (top.tags ?? [])
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0))
    .map((tag) => tag.name)
    .filter(Boolean);

  const genres = uniqueGenres(tags).slice(0, 5);
  if (genres.length === 0) {
    return null;
  }

  return {
    genres,
    source: "musicbrainz",
    confidence: Math.min(1, topScore / 100),
  };
}

interface WikidataSearchItem {
  id: string;
  description?: string;
}

interface WikidataSearchResponse {
  search?: WikidataSearchItem[];
}

interface WikidataEntityClaims {
  P136?: Array<{
    mainsnak?: {
      datavalue?: {
        value?: {
          id?: string;
        };
      };
    };
  }>;
}

interface WikidataEntityData {
  entities?: Record<string, { claims?: WikidataEntityClaims }>;
}

interface WikidataLabelsResponse {
  entities?: Record<
    string,
    {
      labels?: {
        en?: {
          value?: string;
        };
      };
    }
  >;
}

async function queryWikidataGenres(artistName: string): Promise<EnrichedGenreResult | null> {
  const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&format=json&type=item&language=en&limit=5&search=${encodeURIComponent(artistName)}`;

  const search = await fetchJsonWithRetry<WikidataSearchResponse>(searchUrl, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const artistCandidates = (search?.search ?? []).filter((item) => {
    if (!item.description) {
      return true;
    }

    return /(musician|band|rapper|singer|artist)/i.test(item.description);
  });

  if (artistCandidates.length === 0) {
    return null;
  }

  const entityId = artistCandidates[0].id;
  const entityUrl = `https://www.wikidata.org/wiki/Special:EntityData/${entityId}.json`;

  const entityData = await fetchJsonWithRetry<WikidataEntityData>(entityUrl, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const claims = entityData?.entities?.[entityId]?.claims?.P136;
  if (!claims || claims.length === 0) {
    return null;
  }

  const genreEntityIds = claims
    .map((claim) => claim.mainsnak?.datavalue?.value?.id)
    .filter((value): value is string => Boolean(value));

  if (genreEntityIds.length === 0) {
    return null;
  }

  const labelUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&languages=en&props=labels&ids=${genreEntityIds.join("|")}`;

  const labels = await fetchJsonWithRetry<WikidataLabelsResponse>(labelUrl, {
    headers: {
      "User-Agent": USER_AGENT,
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const genres = uniqueGenres(
    genreEntityIds
      .map((id) => labels?.entities?.[id]?.labels?.en?.value)
      .filter((value): value is string => Boolean(value)),
  ).slice(0, 5);

  if (genres.length === 0) {
    return null;
  }

  return {
    genres,
    source: "wikidata",
    confidence: 0.55,
  };
}

interface ITunesArtistResult {
  artistName?: string;
  primaryGenreName?: string;
  wrapperType?: string;
}

interface ITunesSearchResponse {
  results?: ITunesArtistResult[];
}

function scoreArtistNameMatch(expectedArtistName: string, candidateArtistName: string): number {
  const expected = normalizeComparableName(expectedArtistName);
  const candidate = normalizeComparableName(candidateArtistName);

  if (!expected || !candidate) {
    return 0;
  }

  if (expected === candidate) {
    return 1;
  }

  if (candidate.startsWith(expected) || expected.startsWith(candidate)) {
    return 0.8;
  }

  if (candidate.includes(expected) || expected.includes(candidate)) {
    return 0.55;
  }

  return 0;
}

async function queryITunesGenres(artistName: string): Promise<EnrichedGenreResult | null> {
  const url = `https://itunes.apple.com/search?entity=musicArtist&limit=5&term=${encodeURIComponent(artistName)}`;
  const payload = await fetchJsonWithRetry<ITunesSearchResponse>(url, {
    headers: {
      Accept: "application/json",
    },
    cache: "no-store",
  });

  const candidates = (payload?.results ?? [])
    .filter((result) => result.wrapperType === "artist")
    .map((result) => ({
      artistName: result.artistName ?? "",
      primaryGenreName: result.primaryGenreName ?? "",
      score: scoreArtistNameMatch(artistName, result.artistName ?? ""),
    }))
    .filter((result) => result.score > 0);

  if (candidates.length === 0) {
    return null;
  }

  const best = [...candidates].sort((a, b) => b.score - a.score)[0];
  const genres = uniqueGenres([best.primaryGenreName]).filter((genre) => genre !== "Unknown");
  if (genres.length === 0) {
    return null;
  }

  return {
    genres: genres.slice(0, 3),
    source: "itunes",
    confidence: Math.max(0.35, Math.min(0.65, best.score)),
  };
}

async function lookupArtistGenres(artistName: string): Promise<EnrichedGenreResult> {
  await sleep(180);

  const musicBrainz = await queryMusicBrainzGenres(artistName);
  if (musicBrainz) {
    return musicBrainz;
  }

  await sleep(180);

  const wikidata = await queryWikidataGenres(artistName);
  if (wikidata) {
    return wikidata;
  }

  await sleep(120);

  const itunes = await queryITunesGenres(artistName);
  if (itunes) {
    return itunes;
  }

  return DEFAULT_UNKNOWN_RESULT;
}

export interface EnrichGenresInput {
  uid: string;
  artistNamesInPriorityOrder: string[];
  maxArtistsToLookup: number;
  objectStore: ObjectStore;
}

export async function enrichGenresForArtists(input: EnrichGenresInput): Promise<Record<string, EnrichedGenreResult>> {
  const { uid, artistNamesInPriorityOrder, maxArtistsToLookup, objectStore } = input;

  const cacheStoragePath = genreCachePath(uid);
  const cache = (await objectStore.getJson<GenreCache>(cacheStoragePath)) ?? {};
  const nowIso = new Date().toISOString();

  const output: Record<string, EnrichedGenreResult> = {};
  const artistNames = artistNamesInPriorityOrder.filter((name) => name.trim().length > 0);

  for (const artistName of artistNames) {
    const cacheKey = normalizeArtistKey(artistName);
    const cached = cache[cacheKey];
    if (cached && isFresh(cached.updatedAt)) {
      output[artistName] = {
        genres: cached.genres,
        source: cached.source,
        confidence: cached.confidence,
      };
      continue;
    }

    output[artistName] = DEFAULT_UNKNOWN_RESULT;
  }

  let lookupsPerformed = 0;

  for (const artistName of artistNames) {
    if (lookupsPerformed >= maxArtistsToLookup) {
      break;
    }

    const cacheKey = normalizeArtistKey(artistName);
    const cached = cache[cacheKey];

    if (cached && isFresh(cached.updatedAt)) {
      continue;
    }

    const enriched = await lookupArtistGenres(artistName);
    output[artistName] = enriched;

    cache[cacheKey] = {
      genres: enriched.genres,
      source: enriched.source,
      confidence: enriched.confidence,
      updatedAt: nowIso,
    };

    lookupsPerformed += 1;
  }

  await objectStore.putJson(cacheStoragePath, cache);

  return output;
}
