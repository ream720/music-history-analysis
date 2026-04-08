import { afterEach, describe, expect, it, vi } from "vitest";

import { enrichGenresForArtists } from "@/lib/server/genre-enrichment";
import type { ObjectStore } from "@/lib/server/object-store";

class MemoryStore {
  private readonly values = new Map<string, unknown>();

  async getJson<T>(storagePath: string): Promise<T | null> {
    if (!this.values.has(storagePath)) {
      return null;
    }

    return this.values.get(storagePath) as T;
  }

  async putJson(storagePath: string, value: unknown): Promise<void> {
    this.values.set(storagePath, value);
  }
}

describe("genre enrichment", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("uses fresh cache before provider lookup", async () => {
    const store = new MemoryStore();
    const now = new Date().toISOString();

    await store.putJson("users/test-user/derived/genre-enrichment-cache.json", {
      "cached artist": {
        genres: ["Metalcore"],
        source: "musicbrainz",
        confidence: 0.95,
        updatedAt: now,
      },
    });

    const fetchSpy = vi.spyOn(global, "fetch");

    const result = await enrichGenresForArtists({
      uid: "test-user",
      artistNamesInPriorityOrder: ["Cached Artist"],
      maxArtistsToLookup: 10,
      objectStore: store as unknown as ObjectStore,
    });

    expect(result["Cached Artist"]?.genres).toEqual(["Metalcore"]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("falls back from MusicBrainz to Wikidata", async () => {
    const store = new MemoryStore();

    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            artists: [],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            search: [{ id: "Q1", description: "band" }],
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            entities: {
              Q1: {
                claims: {
                  P136: [
                    {
                      mainsnak: {
                        datavalue: {
                          value: {
                            id: "Q9730",
                          },
                        },
                      },
                    },
                  ],
                },
              },
            },
          }),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            entities: {
              Q9730: {
                labels: {
                  en: {
                    value: "Progressive metal",
                  },
                },
              },
            },
          }),
          { status: 200 },
        ),
      );

    const result = await enrichGenresForArtists({
      uid: "test-user",
      artistNamesInPriorityOrder: ["Invent Animate"],
      maxArtistsToLookup: 1,
      objectStore: store as unknown as ObjectStore,
    });

    expect(result["Invent Animate"]?.source).toBe("wikidata");
    expect(result["Invent Animate"]?.genres[0]).toBe("Progressive Metal");
  }, 15_000);

  it("returns Unknown when providers fail", async () => {
    const store = new MemoryStore();

    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ artists: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ search: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ results: [] }), { status: 200 }));

    const result = await enrichGenresForArtists({
      uid: "test-user",
      artistNamesInPriorityOrder: ["No Genre Artist"],
      maxArtistsToLookup: 1,
      objectStore: store as unknown as ObjectStore,
    });

    expect(result["No Genre Artist"]).toEqual({
      genres: ["Unknown"],
      source: "fallback",
      confidence: 0,
    });
  }, 15_000);

  it("falls back to iTunes when other providers miss", async () => {
    const store = new MemoryStore();

    vi.spyOn(global, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ artists: [] }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ search: [] }), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            results: [
              {
                wrapperType: "artist",
                artistName: "Medasin",
                primaryGenreName: "Electronic",
              },
            ],
          }),
          { status: 200 },
        ),
      );

    const result = await enrichGenresForArtists({
      uid: "test-user",
      artistNamesInPriorityOrder: ["Medasin"],
      maxArtistsToLookup: 1,
      objectStore: store as unknown as ObjectStore,
    });

    expect(result["Medasin"]?.source).toBe("itunes");
    expect(result["Medasin"]?.genres).toEqual(["Electronic"]);
  }, 15_000);
});
