import { readFileSync, writeFileSync } from "node:fs";

const WIKI_URL =
  "https://en.wikipedia.org/w/api.php?action=parse&page=List_of_ghost_towns_in_California&prop=text&format=json&formatversion=2";
const UA = "california-companion ghost-towns/1.0 (christophersbunting@gmail.com)";

function decodeEntities(s) {
  return s
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ")
    .replace(/&ndash;/g, "–").replace(/&mdash;/g, "—")
    .replace(/&#91;/g, "[").replace(/&#93;/g, "]");
}
function stripTags(s) {
  return decodeEntities(s.replace(/<[^>]*>/g, ""))
    .replace(/\[\d+\]/g, "")   // strip footnote markers [1], [2], etc.
    .replace(/\s+/g, " ").trim();
}
function slug(s) { return s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""); }

// Parse one <tr>…</tr>. Returns an entry, or null when the row has no coordinates.
// Table columns: Town | Other names | County | Latitude/Longitude | Founded | Abandoned | Status | Remarks
export function parseRow(row, sectionCounty) {
  const geo = row.match(/<span class="geo">\s*([\-\d.]+)\s*;\s*([\-\d.]+)\s*<\/span>/);
  if (!geo) return null;
  const lat = parseFloat(geo[1]), lng = parseFloat(geo[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  // Guard against bad Wikipedia coordinates (e.g. Glenburn listed in Idaho range)
  if (lat < 32 || lat > 42.5 || lng < -125 || lng > -114) return null;

  // Extract name + source from the first cell.
  // Prefer a direct /wiki/ article link; for redlinks (pages that don't exist yet),
  // fall back to the title="Name, California (page does not exist)" attribute.
  const cells_raw = [...row.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1]);
  const townCell = cells_raw[0] || "";
  const wikiLink = townCell.match(/<a href="\/wiki\/([^"#]+)"[^>]*>([^<]+)<\/a>/);
  let name, source;
  if (wikiLink) {
    name = stripTags(wikiLink[2]);
    source = `https://en.wikipedia.org/wiki/${wikiLink[1]}`;
  } else {
    // redlink: no /wiki/ href, but title="Name, California (page does not exist)"
    const titleAttr = townCell.match(/title="([^"]+?)(?:\s*\(page does not exist\))?"/);
    if (!titleAttr) return null;
    name = titleAttr[1].replace(/, California$/, "").trim();
    source = `https://en.wikipedia.org/wiki/Special:Search/${encodeURIComponent(name)}`;
  }
  if (!name) return null;

  // Extract ordered <td> cells: [Town, OtherNames, County, LatLng, Founded, Abandoned, Status, Remarks]
  const cells = cells_raw.map(c => stripTags(c));

  // Column 2 is county (just the county name, e.g. "Mono" not "Mono County")
  // Fall back to section heading county if cell missing/empty
  const countyRaw = (cells[2] && cells[2].length > 0) ? cells[2] : (sectionCounty || "California");
  const county = countyRaw.replace(/\[edit\]/i, "").trim();
  // Append "County" if it looks like a bare county name (no "County" already)
  const location = /\bCounty\b/i.test(county) ? county : `${county} County`;

  // Founded (col 4), Abandoned (col 5), Status (col 6), Remarks (col 7)
  const founded = cells[4] && /^\d{3,4}/.test(cells[4]) ? cells[4].replace(/\[.*?\]/g, "").trim() : null;
  const abandoned = cells[5] && /^\d{3,4}/.test(cells[5]) ? cells[5].replace(/\[.*?\]/g, "").trim() : null;
  const status = cells[6] && cells[6].length > 0 ? cells[6] : null;
  const remarks = cells[7] && cells[7].length > 5 ? cells[7].replace(/\[.*?\]/g, "").trim() : null;

  const lead = [];
  if (founded) lead.push(`Founded ${founded}`);
  if (abandoned) lead.push(`abandoned ${abandoned}`);
  if (status) lead.push(`status: ${status.toLowerCase()}`);
  const description = ((lead.length ? lead.join(" · ") + ". " : "") +
    (remarks || `A California ghost town in ${location}.`)).trim();

  const tags = ["ghosttown", slug(county)];
  if (status) tags.push(slug(status));

  return { id: slug(`${name}-${county}`), type: "ghosttown", name, lat, lng, location, description, source, tags };
}

export function parseGhostTowns(html) {
  const out = [], seen = new Set();
  let county = "California";
  // Split so each chunk starts at a section heading or a table row; track the
  // latest heading as we go (covers section-organized layouts), while
  // parseRow still prefers an in-row County cell (covers single-table layout).
  for (const tok of html.split(/(?=<h[1-4]\b)|(?=<tr\b)/)) {
    if (/^<h[1-4]\b/.test(tok)) {
      const text = stripTags(tok.split(/<\/h[1-4]>/)[0]);
      if (/\bCounty\b/i.test(text)) county = text.replace(/\[edit\]/i, "").trim();
      continue;
    }
    if (/^<tr\b/.test(tok)) {
      const entry = parseRow(tok, county);
      if (entry && !seen.has(entry.id)) { seen.add(entry.id); out.push(entry); }
    }
  }
  return out;
}

async function main() {
  const res = await fetch(WIKI_URL, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`Wikipedia API ${res.status}`);
  const html = (await res.json()).parse.text;
  const towns = parseGhostTowns(html);
  console.error(`parsed ${towns.length} ghost towns with coordinates`);

  const dbPath = new URL("../data/locations.json", import.meta.url);
  const db = JSON.parse(readFileSync(dbPath, "utf8"));
  const others = db.locations.filter(l => l.type !== "ghosttown");   // idempotent re-run
  db.locations = [...others, ...towns];
  writeFileSync(dbPath, JSON.stringify(db, null, 2) + "\n");
  console.error(`wrote ${db.locations.length} total locations (${others.length} non-ghosttown + ${towns.length} ghosttown)`);
}

// Guard: run main() when executed directly (node fetch-ghost-towns.mjs).
// Use fileURLToPath to handle percent-encoding and symlink differences.
import { fileURLToPath } from "node:url";
const thisFile = fileURLToPath(import.meta.url);
const argv1 = process.argv[1] ? fileURLToPath(new URL(`file://${process.argv[1]}`).href) : null;
if (argv1 === thisFile) {
  main().catch(e => { console.error(e); process.exit(1); });
}
