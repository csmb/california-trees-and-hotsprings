import { test } from "node:test";
import assert from "node:assert/strict";
import { projectFeature } from "./land-status.mjs";

test("projects PAD-US attributes to a compact record", () => {
  const rec = projectFeature({
    Mang_Name: "USFS",
    Mang_Type: "FED",
    Unit_Nm: "San Bernardino National Forest",
    Pub_Access: "OA",
  });
  assert.deepEqual(rec, {
    managerName: "USFS",
    managerType: "FED",
    unit: "San Bernardino National Forest",
    pubAccess: "OA",
  });
});

test("tolerates missing attributes", () => {
  const rec = projectFeature({});
  assert.deepEqual(rec, {
    managerName: null,
    managerType: null,
    unit: null,
    pubAccess: null,
  });
});
