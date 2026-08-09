// merge-access.mjs — fold the access research into data/locations.json.
//
// Inputs:
//   data/curated-access.json — hand-researched verdicts for the well-known
//     springs ({id, access, accessNote, source}); always wins over inference.
//   data/land-status.json    — PAD-US evidence per spring id (land-status.mjs).
//
// Every hotspring ends up with `access` + `accessNote`; the script refuses to
// write otherwise. Non-hotspring entries are never touched.
// Re-run: node scripts/merge-access.mjs

import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const LOCATIONS = new URL("../data/locations.json", import.meta.url);
const LAND_STATUS = new URL("../data/land-status.json", import.meta.url);
const CURATED = new URL("../data/curated-access.json", import.meta.url);

const CAVEAT = "1915 survey site";

/** Public-agency manager types per PAD-US (federal, state, local, districts, joint). */
const PUBLIC_TYPES = new Set(["FED", "STAT", "LOC", "DIST", "JNT", "REG"]);

export function inferAccess(rec = {}) {
  const unit = rec.unit ?? (rec.managerName ? `${rec.managerName} land` : "public land");
  if (!rec.found) {
    return {
      access: "likely-private",
      accessNote:
        `No public-land record at this location — likely on private land; ${CAVEAT}, current condition unverified.`,
    };
  }
  if (rec.managerType === "TRIB") {
    return {
      access: "likely-private",
      accessNote: `On tribal land — access requires permission; ${CAVEAT}.`,
    };
  }
  if (rec.pubAccess === "XA") {
    return {
      access: "likely-private",
      accessNote: `On ${unit} land closed to public access; ${CAVEAT}.`,
    };
  }
  if (PUBLIC_TYPES.has(rec.managerType)) {
    if (rec.pubAccess === "OA") {
      return {
        access: "likely-public",
        accessNote:
          `On public land (${unit}) per USGS land records — ${CAVEAT}, current condition unverified.`,
      };
    }
    // RA (restricted) or UK (unknown): still public land, softer claim.
    return {
      access: "likely-public",
      accessNote:
        `On public land (${unit}) where access may be restricted — ${CAVEAT}, current condition unverified.`,
    };
  }
  // PVT / NGO / UNK holdings.
  return {
    access: "likely-private",
    accessNote: `Within a privately managed area (${unit}) — ${CAVEAT}, current condition unverified.`,
  };
}

function main() {
  const envelope = JSON.parse(readFileSync(LOCATIONS, "utf8"));
  const landStatus = JSON.parse(readFileSync(LAND_STATUS, "utf8"));
  const curated = new Map(
    JSON.parse(readFileSync(CURATED, "utf8")).map((c) => [c.id, c]),
  );

  const counts = {};
  const missing = [];
  envelope.locations = envelope.locations.map((loc) => {
    if (loc.type !== "hotspring") return loc;
    const hand = curated.get(loc.id);
    let access;
    let accessNote;
    if (hand) {
      ({ access, accessNote } = hand);
      console.log(`curated  ${loc.id} → ${access}`);
    } else if (landStatus[loc.id]) {
      ({ access, accessNote } = inferAccess(landStatus[loc.id]));
    }
    if (!access || !accessNote) {
      missing.push(loc.id);
      return loc;
    }
    counts[access] = (counts[access] ?? 0) + 1;
    return { ...loc, access, accessNote };
  });

  if (missing.length > 0) {
    console.error(`REFUSING to write: ${missing.length} hot springs lack a verdict:`, missing.join(", "));
    process.exitCode = 1;
    return;
  }

  writeFileSync(LOCATIONS, JSON.stringify(envelope, null, 2) + "\n");
  console.log("\naccess value counts:", counts);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main();
}
