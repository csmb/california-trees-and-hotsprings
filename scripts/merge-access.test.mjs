import { test } from "node:test";
import assert from "node:assert/strict";
import { inferAccess } from "./merge-access.mjs";

test("open federal land → likely-public naming the unit", () => {
  const r = inferAccess({ found: true, managerType: "FED", managerName: "USFS",
    unit: "Inyo National Forest", pubAccess: "OA" });
  assert.equal(r.access, "likely-public");
  assert.match(r.accessNote, /Inyo National Forest/);
  assert.match(r.accessNote, /unverified/);
});

test("restricted access stays likely-public with a caveat", () => {
  const r = inferAccess({ found: true, managerType: "FED", managerName: "NPS",
    unit: "Death Valley NP", pubAccess: "RA" });
  assert.equal(r.access, "likely-public");
  assert.match(r.accessNote, /restrict/i);
});

test("unknown access on public land stays likely-public with a caveat", () => {
  const r = inferAccess({ found: true, managerType: "STAT", managerName: "SPR",
    unit: "Some State Park", pubAccess: "UK" });
  assert.equal(r.access, "likely-public");
  assert.match(r.accessNote, /restrict/i);
});

test("closed public land → likely-private", () => {
  const r = inferAccess({ found: true, managerType: "FED", managerName: "DOD",
    unit: "Fort X", pubAccess: "XA" });
  assert.equal(r.access, "likely-private");
  assert.match(r.accessNote, /closed to public access/);
});

test("tribal land → likely-private, permission wording", () => {
  const r = inferAccess({ found: true, managerType: "TRIB", managerName: "TRIB",
    unit: "Reservation", pubAccess: "UK" });
  assert.equal(r.access, "likely-private");
  assert.match(r.accessNote, /permission/i);
});

test("private or NGO holdings → likely-private naming the unit", () => {
  const r = inferAccess({ found: true, managerType: "NGO", managerName: "TNC",
    unit: "Some Preserve", pubAccess: "UK" });
  assert.equal(r.access, "likely-private");
  assert.match(r.accessNote, /Some Preserve/);
});

test("no record → likely-private", () => {
  const r = inferAccess({ found: false });
  assert.equal(r.access, "likely-private");
  assert.match(r.accessNote, /private land/i);
});

test("missing unit falls back to the manager name", () => {
  const r = inferAccess({ found: true, managerType: "FED", managerName: "BLM",
    unit: null, pubAccess: "OA" });
  assert.match(r.accessNote, /BLM land/);
});

test("every note carries the 1915-survey caveat", () => {
  const records = [
    { found: false },
    { found: true, managerType: "FED", managerName: "USFS", unit: "X", pubAccess: "OA" },
    { found: true, managerType: "TRIB", managerName: "TRIB", unit: null, pubAccess: "UK" },
    { found: true, managerType: "FED", managerName: "DOD", unit: "Y", pubAccess: "XA" },
    { found: true, managerType: "PVT", managerName: "PVT", unit: null, pubAccess: "UK" },
  ];
  for (const rec of records) {
    assert.match(inferAccess(rec).accessNote, /1915 survey site/);
  }
});
