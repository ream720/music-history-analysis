export type ContentKind = "track" | "video" | "episode" | "audiobook" | "unknown";

export interface NormalizedPlayEvent {
  ts: string;
  tsUnix: number;
  year: number;
  month: number;
  day: number;
  contentKind: ContentKind;
  msPlayed: number;
  platform: string | null;
  connCountry: string | null;
  reasonStart: string | null;
  reasonEnd: string | null;
  shuffle: boolean;
  skipped: boolean;
  offline: boolean;
  incognitoMode: boolean;
  trackUri: string | null;
  trackName: string | null;
  artistName: string | null;
  albumName: string | null;
  episodeName: string | null;
  episodeShowName: string | null;
  episodeUri: string | null;
  audiobookTitle: string | null;
  audiobookUri: string | null;
  audiobookChapterTitle: string | null;
  audiobookChapterUri: string | null;
}

export interface ArtistProfile {
  artistName: string;
  totalMs: number;
  playCount: number;
  meaningfulPlayCount: number;
  firstPlayed: string;
  lastPlayed: string;
  genres: string[];
  topTracks: Array<{
    trackUri: string;
    trackName: string;
    totalMs: number;
    playCount: number;
  }>;
}

export interface GenreProfile {
  genreName: string;
  totalMs: number;
  playCount: number;
  recent90dMs: number;
  priorMs: number;
  dominantEra: string;
  topArtists: Array<{
    artistName: string;
    totalMs: number;
  }>;
  topTracks: Array<{
    trackUri: string;
    trackName: string;
    artistName: string;
    totalMs: number;
  }>;
}

export interface EraTopTrack {
  trackName: string;
  artistName: string;
  hoursPlayed: number;
}

export interface EraTopArtist {
  artistName: string;
  hoursPlayed: number;
}

export interface EraTopGenre {
  genreName: string;
  hoursPlayed: number;
}

export interface EraProfile {
  id: string;
  label: string;
  startYear: number;
  endYear: number;
  totalRows: number;
  totalHours: number;
  years: Array<{
    year: number;
    rows: number;
    hoursPlayed: number;
  }>;
  topTracks: EraTopTrack[];
  topArtists: EraTopArtist[];
  topGenres: EraTopGenre[];
}

export interface ErasResponse {
  generatedAt: string;
  eras: EraProfile[];
}

export type DiscoveryEntityKind = "track" | "artist" | "genre";

export interface DiscoveryCard {
  id: string;
  module: string;
  kind: DiscoveryEntityKind;
  title: string;
  subtitle: string;
  reason: string;
  confidence: number;
  recencyGapDays: number;
  stats: Record<string, number | string | boolean | null>;
}

export interface DatasetSummary {
  datasetId: string;
  importId: string;
  createdAt: string;
  totalRows: number;
  trackRows: number;
  videoRows: number;
  episodeRows: number;
  audiobookRows: number;
  unknownRows: number;
  meaningfulRows: number;
  invalidRows: number;
  firstTs: string | null;
  lastTs: string | null;
  totalMsPlayed: number;
  uniqueTracks: number;
  uniqueArtists: number;
  uniqueGenres: number;
  yearBreakdown: Array<{
    year: number;
    rows: number;
    hoursPlayed: number;
  }>;
}

export interface ImportFileDescriptor {
  name: string;
  size: number;
  contentType: string;
}

export interface UploadTarget {
  fileName: string;
  storagePath: string;
}

export interface ImportManifest {
  importId: string;
  uid: string;
  createdAt: string;
  files: ImportFileDescriptor[];
  uploadTargets: UploadTarget[];
}

export interface ActiveDatasetPointer {
  datasetId: string;
  updatedAt: string;
}

export type ImportFinalizeJobStatus = "queued" | "running" | "succeeded" | "failed";

export interface ImportFinalizeJob {
  jobId: string;
  uid: string;
  importId: string;
  status: ImportFinalizeJobStatus;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  datasetId: string | null;
  summary: DatasetSummary | null;
  errorMessage: string | null;
}

export interface EnrichedGenreResult {
  genres: string[];
  source: string;
  confidence: number;
}

export interface TracksExploreRow {
  trackUri: string;
  trackName: string;
  artistName: string;
  albumName: string;
  totalMs: number;
  playCount: number;
  meaningfulPlayCount: number;
  firstPlayed: string;
  lastPlayed: string;
  genres: string[];
}

export interface ArtistsExploreRow {
  artistName: string;
  totalMs: number;
  playCount: number;
  meaningfulPlayCount: number;
  firstPlayed: string;
  lastPlayed: string;
  genres: string[];
  topTrackNames: string[];
}

export interface GenresExploreRow {
  genreName: string;
  totalMs: number;
  playCount: number;
  recent90dMs: number;
  priorMs: number;
  dominantEra: string;
  topArtistNames: string[];
  topTrackNames: string[];
}

export interface ExploreResponse<T> {
  rows: T[];
  total: number;
  offset: number;
  limit: number;
  q: string;
}

export interface DiscoveryResponse {
  generatedAt: string;
  cards: DiscoveryCard[];
}

export interface DatasetStateResponse {
  hasDataset: boolean;
  datasetId: string | null;
  summary: DatasetSummary | null;
}
