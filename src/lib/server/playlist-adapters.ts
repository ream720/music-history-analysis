export interface PlaylistAdapterInput {
  fileName: string;
  payload: string;
}

export interface ParsedPlaylist {
  playlistName: string;
  trackUris: string[];
}

export interface PlaylistAdapter {
  id: string;
  canHandle: (fileName: string) => boolean;
  parse: (input: PlaylistAdapterInput) => ParsedPlaylist[];
}

/**
 * v1 scaffold for future playlist file imports.
 * Add concrete adapters here without changing ingest contracts.
 */
export const playlistAdapters: PlaylistAdapter[] = [];
