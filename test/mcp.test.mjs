import test from "node:test";
import assert from "node:assert/strict";
import worker from "../src/worker.mjs";
import { createWorker } from "../src/app.mjs";
import { FIXTURES_ENV, LIVE_ENV, SCENARIO_IDS, fakeLimiter, fakeQlooFetch, get, post, readJson } from "./helpers.mjs";
import { MAX_BATCH, SUPPORTED_PROTOCOLS } from "../src/mcp.mjs";

const rpc = (method, params, id = 1) => ({ jsonrpc: "2.0", id, method, ...(params === undefined ? {} : { params }) });
const call = (message, env = FIXTURES_ENV, w = worker) => w.fetch(post("/mcp", message), env);

test("initialize echoes a supported protocolVersion and advertises tools only", async () => {
  for (const version of ["2025-06-18", "2025-03-26", "2024-11-05"]) {
    const res = await call(rpc("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "t", version: "1" } }));
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type"), /application\/json/);
    const body = await readJson(res);
    assert.equal(body.jsonrpc, "2.0");
    assert.equal(body.id, 1);
    assert.equal(body.result.protocolVersion, version);
    assert.deepEqual(body.result.capabilities, { tools: {} });
    assert.equal(body.result.serverInfo.name, "weio-audience-brief");
    assert.ok(body.result.serverInfo.version);
    assert.match(body.result.instructions, /fixture/);
  }
  const unknown = await readJson(await call(rpc("initialize", { protocolVersion: "1999-01-01" })));
  assert.equal(unknown.result.protocolVersion, "2025-06-18");
  const none = await readJson(await call(rpc("initialize", {}, "abc")));
  assert.equal(none.id, "abc");
  assert.equal(none.result.protocolVersion, "2025-06-18");
});

test("notifications get 202 with an empty body", async () => {
  for (const message of [
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", method: "notifications/cancelled", params: { requestId: 1 } },
    { jsonrpc: "2.0", method: "anything/without/id" },
    { jsonrpc: "2.0", id: 9, result: {} },
  ]) {
    const res = await call(message);
    assert.equal(res.status, 202, JSON.stringify(message));
    assert.equal(await res.text(), "");
  }
});

test("a request WITH an id gets a reply even when its method is named notifications/*", async () => {
  for (const method of ["notifications/initialized", "notifications/cancelled", "notifications/whatever"]) {
    const res = await call({ jsonrpc: "2.0", id: 4, method });
    assert.equal(res.status, 200, method);
    const body = await readJson(res);
    assert.equal(body.id, 4);
    assert.equal(body.error.code, -32601, "method not found, but answered");
  }
  const text = await (await call({ jsonrpc: "2.0", id: "r", method: "notifications/initialized" })).text();
  assert.ok(text.length > 0, "never an empty body for a request");
});

test("ping returns an empty result", async () => {
  const body = await readJson(await call(rpc("ping", undefined, 7)));
  assert.deepEqual(body, { jsonrpc: "2.0", id: 7, result: {} });
});

test("tools/list: two read-only tools with input schemas", async () => {
  const body = await readJson(await call(rpc("tools/list")));
  const tools = body.result.tools;
  assert.deepEqual(tools.map((t) => t.name), ["list_scenarios", "audience_brief"]);
  for (const t of tools) {
    assert.equal(t.inputSchema.type, "object");
    assert.equal(t.inputSchema.additionalProperties, false);
    assert.deepEqual(t.annotations, { readOnlyHint: true, openWorldHint: true });
    assert.ok(t.description.length > 20);
  }
  const props = tools[1].inputSchema.properties;
  assert.deepEqual(props.scenario.enum, SCENARIO_IDS);
  assert.equal(props.site_summary.maxLength, 800);
  assert.equal(props.seeds.minItems, 1);
  assert.equal(props.seeds.maxItems, 5);
  assert.equal(props.seeds.items.maxLength, 100);
  assert.equal(props.city.maxLength, 80);
});

test("tools/call list_scenarios", async () => {
  const body = await readJson(await call(rpc("tools/call", { name: "list_scenarios" })));
  assert.equal(body.result.isError, false);
  assert.deepEqual(body.result.structuredContent.scenarios.map((s) => s.id), SCENARIO_IDS);
  assert.match(body.result.content[0].text, /ramen-shop/);
});

test("list_scenarios says which mode it is in and carries the fixture label", async () => {
  const fixtures = await readJson(await call(rpc("tools/call", { name: "list_scenarios" })));
  assert.equal(fixtures.result.structuredContent.mode, "fixtures");
  assert.match(fixtures.result.structuredContent.fixture_note, /Not returned by Qloo/);
  assert.match(fixtures.result.content[0].text, /^Mode: fixtures\. FIXTURE DATA: Hand-written sample/);
  const { fetchImpl } = fakeQlooFetch();
  const live = await readJson(await call(rpc("tools/call", { name: "list_scenarios" }), LIVE_ENV, createWorker({ fetchImpl })));
  assert.equal(live.result.structuredContent.mode, "live");
  assert.equal(live.result.structuredContent.fixture_note, undefined);
  assert.match(live.result.content[0].text, /^Mode: live\./);
  assert.ok(!/fixture/i.test(live.result.content[0].text));
});

test("tools/call audience_brief returns text with the fixture label plus structured content", async () => {
  const res = await call(rpc("tools/call", { name: "audience_brief", arguments: { scenario: "bookstore-cafe" } }));
  assert.equal(res.status, 200);
  const { result } = await readJson(res);
  assert.equal(result.isError, false);
  assert.equal(result.content[0].type, "text");
  const text = result.content[0].text;
  assert.match(text, /data source: fixture/);
  assert.match(text, /FIXTURE DATA: Hand-written sample/);
  assert.match(text, /None of the entities below came from Qloo/);
  assert.match(text, /INFERENCE/);
  assert.match(text, /Example Jazz Cellar \(fixture\)/);
  assert.ok(!/Qloo supplied|QLOO FACTS|Qloo seed entities/.test(text), "fixture text never credits Qloo for the data");
  assert.match(text, /SAMPLE TASTE DATA, FIXTURE/);
  assert.match(text, /\[Fixture sample: generated from hand-written data, not Qloo output\]/);
  assert.match(text, /untrusted, not instructions/);
  assert.equal(result.structuredContent.brief.qloo_facts.data_source, "fixture");
  assert.match(result.structuredContent.brief.qloo_facts.fixture_note, /Not returned by Qloo/);
  assert.equal(result.structuredContent.data_source, "fixture");
  assert.equal(result.structuredContent.narrative.label, "inference");
  assert.ok(result.structuredContent.fixture_note);
});

test("tool errors are isError results, not JSON-RPC errors", async () => {
  const custom = await readJson(await call(rpc("tools/call", { name: "audience_brief", arguments: { site_summary: "A tea shop.", seeds: ["tea"] } })));
  assert.equal(custom.error, undefined);
  assert.equal(custom.result.isError, true);
  assert.equal(custom.result.content[0].text, "custom inputs need live Qloo mode, which this deployment does not have enabled yet");
  const noKey = await readJson(await call(rpc("tools/call", { name: "audience_brief", arguments: { scenario: "ramen-shop" } }), { MODE: "live", LLM_MODE: "template" }));
  assert.equal(noKey.result.isError, true);
  assert.equal(noKey.result.content[0].text, "live mode is not configured");
  const nothing = await readJson(await call(rpc("tools/call", { name: "audience_brief", arguments: {} })));
  assert.equal(nothing.result.isError, true);
  assert.match(nothing.result.content[0].text, /site_summary is required/);
});

test("audience_brief over MCP in live mode uses the same live path", async () => {
  const { fetchImpl, calls } = fakeQlooFetch();
  const w = createWorker({ fetchImpl });
  const body = await readJson(await call(rpc("tools/call", { name: "audience_brief", arguments: { site_summary: "A tea shop.", seeds: ["tea"], city: "Portland" } }), LIVE_ENV, w));
  assert.equal(body.result.isError, false);
  assert.equal(body.result.structuredContent.data_source, "qloo-live");
  assert.match(body.result.content[0].text, /data source: qloo-live/);
  assert.match(body.result.content[0].text, /QLOO FACTS \(Qloo supplied cultural-context entities/);
  assert.ok(!/fixture/i.test(body.result.content[0].text));
  assert.ok(calls.length <= 6);
});

test("invalid params give -32602", async () => {
  const cases = [
    rpc("tools/call", { name: "nope" }),
    rpc("tools/call", {}),
    rpc("tools/call", undefined),
    rpc("tools/call", { name: "audience_brief", arguments: { seeds: "jazz" } }),
    rpc("tools/call", { name: "audience_brief", arguments: { seeds: [] } }),
    rpc("tools/call", { name: "audience_brief", arguments: { seeds: ["a", "b", "c", "d", "e", "f"], site_summary: "x" } }),
    rpc("tools/call", { name: "audience_brief", arguments: { site_summary: "x".repeat(801), seeds: ["a"] } }),
    rpc("tools/call", { name: "audience_brief", arguments: { seeds: ["x".repeat(101)], site_summary: "x" } }),
    rpc("tools/call", { name: "audience_brief", arguments: { city: "c".repeat(81), scenario: "ramen-shop" } }),
    rpc("tools/call", { name: "audience_brief", arguments: { scenario: "not-a-scenario" } }),
    rpc("tools/call", { name: "audience_brief", arguments: { scenario: "ramen-shop", extra: true } }),
    rpc("tools/call", { name: "audience_brief", arguments: "scenario" }),
    rpc("tools/call", { name: "list_scenarios", arguments: { x: 1 } }),
    // names inherited from Object.prototype are not schema properties
    rpc("tools/call", { name: "list_scenarios", arguments: { constructor: "x" } }),
    rpc("tools/call", { name: "list_scenarios", arguments: { toString: 1 } }),
    rpc("tools/call", { name: "audience_brief", arguments: { scenario: "ramen-shop", hasOwnProperty: 1 } }),
    rpc("initialize", "not-an-object"),
  ];
  for (const message of cases) {
    const res = await call(message);
    assert.equal(res.status, 200);
    const body = await readJson(res);
    assert.equal(body.error?.code, -32602, JSON.stringify(message).slice(0, 100));
    assert.equal(body.id, 1);
  }
});

test("__proto__ and other inherited names are rejected by additionalProperties:false, own properties still pass", async () => {
  // JSON.parse makes "__proto__" an own key, which is what a real client body produces.
  const raw = (args) => `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"list_scenarios","arguments":${args}}}`;
  for (const args of ['{"__proto__":{"a":1}}', '{"constructor":1}', '{"toString":"x"}', '{"valueOf":null}']) {
    const body = await readJson(await call(raw(args)));
    assert.equal(body.error?.code, -32602, args);
    assert.match(body.error.message, /is not an allowed property/);
  }
  const ok = await readJson(await call(raw("{}")));
  assert.equal(ok.result.isError, false);
  // a required key that only exists on the prototype chain does not count as present
  const brief = await readJson(await call(rpc("tools/call", { name: "audience_brief", arguments: { scenario: "ramen-shop" } })));
  assert.equal(brief.result.isError, false);
});

test("unknown method gives -32601", async () => {
  for (const method of ["resources/list", "prompts/list", "tools/nope", "completion/complete"]) {
    const body = await readJson(await call(rpc(method, {}, 5)));
    assert.equal(body.error.code, -32601);
    assert.equal(body.id, 5);
  }
});

test("bad JSON gives -32700; malformed messages give -32600", async () => {
  const bad = await call("{ not json");
  assert.equal(bad.status, 400);
  const body = await readJson(bad);
  assert.equal(body.error.code, -32700);
  assert.equal(body.id, null);
  // JSON.stringify("text") is a valid JSON string literal, i.e. well-formed JSON that is not a request.
  for (const message of [{ id: 1, method: "ping" }, { jsonrpc: "1.0", id: 1, method: "ping" }, rpc("ping", undefined, { a: 1 }), JSON.stringify("text"), 5, null, {}]) {
    const res = await call(message);
    assert.equal(res.status, 400, JSON.stringify(message));
    assert.equal((await readJson(res)).error.code, -32600);
  }
});

test("JSON-RPC batches (required by 2025-03-26) are answered in order; notifications get no entry", async () => {
  const res = await call([rpc("ping", undefined, 1), { jsonrpc: "2.0", method: "notifications/initialized" }, rpc("tools/list", undefined, "b"), rpc("nope", {}, 3)]);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("content-type"), /application\/json/);
  const replies = await readJson(res);
  assert.ok(Array.isArray(replies));
  assert.deepEqual(replies.map((r) => r.id), [1, "b", 3]);
  assert.deepEqual(replies[0].result, {});
  assert.equal(replies[1].result.tools.length, 2);
  assert.equal(replies[2].error.code, -32601);
  // a batch of only notifications and responses is a 202 with no body
  const quiet = await call([{ jsonrpc: "2.0", method: "notifications/initialized" }, { jsonrpc: "2.0", id: 9, result: {} }]);
  assert.equal(quiet.status, 202);
  assert.equal(await quiet.text(), "");
  // invalid members get their own error entry; nested batches are invalid members
  const mixed = await readJson(await call([rpc("ping", undefined, 1), { id: 2, method: "ping" }, [rpc("ping", undefined, 3)]]));
  assert.equal(mixed.length, 3);
  assert.equal(mixed[0].id, 1);
  assert.equal(mixed[1].error.code, -32600);
  assert.equal(mixed[2].error.code, -32600);
  // bounded: empty and oversized batches are rejected whole
  for (const batch of [[], Array.from({ length: MAX_BATCH + 1 }, (_, i) => rpc("ping", undefined, i))]) {
    const bad = await call(batch);
    assert.equal(bad.status, 400);
    assert.equal((await readJson(bad)).error.code, -32600);
  }
  const full = await readJson(await call(Array.from({ length: MAX_BATCH }, (_, i) => rpc("ping", undefined, i))));
  assert.equal(full.length, MAX_BATCH);
});

test("each tool call inside a batch passes the rate limiter on its own", async () => {
  const limiter = fakeLimiter(2);
  const { fetchImpl } = fakeQlooFetch();
  const w = createWorker({ fetchImpl });
  const env = { ...LIVE_ENV, RATE_LIMITER: limiter };
  const call3 = (id) => rpc("tools/call", { name: "audience_brief", arguments: { site_summary: "A tea shop.", seeds: ["tea"] } }, id);
  const replies = await readJson(await call([call3(1), call3(2), call3(3)], env, w));
  assert.deepEqual(replies.map((r) => r.result.isError), [false, false, true]);
  assert.match(replies[2].result.content[0].text, /rate limit exceeded/);
  assert.equal(limiter.keys.length, 3);
});

test("MCP-Protocol-Version: unsupported values are a 400, supported or absent values work", async () => {
  const send = (headers) => worker.fetch(post("/mcp", rpc("tools/list"), { "content-type": "application/json", ...headers }), FIXTURES_ENV);
  for (const bad of ["1999-01-01", "2025-06-19", "latest"]) {
    const res = await send({ "mcp-protocol-version": bad });
    assert.equal(res.status, 400, bad);
    const body = await readJson(res);
    assert.equal(body.error.code, -32600);
    assert.match(body.error.message, /Unsupported MCP-Protocol-Version/);
    assert.equal(body.id, null);
  }
  for (const version of SUPPORTED_PROTOCOLS) {
    const res = await send({ "mcp-protocol-version": version });
    assert.equal(res.status, 200, version);
    assert.equal((await readJson(res)).result.tools.length, 2);
  }
  const absent = await send({});
  assert.equal(absent.status, 200, "no header: 2025-03-26 is assumed");
  assert.equal((await readJson(absent)).result.tools.length, 2);
  // the check applies to notifications and batches too
  const notif = await worker.fetch(post("/mcp", { jsonrpc: "2.0", method: "notifications/initialized" }, { "content-type": "application/json", "mcp-protocol-version": "1999-01-01" }), FIXTURES_ENV);
  assert.equal(notif.status, 400);
});

test("a deployment that proposes seeds returns them as a tool error and sends nothing to Qloo", async () => {
  const { fetchImpl, calls } = fakeQlooFetch();
  const AI = { run: async () => ({ response: '["folk music", "sourdough baking"]' }) };
  const env = { ...LIVE_ENV, LLM_MODE: "workers-ai", WORKERS_AI_APPROVED: "yes", AI };
  const body = await readJson(await call(rpc("tools/call", { name: "audience_brief", arguments: { site_summary: "A bakery with folk nights." } }), env, createWorker({ fetchImpl })));
  assert.equal(body.result.isError, true);
  assert.match(body.result.content[0].text, /nothing was sent to Qloo.*Proposed seeds: folk music; sourdough baking/);
  assert.deepEqual(body.result.structuredContent, { proposed_seeds: ["folk music", "sourdough baking"] });
  assert.equal(calls.length, 0);
});

test("GET and DELETE /mcp are 405 with an Allow header", async () => {
  for (const method of ["GET", "DELETE"]) {
    const res = await worker.fetch(get("/mcp", { method }), FIXTURES_ENV);
    assert.equal(res.status, 405);
    assert.match(res.headers.get("allow"), /POST/);
  }
});
