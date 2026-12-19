/**
 * trackNormalization.ts
 * ---------------------
 * Shared title normalization and cross-artist anti-duplicate guard.
 *
 * Prevents recommending or queueing:
 *  - Remixes / slowed + reverb / lofi / acoustic / live versions of the same title
 *  - Tracks with the exact same normalized title even by a different artist
 *  - Duplicate track keys or IDs
 */

const TRAILING_VERSION_REGEX =
  /\b(remix|reverb|slowed|sped up|lofi|lo fi|acoustic|unplugged|instrumental|karaoke|cover|live|version|radio edit|extended|8d|official audio|official video|lyric video|lyrical)\b/gi;

export function normalizeTitle(title: string | undefined | null): string {
  if (!title) return "";
  return title
    .toLowerCase()
    .trim()
    // Strip everything inside (...) or [...]
    .replace(/\([^)]*\)/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    // Strip suffixes after -, |, or /
    .replace(/\s*[-|/].*$/, "")
    // Remove all punctuation (Unicode-safe)
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    // Strip trailing version keywords even without brackets/hyphens
    .replace(TRAILING_VERSION_REGEX, " ")
    // Collapse multiple spaces into one
    .replace(/\s+/g, " ")
    .trim();
}

export function makeTrackKey(
  artist: string | undefined | null,
  title: string | undefined | null
): string {
  return `${(artist || "").toLowerCase().trim()}::${normalizeTitle(title)}`;
}

export function buildBlockedTitleSet(titles: Array<string | undefined | null>): Set<string> {
  const blocked = new Set<string>();
  for (const t of titles) {
    const norm = normalizeTitle(t);
    if (norm) blocked.add(norm);
  }
  return blocked;
}

export function isTitleBlocked(
  title: string | undefined | null,
  blockedNormalizedTitles: Set<string>
): boolean {
  const norm = normalizeTitle(title);
  if (!norm) return true;
  return blockedNormalizedTitles.has(norm);
}

export function filterUniqueTitleTracks<
  T extends { title?: string; track_name?: string; videoId?: string; deezer_id?: string }
>(
  candidates: T[],
  blockedNormalizedTitles: Set<string>,
  existingIds: Set<string> = new Set()
): T[] {
  const localSeenTitles = new Set<string>(blockedNormalizedTitles);
  const localSeenIds = new Set<string>(existingIds);
  const accepted: T[] = [];

  for (const item of candidates) {
    const rawTitle = item.title ?? item.track_name ?? "";
    const norm = normalizeTitle(rawTitle);
    const id = item.videoId ?? item.deezer_id ?? "";

    if (!norm || localSeenTitles.has(norm)) continue;
    if (id && localSeenIds.has(id)) continue;

    localSeenTitles.add(norm);
    if (id) localSeenIds.add(id);
    accepted.push(item);
  }

  return accepted;
}
