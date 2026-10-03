// Qloo client. Request/response shapes follow the public hackathon developer
// guide and API reference. Where the docs are inconsistent or low-confidence
// the shape is isolated in one function below and marked CONFIDENCE.
//
// Privacy contract: only seed terms (sent as /v2/tags or /search queries) and, for place
// results, a city name ever leave this module. The site summary, business name and any visitor data are
// never passed to a transport.

export const QLOO_BASE_URL = "https://hackathon.api.qloo.com"; // hackathon keys work ONLY on this host
export const MAX_UPSTREAM_CALLS = 6;
export const UPSTREAM_TIMEOUT_MS = 10_000;
export const MAX_ROWS = 8;

// Insights `filter.type` values documented as supported for hackathon keys.
export const DOMAINS = {
  artist: { id: "artist", label: "Music", filterType: "urn:entity:artist" },
  movie: { id: "movie", label: "Film and TV", filterType: "urn:entity:movie" },
  brand: { id: "brand", label: "Brands", filterType: "urn:entity:brand" },
  place: { id: "place", label: "Places", filterType: "urn:entity:place", usesCity: true },
};
const SUPPORTED_FILTER_TYPES = new Set([
  "urn:entity:artist", "urn:entity:book", "urn:entity:brand", "urn:entity:destination", "urn:entity:movie",
  "urn:entity:person", "urn:entity:place", "urn:entity:podcast", "urn:entity:tv_show", "urn:entity:video_game",
]);

// /search `types` for resolving a seed term. Only types spelled identically in
// /search and /v2/insights (the docs spell video games two ways; skipped).
export const SEED_SEARCH_TYPES = [
  "urn:entity:artist", "urn:entity:book", "urn:entity:brand", "urn:entity:movie",
  "urn:entity:place", "urn:entity:podcast", "urn:entity:tv_show",
];

export class QlooError extends Error {
  // kind: http | timeout | network | shape | budget | input | config. Messages are static and safe to show.
  constructor(message, { status, kind } = {}) {
    super(message);
    this.name = "QlooError";
    this.status = status;
    this.kind = kind || "http";
  }
}

// ---- live transport ------------------------------------------------------

export function createLiveTransport({ apiKey, fetchImpl, baseUrl = QLOO_BASE_URL, timeoutMs = UPSTREAM_TIMEOUT_MS } = {}) {
  if (typeof apiKey !== "string" || !apiKey) throw new QlooError("Qloo is not configured", { kind: "config" });
  const doFetch = fetchImpl || globalThis.fetch;
  return {
    source: "qloo-live",
    async get(path, params = {}) {
      if (typeof path !== "string" || !path.startsWith("/")) throw new QlooError("invalid Qloo path", { kind: "input" });
      const query = Object.entries(params)
        .filter(([, v]) => v !== undefined && v !== null)
        .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`)
        .join("&");
      const url = baseUrl + path + (query ? `?${query}` : "");
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        let response;
        try {
          // Header-only auth (X-Api-Key). Redirects are never followed, so the key cannot be
          // forwarded to another host. `redirect: "manual"` (not "error"): the Workers runtime
          // rejects "error" with a TypeError, so only "follow" and "manual" are portable.
          response = await doFetch(url, {
            method: "GET",
            headers: { "X-Api-Key": apiKey },
            redirect: "manual",
            signal: controller.signal,
          });
        } catch (err) {
          if (controller.signal.aborted) throw new QlooError("Qloo request timed out", { kind: "timeout" });
          throw new QlooError("Qloo request failed (network error)", { kind: "network" });
        }
        // A 3xx (or a browser-style opaque redirect) is a failure: it is never followed.
        if ((response.status >= 300 && response.status < 400) || response.type === "opaqueredirect") {
          try { await response.body?.cancel(); } catch { /* ignore */ }
          throw new QlooError("Qloo request failed (redirect not followed)", { status: response.status || undefined, kind: "http" });
        }
        if (!response.ok) {
          try { await response.body?.cancel(); } catch { /* ignore */ }
          // The upstream body is deliberately never read or echoed.
          throw new QlooError(`Qloo request failed (HTTP ${response.status})`, { status: response.status, kind: "http" });
        }
        try {
          return await response.json();
        } catch {
          if (controller.signal.aborted) throw new QlooError("Qloo request timed out", { kind: "timeout" });
          throw new QlooError("Qloo returned an unreadable response", { kind: "shape" });
        }
      } finally {
        clearTimeout(timer);
      }
    },
  };
}

// ---- response normalisation ----------------------------------------------

function num(value) {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function clean(value, max) {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

// CONFIDENCE LOW-MEDIUM: Insights examples nest affinity at query.affinity;
// the Schema & Taxonomy page shows a flattened top-level `affinity`. Read both.
// Insights items carry type "urn:entity" + subtype "urn:entity:<kind>";
// /search items carry a `types` array. The entity id field is `entity_id`.
export function normaliseEntity(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = clean(raw.entity_id, 160);
  const name = clean(raw.name, 200);
  if (!id || !name) return null;
  const type =
    clean(raw.subtype, 100) ||
    (Array.isArray(raw.types) ? clean(raw.types[0], 100) : "") ||
    clean(raw.type, 100);
  const row = { id, name };
  if (type) row.type = type;
  const affinity = num(raw.query && typeof raw.query === "object" ? raw.query.affinity : undefined) ?? num(raw.affinity);
  if (affinity !== undefined) row.affinity = affinity;
  const popularity = num(raw.popularity);
  if (popularity !== undefined) row.popularity = popularity;
  return row;
}

// CONFIDENCE LOW-MEDIUM: GET /v2/tags answers {success, results: {tags: [...]}} (documented
// response schema); the tag item layout is not spelled out there. Tags attached to entities in the
// docs' examples look like {id: "urn:tag:genre:media:classics", name: "Classics", type: "urn:tag:genre:media"},
// so that layout is read, with `tag_id` accepted as a fallback.
export function normaliseTag(raw) {
  if (!raw || typeof raw !== "object") return null;
  const id = clean(raw.id, 160) || clean(raw.tag_id, 160);
  const name = clean(raw.name, 200);
  if (!id || !name || id.includes(",")) return null;
  const type = clean(raw.type, 100);
  return type ? { id, name, type } : { id, name };
}

function extractTags(payload) {
  if (!payload || typeof payload !== "object") throw new QlooError("Qloo returned an unexpected response", { kind: "shape" });
  const results = payload.results;
  const list = Array.isArray(results) ? results : Array.isArray(results?.tags) ? results.tags : null;
  if (!list) throw new QlooError("Qloo returned an unexpected response", { kind: "shape" });
  return list.map(normaliseTag).filter(Boolean);
}

// CONFIDENCE MEDIUM: /search returns results as a top-level ARRAY;
// /v2/insights returns {results: {entities: [...]}}. Be tolerant of both.
function extractEntities(payload) {
  if (!payload || typeof payload !== "object") throw new QlooError("Qloo returned an unexpected response", { kind: "shape" });
  const results = payload.results;
  const list = Array.isArray(results) ? results : Array.isArray(results?.entities) ? results.entities : null;
  if (!list) throw new QlooError("Qloo returned an unexpected response", { kind: "shape" });
  return list.map(normaliseEntity).filter(Boolean);
}

// ---- client --------------------------------------------------------------

export function createQlooClient({ transport, maxCalls = MAX_UPSTREAM_CALLS } = {}) {
  if (!transport || typeof transport.get !== "function") throw new QlooError("no Qloo transport", { kind: "config" });
  let used = 0;

  async function call(path, params) {
    if (used >= maxCalls) throw new QlooError("upstream call budget exhausted", { kind: "budget" });
    used += 1; // counted before the call so failed calls spend budget too
    return transport.get(path, params);
  }

  return {
    get callsUsed() { return used; },
    get maxCalls() { return maxCalls; },
    get source() { return transport.source || "qloo-live"; },

    // GET /v2/tags?filter.query=<term>&take=5: genres, cuisines and interests resolve to TAG ids
    // (the form signal.interests.tags takes). The exact-name match, when there is one, comes first.
    async searchTags(term) {
      const query = clean(term, 100);
      if (!query) throw new QlooError("seed term must be 1-100 characters", { kind: "input" });
      const tags = extractTags(await call("/v2/tags", { "filter.query": query, take: 5 }));
      const exact = tags.find((t) => t.name.toLowerCase() === query.toLowerCase());
      return exact ? [exact, ...tags.filter((t) => t !== exact)] : tags;
    },

    // GET /search?query=<term>&types=<comma list>&take=5  (NOT `limit`: it does not exist).
    // Looks up ENTITIES by name (a named artist, film, brand, place). The docs say "no results" is an
    // HTTP 404 {code, reason, message}, so a 404 here means zero hits, not an upstream failure.
    async search(term, types) {
      const query = clean(term, 100);
      if (!query) throw new QlooError("seed term must be 1-100 characters", { kind: "input" });
      const params = { query, take: 5 };
      if (Array.isArray(types) && types.length) params.types = types.join(",");
      let payload;
      try {
        payload = await call("/search", params);
      } catch (err) {
        if (err instanceof QlooError && err.kind === "http" && err.status === 404) return [];
        throw err;
      }
      return extractEntities(payload);
    },

    // GET /v2/insights (query string; POST is unsupported for hackathon keys).
    // CONFIDENCE LOW for the place location filter: the docs conflict on which
    // location family takes effect for urn:entity:place. `filter.location.query`
    // is the form used by the published recipe, so that is what is sent, and it
    // is sent for places only.
    async insights({ filterType, entityIds, tagIds, city, take = MAX_ROWS } = {}) {
      if (!SUPPORTED_FILTER_TYPES.has(filterType)) throw new QlooError("unsupported Qloo entity type", { kind: "input" });
      const uniq = (list) => [...new Set((list || []).filter((x) => typeof x === "string" && x && !x.includes(",")))].slice(0, 5);
      const ids = uniq(entityIds);
      const tags = uniq(tagIds);
      if (!ids.length && !tags.length) throw new QlooError("at least one Qloo entity or tag id is required", { kind: "input" });
      const size = Number.isInteger(take) && take >= 1 && take <= 50 ? take : MAX_ROWS;
      const params = { "filter.type": filterType };
      if (ids.length) params["signal.interests.entities"] = ids.join(",");
      if (tags.length) params["signal.interests.tags"] = tags.join(",");
      params.take = size;
      const place = clean(city, 80);
      if (filterType === "urn:entity:place" && place) params["filter.location.query"] = place;
      return extractEntities(await call("/v2/insights", params)).slice(0, MAX_ROWS);
    },
  };
}
