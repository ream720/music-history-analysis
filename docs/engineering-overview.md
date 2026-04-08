# Spotify Farewell Studio - Engineering Overview

Last updated: 2026-04-05

## 1) System Summary

Spotify Farewell Studio is a private Next.js application for uploading Spotify Extended Streaming History JSON files and generating rediscovery insights across tracks, artists, and genres.

The app is auth-gated with Firebase Auth and stores user data in Firebase Storage (not Firestore). Import processing builds a per-import SQLite dataset plus JSON artifacts used by the UI.

## 2) Technology Stack

- Frontend + API framework: Next.js 16 (App Router), React 19, TypeScript
- Auth + storage backend: Firebase Auth (Google + Email), Firebase Storage
- Server-side data engine: SQLite (`better-sqlite3`)
- Validation: `zod`
- Testing: Vitest
- Build/lint/typecheck: Next build, ESLint, TypeScript

## 3) High-Level Architecture

1. User signs in with Firebase Auth in the browser.
2. Browser calls `POST /api/imports/create` to create an import session.
3. Browser uploads one or many JSON files directly to Firebase Storage paths returned by create.
4. Browser calls `POST /api/imports/finalize`, which now enqueues an async finalize job.
5. Browser polls `GET /api/imports/jobs/{jobId}` until `succeeded` or `failed`.
6. On success, UI reads dataset/discovery/explorer endpoints and renders analytics.

## 4) Internal API Surface

- `POST /api/imports/create`
  - Auth required.
  - Accepts selected file descriptors.
  - Returns `importId` + per-file upload targets.

- `POST /api/imports/finalize`
  - Auth required.
  - Accepts `{ importId }`.
  - Returns `202` with queued job metadata (`jobId`, `status`, `createdAt`).

- `GET /api/imports/jobs/{jobId}`
  - Auth required.
  - Returns async finalize job status (`queued|running|succeeded|failed`) and result metadata.

- `GET /api/datasets/current`
  - Returns active dataset pointer + dataset summary (if present).

- `GET /api/discovery/{tracks|artists|genres}`
  - Returns DiscoveryCard collections for each dimension.

- `GET /api/explore/{tracks|artists|genres}?q=&offset=&limit=`
  - Returns paginated explorer rows by entity.

## 5) External APIs Called

### Firebase SDK usage

- Firebase client SDK:
  - User auth state and sign-in flows.
  - Direct browser upload to Firebase Storage.
- Firebase Admin SDK:
  - Verify Firebase ID tokens in API routes.
  - Read/write Firebase Storage objects for manifests, derived artifacts, and job state.

### Genre enrichment providers (best-effort)

The enrichment worker currently attempts providers in this order:

1. MusicBrainz artist tags
2. Wikidata genre claims (`P136`)
3. iTunes artist search (`primaryGenreName`)
4. Fallback: `Unknown`

No Spotify Web API calls are currently implemented in v1.

## 6) Storage Contracts and Data Model

### Raw import paths

- `users/{uid}/imports/{importId}/manifest.json`
- `users/{uid}/raw/{importId}/{fileName}.json`

### Async finalize job paths

- `users/{uid}/imports/jobs/{jobId}.json`

### Derived dataset paths

- `users/{uid}/derived/active-dataset.json`
- `users/{uid}/derived/genre-enrichment-cache.json`
- `users/{uid}/derived/{datasetId}/spotify.db`
- `users/{uid}/derived/{datasetId}/summary/dataset-summary.json`
- `users/{uid}/derived/{datasetId}/summary/explore-tracks.json`
- `users/{uid}/derived/{datasetId}/summary/explore-artists.json`
- `users/{uid}/derived/{datasetId}/summary/explore-genres.json`
- `users/{uid}/derived/{datasetId}/discovery/tracks.json`
- `users/{uid}/derived/{datasetId}/discovery/artists.json`
- `users/{uid}/derived/{datasetId}/discovery/genres.json`

### SQLite normalized tables

- `events`
- `tracks`
- `track_artists`
- `artists`
- `artist_genres`
- `genres`

## 7) Async Finalize Job Behavior

- Finalize is implemented as an in-process background task launcher.
- Job state is persisted in Storage, so status can be polled by the UI.
- Job lifecycle:
  - `queued` -> `running` -> `succeeded|failed`
- On success:
  - Finalize builds SQLite + summary/discovery artifacts.
  - `active-dataset.json` is updated.
- On failure:
  - Error text is written to `errorMessage` in job record.

## 8) Performance and Tuning

Primary cost drivers during finalize:

- JSON parse + normalization of large event arrays.
- Genre enrichment network calls and rate-limited retries.
- SQLite aggregation and artifact writes.

Tuning env vars:

- `MEANINGFUL_PLAY_MS` (default `30000`)
- `MAX_GENRE_LOOKUPS` (default `.env.example` is `600`; local runs may raise this for better coverage)

Higher `MAX_GENRE_LOOKUPS` reduces `Unknown` genre share but increases finalize duration.

## 9) Security and Access Isolation

- API routes require authenticated Firebase ID token.
- Storage paths are namespaced by `uid`.
- Storage rules enforce per-user read/write isolation under `users/{uid}/...`.
- Sensitive server credentials are env-only:
  - `FIREBASE_CLIENT_EMAIL`
  - `FIREBASE_PRIVATE_KEY`
- `ip_addr` from Spotify source data is not surfaced in user-facing discovery output.

## 10) Current Limits and Known Gaps

- Async jobs are in-process (not yet durable worker/queue infra).
- If the app process restarts mid-job, automatic resume logic is still a backlog item.
- Sequential imports currently create a new dataset; append/merge mode is not implemented yet.
- Genre enrichment remains best-effort; some long-tail artists still resolve to `Unknown`.

## 11) Operational Commands

From project root:

```bash
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

Deploy storage rules:

```bash
npx -y firebase-tools@latest deploy --only storage --project asdefasdf-aad2f
```
