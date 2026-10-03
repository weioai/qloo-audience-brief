import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import * as entry from "../src/worker.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (p) => readFileSync(join(root, p), "utf8");
const srcFiles = readdirSync(join(root, "src")).filter((f) => f.endsWith(".mjs"));
const shipped = [...srcFiles.map((f) => `src/${f}`), "README.md", "wrangler.toml", "package.json", "LICENSE"];

test("src/ is Web-API only: no node: imports, no process/require, no dependencies", () => {
  assert.ok(srcFiles.length >= 10);
  for (const f of srcFiles) {
    const text = read(`src/${f}`);
    assert.ok(!/from\s+["']node:/.test(text) && !/import\(["']node:/.test(text), `${f} imports node:`);
    assert.ok(!/\brequire\(/.test(text), `${f} uses require`);
    assert.ok(!/\bprocess\./.test(text), `${f} uses process`);
    for (const m of text.matchAll(/^import\s.*from\s+["']([^"']+)["']/gm)) {
      assert.ok(m[1].startsWith("./"), `${f} imports a non-relative module: ${m[1]}`);
    }
  }
  const pkg = JSON.parse(read("package.json"));
  assert.deepEqual(pkg, { name: "qloo-audience-brief", private: true, type: "module", scripts: { test: "node --test test/*.test.mjs" } });
});

test("nothing shipped mentions internal infrastructure, accounts or the contest", () => {
  const forbidden = [/devpost/i, /vault/i, /account[_ -]?id/i, /\b[0-9a-f]{32}\b/i, /registration/i, /submission/i, /hackathon entry/i];
  for (const f of shipped) {
    const text = read(f);
    for (const re of forbidden) assert.ok(!re.test(text), `${f} matches ${re}`);
  }
});

test("README names no hosts other than the demo host and its repository", () => {
  const hosts = new Set([...read("README.md").matchAll(/https?:\/\/([^/\s)'"`]+)/g)].map((m) => m[1].replace(/[.,;:]+$/, "")));
  assert.deepEqual([...hosts].sort(), ["audience-brief.weio.ai", "github.com"]);
  for (const m of read("README.md").matchAll(/https?:\/\/github\.com\/[^\s)'"`]*/g)) assert.equal(m[0].replace(/[.,]$/, ""), "https://github.com/weioai/qloo-audience-brief");
});

test("source references only the documented hosts", () => {
  const allowed = new Set(["hackathon.api.qloo.com", "audience-brief.weio.ai", "github.com", "www.w3.org"]);
  for (const f of srcFiles) {
    for (const m of read(`src/${f}`).matchAll(/https?:\/\/([^/\s)'"`<>]+)/g)) {
      assert.ok(allowed.has(m[1]), `${f} mentions host ${m[1]}`);
    }
  }
});

test("no secrets or key-like strings are committed", () => {
  for (const f of shipped) {
    const text = read(f);
    assert.ok(!/(api[_-]?key|token|secret)\s*[:=]\s*["'][A-Za-z0-9_-]{16,}["']/i.test(text), `${f} looks like it holds a secret`);
    assert.ok(!/sk-[A-Za-z0-9]{20,}/.test(text), `${f} has an sk- key`);
  }
  const wrangler = read("wrangler.toml");
  assert.ok(!/account_id/i.test(wrangler) && !/^\s*routes?\s*=/m.test(wrangler) && !/QLOO_API_KEY\s*=/.test(wrangler));
  assert.match(wrangler, /^name = "weio-audience-brief"$/m);
  assert.match(wrangler, /^main = "src\/worker\.mjs"$/m);
  assert.match(wrangler, /^compatibility_date = "2026-09-01"$/m);
  assert.match(wrangler, /^MODE = "fixtures"/m);
  assert.match(wrangler, /^LLM_MODE = "recorded"/m);
});

test("the licence is MIT, held by Weio, Inc.", () => {
  const text = read("LICENSE");
  assert.match(text, /^MIT License/);
  assert.match(text, /Copyright \(c\) 2026 Weio, Inc\./);
});

test("README carries the required honest-status and AI-built statements", () => {
  const text = read("README.md");
  assert.ok(text.includes("Live Qloo calls are implemented from Qloo's public documentation, but they have never been run against the real Qloo API"));
  assert.ok(text.includes("Weio does not hold an authorized Qloo hackathon API key yet"));
  assert.ok(text.includes("The hosted demo at https://audience-brief.weio.ai runs on labelled fixture data until Weio holds a key; live mode is not switched on there."));
  assert.ok(text.includes("Built by AI: this project was designed and written by AI agents (Anthropic Claude and OpenAI Codex) working for Weio, Inc.; a human owner is accountable for it. Not affiliated with or endorsed by Qloo."));
  assert.ok(/original Python scaffold[^.]*OpenAI Codex agent/.test(text) && /Anthropic Claude agent ported/.test(text));
  assert.ok(text.includes("Not affiliated with Qloo"));
  assert.ok(/Build dates: all of the code[^.]*October 2026/.test(text));
});

test("README describes the hosted demo as fixtures-only and hardcodes no repository in the Worker", () => {
  const text = read("README.md");
  assert.match(text, /Hosted demo \(fixtures mode\): https:\/\/audience-brief\.weio\.ai\./);
  assert.ok(!/live mode is (on|enabled) on the hosted demo/i.test(text));
  for (const f of srcFiles) {
    assert.ok(!/github\.com\/weioai/.test(read(`src/${f}`)), `${f} hardcodes the repository; it comes from REPO_URL`);
  }
  assert.match(text, /before pointing anyone at them/);
});

test("README describes the fixed pipeline honestly and the privacy limits plainly", () => {
  const text = read("README.md");
  assert.match(text, /not itself an autonomous agent: the model never chooses a Qloo call/);
  assert.ok(!/\*\*Agent loop\*\*/.test(text));
  assert.match(text, /a name typed as a seed is sent as typed/);
  assert.match(text, /Seeds proposed by a model are returned to you for review; they are not sent to Qloo/);
  assert.ok(!/\*\*Never\*\* sent to Qloo: the site summary, the business name, names/.test(text), "the old over-broad privacy claim is gone");
  assert.match(text, /there is no daily ceiling/);
  assert.match(text, /not cancelled/);
});

test("live-mode setup keeps the model route off until the deployer approves it", () => {
  const text = read("README.md");
  const wrangler = read("wrangler.toml");
  assert.match(text, /set `LLM_MODE = "template"`/);
  assert.match(text, /Do not turn on `workers-ai` until your model policy allows/);
  assert.ok(!/set `LLM_MODE = "workers-ai"`/.test(text));
  assert.match(wrangler, /WORKERS_AI_APPROVED = "yes"/);
  assert.match(wrangler, /keep LLM_MODE = "template"/);
  assert.match(wrangler, /\[\[ratelimits\]\]/);
  assert.ok(!/^\s*\[ai\]/m.test(wrangler) && !/^\s*binding\s*=/m.test(wrangler), "no active AI binding ships");
});

test("src never passes redirect: \"error\" (the Workers runtime rejects it)", () => {
  for (const f of srcFiles) {
    const text = read(`src/${f}`);
    for (const m of text.matchAll(/redirect\s*:\s*([^,}\n]+)/g)) {
      assert.ok(/^["'](manual|follow)["']/.test(m[1].trim()), `${f}: redirect: ${m[1]}`);
    }
  }
  assert.match(read("src/qloo.mjs"), /redirect: "manual"/);
});

test("the project directory holds only publishable files (deploy scripts and scaffolds live outside it)", () => {
  assert.deepEqual(readdirSync(root).sort(), ["LICENSE", "README.md", "package.json", "src", "test", "wrangler.toml"]);
  for (const dir of ["src", "test"]) {
    for (const f of readdirSync(join(root, dir))) assert.ok(f.endsWith(".mjs"), `${dir}/${f}`);
  }
});

test("the Workers entry module exports only the default handler (workerd rejects non-handler named exports)", () => {
  assert.deepEqual(Object.keys(entry), ["default"]);
  assert.equal(typeof entry.default.fetch, "function");
});
