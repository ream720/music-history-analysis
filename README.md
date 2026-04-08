# Spotify Farewell Studio

Private Next.js app for rediscovering your Spotify history while migrating to Tidal.

## What This Builds

- Firebase Auth-gated app (`Google + Email`)
- Firebase Storage raw + derived artifact paths
- Ingest pipeline: Spotify JSON -> normalized SQLite + summary/discovery JSON artifacts
- Co-equal discovery surfaces for tracks, artists, and genres
- Genre enrichment via open metadata providers (MusicBrainz -> Wikidata -> iTunes fallback) with cache

## Data Contracts

### Raw Uploads

- `users/{uid}/raw/{importId}/{fileName}.json`

### Derived Artifacts

- `users/{uid}/derived/{datasetId}/spotify.db`
- `users/{uid}/derived/{datasetId}/summary/dataset-summary.json`
- `users/{uid}/derived/{datasetId}/summary/explore-{tracks|artists|genres}.json`
- `users/{uid}/derived/{datasetId}/summary/eras.json`
- `users/{uid}/derived/{datasetId}/discovery/{tracks|artists|genres}.json`
- `users/{uid}/derived/active-dataset.json`
- `users/{uid}/derived/genre-enrichment-cache.json`

## API Endpoints

- `POST /api/imports/create`
- `POST /api/imports/finalize` (queues async build job)
- `GET /api/imports/jobs/{jobId}`
- `GET /api/imports/jobs/latest`
- `GET /api/datasets/current`
- `GET /api/discovery/tracks`
- `GET /api/discovery/artists`
- `GET /api/discovery/genres`
- `GET /api/eras`
- `GET /api/explore/[tracks|artists|genres]?q=&offset=&limit=`

## Setup

1. Install dependencies:

```bash
pnpm install
```

2. Copy env template and fill values:

```bash
cp .env.example .env.local
```

3. In Firebase Console:
- Enable Auth providers: Google + Email/Password
- Configure Storage bucket
- Apply `storage.rules` (or run `npx -y firebase-tools@latest deploy --only storage`)

4. Run locally:

```bash
pnpm dev
```

## Notes

- `MEANINGFUL_PLAY_MS` defaults to `30000`.
- Genre enrichment is best-effort; missing lookups become `Unknown`.
- No Spotify API usage in v1.
- Playlist import adapter scaffold lives at `src/lib/server/playlist-adapters.ts` for future file support.

## Testing

```bash
pnpm test
```

## Deploy

- Recommended: Vercel for app hosting + Firebase Auth/Storage backend.

## Engineering Docs

- See [`docs/engineering-overview.md`](docs/engineering-overview.md) for architecture, API contracts, enrichment providers, async finalize flow, and operations details.
- See [`docs/performance-options.md`](docs/performance-options.md) for runtime optimization options, zip-upload tradeoffs, and prioritized performance roadmap.
- See [`docs/eras-draft.md`](docs/eras-draft.md) for the first-pass timeline/eras design and implementation notes.
