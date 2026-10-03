// Fixture transport: same interface as the live transport (get(path, params)),
// answering ONLY for the three built-in scenarios (seed topics via /v2/tags, then
// /v2/insights). Any other request throws FixtureMiss, which the API turns into a
// 409. Nothing is ever invented.

import { DOMAIN_RESULTS, FIXTURE_NOTE, RECORDED_NARRATIVES, SCENARIOS, SEED_HITS } from "./fixtures-data.mjs";

export const FIXTURE_MISS_MESSAGE = "custom inputs need live Qloo mode, which this deployment does not have enabled yet";

export class FixtureMiss extends Error {
  constructor(detail) {
    super(FIXTURE_MISS_MESSAGE);
    this.name = "FixtureMiss";
    this.detail = detail; // internal only; never sent to clients
  }
}

export function listScenarios() {
  return SCENARIOS.map((s) => ({ ...s, seeds: [...s.seeds] }));
}

export function findScenario(id) {
  const found = SCENARIOS.find((s) => s.id === id);
  return found ? { ...found, seeds: [...found.seeds] } : null;
}

export function recordedNarrative(scenarioId) {
  return RECORDED_NARRATIVES[scenarioId] || null;
}

const norm = (value) => String(value ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const slug = (value) => norm(value).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const seedId = (term) => `urn:tag:fixture:${slug(term)}`;

const DOMAIN_TYPES = {
  artist: "urn:entity:artist",
  movie: "urn:entity:movie",
  brand: "urn:entity:brand",
  place: "urn:entity:place",
};

// Insights fixtures are keyed by (entity type, the exact sorted seed tag ids, city),
// derived from the scenarios so a request only matches a built-in scenario.
function insightsIndex() {
  const index = new Map();
  for (const scenario of SCENARIOS) {
    const ids = scenario.seeds.map(seedId).sort().join(",");
    const domains = DOMAIN_RESULTS[scenario.id] || {};
    for (const [domain, list] of Object.entries(domains)) {
      const city = domain === "place" ? norm(scenario.city) : "";
      const entities = list.map(([name, affinity, popularity], i) => ({
        name,
        entity_id: `fixture-${scenario.id}-${domain}-${i + 1}`,
        type: "urn:entity",
        subtype: DOMAIN_TYPES[domain],
        popularity,
        query: { affinity },
      }));
      index.set(`${DOMAIN_TYPES[domain]}|${ids}|${city}`, entities);
    }
  }
  return index;
}

export function createFixtureTransport() {
  const index = insightsIndex();
  return {
    source: "fixture",
    async get(path, params = {}) {
      if (path === "/v2/tags") {
        const term = norm(params["filter.query"]);
        const hit = Object.prototype.hasOwnProperty.call(SEED_HITS, term) ? SEED_HITS[term] : null;
        if (!hit) throw new FixtureMiss(`tags:${term.slice(0, 40)}`);
        return {
          success: true,
          duration: 0.01,
          results: { tags: [{ id: seedId(term), name: hit.name, type: "urn:tag:fixture:topic" }] },
          _fixture: { note: FIXTURE_NOTE },
        };
      }
      if (path === "/v2/insights") {
        const ids = [params["signal.interests.entities"], params["signal.interests.tags"]]
          .flatMap((v) => String(v ?? "").split(","))
          .filter(Boolean)
          .sort()
          .join(",");
        const city = params["filter.type"] === "urn:entity:place" ? norm(params["filter.location.query"]) : "";
        const entities = index.get(`${params["filter.type"]}|${ids}|${city}`);
        if (!entities) throw new FixtureMiss("insights");
        return { success: true, results: { entities }, duration: 12, _fixture: { note: FIXTURE_NOTE } };
      }
      throw new FixtureMiss("path");
    },
  };
}

export { FIXTURE_NOTE };
