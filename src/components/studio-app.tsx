"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ref, uploadBytes } from "firebase/storage";

import { apiFetch, subscribeToApiRequestActivity } from "@/lib/auth/client-api";
import { useClientAuth } from "@/lib/auth/client-auth";
import { getClientStorage, hasFirebaseClientConfig } from "@/lib/firebase/client";
import type {
  ArtistsExploreRow,
  DatasetStateResponse,
  DiscoveryCard,
  DiscoveryResponse,
  EraProfile,
  ErasResponse,
  GenresExploreRow,
  ImportFinalizeJob,
  TracksExploreRow,
} from "@/lib/types";

type ExploreTab = "tracks" | "artists" | "genres";
type WorkspaceTab = "overview" | "explorer";

interface ExplorePayload<T> {
  rows: T[];
  total: number;
  offset: number;
  limit: number;
  q: string;
}

interface CreateImportResponse {
  importId: string;
  uploadTargets: Array<{
    fileName: string;
    storagePath: string;
  }>;
}

interface FinalizeImportResponse {
  jobId: string;
  status: string;
  createdAt: string;
}

interface LatestFinalizeJobResponse {
  job: ImportFinalizeJob | null;
}

function formatHours(ms: number): string {
  return `${(ms / 3_600_000).toFixed(1)}h`;
}

interface TabbedDiscoverySectionProps {
  title: string;
  cards: DiscoveryCard[];
  preferredOrder: string[];
  moduleDescriptions?: Record<string, string>;
  includeOtherModules?: boolean;
  helperMessage?: string;
}

function TabbedDiscoverySection({
  title,
  cards,
  preferredOrder,
  moduleDescriptions = {},
  includeOtherModules = true,
  helperMessage,
}: TabbedDiscoverySectionProps) {
  const grouped = useMemo(() => {
    const byModule = new Map<string, DiscoveryCard[]>();

    const allowedModules = includeOtherModules ? null : new Set(preferredOrder);

    for (const card of cards) {
      if (allowedModules && !allowedModules.has(card.module)) {
        continue;
      }

      const list = byModule.get(card.module) ?? [];
      list.push(card);
      byModule.set(card.module, list);
    }

    return byModule;
  }, [cards, includeOtherModules, preferredOrder]);

  const modules = useMemo(() => {
    const available = [...grouped.keys()];
    const orderedPreferred = preferredOrder.filter((moduleName) => grouped.has(moduleName));
    const remaining = includeOtherModules
      ? available.filter((moduleName) => !preferredOrder.includes(moduleName)).sort((a, b) => a.localeCompare(b))
      : [];
    return [...orderedPreferred, ...remaining];
  }, [grouped, includeOtherModules, preferredOrder]);

  const [activeModule, setActiveModule] = useState<string>("");
  const [visibleCount, setVisibleCount] = useState(8);

  useEffect(() => {
    if (modules.length === 0) {
      setActiveModule("");
      return;
    }

    if (!modules.includes(activeModule)) {
      setActiveModule(modules[0]);
    }
  }, [activeModule, modules]);

  useEffect(() => {
    setVisibleCount(8);
  }, [activeModule]);

  const activeCards = activeModule ? grouped.get(activeModule) ?? [] : [];
  const visibleCards = activeCards.slice(0, visibleCount);
  const activeDescription = activeModule ? moduleDescriptions[activeModule] ?? null : null;

  return (
    <section className="rounded-2xl border border-white/20 bg-black/30 p-4 backdrop-blur">
      <h2 className="mb-3 text-lg font-semibold text-white">{title}</h2>
      {helperMessage ? <p className="mb-3 text-xs text-amber-200">{helperMessage}</p> : null}
      {modules.length === 0 ? <p className="text-sm text-slate-300">No cards yet. Import data to generate these.</p> : null}

      {modules.length > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {modules.map((moduleName) => (
            <button
              key={moduleName}
              type="button"
              onClick={() => setActiveModule(moduleName)}
              className={`rounded-md px-3 py-1 text-sm transition ${
                moduleName === activeModule
                  ? "bg-cyan-500 text-slate-900"
                  : "border border-white/20 text-slate-200 hover:bg-white/10"
              }`}
            >
              {moduleName}
            </button>
          ))}
          <span className="ml-auto text-xs text-slate-300">{activeCards.length} cards</span>
        </div>
      ) : null}
      {activeDescription ? <p className="mb-3 text-xs text-slate-300">{activeDescription}</p> : null}

      {activeCards.length === 0 && modules.length > 0 ? (
        <p className="text-sm text-slate-300">No cards found for this category yet.</p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {visibleCards.map((card) => (
            <article key={card.id} className="rounded-xl border border-white/10 bg-slate-900/80 p-3">
              <p className="text-sm font-semibold text-white">{card.title}</p>
              <p className="mt-1 text-xs text-slate-300">{card.subtitle}</p>
              <p className="mt-2 text-xs text-cyan-200">{card.reason}</p>
            </article>
          ))}
        </div>
      )}

      {visibleCount < activeCards.length ? (
        <div className="mt-3">
          <button
            type="button"
            onClick={() => setVisibleCount((count) => count + 8)}
            className="rounded-md border border-white/20 px-3 py-1 text-sm text-slate-200 transition hover:bg-white/10"
          >
            Load More
          </button>
        </div>
      ) : null}
    </section>
  );
}

function TrackDiscoverySection(props: { cards: DiscoveryCard[] }) {
  return (
    <TabbedDiscoverySection
      title="Track Discovery"
      cards={props.cards}
      preferredOrder={["Forgotten Tracks", "Old Favorites", "Slow Burn Favorites", "Underrated Gems", "Former Obsessions"]}
      moduleDescriptions={{
        "Forgotten Tracks":
          "Long-gap tracks: not played for 120+ days, with at least 2 plays and at least 1 meaningful play.",
        "Old Favorites":
          "High-affinity older tracks: not played for 60+ days, 4+ plays, and 65%+ meaningful play ratio.",
        "Slow Burn Favorites":
          "Tracks with high meaningful ratio and sustained engagement over a long span between first and last play.",
        "Underrated Gems":
          "Tracks with a very high meaningful-play hit rate, but only low-to-moderate total play counts.",
        "Former Obsessions":
          "Tracks with deep historical engagement: 10+ plays, strong total listening time, and at least a 30-day gap.",
      }}
      includeOtherModules={false}
    />
  );
}

function ArtistDiscoverySection(props: { cards: DiscoveryCard[] }) {
  return (
    <TabbedDiscoverySection
      title="Artist Discovery"
      cards={props.cards}
      preferredOrder={["Artist Revival", "Still in Rotation", "Cross-Genre Bridge"]}
      moduleDescriptions={{
        "Artist Revival":
          "Artists with substantial past engagement (8+ plays) that you have not played in at least 60 days.",
        "Still in Rotation":
          "High-engagement artists you continue to play recently (low recency gap + strong meaningful-play ratio).",
        "Cross-Genre Bridge":
          "Artists in your history tagged with multiple genres, sorted by total listening time.",
      }}
    />
  );
}

function GenreDiscoverySection(props: { cards: DiscoveryCard[] }) {
  const hasUnknownGenre = props.cards.some((card) => card.kind === "genre" && card.title.trim().toLowerCase() === "unknown");

  return (
    <TabbedDiscoverySection
      title="Genre Discovery"
      cards={props.cards}
      preferredOrder={["Genre Time Capsule", "Genre Drift", "Genre Momentum", "Genre Staples"]}
      helperMessage={
        hasUnknownGenre
          ? "Some artists are still mapped to Unknown. Enrichment runs during finalize, and coverage can improve on future rebuilds."
          : "Genre enrichment is best-effort and may improve as the cache warms over time."
      }
      moduleDescriptions={{
        "Genre Time Capsule":
          "Genres whose listening peak was in a prior year, highlighting older eras you spent meaningful time in.",
        "Genre Drift":
          "Genres where prior listening is much higher than recent 90-day listening (2x+ and at least 1 hour prior).",
        "Genre Momentum":
          "Genres where recent 90-day listening is rising faster than historical prior listening.",
        "Genre Staples":
          "Genres with strong listening in both prior and recent periods, indicating consistent long-term presence.",
      }}
    />
  );
}

function ErasDraftSection(props: { eras: EraProfile[] }) {
  const maxHours = useMemo(
    () => Math.max(1, ...props.eras.map((era) => era.totalHours)),
    [props.eras],
  );

  return (
    <section className="rounded-2xl border border-white/20 bg-black/30 p-4 backdrop-blur">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-white">Eras (Draft)</h2>
        <p className="text-xs text-slate-300">First pass timeline: Track + Artist + Genre snapshots by era.</p>
      </div>

      {props.eras.length === 0 ? <p className="mt-3 text-sm text-slate-300">No era data yet. Finalize a dataset to generate this view.</p> : null}

      <div className="mt-3 grid gap-3 lg:grid-cols-3">
        {props.eras.map((era) => {
          const yearRange = era.startYear === era.endYear ? `${era.startYear}` : `${era.startYear}-${era.endYear}`;
          const topTrack = era.topTracks[0];
          const topArtist = era.topArtists[0];
          const topGenre = era.topGenres[0];
          const barPercent = Math.max(6, Math.round((era.totalHours / maxHours) * 100));

          return (
            <article key={era.id} className="rounded-xl border border-white/10 bg-slate-900/70 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-sm font-semibold text-white">{era.label}</p>
                <span className="text-xs text-cyan-200">{yearRange}</span>
              </div>

              <div className="mt-2 h-2 rounded bg-white/10">
                <div className="h-2 rounded bg-cyan-400/90" style={{ width: `${barPercent}%` }} />
              </div>

              <p className="mt-2 text-xs text-slate-300">
                {era.totalHours.toFixed(1)}h • {era.totalRows} rows
              </p>

              <p className="mt-2 text-xs text-slate-300">
                Top genre: <span className="text-white">{topGenre ? `${topGenre.genreName} (${topGenre.hoursPlayed.toFixed(1)}h)` : "—"}</span>
              </p>
              <p className="mt-1 text-xs text-slate-300">
                Top artist: <span className="text-white">{topArtist ? `${topArtist.artistName} (${topArtist.hoursPlayed.toFixed(1)}h)` : "—"}</span>
              </p>
              <p className="mt-1 text-xs text-slate-300">
                Top track: <span className="text-white">{topTrack ? `${topTrack.trackName} — ${topTrack.artistName}` : "—"}</span>
              </p>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function ExploreTable(props: {
  tab: ExploreTab;
  data: Array<TracksExploreRow | ArtistsExploreRow | GenresExploreRow>;
}) {
  const isTrackRow = (row: TracksExploreRow | ArtistsExploreRow | GenresExploreRow): row is TracksExploreRow =>
    "trackUri" in row;
  const isArtistRow = (row: TracksExploreRow | ArtistsExploreRow | GenresExploreRow): row is ArtistsExploreRow =>
    "artistName" in row && "topTrackNames" in row;
  const isGenreRow = (row: TracksExploreRow | ArtistsExploreRow | GenresExploreRow): row is GenresExploreRow =>
    "genreName" in row && "topArtistNames" in row;

  if (props.tab === "tracks") {
    const rows = props.data.filter(isTrackRow);
    if (rows.length === 0) {
      return <p className="text-sm text-slate-300">No rows found.</p>;
    }

    return (
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-cyan-300">
            <tr>
              <th className="px-2 py-2">Track</th>
              <th className="px-2 py-2">Artist</th>
              <th className="px-2 py-2">Hours</th>
              <th className="px-2 py-2">Plays</th>
              <th className="px-2 py-2">Genres</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.trackUri} className="border-t border-white/10 text-slate-200">
                <td className="px-2 py-2">{row.trackName}</td>
                <td className="px-2 py-2">{row.artistName}</td>
                <td className="px-2 py-2">{formatHours(row.totalMs)}</td>
                <td className="px-2 py-2">{row.playCount}</td>
                <td className="px-2 py-2">{row.genres.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (props.tab === "artists") {
    const rows = props.data.filter(isArtistRow);
    if (rows.length === 0) {
      return <p className="text-sm text-slate-300">No rows found.</p>;
    }

    return (
      <div className="overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="text-xs uppercase tracking-wide text-cyan-300">
            <tr>
              <th className="px-2 py-2">Artist</th>
              <th className="px-2 py-2">Hours</th>
              <th className="px-2 py-2">Plays</th>
              <th className="px-2 py-2">Genres</th>
              <th className="px-2 py-2">Top Tracks</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.artistName} className="border-t border-white/10 text-slate-200">
                <td className="px-2 py-2">{row.artistName}</td>
                <td className="px-2 py-2">{formatHours(row.totalMs)}</td>
                <td className="px-2 py-2">{row.playCount}</td>
                <td className="px-2 py-2">{row.genres.join(", ")}</td>
                <td className="px-2 py-2">{row.topTrackNames.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  const rows = props.data.filter(isGenreRow);
  if (rows.length === 0) {
    return <p className="text-sm text-slate-300">No rows found.</p>;
  }

  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-left text-sm">
        <thead className="text-xs uppercase tracking-wide text-cyan-300">
          <tr>
            <th className="px-2 py-2">Genre</th>
            <th className="px-2 py-2">Hours</th>
            <th className="px-2 py-2">Recent 90d</th>
            <th className="px-2 py-2">Prior</th>
            <th className="px-2 py-2">Dominant Era</th>
            <th className="px-2 py-2">Top Artists</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.genreName} className="border-t border-white/10 text-slate-200">
              <td className="px-2 py-2">{row.genreName}</td>
              <td className="px-2 py-2">{formatHours(row.totalMs)}</td>
              <td className="px-2 py-2">{formatHours(row.recent90dMs)}</td>
              <td className="px-2 py-2">{formatHours(row.priorMs)}</td>
              <td className="px-2 py-2">{row.dominantEra}</td>
              <td className="px-2 py-2">{row.topArtistNames.join(", ")}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function StudioApp() {
  const auth = useClientAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [isSigningUp, setIsSigningUp] = useState(false);

  const [datasetState, setDatasetState] = useState<DatasetStateResponse | null>(null);
  const [trackDiscovery, setTrackDiscovery] = useState<DiscoveryResponse>({ generatedAt: "", cards: [] });
  const [artistDiscovery, setArtistDiscovery] = useState<DiscoveryResponse>({ generatedAt: "", cards: [] });
  const [genreDiscovery, setGenreDiscovery] = useState<DiscoveryResponse>({ generatedAt: "", cards: [] });
  const [erasSummary, setErasSummary] = useState<ErasResponse>({ generatedAt: "", eras: [] });
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>("overview");

  const [tab, setTab] = useState<ExploreTab>("tracks");
  const [search, setSearch] = useState("");
  const [exploreRows, setExploreRows] = useState<Array<TracksExploreRow | ArtistsExploreRow | GenresExploreRow>>([]);
  const [exploreTotal, setExploreTotal] = useState(0);
  const [isExploreLoading, setIsExploreLoading] = useState(false);
  const [globalPendingApiCount, setGlobalPendingApiCount] = useState(0);

  const [statusMessage, setStatusMessage] = useState<string>("");
  const [isBusy, setIsBusy] = useState(false);
  const latestExploreRequestKey = useRef<string>("");
  const activeFinalizeJobId = useRef<string | null>(null);

  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);

  const waitForFinalizeJob = useCallback(
    async (token: string, jobId: string): Promise<ImportFinalizeJob> => {
      const startedAt = Date.now();
      const timeoutMs = 30 * 60 * 1000;
      const pollIntervalMs = 2000;

      while (Date.now() - startedAt < timeoutMs) {
        const job = await apiFetch<ImportFinalizeJob>(`/api/imports/jobs/${encodeURIComponent(jobId)}`, token, {
          method: "GET",
        });

        if (job.status === "succeeded") {
          return job;
        }

        if (job.status === "failed") {
          throw new Error(job.errorMessage ?? "Import build failed.");
        }

        const elapsedSeconds = Math.round((Date.now() - startedAt) / 1000);
        setStatusMessage(`Building dataset in background... (${elapsedSeconds}s elapsed)`);
        await new Promise((resolve) => window.setTimeout(resolve, pollIntervalMs));
      }

      throw new Error("Import is still processing. Please wait a bit and refresh.");
    },
    [],
  );

  const loadDashboardData = useCallback(
    async (token: string) => {
      const [datasetResult, tracksResult, artistsResult, genresResult, erasResult] = await Promise.allSettled([
        apiFetch<DatasetStateResponse>("/api/datasets/current", token, { method: "GET" }),
        apiFetch<DiscoveryResponse>("/api/discovery/tracks", token, { method: "GET" }),
        apiFetch<DiscoveryResponse>("/api/discovery/artists", token, { method: "GET" }),
        apiFetch<DiscoveryResponse>("/api/discovery/genres", token, { method: "GET" }),
        apiFetch<ErasResponse>("/api/eras", token, { method: "GET" }),
      ]);

      if (datasetResult.status === "rejected") {
        throw datasetResult.reason;
      }

      setDatasetState(datasetResult.value);

      if (tracksResult.status === "fulfilled") {
        setTrackDiscovery(tracksResult.value);
      }

      if (artistsResult.status === "fulfilled") {
        setArtistDiscovery(artistsResult.value);
      }

      if (genresResult.status === "fulfilled") {
        setGenreDiscovery(genresResult.value);
      }

      if (erasResult.status === "fulfilled") {
        setErasSummary(erasResult.value);
      }
    },
    [],
  );

  const loadExploreRows = useCallback(
    async (token: string, targetTab: ExploreTab, query: string) => {
      const requestKey = `${targetTab}::${query.trim().toLowerCase()}`;
      latestExploreRequestKey.current = requestKey;
      setIsExploreLoading(true);

      try {
        const payload = await apiFetch<ExplorePayload<TracksExploreRow | ArtistsExploreRow | GenresExploreRow>>(
          `/api/explore/${targetTab}?q=${encodeURIComponent(query)}&offset=0&limit=50`,
          token,
          { method: "GET" },
        );

        if (latestExploreRequestKey.current !== requestKey) {
          return;
        }

        setExploreRows(payload.rows);
        setExploreTotal(payload.total);
      } finally {
        if (latestExploreRequestKey.current === requestKey) {
          setIsExploreLoading(false);
        }
      }
    },
    [],
  );

  const resumeLatestFinalizeJobIfNeeded = useCallback(
    async (token: string) => {
      if (activeFinalizeJobId.current) {
        return;
      }

      const response = await apiFetch<LatestFinalizeJobResponse>("/api/imports/jobs/latest", token, {
        method: "GET",
      });
      const job = response.job;
      if (!job) {
        return;
      }

      if (job.status === "queued" || job.status === "running") {
        activeFinalizeJobId.current = job.jobId;
        setIsBusy(true);
        setStatusMessage(`Resuming import build (${job.status})...`);
        try {
          const completedJob = await waitForFinalizeJob(token, job.jobId);
          await loadDashboardData(token);
          await loadExploreRows(token, tab, search);
          const rowCount = completedJob.summary?.totalRows ?? 0;
          setStatusMessage(`Import complete (${rowCount} rows). Rediscovery cards are refreshed.`);
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : "Import build failed.";
          setStatusMessage(message);
        } finally {
          activeFinalizeJobId.current = null;
          setIsBusy(false);
        }
      } else if (job.status === "failed" && job.errorMessage) {
        setStatusMessage(`Last import failed: ${job.errorMessage}`);
      }
    },
    [loadDashboardData, loadExploreRows, search, tab, waitForFinalizeJob],
  );

  useEffect(() => {
    if (!auth.idToken) {
      return;
    }

    loadDashboardData(auth.idToken).catch((error) => {
      const message = error instanceof Error ? error.message : "Failed to load dashboard data.";
      setStatusMessage(message);
    });
  }, [auth.idToken, loadDashboardData]);

  useEffect(() => {
    if (!auth.idToken || workspaceTab !== "explorer") {
      setIsExploreLoading(false);
      return;
    }

    setIsExploreLoading(true);
    const timer = window.setTimeout(() => {
      loadExploreRows(auth.idToken as string, tab, search).catch((error) => {
        const message = error instanceof Error ? error.message : "Failed to load explorer rows.";
        setStatusMessage(message);
      });
    }, 200);

    return () => window.clearTimeout(timer);
  }, [auth.idToken, loadExploreRows, search, tab, workspaceTab]);

  useEffect(() => {
    if (!auth.idToken) {
      return;
    }

    resumeLatestFinalizeJobIfNeeded(auth.idToken).catch(() => undefined);
  }, [auth.idToken, resumeLatestFinalizeJobIfNeeded]);

  useEffect(() => {
    const unsubscribe = subscribeToApiRequestActivity((pendingCount) => {
      setGlobalPendingApiCount(pendingCount);
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    setExploreRows([]);
    setExploreTotal(0);
  }, [tab]);

  const handleImport = useCallback(async () => {
    if (!auth.idToken) {
      return;
    }

    if (!hasFirebaseClientConfig) {
      setStatusMessage("Missing Firebase client configuration. Set NEXT_PUBLIC_FIREBASE_* vars.");
      return;
    }

    if (selectedFiles.length === 0) {
      setStatusMessage("Select one or more Spotify JSON files first.");
      return;
    }

    setIsBusy(true);

    try {
      setStatusMessage("Creating import session...");

      const createResponse = await apiFetch<CreateImportResponse>("/api/imports/create", auth.idToken, {
        method: "POST",
        body: JSON.stringify({
          files: selectedFiles.map((file) => ({
            name: file.name,
            size: file.size,
            contentType: file.type || "application/json",
          })),
        }),
      });

      const uploadByName = new Map(createResponse.uploadTargets.map((target) => [target.fileName, target.storagePath]));
      const storage = getClientStorage();

      for (const file of selectedFiles) {
        const storagePath = uploadByName.get(file.name);
        if (!storagePath) {
          continue;
        }

        setStatusMessage(`Uploading ${file.name}...`);
        const uploadRef = ref(storage, storagePath);
        await uploadBytes(uploadRef, file, {
          contentType: file.type || "application/json",
        });
      }

      setStatusMessage("Finalizing ingest and generating discovery artifacts...");

      const finalizeResponse = await apiFetch<FinalizeImportResponse>("/api/imports/finalize", auth.idToken, {
        method: "POST",
        body: JSON.stringify({
          importId: createResponse.importId,
        }),
      });

      activeFinalizeJobId.current = finalizeResponse.jobId;
      setStatusMessage("Finalize job queued. Building dataset in background...");
      const completedJob = await waitForFinalizeJob(auth.idToken, finalizeResponse.jobId);

      await loadDashboardData(auth.idToken);
      await loadExploreRows(auth.idToken, tab, search);

      const rowCount = completedJob.summary?.totalRows ?? 0;
      setStatusMessage(`Import complete (${rowCount} rows). Rediscovery cards are refreshed.`);
      setSelectedFiles([]);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : "Import failed.";
      setStatusMessage(message);
    } finally {
      activeFinalizeJobId.current = null;
      setIsBusy(false);
    }
  }, [auth.idToken, loadDashboardData, loadExploreRows, search, selectedFiles, tab, waitForFinalizeJob]);

  if (!hasFirebaseClientConfig) {
    return (
      <main className="min-h-screen bg-slate-900 p-6 text-slate-100">
        <section className="mx-auto max-w-4xl rounded-2xl border border-amber-300/40 bg-amber-950/50 p-6">
          <h1 className="text-2xl font-semibold">Spotify Farewell Studio</h1>
          <p className="mt-3 text-sm text-amber-100">
            Firebase client variables are missing. Add NEXT_PUBLIC_FIREBASE_API_KEY, AUTH_DOMAIN, PROJECT_ID,
            STORAGE_BUCKET, APP_ID, and MESSAGING_SENDER_ID in `.env.local`.
          </p>
        </section>
      </main>
    );
  }

  if (auth.loading) {
    return (
      <main className="min-h-screen bg-slate-900 p-6 text-slate-100">
        <p className="mx-auto max-w-4xl">Loading authentication...</p>
      </main>
    );
  }

  if (!auth.user) {
    return (
      <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950 px-4 py-8 text-slate-100">
        <section className="mx-auto max-w-lg rounded-2xl border border-white/20 bg-slate-900/80 p-6 backdrop-blur">
          <h1 className="text-3xl font-semibold">Spotify Farewell Studio</h1>
          <p className="mt-2 text-sm text-slate-300">
            Sign in with Google or email to access your private Spotify-to-Tidal rediscovery workspace.
          </p>

          <div className="mt-6 space-y-3">
            <button
              type="button"
              onClick={() => auth.signInWithGoogle().catch(() => undefined)}
              className="w-full rounded-lg bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-950 transition hover:bg-cyan-400"
            >
              Sign In With Google
            </button>

            <div className="grid gap-2">
              <input
                className="rounded-lg border border-white/20 bg-black/20 px-3 py-2 text-sm"
                placeholder="Email"
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
              <input
                className="rounded-lg border border-white/20 bg-black/20 px-3 py-2 text-sm"
                placeholder="Password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                onClick={() => {
                  const action = isSigningUp ? auth.signUpWithEmail : auth.signInWithEmail;
                  action(email, password).catch(() => undefined);
                }}
                className="rounded-lg border border-cyan-300/40 px-4 py-2 text-sm font-semibold text-cyan-200 transition hover:bg-cyan-900/30"
              >
                {isSigningUp ? "Create Account" : "Sign In With Email"}
              </button>
              <button
                type="button"
                onClick={() => setIsSigningUp((value) => !value)}
                className="text-left text-xs text-slate-400 underline underline-offset-4"
              >
                {isSigningUp ? "Already have an account? Switch to sign in." : "Need an account? Switch to sign up."}
              </button>
            </div>
          </div>

          {auth.error ? <p className="mt-4 text-sm text-rose-300">{auth.error}</p> : null}
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-cyan-950 px-4 py-6 text-slate-100">
      {globalPendingApiCount > 0 ? (
        <div className="pointer-events-none fixed right-4 top-4 z-50 rounded-full border border-cyan-300/40 bg-slate-950/90 px-3 py-1 text-xs text-cyan-200 shadow-lg shadow-cyan-950/40 backdrop-blur">
          <span className="inline-flex items-center gap-2">
            <span className="h-3 w-3 animate-spin rounded-full border-2 border-cyan-300 border-t-transparent" />
            API loading ({globalPendingApiCount})
          </span>
        </div>
      ) : null}
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="rounded-2xl border border-white/20 bg-black/25 p-4 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-2xl font-semibold">Spotify Farewell Studio</h1>
              <p className="text-sm text-slate-300">
                Track + Artist + Genre rediscovery studio for your Spotify to Tidal transition.
              </p>
            </div>

            <div className="flex items-center gap-2 text-sm">
              <span className="text-cyan-200">{auth.user.email ?? auth.user.uid}</span>
              <button
                type="button"
                onClick={() => auth.signOutUser().catch(() => undefined)}
                className="rounded-md border border-white/20 px-3 py-1 text-slate-200 transition hover:bg-white/10"
              >
                Sign Out
              </button>
            </div>
          </div>

          {datasetState?.hasDataset ? (
            <p className="mt-3 text-xs text-slate-300">
              Active dataset: <span className="text-cyan-200">{datasetState.datasetId}</span> •
              {" "}{datasetState.summary?.totalRows ?? 0} rows •
              {" "}{datasetState.summary?.uniqueTracks ?? 0} tracks •
              {" "}{datasetState.summary?.uniqueArtists ?? 0} artists •
              {" "}{datasetState.summary?.uniqueGenres ?? 0} genres
            </p>
          ) : (
            <p className="mt-3 text-xs text-amber-200">No dataset yet. Upload your Spotify JSON files to begin.</p>
          )}
        </header>

        <section className="rounded-2xl border border-white/20 bg-black/30 p-4 backdrop-blur">
          <h2 className="text-lg font-semibold text-white">Import Spotify History</h2>
          <p className="mt-1 text-sm text-slate-300">
            Upload your `Streaming_History_*.json` files. The ingest step normalizes events, enriches artist genres,
            builds SQLite artifacts, and generates rediscovery cards.
          </p>

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <input
              type="file"
              multiple
              accept=".json,application/json"
              onChange={(event) => setSelectedFiles(Array.from(event.target.files ?? []))}
              className="max-w-full rounded-md border border-white/20 bg-black/20 px-3 py-2 text-sm"
            />
            <button
              type="button"
              disabled={isBusy}
              onClick={() => handleImport().catch(() => undefined)}
              className="rounded-md bg-cyan-500 px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-cyan-400 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isBusy ? "Working..." : "Upload + Build Dataset"}
            </button>
          </div>

          {selectedFiles.length > 0 ? (
            <p className="mt-2 text-xs text-slate-300">Selected: {selectedFiles.map((file) => file.name).join(", ")}</p>
          ) : null}
          {statusMessage ? <p className="mt-2 text-sm text-cyan-200">{statusMessage}</p> : null}
        </section>

        <section className="rounded-2xl border border-white/20 bg-black/30 p-4 backdrop-blur">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-white">Workspace</h2>
            <div className="flex items-center gap-2">
              {(["overview", "explorer"] as WorkspaceTab[]).map((candidate) => (
                <button
                  key={candidate}
                  type="button"
                  onClick={() => setWorkspaceTab(candidate)}
                  className={`rounded-md px-3 py-1 text-sm capitalize transition ${
                    candidate === workspaceTab
                      ? "bg-cyan-500 text-slate-900"
                      : "border border-white/20 text-slate-200 hover:bg-white/10"
                  }`}
                >
                  {candidate}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-2 text-xs text-slate-300">
            {workspaceTab === "overview"
              ? "Overview focuses on rediscovery modules and era snapshots."
              : "Explorer is a dedicated deep-dive view for searching tracks, artists, and genres."}
          </p>
        </section>

        {workspaceTab === "overview" ? (
          <>
            <ErasDraftSection eras={erasSummary.eras} />

            <div className="space-y-4">
              <TrackDiscoverySection cards={trackDiscovery.cards} />
              <ArtistDiscoverySection cards={artistDiscovery.cards} />
              <GenreDiscoverySection cards={genreDiscovery.cards} />
            </div>

            <section className="rounded-2xl border border-white/20 bg-black/30 p-4 backdrop-blur">
              <h2 className="text-lg font-semibold text-white">Non-Track Content Views</h2>
              <p className="mt-1 text-sm text-slate-300">
                Episodes, audiobooks, and video listens stay separate from music rediscovery logic.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-3">
                <article className="rounded-xl border border-white/10 bg-slate-900/70 p-3">
                  <p className="text-xs uppercase tracking-wide text-cyan-300">Episodes</p>
                  <p className="mt-1 text-2xl font-semibold text-white">{datasetState?.summary?.episodeRows ?? 0}</p>
                </article>
                <article className="rounded-xl border border-white/10 bg-slate-900/70 p-3">
                  <p className="text-xs uppercase tracking-wide text-cyan-300">Audiobooks</p>
                  <p className="mt-1 text-2xl font-semibold text-white">{datasetState?.summary?.audiobookRows ?? 0}</p>
                </article>
                <article className="rounded-xl border border-white/10 bg-slate-900/70 p-3">
                  <p className="text-xs uppercase tracking-wide text-cyan-300">Video</p>
                  <p className="mt-1 text-2xl font-semibold text-white">{datasetState?.summary?.videoRows ?? 0}</p>
                </article>
              </div>
            </section>
          </>
        ) : (
          <section className="rounded-2xl border border-white/20 bg-black/30 p-4 backdrop-blur">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold text-white">Explorer</h2>
              <div className="flex items-center gap-2">
                {(["tracks", "artists", "genres"] as ExploreTab[]).map((candidate) => (
                  <button
                    key={candidate}
                    type="button"
                    onClick={() => setTab(candidate)}
                    className={`rounded-md px-3 py-1 text-sm transition ${
                      candidate === tab
                        ? "bg-cyan-500 text-slate-900"
                        : "border border-white/20 text-slate-200 hover:bg-white/10"
                    }`}
                  >
                    {candidate}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={`Search ${tab}`}
                className="w-full max-w-sm rounded-md border border-white/20 bg-black/20 px-3 py-2 text-sm"
              />
              <p className="text-xs text-slate-300">{isExploreLoading ? `Loading ${tab}...` : `${exploreTotal} matching rows`}</p>
            </div>

            <div className="mt-3">
              {isExploreLoading ? <p className="mb-2 text-xs text-cyan-200">Fetching latest {tab} explorer rows...</p> : null}
              <ExploreTable tab={tab} data={exploreRows} />
            </div>
          </section>
        )}
      </div>
    </main>
  );
}
