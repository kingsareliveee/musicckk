import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

function spotifyDevProxyPlugin(): Plugin {
  return {
    name: "spotify-playlist-dev-proxy",
    configureServer(server) {
      server.middlewares.use("/.netlify/functions/spotify-playlist", async (req, res) => {
        try {
          const url = new URL(req.url || "/", "http://localhost");
          let input = url.searchParams.get("id") || url.searchParams.get("url") || "";
          if (!input && req.method === "POST") {
            const chunks: Buffer[] = [];
            for await (const chunk of req) {
              chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
            }
            const rawBody = Buffer.concat(chunks).toString("utf8");
            if (rawBody) {
              const parsed = JSON.parse(rawBody) as { id?: string; url?: string; urlOrId?: string };
              input = parsed.url || parsed.id || parsed.urlOrId || "";
            }
          }

          const fnPath = "./netlify/functions/spotify-playlist.mjs";
          const mod = (await import(/* @vite-ignore */ fnPath)) as {
            fetchSpotifyPlaylistMetadata: (idOrUrl: string) => Promise<unknown>;
          };
          const data = await mod.fetchSpotifyPlaylistMetadata(input);
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify(data));
        } catch (err: unknown) {
          const e = err as { statusCode?: number; message?: string };
          res.statusCode = e?.statusCode || 500;
          res.setHeader("Content-Type", "application/json");
          res.end(JSON.stringify({ error: e?.message || "Failed to fetch Spotify playlist" }));
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [tailwindcss(), react(), spotifyDevProxyPlugin()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;
          if (id.includes("react-dom") || id.includes("react-router-dom") || id.includes("\\react\\") || id.includes("/react/")) {
            return "react-vendor";
          }
          if (id.includes("framer-motion")) {
            return "motion-vendor";
          }
          if (id.includes("@tanstack/react-query")) {
            return "query-vendor";
          }
          if (id.includes("lucide-react")) {
            return "icons-vendor";
          }
          if (id.includes("fuse.js")) {
            return "search-vendor";
          }
        },
      },
    },
  },
});
