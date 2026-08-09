// land-status.mjs — classify every hotspring coordinate against public-land
// boundaries via the USGS PAD-US 4.1 "Manager Name" layer (ArcGIS REST).
//
// Point-in-polygon first; a 300 m radius retry catches springs whose seed
// coordinate sits just off the parcel edge (Travertine does). Results are
// cached per spring id in data/land-status.json, written after every hit so an
// interrupted run resumes for free. Re-run: node scripts/land-status.mjs
//
// The record is raw evidence (manager, unit, PAD-US Pub_Access code) — the
// access VERDICT is derived later by merge-access.mjs, so re-judging the rules
// never costs another 258 network round-trips.

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SERVICE =
  "https://services.arcgis.com/v01gqwM5QqNysAAi/arcgis/rest/services/Manager_Name_PADUS/FeatureServer/0/query";
const SIDECAR = new URL("../data/land-status.json", import.meta.url);
const LOCATIONS = new URL("../data/locations.json", import.meta.url);
const PAUSE_MS = 200;
const RADIUS_M = 300;

export function projectFeature(attrs = {}) {
  return {
    managerName: attrs.Mang_Name ?? null,
    managerType: attrs.Mang_Type ?? null,
    unit: attrs.Unit_Nm ?? null,
    pubAccess: attrs.Pub_Access ?? null,
  };
}

async function queryPoint(lng, lat, radiusMeters) {
  const p = new URLSearchParams({
    geometry: `${lng},${lat}`,
    geometryType: "esriGeometryPoint",
    inSR: "4326",
    spatialRel: "esriSpatialRelIntersects",
    returnGeometry: "false",
    f: "json",
    outFields: "Mang_Name,Mang_Type,Unit_Nm,Pub_Access",
  });
  if (radiusMeters) {
    p.set("distance", String(radiusMeters));
    p.set("units", "esriSRUnit_Meter");
  }
  const res = await fetch(`${SERVICE}?${p}`);
  if (!res.ok) throw new Error(`PAD-US HTTP ${res.status}`);
  const body = await res.json();
  if (body.error) throw new Error(`PAD-US error ${body.error.code}: ${body.error.message}`);
  return body.features ?? [];
}

/** Of overlapping parcels, prefer one the public can actually enter. */
function pickFeature(features) {
  return features.find((f) => f.attributes?.Pub_Access === "OA") ?? features[0];
}

async function lookupSpring(spring) {
  let viaRadius = false;
  let features = await queryPoint(spring.lng, spring.lat);
  if (features.length === 0) {
    viaRadius = true;
    features = await queryPoint(spring.lng, spring.lat, RADIUS_M);
  }
  const found = features.length > 0;
  return {
    found,
    viaRadius: found ? viaRadius : false,
    ...projectFeature(found ? pickFeature(features).attributes : {}),
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const springs = JSON.parse(readFileSync(LOCATIONS, "utf8")).locations.filter(
    (l) => l.type === "hotspring",
  );
  const cache = existsSync(SIDECAR) ? JSON.parse(readFileSync(SIDECAR, "utf8")) : {};

  let done = 0;
  const failed = [];
  for (const spring of springs) {
    done += 1;
    if (cache[spring.id]) continue;
    let record;
    for (let attempt = 1; attempt <= 3; attempt += 1) {
      try {
        record = await lookupSpring(spring);
        break;
      } catch (err) {
        if (attempt === 3) {
          console.error(`  !! ${spring.id}: ${err.message} (left for a re-run)`);
          failed.push(spring.id);
        } else {
          await sleep(1000 * attempt);
        }
      }
    }
    if (record) {
      cache[spring.id] = record;
      // Written per-result on purpose: an interrupted run keeps its progress.
      writeFileSync(SIDECAR, JSON.stringify(cache, null, 2) + "\n");
      console.log(
        `${done}/${springs.length} ${spring.id} → ${
          record.found ? `${record.managerName} (${record.pubAccess ?? "?"})` : "no record"
        }${record.viaRadius ? " [300m]" : ""}`,
      );
    }
    await sleep(PAUSE_MS);
  }

  const byType = {};
  for (const rec of Object.values(cache)) {
    const key = rec.found ? rec.managerType ?? "?" : "none";
    byType[key] = (byType[key] ?? 0) + 1;
  }
  console.log(`\n${Object.keys(cache).length}/${springs.length} classified:`, byType);
  if (failed.length > 0) {
    console.error(`\n${failed.length} springs failed; re-run to retry:`, failed.join(", "));
    process.exitCode = 1;
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await main();
}
