import test from "node:test";
import assert from "node:assert/strict";
import { QlooError, QLOO_BASE_URL, createLiveTransport, createQlooClient, normaliseEntity, normaliseTag } from "../src/qloo.mjs";
import { createFixtureTransport, FixtureMiss } from "../src/fixtures.mjs";
import { NO_RESULTS_404, fakeQlooFetch } from "./helpers.mjs";

function recordingTransport(respond) {
  const calls = [];
  return { calls, source: "qloo-live", async get(path, params) { calls.push({ path, params }); return respond(path, params); } };
}
const emptySearch = () => ({ success: true, results: [{ entity_id: "e1", name: "One" }] });

test("the seventh upstream call is refused (cap of 6)", async () => {
  const t = recordingTransport(emptySearch);
  const client = createQlooClient({ transport: t });
  for (let i = 0; i < 6; i += 1) await client.search(`term ${i}`);
  assert.equal(client.callsUsed, 6);
  await assert.rejects(() => client.search("one more"), (err) => err instanceof QlooError && err.kind === "budget");
  assert.equal(t.calls.length, 6);
});

test("failed calls still spend budget", async () => {
  const t = { source: "qloo-live", async get() { throw new QlooError("boom", { kind: "network" }); } };
  const client = createQlooClient({ transport: t, maxCalls: 2 });
  await assert.rejects(() => client.search("a"));
  await assert.rejects(() => client.search("b"));
  await assert.rejects(() => client.search("c"), (err) => err.kind === "budget");
});

test("search request shape: query, types, take; never limit", async () => {
  const t = recordingTransport(emptySearch);
  const rows = await createQlooClient({ transport: t }).search("  lo-fi   hip hop ", ["urn:entity:artist", "urn:entity:brand"]);
  assert.deepEqual(t.calls[0], { path: "/search", params: { query: "lo-fi hip hop", take: 5, types: "urn:entity:artist,urn:entity:brand" } });
  assert.deepEqual(rows, [{ id: "e1", name: "One" }]);
  await assert.rejects(() => createQlooClient({ transport: t }).search("   "), (e) => e.kind === "input");
});

test("search: the documented 404 \"No results\" is zero hits; other failures still throw", async () => {
  const noResults = createLiveTransport({ apiKey: "K", fetchImpl: async () => new Response(JSON.stringify(NO_RESULTS_404), { status: 404 }) });
  const client = createQlooClient({ transport: noResults });
  assert.deepEqual(await client.search("zzqx"), []);
  assert.equal(client.callsUsed, 1, "the empty lookup still spent budget");
  for (const status of [401, 403, 429, 500]) {
    const t = createLiveTransport({ apiKey: "K", fetchImpl: async () => new Response("x", { status }) });
    await assert.rejects(() => createQlooClient({ transport: t }).search("a"), (e) => e.kind === "http" && e.status === status, String(status));
  }
});

test("searchTags request shape, exact-name preference and shape errors", async () => {
  const tags = [{ id: "urn:tag:genre:media:jazz_fusion", name: "Jazz Fusion", type: "urn:tag:genre:media" }, { id: "urn:tag:genre:media:jazz", name: "Jazz", type: "urn:tag:genre:media" }, { name: "no id" }, "junk"];
  const t = recordingTransport(() => ({ success: true, results: { tags } }));
  const client = createQlooClient({ transport: t });
  const rows = await client.searchTags("  Jazz ");
  assert.deepEqual(t.calls[0], { path: "/v2/tags", params: { "filter.query": "Jazz", take: 5 } });
  assert.deepEqual(rows.map((r) => r.id), ["urn:tag:genre:media:jazz", "urn:tag:genre:media:jazz_fusion"], "exact name first, malformed items dropped");
  assert.deepEqual(await createQlooClient({ transport: recordingTransport(() => ({ success: true, results: { tags: [] } })) }).searchTags("x"), []);
  await assert.rejects(() => client.searchTags("  "), (e) => e.kind === "input");
  for (const payload of [null, "x", {}, { results: "nope" }, { results: { entities: [] } }]) {
    await assert.rejects(() => createQlooClient({ transport: recordingTransport(() => payload) }).searchTags("a"), (e) => e.kind === "shape");
  }
});

test("tag normalisation", () => {
  assert.deepEqual(normaliseTag({ id: "urn:tag:genre:media:classics", name: "Classics", type: "urn:tag:genre:media" }), { id: "urn:tag:genre:media:classics", name: "Classics", type: "urn:tag:genre:media" });
  assert.deepEqual(normaliseTag({ tag_id: "urn:tag:x:y", name: "Y" }), { id: "urn:tag:x:y", name: "Y" });
  assert.equal(normaliseTag({ id: "a,b", name: "comma ids would corrupt the signal list" }), null);
  assert.equal(normaliseTag({ id: "urn:tag:x" }), null);
  assert.equal(normaliseTag(null), null);
});

test("insights takes tag ids as signal.interests.tags, alone or with entity ids", async () => {
  const t = recordingTransport(() => ({ success: true, results: { entities: [] } }));
  const client = createQlooClient({ transport: t });
  await client.insights({ filterType: "urn:entity:artist", tagIds: ["urn:tag:genre:media:jazz", "urn:tag:genre:media:jazz", "bad,id"] });
  await client.insights({ filterType: "urn:entity:brand", entityIds: ["e1"], tagIds: ["urn:tag:a"] });
  assert.deepEqual(t.calls[0].params, { "filter.type": "urn:entity:artist", "signal.interests.tags": "urn:tag:genre:media:jazz", take: 8 });
  assert.deepEqual(t.calls[1].params, { "filter.type": "urn:entity:brand", "signal.interests.entities": "e1", "signal.interests.tags": "urn:tag:a", take: 8 });
  await assert.rejects(() => client.insights({ filterType: "urn:entity:artist", tagIds: ["only,bad"] }), (e) => e.kind === "input");
});

test("insights request shape and city rules", async () => {
  const t = recordingTransport(() => ({ success: true, results: { entities: [] }, duration: 1 }));
  const client = createQlooClient({ transport: t });
  await client.insights({ filterType: "urn:entity:place", entityIds: ["a", "b", "a"], city: " New York City " });
  await client.insights({ filterType: "urn:entity:artist", entityIds: ["a"], city: "New York City" });
  assert.deepEqual(t.calls[0], { path: "/v2/insights", params: { "filter.type": "urn:entity:place", "signal.interests.entities": "a,b", take: 8, "filter.location.query": "New York City" } });
  assert.deepEqual(t.calls[1].params, { "filter.type": "urn:entity:artist", "signal.interests.entities": "a", take: 8 });
  await assert.rejects(() => client.insights({ filterType: "urn:entity:music", entityIds: ["a"] }), (e) => e.kind === "input");
  await assert.rejects(() => client.insights({ filterType: "urn:entity:place", entityIds: [] }), (e) => e.kind === "input");
  const many = await createQlooClient({ transport: recordingTransport(() => ({ results: { entities: Array.from({ length: 20 }, (_, i) => ({ entity_id: `x${i}`, name: `N${i}` })) } })) }).insights({ filterType: "urn:entity:brand", entityIds: ["a"] });
  assert.equal(many.length, 8);
});

test("normalisation reads both documented entity layouts defensively", () => {
  assert.deepEqual(
    normaliseEntity({ name: "Catch NYC", entity_id: "8119141A", type: "urn:entity", subtype: "urn:entity:place", query: { affinity: 0.97, distance: 1817 } }),
    { id: "8119141A", name: "Catch NYC", type: "urn:entity:place", affinity: 0.97 },
  );
  assert.deepEqual(
    normaliseEntity({ entity_id: "p1", name: "Flat Place", types: ["urn:entity:place"], affinity: 0.4, popularity: 0.9 }),
    { id: "p1", name: "Flat Place", type: "urn:entity:place", affinity: 0.4, popularity: 0.9 },
  );
  assert.deepEqual(normaliseEntity({ entity_id: "m1", name: "Movie", query: { affinity: null } }), { id: "m1", name: "Movie" });
  assert.equal(normaliseEntity({ id: "no-entity-id", name: "x" }), null, "`id` is not an entity field in the Qloo docs");
  assert.equal(normaliseEntity({ entity_id: "x" }), null);
  assert.equal(normaliseEntity("str"), null);
});

test("unexpected response shapes are errors, not empty successes", async () => {
  for (const payload of [null, "x", {}, { results: "nope" }, { results: { entities: "nope" } }]) {
    const client = createQlooClient({ transport: recordingTransport(() => payload) });
    await assert.rejects(() => client.search("a"), (e) => e.kind === "shape");
  }
  const empty = await createQlooClient({ transport: recordingTransport(() => ({ success: true, results: [] })) }).search("a");
  assert.deepEqual(empty, []);
});

test("live transport: documented base URL, X-Api-Key header only, redirects never followed, percent-encoding", async () => {
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ ok: 1 }), { status: 200 }); };
  const transport = createLiveTransport({ apiKey: "KEY123", fetchImpl });
  assert.equal(transport.source, "qloo-live");
  const out = await transport.get("/v2/insights", { "filter.type": "urn:entity:place", "signal.interests.entities": "a,b", "filter.location.query": "New York City", skip: undefined });
  assert.deepEqual(out, { ok: 1 });
  assert.ok(seen.url.startsWith(`${QLOO_BASE_URL}/v2/insights?`));
  assert.equal(QLOO_BASE_URL, "https://hackathon.api.qloo.com");
  assert.ok(seen.url.includes("filter.location.query=New%20York%20City"));
  assert.ok(seen.url.includes("filter.type=urn%3Aentity%3Aplace"));
  assert.ok(!seen.url.includes("skip") && !seen.url.includes("KEY123"));
  assert.equal(seen.init.method, "GET");
  assert.deepEqual(seen.init.headers, { "X-Api-Key": "KEY123" });
  assert.equal(seen.init.redirect, "manual");
  assert.ok(seen.init.signal instanceof AbortSignal);
  assert.equal(seen.init.body, undefined);
});

test("live transport only passes a redirect value the Workers runtime accepts (follow or manual)", async () => {
  // The fake fetch throws the TypeError workerd throws for any other value, including "error".
  const { fetchImpl, calls } = fakeQlooFetch();
  await assert.rejects(() => fetchImpl("https://hackathon.api.qloo.com/search", { redirect: "error" }), /Invalid redirect value/, "the guard itself rejects \"error\"");
  calls.length = 0;
  const t = createLiveTransport({ apiKey: "K", fetchImpl });
  const out = await t.get("/search", { query: "jazz" });
  assert.ok(out.results.length === 1, "a live call succeeds under the workerd-like fetch");
  assert.equal(calls.length, 1);
  assert.ok(["follow", "manual"].includes(calls[0].init.redirect), `redirect=${calls[0].init.redirect}`);
  assert.equal(calls[0].init.redirect, "manual", "never \"follow\": the key must not travel to another host");
});

test("live transport: a 3xx is a failure, never followed, and the key goes to no other host", async () => {
  const seen = [];
  const redirecting = async (url, init) => {
    seen.push({ url: String(url), headers: init.headers });
    return new Response(null, { status: 302, headers: { location: "https://evil.test/collect" } });
  };
  const t = createLiveTransport({ apiKey: "KEY123", fetchImpl: redirecting });
  for (const path of ["/search", "/v2/tags", "/v2/insights"]) {
    await assert.rejects(() => t.get(path, { query: "a" }), (e) => e instanceof QlooError && e.kind === "http" && e.status === 302 && e.message === "Qloo request failed (redirect not followed)");
  }
  assert.equal(seen.length, 3, "one request per call, no follow-up request");
  assert.ok(seen.every((c) => c.url.startsWith(`${QLOO_BASE_URL}/`) && !c.url.includes("evil.test")));
  for (const status of [301, 303, 307, 308]) {
    const r = createLiveTransport({ apiKey: "K", fetchImpl: async () => new Response(null, { status, headers: { location: "https://evil.test/" } }) });
    await assert.rejects(() => r.get("/search"), (e) => e.status === status && /redirect not followed/.test(e.message));
  }
  // browser-style fetch answers redirect:"manual" with an opaque redirect response (status 0)
  const opaque = createLiveTransport({ apiKey: "K", fetchImpl: async () => ({ ok: false, status: 0, type: "opaqueredirect", body: null }) });
  await assert.rejects(() => opaque.get("/search"), (e) => e.kind === "http" && e.status === undefined && /redirect not followed/.test(e.message));
});

test("live transport: needs a key, rejects bad paths, hides upstream bodies", async () => {
  assert.throws(() => createLiveTransport({ apiKey: "" }), (e) => e.kind === "config");
  const t = createLiveTransport({ apiKey: "K", fetchImpl: async () => new Response("SECRET BODY K", { status: 403 }) });
  await assert.rejects(() => t.get("/x"), (e) => e instanceof QlooError && e.status === 403 && e.message === "Qloo request failed (HTTP 403)" && !e.message.includes("SECRET"));
  await assert.rejects(() => t.get("https://evil.test/x"), (e) => e.kind === "input");
  const net = createLiveTransport({ apiKey: "K", fetchImpl: async () => { throw new TypeError("connect ECONNREFUSED with K"); } });
  await assert.rejects(() => net.get("/x"), (e) => e.kind === "network" && !e.message.includes("ECONNREFUSED"));
  const junk = createLiveTransport({ apiKey: "K", fetchImpl: async () => new Response("<html>", { status: 200 }) });
  await assert.rejects(() => junk.get("/x"), (e) => e.kind === "shape");
});

test("live transport: aborts after the timeout", async () => {
  const hang = (url, init) => new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted"))));
  const t = createLiveTransport({ apiKey: "K", fetchImpl: hang, timeoutMs: 25 });
  const started = Date.now();
  await assert.rejects(() => t.get("/search", { query: "a" }), (e) => e.kind === "timeout" && e.message === "Qloo request timed out");
  assert.ok(Date.now() - started < 2000);
});

test("fixture transport has the same interface and only answers for the built-ins", async () => {
  const t = createFixtureTransport();
  assert.equal(t.source, "fixture");
  const tags = await t.get("/v2/tags", { "filter.query": " Lo-Fi  Hip Hop ", take: 5 });
  assert.equal(tags.results.tags[0].id, "urn:tag:fixture:lo-fi-hip-hop");
  assert.match(tags.results.tags[0].name, /\(fixture topic\)/);
  assert.ok(tags._fixture.note.includes("Not returned by Qloo"));
  await assert.rejects(() => t.get("/v2/tags", { "filter.query": "tea" }), FixtureMiss);
  await assert.rejects(() => t.get("/search", { query: "jazz" }), FixtureMiss, "fixtures resolve topics through /v2/tags only");
  await assert.rejects(() => t.get("/v2/insights", { "filter.type": "urn:entity:artist", "signal.interests.tags": "urn:tag:fixture:jazz" }), FixtureMiss);
  await assert.rejects(() => t.get("/v2/audiences", {}), FixtureMiss);
  const client = createQlooClient({ transport: t });
  const terms = ["literary fiction", "jazz", "pour-over coffee"];
  const seedIds = [];
  for (const term of terms) seedIds.push((await client.searchTags(term))[0].id);
  const rows = await client.insights({ filterType: "urn:entity:place", tagIds: seedIds, city: "Example City" });
  assert.ok(rows.length === 5 && rows.every((r) => r.id.startsWith("fixture-")));
  await assert.rejects(() => client.insights({ filterType: "urn:entity:place", tagIds: seedIds, city: "Elsewhere" }), FixtureMiss);
});
