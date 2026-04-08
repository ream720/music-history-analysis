const SAFE_FILE_NAME_RE = /[^a-zA-Z0-9._-]/g;

export function sanitizeFileName(input: string): string {
  return input.replace(SAFE_FILE_NAME_RE, "_");
}

export function rawImportPrefix(uid: string, importId: string): string {
  return `users/${uid}/raw/${importId}`;
}

export function rawImportFilePath(uid: string, importId: string, fileName: string): string {
  return `${rawImportPrefix(uid, importId)}/${sanitizeFileName(fileName)}`;
}

export function importManifestPath(uid: string, importId: string): string {
  return `users/${uid}/imports/${importId}/manifest.json`;
}

export function importJobsPrefix(uid: string): string {
  return `users/${uid}/imports/jobs`;
}

export function importFinalizeJobPath(uid: string, jobId: string): string {
  return `${importJobsPrefix(uid)}/${jobId}.json`;
}

export function derivedDatasetPrefix(uid: string, datasetId: string): string {
  return `users/${uid}/derived/${datasetId}`;
}

export function datasetSummaryPath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/summary/dataset-summary.json`;
}

export function tracksExplorePath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/summary/explore-tracks.json`;
}

export function artistsExplorePath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/summary/explore-artists.json`;
}

export function genresExplorePath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/summary/explore-genres.json`;
}

export function erasSummaryPath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/summary/eras.json`;
}

export function discoveryTracksPath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/discovery/tracks.json`;
}

export function discoveryArtistsPath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/discovery/artists.json`;
}

export function discoveryGenresPath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/discovery/genres.json`;
}

export function sqliteArtifactPath(uid: string, datasetId: string): string {
  return `${derivedDatasetPrefix(uid, datasetId)}/spotify.db`;
}

export function activeDatasetPath(uid: string): string {
  return `users/${uid}/derived/active-dataset.json`;
}

export function genreCachePath(uid: string): string {
  return `users/${uid}/derived/genre-enrichment-cache.json`;
}
