// Shared test helpers (not a test file: the glob is test/*.test.mjs).
export const ORIGIN = "https://demo.test";
export const FIXTURES_ENV = { MODE: "fixtures", LLM_MODE: "recorded" };
export const SCENARIO_IDS = ["ramen-shop", "bookstore-cafe", "yoga-studio"];

export const get = (path, init = {}) => new Request(ORIGIN + path, init);

export function post(path, body, headers = { "content-type": "application/json" }) {
  return new Request(ORIGIN + path, {
    method: "POST",
    headers,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

export async function readJson(response) {
  return JSON.parse(await response.text());
}

const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, "-");

// The Workers runtime (workerd) throws a TypeError from the Request constructor for any redirect
// value other than "follow" or "manual" ("error" is rejected). The fake does the same, so no live
// test can pass with a value that would fail on Workers.
export const WORKERD_REDIRECT_ERROR =
  'Invalid redirect value, must be one of "follow" or "manual" ("error" won\'t be implemented since it does not make sense at the edge; use "manual" and check the response status code).';

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
export const NO_RESULTS_404 = { code: 404, reason: "Not Found", message: "No results" };

// A recording fake of the global fetch, answering in Qloo's documented shapes.
//   status        forces an error status on every call
//   entities      how many insights rows to return
//   tags          false: /v2/tags finds nothing, so seeds fall back to /search
//   tagMiss       terms /v2/tags finds nothing for
//   searchMiss    terms /search answers with the documented 404 "No results" body
//   same          every seed resolves to this one id (dedupe tests)
export function fakeQlooFetch({ status = 200, errorBody = "", entities = 9, tags = true, tagMiss = [], searchMiss = [], same = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    const redirect = init.redirect;
    if (redirect !== undefined && !["follow", "manual"].includes(String(redirect).toLowerCase())) {
      throw new TypeError(WORKERD_REDIRECT_ERROR);
    }
    const u = new URL(url);
    calls.push({ url: String(url), host: u.host, path: u.pathname, params: u.searchParams, method: init.method, headers: new Headers(init.headers || {}), body: init.body, init });
    if (status !== 200) return new Response(errorBody, { status });
    if (u.pathname === "/v2/tags") {
      const term = u.searchParams.get("filter.query");
      if (!tags || tagMiss.includes(term)) return json({ success: true, duration: 0.02, results: { tags: [] } });
      return json({ success: true, duration: 0.02, results: { tags: [{ id: same || `urn:tag:live:${slug(term)}`, name: `Live ${term}`, type: "urn:tag:genre:media" }] } });
    }
    if (u.pathname === "/search") {
      const term = u.searchParams.get("query");
      if (searchMiss.includes(term)) return json(NO_RESULTS_404, 404);
      return json({
        success: true, duration: 0.02,
        results: [{ entity_id: same || `live-${slug(term)}`, name: `Live ${term}`, types: ["urn:entity:brand"], popularity: 0.5 }],
      });
    }
    if (u.pathname === "/v2/insights") {
      const type = u.searchParams.get("filter.type");
      const list = Array.from({ length: entities }, (_, i) => ({
        name: `Live ${type.split(":").pop()} ${i + 1}`,
        entity_id: `live-${type.split(":").pop()}-${i + 1}`,
        type: "urn:entity",
        subtype: type,
        query: { affinity: Math.round((0.95 - i * 0.05) * 100) / 100 },
      }));
      return json({ success: true, results: { entities: list }, duration: 30 });
    }
    return new Response("{}", { status: 404 });
  };
  return { fetchImpl, calls };
}

// A fake Workers Rate Limiting binding. `allow` is how many calls succeed before it starts refusing.
export function fakeLimiter(allow = Infinity) {
  const keys = [];
  return { keys, async limit({ key }) { keys.push(key); return { success: keys.length <= allow }; } };
}

export const LIVE_ENV = { MODE: "live", LLM_MODE: "template", QLOO_API_KEY: "test-key-not-real-123", RATE_LIMITER: fakeLimiter() };
