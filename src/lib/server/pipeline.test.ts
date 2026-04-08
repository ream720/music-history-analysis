import { beforeEach, describe, expect, it, vi } from "vitest";
import { rm } from "node:fs/promises";
import path from "node:path";

vi.mock("@/lib/server/genre-enrichment", () => ({
  enrichGenresForArtists: vi.fn(async ({ artistNamesInPriorityOrder }: { artistNamesInPriorityOrder: string[] }) => {
    const mapping: Record<string, { genres: string[]; source: string; confidence: number }> = {};

    for (const artistName of artistNamesInPriorityOrder) {
      mapping[artistName] = {
        genres: /kendrick/i.test(artistName) ? ["Hip Hop"] : ["Progressive Metal"],
        source: "mock",
        confidence: 0.9,
      };
    }

    return mapping;
  }),
}));

import { ObjectStore } from "@/lib/server/object-store";
import {
  createImportSession,
  finalizeImportSession,
  getCurrentDatasetState,
  getDiscoveryByType,
  getErasSummary,
  getExploreData,
} from "@/lib/server/pipeline";

describe("pipeline integration", () => {
  beforeEach(async () => {
    await rm(path.join(process.cwd(), ".local-firebase-storage"), {
      recursive: true,
      force: true,
    });
  });

  it("creates dataset artifacts and serves discovery/explore payloads", async () => {
    const uid = "integration-user";
    const store = new ObjectStore();

    const manifest = await createImportSession(
      uid,
      [
        {
          name: "Streaming_History_Audio_2025-2026_5.json",
          size: 1024,
          contentType: "application/json",
        },
      ],
      store,
    );

    const sampleRows = [
      {
        ts: "2025-01-01T00:00:00Z",
        ms_played: 230000,
        master_metadata_track_name: "Song One",
        master_metadata_album_artist_name: "Invent Animate",
        master_metadata_album_album_name: "Heavener",
        spotify_track_uri: "spotify:track:one",
        reason_start: "trackdone",
        reason_end: "trackdone",
        shuffle: false,
        skipped: false,
        offline: false,
        incognito_mode: false,
      },
      {
        ts: "2025-01-02T00:00:00Z",
        ms_played: 250000,
        master_metadata_track_name: "Song Two",
        master_metadata_album_artist_name: "Kendrick Lamar",
        master_metadata_album_album_name: "DAMN.",
        spotify_track_uri: "spotify:track:two",
        reason_start: "trackdone",
        reason_end: "trackdone",
        shuffle: false,
        skipped: false,
        offline: false,
        incognito_mode: false,
      },
      {
        ts: "2025-01-03T00:00:00Z",
        ms_played: 180000,
        master_metadata_track_name: "Song One",
        master_metadata_album_artist_name: "Invent Animate",
        master_metadata_album_album_name: "Heavener",
        spotify_track_uri: "spotify:track:one",
        reason_start: "trackdone",
        reason_end: "trackdone",
        shuffle: false,
        skipped: false,
        offline: false,
        incognito_mode: false,
      },
      {
        ts: "2025-01-05T00:00:00Z",
        ms_played: 175000,
        master_metadata_track_name: "Song One",
        master_metadata_album_artist_name: "Invent Animate",
        master_metadata_album_album_name: "Heavener",
        spotify_track_uri: "spotify:track:one",
        reason_start: "trackdone",
        reason_end: "trackdone",
        shuffle: false,
        skipped: false,
        offline: false,
        incognito_mode: false,
      },
      {
        ts: "2025-01-06T00:00:00Z",
        ms_played: 200000,
        master_metadata_track_name: "Song One",
        master_metadata_album_artist_name: "Invent Animate",
        master_metadata_album_album_name: "Heavener",
        spotify_track_uri: "spotify:track:one",
        reason_start: "trackdone",
        reason_end: "trackdone",
        shuffle: false,
        skipped: false,
        offline: false,
        incognito_mode: false,
      },
      {
        ts: "2025-01-04T00:00:00Z",
        ms_played: 10000,
        episode_name: "Podcast Episode",
        episode_show_name: "Podcast Name",
        spotify_episode_uri: "spotify:episode:abc",
        reason_start: "clickrow",
        reason_end: "endplay",
      },
    ];

    await store.putJson(manifest.uploadTargets[0].storagePath, sampleRows);

    const finalized = await finalizeImportSession(uid, manifest.importId, store);

    expect(finalized.summary.totalRows).toBe(6);
    expect(finalized.summary.trackRows).toBe(5);
    expect(finalized.summary.episodeRows).toBe(1);
    expect(finalized.summary.uniqueArtists).toBe(2);

    const state = await getCurrentDatasetState(uid, store);
    expect(state.hasDataset).toBe(true);
    expect(state.summary?.uniqueGenres).toBeGreaterThan(0);

    const trackDiscovery = await getDiscoveryByType(uid, "tracks", store);
    expect(trackDiscovery.cards.length).toBeGreaterThan(0);
    const trackModules = new Set(trackDiscovery.cards.map((card) => card.module));
    expect(trackModules.has("Forgotten Tracks")).toBe(true);
    expect(trackModules.has("Old Favorites")).toBe(true);

    const genreExplore = await getExploreData(uid, "genres", "", 0, 50, store);
    expect(genreExplore.total).toBeGreaterThan(0);
    const firstRow = genreExplore.rows[0];
    expect(firstRow && "genreName" in firstRow && firstRow.genreName.length > 0).toBe(true);

    const eras = await getErasSummary(uid, store);
    expect(eras.eras.length).toBeGreaterThan(0);
    expect(eras.eras[0]?.topGenres.length).toBeGreaterThan(0);
  });
});
