/**
 * normalizeTitle.ts
 * -----------------
 * Re-exports strict title normalization and cross-artist anti-duplicate helpers.
 */
export {
  normalizeTitle,
  makeTrackKey,
  buildBlockedTitleSet,
  isTitleBlocked,
  filterUniqueTitleTracks,
} from "./trackNormalization";
