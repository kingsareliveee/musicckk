/**
 * Cloudflare Worker: Supabase Reverse Proxy (HTTP + WebSockets for Realtime)
 *
 * Forwards all requests from https://supabase-proxy.<your-account>.workers.dev
 * to https://gsrxhkuqskxxtzdtjigq.supabase.co with proper CORS headers
 * for https://musicckk.netlify.app (and local dev).
 */

const SUPABASE_ORIGIN = "https://gsrxhkuqskxxtzdtjigq.supabase.co";

const DEFAULT_ALLOWED_ORIGINS = [
  "https://musicckk.netlify.app",
  "http://localhost:5173",
  "http://localhost:4173",
];

function getAllowedOrigin(request, env) {
  const origin = request.headers.get("Origin");
  if (!origin) return DEFAULT_ALLOWED_ORIGINS[0];

  const configured = env?.ALLOWED_ORIGINS
    ? env.ALLOWED_ORIGINS.split(",").map((s) => s.trim()).filter(Boolean)
    : DEFAULT_ALLOWED_ORIGINS;

  if (configured.includes(origin)) return origin;

  // Allow Netlify deploy previews for this site if needed
  if (/^https:\/\/[a-z0-9-]+--musicckk\.netlify\.app$/i.test(origin)) {
    return origin;
  }

  return configured[0];
}

function buildCorsHeaders(request, env) {
  const allowedOrigin = getAllowedOrigin(request, env);
  const requestedHeaders = request.headers.get("Access-Control-Request-Headers");

  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Credentials": "true",
    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS, HEAD",
    "Access-Control-Allow-Headers":
      requestedHeaders ||
      "authorization, x-client-info, apikey, content-type, range, prefer, x-upsert, accept-profile, content-profile, x-supabase-api-version",
    "Access-Control-Expose-Headers": "content-range, x-supabase-api-version",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
}

export default {
  async fetch(request, env) {
    const corsHeaders = buildCorsHeaders(request, env);

    // Handle CORS preflight
    if (request.method === "OPTIONS") {
      return new Response(null, {
        status: 204,
        headers: corsHeaders,
      });
    }

    const incomingUrl = new URL(request.url);
    const targetBase = env?.SUPABASE_ORIGIN || SUPABASE_ORIGIN;
    const targetUrl = new URL(incomingUrl.pathname + incomingUrl.search, targetBase);

    // Clone incoming headers and set target Host
    const forwardHeaders = new Headers(request.headers);
    forwardHeaders.set("Host", targetUrl.host);

    // Remove Cloudflare-internal headers so upstream doesn't reject or misroute
    forwardHeaders.delete("cf-connecting-ip");
    forwardHeaders.delete("cf-ipcountry");
    forwardHeaders.delete("cf-ray");
    forwardHeaders.delete("cf-visitor");

    const isWebSocket =
      request.headers.get("Upgrade")?.toLowerCase() === "websocket";

    const upstreamRequest = new Request(targetUrl.toString(), {
      method: request.method,
      headers: forwardHeaders,
      body:
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : request.body,
      redirect: "manual",
    });

    const upstreamResponse = await fetch(upstreamRequest);

    // Return WebSocket upgrade response directly (status 101 / webSocket)
    if (isWebSocket || upstreamResponse.status === 101 || upstreamResponse.webSocket) {
      return upstreamResponse;
    }

    // Clone response headers and apply clean CORS headers
    const responseHeaders = new Headers(upstreamResponse.headers);
    for (const key of Array.from(responseHeaders.keys())) {
      if (key.toLowerCase().startsWith("access-control-")) {
        responseHeaders.delete(key);
      }
    }

    for (const [key, value] of Object.entries(corsHeaders)) {
      responseHeaders.set(key, value);
    }

    // Rewrite Location redirects pointing directly at *.supabase.co back through proxy
    const location = responseHeaders.get("Location");
    if (location && location.startsWith(targetBase)) {
      responseHeaders.set(
        "Location",
        incomingUrl.origin + location.slice(targetBase.length)
      );
    }

    return new Response(upstreamResponse.body, {
      status: upstreamResponse.status,
      statusText: upstreamResponse.statusText,
      headers: responseHeaders,
    });
  },
};
