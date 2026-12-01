import { DEFAULT_INVITATION_MUSIC } from "@taklifnoma/contracts/music";
import { CLASSICAL_MUSIC } from "../studio/classical-music";
import type { PreviewMusicTrack } from "./catalog-music";

const cacheKey = "fotiha:preview-music-library:v1";
const cacheLifetime = 5 * 60 * 1000;
let pending: Promise<PreviewMusicTrack[]> | undefined;

function bundledMusic(): PreviewMusicTrack[] {
  return [DEFAULT_INVITATION_MUSIC, ...CLASSICAL_MUSIC];
}

export function previewMusicLibrary(): PreviewMusicTrack[] {
  try {
    const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
    if (cached?.expiresAt > Date.now() && Array.isArray(cached.tracks))
      return cached.tracks;
  } catch {
    // Storage may be disabled; the bundled library is always available.
  }
  return bundledMusic();
}

/** Refresh when opening a full preview so newly added admin tracks are eligible. */
export function warmPreviewMusicLibrary(
  forceRefresh = false,
): Promise<PreviewMusicTrack[]> {
  if (pending) return pending;
  if (!forceRefresh) {
    try {
      const cached = JSON.parse(sessionStorage.getItem(cacheKey) || "null");
      if (cached?.expiresAt > Date.now() && Array.isArray(cached.tracks))
        return Promise.resolve(cached.tracks);
    } catch {
      // Storage may be disabled; continue with the request.
    }
  }

  pending = (async () => {
    try {
      const response = await fetch("/api/music", {
        cache: "no-store",
        signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) return previewMusicLibrary();
      const data = await response.json();
      const tracks: PreviewMusicTrack[] = Array.isArray(data.tracks)
        ? data.tracks.filter(
            (track: PreviewMusicTrack) =>
              typeof track?.url === "string" &&
              track.url &&
              typeof track.filename === "string",
          )
        : [];
      const library = tracks;
      try {
        sessionStorage.setItem(
          cacheKey,
          JSON.stringify({
            expiresAt: Date.now() + cacheLifetime,
            tracks: library,
          }),
        );
      } catch {
        // The fetched library still serves this preview when storage is unavailable.
      }
      return library;
    } catch {
      return previewMusicLibrary();
    }
  })().finally(() => {
    pending = undefined;
  });
  return pending;
}
