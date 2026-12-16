#!/usr/bin/env node
/**
 * The shipped SEC dataset, checked offline against the rules the ingest now
 * enforces.
 *
 *   node data-check.mjs                   data/us.json
 *   node data-check.mjs path/to/file.json another file of the same shape
 *   node data-check.mjs --verbose         every warning, company by company
 *   node data-check.mjs --as-of 2026-12-16  the file's age on another day
 *
 * WHY A CHECK OVER THE FILE AND NOT ONLY OVER THE RULES
 *
 * ingest-test proves the rules on fixtures. Nothing ever looked at the file
 * that ships: every plausibility check lived in the browser, so data/us.json
 * could carry a share count of nought, a dividend in the wrong unit or a
 * completeness figure that disagrees with its own cells, and a reader of the
 * file outside the app would see clean-looking numbers. This runs the
 * ingest's own validateCompany over every record — the rule the ingest
 * enforces and the rule CI checks are one function — plus the checks that
 * only make sense across a whole file: duplicate tickers, the header, the
 * failures the file admits to.
 *
 * It also lists the cells the page's loader withholds (withholdMisassembled
 * in src/js/25-universe.js), by running that exact function rather than a
 * copy of its rules, so the list here and the cells the page empties cannot
 * disagree.
 *
 * THE FILE CANNOT BE REGENERATED HERE (the SEC requires a contact address
 * this build has not been given), so what it already breaks is recorded
 * rather than patched — KNOWN below. A finding not in KNOWN fails the check;
 * a KNOWN finding that no longer occurs fails it too, so the list is removed
 * when a regeneration fixes it rather than left to rot.
 *
 * AN OLD FILE IS WARNED ABOUT, NOT FAILED (the 31 Oct 2026 operational audit,
 * #9). Nothing said the file was ageing: the date was printed as a fact among
 * the passes. Past 90 days — these companies file quarterly, so by then most
 * have filed again — the last lines say how old it is and how many cells the
 * page withholds. A warning never changes the exit code: the file would
 * otherwise stop every release on a day nothing changed, over something only
 * the contact address can fix.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateCompany, INGEST_VERSION } from './ingest/sec.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const VERBOSE = args.includes('--verbose');
const asOfAt = args.indexOf('--as-of');
const AS_OF = asOfAt >= 0 ? Date.parse(args[asOfAt + 1]) : Date.now();
if (Number.isNaN(AS_OF)) { console.error(`--as-of needs a date (2026-12-16), not ${args[asOfAt + 1]}`); process.exit(2); }
const FILE = args.find((a, i) => !a.startsWith('--') && !(asOfAt >= 0 && i === asOfAt + 1)) || join(ROOT, 'data', 'us.json');
const OLD_AFTER_DAYS = 90;

/* Hard findings in the shipped file, each with why it is there and what
   happens to it on the page. `${ticker}:${rule}`. */
const KNOWN = {
  'EMR:unit': 'Emerson\'s dividend per share was filed under unit "pure". The corrected ingest refuses it; the shipped file predates that, and the page computes payout and yield from it as USD/share.',
  'CI:shares-positive': 'Cigna\'s FY2016 and FY2017 share counts were tagged as nought. The corrected ingest stores no count; the engine already reads a non-positive count as absent.',
};

let failures = 0, passes = 0;
const fail = (msg, detail) => { failures++; console.error(`FAIL  ${msg}`); if (detail !== undefined) console.error(`      ${typeof detail === 'string' ? detail : JSON.stringify(detail)}`); };
const ok = (msg) => { passes++; console.log(`ok    ${msg}`); };
const note = (msg) => console.log(`      ${msg}`);
const ageing = [];                     /* said last, where a summary is read */
let withheldCells = 0;

let data;
try { data = JSON.parse(readFileSync(FILE, 'utf8')); }
catch (e) { console.error(`FAIL  ${FILE} does not parse: ${e.message}`); process.exit(1); }

/* ---------------------------------------------------------------- header */
{
  const p = [];
  if (!Array.isArray(data.results)) p.push('results is not an array');
  if (!Array.isArray(data.failures)) p.push('failures is not an array');
  if (typeof data.generated !== 'string' || Number.isNaN(Date.parse(data.generated))) p.push(`generated is ${JSON.stringify(data.generated)}`);
  if (p.length) { fail('the file header', p); process.exit(1); }
  ok(`${data.results.length} companies, generated ${data.generated.slice(0, 10)}, ${data.failures.length} failure(s) recorded in the file`);
  if (data.failures.length) data.failures.forEach(f => note(`recorded failure: ${f.ticker} — ${f.error}`));
  const days = Math.floor((AS_OF - Date.parse(data.generated)) / 864e5);
  if (days > OLD_AFTER_DAYS) ageing.push(`the filings file is ${days} days old (generated ${data.generated.slice(0, 10)}); past ${OLD_AFTER_DAYS} days most companies in it will have filed again`);
  note(`ingest version: ${data.ingestVersion || 'not recorded — the file predates versioning'}; the current ingest is ${INGEST_VERSION}`);
}

/* ------------------------------------------------------------ duplicates */
{
  const ids = data.results.map(r => r?.id);
  const dup = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))];
  if (dup.length) fail('duplicate tickers — the loader keeps the first and drops the rest silently', dup);
  else ok('no ticker appears twice');
}

/* -------------------------------------------------- the ingest's own rules */
const found = {};                      /* `${id}:${rule}` -> detail */
const warned = {};                     /* rule -> [id: detail] */
{
  for (const r of data.results) {
    const v = validateCompany(r);
    for (const e of v.errors) found[`${r?.id}:${e.rule}`] = e.detail;
    for (const w of v.warnings) (warned[w.rule] = warned[w.rule] || []).push(`${r?.id}: ${w.detail}`);
  }
  const unexpected = Object.entries(found).filter(([k]) => !KNOWN[k]);
  const stale = Object.keys(KNOWN).filter(k => !found[k]);
  if (unexpected.length) fail(`${unexpected.length} record(s) break a hard rule the shipped file is not known to break`, unexpected.map(([k, d]) => `${k} — ${d}`));
  else ok(`every record has its years and rows in agreement, ten columns, finite values, expected units, provenance inside its window, USD, and a completeness equal to its own cells${Object.keys(found).length ? ` — apart from ${Object.keys(found).length} known finding(s):` : ''}`);
  for (const [k, d] of Object.entries(found).filter(([k]) => KNOWN[k])) note(`known  ${k.padEnd(22)} ${d}\n             ${KNOWN[k]}`);
  if (stale.length) fail('a known finding no longer occurs — the file changed; remove it from KNOWN in data-check.mjs', stale);

  const order = ['ebit-exceeds-revenue', 'equity-sign-flip', 'capex-negative', 'restated', 'provenance-line'];
  const rules = Object.keys(warned).sort((a, b) => order.indexOf(a) - order.indexOf(b));
  if (rules.length) {
    console.log(`\nsuspect — printed, not failed (the page withholds or flags these at render time):`);
    for (const rule of rules) {
      console.log(`  ${rule.padEnd(22)} ${warned[rule].length} compan${warned[rule].length === 1 ? 'y' : 'ies'}`);
      for (const x of VERBOSE ? warned[rule] : warned[rule].slice(0, 6)) console.log(`      ${x}`);
      if (!VERBOSE && warned[rule].length > 6) console.log(`      … and ${warned[rule].length - 6} more (--verbose)`);
    }
    console.log('');
  }
}

/* ---------------------------------------- what the page's loader withholds */
/* The function itself, lifted out of the page source and run here. F is the
   engine's tuple map, lifted the same way. */
{
  const uni = readFileSync(join(ROOT, 'src', 'js', '25-universe.js'), 'utf8');
  const der = readFileSync(join(ROOT, 'src', 'js', '15-derivation.js'), 'utf8');
  const fLine = der.match(/^const F = \{[^}]*\};/m);
  const start = uni.indexOf('function withholdMisassembled(');
  let withhold = null;
  if (fLine && start >= 0) {
    let depth = 0, i = uni.indexOf('{', start), end = -1;
    for (; i < uni.length; i++) { if (uni[i] === '{') depth++; else if (uni[i] === '}' && --depth === 0) { end = i + 1; break; } }
    if (end > 0) withhold = new Function(`${fLine[0]}\n${uni.slice(start, end)}\nreturn withholdMisassembled;`)();
  }
  if (!withhold) fail('withholdMisassembled could not be read out of src/js/25-universe.js — renamed or moved?');
  else {
    const rows = [];
    for (const r of data.results) {
      const fin = r.fin.map(row => row.slice());
      const w = withhold(r, fin);
      for (const [line, x] of Object.entries(w)) rows.push({ id: r.id, line, years: x.years, why: x.why });
    }
    withheldCells = rows.reduce((n, x) => n + x.years.length, 0);
    const byLine = rows.reduce((a, x) => ((a[x.line] = (a[x.line] || 0) + x.years.length), a), {});
    ok(`the loader withholds ${withheldCells} misassembled cell(s) across ${new Set(rows.map(x => x.id)).size} companies — ${Object.entries(byLine).map(([l, n]) => `${l} ${n}`).join(', ') || 'none'}`);
    for (const x of VERBOSE ? rows : rows.slice(0, 8)) note(`${x.id.padEnd(6)} ${x.line.padEnd(5)} FY${x.years.join(', FY')} — ${x.why}`);
    if (!VERBOSE && rows.length > 8) note(`… and ${rows.length - 8} more (--verbose)`);
  }
}

/* -------------------------------------------------------- period agreement */
{
  const withEnds = data.results.filter(r => r.periodEnds && Object.keys(r.periodEnds).length);
  const withLineEnds = data.results.filter(r => Object.values(r.provenance || {}).some(p => p.endByYear && Object.keys(p.endByYear).length));
  const bad = Object.keys(found).filter(k => k.endsWith(':period-agreement'));
  if (!withEnds.length || !withLineEnds.length) {
    ok(`period agreement: not in this dataset yet — ${withEnds.length} of ${data.results.length} records carry fiscal year-ends and ${withLineEnds.length} carry per-line period ends; the check runs (inside validateCompany) once the file is regenerated`);
  } else if (!bad.length) ok(`period agreement: every line of the ${withEnds.length} records with year-ends describes the income statement's year`);
}

/* ---- bugfix: ingest ---- */
/* The writers of two more tracked data files, run where they can be run
   without the network, each in a temporary copy so nothing tracked is
   touched. napic-ingest.mjs in a checkout holding only the raw sources —
   property-data/normalized is git-ignored, so a fresh clone has no such
   folder — threw ENOENT after the reconciliation passed and wrote nothing;
   it runs here only where the licence-pending sources are present.
   sarawak-geo.mjs --refresh with one Nominatim request failing deleted that
   area's point from data/sarawak-geo.json; it must keep the point held. */
{
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { spawnSync } = await import('node:child_process');
  const { createRequire } = await import('node:module');
  const { pathToFileURL } = await import('node:url');
  const T = fs.mkdtempSync(join(tmpdir(), 'qt-data-check-'));
  try {
    const RAWN = join(ROOT, 'property-data', 'raw', 'napic', '2025', 'H1');
    let modules = null;
    try { const p = createRequire(join(ROOT, 'napic-ingest.mjs')).resolve('xlsx'); modules = p.slice(0, p.lastIndexOf('node_modules') + 'node_modules'.length); } catch { /* not installed */ }
    if (!fs.existsSync(RAWN) || !modules) {
      note(`napic-ingest in a fresh checkout: not run — ${!fs.existsSync(RAWN) ? 'the raw NAPIC sources are not in this checkout (licence-pending and git-ignored)' : 'xlsx is not installed (npm install)'}`);
    } else {
      const N = join(T, 'napic');
      fs.mkdirSync(join(N, 'data'), { recursive: true });
      fs.copyFileSync(join(ROOT, 'napic-ingest.mjs'), join(N, 'napic-ingest.mjs'));
      fs.cpSync(RAWN, join(N, 'property-data', 'raw', 'napic', '2025', 'H1'), { recursive: true });
      const r = spawnSync(process.execPath, [join(N, 'napic-ingest.mjs')], { cwd: N, encoding: 'utf8', env: { ...process.env, NODE_PATH: modules } });
      const derived = join(N, 'data', 'napic-h1-2025.json');
      const full = join(N, 'property-data', 'normalized', 'napic', '2025', 'H1', 'sarawak-full.json');
      const wrote = fs.existsSync(derived) ? fs.readFileSync(derived, 'utf8') : null;
      if (r.status === 0 && wrote && fs.existsSync(full) && JSON.parse(wrote).summary?.length) {
        ok('napic-ingest in a fresh checkout holding only the raw sources makes its own output folders and writes both files');
        note(`napic-ingest's derived file ${wrote === readFileSync(join(ROOT, 'data', 'napic-h1-2025.json'), 'utf8') ? 'is byte-identical to' : 'DIFFERS from'} the committed data/napic-h1-2025.json`);
      } else fail('napic-ingest in a fresh checkout wrote nothing', { status: r.status, err: String(r.stderr || '').split('\n').filter(l => /Error|ENOENT/.test(l)).slice(0, 3) });
    }

    const G = join(T, 'geo');
    fs.mkdirSync(join(G, 'data'), { recursive: true });
    fs.copyFileSync(join(ROOT, 'data', 'sarawak-geo.json'), join(G, 'data', 'sarawak-geo.json'));
    const stub = join(G, 'nominatim-stub.mjs');
    fs.writeFileSync(stub, [
      'let n = 0;',
      "globalThis.fetch = async () => { n++; if (n === 2) throw new Error('timed out');",
      "  return { ok: true, status: 200, json: async () => [{ lat: '1.5', lon: '110.3', display_name: 'Stub place, Sarawak', class: 'place', type: 'suburb', importance: 0.5 }] }; };",
      'const st = globalThis.setTimeout; globalThis.setTimeout = (fn, ms, ...a) => st(fn, Math.min(ms, 1), ...a);',
    ].join('\n'));
    const g = spawnSync(process.execPath, ['--import', pathToFileURL(stub).href, join(ROOT, 'ingest', 'sarawak-geo.mjs'), '--only', 'geo', '--refresh'],
      { cwd: G, encoding: 'utf8', env: { ...process.env, GEO_UA: 'qt-data-check (test@example.invalid)' } });
    const before = JSON.parse(readFileSync(join(ROOT, 'data', 'sarawak-geo.json'), 'utf8'));
    const after = fs.existsSync(join(G, 'data', 'sarawak-geo.json')) ? JSON.parse(readFileSync(join(G, 'data', 'sarawak-geo.json'), 'utf8')) : null;
    const areas = (d) => Object.values(d?.cities || {}).reduce((s, c) => s + Object.keys(c.areas || {}).length, 0);
    const tabuan = after?.cities?.kuching?.areas?.Tabuan;
    if (g.status === 0 && areas(after) === areas(before) && JSON.stringify(tabuan) === JSON.stringify(before.cities.kuching.areas.Tabuan)
      && after.cities.kuching.areas.Stutong?.matched === 'Stub place, Sarawak')
      ok(`sarawak-geo --refresh keeps the point already held when a request fails (Kuching / Tabuan), and refreshes the rest — ${areas(after)} of ${areas(before)} areas still in the file`);
    else fail('sarawak-geo --refresh dropped a held point when one request failed', { status: g.status, areas: [areas(before), areas(after)], tabuan: tabuan || null, err: String(g.stderr || '').slice(0, 200) });
  } catch (e) {
    fail('the ingest writers check threw', e.stack || e.message);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
}
/* ---- end bugfix: ingest ---- */

/* ---- the everyday-reach file (the owner, 1 Nov 2026) ---- */
/* data/sarawak-reach.json: the committed file holds to its own shape (the
   ingest's --check, one function), and the writer behaves — it writes the
   same bytes twice from the same sources, and when Overpass gives a partial
   answer it refuses and leaves the file it holds as it was. Run in a
   temporary copy on synthetic sources, so nothing tracked is touched and no
   network is asked. */
{
  const fs = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { spawnSync } = await import('node:child_process');
  const { pathToFileURL } = await import('node:url');
  const T = fs.mkdtempSync(join(tmpdir(), 'qt-reach-check-'));
  try {
    const { checkReach } = await import(pathToFileURL(join(ROOT, 'ingest', 'sarawak-reach.mjs')).href);
    const problems = await checkReach(join(ROOT, 'data', 'sarawak-reach.json'));
    if (problems.length) fail('data/sarawak-reach.json fails its own check (node ingest/sarawak-reach.mjs --check)', problems.slice(0, 6));
    else {
      const d = JSON.parse(readFileSync(join(ROOT, 'data', 'sarawak-reach.json'), 'utf8'));
      ok(`data/sarawak-reach.json holds its shape — ${Object.keys(d.districts).length} districts, ${Object.values(d.cities).reduce((n, c) => n + Object.keys(c.areas).length, 0)} areas, population as of ${d.populationAsOf}, OpenStreetMap base ${d.osmBase}`);
      if (d.sources.population.licence !== 'CC BY 4.0' || d.sources.places.licence !== 'ODbL 1.0') fail('the reach file does not record both licences');
    }

    /* Synthetic sources: 45 districts (the five that matter, named as the
       mapping table names them), seven years, 18 age bands; and 1,200 places
       around Kuching, enough to pass the ingest's "not a partial answer" floor. */
    const R = join(T, 'reach');
    fs.mkdirSync(join(R, 'ingest'), { recursive: true });
    fs.mkdirSync(join(R, 'data'), { recursive: true });
    fs.copyFileSync(join(ROOT, 'ingest', 'sarawak-reach.mjs'), join(R, 'ingest', 'sarawak-reach.mjs'));
    fs.copyFileSync(join(ROOT, 'data', 'sarawak-geo.json'), join(R, 'data', 'sarawak-geo.json'));
    const names = ['Kuching', 'Samarahan', 'Sibu', 'Miri', 'Bintulu', ...Array.from({ length: 40 }, (_, i) => `District ${i + 1}`)];
    const bands = ['0-4', '5-9', '10-14', '15-19', '20-24', '25-29', '30-34', '35-39', '40-44', '45-49', '50-54', '55-59', '60-64', '65-69', '70-74', '75-79', '80-84', '85+'];
    const rows = ['state,district,date,sex,age,ethnicity,population'];
    names.forEach((n, i) => { for (let y = 2020; y <= 2026; y++) {
      rows.push(`Sarawak,${n},${y}-01-01,both,overall,overall,${(100 + i + (y - 2020)).toFixed(1)}`);
      bands.forEach(b => rows.push(`Sarawak,${n},${y}-01-01,both,${b},overall,${((100 + i + (y - 2020)) / 18).toFixed(1)}`));
    } });
    rows.push('Perak,Ipoh,2026-01-01,both,overall,overall,700.0');
    fs.writeFileSync(join(R, 'dosm.csv'), rows.join('\n'));
    const els = [];
    const cats = [{ amenity: 'school' }, { amenity: 'clinic' }, { amenity: 'hospital' }, { office: 'yes' }, { amenity: 'university' }, { shop: 'mall' },
      { amenity: 'kindergarten' }, { landuse: 'industrial' }, { landuse: 'commercial' }, { landuse: 'retail' }];
    for (let i = 0; i < 1200; i++) els.push({ type: 'node', id: i, lat: 1.5 + (i % 40) * 0.003, lon: 110.3 + (i % 37) * 0.003, tags: { ...cats[i % cats.length], name: `Place ${i}` } });
    const osmDoc = (extra = {}) => JSON.stringify({ osm3s: { timestamp_osm_base: '2026-11-01T00:00:00Z' }, elements: els, ...extra });
    const run = (osm, out) => spawnSync(process.execPath, [join(R, 'ingest', 'sarawak-reach.mjs'), '--dosm', join(R, 'dosm.csv'), '--osm', osm, '--out', out, '--retrieved', '2026-11-01'], { cwd: R, encoding: 'utf8' });

    fs.writeFileSync(join(R, 'osm-good.json'), osmDoc());
    const a = run(join(R, 'osm-good.json'), join(R, 'data', 'a.json')), b = run(join(R, 'osm-good.json'), join(R, 'data', 'b.json'));
    if (a.status === 0 && b.status === 0 && fs.readFileSync(join(R, 'data', 'a.json'), 'utf8') === fs.readFileSync(join(R, 'data', 'b.json'), 'utf8'))
      ok('the reach ingest writes the same bytes twice from the same sources, and the file it writes passes its own check');
    else fail('the reach ingest is not deterministic, or refused synthetic sources', { a: a.status, b: b.status, err: String(a.stderr || '').slice(0, 300) });

    /* A partial Overpass answer: too few elements, then a runtime-error remark.
       The file already held must be exactly as it was, and the run must say no. */
    const HELD = join(R, 'data', 'held.json');
    fs.writeFileSync(HELD, 'the file already held\n');
    fs.writeFileSync(join(R, 'osm-short.json'), JSON.stringify({ osm3s: { timestamp_osm_base: '2026-11-01T00:00:00Z' }, elements: els.slice(0, 200) }));
    fs.writeFileSync(join(R, 'osm-remark.json'), osmDoc({ remark: 'runtime error: Query timed out' }));
    const p1 = run(join(R, 'osm-short.json'), HELD);
    const p2 = run(join(R, 'osm-remark.json'), HELD);
    const held = () => fs.readFileSync(HELD, 'utf8') === 'the file already held\n' && !fs.existsSync(`${HELD}.tmp`);
    if (p1.status !== 0 && p2.status !== 0 && held() && /partial/.test(String(p1.stderr)) && /stopped early/.test(String(p2.stderr)))
      ok('a partial Overpass answer (200 of at least 1,000 elements, or one carrying a runtime-error remark) is refused: exit 1, the file already held untouched, no temporary file left');
    else fail('the reach ingest wrote over the held file from a partial answer', { statuses: [p1.status, p2.status], held: fs.readFileSync(HELD, 'utf8').slice(0, 40), err: String(p1.stderr || '').slice(0, 200) });
  } catch (e) {
    fail('the reach file check threw', e.stack || e.message);
  } finally {
    fs.rmSync(T, { recursive: true, force: true });
  }
}
/* ---- end the everyday-reach file ---- */

console.log(`\n${passes} passed, ${failures} failed`);
/* After the tally, which checks-record.mjs reads and /status prints as it is. */
if (ageing.length) {
  if (withheldCells) ageing.push(`${withheldCells} of its cells are withheld from the page until it is regenerated (node ingest/sec.mjs, with the contact address the SEC asks for in SEC_UA)`);
  console.log(`WARN  ${ageing.join('\n      ')}`);
}
process.exitCode = failures ? 1 : 0;
