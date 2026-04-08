import { describe, expect, it } from "vitest";

import { RawSpotifyRowSchema, normalizeSpotifyRow } from "@/lib/server/spotify-schema";

describe("spotify schema normalization", () => {
  it("normalizes a track row", () => {
    const parsed = RawSpotifyRowSchema.parse({
      ts: "2025-01-01T00:00:00Z",
      platform: "windows",
      ms_played: 123456,
      conn_country: "US",
      ip_addr: "1.2.3.4",
      master_metadata_track_name: "Song A",
      master_metadata_album_artist_name: "Artist A",
      master_metadata_album_album_name: "Album A",
      spotify_track_uri: "spotify:track:abc",
      shuffle: false,
      skipped: false,
      offline: false,
      incognito_mode: false,
    });

    const normalized = normalizeSpotifyRow(parsed, "audio");

    expect(normalized.contentKind).toBe("track");
    expect(normalized.trackName).toBe("Song A");
    expect(normalized.artistName).toBe("Artist A");
    expect(normalized.msPlayed).toBe(123456);
  });

  it("classifies video rows when source file is video", () => {
    const parsed = RawSpotifyRowSchema.parse({
      ts: "2025-01-01T00:00:00Z",
      ms_played: 1000,
      master_metadata_track_name: "Clip Song",
      master_metadata_album_artist_name: "Video Artist",
      spotify_track_uri: "spotify:track:vid",
    });

    const normalized = normalizeSpotifyRow(parsed, "video");
    expect(normalized.contentKind).toBe("video");
  });

  it("classifies podcast and audiobook rows", () => {
    const podcast = RawSpotifyRowSchema.parse({
      ts: "2025-01-01T00:00:00Z",
      ms_played: 1000,
      episode_name: "Episode 1",
      episode_show_name: "Podcast Show",
      spotify_episode_uri: "spotify:episode:xyz",
    });

    const audiobook = RawSpotifyRowSchema.parse({
      ts: "2025-01-01T00:00:00Z",
      ms_played: 1000,
      audiobook_title: "Book 1",
      audiobook_uri: "spotify:show:book",
      audiobook_chapter_title: "Chapter 1",
      audiobook_chapter_uri: "spotify:episode:chapter",
    });

    expect(normalizeSpotifyRow(podcast, "audio").contentKind).toBe("episode");
    expect(normalizeSpotifyRow(audiobook, "audio").contentKind).toBe("audiobook");
  });
});
