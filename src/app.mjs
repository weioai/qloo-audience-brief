// One Cloudflare Worker, three interfaces: an HTML demo page, a JSON API and an
// MCP server (Streamable HTTP). Web APIs only: it runs on Workers and under
// Node 18 for the tests. The Workers entry module is worker.mjs; it may only
// export the handler, so the test hooks (createWorker, MAX_BODY_BYTES) live here.

import { BriefError } from "./brief.mjs";
import { NoSeedMatch, SeedsProposed, resolveInput, runAgent } from "./agent.mjs";
import { readConfig, VERSION } from "./config.mjs";
import { FIXTURE_NOTE, FixtureMiss, createFixtureTransport, listScenarios } from "./fixtures.mjs";
import { createLlm } from "./llm.mjs";
import { createMcp, parseErrorResponse, protocolVersionError } from "./mcp.mjs";
import { APP_JS, renderPage } from "./page.mjs";
import { QlooError, createLiveTransport, createQlooClient } from "./qloo.mjs";

export const MAX_BODY_BYTES = 8 * 1024;

const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

function baseHeaders(contentType, path) {
  const headers = new Headers({
    "Content-Type": contentType,
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
  });
  if (path === "/mcp" || path.startsWith("/api/")) {
    headers.set("Access-Control-Allow-Origin", "*"); // public read-only API; no credentials
    headers.set("Access-Control-Expose-Headers", "Mcp-Session-Id");
  }
  return headers;
}

function respond(path, status, body, { contentType = "application/json; charset=utf-8", extra = {}, head = false } = {}) {
  const headers = baseHeaders(contentType, path);
  for (const [k, v] of Object.entries(extra)) headers.set(k, v);
  const payload = body === null || body === undefined ? null : typeof body === "string" ? body : JSON.stringify(body);
  return new Response(head || status === 204 || status === 202 ? null : payload, { status, headers });
}

// Spend control. Any request that can cost Qloo quota or model usage must pass the rate limiter,
// and the Worker fails closed: with no RATE_LIMITER binding (a Workers Rate Limiting binding) the
// spending modes answer 503. GLOBAL_RATE_LIMITER is an optional second binding, keyed "all", that
// caps total traffic. Both bindings count per Cloudflare location and take a 10 or 60 second
// period; neither is a daily ceiling.
const TOO_MANY = { status: 429, body: { error: "rate limit exceeded; try again in a minute" }, headers: { "Retry-After": "60" } };

async function checkRateLimit(env, clientKey) {
  const limiter = env.RATE_LIMITER;
  if (!limiter || typeof limiter.limit !== "function") {
    return { status: 503, body: { error: "rate limiter is not configured" } };
  }
  try {
    const mine = await limiter.limit({ key: `client:${clientKey}` });
    if (!mine || mine.success !== true) return TOO_MANY;
    const shared = env.GLOBAL_RATE_LIMITER;
    if (shared && typeof shared.limit === "function") {
      const all = await shared.limit({ key: "all" });
      if (!all || all.success !== true) return TOO_MANY;
    }
  } catch {
    return { status: 503, body: { error: "rate limiter unavailable" } };
  }
  return null;
}

const clientKeyOf = (request) => (request.headers.get("cf-connecting-ip") || "unknown").slice(0, 64);

const methodNotAllowed = (path, allow) =>
  respond(path, 405, { error: "method not allowed" }, { extra: { Allow: allow } });

// Reads the body up to the cap without trusting Content-Length.
async function readCapped(request, limit) {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > limit) return { tooLarge: true };
  if (!request.body) return { text: "" };
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      try { await reader.cancel(); } catch { /* ignore */ }
      return { tooLarge: true };
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
  return { text: new TextDecoder().decode(merged) };
}

const isJsonType = (request) => /^application\/json\s*(;|$)/i.test(request.headers.get("content-type") || "");

/**
 * createWorker is exported so tests can inject a fetch implementation or a
 * transport factory. The default export uses the real fetch and the env, and
 * nothing in a request can reach these hooks.
 */
export function createWorker({ fetchImpl, transportFactory } = {}) {
  function makeTransport(config) {
    if (config.mode === "live") {
      return transportFactory ? transportFactory(config) : createLiveTransport({ apiKey: config.qlooKey, fetchImpl });
    }
    return createFixtureTransport();
  }

  // Shared by POST /api/brief and the MCP audience_brief tool.
  async function runBriefService(env, body, clientKey = "unknown") {
    const config = readConfig(env);
    if (config.mode === "live" && !config.qlooKey) {
      return { status: 503, body: { error: "live mode is not configured" } };
    }
    if (config.spends) {
      const blocked = await checkRateLimit(env, clientKey);
      if (blocked) return blocked;
    }
    try {
      const input = resolveInput(body);
      const client = createQlooClient({ transport: makeTransport(config) });
      const llm = createLlm({ config, env });
      const result = await runAgent(input, { client, llm, config });
      return { status: 200, body: result };
    } catch (err) {
      if (err instanceof FixtureMiss) return { status: 409, body: { error: err.message } };
      if (err instanceof BriefError) return { status: 400, body: { error: err.message } };
      if (err instanceof NoSeedMatch) return { status: 422, body: { error: err.message } };
      if (err instanceof SeedsProposed) return { status: 422, body: { error: err.message, proposed_seeds: err.seeds } };
      if (err instanceof QlooError) {
        // Generic message plus status only; upstream text is never echoed.
        const upstream = err.status ? { upstream_status: err.status } : {};
        return { status: 502, body: { error: "Qloo request failed", ...upstream } };
      }
      console.error("brief failed:", err && err.name);
      return { status: 500, body: { error: "internal error" } };
    }
  }

  async function readJson(request, path) {
    if (!isJsonType(request)) return { early: respond(path, 415, { error: "content-type must be application/json" }) };
    const read = await readCapped(request, MAX_BODY_BYTES);
    if (read.tooLarge) return { early: respond(path, 413, { error: `request body exceeds ${MAX_BODY_BYTES} bytes` }) };
    try {
      return { value: JSON.parse(read.text) };
    } catch {
      return { parseError: true };
    }
  }

  async function handleBrief(request, env) {
    const path = "/api/brief";
    const config = readConfig(env);
    if (config.mode === "live" && !config.qlooKey) {
      return respond(path, 503, { error: "live mode is not configured" });
    }
    const parsed = await readJson(request, path);
    if (parsed.early) return parsed.early;
    if (parsed.parseError) return respond(path, 400, { error: "request body is not valid JSON" });
    const { status, body, headers } = await runBriefService(env, parsed.value, clientKeyOf(request));
    return respond(path, status, body, { extra: headers });
  }

  async function handleMcp(request, env) {
    const path = "/mcp";
    const badVersion = protocolVersionError(request.headers.get("mcp-protocol-version"));
    if (badVersion) return respond(path, badVersion.status, badVersion.body);
    const parsed = await readJson(request, path);
    if (parsed.early) return parsed.early;
    if (parsed.parseError) {
      const { status, body } = parseErrorResponse();
      return respond(path, status, body);
    }
    const config = readConfig(env);
    const clientKey = clientKeyOf(request);
    const mcp = createMcp({
      version: VERSION,
      listScenarios,
      runBrief: (args) => runBriefService(env, args, clientKey),
      mode: config.mode,
      ...(config.mode === "fixtures" ? { fixtureNote: FIXTURE_NOTE } : {}),
    });
    const { status, body } = await mcp.handle(parsed.value);
    return respond(path, status, body ?? null);
  }

  async function route(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method === "HEAD" ? "GET" : request.method;
    const head = request.method === "HEAD";
    const config = readConfig(env);

    if (method === "OPTIONS" && (path === "/mcp" || path.startsWith("/api/"))) {
      return respond(path, 204, null, {
        extra: {
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    switch (path) {
      case "/":
        if (method !== "GET") return methodNotAllowed(path, "GET, HEAD");
        return respond(path, 200, renderPage(config), { contentType: "text/html; charset=utf-8", extra: { "Cache-Control": "public, max-age=300" }, head });
      case "/app.js":
        if (method !== "GET") return methodNotAllowed(path, "GET, HEAD");
        return respond(path, 200, APP_JS, { contentType: "text/javascript; charset=utf-8", extra: { "Cache-Control": "public, max-age=300" }, head });
      case "/healthz":
        if (method !== "GET") return methodNotAllowed(path, "GET, HEAD");
        return respond(path, 200, {
          status: "ok",
          mode: config.mode,
          llm_mode: config.llmMode,
          version: VERSION,
          qloo_configured: config.qlooConfigured,
          ...(config.workersAiBlocked ? { llm_mode_note: "workers-ai was requested but is not approved on this deployment; using template" } : {}),
        }, { extra: { "Cache-Control": "no-store" }, head });
      case "/api/scenarios":
        if (method !== "GET") return methodNotAllowed(path, "GET, HEAD, OPTIONS");
        return respond(path, 200, {
          mode: config.mode,
          ...(config.mode === "fixtures" ? { fixture_note: FIXTURE_NOTE } : {}),
          scenarios: listScenarios(),
        }, { extra: { "Cache-Control": "no-store" }, head });
      case "/api/brief":
        if (method !== "POST") return methodNotAllowed(path, "POST, OPTIONS");
        return handleBrief(request, env);
      case "/mcp":
        if (method !== "POST") return methodNotAllowed(path, "POST, OPTIONS");
        return handleMcp(request, env);
      default:
        return respond(path, 404, { error: "not found" });
    }
  }

  return {
    async fetch(request, env, ctx) {
      try {
        return await route(request, env || {}, ctx);
      } catch (err) {
        console.error("unhandled:", err && err.name);
        return respond(new URL(request.url).pathname, 500, { error: "internal error" });
      }
    },
  };
}
