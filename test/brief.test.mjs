import test from "node:test";
import assert from "node:assert/strict";
import { ATTRIBUTION, BriefError, cleanCity, cleanSeeds, cleanText, looksPersonal, renderBrief } from "../src/brief.mjs";

const LIVE = { dataSource: "qloo-live" };
const FIXTURE = { dataSource: "fixture" };

test("labels Qloo facts separately from inferences (port of the scaffold test)", () => {
  const brief = renderBrief(" A public bakery site ", [{ id: "x1", name: "Bread" }], { place: [{ id: "p1", name: "Coffee", type: "urn:entity:place" }] }, LIVE);
  assert.equal(brief.site_summary, "A public bakery site");
  assert.deepEqual(brief.qloo_facts.domains[0].entities, [{ id: "p1", name: "Coffee", type: "urn:entity:place" }]);
  assert.equal(brief.qloo_facts.domains[0].label, "Places");
  assert.equal(brief.qloo_facts.attribution, "Qloo supplied cultural-context entities; they are not evidence about this business's customers.");
  assert.match(brief.suggested_questions[0], /inference/);
  assert.match(brief.disclosure, /inference/);
  assert.equal(brief.narrative, undefined, "the brief holds facts; model text lives elsewhere");
});

test("rejects unbounded or malformed shapes", () => {
  assert.throws(() => renderBrief("site", [], {}, LIVE), BriefError);
  assert.throws(() => renderBrief("site", Array.from({ length: 6 }, (_, i) => ({ id: `i${i}`, name: `n${i}` })), {}, LIVE), BriefError);
  assert.throws(() => renderBrief("site", [{ id: "x", name: "y" }], { brand: { rows: "not-a-list" } }, LIVE), BriefError);
  assert.throws(() => renderBrief("", [{ id: "x", name: "y" }], {}, LIVE), BriefError);
  assert.throws(() => renderBrief("x".repeat(801), [{ id: "x", name: "y" }], {}, LIVE), BriefError);
  assert.throws(() => renderBrief("site", ["nope"], {}, LIVE), BriefError);
  assert.throws(() => renderBrief("site", [{ id: "", name: "y" }], {}, LIVE), BriefError);
  assert.throws(() => renderBrief(42, [{ id: "x", name: "y" }], {}, LIVE), BriefError);
});

test("caps rows at 8 per domain, drops nameless rows, keeps numbers finite", () => {
  const rows = Array.from({ length: 12 }, (_, i) => ({ id: `r${i}`, name: `Row ${i}`, affinity: 0.123456, popularity: i === 0 ? Infinity : 0.5 }));
  rows.splice(1, 0, { id: "nameless" }, null, "str");
  const brief = renderBrief("site", [{ id: "x", name: "y" }], { artist: rows }, LIVE);
  const out = brief.qloo_facts.domains[0].entities;
  assert.equal(out.length, 8);
  assert.ok(out.every((r) => r.name.startsWith("Row ")));
  assert.equal(out[0].affinity, 0.123);
  assert.equal(out[0].popularity, undefined);
});

test("empty and failed domains are explicit, never padded", () => {
  const brief = renderBrief("site", [{ id: "x", name: "y" }], { artist: [], brand: { rows: [], error: "Qloo request failed (HTTP 500)" } }, LIVE);
  const [artist, brand] = brief.qloo_facts.domains;
  assert.match(artist.note, /no entities/);
  assert.equal(brand.error, "Qloo request failed (HTTP 500)");
  assert.equal(brand.note, undefined);
});

test("domains render in a stable order", () => {
  const brief = renderBrief("site", [{ id: "x", name: "y" }], { place: [], brand: [], artist: [], movie: [] }, LIVE);
  assert.deepEqual(brief.qloo_facts.domains.map((d) => d.domain), ["artist", "movie", "brand", "place"]);
});

test("text and seed cleaning", () => {
  assert.equal(cleanText("  a \n\t b\u0000c ", "f", 20), "a b c");
  assert.throws(() => cleanText("   ", "f", 5), BriefError);
  assert.throws(() => cleanText("123456", "f", 5), BriefError);
  assert.throws(() => cleanText(null, "f", 5), BriefError);
  assert.deepEqual(cleanSeeds(["Jazz", "jazz", " coffee  beans "]), ["Jazz", "coffee beans"]);
  assert.throws(() => cleanSeeds([]), BriefError);
  assert.throws(() => cleanSeeds("jazz"), BriefError);
  assert.throws(() => cleanSeeds(["a", "b", "c", "d", "e", "f"]), BriefError);
  assert.throws(() => cleanSeeds([42]), BriefError);
  assert.equal(cleanCity(" New  York "), "New York");
  assert.throws(() => cleanCity("c".repeat(81)), BriefError);
  // the city goes to Qloo, so it gets the personal-data screen too
  for (const bad of ["zelda@example.org 555-123-4567", "www.example.org", "12 Elm Street", "Portland 97201", "call 555 123 4567"]) {
    assert.throws(() => cleanCity(bad), BriefError, bad);
  }
  for (const good of ["Portland", "St. Louis", "Winston-Salem", "Zürich"]) assert.equal(cleanCity(good), good);
  assert.equal(looksPersonal("jazz"), false);
  assert.equal(looksPersonal("Studio 54"), false);
  assert.equal(looksPersonal("a@b.co"), true);
  assert.equal(looksPersonal("www.example.com"), true);
  assert.equal(looksPersonal("555-123-4567"), true);
});

test("renderBrief requires a data source and labels the brief with it", () => {
  for (const options of [undefined, {}, { dataSource: "qloo" }, { dataSource: "" }]) {
    assert.throws(() => renderBrief("site", [{ id: "x", name: "y" }], {}, options), BriefError);
  }
  const live = renderBrief("site", [{ id: "x", name: "y" }], { artist: [] }, LIVE);
  assert.equal(live.qloo_facts.data_source, "qloo-live");
  assert.equal(live.qloo_facts.fixture_note, undefined);
  assert.equal(live.qloo_facts.attribution, ATTRIBUTION);
  const fixture = renderBrief("site", [{ id: "x", name: "y" }], { artist: [] }, FIXTURE);
  assert.equal(fixture.qloo_facts.data_source, "fixture");
  assert.match(fixture.qloo_facts.fixture_note, /Not returned by Qloo/);
  // the brief carries its own label wherever it is copied: nothing in it says Qloo supplied the data
  assert.ok(!/Qloo supplied|Qloo returned|Qloo cultural context|Qloo context/.test(JSON.stringify(fixture)), "a fixture brief never says Qloo supplied anything");
  assert.match(fixture.qloo_facts.attribution, /Fixture sample entities \(hand-written, not from Qloo\)/);
  assert.match(fixture.disclosure, /fixture sample entities, not Qloo data/);
  assert.match(fixture.suggested_questions[0], /fixture sample context/);
  assert.match(fixture.qloo_facts.domains[0].note, /^The fixture data has no entities/);
});

test("seed entity names and ids share the 200-character limit with the Qloo layer", () => {
  const long = "N".repeat(200);
  const brief = renderBrief("site", [{ id: "i".repeat(160), name: long }], { artist: [{ id: "a", name: "A".repeat(250) }] }, LIVE);
  assert.equal(brief.qloo_facts.seed_entities[0].name, long);
  assert.equal(brief.qloo_facts.domains[0].entities[0].name.length, 200);
  assert.throws(() => renderBrief("site", [{ id: "x", name: "N".repeat(201) }], {}, LIVE), BriefError);
});

test("seed kind (tag or entity) is kept; anything else is dropped", () => {
  const brief = renderBrief("site", [{ id: "t", name: "Tag", kind: "tag" }, { id: "e", name: "Ent", kind: "entity" }, { id: "o", name: "Other", kind: "weird" }], {}, LIVE);
  assert.deepEqual(brief.qloo_facts.seed_entities.map((s) => s.kind), ["tag", "entity", undefined]);
});
