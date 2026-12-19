/**
 * playlistShare.ts
 * ----------------
 * Generates & decodes portable, pure-alphanumeric playlist share codes (A-Z, 0-9)
 * so any user can share a code and another user can import the playlist into
 * their localStorage without any backend database.
 */

import { getSongById, searchSongs } from "../lib/jiosaavn";
import type { Song } from "../store/usePlayerStore";

const PREFIX = "MK1";

function bytesToBase36(bytes: Uint8Array): string {
  // Prepend 0x01 sentinel byte so leading zero bytes are preserved
  let val = 1n;
  for (const b of bytes) {
    val = (val << 8n) + BigInt(b);
  }
  return val.toString(36).toUpperCase();
}

function base36ToBytes(str: string): Uint8Array {
  let val = 0n;
  for (const ch of str.toLowerCase()) {
    const digit = parseInt(ch, 36);
    if (Number.isNaN(digit)) {
      throw new Error("Invalid alphanumeric character");
    }
    val = val * 36n + BigInt(digit);
  }
  const out: number[] = [];
  while (val > 1n) {
    out.push(Number(val & 0xffn));
    val >>= 8n;
  }
  if (val !== 1n) {
    throw new Error("Invalid playlist code payload");
  }
  return new Uint8Array(out.reverse());
}

function computeChecksumChar(body: string): string {
  let sum = 0;
  for (let i = 0; i < body.length; i++) {
    sum = (sum + body.charCodeAt(i) * (i + 1)) % 36;
  }
  return sum.toString(36).toUpperCase();
}

export function generatePlaylistShareCode(name: string, songs: Song[]): string {
  const cleanName = (name || "Shared Playlist").trim().slice(0, 60);
  const refs = songs.slice(0, 40).map((s) => {
    const isJio =
      (!s.provider || s.provider === "jiosaavn") &&
      s.videoId &&
      !s.videoId.startsWith("deezer-") &&
      !s.videoId.startsWith("itunes-");
    return isJio ? s.videoId : `~${s.title.slice(0, 50)}|${s.artist.slice(0, 40)}`;
  });

  const json = JSON.stringify([cleanName, refs]);
  const bytes = new TextEncoder().encode(json);
  const body = bytesToBase36(bytes);
  const check = computeChecksumChar(body);
  return `${PREFIX}${check}${body}`;
}

export async function resolvePlaylistFromShareCode(rawCode: string): Promise<{
  name: string;
  songs: Song[];
}> {
  const cleaned = (rawCode || "").replace(/[\s-]+/g, "").toUpperCase();
  if (!cleaned.startsWith(PREFIX) || cleaned.length < PREFIX.length + 3) {
    throw new Error("Invalid playlist code. Codes start with MK1.");
  }

  const check = cleaned[PREFIX.length];
  const body = cleaned.slice(PREFIX.length + 1);
  if (computeChecksumChar(body) !== check) {
    throw new Error("Playlist code check failed — please verify all characters.");
  }

  let parsed: unknown;
  try {
    const bytes = base36ToBytes(body);
    const json = new TextDecoder().decode(bytes);
    parsed = JSON.parse(json);
  } catch {
    throw new Error("Could not decode playlist code.");
  }

  if (!Array.isArray(parsed) || parsed.length < 2 || typeof parsed[0] !== "string" || !Array.isArray(parsed[1])) {
    throw new Error("Corrupted playlist code.");
  }

  const name = parsed[0] || "Imported Playlist";
  const refs: string[] = parsed[1].filter((x): x is string => typeof x === "string");

  const resolved = await Promise.allSettled(
    refs.map(async (ref) => {
      if (ref.startsWith("~")) {
        const [title, artist] = ref.slice(1).split("|");
        const matches = await searchSongs(`${title} ${artist}`, 1);
        return matches[0] || null;
      }
      return getSongById(ref);
    })
  );

  const songs: Song[] = [];
  const seen = new Set<string>();
  for (const r of resolved) {
    if (r.status === "fulfilled" && r.value && !seen.has(r.value.videoId)) {
      seen.add(r.value.videoId);
      songs.push(r.value);
    }
  }

  return { name, songs };
}
