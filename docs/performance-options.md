# Spotify Farewell Studio - Performance Options

Last updated: 2026-04-05

## Purpose

Track practical options to reduce end-to-end import/finalize time while preserving genre quality and reliability.

## Current Performance Reality

Observed long finalize times (for full-history imports) are expected with current enrichment behavior:

- Genre lookups are currently sequential per artist.
- Each artist lookup includes intentional waits between providers.
- Each lookup can call multiple external APIs with retries.
- `MAX_GENRE_LOOKUPS` directly scales runtime.

At high lookup counts (for example `MAX_GENRE_LOOKUPS=1500`), finalize can take many minutes.

## Where Time Is Spent

1. Upload time for large JSON files.
2. Parsing + normalization of all events into SQLite.
3. Genre enrichment HTTP calls and retry/backoff loops.
4. Artifact write-out (SQLite + summary/discovery JSON).

## Option Catalog (Prioritized)

## A) High Impact, Low/Medium Effort (Recommended First)

### 1. Bounded-concurrency genre enrichment

- What: Enrich artists concurrently with a small worker pool (for example 4-8 workers), with provider-aware throttling.
- Why: Largest expected runtime win; current path is serial.
- Expected impact: 2x to 5x faster enrichment wall-clock for large runs.
- Risks: Need careful rate-limit handling to avoid provider blocks.

### 2. Progressive results + enrichment progress tracker

- What: Publish core dataset artifacts immediately (tracks/artists/events stats), then enrich genres in background and continuously update discovery/explorer artifacts.
- UX behavior:
  - Users can explore primary data quickly.
  - UI shows a visible enrichment state: `% complete`, artists processed, unknown coverage trend, last update time.
  - Users can either continue browsing or wait for final enrichment quality.
- Why: Dramatically reduces perceived waiting and avoids "blank dashboard until done."
- Expected impact: Big UX improvement with lower time-to-first-insight, even when full enrichment still takes time.
- Risks: Requires clear "partial vs complete" state labeling so users understand data quality while enrichment is running.

### 3. Two-phase enrichment strategy

- What: Phase 1 enrich top artists by playtime first (fast, high-value), mark dataset complete; Phase 2 backfill long-tail artists asynchronously.
- Why: User sees usable insights much earlier.
- Expected impact: Time-to-first-results drastically lower.
- Risks: Temporary partial genre coverage in early view.

### 4. Separate fallback cache TTLs

- What: Keep successful provider results fresh for long TTL, but fallback `Unknown` entries on shorter TTL (for example 7-30 days).
- Why: Enables gradual improvement over time without re-querying every artist every run.
- Expected impact: Better long-term coverage with controlled network cost.
- Risks: Slightly higher background lookup volume.

### 5. Persist and resume async jobs on restart

- What: Add durable worker-resume logic so in-progress jobs continue after process restarts.
- Why: Prevents losing long-running work.
- Expected impact: Reliability gain; avoids repeated long runs.
- Risks: Requires startup job scanner and lock/lease logic.

## B) Medium Impact, Medium Effort

### 5. Global genre knowledge cache (cross-user)

- What: Shared cache of artist -> genres at app/project scope, reused across users.
- Why: Avoid repeated external lookups for common artists.
- Expected impact: Significant speedup for popular artists and repeated imports.
- Risks: Cache governance/versioning and provenance controls.

### 6. Incremental append/merge imports

- What: Allow sequential imports to append new events and only enrich new/changed artists.
- Why: Avoid full rebuild cost for each new data drop.
- Expected impact: Big speedup for ongoing usage after initial backfill.
- Risks: Dedupe correctness and migration complexity.

### 7. Better progress telemetry

- What: Store per-stage counters/timestamps (parse %, artists enriched, artifacts written).
- Why: Reduces perceived slowness and supports ETA.
- Expected impact: UX and operator confidence improvement.
- Risks: Extra instrumentation surface.

## C) Zip Upload Support - Is It Worth It?

Short answer: **possibly useful for UX and upload overhead, but not a silver bullet for finalize time**.

### Potential benefits

- Single file upload UX instead of selecting many JSON files.
- Lower network transfer size (compressed payload).
- Fewer upload operations and less client-side friction.

### Potential downsides

- Server must download and decompress archive before parsing.
- Security hardening needed (zip bomb checks, max extracted size, file-count limits, path traversal guards).
- Parsing/enrichment work still remains, so finalize CPU/network cost does not disappear.

### Recommendation

- Add zip support as an optional ingestion path for convenience.
- Keep existing multi-file JSON path for simplicity and fallback.
- Treat zip support as UX optimization, not core runtime optimization.

## D) Longer-Term Architecture Options

### 8. Queue + worker architecture

- What: Move finalize processing to a dedicated worker (Cloud Run/Tasks/PubSub).
- Why: Better scaling, retry control, and durability for long jobs.
- Expected impact: Reliability and throughput for many users/imports.
- Risks: Operational complexity and infrastructure cost.

### 9. Provider expansion with policy controls

- What: Add more metadata providers with confidence scoring and source attribution.
- Why: Improve unknown coverage without overloading one provider.
- Expected impact: Better genre completeness over time.
- Risks: More integration maintenance.

## Proposed Execution Plan (Next 3 Steps)

1. Implement bounded-concurrency enrichment (Option A1).
2. Implement progressive results + enrichment tracker (Option A2).
3. Add two-phase enrichment prioritization for top artists first (Option A3).

These three changes should meaningfully reduce perceived and actual wait time without requiring platform migration first.

## Decision Log

- 2026-04-05: Async finalize job queue/polling implemented.
- 2026-04-05: iTunes fallback added after MusicBrainz/Wikidata.
- 2026-04-05: `MAX_GENRE_LOOKUPS` increased for higher genre coverage (at cost of longer finalize time).
