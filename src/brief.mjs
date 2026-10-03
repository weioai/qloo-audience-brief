// Offline brief renderer and input validation (a JS port of the reference scaffold's brief.py).
// No network, no keys. It keeps Qloo-supplied facts and Weio/LLM inferences visibly separate,
// and the brief labels its own data source so the label travels with any copy of it.

import { FIXTURE_NOTE } from "./fixtures-data.mjs";

export const MAX_ROWS = 8;
export const MAX_SEEDS = 5;
export const MAX_SUMMARY = 800;
export const MAX_SEED_LENGTH = 100;
export const MAX_CITY = 80;

export const DATA_SOURCES = ["fixture", "qloo-live"];
export const MAX_NAME = 200; // one limit for entity names, here and in qloo.mjs

export const ATTRIBUTION =
  "Qloo supplied cultural-context entities; they are not evidence about this business's customers.";
export const FIXTURE_ATTRIBUTION =
  "Fixture sample entities (hand-written, not from Qloo); they are not evidence about this business's customers.";
export const BRIEF_DISCLOSURE =
  "Any messaging suggestion is an inference (written by an AI model or built from a fixed template, never a Qloo fact) based on a public site summary and Qloo cultural context; verify it before use.";
export const FIXTURE_BRIEF_DISCLOSURE =
  "Any messaging suggestion is an inference (written by an AI model or built from a fixed template, never a Qloo fact) based on a public site summary and hand-written fixture sample entities, not Qloo data; verify it before use.";

export const DOMAIN_LABELS = { artist: "Music", movie: "Film and TV", brand: "Brands", place: "Places" };
export const DOMAIN_ORDER = ["artist", "movie", "brand", "place"];

export class BriefError extends Error {
  constructor(message) {
    super(message);
    this.name = "BriefError";
  }
}

// Strip control characters, collapse whitespace.
function squash(value) {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
}

export function cleanText(value, field, maximum) {
  if (typeof value !== "string") throw new BriefError(`${field} must be text`);
  const text = squash(value);
  if (!text || text.length > maximum) throw new BriefError(`${field} must be 1-${maximum} characters`);
  return text;
}

// Seed terms go to Qloo, so they must look like cultural terms and never like
// contact details or identifiers.
const EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/;
const URLISH = /(https?:\/\/|www\.)/i;
export function looksPersonal(term) {
  const digits = term.replace(/\D/g, "");
  return EMAIL.test(term) || URLISH.test(term) || digits.length >= 7;
}

export function cleanSeeds(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > MAX_SEEDS) {
    throw new BriefError(`provide 1-${MAX_SEEDS} seed terms`);
  }
  const seen = new Set();
  const seeds = [];
  for (const raw of value) {
    const term = cleanText(raw, "seed term", MAX_SEED_LENGTH);
    if (looksPersonal(term)) {
      throw new BriefError("seed terms must be cultural terms, not emails, links or phone numbers");
    }
    const key = term.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      seeds.push(term);
    }
  }
  return seeds;
}

// The city goes to Qloo as a place filter, so it gets the same personal-data screen as seeds,
// plus no digits at all (street numbers, phone fragments and postcodes are not city names).
export function cleanCity(value) {
  const city = cleanText(value, "city", MAX_CITY);
  if (looksPersonal(city) || /\d/.test(city)) {
    throw new BriefError("city must be a place name, without digits, emails or links");
  }
  return city;
}

function finite(value) {
  return typeof value === "number" && Number.isFinite(value) ? Math.round(value * 1000) / 1000 : undefined;
}

function entity(raw) {
  if (!raw || typeof raw !== "object") throw new BriefError("each seed entity must be an object");
  return {
    id: cleanText(raw.id, "seed entity id", 160),
    name: cleanText(raw.name, "seed entity name", MAX_NAME),
    ...(raw.kind === "tag" || raw.kind === "entity" ? { kind: raw.kind } : {}),
    ...(typeof raw.type === "string" && squash(raw.type) ? { type: squash(raw.type).slice(0, 100) } : {}),
    ...(typeof raw.term === "string" && squash(raw.term) ? { term: squash(raw.term).slice(0, MAX_SEED_LENGTH) } : {}),
  };
}

function rows(list) {
  if (!Array.isArray(list)) throw new BriefError("Qloo insight results must be a list");
  const out = [];
  for (const item of list) {
    if (out.length >= MAX_ROWS) break;
    if (!item || typeof item !== "object") continue;
    if (typeof item.name !== "string" || !squash(item.name)) continue;
    const row = {
      id: typeof item.id === "string" ? squash(item.id).slice(0, 160) : "",
      name: squash(item.name).slice(0, MAX_NAME),
    };
    if (typeof item.type === "string" && squash(item.type)) row.type = squash(item.type).slice(0, 100);
    const affinity = finite(item.affinity);
    if (affinity !== undefined) row.affinity = affinity;
    const popularity = finite(item.popularity);
    if (popularity !== undefined) row.popularity = popularity;
    out.push(row);
  }
  return out;
}

function domainEntry(domain, value, fixture = false) {
  const input = Array.isArray(value) ? { rows: value } : value && typeof value === "object" ? value : { rows: [] };
  const list = input.rows ?? input.entities ?? [];
  const entities = rows(list);
  const entry = {
    domain,
    label: DOMAIN_LABELS[domain] || domain,
    entities,
  };
  if (typeof input.filter_type === "string") entry.filter_type = input.filter_type;
  if (typeof input.error === "string" && input.error) entry.error = squash(input.error).slice(0, 200);
  else if (!entities.length) {
    entry.note = `${fixture ? "The fixture data has" : "Qloo returned"} no entities for this domain; nothing is inferred from it.`;
  }
  return entry;
}

/**
 * renderBrief(siteSummary, seeds, insightsByDomain, { dataSource })
 *  - siteSummary: the caller's public site summary (1-800 chars). Never sent to Qloo.
 *  - seeds: 1-5 resolved seed entities or tags [{id, name, kind?, type?, term?}].
 *  - insightsByDomain: {artist|movie|brand|place: rows[] | {rows, error?, filter_type?}}.
 *  - dataSource: "fixture" | "qloo-live" (required). Fixture briefs say so inside qloo_facts
 *    and never claim Qloo supplied anything.
 * Returns the packet. qloo_facts holds only the entities the data source returned; anything
 * the model writes lives elsewhere and is labelled an inference.
 */
export function renderBrief(siteSummary, seeds, insightsByDomain, { dataSource } = {}) {
  if (!DATA_SOURCES.includes(dataSource)) throw new BriefError('dataSource must be "fixture" or "qloo-live"');
  const fixture = dataSource === "fixture";
  if (!Array.isArray(seeds) || seeds.length < 1 || seeds.length > MAX_SEEDS) {
    throw new BriefError(`provide 1-${MAX_SEEDS} seed entities`);
  }
  const summary = cleanText(siteSummary, "site summary", MAX_SUMMARY);
  const seedEntities = seeds.map(entity);
  const by = insightsByDomain && typeof insightsByDomain === "object" ? insightsByDomain : {};
  const domains = DOMAIN_ORDER.filter((d) => d in by).map((d) => domainEntry(d, by[d], fixture));
  const context = fixture ? "the fixture sample context" : "the Qloo context";
  return {
    site_summary: summary,
    qloo_facts: {
      data_source: dataSource,
      ...(fixture ? { fixture_note: FIXTURE_NOTE } : {}),
      seed_entities: seedEntities,
      domains,
      attribution: fixture ? FIXTURE_ATTRIBUTION : ATTRIBUTION,
    },
    suggested_questions: seedEntities.map(
      (seed) =>
        `Which plain-language themes on the site could be tested against ${context} around ${seed.name}? (inference, not a Qloo fact)`,
    ),
    disclosure: fixture ? FIXTURE_BRIEF_DISCLOSURE : BRIEF_DISCLOSURE,
  };
}
