# Eras View (First Pass Draft)

## Goal

Introduce a timeline-style rediscovery surface that combines Track, Artist, and Genre signals by listening era.

## Current Implementation (v0 Draft)

- Era data is generated during finalize and stored at:
  - `users/{uid}/derived/{datasetId}/summary/eras.json`
- API:
  - `GET /api/eras`
- UI:
  - `Eras (Draft)` section on the dashboard.

## Era Construction

- Source: `dataset-summary.json` `yearBreakdown`.
- Years are sorted and split into up to 3 contiguous windows:
  - `Early Era`
  - `Middle Era`
  - `Recent Era`
- For smaller histories:
  - 2 windows: `Earlier Era`, `Recent Era`
  - 1 window: `All Years`

## Per-Era Signals

For each era window, the pipeline computes:

- `totalRows`
- `totalHours`
- `topTracks` (by summed `ms_played`)
- `topArtists` (by summed `ms_played`)
- `topGenres` (by summed `ms_played` via `events` x `artist_genres`)

## Why This Draft Is Useful

- Gives immediate chronology context before full timeline analytics exist.
- Reuses existing pipeline data model and avoids extra services.
- Produces deterministic, cacheable output as part of finalize artifacts.

## Known Limitations

- Fixed era splitting by year count, not by behavioral transitions yet.
- Top lists are hour-weighted only (no novelty/diversity scoring yet).
- No explicit cross-era comparison metrics in this draft.

## Next Iterations

- Add transition metrics:
  - artist carry-over rate era-to-era
  - genre churn and retention
  - first-seen vs returning tracks/artists
- Add era selectors/filters that drive Explorer views.
- Add richer visuals:
  - stacked genre bands over time
  - era comparison cards
  - “what changed” summaries between eras
