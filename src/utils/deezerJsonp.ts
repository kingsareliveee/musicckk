/**
 * deezerJsonp.ts
 * --------------
 * Promise-based JSONP client for Deezer's public API (`https://api.deezer.com`).
 * Avoids browser CORS restrictions with zero backend proxy by injecting a temporary
 * `<script>` tag with `output=jsonp&callback=...` and automatic timeout cleanup.
 */

export interface DeezerArtistResult {
  id: number;
  name: string;
  picture?: string;
  picture_small?: string;
  picture_medium?: string;
  picture_big?: string;
  picture_xl?: string;
}

export interface DeezerTrackResult {
  id: number;
  title: string;
  title_short?: string;
  duration: number;
  preview: string;
  artist: {
    id: number;
    name: string;
    picture_medium?: string;
  };
  album: {
    id: number;
    title: string;
    cover_small?: string;
    cover_medium?: string;
    cover_big?: string;
  };
}

let jsonpCounter = 0;

export function deezerJsonp<T = unknown>(
  endpointWithQuery: string,
  timeoutMs = 5000
): Promise<T> {
  if (typeof document === "undefined") {
    return Promise.reject(new Error("JSONP requires a browser DOM"));
  }

  return new Promise<T>((resolve, reject) => {
    const callbackName = `__musick_dz_cb_${Date.now()}_${++jsonpCounter}`;
    const win = window as unknown as Record<string, unknown>;
    const sep = endpointWithQuery.includes("?") ? "&" : "?";
    const baseUrl = endpointWithQuery.startsWith("http")
      ? endpointWithQuery
      : `https://api.deezer.com${endpointWithQuery.startsWith("/") ? "" : "/"}${endpointWithQuery}`;
    const src = `${baseUrl}${sep}output=jsonp&callback=${callbackName}`;

    const script = document.createElement("script");
    let settled = false;
    let timerId: number | null = null;

    const cleanup = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
      try {
        delete win[callbackName];
      } catch {
        win[callbackName] = undefined;
      }
      if (script.parentNode) {
        script.parentNode.removeChild(script);
      }
    };

    win[callbackName] = (payload: T & { error?: { message?: string } }) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (payload && typeof payload === "object" && payload.error) {
        reject(new Error(payload.error.message || "Deezer API error"));
      } else {
        resolve(payload);
      }
    };

    script.onerror = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Deezer JSONP network error"));
    };

    timerId = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error("Deezer JSONP request timed out"));
    }, timeoutMs);

    script.async = true;
    script.src = src;
    (document.head || document.body).appendChild(script);
  });
}

export async function searchDeezerArtist(
  artistName: string,
  limit = 3
): Promise<DeezerArtistResult[]> {
  if (!artistName.trim()) return [];
  try {
    const res = await deezerJsonp<{ data?: DeezerArtistResult[] }>(
      `/search/artist?q=${encodeURIComponent(artistName)}&limit=${limit}`
    );
    return Array.isArray(res?.data) ? res.data : [];
  } catch {
    return [];
  }
}

export interface DeezerTrackDetailResult extends DeezerTrackResult {
  bpm?: number;
}

export async function getDeezerTrackById(
  trackId: string | number
): Promise<DeezerTrackDetailResult | null> {
  if (!trackId) return null;
  try {
    return await deezerJsonp<DeezerTrackDetailResult>(`/track/${trackId}`, 5000);
  } catch {
    return null;
  }
}

export async function searchDeezerTracks(
  query: string,
  limit = 5
): Promise<DeezerTrackResult[]> {
  if (!query.trim()) return [];
  try {
    const res = await deezerJsonp<{ data?: DeezerTrackResult[] }>(
      `/search?q=${encodeURIComponent(query)}&limit=${limit}`
    );
    return Array.isArray(res?.data) ? res.data : [];
  } catch {
    return [];
  }
}
