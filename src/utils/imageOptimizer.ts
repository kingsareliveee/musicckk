/**
 * imageOptimizer.ts
 * -----------------
 * Rewrites music catalog & stock image URLs to request appropriately sized
 * artwork instead of downloading oversized 500x500 / 1000x1000 images for
 * small thumbnails and cards.
 */

export type ArtworkSize = "sm" | "md" | "lg";

const SIZE_MAP: Record<ArtworkSize, { px: number; jio: string; deezer: string }> = {
  sm: { px: 150, jio: "150x150", deezer: "56x56" },
  md: { px: 250, jio: "150x150", deezer: "250x250" },
  lg: { px: 500, jio: "500x500", deezer: "500x500" },
};

export function getOptimizedImageUrl(
  url: string | undefined | null,
  size: ArtworkSize = "md"
): string {
  if (!url) return "";
  const trimmed = url.trim();
  if (!trimmed) return "";

  const target = SIZE_MAP[size];

  // JioSaavn CDN: ...-500x500.jpg / ...-150x150.jpg / ...-50x50.jpg
  if (trimmed.includes("saavncdn.com")) {
    return trimmed.replace(/-\d+x\d+\.(jpg|jpeg|png|webp)/i, `-${target.jio}.$1`);
  }

  // iTunes / Apple Music CDN: .../100x100bb.jpg or .../600x600bb.jpg
  if (trimmed.includes("mzstatic.com")) {
    return trimmed.replace(/\/\d+x\d+bb\./i, `/${target.px}x${target.px}bb.`);
  }

  // Deezer CDN: .../500x500-000000-80-0-0.jpg
  if (trimmed.includes("dzcdn.net")) {
    return trimmed.replace(/\/\d+x\d+-/i, `/${target.deezer}-`);
  }

  // Unsplash: add/replace width & quality params
  if (trimmed.includes("images.unsplash.com")) {
    try {
      const parsed = new URL(trimmed);
      parsed.searchParams.set("w", String(target.px));
      parsed.searchParams.set("q", "75");
      parsed.searchParams.set("auto", "format");
      parsed.searchParams.set("fit", "crop");
      return parsed.toString();
    } catch {
      return trimmed;
    }
  }

  // UI Avatars
  if (trimmed.includes("ui-avatars.com")) {
    try {
      const parsed = new URL(trimmed);
      parsed.searchParams.set("size", String(size === "lg" ? 256 : 128));
      return parsed.toString();
    } catch {
      return trimmed;
    }
  }

  return trimmed;
}
