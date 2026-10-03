// The demo page (server-rendered shell) and its script (served at /app.js).
// CSP forbids inline script, so every behaviour lives in APP_JS. All dynamic
// text is inserted with textContent; the script never builds HTML strings.

export const FIXTURE_BANNER =
  "Fixtures mode: Qloo responses here are hand-written samples in Qloo's documented format, not real Qloo data. Live mode switches on once Weio has an authorized Qloo hackathon key.";

export const PRODUCT_NAME = "Taste-Context Brief";
export const AFFILIATION = "Built on Qloo's taste data. Not affiliated with or endorsed by Qloo.";

export const BUILT_BY_AI =
  "Built by AI: this project was designed and written by AI agents (Anthropic Claude and OpenAI Codex) working for Weio, Inc.; a human owner is accountable for it. Not affiliated with or endorsed by Qloo.";

const esc = (value) =>
  String(value).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='7' fill='%23134e4a'/%3E%3Cpath d='M9 21c3-9 11-9 14 0' fill='none' stroke='%23fcd34d' stroke-width='3' stroke-linecap='round'/%3E%3Ccircle cx='16' cy='13' r='2.5' fill='%23fcd34d'/%3E%3C/svg%3E";

const CSS = `
:root{
  --bg:#f7f6f2;--surface:#ffffff;--ink:#1c1b19;--muted:#5d5a52;--line:#dedbd2;
  --accent:#0f5b55;--accent-ink:#ffffff;--accent-soft:#e1f0ee;
  --amber-bg:#fff1c9;--amber-ink:#4a3500;--amber-line:#e3b341;
  --ok:#17653a;--bad:#9a1f1f;--bad-bg:#fdecec;--infer-bg:#ede7fb;--infer-ink:#3b2a73;
  --radius:10px;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
}
@media (prefers-color-scheme: dark){
  :root{
    --bg:#131412;--surface:#1c1d1a;--ink:#ecebe5;--muted:#a9a69b;--line:#34352f;
    --accent:#4cb5ab;--accent-ink:#06201d;--accent-soft:#17302d;
    --amber-bg:#3a2d0a;--amber-ink:#fbe7ae;--amber-line:#8a6a14;
    --ok:#5fcf8f;--bad:#ff8f8f;--bad-bg:#3a1c1c;--infer-bg:#2a2243;--infer-ink:#d6c9ff;
  }
}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
.banner{background:var(--amber-bg);color:var(--amber-ink);border-bottom:2px solid var(--amber-line);padding:8px 16px;font-size:.88rem;line-height:1.4;position:sticky;top:0;z-index:5}
.banner strong{font-weight:700}
.live-banner{background:var(--accent-soft);color:var(--ink);border-bottom:2px solid var(--accent)}
main,footer{max-width:860px;margin:0 auto;padding:0 16px}
header.hero{padding:28px 0 8px}
h1{font-size:1.75rem;line-height:1.2;margin:0 0 8px}
.lede{font-size:1.06rem;color:var(--muted);margin:0 0 4px;max-width:62ch}
h2{font-size:1.15rem;margin:28px 0 10px}
h3{font-size:1rem;margin:20px 0 6px}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:16px}
.scenarios{display:grid;gap:10px;grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}
button,.btn{font:inherit;cursor:pointer}
.scenario{display:block;width:100%;text-align:left;background:var(--surface);color:var(--ink);border:1px solid var(--line);border-radius:var(--radius);padding:12px 14px;min-height:44px}
.scenario:hover{border-color:var(--accent)}
.scenario[aria-pressed="true"]{border-color:var(--accent);background:var(--accent-soft)}
.scenario b{display:block}
.scenario span{display:block;color:var(--muted);font-size:.88rem}
:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
form{display:grid;gap:12px}
label{font-weight:600;font-size:.94rem;display:block;margin-bottom:4px}
input,textarea{width:100%;font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:8px;padding:10px 12px}
textarea{min-height:96px;resize:vertical}
.hint{color:var(--muted);font-size:.86rem;margin:4px 0 0}
.primary{background:var(--accent);color:var(--accent-ink);border:0;border-radius:8px;padding:11px 18px;font-weight:600;min-height:44px}
.primary[disabled]{opacity:.6;cursor:progress}
#status{min-height:1.5em;margin:14px 0 0;color:var(--muted)}
.error{background:var(--bad-bg);color:var(--bad);border:1px solid var(--bad);border-radius:var(--radius);padding:12px 14px;margin-top:12px}
.badge{display:inline-block;font-size:.78rem;font-weight:700;letter-spacing:.02em;padding:2px 9px;border-radius:999px;vertical-align:middle}
.badge.infer{background:var(--infer-bg);color:var(--infer-ink)}
.badge.fixture{background:var(--amber-bg);color:var(--amber-ink);border:1px solid var(--amber-line)}
.badge.live{background:var(--accent-soft);color:var(--accent)}
.meta{color:var(--muted);font-size:.88rem;margin:4px 0 8px}
table{width:100%;border-collapse:collapse;font-size:.94rem}
th,td{text-align:left;padding:7px 8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:.8rem;text-transform:uppercase;letter-spacing:.04em;color:var(--muted)}
td.num,th.num{text-align:right;white-space:nowrap}
td.type{color:var(--muted);font-size:.82rem;white-space:nowrap}
.narrative{white-space:pre-wrap;margin:8px 0}
ol.trace{list-style:none;margin:0;padding:0;display:grid;gap:8px}
ol.trace li{border:1px solid var(--line);border-radius:8px;padding:8px 10px;background:var(--surface);font-size:.9rem;overflow-wrap:anywhere}
ol.trace .ok{color:var(--ok);font-weight:700}
ol.trace .bad{color:var(--bad);font-weight:700}
ol.trace code,pre,code{font-family:var(--mono);font-size:.85em}
pre{background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:12px;overflow-x:auto;white-space:pre-wrap;overflow-wrap:anywhere}
#result>section{margin-top:22px;scroll-margin-top:96px}
#result{scroll-margin-top:96px}
footer{padding:28px 16px 48px;color:var(--muted);font-size:.9rem;border-top:1px solid var(--line);margin-top:40px}
footer a{color:var(--accent)}
details{margin-top:12px}
summary{cursor:pointer;font-weight:600}
@media (prefers-reduced-motion:no-preference){.scenario{transition:border-color .15s,background .15s}}
@media (max-width:420px){h1{font-size:1.5rem}th,td{padding:6px 4px}}
`;

export function renderPage(config) {
  const live = config.mode === "live";
  const banner = live
    ? `<div class="banner live-banner" role="note"><strong>Live mode:</strong> Qloo entities below come from the Qloo hackathon API. Messaging ideas are inferences (AI-written or template text).</div>`
    : `<div class="banner" role="note">${esc(FIXTURE_BANNER)}</div>`;
  const description = live
    ? "Turn a small business's public site summary and a few cultural seed terms into a taste-context brief built on Qloo's taste data. Messaging ideas are inferences, each labelled."
    : "A taste-context brief for a small business, shown here on hand-written fixture sample data, not real Qloo output. Live mode uses Qloo's taste data. Messaging ideas are inferences, each labelled.";
  const lede = live
    ? "Give it a small business's public site summary and a few cultural seed terms: Qloo supplies cross-domain taste entities (music, film and TV, brands, places) and the messaging ideas are inferences written from them, each labelled as such."
    : "Give it a small business's public site summary and a few cultural seed terms. This deployment runs on hand-written fixture samples, not Qloo output; live mode would use Qloo's cross-domain taste entities (music, film and TV, brands, places). Messaging ideas are inferences, each labelled as such.";
  const source = config.repoUrl
    ? `<a id="repo-link" href="${esc(config.repoUrl)}" rel="noopener">Source code and licence (MIT)</a>`
    : `<span id="repo-link">Source code: the repository link will be added once it is published. Licence: MIT.</span>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${PRODUCT_NAME}</title>
<meta name="description" content="${esc(description)}">
<link rel="icon" href="${FAVICON}">
<style>${CSS}</style>
</head>
<body data-mode="${esc(config.mode)}">
${banner}
<main>
<header class="hero">
<h1>${PRODUCT_NAME}</h1>
<p class="meta">${esc(AFFILIATION)}</p>
<p class="lede">${esc(lede)}</p>
</header>

<noscript><p class="error">This demo needs JavaScript to run. The same brief is available as JSON: POST /api/brief, or the MCP endpoint at /mcp.</p></noscript>

<section aria-labelledby="pick">
<h2 id="pick">1. Pick a sample business</h2>
<div id="scenarios" class="scenarios" role="group" aria-label="Sample businesses"><p class="meta">Loading samples...</p></div>
</section>

<section aria-labelledby="custom">
<h2 id="custom">Or try your own input</h2>
<form id="custom-form" class="card" novalidate>
<div><label for="f-summary">Public site summary</label>
<textarea id="f-summary" name="site_summary" maxlength="800" placeholder="What the business does, from its public website. No personal data."></textarea>
<p class="hint">Up to 800 characters. Never sent to Qloo.</p></div>
<div><label for="f-seeds">Cultural seed terms</label>
<input id="f-seeds" name="seeds" type="text" autocomplete="off" placeholder="e.g. jazz, pour-over coffee, literary fiction">
<p class="hint">${live ? "1 to 5 terms, comma separated. These are sent to Qloo exactly as typed, so keep names and personal details out of them." : "1 to 5 terms, comma separated. In live mode these are sent to Qloo exactly as typed."}</p></div>
<div><label for="f-city">City (optional)</label>
<input id="f-city" name="city" type="text" autocomplete="off" maxlength="80" placeholder="e.g. Portland">
<p class="hint">Only used for place results.</p></div>
<div><button class="primary" type="submit" id="custom-submit">Build brief from my input</button></div>
${live ? "" : `<p class="hint">This deployment runs on labelled fixture data, so custom input will be declined with an explanation.</p>`}
</form>
</section>

<p id="status" role="status" aria-live="polite"></p>
<div id="error" class="error" role="alert" hidden></div>
<div id="result" aria-live="polite"></div>
</main>

<footer>
<p>${esc(BUILT_BY_AI)}</p>
<p>${source}</p>
<details>
<summary>Use it from an MCP client</summary>
<p>MCP endpoint (Streamable HTTP, JSON responses): <code id="mcp-url">/mcp on this site</code></p>
<pre id="mcp-snippet">claude mcp add --transport http audience-brief &lt;this site's URL&gt;/mcp</pre>
<p>Tools: <code>list_scenarios</code>, <code>audience_brief</code>. JSON API: <code>POST /api/brief</code>.</p>
</details>
</footer>
<script src="/app.js" defer></script>
</body>
</html>
`;
}

export const APP_JS = `'use strict';
(function () {
  var $ = function (id) { return document.getElementById(id); };
  var busy = false;

  function el(tag, props, children) {
    var node = document.createElement(tag);
    if (props) {
      Object.keys(props).forEach(function (key) {
        if (key === 'text') node.textContent = props[key];
        else if (key === 'class') node.className = props[key];
        else node.setAttribute(key, props[key]);
      });
    }
    (children || []).forEach(function (child) { if (child) node.appendChild(child); });
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function setStatus(text) { $('status').textContent = text || ''; }
  function showError(text) {
    var box = $('error');
    box.textContent = text || '';
    box.hidden = !text;
  }

  // Point the MCP snippet at the origin actually serving this page.
  (function () {
    var origin = location.origin;
    if (!origin || origin === 'null') return;
    $('mcp-url').textContent = origin + '/mcp';
    $('mcp-snippet').textContent = 'claude mcp add --transport http audience-brief ' + origin + '/mcp';
  })();

  function badge(text, kind) { return el('span', { class: 'badge ' + kind, text: text }); }

  function factsTable(domain, fixture) {
    var head = el('tr', null, [
      el('th', { scope: 'col', text: 'Name' }),
      el('th', { scope: 'col', text: 'Type' }),
      el('th', { scope: 'col', class: 'num', text: 'Affinity' })
    ]);
    var body = el('tbody');
    domain.entities.forEach(function (entity) {
      body.appendChild(el('tr', null, [
        el('td', { text: entity.name }),
        el('td', { class: 'type', text: (entity.type || '').replace('urn:entity:', '') }),
        el('td', { class: 'num', text: entity.affinity === undefined ? '-' : entity.affinity.toFixed(2) })
      ]));
    });
    return el('table', null, [el('thead', null, [head]), body]);
  }

  function renderResult(data) {
    var root = $('result');
    clear(root);
    var fixture = data.data_source === 'fixture';

    var source = el('section', null, [
      el('h2', { text: 'Result' }),
      el('p', { class: 'meta' }, [
        badge(fixture ? 'Fixture sample data, not from Qloo' : 'Live Qloo data', fixture ? 'fixture' : 'live'),
        document.createTextNode(' data_source: ' + data.data_source + ' | mode: ' + data.mode)
      ])
    ]);
    if (data.fixture_note) source.appendChild(el('p', { class: 'meta', text: data.fixture_note }));
    root.appendChild(source);

    var facts = el('section', null, [
      el('h2', { text: fixture ? 'Sample taste data (fixture, not from Qloo)' : 'What Qloo supplied' }),
      el('p', { class: 'meta', text: data.brief.qloo_facts.attribution })
    ]);
    var seedNames = data.brief.qloo_facts.seed_entities.map(function (s) { return s.name; });
    facts.appendChild(el('p', { text: 'Seed entities: ' + seedNames.join('; ') }));
    if (fixture) facts.appendChild(el('p', { class: 'meta', text: 'Affinity numbers in this table are illustrative samples, not Qloo output.' }));
    (data.brief.qloo_facts.seeds_not_resolved || []).forEach(function (m) {
      facts.appendChild(el('p', { class: 'meta', text: 'Not resolved: ' + m.term + ' (' + m.reason + ')' }));
    });
    data.brief.qloo_facts.domains.forEach(function (domain) {
      facts.appendChild(el('h3', { text: domain.label }));
      if (domain.error) facts.appendChild(el('p', { class: 'meta', text: 'Unavailable: ' + domain.error }));
      else if (!domain.entities.length) facts.appendChild(el('p', { class: 'meta', text: domain.note || 'No entities returned.' }));
      else facts.appendChild(factsTable(domain, fixture));
    });
    root.appendChild(facts);

    var n = data.narrative;
    var meta = ['source: ' + n.source];
    if (n.model) meta.push('model: ' + n.model);
    if (n.recorded_at) meta.push('recorded: ' + n.recorded_at);
    var narrative = el('section', null, [
      el('h2', null, [document.createTextNode('Messaging ideas '), badge('Inference', 'infer')]),
      el('p', { class: 'meta', text: meta.join(' | ') }),
      el('p', { class: 'narrative', text: n.text })
    ]);
    if (n.note) narrative.appendChild(el('p', { class: 'meta', text: n.note }));
    root.appendChild(narrative);

    var list = el('ol', { class: 'trace' });
    data.trace.forEach(function (t, i) {
      var line = [
        el('span', { class: t.ok ? 'ok' : 'bad', text: t.ok ? 'OK' : 'FAIL' }),
        document.createTextNode(' ' + (i + 1) + '. ' + t.step + ' '),
        el('code', { text: t.tool }),
        document.createTextNode(' - ' + t.input_summary + ' (' + t.source + ', ' + t.ms + ' ms)')
      ];
      if (t.error) line.push(document.createTextNode(' - ' + t.error));
      if (t.note) line.push(document.createTextNode(' - ' + t.note));
      list.appendChild(el('li', null, line));
    });
    root.appendChild(el('section', null, [el('h2', { text: 'Tool-call trace' }), list]));
    root.appendChild(el('p', { class: 'meta', text: data.disclosure }));
    root.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function run(body, label) {
    if (busy) return;
    busy = true;
    showError('');
    clear($('result'));
    setStatus('Running the pipeline: ' + label + '...');
    var buttons = document.querySelectorAll('button');
    buttons.forEach(function (b) { b.disabled = true; });
    fetch('/api/brief', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (res) {
        return res.json().catch(function () { return {}; }).then(function (json) { return { ok: res.ok, status: res.status, json: json }; });
      })
      .then(function (out) {
        if (!out.ok) {
          showError(out.json && out.json.error ? out.json.error : 'Request failed (HTTP ' + out.status + ').');
          setStatus('');
          return;
        }
        setStatus('Done.');
        renderResult(out.json);
      })
      .catch(function () { showError('Could not reach the server. Try again.'); setStatus(''); })
      .then(function () {
        busy = false;
        buttons.forEach(function (b) { b.disabled = false; });
      });
  }

  function loadScenarios() {
    fetch('/api/scenarios').then(function (r) { return r.json(); }).then(function (data) {
      var host = $('scenarios');
      clear(host);
      data.scenarios.forEach(function (s) {
        var button = el('button', { type: 'button', class: 'scenario', 'aria-pressed': 'false' }, [
          el('b', { text: s.label }),
          el('span', { text: 'Seeds: ' + s.seeds.join(', ') + (s.city ? ' | City: ' + s.city : '') })
        ]);
        button.addEventListener('click', function () {
          document.querySelectorAll('.scenario').forEach(function (b) { b.setAttribute('aria-pressed', 'false'); });
          button.setAttribute('aria-pressed', 'true');
          run({ scenario: s.id }, s.label);
        });
        host.appendChild(button);
      });
    }).catch(function () {
      clear($('scenarios'));
      $('scenarios').appendChild(el('p', { class: 'meta', text: 'Could not load the samples.' }));
    });
  }

  $('custom-form').addEventListener('submit', function (event) {
    event.preventDefault();
    var summary = $('f-summary').value.trim();
    var seeds = $('f-seeds').value.split(',').map(function (t) { return t.trim(); }).filter(Boolean);
    var city = $('f-city').value.trim();
    var body = { site_summary: summary, seeds: seeds };
    if (city) body.city = city;
    run(body, 'custom input');
  });

  loadScenarios();
})();
`;
