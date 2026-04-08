# Spotify Farewell Studio Backlog

Last updated: 2026-04-05

## Now

- [ ] Rotate exposed Firebase service account key in Google Cloud IAM.
- [ ] Update `.env.local` with the new `FIREBASE_PRIVATE_KEY` after rotation.
- [ ] Delete/disable the old leaked service account key.
- [ ] Add all Firebase env vars to Vercel Project Settings (Preview + Production):
  - [ ] `NEXT_PUBLIC_FIREBASE_API_KEY`
  - [ ] `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
  - [ ] `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
  - [ ] `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
  - [ ] `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
  - [ ] `NEXT_PUBLIC_FIREBASE_APP_ID`
  - [ ] `FIREBASE_PROJECT_ID`
  - [ ] `FIREBASE_STORAGE_BUCKET`
  - [ ] `FIREBASE_CLIENT_EMAIL`
  - [ ] `FIREBASE_PRIVATE_KEY`
  - [ ] `MEANINGFUL_PLAY_MS`
  - [ ] `MAX_GENRE_LOOKUPS`
- [ ] Enable Firebase Auth providers in Console:
  - [ ] Google
  - [ ] Email/Password
- [x] Deploy `storage.rules`.
- [ ] Run an end-to-end smoke test on deployed app:
  - [ ] Sign in
  - [ ] Upload at least one Spotify JSON file
  - [ ] Finalize import
  - [ ] Verify tracks, artists, and genres discovery panels render
- [x] Stabilize Explorer tab switching (`tracks`/`artists`/`genres`) to prevent row-shape crash.
- [x] Implement async finalize with background job queue + polling endpoint.
- [ ] Improve import progress UX with explicit statuses (`queued`, `running`, `succeeded`, `failed`) and timestamps.
- [ ] Implement progressive results mode: publish core stats/explorer early while genre enrichment continues in background.
- [ ] Add enrichment progress tracker in UI (`artists processed`, `% coverage`, `unknown share`, `last updated`).
- [ ] Add completion notifications (email) for long-running async finalize jobs.
- [x] Add timeout/resume UX: if user refreshes mid-job, recover current job and continue polling.

## Next

- [ ] Add empty/error UX states for discovery and explorer pages (friendly messaging + recovery CTA).
- [ ] Add progress UI for import/enrichment (file count, processing stage, completion time).
- [ ] Show estimated remaining time for async finalize based on row/artist counts.
- [ ] Add confidence badges for genre enrichment (`Resolved`, `Unknown`, `Partial`).
- [ ] Improve explorer filters (time-range presets + minimum playtime toggle).
- [ ] Enhance Genre Discovery with era-aware analysis:
  - [ ] Add year/era genre breakdown view (`by year`, `by era`, `trend shift`).
  - [x] Prototype an `Eras` section that combines Track + Artist + Genre signals in one timeline-style experience.
  - [ ] Define UX copy for era windows (e.g., `Early Years`, `Middle Era`, `Recent Era`) and transition rules.
- [ ] Add export action for rediscovery cards (`JSON` download).
- [ ] Add playlist import adapter implementation (scaffold already exists).
- [ ] Support multi-import merge mode (append new files to existing dataset with de-dupe).

## Later

- [ ] Persist and compare multiple datasets (e.g., pre/post period analysis).
- [ ] Add "Tidal transfer shortlist" workflow from favorite rediscovery cards.
- [ ] Add scheduled refresh job for enrichment cache improvements.
- [ ] Add optional Spotify API integration experiments (explicitly opt-in).
- [ ] Add analytics dashboard for long-term listening drift and rediscovery outcomes.
