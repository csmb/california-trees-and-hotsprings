import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseGhostTowns } from "./fetch-ghost-towns.mjs";

const html = readFileSync(new URL("./fixtures/ghost-towns.html", import.meta.url), "utf8");
const towns = parseGhostTowns(html);

test("parses a few hundred towns, all with finite coordinates", () => {
  assert.ok(towns.length > 150, `expected > 150 towns, got ${towns.length}`);
  for (const t of towns) {
    assert.equal(t.type, "ghosttown");
    assert.ok(Number.isFinite(t.lat) && Number.isFinite(t.lng), `bad coord for ${t.name}`);
    assert.ok(t.lat > 32 && t.lat < 42.5, `lat out of CA range for ${t.name}: ${t.lat}`);
    assert.ok(t.lng > -125 && t.lng < -114, `lng out of CA range for ${t.name}: ${t.lng}`);
    assert.ok(t.id && t.name && t.source.startsWith("https://en.wikipedia.org/"));
  }
});

test("includes Bodie with correct county and coordinates", () => {
  const bodie = towns.find(t => t.name === "Bodie");
  assert.ok(bodie, "Bodie should be present");
  assert.ok(/Mono/.test(bodie.location), `Bodie county was ${bodie.location}`);
  assert.ok(Math.abs(bodie.lat - 38.21) < 0.2 && Math.abs(bodie.lng - (-119.01)) < 0.2);
});

test("ids are unique", () => {
  const ids = new Set(towns.map(t => t.id));
  assert.equal(ids.size, towns.length, "duplicate ids present");
});
