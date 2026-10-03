// A fixed tool pipeline with an explicit trace. It is deterministic, not an agent loop: the
// order of the steps is code, and the model never chooses a Qloo call.
//   plan -> resolve seeds (Qloo /v2/tags, then /search for names) -> insights per domain
//   (Qloo /v2/insights) -> render the brief -> narrative (LLM, template or replay) -> result.
// The one place a model touches planning is proposeSeeds, and its output is returned to the
// caller to confirm: it is never sent to Qloo. Qloo facts and LLM inferences never mix, and a
// failed Qloo call is reported as a failure: nothing is ever substituted for it.

import { BriefError, cleanCity, cleanSeeds, cleanText, MAX_SUMMARY, renderBrief } from "./brief.mjs";
import { FIXTURE_NOTE, findScenario } from "./fixtures.mjs";
import { DOMAINS, MAX_UPSTREAM_CALLS, QlooError, SEED_SEARCH_TYPES } from "./qloo.mjs";

export class NoSeedMatch extends Error {
  constructor() {
    super("Qloo found no matching entity for any seed term; try different seed terms");
    this.name = "NoSeedMatch";
  }
}

// Thrown instead of querying Qloo when seeds were derived from the site summary by a model.
export class SeedsProposed extends Error {
  constructor(seeds) {
    super("No seeds were supplied. Seed terms were proposed from the site summary, but nothing was sent to Qloo; review them and resubmit with seeds.");
    this.name = "SeedsProposed";
    this.seeds = seeds;
  }
}

export const FIXTURE_NARRATIVE_MARKER = "[Fixture sample: generated from hand-written data, not Qloo output]";

// The disclosure says what actually produced the data and the ideas in this response.
export function buildDisclosure(dataSource, narrative) {
  const facts = dataSource === "fixture"
    ? "The entity data is hand-written fixture sample data, not from Qloo."
    : "Qloo supplied the cultural-context facts.";
  const inference = "they are inferences, not facts about this business's customers";
  const ideas = narrative.source === "workers-ai"
    ? `The messaging ideas were written by an AI model (${narrative.model}); ${inference}.`
    : narrative.source === "recorded"
      ? `The messaging ideas are model output recorded on ${narrative.recorded_at} from fixture data and replayed as written; ${inference}.`
      : `The messaging ideas are deterministic template text (no model was involved); ${inference}.`;
  return `Built by AI agents. ${facts} ${ideas} Verify them before use.`;
}

const INPUT_FIELDS = new Set(["scenario", "site_summary", "seeds", "city"]);

function sameList(a, b) {
  return a.length === b.length && a.every((x, i) => x.toLowerCase() === b[i].toLowerCase());
}

/**
 * Validate a request body into a normalised input. `scenario` loads a built-in
 * sample; explicit fields override it. scenario_id is kept only when the final
 * input still equals the scenario exactly (so recorded narratives are never
 * attached to different inputs).
 */
export function resolveInput(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new BriefError("request body must be a JSON object");
  for (const key of Object.keys(body)) {
    if (!INPUT_FIELDS.has(key)) throw new BriefError(`unknown field: ${key}`);
  }
  let scenario = null;
  if (body.scenario !== undefined && body.scenario !== null) {
    if (typeof body.scenario !== "string") throw new BriefError("scenario must be text");
    scenario = findScenario(body.scenario);
    if (!scenario) throw new BriefError("unknown scenario; see /api/scenarios");
  }
  const summaryRaw = body.site_summary ?? scenario?.site_summary;
  if (summaryRaw === undefined) throw new BriefError("site_summary is required (or choose a scenario)");
  const site_summary = cleanText(summaryRaw, "site summary", MAX_SUMMARY);

  const seedsRaw = body.seeds ?? scenario?.seeds;
  const seeds = seedsRaw === undefined ? null : cleanSeeds(seedsRaw);

  let city = null;
  const cityRaw = "city" in body ? body.city : scenario?.city;
  if (cityRaw !== undefined && cityRaw !== null && cityRaw !== "") city = cleanCity(cityRaw);

  let scenario_id = null;
  if (scenario) {
    const sameSummary = site_summary === cleanText(scenario.site_summary, "site summary", MAX_SUMMARY);
    const sameSeeds = seeds !== null && sameList(seeds, cleanSeeds(scenario.seeds));
    const sameCity = (city || "").toLowerCase() === (scenario.city || "").toLowerCase();
    if (sameSummary && sameSeeds && sameCity) scenario_id = scenario.id;
  }
  return { scenario_id, site_summary, seeds, city };
}

/**
 * Budget planner. Each brief may spend at most `maxCalls` upstream calls: one
 * lookup per resolved seed (a tag lookup, plus an entity search when no tag
 * matched) and one insights call per domain. The domains are trimmed (place
 * first when a city is given, then music, brands, film/TV) so that up to three
 * seeds can still be resolved.
 */
export function planDomains(seedCount, hasCity, maxCalls = MAX_UPSTREAM_CALLS) {
  const priority = hasCity ? ["place", "artist", "brand", "movie"] : ["artist", "brand", "movie"];
  const reservedForSeeds = Math.min(seedCount, 3);
  const keep = new Set(priority.slice(0, Math.max(1, maxCalls - reservedForSeeds)));
  return ["artist", "movie", "brand", "place"].filter((d) => keep.has(d));
}

const SEARCH_OBSERVATION_LIMIT = 80;
const short = (text) => (text.length > SEARCH_OBSERVATION_LIMIT ? `${text.slice(0, SEARCH_OBSERVATION_LIMIT)}...` : text);

function failureText(err) {
  return err instanceof QlooError ? err.message : "step failed";
}

// A tag lookup that failed because the endpoint refused or could not parse this query may fall
// back to the entity search. Auth, rate-limit, timeout, network and 5xx failures may not: a second
// call would only spend budget on the same problem.
function mayFallBackToSearch(err) {
  return (err.kind === "http" && [400, 403, 404, 405, 422].includes(err.status)) || err.kind === "shape";
}

export async function runAgent(input, { client, llm, config }) {
  const trace = [];
  const mark = (step, tool, input_summary, source, started, ok, extra = {}) => {
    trace.push({ step, tool, input_summary, ok, ms: Math.max(0, Date.now() - started), source, ...extra });
  };

  // (1) plan ---------------------------------------------------------------
  let seeds = input.seeds;
  if (!seeds) {
    if (config.llmMode !== "workers-ai") throw new BriefError("seeds are required: provide 1-5 cultural seed terms");
    const t0 = Date.now();
    let proposed;
    try {
      proposed = await llm.proposeSeeds(input.site_summary);
    } catch {
      mark("propose_seeds", "llm.propose_seeds", "propose seed terms from the site summary", "workers-ai", t0, false, { error: "model did not return usable seed terms" });
      throw new BriefError("could not derive seed terms from the site summary; provide 1-5 seeds");
    }
    // Model-proposed terms come from the summary, so none of them goes to Qloo unreviewed.
    throw new SeedsProposed(proposed);
  }
  const t0 = Date.now();
  const domainIds = planDomains(seeds.length, Boolean(input.city));
  mark("plan", "planner", `seeds: ${seeds.join(", ")}; domains: ${domainIds.join(", ")}${input.city ? "; city for places" : ""}`, "local", t0, true);

  // (2) resolve each seed: /v2/tags for topics, /search for names ------------------
  const resolved = []; // {id, name, type?, term, kind: "tag" | "entity"}
  const skipped = [];
  const merged = new Set(); // seed terms that resolved to an id an earlier seed already gave
  let searchFailures = 0;
  let lastFailure = null; // last upstream QlooError, used only for its status
  const budgetLeft = () => client.callsUsed + domainIds.length < client.maxCalls; // keep insights calls in reserve
  const skip = (term, tool) => {
    skipped.push(term);
    mark("resolve_seed", tool, `"${short(term)}"`, client.source, Date.now(), false, { error: "skipped: upstream call budget reserved for insights" });
  };

  for (const term of seeds) {
    if (!budgetLeft()) { skip(term, "qloo.search_tags"); continue; }
    let hit = null;
    let failure = null;

    const tStart = Date.now();
    try {
      const tags = await client.searchTags(term);
      if (tags.length) {
        hit = { id: tags[0].id, name: tags[0].name, type: tags[0].type, kind: "tag" };
        mark("resolve_seed", "qloo.search_tags", `"${short(term)}" -> ${short(hit.name)} (tag)`, client.source, tStart, true);
      } else {
        mark("resolve_seed", "qloo.search_tags", `"${short(term)}"`, client.source, tStart, false, { error: "no matching Qloo tag; trying entity search" });
      }
    } catch (err) {
      if (!(err instanceof QlooError)) throw err; // FixtureMiss and bugs propagate
      failure = err;
      const fallBack = mayFallBackToSearch(err);
      mark("resolve_seed", "qloo.search_tags", `"${short(term)}"`, client.source, tStart, false, { error: fallBack ? `${failureText(err)}; trying entity search` : failureText(err) });
      if (!fallBack) {
        searchFailures += 1;
        lastFailure = err;
        continue;
      }
    }

    if (!hit) {
      if (!budgetLeft()) {
        if (failure) { searchFailures += 1; lastFailure = failure; } else skip(term, "qloo.search");
        continue;
      }
      const sStart = Date.now();
      try {
        const hits = await client.search(term, SEED_SEARCH_TYPES);
        if (hits.length) {
          hit = { id: hits[0].id, name: hits[0].name, type: hits[0].type, kind: "entity" };
          mark("resolve_seed", "qloo.search", `"${short(term)}" -> ${short(hit.name)} (entity)`, client.source, sStart, true);
        } else {
          mark("resolve_seed", "qloo.search", `"${short(term)}"`, client.source, sStart, false, { error: "no matching Qloo entity" });
          // The tag lookup failed and the search found nothing: that is a failed lookup, not a clean miss.
          if (failure) { searchFailures += 1; lastFailure = failure; }
        }
      } catch (err) {
        if (!(err instanceof QlooError)) throw err;
        searchFailures += 1;
        lastFailure = err;
        mark("resolve_seed", "qloo.search", `"${short(term)}"`, client.source, sStart, false, { error: failureText(err) });
        continue;
      }
    }

    if (!hit) continue;
    if (resolved.some((r) => r.id === hit.id)) {
      merged.add(term);
      mark("resolve_seed", "dedupe", `"${short(term)}" resolved to the same ${hit.kind} as an earlier seed; merged`, "local", Date.now(), true);
      continue;
    }
    resolved.push({ ...hit, term });
  }
  if (!resolved.length) {
    if (searchFailures) throw new QlooError("Qloo request failed", { status: lastFailure?.status, kind: lastFailure?.kind });
    throw new NoSeedMatch();
  }

  // (3) insights per domain from the resolved ids (city only for places) ----------
  const entityIds = resolved.filter((r) => r.kind === "entity").map((r) => r.id);
  const tagIds = resolved.filter((r) => r.kind === "tag").map((r) => r.id);
  const insightsByDomain = {};
  let domainFailures = 0;
  for (const domainId of domainIds) {
    const domain = DOMAINS[domainId];
    const started = Date.now();
    const summary = `type=${domain.filterType}; ${entityIds.length} entity id(s), ${tagIds.length} tag id(s)${domain.usesCity && input.city ? `; city=${short(input.city)}` : ""}`;
    try {
      const rows = await client.insights({ filterType: domain.filterType, entityIds, tagIds, city: domain.usesCity ? input.city : undefined });
      insightsByDomain[domainId] = { rows, filter_type: domain.filterType };
      mark("insights", "qloo.insights", summary, client.source, started, true);
    } catch (err) {
      if (!(err instanceof QlooError)) throw err; // FixtureMiss and bugs propagate
      domainFailures += 1;
      lastFailure = err;
      insightsByDomain[domainId] = { rows: [], filter_type: domain.filterType, error: failureText(err) };
      mark("insights", "qloo.insights", summary, client.source, started, false, { error: failureText(err) });
    }
  }
  if (domainFailures === domainIds.length) throw new QlooError("Qloo request failed", { status: lastFailure?.status, kind: lastFailure?.kind });

  // (4) render the brief (facts only) ------------------------------------------------
  const dataSource = client.source === "fixture" ? "fixture" : "qloo-live";
  const rStart = Date.now();
  const brief = renderBrief(input.site_summary, resolved, insightsByDomain, { dataSource });
  const unresolved = seeds.filter((term) => !resolved.some((r) => r.term === term) && !merged.has(term));
  if (unresolved.length) {
    brief.qloo_facts.seeds_not_resolved = unresolved.map((term) => ({
      term,
      reason: skipped.includes(term) ? "not looked up: upstream call budget" : "no matching Qloo tag or entity, or the lookup failed",
    }));
  }
  mark("render_brief", "brief.render", `${resolved.length} seed(s), ${domainIds.length} domain(s)`, "local", rStart, true);

  // (5) narrative from the LLM (an inference, labelled as such) --------------------------
  const nStart = Date.now();
  const narrative = await llm.narrate(brief, { scenarioId: input.scenario_id });
  mark("narrative", "llm.narrate", `mode=${llm.mode}`, narrative.source, nStart, !narrative.failed, narrative.note ? { note: narrative.note } : {});

  // (6) result -------------------------------------------------------------------------------
  const fixture = dataSource === "fixture";
  const result = {
    mode: config.mode,
    data_source: dataSource,
    brief,
    narrative: {
      text: fixture ? `${FIXTURE_NARRATIVE_MARKER}\n${narrative.text}` : narrative.text,
      source: narrative.source,
      ...(narrative.model ? { model: narrative.model } : {}),
      ...(narrative.recorded_at ? { recorded_at: narrative.recorded_at } : {}),
      ...(narrative.note ? { note: narrative.note } : {}),
      label: "inference",
    },
    trace,
    usage: { upstream_calls: client.callsUsed, max_upstream_calls: client.maxCalls },
    disclosure: buildDisclosure(dataSource, narrative),
  };
  if (fixture) result.fixture_note = FIXTURE_NOTE;
  return result;
}
