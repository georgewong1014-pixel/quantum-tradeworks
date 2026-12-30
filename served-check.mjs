#!/usr/bin/env node
/**
 * Is every address served what it should be?
 *
 *   node served-check.mjs                              http://localhost:8123 (node serve.mjs)
 *   node served-check.mjs http://localhost:8201        another local server
 *   node served-check.mjs --url https://quantum-tradeworks.vercel.app
 *                                                      production, after a deploy
 *
 * Zero dependencies and no browser: it asks the server, over HTTP, what a link
 * preview, a crawler or a reload is given — the HTML before any script runs.
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS
 *
 * Every address used to be served the same file, whose <head> is the
 * homepage's. The client fixed the title, the description and the canonical
 * once its script ran, so every check that looked at a rendered page passed —
 * and every WhatsApp, Slack, Facebook or LinkedIn preview of /pricing or
 * /status, and every crawler that reads HTML, saw the homepage. An address
 * that exists nowhere answered 200. None of that is visible from inside a
 * browser tab; all of it is one request away.
 *
 * WHAT IT HOLDS
 *
 * - Every route without a parameter is served 200 with its own head: the
 *   title, description and canonical that the client's setDocumentMeta sets
 *   there (evaluated out of src/js, as build.mjs evaluates it), og:url the
 *   canonical, og:/twitter: title and description the same; and apart from
 *   those tags the page is index.html byte for byte, but for loading the
 *   app's script and stylesheet from assets/ where index.html carries them
 *   inline. A query string changes nothing.
 * - The app's two files under assets/ are index.html's inline script and
 *   stylesheet byte for byte, served with a year's immutable cache and their
 *   own content type; every page and the 404 load exactly those two and
 *   weigh tens of kB, not the app's 3MB.
 * - Every company's own address (/company/<ticker or code>-<name>, as
 *   companyPath writes it) is served 200 with its own head — the title and
 *   canonical its page sets, and a description naming the company, its
 *   ticker, its market and whether its figures are filed with the SEC or
 *   illustrative, true to data/us.json — and is otherwise a route page.
 * - A parameter route (/company/:id …) is served the generic page, 200, at
 *   every other address it answers.
 * - An unknown address, a deep one, one in the wrong case, one past a route's
 *   last segment, is served 404 with the not-found title and noindex — the
 *   same app, which draws its not-found card.
 * - A trailing slash, or a trailing /index.html, is a 308 to the address
 *   without it, query kept; the site root's /index.html is a 308 to /.
 * - / is pages/home.app.html: index.html linked like every other page, under
 *   200kB, the app's script tag and #views in its first 32kB and its h1 in
 *   its first 64kB as text (plan item 1.2). index.html is served nowhere.
 * - data/*.json still serve; a missing data file is a 404, not an HTML page
 *   answering 200.
 * - The NAPIC extract whole, data/napic-h1-2025.json, is a 404, and no file
 *   the deployment holds carries more than one division's NAPIC benchmarks
 *   (plan item 1.6; the owner's D7).
 * - Every page carries the headers vercel.json gives its address, the CSP
 *   among them, and that CSP names the hash of the script it was served with.
 * - Every sitemap address is served its own page and names itself canonical.
 *
 * serve.mjs answers from the same vercel.json by the same rules, so this runs
 * in CI against it; run with --url after a deploy it says whether Vercel does
 * what serve.mjs says it does.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clientRouter, companyPlan, HOME_BUDGET, siteOrigin, appFiles, linked, PAGE_LIMIT, GENERIC, HOME, HOME_HEAD_BYTES, HOME_TEXT_BYTES, pageText, routePlan, prerenderScope, readRenders, navMarkup, NAV_SLOTS, myWorkspace,
  servedHtmlTag, servedReadsOf, FIRST_SCRIPT, FIRST_TAG, firstHash, readRecord, servedRecords, withServedRecord, unservedChrome, filedSeries, metricBadgeProblems } from './build.mjs';
import { journeysServed, ISLAND_PAGES, resultProblem, RUN_URL } from './journeys.mjs';
import { checksServed, checksProblem, SUITES as CHECK_SUITES } from './checks-record.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i > -1 ? argv[i + 1] : null; };
const BASE = (flag('url') || argv.find(a => /^https?:\/\//.test(a)) || 'http://localhost:8123').replace(/\/+$/, '');

const read = (f) => readFileSync(join(ROOT, f), 'utf8').split('\r\n').join('\n');
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');

let failures = 0, passes = 0;
const fail = (msg, detail = []) => {
  failures++;
  console.error(`FAIL  ${msg}`);
  detail.slice(0, 15).forEach(d => console.error(`      ${d}`));
  if (detail.length > 15) console.error(`      … and ${detail.length - 15} more`);
};
const ok = (msg) => { passes++; console.log(`ok    ${msg}`); };
/* THE DATA BLOCKS, TALLIED APART (the daily audit of 10 Oct 2026, items 3
   and 7). /status publishes Data and Layout & served pages separately
   (checks-record.mjs): the blocks marked 'data' — the data files, the NAPIC
   extract, the two health records — are counted on a line of their own
   before the total, which checks-record.mjs reads as the Data part. */
const DATA = { passed: 0, failed: 0 };
const judge = (problems, good, bad, kind = null) => {
  if (kind === 'data') DATA[problems.length ? 'failed' : 'passed']++;
  return problems.length ? fail(bad, problems) : ok(good);
};

/* ─── WHAT EACH ADDRESS SHOULD BE ─────────────────────────────────────────── */
const ORIGIN = siteOrigin(read('src/index.template.html'));
const router = clientRouter(ORIGIN);
const ROUTES = router.ROUTES;
const statics = [...new Set(ROUTES.filter(r => !r.path.includes(':')).map(r => r.path))]
  .filter(p => router.matchRoute(p).path === p);
const params = ROUTES.filter(r => r.path.includes(':')).map(r => r.path);
const NOT_FOUND = router.headAt('/404.html');
const expectHead = (path) => {
  const h = router.headAt(path);
  return { title: h.title, description: h.description, canonical: h.canonical, ogUrl: h.canonical,
    ogTitle: h.title, ogDescription: h.description, twitterTitle: h.title, twitterDescription: h.description, robots: null };
};

/* The headers vercel.json gives an address: every rule whose source matches,
   later rules winning, as the host applies them. The sources this site uses
   are regular expressions as they stand (literals and groups). */
const VERCEL = JSON.parse(read('vercel.json'));
/* The file each exact address is rewritten to. */
const FILE_OF = new Map((VERCEL.rewrites || []).filter(x => !x.source.includes(':')).map(x => [x.source, x.destination.replace(/^\//, '')]));
/* The file whose render an address's page carries: the site root's page,
   HOME, carries index.html's (build.mjs, THE SITE ROOT). */
const renderFileOf = (path) => { const f = FILE_OF.get(path); return f === HOME ? 'index.html' : f; };
const expectHeaders = (path) => {
  const out = {};
  for (const g of VERCEL.headers || []) {
    if (new RegExp(`^${g.source}$`).test(path)) g.headers.forEach(h => { out[h.key.toLowerCase()] = h.value; });
  }
  return out;
};
const DATA_VERSIONS = JSON.parse((read('index.html').match(/const DATA_VERSIONS = (\{[^;]*\});/) || [])[1] || '{}');

/* ─── WHAT IS SERVED ──────────────────────────────────────────────────────── */
const cache = new Map();
function get(path) {
  if (!cache.has(path)) {
    cache.set(path, (async () => {
      try {
        const r = await fetch(BASE + path, { redirect: 'manual', signal: AbortSignal.timeout(90000) });
        const body = await r.text();
        return { path, status: r.status, headers: r.headers, type: r.headers.get('content-type') || '', body: body.split('\r\n').join('\n') };
      } catch (e) {
        return { path, status: 0, headers: new Headers(), type: '', body: '', error: e.cause?.code || e.message };
      }
    })());
  }
  return cache.get(path);
}
/* /HOW-IT-WORKS FOLDS EACH PRODUCT'S TOOL LIST AND WORKED EXAMPLES (the
   streamlining list of 13 Nov 2026, row 2): closed at every width, a press
   away. A check of what an example says reads it as a reader does who has
   opened the fold: this opens those folds in a parsed page and reports any
   that was served open. What is in sight elsewhere on the page is untouched. */
function hiwOpened(B, tree, p) {
  for (const d of B.allOf(tree).filter(n => n.tag === 'details' && (B.hasClass(n, 'hiw-examples') || B.hasClass(n, 'hiw-tools')))) {
    if (B.attrOf(d, 'open') !== null) p.push('/how-it-works serves a product’s worked examples or tool list open, not folded');
    else d.raw = d.raw.replace(/\s*\/?>\s*$/, ' open="">');
  }
  return tree;
}
/* Several at a time, not all at once: each page is 3MB. */
async function getAll(paths, limit = 6) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: limit }, async () => { while (i < paths.length) { const p = paths[i++]; out.push(await get(p)); } }));
  return new Map(out.map(r => [r.path, r]));
}

const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const HEAD_TAGS = {
  title:              /<title>([^<]*)<\/title>/,
  description:        /<meta name="description" content="([^"]*)">/,
  canonical:          /<link rel="canonical" href="([^"]*)">/,
  ogUrl:              /<meta property="og:url" content="([^"]*)">/,
  ogTitle:            /<meta property="og:title" content="([^"]*)">/,
  ogDescription:      /<meta property="og:description" content="([^"]*)">/,
  twitterTitle:       /<meta name="twitter:title" content="([^"]*)">/,
  twitterDescription: /<meta name="twitter:description" content="([^"]*)">/,
  robots:             /<meta name="robots" content="([^"]*)">/,
};
/* Each tag's value, null when absent; two of one tag is a finding of its own. */
function headOf(html) {
  const end = html.indexOf('</head>');
  const top = end < 0 ? '' : html.slice(0, end);
  return Object.fromEntries(Object.entries(HEAD_TAGS).map(([k, re]) => {
    const all = [...top.matchAll(new RegExp(re.source, 'g'))];
    return [k, all.length === 1 ? decode(all[0][1]) : (all.length ? `(${all.length} ${k} tags)` : null)];
  }));
}
/* The page less the tags a route may change: what must be index.html's.
   Less, too, what a page carries of its own since 2026-10-03: its
   navigation, and — a page with a render — its chrome, its tab row and its
   render in #views.
   EXACTLY THOSE, AND ONLY WHERE THE PAGE HAS THEM (2026-10-04). Each was taken
   out of every page whatever it held (build.mjs's unserved, now gone), so a page with
   no render was compared with nothing there: a company's page served
   /pricing's content in #views, the public chrome, and an off-site
   "Business Intelligence" link in its footer passed, as "index.html in every
   other byte" — and group 12 looked at three sample addresses, not the 138
   company pages. Now what is taken out is what the page must carry, byte for
   byte: the navigation NAV_MARKUP draws (marked as the page's render marked
   it), and for a page in prerender's scope its committed render, tab row and
   chrome. Anything else is left in, and differs. */
const RENDER_PLAN = routePlan(read('src/index.template.html'));
const RENDERED = readRenders(prerenderScope(RENDER_PLAN));
/* An island page's render as its page carries it: the committed record in
   its slots (build.mjs, THE RESULT, SERVED). */
/* Drawn for the build this checkout's pages load (QT-D19-03), whose name is
   read from index.html when first asked: the page of a server that is not this
   checkout's reads the same either way, and fails its own check. */
let SERVED_RECORD = null;
const servedViews = (rd) => withServedRecord(rd, SERVED_RECORD ??= servedRecords(undefined, appFiles(read('index.html')).script.file.replace(/^assets\//, '')));
const NAV = navMarkup();
const attrEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
function withoutOwn(html, file) {
  const rd = file ? RENDERED.renders.get(file) : null;
  const nav = NAV(rd ? rd.manifest.nav : null, rd ? rd.manifest.chrome : 'public');
  let out = html;
  const take = (from, to) => { out = out.replace(from, () => to); };
  /* With what its render read, for the head's script (build.mjs, BEFORE THE
     FIRST PAINT; 2026-10-04). */
  if (rd) take(servedHtmlTag(rd), '<html lang="en">');
  for (const [slot, [open, close]] of Object.entries(NAV_SLOTS)) take(open + nav[slot] + close, open + close);
  if (rd && rd.tabs !== null) take(`<div class="ptabs-host" id="productTabs">${rd.tabs}</div>`, '<div class="ptabs-host" id="productTabs" hidden></div>');
  if (rd) take(`<div id="views" data-served="${attrEsc(rd.path)}">${servedViews(rd)}</div>`, '<div id="views"></div>');
  /* And its chrome in the template's order: a page is served in its own
     chrome first and the other after its page (plan item 3.5, servedChrome). */
  return unservedChrome(out);
}
/* file: the page's file, whose render (if it has one) it may carry; none
   for a page that may carry none. */
const skeleton = (html, file = null) => {
  html = withoutOwn(html, file);
  const end = html.indexOf('</head>');
  let top = html.slice(0, end);
  for (const re of Object.values(HEAD_TAGS)) top = top.replace(new RegExp(re.source.replace('([^<]*)', '[^<]*').replace('([^"]*)', '[^"]*') + '\\n?', 'g'), '');
  return sha(top + html.slice(end));
};
const scriptHash = (code) => 'sha256-' + createHash('sha256').update(code, 'utf8').digest('base64');
/* A page's scripts: the inline ones' text, and the addresses of the others. */
const inlineScripts = (html) => [...html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(m => m[1]);
const scriptSrcs = (html) => [...html.matchAll(/<script\b[^>]*\bsrc="([^"]*)"[^>]*>/g)].map(m => m[1]);
const stylesheets = (html) => [...html.matchAll(/<link\b[^>]*\brel="stylesheet"[^>]*\bhref="([^"]*)"[^>]*>/g)].map(m => m[1]);

/* The headers vercel.json gives this address, each present with its value,
   and a CSP that lets this very response run what it carries: the hash of
   each inline script (index.html's), and 'self' for a script it loads from
   this site (every other page's, assets/app.<hash>.js). */
function headerProblems(res, { html = true } = {}) {
  const p = [];
  for (const [k, v] of Object.entries(expectHeaders(res.path.split('?')[0]))) {
    const got = res.headers.get(k);
    if (got !== v) p.push(`${res.path}: ${k} is ${got === null ? 'absent' : JSON.stringify(got.slice(0, 80))}${got === null ? '' : `, not ${JSON.stringify(v.slice(0, 80))}`}`);
  }
  if (html) {
    const csp = res.headers.get('content-security-policy') || '';
    const directive = (name) => ` ${(csp.match(new RegExp(`(?:^|;)\\s*${name}\\s([^;]*)`)) || [])[1] || ''} `;
    const scriptSrc = directive('script-src'), styleSrc = directive('style-src');
    const inline = inlineScripts(res.body), srcs = scriptSrcs(res.body);
    if (inline.some(code => !scriptSrc.includes(` '${scriptHash(code)}' `))) p.push(`${res.path}: the Content-Security-Policy does not name the hash of the script this page carries`);
    for (const s of srcs) if (!/^\/(?!\/)/.test(s) || !scriptSrc.includes(" 'self' ")) p.push(`${res.path}: loads the script ${s}, which its Content-Security-Policy does not allow`);
    for (const s of stylesheets(res.body)) if (!/^\/(?!\/)/.test(s) || !styleSrc.includes(" 'self' ")) p.push(`${res.path}: loads the stylesheet ${s}, which its Content-Security-Policy does not allow`);
    if (!inline.length && !srcs.length) p.push(`${res.path}: carries no script at all`);
  }
  return p;
}
const described = (r) => (r.status ? `${r.status} ${r.type.split(';')[0]}` : `no answer (${r.error})`);

console.log(`served-check  ${BASE}\n`);

/* The generic page, and the check that the server is this checkout's. */
const res0 = await getAll(['/', '/index.html']);
const root = res0.get('/'), indexFile = res0.get('/index.html');
if (!root.status) { console.error(`FAIL  nothing answered at ${BASE} (${root.error}) — start one with: node serve.mjs --port <port>`); process.exit(1); }
const INDEX = read('index.html');
/* Every page but index.html loads the app — index.html's own inline script
   and stylesheet, written once each as assets/app.<hash>.js and .css — where
   index.html carries it (build.mjs, THE APP ONCE). So a route page or the 404
   page is index.html with that one swap, outside the head's own tags. */
const APP = appFiles(INDEX);
const PAGE_SKELETON = skeleton(linked(INDEX, APP), 'index.html');
/* The site root is served the home page (plan item 1.2, build.mjs THE SITE
   ROOT): this checkout's pages/home.app.html, which is index.html linked —
   and so it says whether a deploy has landed, as /index.html said before.
   index.html itself is served nowhere: /index.html is a 308 to /. */
const HOME_PAGE = read(HOME);
{
  const p = [];
  if (HOME_PAGE !== linked(INDEX, APP)) p.push(`${HOME} is not index.html linked — run node build.mjs`);
  if (root.status !== 200 || root.body !== HOME_PAGE) p.push(`/: ${described(root)}, ${root.body === HOME_PAGE ? `this checkout's ${HOME}` : root.body === INDEX ? 'index.html, the app inline — the host deployed it, and served it before the rewrite of / (.vercelignore not honoured?)' : `NOT this checkout's ${HOME} (a deploy not landed, or another build)`}`);
  const loc = indexFile.headers.get('location');
  if (indexFile.status !== 308 || !loc || new URL(loc, BASE).href !== new URL('/', BASE).href) p.push(`/index.html: ${described(indexFile)}${loc ? ` to ${loc}` : ''}, not a 308 to /`);
  judge(p, `/ is served this checkout's ${HOME} (index.html linked), and /index.html is a 308 to /`, `/ is not served the home page, or /index.html is not a 308 to /`);
}

/* 1. Every route without a parameter: its own head. */
{
  const got = await getAll(statics);
  const p = [];
  for (const path of statics) {
    const r = got.get(path);
    if (r.status !== 200 || !/text\/html/.test(r.type)) { p.push(`${path}: ${described(r)}`); continue; }
    const want = expectHead(path), have = headOf(r.body);
    for (const k of Object.keys(want)) if (have[k] !== want[k]) p.push(`${path}: ${k} is ${JSON.stringify(have[k])}, not ${JSON.stringify(want[k])}`);
    /* The site root is index.html itself, the app inline. */
    /* The site root too, since plan item 1.2: index.html linked. */
    if (skeleton(r.body, renderFileOf(path)) !== PAGE_SKELETON) p.push(`${path}: differs from index.html outside the route's own tags and the two app files it loads`);
    p.push(...headerProblems(r));
  }
  judge(p, `every route without a parameter (${statics.length}) is served 200 with its own title, description, canonical, og: and twitter: tags, is index.html in every other byte but the two app files it loads in place of the inline ones, and carries vercel.json's headers with a CSP allowing its script`,
    'a route without a parameter is not served its own head');
}

/* 2. A query string plays no part in which page is served. */
{
  const pairs = [['/pricing?utm_source=served-check&tab=x', '/pricing'], ['/?real=0', '/'], ['/discover?tab=heatmap', '/discover'], ['/learn?tab=scoring', '/learn']];
  const got = await getAll(pairs.flat());
  const p = pairs.filter(([a, b]) => got.get(a).status !== 200 || got.get(a).body !== got.get(b).body)
    .map(([a, b]) => `${a}: ${described(got.get(a))}, ${got.get(a).body === got.get(b).body ? 'same page' : `not the page ${b} is served`}`);
  judge(p, `a query string changes nothing about which page is served (${pairs.length} addresses)`, 'a query string changed the page served');
}

/* 3. Parameter routes: the generic page, 200. And the addresses the router
      accepts outside the table's own forms: a dotted registry id it rewrites
      to the company's own segment, and the app's file name. The sample id is
      a ticker, not a company's own address (aapl-apple-inc), which has a
      page of its own since Release B — group 11. */
{
  const SAMPLE = { id: 'aapl', tab: 'financials', setup: 'no-such-setup', alert: 'a00000000' };
  const paths = [...params.map(r => r.replace(/:([A-Za-z]+)/g, (_, n) => SAMPLE[n] || `sample-${n}`)), '/company/1155.KL', '/app/equities/1155.KL/financials'];
  const got = await getAll(paths);
  const p = [];
  /* The generic page is pages/generic.app.html since 2026-10-03: index.html
     carries the homepage itself in #views now, which a parameter route —
     whose page the router decides — must not be served. It is index.html's
     head and the app, with nothing in #views. */
  const GENERIC_PAGE = read(GENERIC);
  /* And no address of its own (2026-10-04): it carried index.html's
     canonical, telling a crawler that runs no script that every company
     report and setup address was the homepage. Its title and description are
     index.html's; it names no canonical and no og:url, and says noindex,
     until the script writes the page's own. */
  const gh = headOf(GENERIC_PAGE), ih = headOf(INDEX);
  if (skeleton(GENERIC_PAGE) !== PAGE_SKELETON || gh.title !== ih.title || gh.description !== ih.description) p.push(`${GENERIC}: not index.html's title and description, and the app`);
  if (gh.canonical !== null || gh.ogUrl !== null || gh.robots !== 'noindex') p.push(`${GENERIC}: names an address of its own (canonical ${gh.canonical}, og:url ${gh.ogUrl}, robots ${gh.robots}) — it is the page of every parameter route, none of them the homepage`);
  if (!GENERIC_PAGE.includes('<div id="views"></div>')) p.push(`${GENERIC}: carries a page in #views`);
  for (const path of paths) {
    const r = got.get(path);
    if (r.status !== 200) { p.push(`${path}: ${described(r)}`); continue; }
    if (r.body !== GENERIC_PAGE) p.push(`${path}: not the generic page (${GENERIC})`);
    p.push(...headerProblems(r));
  }
  if (root.status !== 200 || root.body !== HOME_PAGE) p.push(`/: ${described(root)}, not ${HOME}`);
  judge(p, `every parameter route (${params.length}) and a dotted company id are served the generic page (${GENERIC}: index.html's title and description, no canonical, noindex, nothing in #views), 200, with the headers; / is ${HOME}`,
    'a parameter route is not served the generic page');
}

/* 4. Unknown addresses: 404, the not-found head, noindex — and the same app. */
{
  const unknown = ['/nope-xyz', '/deep/unknown/path/for-served-check', '/PRICING', '/Pricing', '/pricing.html', '/index.htm',
    '/company', '/company/aapl-apple-inc/report/extra', '/app/scanner/setups/x/edit/more', '/pages', '/pages/pricing', '/my'];
  const got = await getAll(unknown);
  const p = [];
  for (const path of unknown) {
    const r = got.get(path);
    if (r.status !== 404 || !/text\/html/.test(r.type)) { p.push(`${path}: ${described(r)}, not 404 text/html`); continue; }
    const h = headOf(r.body);
    if (h.title !== NOT_FOUND.title) p.push(`${path}: title ${JSON.stringify(h.title)}, not ${JSON.stringify(NOT_FOUND.title)}`);
    if (h.robots !== 'noindex') p.push(`${path}: robots is ${JSON.stringify(h.robots)}, not "noindex"`);
    if (h.canonical !== null || h.ogUrl !== null) p.push(`${path}: a 404 names an address of its own (canonical ${h.canonical}, og:url ${h.ogUrl})`);
    if (skeleton(r.body) !== PAGE_SKELETON) p.push(`${path}: not the app — it differs from index.html outside the head's own tags and the two app files it loads`);
    p.push(...headerProblems(r));
  }
  judge(p, `unknown, deep, wrong-case and overlong addresses (${unknown.length}) answer 404 with the not-found title, noindex, no canonical, the app's own page and the headers`,
    'an unknown address is not a 404 with the not-found page');
}

/* 5. A trailing slash is one redirect to the address without it; so is a
      trailing /index.html, which names its folder — on the 404 page the
      router took that folder for the app's own and drew the homepage. */
{
  const cases = [['/pricing/', '/pricing'], ['/pricing/?a=1&b=two', '/pricing?a=1&b=two'], ['/app/scanner/setups/', '/app/scanner/setups'],
    ['/company/aapl-apple-inc/', '/company/aapl-apple-inc'], ['/pricing/index.html', '/pricing'], ['/nope-folder/index.html?x=1', '/nope-folder?x=1'],
    ['/app/scanner/setups/index.html', '/app/scanner/setups'], ['/index.html', '/'], ['/index.html?x=1&tab=two', '/?x=1&tab=two']];
  const got = await getAll(cases.map(c => c[0]));
  const p = [];
  for (const [from, to] of cases) {
    const r = got.get(from);
    const loc = r.headers.get('location');
    const at = loc ? new URL(loc, BASE) : null;
    if (r.status !== 308 || !at || at.origin !== new URL(BASE).origin || at.pathname + at.search !== to)
      p.push(`${from}: ${r.status} ${loc ? `to ${loc}` : 'with no Location'}, not 308 to ${to}`);
  }
  judge(p, `a trailing slash or /index.html is a 308 to the address without it, query kept (${cases.length} addresses)`, 'a trailing slash or /index.html is not redirected as vercel.json says');
}

/* 6. The files: data (as the app asks for it, and bare), a missing data file,
      and the site's own plain files. */
{
  const files = Object.entries(DATA_VERSIONS).flatMap(([f, v]) => [`/data/${f}?v=${v}`, `/data/${f}`]);
  const plain = ['/sitemap.xml', '/robots.txt', '/og.png'];
  const got = await getAll([...files, ...plain, '/data/no-such-file.json']);
  const p = [];
  if (!files.length) p.push('index.html carries no DATA_VERSIONS to ask for');
  for (const path of files) {
    const r = got.get(path);
    if (r.status !== 200 || !/json/.test(r.type)) { p.push(`${path}: ${described(r)}`); continue; }
    try { JSON.parse(r.body); } catch { p.push(`${path}: does not parse as JSON`); }
    const want = read(`data/${path.slice(6).split('?')[0]}`);
    if (r.body !== want) p.push(`${path}: not this checkout's file`);
    p.push(...headerProblems(r, { html: false }));
  }
  for (const path of plain) { const r = got.get(path); if (r.status !== 200) p.push(`${path}: ${described(r)}`); }
  const miss = got.get('/data/no-such-file.json');
  if (miss.status !== 404) p.push(`/data/no-such-file.json: ${described(miss)}, not 404 — a missing file must not look present`);
  judge(p, `data/*.json (${files.length} requests, versioned and bare) serve this checkout's files with the data cache headers; a missing one is 404; sitemap, robots and og.png serve`,
    'a file does not serve as it should', 'data');
}

/* 6b. NAPIC, ONE DIVISION A FILE (plan item 1.6; the owner's D7, 6 Oct 2026).
      data/napic-h1-2025.json, the whole extract, was served: one 1MB
      download of all 1,583 benchmarks across twelve divisions, against its
      own licence note ("bulk export and raw-file download stay disabled
      until JPPH confirms commercial redistribution rights"). It stays in the
      repository as the source, and .vercelignore keeps it off the host.
      Held here as served:
      - /data/napic-h1-2025.json is a 404, bare and as the app used to ask
        for it (?v=);
      - no served file holds more than one division's benchmarks: every file
        the deployment holds (the tracked files less .vercelignore's) is
        asked for, a JSON one read for benchmark rows (an object with a
        scheme and a min or a max) and the divisions they are filed under,
        any other text one for a benchmark row written out as JSON.
      Locally serve.mjs applies .vercelignore as Vercel does; only --url
      against production shows that Vercel itself leaves the file out. */
{
  const p = [];
  const SOURCE = '/data/napic-h1-2025.json';
  const whole = await getAll([SOURCE, `${SOURCE}?v=0123456789ab`]);
  for (const r of whole.values()) if (r.status !== 404) p.push(`${r.path}: ${described(r)}, not 404 — the whole NAPIC extract is served`);
  /* The files the deployment holds: tracked (and new, not ignored) files
     less what .vercelignore leaves out; a copy with no git (git archive) is
     those files already. */
  const ignoredLines = read('.vercelignore').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'));
  const ignoredByHost = new Set(ignoredLines);
  const ignoredOnHost = (f) => ignoredByHost.has(`/${f}`) || ignoredLines.some(l => l.endsWith('/') && (`/${f}` === l.slice(0, -1) || `/${f}`.startsWith(l)));
  let deployed;
  try {
    deployed = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] })
      .split('\0').filter(Boolean);
  } catch {
    const walk = (rel) => readdirSync(join(ROOT, rel), { withFileTypes: true }).flatMap(d => {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) return ['.git', 'node_modules', '.claude', '.vercel'].includes(d.name) ? [] : walk(r);
      return [r];
    });
    deployed = walk('');
  }
  deployed = [...new Set(deployed)].filter(f => !ignoredOnHost(f) && existsSync(join(ROOT, f)));
  const TEXT = /\.(json|m?js|html|css|txt|xml|csv|md|yml|ps1)$/i;
  const asked = deployed.filter(f => TEXT.test(f)).map(f => `/${f.split('/').map(encodeURIComponent).join('/')}`);
  const got = await getAll(asked);
  /* The divisions a document's benchmark rows are filed under: a row's own
     division, or the nearest enclosing object's. */
  const divisionsIn = (doc) => {
    const out = new Set();
    let rows = 0;
    const visit = (v, division) => {
      if (Array.isArray(v)) { v.forEach(x => visit(x, division)); return; }
      if (!v || typeof v !== 'object') return;
      const here = typeof v.division === 'string' ? v.division : division;
      if (typeof v.scheme === 'string' && ('min' in v || 'max' in v)) { rows++; out.add(here || '(no division named)'); }
      for (const x of Object.values(v)) if (x && typeof x === 'object') visit(x, here);
    };
    visit(doc, null);
    return { divisions: [...out], rows };
  };
  const ROW_AS_JSON = /"scheme"\s*:\s*"[^"]*"[^{}]*"(min|max)"\s*:/;
  let servedText = 0, holding = 0;
  for (const path of asked) {
    const r = got.get(path);
    if (r.status !== 200) continue;
    servedText++;
    if (/\.json$/i.test(path)) {
      let doc;
      try { doc = JSON.parse(r.body); } catch { continue; }
      const { divisions, rows } = divisionsIn(doc);
      if (rows) holding++;
      if (divisions.length > 1) p.push(`${path}: ${rows} benchmark rows of ${divisions.length} divisions (${divisions.slice(0, 4).join(', ')}${divisions.length > 4 ? ', …' : ''}), ${Buffer.byteLength(r.body).toLocaleString('en-US')} bytes`);
    } else if (ROW_AS_JSON.test(r.body)) p.push(`${path}: carries a NAPIC benchmark row written out as JSON`);
  }
  if (!holding) p.push('no served file holds a NAPIC benchmark row: the area screen has nothing to read');
  judge(p, `${SOURCE} is a 404, bare and versioned; of the ${servedText} text files the deployment holds, ${holding} hold NAPIC benchmarks, each one division's`,
    'the NAPIC extract is served beyond one division a file', 'data');
}

/* 6c. THE REPOSITORY'S OWN DOCUMENTS ARE NOT SERVED (the owner, 20 Dec 2026).
      Plans, checklists and runbooks under docs/ answered 200 to anyone with
      the address. Each one .vercelignore names is a 404 (build.mjs --check
      holds that it names them all); /index.html and the NAPIC extract, its
      two other entries, have their own checks above. Locally serve.mjs
      applies the file as Vercel does; --url shows that Vercel does. */
{
  const p = [];
  const own = read('.vercelignore').split('\n').map(l => l.trim()).filter(l => /^\/(docs|ops)\/|\.md$/i.test(l) && !l.startsWith('#'));
  for (const r of (await getAll(own)).values()) if (r.status !== 404) p.push(`${r.path}: ${described(r)}, not 404`);
  if (own.length < 10) p.push(`.vercelignore names ${own.length} of the repository's documents`);
  judge(p, `the repository's own documents are not served: ${own.length} addresses, each a 404`, 'a document of the repository is served');
}

/* 6d. THE SOURCE AND THE RENDERS ARE NOT SERVED (the owner, 22 Dec 2026).
      /src/js/55-views-public.js and /prerender/about.html answered 200:
      Vercel serves a file at its own address, and neither .vercelignore nor
      vercel.json kept those folders off the host. A rewrite cannot hide a
      file that is there. .vercelignore drops /src/ and /prerender/; the
      pages themselves stay, because build.mjs puts each render into its
      page. Held here as served: those addresses, the folders themselves,
      and a stylesheet under src/, are 404. Locally serve.mjs applies the
      file as Vercel does; --url shows that Vercel does. */
{
  const p = [];
  const hidden = ['/src', '/src/js/55-views-public.js', '/src/styles.css', '/src/index.template.html', '/prerender', '/prerender/about.html', '/prerender/pricing.html'];
  for (const r of (await getAll(hidden)).values()) if (r.status !== 404) p.push(`${r.path}: ${described(r)}, not 404`);
  judge(p, `src/ and prerender/ are not served: ${hidden.length} addresses, each a 404`, 'a source file or a render is served');
}

/* 6e. THE TOOLS, HARNESSES AND INGEST ARE NOT SERVED (the owner, 22 Dec
      2026, after PR #18). Live QA found /src/ and /prerender/ 404, and
      still found /build.mjs, /scanner/scan.mjs, /claims-reviewed.json and
      the rest of the repository at their own addresses. .vercelignore now
      drops those files and folders. /status still reads
      /health/journeys.json and /health/checks.json, and the property
      tools still read /data/examples/, so those stay 200. Locally
      serve.mjs applies the file as Vercel does; --url shows that Vercel
      does. */
{
  const p = [];
  const hidden = [
    '/build.mjs', '/serve.mjs', '/served-check.mjs', '/journeys.mjs', '/equity-test.mjs',
    '/syntax.mjs', '/wording-check.mjs', '/claims-review.mjs',
    '/claims-reviewed.json', '/watchlist-symbols.example.txt', '/.gitattributes',
    '/data/prices.example.csv',
    '/scanner', '/scanner/scan.mjs', '/scripts', '/scripts/vercel-ignore.mjs',
    '/qtti', '/qtti/extract.mjs', '/ingest', '/ingest/daily.mjs',
    '/.github', '/.github/workflows/checks.yml',
  ];
  for (const r of (await getAll(hidden)).values()) if (r.status !== 404) p.push(`${r.path}: ${described(r)}, not 404`);
  const kept = [
    '/', '/about', '/status', '/pricing', '/contact', '/privacy', '/terms', '/sitemap.xml',
    '/pages/about.html', '/pages/status.html',
    '/health/journeys.json', '/health/checks.json',
    '/data/us.json', '/data/instruments.json', '/data/sarawak-geo.json', '/data/sarawak-reach.json',
    '/data/examples/cost-schedule-v1.json', '/data/examples/cost-schedule-v1.csv',
    '/data/napic-h1-2025/kuching.json', '/data/map/style-light.json',
    `/${APP.script.file}`, `/${APP.styles.file}`,
  ];
  for (const r of (await getAll(kept)).values()) if (r.status !== 200) p.push(`${r.path}: ${described(r)}, not 200 — the live site fetches this`);
  const about = await get('/about');
  if (!(about.body || '').includes('has not yet been confirmed by a legal opinion')) p.push('/about no longer carries "has not yet been confirmed by a legal opinion"');
  judge(p, `the tools, harnesses and ingest are not served (${hidden.length} addresses, each a 404); the public routes, health records and runtime data stay 200, and /about keeps its wording`,
    'a tool is served, or a file the live site fetches is missing');
}

/* 7. The sitemap names only canonical addresses, each served its own page. */
{
  const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].trim());
  const paths = locs.map(l => (l.startsWith(ORIGIN) ? l.slice(ORIGIN.length) : null));
  const got = await getAll(paths.filter(Boolean));
  const p = [];
  locs.forEach((loc, i) => {
    if (!paths[i]) { p.push(`${loc} is not on ${ORIGIN}`); return; }
    const r = got.get(paths[i]);
    if (r.status !== 200) { p.push(`${paths[i]}: ${described(r)}`); return; }
    const c = headOf(r.body).canonical;
    if (c !== loc) p.push(`${paths[i]}: served with canonical ${c}`);
  });
  /* And each says when its page last changed (plan item 1.3): one <lastmod>
     per <url>, a day, in the sitemap that is served — this checkout's. */
  const served = (await getAll(['/sitemap.xml'])).get('/sitemap.xml');
  const urls = [...(served.body || '').matchAll(/<url>([\s\S]*?)<\/url>/g)].map(m => m[1]);
  if ((served.body || '').split('\r\n').join('\n') !== read('sitemap.xml')) p.push(`/sitemap.xml: ${described(served)}, not this checkout's file`);
  urls.forEach(u => {
    const days = [...u.matchAll(/<lastmod>([^<]*)<\/lastmod>/g)].map(m => m[1]);
    if (days.length !== 1 || !/^\d{4}-\d\d-\d\d$/.test(days[0])) p.push(`${(/<loc>([^<]+)/.exec(u) || [])[1]}: ${days.length} <lastmod> (${days.join(', ') || 'none'}), not one day`);
  });
  if (urls.length !== locs.length) p.push(`/sitemap.xml serves ${urls.length} <url>s, this checkout's lists ${locs.length}`);
  judge(p, `every sitemap address (${locs.length}) is served 200 with itself as its canonical, and the served sitemap gives each one <lastmod>`, 'a sitemap address is not served as its own canonical, or has no <lastmod>');
}

/* ---- audit: verify ---- */
/* 8. What serve.mjs answered differently from Vercel. Each source in
      vercel.json was compiled by @vercel/routing-utils — what Vercel turns
      vercel.json into — and compared with serve.mjs's compilation over 122
      addresses: every rewrite, redirect and header source agreed, and the
      trailing-slash rule did not. Vercel's is ^/(.*)\/$ to /$1, one slash per
      redirect; serve.mjs answered /pricing// with a 404 and // with a 400.
      Held here by where the reader lands, not by the hops, so a host that
      folds a run of slashes before routing passes as well.
      And a file name in the wrong case (/INDEX.HTML, /Data/us.json) was
      served 200 here, off a case-insensitive disk, where Vercel's
      case-sensitive one has no such file. Last, no redirect may send a reader
      off this site: //example.com/ must not become a Location of
      //example.com, which a browser reads as another host. */
{
  /* Where a run of slashes ends up, following this site's own redirects: the
     rule takes one slash per 308, and a host that folds the run first would
     answer sooner — either way the reader must land on the page. */
  const follow = async (path) => {
    const hops = [];
    for (let at = path; hops.length < 5;) {
      const r = await fetch(BASE + at, { redirect: 'manual', signal: AbortSignal.timeout(90000) }).catch(e => ({ status: 0, error: e.message, headers: new Headers() }));
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) {
        const next = new URL(loc, BASE + at);
        if (next.origin !== new URL(BASE).origin) return { hops, status: r.status, offsite: loc };
        hops.push(`${r.status} ${next.pathname}${next.search}`);
        at = next.pathname + next.search;
        continue;
      }
      return { hops, status: r.status, at, canonical: r.status === 200 ? headOf(await r.text()).canonical : null };
    }
    return { hops, status: 'too many redirects' };
  };
  const slash = [['/pricing//', '/pricing'], ['//', '/'], ['/app/scanner//?q=1', '/app/scanner?q=1']];
  const cased = ['/INDEX.HTML', '/Index.html', '/Data/us.json', '/data/US.json', '/Pages/pricing.html', '/pages/Pricing.html', '/404.HTML', '/Og.png'];
  const offsite = ['//example.com/', '//example.com/index.html', '///example.com/'];
  const got = await getAll([...cased, ...offsite]);
  const p = [];
  for (const [from, to] of slash) {
    const f = await follow(from);
    const page = to.split('?')[0];
    if (f.status !== 200 || f.at !== to || f.canonical !== ORIGIN + page)
      p.push(`${from}: ${[...f.hops, f.offsite ? `off the site to ${f.offsite}` : `${f.status}${f.at ? ` at ${f.at}` : ''}`].join(' → ')}, not the page at ${to}`);
  }
  for (const path of cased) {
    const r = got.get(path);
    if (r.status !== 404) p.push(`${path}: ${described(r)} — a file name in the wrong case is not a file on Vercel`);
    else if (headOf(r.body).title !== NOT_FOUND.title) p.push(`${path}: 404, but not the not-found page`);
  }
  for (const path of offsite) {
    const r = got.get(path), loc = r.headers.get('location');
    if (loc && new URL(loc, BASE).origin !== new URL(BASE).origin) p.push(`${path}: ${r.status} to ${loc} — a redirect off this site`);
  }
  judge(p, `a run of trailing slashes lands on its page, query kept (${slash.length}), a file name in the wrong case is a 404 (${cased.length}), and no redirect leaves the site (${offsite.length})`,
    'an address is not answered as Vercel answers it');
}
/* ---- end audit: verify ---- */

/* ---- audit: slim ---- */
/* 9. THE APP ONCE. Every page under pages/ and 404.html was a whole copy of
      index.html, 3.3MB with the app's script inline: 202MB deployed where
      13.5MB had been, 177MB rewritten into git by every rebuild, and the
      whole app sent as the 404 to every bot probing /wp-login.php or /.env.
      The build now writes the script and the stylesheet once each, as
      assets/app.<first 12 hex of their SHA-256>.js and .css, and each page
      loads them where index.html carries them inline. Held here as served:
      - the two files answer 200 with exactly index.html's inline bytes (and
        the name is the hash of those bytes), a year's immutable cache, their
        own content type and nosniff;
      - every page and the 404 page load exactly those two, carry no inline
        script or stylesheet, and weigh at most PAGE_LIMIT (build.mjs);
      - index.html still carries the app inline, and loads nothing else —
        the tools read the engine out of it, and its CSP hash names it;
      - a name the build does not write is a 404 and is not told to stay in
        a cache for a year, and a bot's probe is a 404 of a page's weight. */
{
  const p = [];
  const APP_FILES = [['script', APP.script, /^(text|application)\/javascript;\s*charset=utf-8$/i], ['stylesheet', APP.styles, /^text\/css;\s*charset=utf-8$/i]];
  for (const [kind, f, type] of APP_FILES) {
    /* As bytes: the text helper above folds CRLF, which would hide one. */
    const r = await fetch(`${BASE}/${f.file}`, { signal: AbortSignal.timeout(90000) }).catch(e => ({ status: 0, error: e.message, headers: new Headers() }));
    if (r.status !== 200) { p.push(`/${f.file}: ${r.status || r.error}, not 200`); continue; }
    const bytes = Buffer.from(await r.arrayBuffer());
    const want = Buffer.from(f.body, 'utf8');
    if (!bytes.equals(want)) p.push(`/${f.file}: ${bytes.length} bytes, not index.html's inline ${kind} (${want.length} bytes) byte for byte`);
    const named = createHash('sha256').update(bytes).digest('hex').slice(0, 12);
    if (!f.file.endsWith(`app.${named}.${kind === 'script' ? 'js' : 'css'}`)) p.push(`/${f.file}: its bytes hash to ${named}, which is not its name`);
    if (r.headers.get('cache-control') !== 'public, max-age=31536000, immutable') p.push(`/${f.file}: Cache-Control ${JSON.stringify(r.headers.get('cache-control'))}, not a year's immutable cache`);
    if (!type.test(r.headers.get('content-type') || '')) p.push(`/${f.file}: Content-Type ${JSON.stringify(r.headers.get('content-type'))}, not the ${kind}'s, with charset=utf-8`);
    if (r.headers.get('x-content-type-options') !== 'nosniff') p.push(`/${f.file}: no X-Content-Type-Options: nosniff`);
  }
  /* Every page, reached at every address that serves one, and the 404. */
  const pages = await getAll([...statics, '/nope-xyz', '/deep/unknown/path/for-served-check', '/wp-login.php', '/.env']);
  let largest = ['', 0];
  /* Addresses only a bot asks for. Vercel's own firewall answers some of them
     before any rewrite runs (on production, /wp-login.php is a 403 text/plain
     from the platform), which is better than our 404 page: what must hold is
     that a probe is never sent the app — a small 404 page, or a block. */
  const PROBES = ['/wp-login.php', '/.env'];
  for (const [path, r] of pages) {
    if (!r.status) { p.push(`${path}: ${described(r)}`); continue; }
    if (PROBES.includes(path) && (r.status === 403 || r.status === 404) && !/text\/html/i.test(r.headers.get('content-type') || '')) {
      if (Buffer.byteLength(r.body, 'utf8') > PAGE_LIMIT) p.push(`${path}: a ${r.status} of ${(Buffer.byteLength(r.body, 'utf8') / 1024).toFixed(0)}kB — a probe is sent too much`);
      continue;
    }
    const size = Buffer.byteLength(r.body, 'utf8');
    if (size > largest[1]) largest = [path, size];
    if (size > PAGE_LIMIT) p.push(`${path}: ${(size / 1024).toFixed(0)}kB, over the ${PAGE_LIMIT / 1024}kB a page may weigh — the app is in it again`);
    /* But the first-paint script every page carries in its head (build.mjs,
       BEFORE THE FIRST PAINT), held in group 13. */
    const inline = inlineScripts(r.body).filter(code => code !== FIRST_SCRIPT).length + (r.body.match(/<style[\s>]/g) || []).length;
    if (inline) p.push(`${path}: carries ${inline} inline <script> or <style>, which only index.html may`);
    const srcs = scriptSrcs(r.body), css = stylesheets(r.body);
    if (srcs.length !== 1 || srcs[0] !== `/${APP.script.file}`) p.push(`${path}: loads the scripts ${JSON.stringify(srcs)}, not /${APP.script.file} alone`);
    if (css.length !== 1 || css[0] !== `/${APP.styles.file}`) p.push(`${path}: loads the stylesheets ${JSON.stringify(css)}, not /${APP.styles.file} alone`);
    if (PROBES.includes(path) && r.status !== 404) p.push(`${path}: ${described(r)}, not 404 or a platform block`);
  }
  /* index.html is the app whole, as every tool that reads it expects: the
     checkout's file, since it is served nowhere (plan item 1.2). */
  const indexInline = inlineScripts(INDEX).filter(code => code !== FIRST_SCRIPT);
  if (scriptSrcs(INDEX).length || stylesheets(INDEX).length || indexInline.length !== 1 || indexInline[0] !== APP.script.body)
    p.push(`index.html: does not carry the app inline and alone (${inlineScripts(INDEX).length} inline, loads ${JSON.stringify([...scriptSrcs(INDEX), ...stylesheets(INDEX)])})`);
  /* A name the build does not write, and the folder itself. */
  const gone = await getAll(['/assets/app.000000000000.js', '/assets/app.000000000000.css', '/assets/', '/assets']);
  for (const [path, r] of gone) {
    if (path === '/assets/') { if (r.status !== 308 && r.status !== 404) p.push(`${path}: ${described(r)}`); continue; }
    if (r.status !== 404) p.push(`${path}: ${described(r)}, not 404`);
    if (/immutable/.test(r.headers.get('cache-control') || '')) p.push(`${path}: a 404 told to stay in a cache for a year (${r.headers.get('cache-control')})`);
  }
  judge(p, `the app is served once: /${APP.script.file} (${(Buffer.byteLength(APP.script.body) / 1024).toFixed(0)}kB) and /${APP.styles.file} (${(Buffer.byteLength(APP.styles.body) / 1024).toFixed(0)}kB) are index.html's inline bytes with a year's immutable cache and their content type; ${pages.size} page and 404 addresses load exactly those two, the largest ${(largest[1] / 1024).toFixed(0)}kB (${largest[0]}); index.html keeps the app inline; a stale name is an uncached 404`,
    'the app is not served once, or a page carries it again');
}
/* ---- end audit: slim ---- */

/* ---- audit1: health ---- */
/* 10. THE JOURNEYS' RESULT, AS IT IS NOW. /status reads health/journeys.json,
      which the journeys workflow rewrites after a run against the live site
      (journeys.mjs, .github/workflows/journeys.yml). Unlike data/ and
      assets/, whose names change with their bytes and are cached for a
      year, this file keeps its name and changes, so:
      - it is served 200 as JSON with Cache-Control no-cache — revalidated
        on every read, never kept as the result of a week ago;
      - the build does not stamp it: no version in the app's DATA_VERSIONS.
        (It does write it into the island pages — /status and the three
        product landing pages — and the workflow commits them with it,
        rebuilt; THE JOURNEYS' RESULT, SERVED, below);
      - it is a journeys result, or the placeholder committed before the
        first run (the page says "not run yet" for it). */
{
  const p = [];
  const r = await fetch(`${BASE}/health/journeys.json`, { signal: AbortSignal.timeout(30000) }).catch(e => ({ status: 0, error: e.message, headers: new Headers(), text: async () => '' }));
  let doc = null;
  if (r.status !== 200) p.push(`/health/journeys.json: ${r.status || r.error}, not 200 — the placeholder is committed, so there is always a file`);
  else {
    if (!/^application\/json/i.test(r.headers.get('content-type') || '')) p.push(`/health/journeys.json: Content-Type ${JSON.stringify(r.headers.get('content-type'))}, not JSON`);
    if ((r.headers.get('cache-control') || '') !== 'no-cache') p.push(`/health/journeys.json: Cache-Control ${JSON.stringify(r.headers.get('cache-control'))}, not no-cache — a reader could be shown an old result`);
    try { doc = JSON.parse(await r.text()); } catch { p.push('/health/journeys.json: not JSON'); }
    if (doc && doc.kind !== 'quantum-tradeworks-journeys') p.push(`/health/journeys.json: kind ${JSON.stringify(doc.kind)}, not a journeys result`);
  }
  const versions = /const DATA_VERSIONS = (\{[^;]*\});/.exec(APP.script.body);
  if (!versions) p.push('the app carries no DATA_VERSIONS to check');
  else if (Object.keys(JSON.parse(versions[1])).some(k => /journeys|health/.test(k))) p.push(`the build stamps a version on the journeys file (${versions[1]}), so build --check would depend on a file the workflow rewrites`);
  judge(p, `/health/journeys.json is served as JSON with no-cache and is not versioned by the build (${doc?.ranAt ? `a run of ${doc.ranAt}` : 'the placeholder: no run recorded yet'})`,
    'the journeys result is not served as it is now', 'data');
}
/* 10b. CI'S RESULTS, AS THEY ARE NOW (the daily audit of 10 Oct 2026, items
      3 and 7). health/checks.json, which the journeys workflow writes with
      the journeys' record: served 200 as JSON with no-cache, not versioned
      by the build, and a record of CI's results (checks-record.mjs
      checksProblem) — or the placeholder committed before the first. */
{
  const p = [];
  const r = await fetch(`${BASE}/health/checks.json`, { signal: AbortSignal.timeout(30000) }).catch(e => ({ status: 0, error: e.message, headers: new Headers(), text: async () => '' }));
  let doc = null;
  if (r.status !== 200) p.push(`/health/checks.json: ${r.status || r.error}, not 200 — the placeholder is committed, so there is always a file`);
  else {
    if (!/^application\/json/i.test(r.headers.get('content-type') || '')) p.push(`/health/checks.json: Content-Type ${JSON.stringify(r.headers.get('content-type'))}, not JSON`);
    if ((r.headers.get('cache-control') || '') !== 'no-cache') p.push(`/health/checks.json: Cache-Control ${JSON.stringify(r.headers.get('cache-control'))}, not no-cache — a reader could be shown an old result`);
    try { doc = JSON.parse(await r.text()); } catch { p.push('/health/checks.json: not JSON'); }
    const bad = doc && checksProblem(doc);
    if (bad) p.push(`/health/checks.json is not a record of CI's results: ${bad}`);
  }
  const versions = /const DATA_VERSIONS = (\{[^;]*\});/.exec(APP.script.body);
  if (versions && Object.keys(JSON.parse(versions[1])).some(k => /checks/.test(k))) p.push(`the build stamps a version on the checks record (${versions[1]})`);
  judge(p, `/health/checks.json is served as JSON with no-cache and is not versioned by the build (${doc?.commit ? `CI's results on ${String(doc.commit).slice(0, 7)}: ${doc.suites.filter(s => s.status === 'PASS').length} of ${doc.suites.length} suites pass` : 'the placeholder: no CI result recorded yet'})`,
    'the CI results\' record is not served as it is now', 'data');
}
/* ---- end audit1: health ---- */

/* ---- releaseB: D ---- */
/* 11. EVERY COMPANY'S OWN ADDRESS, ITS OWN HEAD (Release B, D1 and D2). The
       address a company is linked at — companyPath's /company/<ticker, or a
       Bursa listing code>-<two words of its name> — was served index.html as
       every company address was, so a preview of Apple's page was the
       homepage's, canonical and all. build.mjs now writes a page there for
       each company in the universe the page assembles (ONE HEAD PER
       COMPANY). Held here as served:
       - every company's own address answers 200 with its own title,
         description, canonical, og: and twitter: tags as build.mjs derives
         them from the router and the loader in src/js — a page left from an
         earlier build or an earlier data/us.json differs, and fails — is
         index.html in every other byte but the two app files it loads,
         carries the headers, and weighs at most PAGE_LIMIT: a page, not the
         app;
       - what each description says is true to the company, read here from
         data/us.json itself rather than from the build: every filer in it is
         named with its name and ticker, "listed in the US" and "filed with
         the SEC" with its own CIK, on exactly one page, and no other page
         says "filed"; every other company carries the page's own
         illustrative line, and a Bursa one its listing code and "listed on
         Bursa Malaysia";
       - each company address has one exact rewrite to its own page, listed
         before /company/:id, and no rewrite names a company the universe no
         longer holds;
       - every other form of a company address — a ticker, an id, a CIK, a
         registry alias, a shorter, longer or differently-cased tail, the
         report, the brief's /app/equities/… — and an unknown company are
         still the generic page, 200, where the router resolves the company
         or draws the not-found card with noindex, as it did;
       - a query string on a company's address changes nothing. */
{
  const p = [];
  const { companies } = companyPlan(ORIGIN, router);
  const got = await getAll(companies.map(co => co.path));
  let largest = ['', 0], total = 0;
  for (const co of companies) {
    const r = got.get(co.path);
    if (r.status !== 200 || !/text\/html/.test(r.type)) { p.push(`${co.path}: ${described(r)}`); continue; }
    const h = co.head;
    const want = { title: h.title, description: h.description, canonical: h.canonical, ogUrl: h.canonical, ogTitle: h.title,
      ogDescription: h.description, twitterTitle: h.title, twitterDescription: h.description, robots: h.noindex ? 'noindex' : null };
    const have = headOf(r.body);
    for (const k of Object.keys(want)) if (have[k] !== want[k]) p.push(`${co.path}: ${k} is ${JSON.stringify(have[k])}, not ${JSON.stringify(want[k])}`);
    /* A filer's page carries its committed render as well (company-prerender,
       below); an illustrative company's carries none. */
    if (skeleton(r.body, renderFileOf(co.path)) !== PAGE_SKELETON) p.push(`${co.path}: differs from index.html outside its own head, ${co.company.real ? 'its committed render, ' : ''}and the two app files it loads`);
    p.push(...headerProblems(r));
    /* The button that starts a case reads "Start an investment case" (the 21 Oct
       2026 Day-8 report, QT-D08-01): it was "Save research", which made a
       draft with defaults in it and said nothing of that. A filer's page
       carries its committed render, which holds the button; a company with a
       sample case reads "Open the sample investment case" instead. */
    if (/>Save research</.test(r.body)) p.push(`${co.path}: its committed render still offers "Save research"`);
    if (co.company.real && !/>Start an investment case</.test(r.body)) p.push(`${co.path}: its committed render does not offer "Start an investment case"`);
    const size = Buffer.byteLength(r.body, 'utf8');
    total += size;
    if (size > largest[1]) largest = [co.path, size];
    if (size > PAGE_LIMIT) p.push(`${co.path}: ${(size / 1024).toFixed(0)}kB, over the ${PAGE_LIMIT / 1024}kB a page may weigh`);
  }

  /* True to the company: the served descriptions against data/us.json. */
  const US = JSON.parse(read('data/us.json')).results || [];
  const served = companies.map(co => ({ path: co.path, d: headOf(got.get(co.path).body).description || '' }));
  const FILED = /filed with the SEC/;
  for (const f of US) {
    const says = served.filter(s => s.d.startsWith(`${f.name} (${f.id}), listed in the US. `) && FILED.test(s.d) && s.d.includes(`(CIK ${Number(f.cik)})`));
    if (says.length !== 1) p.push(`${f.id} (${f.name}, CIK ${Number(f.cik)}) is filed in data/us.json, and ${says.length} company pages say so${says.length ? `: ${says.map(s => s.path).join(', ')}` : ''}`);
  }
  const filers = served.filter(s => FILED.test(s.d));
  if (filers.length !== US.length) p.push(`${filers.length} company pages say "filed with the SEC", where data/us.json holds ${US.length} filers`);
  for (const s of served) {
    if (FILED.test(s.d)) { if (s.d.includes(router.ILLUS_TITLE) || /illustrative/i.test(s.d)) p.push(`${s.path}: says both filed and illustrative`); continue; }
    if (!s.d.includes(router.ILLUS_TITLE)) p.push(`${s.path}: neither filed with the SEC nor labelled illustrative — "${s.d.slice(0, 90)}…"`);
    const bursa = /^.+ \([A-Z0-9&.-]+, ([0-9A-Z]+)\), listed on Bursa Malaysia\. /.exec(s.d);
    if (!bursa && !/^.+ \([A-Z0-9&.-]+\), listed in the US\. /.test(s.d)) p.push(`${s.path}: does not say where it is listed, with its ticker (and on Bursa its code) — "${s.d.slice(0, 90)}…"`);
    else if (bursa && !s.path.startsWith(`/company/${bursa[1].toLowerCase()}-`)) p.push(`${s.path}: names the listing code ${bursa[1]}, which its address does not lead with`);
  }

  /* The rewrites: one per company, to its own page, before the fallback. */
  /* Not for a search index while the figures are synthetic (the owner,
     2026-10-03): an illustrative company's page says noindex, a filed one's
     does not — and none says it twice. */
  for (const co of companies) {
    const body = got.get(co.path).body;
    const n = (body.match(/<meta name="robots" content="noindex">/g) || []).length;
    const illus = (headOf(body).description || '').includes(router.ILLUS_TITLE);
    if (illus && n !== 1) p.push(`${co.path}: its figures are illustrative and it carries ${n} noindex tag(s), not one`);
    if (!illus && n) p.push(`${co.path}: its figures are filed and it asks not to be indexed`);
  }
  const rw = VERCEL.rewrites || [];
  const fallback = rw.findIndex(x => x.source === '/company/:id');
  const own = new Set(companies.map(co => co.path));
  if (fallback < 0) p.push('vercel.json has no /company/:id rewrite — every other form of a company address would be a 404');
  rw.forEach((x, i) => {
    if (!/^\/company\/[^/:]+$/.test(x.source)) return;
    if (!own.has(x.source)) p.push(`vercel.json rewrites ${x.source} to ${x.destination}, and no company in the universe has that address — a stale page`);
    else if (x.destination !== `/pages${x.source}.html`) p.push(`vercel.json rewrites ${x.source} to ${x.destination}, not its own page`);
    if (fallback > -1 && i > fallback) p.push(`vercel.json lists ${x.source} after /company/:id, which answers it first`);
  });
  for (const path of own) if (rw.filter(x => x.source === path).length !== 1) p.push(`vercel.json has ${rw.filter(x => x.source === path).length} rewrites for ${path}, not one`);

  /* Every other form of a company address, and an unknown company. */
  const OTHER = ['/company/aapl', '/company/CIK0000320193', '/company/aapl-apple', '/company/AAPL-apple-inc', '/company/aapl-apple-inc-extra',
    '/company/1155', '/company/maybank', '/company/1155.KL', '/company/1155-malayan-banking-berhad', '/company/aapl-apple-inc/report', '/company/1155-malayan-banking/report',
    '/app/equities/aapl', '/app/equities/aapl-apple-inc', '/app/equities/1155/financials', '/app/equities/brk-b-berkshire-hathaway/report', '/company/no-such-company-for-served-check'];
  const QUERY = [['/company/aapl-apple-inc?tab=valuation', '/company/aapl-apple-inc'], ['/company/1155-malayan-banking?tab=financials&real=0', '/company/1155-malayan-banking']];
  const more = await getAll([...OTHER, ...QUERY.flat()]);
  for (const path of OTHER) {
    const r = more.get(path);
    if (r.status !== 200) { p.push(`${path}: ${described(r)}, not the generic page with 200`); continue; }
    if (r.body !== read(GENERIC)) p.push(`${path}: not the generic page (${GENERIC}), but one titled "${headOf(r.body).title}"`);
    p.push(...headerProblems(r));
  }
  for (const [a, b] of QUERY) if (more.get(a).status !== 200 || more.get(a).body !== more.get(b).body) p.push(`${a}: ${described(more.get(a))}, not the page ${b} is served`);

  /* /company/AAPL-SEC, a filer's id, is a 308 to its own page since the 9 Oct
     2026 audit (deep-links, below). */
  judge(p, `every company in the universe (${companies.length}: ${filers.length} filed with the SEC, ${companies.length - filers.length} illustrative) is served 200 at its own address with its own title, description, canonical, og: and twitter: tags — each description naming the company, its ticker, where it is listed and, as data/us.json has it, whether its figures are filed with the SEC or illustrative, the illustrative ones (noindex) asking not to be indexed — is index.html in every other byte but the two app files (and a filer's page its committed render), carries the headers and weighs at most ${(largest[1] / 1024).toFixed(1)}kB (${(total / 1048576).toFixed(2)}MB in all); a filer's committed render offers "Start an investment case" and none offers "Save research"; each has one exact rewrite before /company/:id; ${OTHER.length} other forms of a company address, reports and an unknown company are the generic page, and a query string changes nothing`,
    'a company\'s own address is not served its own head, or another form of it is not the generic page');
}
/* ---- end releaseB: D ---- */

/* ---- prerender ---- */
/* 12. EVERY PAGE'S OWN CONTENT AND NAVIGATION IN ITS HTML (2026-10-03).
       Fetched with no script run, every address gave the same body: the
       header, the strapline and the footer's disclosure, with an empty
       <div id="views"> and the header's and footer's lists empty. Held here
       as served:
       - every static route whose page carries a render (prerender/, every
         page but My Workspace's) is served it in #views exactly — the
         committed render, marked data-served with the address it was drawn
         at — with its tab row exactly where it has one and the chrome it was
         drawn in on <html>; and the #views served there holds an h1 whose
         words are the page's own (its render's, and different from every
         other page's but those drawn as the same page);
       - every other page — My Workspace's, the generic page, the 404 page
         and each illustrative company's — is served with #views empty and
         no chrome (each SEC filer's own page carries its overview since
         8 Oct 2026: company-prerender, below);
       - every page's header, sidebar and footer lists are the app's own
         markup (NAV_MARKUP, as build.mjs makes it), marked as the page's
         render marked them: a link for each product with a path and each
         resource, Business Intelligence as text and never a link;
       - no page carries the search box's keys as text: they are written by
         the script that makes them work (95-boot.js), and a fetch with no
         script read them as the body text of every page. */
{
  const { routePlan, prerenderScope, readRenders, navMarkup, NAV_SLOTS } = await import('./build.mjs');
  const plan = routePlan(read('src/index.template.html'));
  const scope = prerenderScope(plan);
  const { renders, missing, edited } = readRenders(scope);
  const nav = navMarkup();
  const p = [];
  missing.forEach(m => p.push(`no render committed for ${m}`));
  edited.forEach(m => p.push(`edited: ${m}`));
  const entity = (s) => s.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const words = (html) => entity(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  /* What a render may hold (2026-10-04): no table cell is a tab stop — the
     screener's, the comparison's and the calculator's first header cells
     kept tabindex="0" from the grid's arrow keys, a stop where no key does
     anything — and what the app marks as the tab's, now (data-now) says
     only what it may say to anyone, not the render's clock or browser. */
  for (const rd of renders.values()) for (const [part, html] of [['#views', rd.views], ['tab row', rd.tabs || '']]) {
    const cells = (html.match(/<t[hdr]\b[^>]*\btabindex=/g) || []).length;
    if (cells) p.push(`${rd.render}: ${cells} table cell${cells === 1 ? '' : 's'} in its ${part} keep${cells === 1 ? 's' : ''} a tab stop`);
    for (const m of html.matchAll(/<([a-z0-9]+)\b[^>]*\bdata-now="([^"]*)"[^>]*>([\s\S]*?)<\/\1>/g)) {
      if (words(m[3]) !== entity(m[2]).trim()) { p.push(`${rd.render}: a data-now element in its ${part} says ${JSON.stringify(words(m[3]).slice(0, 60))}, not what it may say to anyone (${JSON.stringify(entity(m[2]).slice(0, 60))})`); break; }
    }
    /* And none of the words the render's own tab and clock wrote, which it
       served as the reader's: the greeting of its hour, the minute a record
       was "Prepared", a check's result and time "in this tab", a load caught
       half way, the sample data "this browser was given". */
    const text = words(html);
    for (const [what, re] of [['a greeting of the hour', /\bGood (morning|afternoon|evening)\b/], ['a record prepared at the render\'s minute', /\bPrepared \d{4}-\d{2}-\d{2} \d{2}:\d{2}/],
      ['a check timed in the render\'s tab', /<1 ms|\b\d+ ms\b/], ['a check caught half way', /Checking — \d+ of \d+ done|Waiting for the files this check reads|Reading the latest recorded run/],
      ['code said to have run in the reader\'s tab', /run in this tab when the page opened/], ['a load caught half way', /Loading the locality positions|Checking coverage —/],
      ['sample data said to be in the reader\'s browser', /This browser was given sample/]]) {
      const m = re.exec(text);
      if (m) p.push(`${rd.render}: its ${part} serves ${what}: …${text.slice(Math.max(0, m.index - 40), m.index + 60)}…`);
    }
  }
  /* The parts of a served page that are its own. */
  const parts = (html) => {
    const v = /<div id="views"( data-served="([^"]*)")?>([\s\S]*?)<\/div>\n {2}<p class="sr-only" id="liveStatus"/.exec(html);
    const t = /<div class="ptabs-host" id="productTabs"( hidden)?>([\s\S]*?)<\/div>\n {2}<div id="views"/.exec(html);
    const chrome = /^<!DOCTYPE html>\n<html lang="en"(?: data-chrome="([a-z]+)" data-served(?: data-served-reads="[^"]*")?)?>/.exec(html);
    const slots = Object.fromEntries(Object.entries(NAV_SLOTS).map(([k, [open, close]]) => {
      const i = html.indexOf(open), j = i < 0 ? -1 : html.indexOf(close, i + open.length);
      return [k, i < 0 || j < 0 ? null : html.slice(i + open.length, j)];
    }));
    return { views: v ? v[3] : null, served: v ? v[2] ?? null : null, tabs: t ? (t[1] ? null : t[2]) : undefined, chrome: chrome ? chrome[1] ?? null : undefined, slots };
  };
  const fileOf = new Map();
  for (const s of scope) fileOf.set(s.path, s.file);
  /* Every static route, by the file its rewrite names. */
  const got = await getAll(statics);
  const h1s = new Map();
  let carrying = 0, empty = 0;
  for (const path of statics) {
    const r = got.get(path);
    if (r.status !== 200) { p.push(`${path}: ${described(r)}`); continue; }
    const file = renderFileOf(path);
    const rd = renders.get(file);
    const x = parts(r.body);
    if (x.views === null) { p.push(`${path}: no <div id="views"> where the template has it`); continue; }
    if (rd) {
      carrying++;
      if (x.views !== servedViews(rd)) p.push(`${path}: #views is not ${rd.render} exactly${ISLAND_PAGES.includes(rd.file) ? ', with the recorded journeys in it' : ''}`);
      if (x.served !== rd.path) p.push(`${path}: #views is marked data-served=${JSON.stringify(x.served)}, not ${rd.path}`);
      if ((x.tabs ?? null) !== (rd.tabs ?? null)) p.push(`${path}: its tab row is ${x.tabs ? 'not' : 'missing, where it is'} ${rd.tabsFile} exactly`);
      if (x.chrome !== rd.manifest.chrome) p.push(`${path}: <html> says chrome ${JSON.stringify(x.chrome)}, where its render was drawn in the ${rd.manifest.chrome} chrome`);
      const h = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(x.views);
      const said = h ? words(h[1]) : null;
      if (!said) p.push(`${path}: its #views holds no h1`);
      else if (said !== rd.manifest.h1) p.push(`${path}: its h1 reads ${JSON.stringify(said)}, where the page's is ${JSON.stringify(rd.manifest.h1)}`);
      else { if (!h1s.has(said)) h1s.set(said, new Map()); h1s.get(said).set(router.headAt(path).canonical, path); }
      const want = nav(rd.manifest.nav, rd.manifest.chrome);
      for (const k of Object.keys(NAV_SLOTS)) if (x.slots[k] !== want[k]) p.push(`${path}: its ${k} is not NAV_MARKUP's${k === 'pubnav' || k === 'appnav' ? ', marked as its render marked it' : ''}`);
    } else {
      empty++;
      if (x.views !== '' || x.served !== null || x.tabs !== null || x.chrome !== null) p.push(`${path}: carries no render, but its #views, tab row or chrome is not the template's`);
      /* Every static route carries its render since the 9 Oct 2026 audit
         (item #7): My Workspace's were the ones left out. */
      p.push(`${path}: carries no render, where every static route's page does`);
      const want = nav();
      for (const k of Object.keys(NAV_SLOTS)) if (x.slots[k] !== want[k]) p.push(`${path}: its ${k} is not NAV_MARKUP's`);
    }
  }
  /* One page, one h1: two addresses share one only when they are one page
     — the same canonical address (research's aliases, the wheel's). By the
     view it was (2026-10-03), the screener and the value map, two pages of
     the sitemap with their own titles and canonicals, served one h1 and
     passed as "one view". */
  for (const [h, canon] of h1s) if (canon.size > 1) p.push(`the h1 ${JSON.stringify(h)} is served on ${canon.size} pages with different canonical addresses: ${[...canon.values()].join(', ')}`);
  /* The pages that are never a render's: empty, unmarked navigation. */
  /* A filer's own page carries its overview since 8 Oct 2026 (company-
     prerender, below); every other form of a company address, and an
     illustrative company's page, still carries none. */
  const others = await getAll(['/company/aapl', '/company/aapl-apple-inc/report', '/company/1155-malayan-banking', '/nope-for-served-check']);
  for (const [path, r] of others) {
    const x = parts(r.body), want = nav();
    if (x.views !== '' || x.chrome !== null) p.push(`${path}: carries a render or a chrome`);
    for (const k of Object.keys(NAV_SLOTS)) if (x.slots[k] !== want[k]) p.push(`${path}: its ${k} is not NAV_MARKUP's`);
  }
  /* Crawlable: real links, from the tables; Business Intelligence is text. */
  const sample = parts(got.get('/pricing').body).slots;
  const links = (html) => [...(html || '').matchAll(/<a\b[^>]*\bhref="([^"]*)"[^>]*>([\s\S]*?)<\/a>/g)].map(m => ({ href: m[1], text: words(m[2]) }));
  /* The sidebar's list is served on an app page; a public page serves it
     empty, and an app page the header's (plan item 3.5, servedChrome). */
  const appSample = parts(got.get('/app').body).slots;
  if (sample.appnav !== '') p.push('/pricing, a public page, serves the sidebar\x27s list, which the app draws when the reader enters the app');
  if (appSample.pubnav !== '') p.push('/app, an app page, serves the public header\x27s list');
  const pub = links(sample.pubnav), foot = links(sample.footProducts), res = links(sample.footResources), side = links(appSample.appnav);
  for (const [where, list, wantText] of [['#pubnav', pub, true], ['#footProducts', foot, true], ['#appnav', side, true]]) {
    /* Property's own links open the start, the calculator's quick model (the streamlining list of 13 Nov 2026, row 1); /property is the Scenario Lab's one address. */
    for (const [name, href] of [['Equities Research', '/research'], ['Quantum Scanner', '/app/scanner'], ['Property Intelligence', '/property/calculator']]) {
      if (!list.some(l => l.href === href && (!wantText || l.text.startsWith(name)))) p.push(`${where} has no link to ${name} (${href})`);
    }
    if (list.some(l => /Business Intelligence/.test(l.text))) p.push(`${where} links Business Intelligence, which is not built`);
  }
  /* The owner's scope direction, 1 Nov 2026 (QT-SCOPE-02): the product that is not built is in neither list, as text or as a link. */
  if (/Business Intelligence/.test(words(sample.pubnav)) || /Business Intelligence/.test(words(sample.footProducts))) p.push('Business Intelligence, which is not built, is in the header\'s or the footer\'s Products');
  /* The header's links since 30 Oct 2026 (quick-wins fix 5): Plans, Build status, About, Privacy and Terms are the footer's. */
  for (const href of ['/how-it-works', '/my/workspace', '/contact', '/corrections', '/learn/product-boundaries', '/methodology', '/data-sources', '/learn/glossary', '/learn'])
    if (!pub.some(l => l.href === href)) p.push(`#pubnav has no link to ${href}`);
  for (const href of ['/methodology', '/data-sources', '/learn/glossary', '/learn', '/corrections', '/status'])
    if (!res.some(l => l.href === href)) p.push(`#footResources has no link to ${href}`);
  /* THE HEADER'S FOUR DESTINATIONS (quick-wins fix 5, 30 Oct 2026). On every
     served page that wears the public header, its top level is exactly
     Products, Saved work, How it works and Help (and the "Open workspace"
     button beside it, outside the list); the Help panel holds exactly its
     seven links; and the footer, where Plans, Build status, About, Privacy,
     Terms and Contact are still reached, still links all six. */
  let headerPages = 0;
  {
    const topLevel = (list) => {
      const out = []; let depth = 0, from = -1;
      for (const m of list.matchAll(/<(\/?)li\b[^>]*>/g)) {
        if (!m[1]) { if (depth++ === 0) from = m.index; } else if (--depth === 0) out.push(list.slice(from, m.index + m[0].length));
      }
      return out;
    };
    const hrefsOf = (html) => [...html.matchAll(/<a\b[^>]*\bhref="([^"]*)"/g)].map(m => m[1]);
    const labelOf = (li) => words((/<button\b[\s\S]*?<\/button>/.exec(li) || /<a\b[\s\S]*?<\/a>/.exec(li) || [''])[0]);
    const HELP7 = ['/contact', '/corrections', '/learn/product-boundaries', '/methodology', '/data-sources', '/learn/glossary', '/learn'];
    const FOOT6 = ['/pricing', '/status', '/about', '/privacy', '/terms', '/contact'];
    let seen = 0;
    for (const [path, r] of [...got, ...others]) {
      const x = parts(r.body);
      if (!x.slots.pubnav) continue;
      seen++;
      const tops = topLevel(x.slots.pubnav), labels = tops.map(labelOf);
      if (labels.join(' | ') !== 'Products | Saved work | How it works | Help') p.push(`${path}: the public header's top level is ${JSON.stringify(labels)}, not Products, Saved work, How it works, Help`);
      const saved = tops[1] ? hrefsOf(tops[1]) : [];
      if (saved.join() !== '/my/workspace') p.push(`${path}: the header's Saved work links ${JSON.stringify(saved)}, not /my/workspace`);
      const help = tops[3] || '';
      if (!/<button\b[^>]*\bid="menuHelpBtn"/.test(help) || !/<div\b[^>]*\bid="menuHelp"/.test(help)) p.push(`${path}: the header's Help menu has no #menuHelpBtn and #menuHelp`);
      const got7 = hrefsOf(help);
      if ([...got7].sort().join() !== [...HELP7].sort().join()) p.push(`${path}: the Help panel links ${JSON.stringify(got7)}, not exactly ${HELP7.join(', ')}`);
      if (!/<a class="btn btn-primary pub-cta" href="\/app"[^>]*>Open<span class="pub-cta-more"> workspace<\/span><\/a>/.test(r.body)) p.push(`${path}: the "Open workspace" button is not beside the header's list`);
      const foot = /<footer class="footer">([\s\S]*?)<\/footer>/.exec(r.body)?.[1] || '';
      const fh = new Set(hrefsOf(foot));
      for (const h of FOOT6) if (!fh.has(h)) p.push(`${path}: the footer no longer links ${h}`);
    }
    if (seen < 20) p.push(`only ${seen} served pages wear the public header, where there are dozens — the header check looked at too few`);
    headerPages = seen;
  }
  /* The renders' own files are not pages for an index (2026-10-04): served
     at /prerender/…, each was a page's content as a document of its own, no
     head, no canonical, no disclosure. .vercelignore keeps the folder off
     the host (22 Dec 2026), so the address is a 404; robots.txt still
     disallows it. */
  {
    const r = await get('/prerender/pricing.html');
    const robots = (await get('/robots.txt')).body;
    if (r.status !== 404) p.push(`/prerender/pricing.html: served ${described(r)}, not 404`);
    if (!/^Disallow:\s*\/prerender\/\s*$/m.test(robots)) p.push('robots.txt does not disallow /prerender/');
  }
  /* The search's keys are not served. */
  const SEARCH_WORDS = /The down arrow moves into the results|<span class="kbd">Enter<\/span> open/;
  /* As text: index.html's inline script, which writes them, may name them. */
  for (const [path, r] of [...got, ...others]) if (SEARCH_WORDS.test(r.body.replace(/<script\b[^>]*>[\s\S]*?<\/script>/g, ''))) p.push(`${path}: carries the search box's keys as text`);
  judge(p, `(quick-wins fix 5, 30 Oct 2026) the ${headerPages} pages that wear the public header read Products, Saved work, How it works, Help, Help holds its seven links and each footer still links /pricing, /status, /about, /privacy, /terms and /contact; ${carrying} static routes are served their page's own render in #views exactly (each with its own h1 — one per canonical address — its tab row and its chrome), My Workspace's among them, and ${empty} none; the renders' own files are 404 and disallowed; every page's header, sidebar and footer lists are NAV_MARKUP's links — every product with a path and every resource a link, Business Intelligence text — marked as the page's render marked them; no page carries the search box's keys`,
    'a page is not served its own content or its navigation');
}
/* ---- end prerender ---- */
/* ---- second-track ---- */
/* 12b. EACH SEC FILER'S OWN PAGE SERVES ITS OVERVIEW (the owner's second
        track, 8 Oct 2026). A fetch of /company/aapl-apple-inc read the
        company's head and an empty #views: no heading, no figure, no source.
        Held here, as served, before any script, for every company in the
        universe — the filed set read from data/us.json itself, not from the
        build:
        - a filer's page serves #views marked data-served with its own
          address, its committed render exactly; its h1 is the company's
          name as filed; its overview's headline figures wear the Filed
          badge (D6) with the fiscal year, and at least one of them is the
          filed revenue or net income of that year as the page prints it;
          the source is named (SEC EDGAR and the CIK); and what needs a
          price says "Unavailable" with "no licensed price";
        - an illustrative company's page serves #views empty, no chrome, and
          asks not to be indexed, as before. */
{
  const p = [];
  const { companies } = companyPlan(ORIGIN, router);
  const US_FILE = JSON.parse(read('data/us.json'));
  const US = new Map((US_FILE.results || []).map(r => [r.id, r]));
  const got = await getAll(companies.map(co => co.path));
  const ent = (s) => s.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const words = (html) => ent(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  const num = (v) => new Intl.NumberFormat('en-US', { minimumFractionDigits: Math.abs(v) < 10 ? 2 : 1, maximumFractionDigits: Math.abs(v) < 10 ? 2 : 1 }).format(v);
  let filed = 0, illus = 0, figures = 0, largest = 0;
  for (const co of companies) {
    const r = got.get(co.path);
    if (r.status !== 200) { p.push(`${co.path}: ${described(r)}`); continue; }
    const body = r.body;
    const v = /<div id="views"( data-served="([^"]*)")?>([\s\S]*?)<\/div>\n {2}<p class="sr-only" id="liveStatus"/.exec(body);
    const tag = /<html\b[^>]*>/.exec(body)?.[0] || '';
    const noindex = (body.match(/<meta name="robots" content="noindex">/g) || []).length;
    if (!v) { p.push(`${co.path}: no <div id="views"> where the template has it`); continue; }
    if (!co.company.real) {
      illus++;
      if (v[3] !== '' || v[1]) p.push(`${co.path}: an illustrative company's page serves something in #views, where it is drawn by the script alone`);
      if (/data-chrome=/.test(tag)) p.push(`${co.path}: an illustrative company's page is served a chrome`);
      if (noindex !== 1) p.push(`${co.path}: an illustrative company's page carries ${noindex} noindex tags, not one`);
      continue;
    }
    filed++;
    largest = Math.max(largest, Buffer.byteLength(body));
    const f = US.get(String(co.id).replace(/-SEC$/, ''));
    if (!f) { p.push(`${co.path}: ${co.id} is not in data/us.json`); continue; }
    const views = v[3];
    if (!views) { p.push(`${co.path}: #views is served empty — no h1, no filed figure, no source before the script runs`); continue; }
    if (v[2] !== co.path) p.push(`${co.path}: #views is marked data-served=${JSON.stringify(v[2] ?? null)}, not its own address`);
    const rd = RENDERED.renders.get(renderFileOf(co.path));
    if (!rd) p.push(`${co.path}: no committed render for its page`);
    else if (views !== servedViews(rd)) p.push(`${co.path}: #views is not ${rd.render} exactly`);
    if (noindex) p.push(`${co.path}: a filed company's page asks not to be indexed`);
    const h = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(views);
    if (!h || words(h[1]) !== f.name) p.push(`${co.path}: its h1 reads ${JSON.stringify(h ? words(h[1]) : null)}, not ${JSON.stringify(f.name)} as filed`);
    const tilesAt = views.indexOf('overview-tiles');
    /* The overview's card: from its tiles to the next card. */
    const tilesEnd = tilesAt < 0 ? -1 : views.indexOf('<div class="card"', tilesAt);
    const tiles = tilesAt < 0 ? '' : views.slice(tilesAt, tilesEnd < 0 ? undefined : tilesEnd);
    const fy = f.years[f.years.length - 1];
    const badges = (tiles.match(/data-kind-badge="filed"/g) || []).length;
    if (badges < 3) p.push(`${co.path}: its overview's headline figures wear ${badges} Filed badges (D6), not one each`);
    if (!new RegExp(`\\bFY${fy}\\b`).test(words(tiles))) p.push(`${co.path}: its overview names no fiscal year FY${fy}`);
    const s = filedSeries(US_FILE, f.id);
    const want = [s.rev[s.rev.length - 1], s.ni[s.ni.length - 1]].filter(x => typeof x === 'number').map(num);
    const shown = [...tiles.matchAll(/class="stat-value[^"]*"[^>]*>([^<]*)</g)].map(m => ent(m[1]).trim());
    if (!want.some(x => shown.includes(x))) p.push(`${co.path}: its overview shows ${JSON.stringify(shown)}, and neither its filed revenue nor its net income for FY${fy} (${want.join(', ')})`);
    else figures++;
    const text = words(views);
    if (!/SEC EDGAR/.test(text) || !text.includes(`CIK ${Number(f.cik)}`)) p.push(`${co.path}: the source — SEC EDGAR and CIK ${Number(f.cik)} — is not named`);
    if (!/data-kind-badge="unavailable"/.test(views) || !/Unavailable · no licensed price/.test(text)) p.push(`${co.path}: what needs a price does not say "Unavailable · no licensed price"`);
  }
  if (!filed) p.push('no company page is a filer\'s');
  judge(p, `the ${filed} SEC filers' own pages serve their overview in #views before any script — each its committed render at its own address, its h1 the company's name as filed, its headline figures badged Filed with FY and ${figures} showing the filed revenue or net income, SEC EDGAR and the CIK named, and "Unavailable · no licensed price" where a price is needed (the largest page ${(largest / 1024).toFixed(0)}kB); the ${illus} illustrative companies' pages serve #views empty, no chrome, noindex`,
    'a filed company\'s page does not serve its overview, or an illustrative one\'s is not as before');
}
/* 12c. THE SCREENER COVERS ONE EVIDENCE CLASS BY DEFAULT (the same track).
        Served, /discover/screener holds the Coverage selector with its two
        classes, the SEC-filed one chosen, and every result row it serves is
        of that one class (its D6 badge), as many rows as its count says. */
{
  const p = [];
  const SCREEN_WORD = { filed: 'SEC-filed', illustrative: 'Illustrative' };
  const r = await get('/discover/screener');
  const v = /<div id="views"[^>]*>([\s\S]*?)<\/div>\n {2}<p class="sr-only" id="liveStatus"/.exec(r.body)?.[1] || '';
  const ent = (s) => s.replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
  const at = v.indexOf('class="scr-class"');
  if (at < 0) p.push('/discover/screener: no Coverage selector is served');
  else {
    const bar = v.slice(at, v.indexOf('class="screener-layout', at));
    /* Each choice is served as its words (prerender.mjs: a button made
       inert), the chosen one marked data-on. */
    const choices = [...bar.matchAll(/<span\b(?=[^>]*\bid="scr-class-(filed|illustrative)")([^>]*)>/g)].map(m => ({ on: /\bdata-on\b/.test(m[2]), what: SCREEN_WORD[m[1]] }));
    if (choices.length !== 2) p.push(`/discover/screener: the Coverage selector serves ${choices.length} classes, not SEC-filed and Illustrative`);
    const on = choices.filter(c => c.on).map(c => c.what);
    if (on.length !== 1 || on[0] !== 'SEC-filed') p.push(`/discover/screener: the Coverage selector serves ${JSON.stringify(on)} chosen, not SEC-filed alone`);
  }
  const body = /<tbody>([\s\S]*?)<\/tbody>/.exec(v)?.[1] || '';
  const rows = body.split('<tr').slice(1);
  const kinds = rows.map(tr => /data-kind-badge="([a-z]+)"/.exec(tr)?.[1] || null);
  const count = /(\d+) of (\d+) compan(?:y|ies) match/.exec(ent(v));
  if (!rows.length) p.push('/discover/screener: no result row is served');
  if (kinds.some(k => k === null)) p.push(`/discover/screener: ${kinds.filter(k => k === null).length} served rows carry no kind badge`);
  const classes = [...new Set(kinds.filter(Boolean))];
  if (classes.length !== 1 || classes[0] !== 'filed') p.push(`/discover/screener: the served rows are of ${JSON.stringify(classes)}, not the filed class alone`);
  if (!count || +count[1] !== rows.length) p.push(`/discover/screener: the served count reads ${count ? count[0] : 'nothing'}, and ${rows.length} rows are served`);
  judge(p, `/discover/screener is served covering one evidence class: the Coverage selector with SEC-filed chosen and Illustrative beside it, and ${rows.length} result rows (${count?.[0]}), each badged Filed`,
    'the served screener mixes the evidence classes, or serves no Coverage selector');
}
/* ---- end second-track ---- */
/* ---- screener-coverage ---- */
/* 12d. NO SERVED TEMPLATE PROMISES A PRICE ON THE FILED COMPANIES (9 Oct
        audit #8). Each template is classed from the source — its
        thresholds (SCREEN_TEMPLATES, src/js/40-views-discover.js) against
        the registry's inputs (METRICS, src/js/13-metrics.js): a threshold on
        a measure whose inputs include the price or price history needs a
        price. Served, /discover/screener covers the SEC-filed class, and
        there: every template is served with its id; none served on filters
        a price-dependent measure; every one that does is served off, with
        "Needs a price; filed companies carry none — available on the
        illustrative set" and the way to run it on the illustrative set; and
        the results' header serves no column that needs a price. */
{
  const p = [];
  const vm = await import('node:vm');
  const cut = (text, name, file) => { const i = text.indexOf(`const ${name} = [`); const e = text.indexOf('\n];', i); if (i < 0 || e < 0) throw new Error(`const ${name} = [ … ]; not found in ${file}`); return text.slice(i, e + 3); };
  const { METRICS, SCREEN_TEMPLATES } = vm.runInContext([
    cut(read('src/js/13-metrics.js'), 'METRICS', 'src/js/13-metrics.js'),
    'const METRIC_BY_K = Object.fromEntries(METRICS.map(x => [x.k, x]));',
    'const ICOV_UNTESTABLE = () => ({});',
    cut(read('src/js/40-views-discover.js'), 'SCREEN_TEMPLATES', 'src/js/40-views-discover.js'),
    '({ METRICS, SCREEN_TEMPLATES })'].join('\n'), vm.createContext({}));
  const dep = (k) => (METRICS.find(x => x.k === k)?.inputs || []).some(x => x === 'price' || x === 'history');
  const priced = (t) => { const s = { universe: 'all', sectors: [], types: [], local: {}, crit: {}, cols: [] }; t.apply(s);
    return Object.entries(s.crit).filter(([k, c]) => c && (c.min != null || c.max != null) && dep(k)).map(([k]) => k); };
  const REASON = 'Needs a price; filed companies carry none — available on the illustrative set';
  const r = await get('/discover/screener');
  const v = /<div id="views"[^>]*>([\s\S]*?)<\/div>\n {2}<p class="sr-only" id="liveStatus"/.exec(r.body)?.[1] || '';
  const text = (h) => decode(h.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
  /* Each served template: the opening tag that carries its id, to the next
     template's (or the end of the list). */
  const marks = [...v.matchAll(/<(\w+)\b[^>]*\bdata-template="([^"]+)"[^>]*>/g)];
  const served = marks.map((m, i) => {
    const body = v.slice(m.index, marks[i + 1] ? marks[i + 1].index : v.indexOf('</details>', m.index));
    return { id: m[2], off: /\bdata-off\b/.test(m[0]), why: text(/<p class="scr-tpl-why"[^>]*>([\s\S]*?)<\/p>/.exec(body)?.[1] || ''), run: /Run on the illustrative set/.test(text(body)) };
  });
  const on = [], off = [];
  for (const t of SCREEN_TEMPLATES) {
    const s = served.find(x => x.id === t.id), pr = priced(t);
    if (!s) { p.push(`${t.id}: not served with its id (data-template)`); continue; }
    (s.off ? off : on).push(t.id);
    if (pr.length && !s.off) p.push(`${t.id}: served on for the filed companies, and it filters ${pr.join(', ')}, which need a price`);
    if (pr.length && s.why !== REASON) p.push(`${t.id}: served off with ${JSON.stringify(s.why)}, not "${REASON}"`);
    if (s.off && (!s.why || !s.run)) p.push(`${t.id}: served off without its reason or the way to run it on the illustrative set`);
  }
  const thead = /<thead>([\s\S]*?)<\/thead>/.exec(v)?.[1] || '';
  const heads = [...thead.matchAll(/<th\b[^>]*>([\s\S]*?)<\/th>/g)].map(m => text(m[1]).replace(/[▲▼↕]/g, '').trim());
  const LABELS = [...METRICS.filter(x => x.screener !== false && dep(x.k)).map(x => x.label), 'Value', 'vs base-case model estimate'];
  const bad = heads.filter(h => LABELS.some(l => h === l || h.startsWith(`${l} (`)));
  if (!heads.length) p.push('/discover/screener: no results header is served');
  if (bad.length) p.push(`/discover/screener: the filed results serve ${bad.join(', ')}, which need a price`);
  judge(p, `/discover/screener serves its ${served.length} templates classed from the source: on for the filed companies ${on.join(', ')}; off, each with its reason and "Run on the illustrative set", ${off.join(', ')}; the results' header (${heads.join(' · ')}) serves no column that needs a price`,
    'a served template promises a price-based result to the filed companies, or a served off one gives no reason');
}
/* ---- end screener-coverage ---- */
/* ---- integration-final ---- */
/* 13. BEFORE THE FIRST PAINT (2026-10-04, the integration's final
       verification). A served page is a fresh visitor's, drawn in Kuala
       Lumpur; until the app's script came down — seconds, after a deploy —
       a returning reader was shown it over their own work, a reader in New
       York its ringgit, a reader who chose the dark theme its light one.
       Every page now carries one script in its head (build.mjs, FIRST_SCRIPT)
       that applies the theme kept and, where the render read what this
       reader holds otherwise, keeps the served page out of sight until the
       app draws theirs. Held here as served:
       - every address that serves a page — each static route, company pages,
         the parameter routes' page and the 404 page — carries it once, in its
         head before anything it loads, the same bytes as build.mjs's, and its
         Content-Security-Policy names its hash;
       - every page with a render says on <html> exactly what its render read
         (servedReadsOf), every other page says nothing, and what is said
         names nothing the address carries. */
{
  const p = [];
  const { renders } = readRenders(prerenderScope(routePlan(read('src/index.template.html'))));
  const hash = ` '${firstHash()}' `;
  const generic = params[0].replace(/:[A-Za-z]+/g, 'frames-check');
  const paths = [...statics, '/company/aapl-apple-inc', '/company/1155-malayan-banking', generic, '/nope-for-served-check'];
  const got = await getAll(paths);
  let said = 0;
  for (const path of paths) {
    const r = got.get(path);
    if (!r.status) { p.push(`${path}: ${described(r)}`); continue; }
    const body = r.body, at = body.indexOf(FIRST_TAG), head = body.indexOf('</head>');
    const loads = Math.min(...['<style>', '<link rel="stylesheet"'].map(t => body.indexOf(t)).filter(i => i >= 0));
    if (body.split(FIRST_TAG).length !== 2) p.push(`${path}: carries the first-paint script ${body.split(FIRST_TAG).length - 1} times, not once`);
    else if (at > head || at > loads) p.push(`${path}: its first-paint script is not in its head before what it loads`);
    if (inlineScripts(body).filter(code => code === FIRST_SCRIPT).length !== 1) p.push(`${path}: no inline script is the first-paint script byte for byte`);
    const csp = ` ${((r.headers.get('content-security-policy') || '').match(/(?:^|;)\s*script-src\s([^;]*)/) || [])[1] || ''} `;
    if (!csp.includes(hash)) p.push(`${path}: its Content-Security-Policy does not name the first-paint script's hash`);
    const tag = /<html\b[^>]*>/.exec(body)?.[0] || '';
    const reads = /\bdata-served-reads="([^"]*)"/.exec(tag)?.[1] ?? null;
    const rd = renders.get(renderFileOf(path));
    const want = rd ? servedReadsOf(rd.views, { waits: rd.manifest.state === 'filings in', drawn: rd.drawn, render: rd.render }) : null;
    if (reads !== want) p.push(`${path}: <html> says it read ${JSON.stringify(reads)}, where its render read ${JSON.stringify(want)}`);
    if (reads) {
      said++;
      const names = reads.split(' ').map(x => x.slice(0, x.indexOf(':')));
      const address = names.filter(n => n.startsWith('?') || n === 'discoverTab');
      if (address.length) p.push(`${path}: <html> names what the address carries (${address.join(', ')})`);
    }
  }
  judge(p, `${paths.length} addresses (every static route, company pages, the parameter routes' page and the 404) carry the first-paint script once in their head before what they load, the same bytes as build.mjs's, its hash in their Content-Security-Policy; the ${said} pages whose render read what a browser keeps say on <html> exactly what it read, and no other page says anything`,
    'a page does not carry the first-paint script, or says other than what its render read');
}
/* ---- end integration-final ---- */

/* ---- disclosure-guard ---- */
/* THE DISCLOSURE STAYS AS IT IS (plan item 1.5; audits B #9–#10 and C, "keep
   the bottom disclosure"). Two sentences say on every page what this is and
   is not: the strip's "Beta preview." with "Do not use figures here for
   investment decisions.", and the footer's p.footer-legal. Both were right
   on 4 Oct 2026 and nothing held them there: a template edit, a build or a
   render could shorten either, and every other check would still pass.
   Held here on what is served, before any script runs, at every address
   that serves a page — every static route, every company's own page, the
   parameter routes' page and the 404 — word for word against the text
   below, typed here rather than read from the template, so an edit to the
   template is what fails. The footer is compared as text (tags out, white
   space as one space); the strip's two sentences must stand together, the
   first in <strong>, inside #disclosureText. The script may swap the
   strip's first words for a fuller "Beta preview — …" once the filings
   load (95-boot.js); that keeps the sentence and is not what a fetch reads.

   THE FOOTER IS SHORT NOW (the owner's decision, 16 Oct 2026). Every page's
   p.footer-legal is SHORT, below — three facts, 34 words — followed by the
   link "Full terms and data limits" to /terms#full-disclosure; and the
   whole paragraph of 4 Oct 2026, LEGAL, word for word, is served at that
   link's target: the "Disclosure" card of /terms, id full-disclosure, one
   <p>. The strip is unchanged. So the paragraph is still on the site, one
   click from every page, and neither text can be shortened by an edit that
   no check reads. */
{
  const STRIP = '<strong>Beta preview.</strong> Do not use figures here for investment decisions.';
  const SHORT = 'Quantum Tradeworks is a research and analysis prototype. It does not give investment advice or execute trades. It has no licensed market prices; its financial figures are SEC-filed or illustrative, and every page labels which.';
  const LINK_TEXT = 'Full terms and data limits', LINK_HREF = '/terms#full-disclosure';
  const LEGAL = 'Quantum Tradeworks is a research and analysis prototype. It does not provide investment advice, personal recommendations, or a suitability assessment, and it does not execute trades or connect to brokerage accounts. Nothing here is an offer or inducement to buy or sell any security. Financial figures come from two different places and are labelled on every page: statements filed with the US SEC, which are audited and real, and illustrative figures for the Malaysian companies and any other company marked illustrative, which are synthetic and created for interface demonstration. No market-data licence is in place for either exchange. A filed company therefore carries no price at all, and every measure that needs one — market capitalisation, multiples, yield, difference to model estimate — reads as unavailable rather than estimated. Where a price, market capitalisation or yield does appear, it belongs to an illustrative company and is part of that synthetic dataset; it is not a quote and it is not observed from any market. Nothing here may be used for an investment decision. A production deployment would require licensed market data for both markets and, in Malaysia, written legal classification of each surface under the Capital Markets and Services Act before launch.';
  const text = (html) => html.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const p = [];
  const { companies } = companyPlan(ORIGIN, router);
  const generic = params[0].replace(/:[A-Za-z]+/g, 'disclosure-check');
  const paths = [...statics, ...companies.map(co => co.path), generic, '/nope-for-disclosure-check', '/404.html'];
  const got = await getAll(paths);
  for (const path of paths) {
    const r = got.get(path);
    if (!r.status || !/text\/html/.test(r.type || '')) { p.push(`${path}: ${described(r)}`); continue; }
    /* Since plan item 3.1 the strip is a <details>: the sentence is in its
       summary, the facts beside it (served-3a, below, holds the rest). */
    const strip = /<summary class="disclosure-in">[\s\S]*?<span id="disclosureText">([\s\S]*?)<\/span> <span id="disclosureFacts">/.exec(r.body)?.[1];
    if (strip == null) p.push(`${path}: serves no #disclosureText`);
    else if (strip.replace(/\s+/g, ' ').trim() !== STRIP) p.push(`${path}: the strip reads "${text(strip).slice(0, 120)}", not "Beta preview. Do not use figures here for investment decisions."`);
    const legal = [...r.body.matchAll(/<p class="footer-legal">([\s\S]*?)<\/p>/g)].map(m => m[1]);
    if (legal.length !== 1) p.push(`${path}: serves ${legal.length} p.footer-legal, not one`);
    else {
      /* The short text, then the link, in that order and nothing else. */
      const m = /^([\s\S]*?)<a class="footer-legal-link" href="([^"]*)">([\s\S]*?)<\/a>\s*$/.exec(legal[0]);
      if (!m) p.push(`${path}: p.footer-legal does not end in the link "${LINK_TEXT}"`);
      else {
        const short = text(m[1]);
        if (short !== SHORT) {
          const at = [...SHORT].findIndex((c, i) => short[i] !== c);
          p.push(`${path}: p.footer-legal is not the short disclosure of 16 Oct 2026 — from character ${at < 0 ? short.length : at}: "${short.slice(Math.max(0, at - 20), at + 60)}"`);
        }
        if (text(m[3]) !== LINK_TEXT) p.push(`${path}: the footer's link reads "${text(m[3])}", not "${LINK_TEXT}"`);
        if (m[2] !== LINK_HREF) p.push(`${path}: the footer's link goes to ${m[2]}, not ${LINK_HREF}`);
      }
      const words = text(legal[0].replace(/<a\b[\s\S]*?<\/a>/g, '')).split(' ').length;
      if (words > 40) p.push(`${path}: the footer's short disclosure is ${words} words, more than 40`);
    }
  }
  /* The whole paragraph, at the link's target: the Disclosure card of /terms,
     one <p>, word for word, in the card the link's fragment names. */
  {
    const t = got.get('/terms');
    const open = `<div class="card trust-card" id="${LINK_HREF.split('#')[1]}">`;
    const at0 = t && (t.body || '').indexOf(open);
    if (!t || at0 < 0) p.push(`/terms: serves no card with id ${LINK_HREF.split('#')[1]} (the footer link's target)`);
    else {
      const rest = t.body.slice(at0 + open.length), next = rest.indexOf('<div class="card trust-card"');
      const ps = [...(next < 0 ? rest : rest.slice(0, next)).matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/g)].map(m => text(m[1]));
      if (ps.length !== 1) p.push(`/terms: the full disclosure card holds ${ps.length} paragraphs, not one`);
      else if (ps[0] !== LEGAL) {
        const at = [...LEGAL].findIndex((c, i) => ps[0][i] !== c);
        p.push(`/terms: the full disclosure is not the footer text of 4 Oct 2026 — from character ${at < 0 ? ps[0].length : at}: "${ps[0].slice(Math.max(0, at - 20), at + 60)}"`);
      }
    }
  }
  judge(p, `${paths.length} addresses (every static route, every company's own page, the parameter routes' page and the 404) serve "Beta preview." with "Do not use figures here for investment decisions." and a footer of the short disclosure of 16 Oct 2026 (34 words, three facts) with the link "${LINK_TEXT}"; /terms#full-disclosure serves the whole paragraph of 4 Oct 2026 word for word`,
    'a served page shortens or drops the disclosure strip or the footer\'s short text or its link, or /terms does not serve the full paragraph word for word');
}
/* ---- end disclosure-guard ---- */

/* ---- status-served ---- */
/* A CHECK THAT RAN NOWHERE IS SERVED AS NO RESULT (N1a, the 5 Oct audit).
   /status's in-browser checks are run by the page's script in the reader's
   tab; served, each chip says "Not run". Two of them were served green
   (chip-ok) in rows marked data-status="PASS" — the render's own run's
   result, read by every fetch as a pass. On the served page no health row
   may carry PASS, FAIL or DEGRADED, and no chip that says "Not run" a
   result's colour. */
{
  const p = [];
  const r = (await getAll(['/status'])).get('/status');
  /* The in-browser rows are class="health-row"; the recorded journeys'
     (journey-row, #health-journeys) are a recorded result, served as
     recorded, and their chips never say "Not run" — THE JOURNEYS' RESULT,
     SERVED, below. */
  const rows = [...(r.body || '').matchAll(/<li\b[^>]*\bclass="health-row"[^>]*>/g)].map(m => m[0]);
  const chips = [...(r.body || '').matchAll(/<span\b[^>]*\bclass="([^"]*\bhealth-chip\b[^"]*)"[^>]*>([^<]*)<\/span>/g)].map(m => ({ cls: m[1], says: m[2].trim() }));
  if (r.status !== 200) p.push(`/status: ${described(r)}`);
  if (!rows.length || !chips.length) p.push(`/status serves ${rows.length} health rows and ${chips.length} result chips — the check has nothing to read`);
  rows.forEach((row, i) => { const st = /\bdata-status="([^"]*)"/.exec(row)?.[1]; if (/^(PASS|FAIL|DEGRADED)$/.test(st || '')) p.push(`/status: health row ${i + 1} is served data-status="${st}"`); });
  chips.forEach((c, i) => { if (/^(Not run|In browser)$/.test(c.says) && /\bchip-(ok|warn|critical|dn|up)\b/.test(c.cls)) p.push(`/status: chip ${i + 1} says "${c.says}" and is served as ${c.cls.trim()}`); });
  /* SAID FOR WHAT IT IS (the 10 Oct audit, item 3): each in-browser row's
     chip says where it runs, "In browser", not a bare "Not run"; its line
     and the summary under the list say it runs when the page loads. */
  const rowChips = [...(r.body || '').matchAll(/<li\b[^>]*\bclass="health-row"[^>]*><span\b[^>]*\bclass="[^"]*\bhealth-chip\b[^"]*"[^>]*>([^<]*)<\/span>/g)].map(m => m[1].trim());
  if (!rowChips.length || rowChips.some(s => s !== 'In browser')) p.push(`/status: the in-browser rows' chips say ${JSON.stringify([...new Set(rowChips)])}, not "In browser"`);
  const qsum = /<p class="metaline" id="health-quick-sum"[^>]*>([^<]*)<\/p>/.exec(r.body || '')?.[1];
  if (qsum !== 'Runs in your browser when the page loads.') p.push(`/status: the in-browser summary is served ${JSON.stringify(qsum)}, not "Runs in your browser when the page loads."`);
  judge(p, `/status serves its ${rows.length} in-browser check rows with no PASS, FAIL or DEGRADED status, each chip "In browser" (where it runs) and none in a result's colour, the summary "Runs in your browser when the page loads."`,
    '/status serves a check that ran nowhere as a result, or as a bare "Not run"');
}
/* ---- end status-served ---- */

/* ---- journeys-served ---- */
/* THE JOURNEYS' RESULT, SERVED (N1c–N1e, the 5 Oct audit; D16). A fetch of
   /status that ran no script read "Read from the site by this page's
   script." and an empty list: no result, no time, no commit, no run. The
   build now writes the committed record into the page (journeysServed,
   journeys.mjs), and into one line on each product landing page. Held here,
   before any script, against the record this same site serves:
   1. /status's summary states the run's UTC time and a 7-character commit,
      and its list has one li per journey with every step named and marked
      OK, FAIL or gated — both exactly journeysServed(/health/journeys.json),
      and neither the placeholder; "Complete journeys on the live site"
      comes before "Checked in your browser now";
   4. the summary links the record's own Actions run (the workflow's run
      history only for a record that names none);
   6. /property, /research and /app/scanner each serve their journey's line,
      equal to the record, with a title saying what a journey proves, and
      the Scanner's says its evaluate step is gated when the record does.
   Against the live site (BASE is the template's origin, or --live), also:
   the record names its run (4); the run is under 24 hours old (2); the
   latest Production deployment GitHub lists is the recorded commit, or
   differs from it only in the record and the island pages (3); Property
   passes and the Scanner's evaluate step is gated (6). Item 5 is
   status-served, above; item 7 is journeys.mjs --self-test. */
{
  const p = [];
  const LIVE = BASE === ORIGIN || argv.includes('--live');
  const REPO = 'georgewong1014-pixel/quantum-tradeworks';
  const words = (html) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  const rec = await fetch(`${BASE}/health/journeys.json?fetch=${Date.now()}`, { signal: AbortSignal.timeout(30000) }).then(r => r.json()).catch(e => ({ unreadable: e.message }));
  const bad = resultProblem(rec);
  if (bad) p.push(`/health/journeys.json is not a result (${bad}) — nothing to hold the pages to`);
  const want = journeysServed(rec);
  if (!want.recorded) p.push('/health/journeys.json records no run, so no page can serve one');
  const got = await getAll(['/status', '/property', '/research', '/app/scanner']);
  const status = got.get('/status').body || '';
  const sum = /<p class="metaline" id="health-journeys-sum"[^>]*>([\s\S]*?)<\/p>/.exec(status)?.[1];
  const list = /<ul id="health-journeys"[^>]*>([\s\S]*?)<\/ul>/.exec(status)?.[1];
  const sumRecord = (sum || '').replace(/<span class="journeys-myt">[\s\S]*?<\/span>/, '');
  if (sum == null) p.push('/status serves no #health-journeys-sum');
  else {
    if (/Read from the site by this page/.test(words(sumRecord))) p.push(`/status serves the placeholder in #health-journeys-sum: "${words(sumRecord)}"`);
    if (!/^Last recorded run \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} UTC on [0-9a-f]{7}: \d+ of \d+ pass\b/.test(words(sumRecord))) p.push(`/status's summary states no UTC run time and 7-character commit: "${words(sumRecord).slice(0, 120)}"`);
    if (want.recorded && sumRecord !== want.sum) p.push(`/status's summary is not the record's: served "${words(sumRecord).slice(0, 110)}", the record "${words(want.sum).slice(0, 110)}"`);
    if (rec.ranAt && !/<span class="journeys-myt"> · \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} MYT<\/span>/.test(sum)) p.push('/status does not serve the run time in MYT');
    const link = /<a class="journeys-log" href="([^"]*)">/.exec(sum)?.[1] || null;
    if (rec.run && link !== rec.run) p.push(`/status links ${link || 'no run'}, not the recorded run ${rec.run}`);
    if (LIVE && !(link && RUN_URL.test(link))) p.push(`/status links ${link || 'nothing'}, not an Actions run (…/actions/runs/<id>) — the record names no run`);
  }
  if (list == null) p.push('/status serves no #health-journeys');
  else if (want.recorded) {
    if (list !== want.list) p.push('/status\'s #health-journeys is not the record\'s list');
    const rows = [...list.matchAll(/<li class="journey-row" id="journey-[a-z0-9-]+" data-status="(PASS|DEGRADED|FAIL)">([\s\S]*?)<\/div><\/li>/g)];
    if (rows.length !== (rec.journeys || []).length) p.push(`/status serves ${rows.length} journey rows for the record's ${(rec.journeys || []).length} journeys`);
    rows.forEach((m, i) => {
      const j = rec.journeys[i] || {};
      const steps = [...m[2].matchAll(/<li data-mark="(ok|fail|gated)"><span class="journey-mark">(OK|FAIL|gated)<\/span> ([^<]*)/g)];
      const recSteps = Array.isArray(j.steps) ? j.steps : [];
      if (steps.length !== recSteps.length) p.push(`/status: ${j.id} serves ${steps.length} steps marked OK, FAIL or gated, of the record's ${recSteps.length}`);
      steps.forEach((s, k) => { if (recSteps[k] && words(s[3]) !== recSteps[k].name) p.push(`/status: ${j.id}'s step ${k + 1} reads "${words(s[3])}", the record's "${recSteps[k].name}"`); });
      /* QTW-01 (22 Nov 2026): a journey whose customer step was gated is not
         a completed customer journey. Served as "Checks passed" (or its
         degraded state) beside "Customer submission unavailable", never as
         "Pass" alone, and not counted among the journeys that pass. */
      const custGated = j.status !== 'FAIL' && recSteps.some(s => /^Customer completion\b/.test(String(s.name)) && s.gated);
      const chips = [...m[2].matchAll(/<span class="chip health-chip [^"]*">([^<]*)<\/span>/g)].map(x => x[1]);
      if (custGated && (chips[0] === 'Pass' || !chips.includes('Customer submission unavailable'))) p.push(`/status: ${j.id}'s customer step was not walked, but it is served as ${JSON.stringify(chips)}, not "Checks passed" beside "Customer submission unavailable"`);
      if (!custGated && chips.includes('Customer submission unavailable')) p.push(`/status: ${j.id} is served "Customer submission unavailable", but its record walked the customer step`);
    });
    const checksOnly = (rec.journeys || []).filter(j => j.status === 'PASS' && (j.steps || []).some(s => /^Customer completion\b/.test(String(s.name)) && s.gated)).length;
    if (sum != null && checksOnly && !words(sum).includes(`${checksOnly} checks only (customer submission unavailable)`)) p.push(`/status's summary counts ${checksOnly} journey(s) whose customer step was not walked among those that pass: "${words(sum).slice(0, 120)}"`);
  }
  const jAt = status.indexOf('>Complete journeys on the live site</h3>'), bAt = status.indexOf('>Checked in your browser now</h3>');
  if (jAt < 0 || bAt < 0 || jAt > bAt) p.push('/status: "Complete journeys on the live site" is not served above "Checked in your browser now"');
  /* The journey line left the product pages (the owner, 18 Oct 2026: the
     public copy cleanup — verification detail belongs on /status, which
     keeps every journey, step and result). None of the three serves one. */
  for (const path of ['/property', '/research', '/app/scanner']) {
    if (/<p class="journey-line"/.test(got.get(path)?.body || '')) p.push(`${path} still serves a journey line; it lives on /status only`);
  }
  const scan = (rec.journeys || []).find(j => j.id === 'scanner');
  const gated = (scan?.steps || []).some(s => s.gated && /^Evaluate/.test(s.name));
  if (LIVE) {
    const age = Date.now() - Date.parse(rec.ranAt);
    if (!(age < 24 * 3600000)) p.push(`the recorded run of ${rec.ranAt} is ${Math.round(age / 3600000)} hours old — over 24`);
    if (!gated) p.push('the record does not gate the Scanner\'s evaluate step on the live site, where no prices ship');
    const prop = (rec.journeys || []).find(j => j.id === 'property');
    if (prop?.status !== 'PASS') p.push(`the property journey is ${prop?.status || 'not recorded'}, not PASS`);
    const gh = (u) => fetch(`https://api.github.com/repos/${REPO}/${u}`, { headers: { accept: 'application/vnd.github+json', 'user-agent': 'served-check' }, signal: AbortSignal.timeout(30000) }).then(r => r.json());
    try {
      const dep = (await gh('deployments?environment=Production&per_page=1'))?.[0]?.sha;
      if (!dep) p.push('GitHub lists no Production deployment');
      else if (dep !== rec.commit) {
        const files = ((await gh(`compare/${rec.commit}...${dep}`))?.files || []).map(f => f.filename);
        /* The bot's record commit carries both records since 10 Oct 2026
           (health/checks.json beside health/journeys.json) — neither changes
           the app the journeys ran on. */
        const other = files.filter(f => f !== 'health/journeys.json' && f !== 'health/checks.json' && !ISLAND_PAGES.includes(f));
        if (!files.length || other.length) p.push(`the latest Production deployment ${dep.slice(0, 7)} is not the recorded commit ${String(rec.commit).slice(0, 7)}, and differs from it in ${other.length ? other.slice(0, 5).join(', ') : 'nothing GitHub lists'}`);
      }
    } catch (e) { p.push(`GitHub's deployments and compare APIs could not be read (${e.message})`); }
  }
  judge(p, `the recorded journeys are served before any script runs, with the run's MYT time: /status's summary (${want.recorded ? words(want.sum).slice(0, 72) + '…' : 'none'}) and ${(rec.journeys || []).length} journey rows with every step OK, FAIL or gated, exactly the record this site serves, above the in-browser checks; and the journey line on /property, /research and /app/scanner, equal to it${gated ? ', the Scanner\'s evaluate step gated' : ''}${LIVE ? '; the live record names its run, is under 24 hours old and is the latest Production deployment\'s commit or differs from it only in the record and the island pages' : ''}`,
    'the recorded journeys are not served as recorded');
}
/* ---- end journeys-served ---- */

/* ---- checks-served ---- */
/* EACH KIND OF CHECK ON ITS OWN (the daily audit of 10 Oct 2026, items 3 and
   7). /status serves, before any script runs:
   - #health-kinds: Journeys, Numbers, Data, and Layout & served pages, one
     row each — its status, its counts, the commit and time it ran on, and a
     link to its Actions run (or the workflow's run history where the record
     names none) — exactly checksServed(the served records), so the counts
     are generated from the results, not typed; a CI kind is Pass only when
     every one of its suites passed on the commit the site serves, and a
     suite with no result for it reads "Not run for <commit>";
   - #health-ci, beside the in-browser checks: what CI found on that commit
     for Numbers and Data — so a reader with no script reads a result, not a
     bare "Not run";
   - the calls-to-action journey's count, reconciled with its own steps: "N
     calls to action pressed (N + 1 steps: the page opened, then each
     call)", N + 1 the steps it lists. */
{
  const p = [];
  const words = (html) => html.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  const getJson = (f) => fetch(`${BASE}/health/${f}?fetch=${Date.now()}`, { signal: AbortSignal.timeout(30000) }).then(r => r.json()).catch(() => null);
  const [jrec, crec] = [await getJson('journeys.json'), await getJson('checks.json')];
  /* The build this checkout's pages load, which /status names (QT-D19-03). */
  const want = checksServed(crec, jrec, CHECK_SUITES, APP.script.file.replace(/^assets\//, ''));
  const status = (await getAll(['/status'])).get('/status').body || '';
  const kinds = /<ul id="health-kinds"[^>]*>([\s\S]*?)<\/ul>/.exec(status)?.[1];
  const ci = /<p class="metaline" id="health-ci"[^>]*>([\s\S]*?)<\/p>/.exec(status)?.[1];
  const said = [];
  if (kinds == null) p.push('/status serves no #health-kinds');
  else {
    if (kinds !== want.kinds) p.push(`/status's #health-kinds is not the records': served "${words(kinds).slice(0, 120)}", the records "${words(want.kinds).slice(0, 120)}"`);
    const rows = [...kinds.matchAll(/<li class="kind-row" id="kind-([a-z]+)" data-status="(PASS|FAIL|DEGRADED|NOT-RUN|PENDING)"><span class="chip health-chip[^"]*">([^<]*)<\/span><p class="kind-name">([^<]*)<span[^>]*>[^<]*<\/span><\/p><div class="kind-body"><p class="caption">([\s\S]*?)<\/p>([\s\S]*?)<\/div><\/li>/g)];
    const ids = rows.map(m => m[1]);
    if (ids.join() !== 'journeys,numbers,data,layout') p.push(`/status serves the kinds ${JSON.stringify(ids)}, not Journeys, Numbers, Data, Layout & served pages in that order`);
    const SHA = want.commit;
    for (const [, id, st, chip, name, line, items] of rows) {
      const text = words(line);
      const runLink = /<a class="journeys-log" href="([^"]*)">/.exec(line)?.[1] || '';
      if (!/^https:\/\/github\.com\/georgewong1014-pixel\/quantum-tradeworks\/actions\/(runs\/\d+|workflows\/(journeys|checks)\.yml)$/.test(runLink)) p.push(`${name}: links ${runLink || 'nothing'}, not its Actions run or run history`);
      if (st === 'PASS' && chip !== 'Pass') p.push(`${name}: data-status PASS with the chip "${chip}"`);
      if (st === 'NOT-RUN' && (chip !== 'Not run' || /chip-(ok|warn|critical)/.test(kinds.slice(kinds.indexOf(`id="kind-${id}"`), kinds.indexOf(`id="kind-${id}"`) + 120)))) p.push(`${name}: not run, and its chip says "${chip}" or carries a result's colour`);
      if (id === 'journeys') {
        if (st !== 'NOT-RUN' && !/^\d+ of \d+ journeys pass\b.* · the live site, \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} UTC · [0-9a-f]{7} · run log$/.test(text)) p.push(`Journeys: "${text.slice(0, 120)}" states no count, UTC time and 7-character commit`);
        said.push(`Journeys ${st}`);
        continue;
      }
      const suites = [...items.matchAll(/<li data-mark="(ok|fail|notrun|pending)"><span class="kind-mark">(PASS|FAIL|Not run|Pending)<\/span> ([^<]*)/g)];
      const mine = CHECK_SUITES.filter(s => s.kind === id);
      if (suites.length !== mine.length) p.push(`${name}: ${suites.length} suites listed, of its ${mine.length}`);
      const pass = suites.filter(s => s[2] === 'PASS').length;
      if (st === 'PASS' && pass !== mine.length) p.push(`${name}: Pass with ${pass} of ${mine.length} suites passing — a suite not run or failed is never a pass`);
      if (st === 'PASS' && !new RegExp(`^${mine.length} of ${mine.length} suites pass( · [\\d,]+ of [\\d,]+ checks)? · CI on ${SHA}, \\d{1,2} [A-Z][a-z]{2} \\d{4}, \\d{2}:\\d{2} UTC · run log$`).test(text)) p.push(`${name}: "${text.slice(0, 120)}" — not its counts, CI's commit ${SHA} and its time`);
      if (st === 'NOT-RUN' && !(SHA ? text.startsWith(`Not run for ${SHA}: `) || /^Not run for this build \(app\.[0-9a-f]{12}\.js\)\. The last recorded result is an earlier build’s /.test(text) : text.startsWith('Not run'))) p.push(`${name}: not run, and it does not say "Not run for ${SHA}": "${text.slice(0, 100)}"`);
      /* Still running in CI when recorded (the 13 Oct 2026 audit, #2): Pending
         for the commit, in the warning colour, every suite Pending — never a
         pass. */
      if (st === 'PENDING') {
        const at = kinds.indexOf(`id="kind-${id}"`);
        if (chip !== 'Pending' || !/chip-warn/.test(kinds.slice(at, at + 120)) || !text.startsWith(`Pending for ${SHA}: `) || suites.some(x => x[2] !== 'Pending'))
          p.push(`${name}: pending, and it does not say "Pending for ${SHA}" in the warning colour with every suite Pending: "${text.slice(0, 100)}"`);
      }
      if (suites.some(s => s[2] === 'Not run') && st === 'PASS') p.push(`${name}: a suite not run, under Pass`);
      said.push(`${words(name)} ${st === 'NOT-RUN' ? `not run for ${SHA}` : st === 'PENDING' ? `pending for ${SHA}` : `${st} (${pass}/${mine.length} suites)`}`);
    }
    if (status.indexOf('id="health-kinds"') > status.indexOf('>Complete journeys on the live site</h3>')) p.push('/status: the four kinds are not served above the journeys');
  }
  /* QT-D19-03: /status says whether the CI results are for the build serving
     it, from the page's own script and the record's `app` — three wordings,
     never "for the build serving this page" where the record names another
     or none. A suite's label is not touched by it (the rows above). */
  {
    const pageApp = /<script src="\/assets\/(app\.[0-9a-f]{12}\.js)" defer>/.exec(status)?.[1] || null;
    const li = /^<li class="kind-build caption" id="health-build" data-build="(same|earlier|unknown)">([^<]*)<\/li>/.exec(kinds || '');
    const recorded = !!crec && Array.isArray(crec.suites) && /^[0-9a-f]{7,40}$/.test(String(crec.commit || ''));
    const ran = crec && /^app\.[0-9a-f]{12}\.js$/.test(String(crec.app || '')) ? crec.app : null;
    if (!pageApp) p.push('/status loads no hashed app file, so which build serves it cannot be said');
    else if (!recorded) { if (li) p.push('/status names a build for results that are not recorded'); }
    else if (!li) p.push('/status does not say whether the CI results are for the build serving it');
    else {
      const how = !ran ? 'unknown' : ran === pageApp ? 'same' : 'earlier', text = words(li[2]);
      const wantText = how === 'unknown' ? 'It is not known which build these results ran on: the record does not name one.'
        : how === 'same' ? `These results are for the build serving this page (${pageApp}).`
        : `These results are for an earlier build (${ran}, CI on ${String(crec.commit).slice(0, 7)}); this build’s checks are not recorded yet.`;
      if (li[1] !== how || !text.startsWith(wantText) || !text.includes(pageApp)) p.push(`/status's build line is "${li[1]}: ${text}", where the page loads ${pageApp} and the record's app is ${ran || 'not named'} — want ${how}: "${wantText}"`);
      /* QT-D23-01: an earlier build's results answer for none of this one's
         kinds, and the opening card says this build's are not run yet. */
      if (how === 'earlier' && Object.values(want.status).some(s => s !== 'NOT RUN')) p.push(`/status shows a result for this build (${pageApp}) from an earlier build's record (${ran}): ${JSON.stringify(want.status)}`);
    }
  }
  {
    const glance = /<p class="metaline status-build-glance" id="health-glance-build"[^>]*>([\s\S]*?)<\/p>/.exec(status)?.[1];
    if (glance == null) p.push('/status serves no #health-glance-build on its opening card');
    else {
      if (glance !== want.glance) p.push(`/status's #health-glance-build is not the records': served "${words(glance).slice(0, 120)}", the records "${words(want.glance).slice(0, 120)}"`);
      const at = status.indexOf('id="health-glance-build"');
      if (!(status.indexOf('id="status-glance"') < at && at < status.indexOf('id="health-journeys-sum"'))) p.push('/status: #health-glance-build is not on the opening card, above the last run');
    }
  }
  if (ci == null) p.push('/status serves no #health-ci beside the in-browser checks');
  else {
    if (ci !== want.ci) p.push(`/status's #health-ci is not the records': "${words(ci).slice(0, 120)}"`);
    if (!/^Runs in your browser when the page loads — results for this commit from CI: Numbers (PASS|FAIL|not run for [0-9a-f]{7})\b.* · Data (PASS|FAIL|not run for [0-9a-f]{7})\b/.test(words(ci))
      && !/^Runs in your browser when the page loads — results for this build from CI: not run yet; the last recorded are an earlier build’s \(app\.[0-9a-f]{12}\.js\) · details$/.test(words(ci))) p.push(`#health-ci does not read "Runs in your browser when the page loads — results for this commit from CI: Numbers … · Data …": "${words(ci).slice(0, 140)}"`);
    const at = status.indexOf('id="health-ci"'), b = status.indexOf('>Checked in your browser now</h3>'), q = status.indexOf('id="health-quick"');
    if (!(b > -1 && b < at && at < q)) p.push('/status: #health-ci is not served under "Checked in your browser now", above the in-browser checks');
    if (want.status.numbers !== 'PASS' && /Numbers PASS/.test(words(ci))) p.push(`#health-ci says Numbers PASS where the record does not: "${words(ci).slice(0, 120)}"`);
  }
  /* The calls to action: the count is its steps'. */
  const cta = /<li class="journey-row" id="journey-ctas" data-status="(PASS|DEGRADED|FAIL)">([\s\S]*?)<\/div><\/li>/.exec(status);
  if (!cta) p.push('/status lists no calls-to-action journey');
  else if (cta[1] !== 'FAIL') {
    const steps = (cta[2].match(/<li data-mark="/g) || []).length;
    const m = /(\d+) calls to action pressed \((\d+) steps: the page opened, then each call\)/.exec(words(cta[2]));
    if (!m) p.push(`the calls-to-action journey does not say "N calls to action pressed (N + 1 steps: the page opened, then each call)": "${words(cta[2]).slice(0, 120)}"`);
    else if (+m[2] !== steps || +m[1] !== steps - 1) p.push(`the calls-to-action journey says ${m[1]} calls and ${m[2]} steps, and lists ${steps} steps`);
    else said.push(`calls to action ${m[1]} of ${m[2]} steps`);
  }
  judge(p, `/status serves each kind of check on its own, as the records say and counted from them: ${said.join(' · ')}; CI's results beside the in-browser checks; the calls-to-action count reconciled with its steps`,
    '/status does not serve the four kinds, CI\'s line or the calls to action as the records say');
}
/* ---- end checks-served ---- */

/* ---- live-proof ---- */
/* EACH LIVE BADGE BESIDE ITS JOURNEY'S LAST RESULT, SERVED (D15, the
   owner's decision of 6 Oct 2026; plan item 2.6). An outcome step in a
   production journey proves a Live badge; a landing does not. Held here,
   before any script, on /status against the registry (every 'live' row of
   PRODUCTS and TOOLS in src/js/35-ui.js, and its proof) and the record this
   same site serves:
   1. every Live badge whose row names its journey and outcome step is
      listed in #health-proofs, in the registry's order, as Live, with its
      name, the journey's name (journeys.mjs, JOURNEY_NAMES) and the step,
      and its last result exactly journeysServed(record).proof(journey,
      step);
   2. every Live badge whose row says it is not yet proven (proof: null) is
      listed in #health-unproven, as Live, and nothing else is;
   3. the two headings count them out of every Live badge. */
{
  const p = [];
  const J = await import('./journeys.mjs');
  const vm = await import('node:vm');
  const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').trim();
  const cutArray = (text, name) => { const i = text.indexOf(`const ${name} = [`); const e = text.indexOf('\n];', i); if (i < 0 || e < 0) throw new Error(`const ${name} = [ … ]; not found in src/js/35-ui.js`); return text.slice(i, e + 3); };
  const UI = read('src/js/35-ui.js');
  const { PRODUCTS, TOOLS } = vm.runInContext([cutArray(UI, 'PRODUCTS'), cutArray(UI, 'TOOLS'), '({ PRODUCTS, TOOLS })'].join('\n'), vm.createContext({}));
  const rows = [
    ...PRODUCTS.filter(x => x.status === 'live').map(x => ({ key: `product:${x.id}`, name: x.name, of: 'Product', proof: x.proof })),
    ...TOOLS.filter(x => x.status === 'live').map(x => ({ key: `tool:${x.id}`, name: x.label, of: x.product ? PRODUCTS.find(q => q.id === x.product)?.name || x.product : 'My workspace', proof: x.proof })),
  ];
  const proven = rows.filter(r => r.proof), unproven = rows.filter(r => !r.proof);
  const rec = await fetch(`${BASE}/health/journeys.json?fetch=${Date.now()}`, { signal: AbortSignal.timeout(30000) }).then(r => r.json()).catch(e => ({ unreadable: e.message }));
  const want = journeysServed(rec);
  if (typeof want.proof !== 'function') p.push('journeysServed (journeys.mjs) draws no Live badge\'s result (proof)');
  if (!J.JOURNEY_NAMES) p.push('journeys.mjs names no journeys (JOURNEY_NAMES)');
  const status = (await getAll(['/status'])).get('/status').body || '';
  const listOf = (id) => new RegExp(`<ul id="${id}"[^>]*>([\\s\\S]*?)</ul>`).exec(status)?.[1];
  const items = (html) => [...(html || '').matchAll(/<li class="proof-row" data-proof-row="([^"]+)">([\s\S]*?)<\/li>/g)].map(m => ({ key: m[1], html: m[2] }));
  const BADGE = /^<span class="status-badge status-live">Available<\/span><p class="proof-name">/;
  const head = (re) => (status.match(re) || [])[1] || null;
  const proofs = listOf('health-proofs'), rest = listOf('health-unproven');
  if (proofs == null) p.push('/status serves no list of the Live badges and the journeys that prove them (#health-proofs)');
  else {
    const got = items(proofs);
    if (got.map(x => x.key).join() !== proven.map(r => r.key).join()) p.push(`/status lists ${got.map(x => x.key).join(', ') || 'no badge'} as proven, where the registry's proven Live rows are ${proven.map(r => r.key).join(', ')}`);
    for (const r of proven) {
      const li = got.find(x => x.key === r.key);
      if (!li) continue;
      const w = words(li.html);
      if (!BADGE.test(li.html)) p.push(`/status: ${r.key} is not served as Available`);
      if (!w.includes(`${r.name} · ${r.of}`)) p.push(`/status: ${r.key} does not read "${r.name} · ${r.of}": "${w.slice(0, 90)}"`);
      const jn = J.JOURNEY_NAMES?.[r.proof.journey];
      if (!jn || !w.includes(`Journey “${jn}”, outcome step “${r.proof.step}”.`)) p.push(`/status: ${r.key} does not name its journey "${jn || r.proof.journey}" and outcome step "${r.proof.step}"`);
      const slot = /<span class="proof-result" data-proof-journey="([^"]*)" data-proof-step="([^"]*)" data-now="">([\s\S]*?)<\/span><\/p>/.exec(li.html);
      if (!slot) { p.push(`/status: ${r.key} serves no last result`); continue; }
      if (slot[1] !== r.proof.journey || words(slot[2]) !== r.proof.step) p.push(`/status: ${r.key}'s result is for ${slot[1]} "${words(slot[2])}", not ${r.proof.journey} "${r.proof.step}"`);
      if (typeof want.proof === 'function' && slot[3] !== want.proof(r.proof.journey, r.proof.step)) p.push(`/status: ${r.key}'s last result is not the record's: served "${words(slot[3]).slice(0, 90)}", the record "${words(want.proof(r.proof.journey, r.proof.step)).slice(0, 90)}"`);
    }
  }
  if (rest == null) p.push('/status serves no list of the Live tools not yet proven by a journey (#health-unproven)');
  else {
    const got = items(rest);
    if (got.map(x => x.key).join() !== unproven.map(r => r.key).join()) p.push(`/status lists ${got.map(x => x.key).join(', ') || 'nothing'} as not yet proven, where the registry's are ${unproven.map(r => r.key).join(', ') || 'none'}`);
    for (const r of unproven) {
      const li = got.find(x => x.key === r.key);
      if (li && (!BADGE.test(li.html) || words(li.html) !== `Available ${r.name} · ${r.of}`)) p.push(`/status: ${r.key} is not served as "Available ${r.name} · ${r.of}": "${words(li.html).slice(0, 90)}"`);
    }
  }
  const hp = head(/>(Proven by an outcome step — \d+ of \d+)<\/h4>/), hu = head(/>(Available, and not yet proven by a journey — \d+ of \d+)<\/h4>/);
  /* Under the recorded journeys it reads, above the checks run in the
     reader's tab (which fill in after the page is drawn). */
  const at = (s) => status.indexOf(s);
  if (!(at('id="health-journeys"') < at('id="health-proofs"') && at('id="health-unproven"') < at('>Checked in your browser now</h3>'))) p.push('/status does not serve the Live badges between the recorded journeys and "Checked in your browser now"');
  if (hp !== `Proven by an outcome step — ${proven.length} of ${rows.length}`) p.push(`/status heads the proven badges "${hp || 'nothing'}", not "Proven by an outcome step — ${proven.length} of ${rows.length}"`);
  if (hu !== `Available, and not yet proven by a journey — ${unproven.length} of ${rows.length}`) p.push(`/status heads the unproven badges "${hu || 'nothing'}", not "Available, and not yet proven by a journey — ${unproven.length} of ${rows.length}"`);
  judge(p, `/status serves every Live badge beside what proves it (D15): ${proven.length} of ${rows.length} beside their journey's outcome step and its last recorded result, exactly the record's (${proven.map(r => r.name).join(', ')}); ${unproven.length} listed as not yet proven by a journey (${unproven.map(r => r.name).join(', ')})`,
    '/status does not serve each Live badge beside what proves it');
}
/* ---- end live-proof ---- */

/* ---- n2d-property-split ---- */
/* PROPERTY ON TWO LINES (N2d, the 5 Oct audit; the owner's decision D17).
   "Live" beside Property read as live market data. /status says what the
   badge rests on, on two lines, before any script:
   1. "Model: Live — property journey <result> · <date, time UTC> · <sha> ·
      details": the property journeys' last recorded results, exactly
      journeysServed(record).model of the record this same site serves;
   2. "Market data: Data Gated — no licensed transactions or listings; the
      sample projects are synthetic", the Data Gated label the register's
      own (FEATURE_STATUS). */
{
  const p = [];
  const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').trim();
  const rec = await fetch(`${BASE}/health/journeys.json?fetch=${Date.now()}`, { signal: AbortSignal.timeout(30000) }).then(r => r.json()).catch(e => ({ unreadable: e.message }));
  const want = journeysServed(rec);
  const status = (await getAll(['/status'])).get('/status').body || '';
  const sec = /<section class="card status-property" id="status-property"[^>]*>([\s\S]*?)<\/section>/.exec(status)?.[1];
  const row = (k) => new RegExp(`<div class="status-split-row" data-split="${k}">([\\s\\S]*?)</div>`).exec(sec || '')?.[1];
  const said = {};
  if (sec == null) p.push('/status serves no Property section (#status-property) saying what its Live badge rests on');
  else {
    const model = row('model'), market = row('market');
    if (model == null) p.push('/status: the Property section serves no "Model:" line');
    else {
      said.model = words(model);
      const slot = /<span class="status-model-result" data-now="">([\s\S]*?)<\/span><\/dd>/.exec(model)?.[1];
      if (!/^<dt>Model:<\/dt><dd><span class="status-badge status-live">Available<\/span> — /.test(model)) p.push(`/status: the model line does not read "Model: Available — …": "${said.model.slice(0, 80)}"`);
      if (slot == null) p.push('/status: the model line serves no recorded result (.status-model-result)');
      else {
        if (typeof want.model !== 'string') p.push('journeysServed (journeys.mjs) draws no model line');
        else if (slot !== want.model) p.push(`/status: the model line is not the record's: served "${words(slot).slice(0, 100)}", the record "${words(want.model).slice(0, 100)}"`);
        if (want.recorded && !/^property journey (PASS|DEGRADED|FAIL)\b.* · \d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} UTC · [0-9a-f]{7} · details$/.test(words(slot))) p.push(`/status: the model line does not name the property journey's result, its UTC time and a 7-character commit: "${words(slot).slice(0, 120)}"`);
        if (want.recorded && !/href="#journey-property"/.test(slot)) p.push('/status: the model line links no property journey on the page');
      }
    }
    if (market == null) p.push('/status: the Property section serves no "Market data:" line');
    else {
      said.market = words(market);
      if (!/^<dt>Market data:<\/dt><dd><span class="chip status-gated"[^>]*>Data Gated<\/span> — /.test(market)) p.push(`/status: the market data line is not marked Data Gated: "${said.market.slice(0, 80)}"`);
      if (said.market !== 'Market data: Data Gated — no licensed transactions or listings; the sample projects are synthetic') p.push(`/status: the market data line reads "${said.market}"`);
    }
    if (!(status.indexOf('id="status-property"') < status.indexOf('id="health-h"'))) p.push('/status: the Property section is not served above "Does each tool work?"');
  }
  judge(p, `/status serves Property on two lines (N2d): "${said.model || '—'}" — the record's property journeys, their time and commit — and "${said.market || '—'}"`,
    '/status does not serve Property\'s model and market data on two lines');
}
/* ---- end n2d-property-split ---- */

/* ---- property-investing ---- */
/* /property-investing, THE PROPERTY LANDING FOR SEARCH (the owner's
   decision of 7 Oct 2026), as a fetch that runs no script reads it:
   1. served 200 with its own h1 in #views, its own title, description,
      canonical (itself) and og: tags, and listed in the served sitemap;
   2. one primary call to action (.btn-primary) in #views, to /property —
      the Scenario Lab — and the calculator beside it as a lower one;
   3. the disclosures in sight: not advice, not an official property
      valuation, a registered valuer's, "Sample deal — not a real listing"
      under each of its two figures with the Illustrative badge, no
      licensed transactions or listings, no building-level figures;
   4. no marketing claim: none of the banned words (best, guaranteed,
      recommend, top pick, winner, outperform, accurate, proven, trusted,
      testimonial, risk-free, #1), no paid call to action (Upgrade, Pro,
      Buy now, Sign up, Subscribe), no request to anywhere but this site
      (no tracking) and no form;
   5. light: well under the 200kB a page may weigh (at most 120kB);
   6. linked from the footer on every page (one sample: /, /pricing). */
{
  const p = [];
  const PATH = '/property-investing';
  const words = (html) => html.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, ' ').trim();
  const got = await getAll([PATH, '/sitemap.xml', '/', '/pricing']);
  const r = got.get(PATH);
  const said = { bytes: Buffer.byteLength(r.body || '', 'utf8') };
  if (r.status !== 200) p.push(`${PATH}: ${described(r)}`);
  else {
    const head = headOf(r.body), want = expectHead(PATH);
    if (head.canonical !== `${ORIGIN}${PATH}`) p.push(`${PATH}: its canonical is ${head.canonical}, not ${ORIGIN}${PATH}`);
    for (const k of ['title', 'description', 'ogUrl', 'ogTitle', 'ogDescription']) if (head[k] !== want[k]) p.push(`${PATH}: its ${k} is ${JSON.stringify(head[k])}, not the router's ${JSON.stringify(want[k])}`);
    if (head.robots) p.push(`${PATH}: it asks not to be indexed (${head.robots})`);
    if (!/[Ss]arawak/.test(head.description || '') || !/not a valuation, not advice/i.test(head.description || '')) p.push(`${PATH}: its meta description does not say Sarawak and "not a valuation, not advice": ${JSON.stringify(head.description)}`);
    const at = r.body.indexOf('<div id="views"'), end = r.body.indexOf('<div class="disclosure"', at);
    const views = at < 0 ? '' : r.body.slice(at, end < 0 ? undefined : end);
    const text = words(views);
    said.h1 = words(/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(views)?.[1] || '');
    if ((views.match(/<h1\b/g) || []).length !== 1 || said.h1 !== 'Work out a Sarawak property before you buy') p.push(`${PATH}: #views serves ${(views.match(/<h1\b/g) || []).length} h1, "${said.h1}" — not its own one`);
    const primary = [...views.matchAll(/<a\b[^>]*class="[^"]*\bbtn-primary\b[^"]*"[^>]*>/g)].map(m => /href="([^"]*)"/.exec(m[0])?.[1]);
    said.primary = primary;
    if (primary.length !== 1 || primary[0] !== '/property/calculator') p.push(`${PATH}: ${primary.length} primary call(s) to action (${primary.join(', ') || 'none'}), not one to /property/calculator`);
    if (!/<a\b[^>]*href="\/property"[^>]*>Or compare scenarios in the Lab/.test(views)) p.push(`${PATH}: no secondary call to action to /property`);
    if (/<(form|input type="(email|text|tel)")\b/.test(views)) p.push(`${PATH}: #views serves a form or a text field — this page collects nothing`);
    for (const [re, what] of [[/not advice/, '"not advice"'], [/not an official property valuation/, '"not an official property valuation"'], [/registered valuer/, 'that a registered valuer values a property'],
      [/No licensed transactions or listings ship here/, 'that no licensed transactions or listings ship'], [/the sample projects are synthetic/, 'that the sample projects are synthetic'],
      [/Nothing is shown or estimated building by building/, 'that no building-level figure is shown'], [/Nothing is recommended or ranked/, 'that nothing is recommended or ranked']])
      if (!re.test(text)) p.push(`${PATH}: does not say ${what}`);
    const sample = (text.match(/Illustrative Sample deal — not a real listing/g) || []).length;
    said.sample = sample;
    if (sample !== 2) p.push(`${PATH}: "Sample deal — not a real listing" with its Illustrative badge under ${sample} figures, not both`);
    /* The cost stack adds up, and to the Lab figure's cash required. */
    const total = Number(/class="pi-stack-total num" data-v="(\d+)"/.exec(views)?.[1]);
    const segs = [...views.matchAll(/<rect class="pi-seg pi-k-[a-z]+" x="([\d.]+)" y="0" width="([\d.]+)" height="10" data-v="(\d+)"/g)];
    const labCash = Number(/data-figure="safeCashRequired" data-v="([\d.]+)"/.exec(views)?.[1]);
    said.stack = `${segs.length} parts of RM${total.toLocaleString('en')}`;
    if (!segs.length || !Number.isFinite(total)) p.push(`${PATH}: serves no cost stack`);
    else {
      const sum = segs.reduce((t, m) => t + Number(m[3]), 0);
      if (Math.abs(sum - total) > segs.length) p.push(`${PATH}: the cost stack's parts add to ${sum}, not its total ${total}`);
      if (!(Math.abs(labCash - total) < 1)) p.push(`${PATH}: the cost stack's total ${total} is not the Lab figure's cash required ${labCash}`);
      if (segs.some(m => !/^\d+(\.\d{1,4})?$/.test(m[1]) || !/^\d+(\.\d{1,4})?$/.test(m[2]))) p.push(`${PATH}: a cost stack position is not rounded to 1e-4`);
    }
    if (!/class="ls-disclosure pi-disclosure"/.test(views)) p.push(`${PATH}: the disclosure is not served in sight beside the call to action (.ls-disclosure)`);
    const BANNED = /\b(best|guarantee[ds]?|recommended|we recommend|top picks?|winners?|outperform\w*|accurate|accuracy|proven|trusted|testimonials?|risk[- ]free|no\. ?1|number one)\b|#1\b/gi;
    const claims = [...text.matchAll(BANNED)].map(m => text.slice(Math.max(0, m.index - 30), m.index + 40)).filter(c => !/\b(no|not|nothing|never)\b[^.]*$/i.test(c.slice(0, 30)));
    if (claims.length) p.push(`${PATH}: a marketing claim: ${claims.map(c => `…${c}…`).join(' | ')}`);
    const paid = text.match(/\b(Upgrade|Property Pro|Buy now|Sign up|Sign in|Subscribe|Get started for)\b/);
    if (paid) p.push(`${PATH}: a paid or account call to action: "${paid[0]}"`);
    const off = [...r.body.matchAll(/\b(?:src|href|action)="(https?:)?\/\/([^/"]+)/g)].map(m => m[2]).filter(h => !ORIGIN.includes(h) && !/^(fonts\.(googleapis|gstatic)\.com)$/.test(h));
    const offScripts = [...r.body.matchAll(/<script\b[^>]*\bsrc="([^"]*)"/g)].map(m => m[1]).filter(s => !/^\/assets\/app\.[0-9a-f]+\.js$/.test(s));
    if (offScripts.length) p.push(`${PATH}: loads a script other than the app's: ${offScripts.join(', ')}`);
    const viewsOff = [...views.matchAll(/\b(?:src|href|action)="(https?:)?\/\/([^/"]+)/g)].map(m => m[2]);
    if (viewsOff.length) p.push(`${PATH}: #views reaches off the site (${[...new Set(viewsOff)].join(', ')}) — nothing here is measured or sent`);
    said.off = [...new Set(off)];
    if (said.bytes > 120 * 1024) p.push(`${PATH}: ${said.bytes.toLocaleString('en')} bytes, over the 120kB this page is held to (the limit for any page is 200kB)`);
  }
  const sm = got.get('/sitemap.xml')?.body || '';
  if (!sm.includes(`<loc>${ORIGIN}${PATH}</loc>`)) p.push(`the served sitemap does not list ${ORIGIN}${PATH}`);
  for (const at of ['/', '/pricing']) {
    const foot = /<ul id="footResources"[^>]*>([\s\S]*?)<\/ul>/.exec(got.get(at)?.body || '')?.[1] || '';
    if (!/<a href="\/property-investing"[^>]*>Property investing in Sarawak<\/a>/.test(foot)) p.push(`${at}: the footer's Resources does not link ${PATH}`);
  }
  judge(p, `${PATH} is served its own page (${(said.bytes || 0).toLocaleString('en')} bytes): h1 "${said.h1 || '—'}", its own description, canonical and og: tags, in the sitemap; one primary call to action (${(said.primary || []).join(', ')}) and the calculator beside it; the cost stack ${said.stack || '—'}, the Lab figure's cash required; not advice, not an official valuation, "Sample deal — not a real listing" under ${said.sample ?? 0} figures, no licensed data, no building-level figure; no banned word, paid call to action, form or off-site request; linked from the footer`,
    `${PATH} is not served as the property landing it must be`);
}
/* ---- end property-investing ---- */

/* ---- robots-noindex ---- */
/* FETCHABLE, AND OUT OF SEARCH (plan item 1.1; the owner's decision D2 of
   5 Oct 2026). robots.txt said Disallow: /app$ and Disallow: /app/scanner,
   so a fetcher that follows it — an assistant, an auditor's tool — could not
   read the Scanner's dashboard or the setup builder at all, though each
   serves a fresh visitor's page, and a search engine that may not fetch a
   page never reads a noindex on it. Held here as served, not as vercel.json
   says (the headers checks above hold that):
   - the served robots.txt, read as RFC 9309 reads it (robotsAllows,
     build.mjs) for "*" and for two named crawlers that have no group of
     their own, allows /app, /app/scanner, the setup builder and an alert,
     and has no Disallow line for /app or /app/scanner; /admin/, /prerender/
     and /my/ stay disallowed;
   - every response at /app and at /app/scanner and under it — a GET with a
     query string, a HEAD as `curl -sI` sends, a parameter route's address —
     carries X-Robots-Tag: noindex; a product page under /app
     (/app/equities), a page in the sitemap and the site root do not;
   - /app/scanner, fetched, is the Scanner's dashboard: its h1 reads
     "Scanner dashboard". */
{
  const { robotsAllows } = await import('./build.mjs');
  const p = [];
  const robots = (await getAll(['/robots.txt'])).get('/robots.txt');
  if (robots.status !== 200) p.push(`/robots.txt: ${described(robots)}`);
  const FETCHABLE = ['/app', '/app/scanner', '/app/scanner/setups/new', '/app/scanner/setups', '/app/scanner/alerts/a00000000'];
  const KEPT_OUT = ['/admin/scanner', '/prerender/pricing.html', '/my/workspace'];
  for (const agent of ['*', 'ClaudeBot', 'Googlebot']) {
    for (const path of FETCHABLE) { const r = robotsAllows(robots.body, path, agent); if (!r.allowed) p.push(`robots.txt disallows ${path} to ${agent} (${r.rule}), read as RFC 9309 reads it`); }
    for (const path of KEPT_OUT) { const r = robotsAllows(robots.body, path, agent); if (r.allowed) p.push(`robots.txt allows ${path} to ${agent}, which stays disallowed`); }
  }
  const lines = [...robots.body.matchAll(/^\s*Disallow\s*:\s*(\S*)/gmi)].map(m => m[1]);
  for (const d of lines) if (/^\/app(\$|\/scanner)?(\/.*|\$)?$/.test(d) && !/^\/app\/(watchlists|workspace)/.test(d)) p.push(`robots.txt still says Disallow: ${d}`);
  const NOINDEX = ['/app', '/app?tab=served-check', '/app/scanner', '/app/scanner/setups/new', '/app/scanner/setups/served-check/edit', '/app/scanner/alerts/a00000000', '/app/scanner/settings'];
  const INDEXABLE = ['/', '/app/equities', '/pricing', '/research', '/status'];
  const got = await getAll([...NOINDEX, ...INDEXABLE]);
  for (const path of NOINDEX) {
    const r = got.get(path), tag = r.headers.get('x-robots-tag');
    if (r.status !== 200) p.push(`${path}: ${described(r)}`);
    if (!/^\s*noindex\s*$/i.test(tag || '')) p.push(`${path}: X-Robots-Tag is ${tag === null ? 'absent' : JSON.stringify(tag)}, not noindex`);
  }
  for (const path of ['/app/scanner', '/app/scanner/setups/new']) {
    const h = await fetch(BASE + path, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(30000) }).catch(e => ({ status: 0, error: e.message, headers: new Headers() }));
    if (h.status !== 200 || !/^\s*noindex\s*$/i.test(h.headers.get('x-robots-tag') || '')) p.push(`HEAD ${path}: ${h.status || h.error}, X-Robots-Tag ${JSON.stringify(h.headers.get('x-robots-tag'))}, not 200 with noindex`);
  }
  for (const path of INDEXABLE) {
    const tag = got.get(path).headers.get('x-robots-tag');
    if (tag !== null) p.push(`${path}: served X-Robots-Tag ${JSON.stringify(tag)} — a page for an index`);
  }
  const words = (html) => html.replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  const h1 = /<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(got.get('/app/scanner').body || '');
  if (!h1 || words(h1[1]) !== 'Scanner dashboard') p.push(`/app/scanner: its served h1 reads ${JSON.stringify(h1 ? words(h1[1]) : null)}, not "Scanner dashboard"`);
  judge(p, `robots.txt, read as RFC 9309 reads it, lets a fetcher read /app, /app/scanner and the setup builder (/app/scanner/setups/new) and still disallows /admin/, /prerender/ and /my/; ${NOINDEX.length} addresses at /app and /app/scanner (a query, a parameter route, a HEAD too) are served X-Robots-Tag: noindex and ${INDEXABLE.length} pages for an index are not; /app/scanner serves its h1 "Scanner dashboard"`,
    '/app or /app/scanner cannot be fetched by a crawler that follows robots.txt, or is not served noindex');
}
/* ---- end robots-noindex ---- */

/* ---- home-served ---- */
/* THE SITE ROOT, SERVED LIKE EVERY OTHER PAGE (plan item 1.2; the owner's
   decision D2 of 5 Oct 2026). / was index.html: 3.8MB with the app inline,
   its h1 at byte 309,867, so a fetcher that keeps the first 32–256kB read the
   head and nothing of the page. Held here as a fetcher reads it, by bytes:
   - / answers 200 with fewer than 204,800 bytes, by the body and by the
     Content-Length a HEAD with no compression is given (`curl -sI`);
   - its first 32kB hold `<script src="/assets/app.` and `<div id="views"`;
   - its first 64kB, as text, hold its h1 (the render's, from the manifest);
   - /index.html is a 308 to /, and followed it lands on that page. */
{
  const p = [];
  const LIMIT = 204800;
  const r = await fetch(`${BASE}/`, { headers: { 'accept-encoding': 'identity' }, signal: AbortSignal.timeout(90000) }).catch(e => ({ status: 0, error: e.message }));
  const bytes = r.status ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0);
  if (r.status !== 200) p.push(`/: ${r.status || r.error}, not 200`);
  if (bytes.length >= LIMIT) p.push(`/: ${bytes.length.toLocaleString('en')} bytes, not under ${LIMIT.toLocaleString('en')}`);
  const head = await fetch(`${BASE}/`, { method: 'HEAD', headers: { 'accept-encoding': 'identity' }, signal: AbortSignal.timeout(30000) }).catch(e => ({ status: 0, error: e.message, headers: new Headers() }));
  const length = head.headers.get('content-length');
  if (length !== null && !(Number(length) < LIMIT)) p.push(`HEAD /: Content-Length ${length}, not under ${LIMIT.toLocaleString('en')}`);
  const first = bytes.subarray(0, HOME_HEAD_BYTES).toString('utf8');
  for (const tag of ['<script src="/assets/app.', '<div id="views"']) {
    const at = bytes.indexOf(tag);
    if (!first.includes(tag)) p.push(`/: ${tag} is ${at < 0 ? 'not in the page' : `at byte ${at.toLocaleString('en')}`}, not within the first ${HOME_HEAD_BYTES / 1024}kB`);
  }
  const h1 = RENDERED.renders.get('index.html')?.manifest.h1;
  if (!h1) p.push('no render of / is committed, so there is no h1 to look for');
  else if (!pageText(bytes.subarray(0, HOME_TEXT_BYTES).toString('utf8')).includes(h1)) p.push(`/: its first ${HOME_TEXT_BYTES / 1024}kB, as text, do not hold its h1 "${h1}" (the h1 is at byte ${bytes.indexOf('<h1').toLocaleString('en')})`);
  const idx = await fetch(`${BASE}/index.html`, { signal: AbortSignal.timeout(90000) }).catch(e => ({ status: 0, error: e.message, url: '' }));
  const landed = idx.status ? await idx.text() : '';
  if (idx.status !== 200 || new URL(idx.url || BASE).pathname !== '/' || landed.split('\r\n').join('\n') !== HOME_PAGE) p.push(`/index.html, followed: ${idx.status || idx.error} at ${idx.url ? new URL(idx.url).pathname : '?'}, not the home page at /`);
  judge(p, `/ is ${bytes.length.toLocaleString('en')} bytes (under ${LIMIT.toLocaleString('en')}${length !== null ? `; Content-Length ${length}` : ''}), with <script src="/assets/app. at byte ${bytes.indexOf('<script src="/assets/app.').toLocaleString('en')} and <div id="views" at ${bytes.indexOf('<div id="views"').toLocaleString('en')} (within ${HOME_HEAD_BYTES / 1024}kB) and its h1 "${h1}" within the first ${HOME_TEXT_BYTES / 1024}kB as text; /index.html lands on it`,
    '/ is not a light page that says what it is early');
}
/* ---- end home-served ---- */

/* ---- readiness-served ---- */
/* WHAT PROPERTY SAYS IT IS, SERVED (the 5 Oct audit, N2b, N2c and N4a).
   - /property/lab: the Scenario Lab is Beta (TOOLS), and TOOL_FLAGGED marks
     no tab Beta, so its only visible state was its product's "Live". A
     status badge reading Beta sits beside its h1, outside it, and not as
     screen-reader text or a title.
   - /property/calculator: every one of the ten seeded inputs — not the four
     evidence drivers only — has the illustrative-default tag in its row.
     Since QT-003 (14 Oct 2026) the page is served in the Quick model,
     which shows seven of them — the price, the deposit, the rate, the
     tenure, the rent, the vacancy and the maintenance — and each it serves
     carries the tag; the full model's other three (the built-up area, the
     capital growth and the holding period) are held tagged where the full
     model is drawn (model-test, qt-quick-full).
   - /status: no capability named a "map" at /property/calculator — what
     exists is a diagram of 8 locality points per town on /property/areas,
     with no basemap, and its row says so. */
{
  const p = [];
  const got = await getAll(['/property', '/property/calculator', '/status']);
  const lab = got.get('/property').body || '';
  /* ONE ADDRESS FOR THE SCENARIO LAB (the streamlining list of 13 Nov 2026,
     row 1): /property/lab is answered with a redirect to /property, its query
     kept, and serves no page of its own. */
  for (const q of ['', '?by=risk']) {
    const r = await get('/property/lab' + q);
    const to = r.headers.get('location') || '';
    let at = to; try { const u = new URL(to, BASE); at = u.pathname + u.search; } catch {}
    if (![307, 308].includes(r.status) || at !== '/property' + q) p.push(`/property/lab${q} answers ${r.status}${to ? ` to ${to}` : ''}, not a redirect to /property${q}`);
  }
  const hd = /<div class="page-hd-title">\s*<h1>([^<]*)<\/h1>\s*<span class="status-badge status-beta"[^>]*>([^<]*)<\/span>\s*<\/div>/.exec(lab);
  if (!hd) p.push('/property/lab: no status badge beside its h1 — its only visible state is the product\'s');
  else if (hd[1].trim() !== 'Scenario Lab' || hd[2].trim() !== 'Beta') p.push(`/property/lab: the heading reads "${hd[1]}" beside "${hd[2]}", not "Scenario Lab" beside "Beta"`);
  /* B3 (30 Oct 2026): the eight lines "Illustrative default — not yours, and
     not from any market" became one sentence over the boxes and a "Default"
     tag beside each box still at its default, the box's description. */
  const TAG = 'Illustrative default — not yours, and not from any market';
  const SEEDED = ['price', 'rent', 'maintenance', 'ratePct', 'vacancyPct', 'downPct', 'tenureYears'];
  const FULL_ONLY = ['sqft', 'apprecPct', 'holdYears'];
  const calc = got.get('/property/calculator').body || '';
  const fullServed = FULL_ONLY.filter(k => calc.includes(`id="d-${k}"`));
  if (fullServed.length) p.push(`/property/calculator: serves ${fullServed.join(', ')} — boxes of the full model, which is not the page served (QT-003)`);
  const untagged = SEEDED.filter(k => {
    const at = calc.indexOf(`id="d-${k}"`);
    if (at < 0) return true;
    const tag = new RegExp(`<span[^>]*id="d-${k}-own"[^>]*>Default</span>`).exec(calc.slice(at, calc.indexOf('</div>', at)));
    /* The served box is an inert span, which carries no description: the drawn box's aria-describedby is held by model-test C-REFINE. */
    return !tag || /class="[^"]*sr-only|hidden/.test(tag[0]);
  });
  if (calc.includes(TAG)) p.push(`/property/calculator: still serves "${TAG}" — the Quick model says it once, over the boxes, and tags each box "Default"`);
  if (calc.split('Fields marked Default hold the tool’s illustrative figures, not yours and not from any market.').length !== 2) p.push('/property/calculator: the sentence over the boxes, "Fields marked Default hold the tool’s illustrative figures…", is not served exactly once');
  if (untagged.length) p.push(`/property/calculator: ${SEEDED.length - untagged.length} of the ${SEEDED.length} seeded inputs carry a "Default" tag in their row; ${untagged.join(', ')} do not`);
  const status = got.get('/status').body || '';
  if (/Property map and area observations/.test(status)) p.push('/status: still lists "Property map and area observations"');
  const row = /<tr>(?:(?!<\/tr>)[\s\S])*Locality diagram and area observations(?:(?!<\/tr>)[\s\S])*<\/tr>/.exec(status)?.[0] || '';
  if (!row) p.push('/status: no "Locality diagram and area observations" row');
  else {
    if (!row.includes('<a href="/property/areas">/property/areas</a>')) p.push('/status: the locality diagram\'s row does not give /property/areas as where it is');
    if (!/no basemap/.test(row) || !/8 locality points per town/.test(row)) p.push(`/status: the locality diagram's row does not say "8 locality points per town" and "no basemap": ${row.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').slice(0, 200)}`);
  }
  judge(p, `/property/lab serves "Beta" beside its h1 "Scenario Lab"; /property/calculator, served in the Quick model, serves the "Default" tag in the row of each of the ${SEEDED.length} seeded inputs it shows (the full model's other ${FULL_ONLY.length}: model-test qt-quick-full); /status lists the "Locality diagram and area observations" at /property/areas, 8 locality points per town with no basemap, and no property map`,
    'a Property page serves its readiness other than as it is');
}
/* ---- end readiness-served ---- */

/* ---- els-served ---- */
/* THE OPTIONAL ELS LINKS, SERVED (the owner's Day 18 instructions, 31 Oct
   2026; briefs/README-els-referral.md). The panel itself is the full
   model's, drawn by script (model-test els-brief holds its words, its link
   to https://els.alumax.pro/contact and that its brief names no figure of the
   deal). What is served is the two text links to it, each once and each
   carrying nothing of the deal:
   - /property/calculator, served in the Quick model: one link,
     "Need design or renovation planning? Copy a brief for ELS" (Day 19, QT-D19-02; the 1 Nov 2026 change: it says what it does and where it leads; originally "… ? ELS",
     it keeps "ELS" so the reader knows where it leads), to
     /property/calculator#els-plan — no query, and no address outside the app;
   - /property/lab: the same, in the Keep card (after "How saving works");
   - nowhere else: not the homepage, the Equities pages or the Scanner, and
     no page serves the ELS address, the brief box or the requirements box
     (they are drawn on the full model only, and nothing of the brief is
     served as text a crawler or a preview could read). */
{
  const p = [];
  const WORDS = 'Need design or renovation planning? Copy a brief for ELS';
  const PATHS = ['/property/calculator', '/property'];
  const got = await getAll([...PATHS, '/', '/app/scanner', '/research']);
  const anchors = (html) => [...html.matchAll(/<a\b([^>]*)>([^<]*)<\/a>/g)].filter(m => m[2].trim() === WORDS).map(m => m[1]);
  for (const path of PATHS) {
    const r = got.get(path);
    const html = r?.body || '';
    const a = anchors(html);
    if (a.length !== 1) p.push(`${path}: "${WORDS}" is served ${a.length} times, not once`);
    else {
      const href = /\bhref="([^"]*)"/.exec(a[0])?.[1];
      if (href !== '/property/calculator#els-plan') p.push(`${path}: the link goes to ${JSON.stringify(href)}, not /property/calculator#els-plan`);
      if (/\btarget=|\brel=/.test(a[0])) p.push(`${path}: the in-app link opens a new tab or names a rel`);
    }
    if (/els\.alumax\.pro/.test(html)) p.push(`${path}: serves the ELS address — it is the full model's panel's, drawn, not served`);
    if (/id="els-(brief|requirements|plan)"/.test(html)) p.push(`${path}: serves the brief or requirements box (they are drawn, on the full model)`);
  }
  for (const path of ['/', '/app/scanner', '/research']) {
    const r = got.get(path);
    if (r?.status !== 200) continue;
    const html = r.body || '';
    if (html.includes(WORDS) || /els-plan|els\.alumax\.pro/.test(html)) p.push(`${path}: carries the ELS action — it is for the calculator and the Scenario Lab only`);
  }
  judge(p, `the optional ELS action is served as one text link, "${WORDS}", on /property/calculator (the Quick model), /property/lab and /property, each to /property/calculator#els-plan with no query and no other address, and on no other page checked (the homepage, the Scanner, Equities); no page serves the ELS address or the brief and requirements boxes`,
    'the optional ELS links are not served as they should be');
}
/* ---- end els-served ---- */

/* ---- n3-property-landing ---- */
/* /PROPERTY OPENS THE SCENARIO LAB, AND THE CALCULATOR'S TOP IS DRAWERS
   (N3, the 5 Oct audit; the owner's decision D18). /property served the
   calculator: about 730 words before its first field, 571 of them prose in
   20 blocks of eight words or more — a Start here panel, the methodology,
   the blockers, a Summary table, notes and two section contracts — and the
   cash and the monthly position three times. Now, read as a fetch reads it
   (what is visible: not under [hidden], aria-hidden, .sr-only, an <svg> or
   a closed <details> but its <summary>):
   - /property: at most 290 words in <main> before the first form control
     (an input, select or textarea, or a served control made inert as a
     field, a slider or a choice), at most 228 of them in blocks of eight
     words or more;
   - before that control, in this order: the identity line, naming the
     property or "Sample deal", then four tiles labelled Purchase price,
     Cash required, Monthly position and Net yield, each with a kind tag;
   - "Sample figures are illustrative, not market evidence. Results are
     calculations, not an official valuation or investment recommendation."
     (Day 18, QT-D18-01, 31 Oct 2026; it was "Results are calculated from
     your inputs and labelled assumptions. They are not a property valuation
     or investment recommendation.") visible before it (the tiles now Purchase
     price, Cash required, Monthly position, Net yield), and "Not an official property valuation" (the
     registered valuer's line) whole inside the closed "Why this is not a
     valuation" (the Day-15 review, QT-D15-02, 28 Oct 2026: it was visible,
     in a longer paragraph); and no line under the sample's name (the Day-8
     report's QT-D08-02, "Illustrative scenario: …", went on 31 Oct 2026:
     the chip's line says it);
   - /property/calculator: the methodology ("The score and the grade are
     not the same claim"), the pillar table and the list of blockers inside
     closed <details>, with the worst blocker in sight on one line, and the
     cash to complete and the monthly position stated once above the
     sections. Since QT-003 (14 Oct 2026) the page is served in the Quick
     model: none of the methodology, the pillar table or a blocker list is
     served outside a closed <details>, the worst blocker is in sight on
     its line, and the cash required and the monthly position are each
     said once; the full model, drawn, is held to the rest (model-test,
     qt-quick-full).
   THE TWO QUESTIONS (the property decision layer, P1, 8 Oct 2026) are the
   page's first controls, between the identity line and the tiles: "the
   first form control" above is the first one after them ([data-pq]), and
   the p1-questions check below holds them to being first. */
{
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
  const BLOCK = new Set(['p', 'div', 'li', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'section', 'header', 'footer', 'nav', 'table', 'thead', 'tbody', 'tr', 'td', 'th',
    'caption', 'dl', 'dt', 'dd', 'details', 'summary', 'form', 'fieldset', 'legend', 'figure', 'figcaption', 'article', 'aside', 'main', 'br', 'hr', 'blockquote', 'pre',
    'label', 'button', 'select', 'textarea', 'input']);
  const ent = (s) => s.replace(/&nbsp;/g, ' ').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const attr = (tag, k) => { const m = new RegExp(`\\s${k}(?:="([^"]*)"|='([^']*)'|(?=[\\s>/]))`, 'i').exec(tag); return m ? (m[1] ?? m[2] ?? '') : null; };
  /* One pass over <main>: each tag and each run of text with whether it is
     visible there and whether a closed <details> holds it; the visible words
     in blocks (a block-level tag ends one); and the first form control. */
  const scan = (html) => {
    const from = html.search(/<main\b/), to = html.indexOf('</main>', from);
    const body = from < 0 ? '' : html.slice(from, to < 0 ? undefined : to);
    const stack = [], blocks = [], tags = [], runs = [];
    let cur = [], control = null, qControl = null;
    const visible = () => stack.every(f => !f.skip && !(f.closed && !f.inSummary));
    const inClosed = () => stack.some(f => f.closed && !f.inSummary);
    const flush = () => { const w = cur.join(' ').split(/\s+/).filter(t => /[\p{L}\p{N}]/u.test(t)); if (w.length) blocks.push(w); cur = []; };
    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g;
    let m;
    while ((m = re.exec(body))) {
      if (m[4] != null) { const s = ent(m[4]); runs.push({ at: m.index, s, visible: visible(), closed: inClosed() }); if (visible()) cur.push(s); continue; }
      if (!m[2]) continue;
      const close = m[1] === '/', tag = m[2].toLowerCase(), raw = m[0];
      if (BLOCK.has(tag)) flush();
      if (close) {
        for (let i = stack.length - 1; i >= 0; i--) if (stack[i].tag === tag) { if (tag === 'summary' && stack[i - 1]?.closed) stack[i - 1].inSummary = false; stack.length = i; break; }
        continue;
      }
      if (tag === 'script' || tag === 'style' || tag === 'template') { const e = body.indexOf(`</${tag}`, re.lastIndex); re.lastIndex = e < 0 ? body.length : e; continue; }
      const inert = attr(raw, 'data-inert'), type = (attr(raw, 'type') || '').toLowerCase();
      const isControl = (tag === 'input' && type !== 'hidden') || tag === 'select' || tag === 'textarea' || ['field', 'range', 'choice'].includes(inert);
      const inPq = stack.some(f => f.pq);
      tags.push({ at: m.index, tag, raw, visible: visible(), closed: inClosed(), pq: inPq });
      if (isControl && visible() && inPq && !qControl) qControl = { at: m.index, tag, inert, blocks: blocks.length };
      if (isControl && visible() && !inPq && !control) { flush(); control = { at: m.index, tag, inert, blocks: blocks.length }; }
      if (VOID.has(tag) || raw.endsWith('/>')) continue;
      const cls = ` ${attr(raw, 'class') || ''} `;
      const f = { tag, skip: tag === 'svg' || attr(raw, 'hidden') !== null || attr(raw, 'aria-hidden') === 'true' || / sr-only /.test(cls),
        closed: tag === 'details' && attr(raw, 'open') === null, inSummary: false, pq: attr(raw, 'data-pq') !== null };
      if (tag === 'summary' && stack[stack.length - 1]?.closed) stack[stack.length - 1].inSummary = true;
      stack.push(f);
    }
    flush();
    /* The visible text of the element whose tag opens at `at`, to its end
       (all of its text, with `all`). */
    const textOf = (at, all = false) => {
      const t = tags.find(x => x.at === at);
      if (!t) return '';
      let depth = 0, out = '';
      const re2 = /<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g;
      re2.lastIndex = at;
      let n;
      while ((n = re2.exec(body))) {
        if (n[4] != null) { const run = runs.find(r => r.at === n.index); if (run && (all || run.visible)) out += run.s; continue; }
        const tg = n[2].toLowerCase();
        if (VOID.has(tg) || n[0].endsWith('/>')) continue;
        if (tg !== t.tag) continue;
        depth += n[1] ? -1 : 1;
        if (!depth) break;
      }
      return out.replace(/\s+/g, ' ').trim();
    };
    return { body, blocks, tags, runs, control, qControl, textOf };
  };
  const p = [], said = {};
  const got = await getAll(['/property', '/property/calculator']);
  const land = got.get('/property'), calc = got.get('/property/calculator');
  if (land.status !== 200) p.push(`/property: ${described(land)}`);
  if (calc.status !== 200) p.push(`/property/calculator: ${described(calc)}`);
  const L = scan(land.body || '');
  if (!L.control) p.push('/property: serves no form control in <main>');
  else {
    const before = L.blocks.slice(0, L.control.blocks);
    const words = before.flat().length, prose = before.filter(b => b.length >= 8);
    const proseWords = prose.reduce((a, b) => a + b.length, 0);
    said.words = words; said.prose = proseWords; said.proseBlocks = prose.length;
    if (words > 290) p.push(`/property: ${words} visible words in <main> before the first form control, more than 290`);
    if (proseWords > 228) p.push(`/property: ${proseWords} of them in ${prose.length} blocks of eight words or more, more than 228`);
    const seen = L.runs.filter(r => r.at < L.control.at && r.visible).map(r => r.s).join(' ').replace(/\s+/g, ' ');
    for (const want of ['Sample figures are illustrative, not market evidence. Results are calculations, not an official valuation or investment recommendation.']) if (!seen.includes(want)) p.push(`/property: "${want}" is not visible before the first form control`);
    /* The registered valuer's line, kept whole and one tap away (QT-D15-02). */
    const official = L.runs.find(r => r.s.includes('Not an official property valuation'));
    if (!official || !official.closed || !official.s.includes('registered valuer')) p.push('/property: "Not an official property valuation — … registered valuer" is not served inside the closed "Why this is not a valuation"');
    const id = L.tags.find(t => / lab-identity /.test(` ${attr(t.raw, 'class') || ''} `));
    /* The line under the sample's name (QT-D08-02) went on 31 Oct 2026 (the Day 18 follow-up, "remove before adding"): the chip's line, "Sample figures are illustrative…", says it. */
    if (L.tags.some(t => / lab-id-assume /.test(` ${attr(t.raw, 'class') || ''} `))) p.push('/property: still serves the old line under the sample\'s name, "Illustrative scenario: …" (.lab-id-assume)');
    said.assume = 'gone';
    if (!id || !id.visible || id.at > L.control.at) p.push(`/property: ${!id ? 'no identity line (.lab-identity)' : !id.visible ? 'its identity line is not visible' : 'its identity line comes after the first form control'}`);
    else {
      const name = L.textOf(L.tags.find(t => t.at > id.at && attr(t.raw, 'id') === 'lab-status')?.at ?? -1);
      said.identity = name;
      if (!/^(Sample deal|“[^”]+”)/.test(name)) p.push(`/property: the identity line names "${name.slice(0, 60)}", not the property or "Sample deal"`);
    }
    /* The 30 Oct 2026 audit's order, Day 18's (QT-D18-01, 31 Oct 2026); the Next step tile went (a4-lab-served). */
    const WANT = ['Purchase price', 'Cash required', 'Monthly position', 'Net yield'];
    const tiles = L.tags.filter(t => attr(t.raw, 'data-tile') !== null && / lab-tile /.test(` ${attr(t.raw, 'class') || ''} `));
    const labels = tiles.map(t => L.textOf(L.tags.find(x => x.at > t.at && / lab-tile-label /.test(` ${attr(x.raw, 'class') || ''} `))?.at ?? -1));
    const kinds = tiles.map((t, i) => { const k = L.tags.find(x => x.at > t.at && (i + 1 >= tiles.length || x.at < tiles[i + 1].at) && attr(x.raw, 'data-kind') !== null); return k ? [attr(k.raw, 'data-kind'), L.textOf(k.at)] : null; });
    said.tiles = labels.map((l, i) => `${l} [${kinds[i]?.[1] || 'no tag'}]`);
    if (JSON.stringify(labels) !== JSON.stringify(WANT)) p.push(`/property: its tiles are labelled ${JSON.stringify(labels)}, not ${JSON.stringify(WANT)}`);
    tiles.forEach((t, i) => {
      if (!t.visible || t.at > L.control.at || (id && t.at < id.at)) p.push(`/property: the "${labels[i]}" tile is ${!t.visible ? 'not visible' : t.at > L.control.at ? 'after the first form control' : 'before the identity line'}`);
      if (!kinds[i] || !kinds[i][0] || !kinds[i][1]) p.push(`/property: the "${labels[i]}" tile carries no kind tag`);
    });
  }
  const C = scan(calc.body || '');
  /* Served in the Quick model (QT-003): no section of the full model. */
  if (C.tags.some(t => attr(t.raw, 'id') === 'acquisition')) p.push('/property/calculator: serves the full model\'s sections — the page is served in the Quick model (QT-003)');
  if (!C.tags.some(t => attr(t.raw, 'id') === 'pc-quick')) p.push('/property/calculator: serves no Quick model (#pc-quick)');
  const method = C.runs.find(r => r.s.includes('The score and the grade are not the same claim'));
  if (method && !method.closed) p.push('/property/calculator: "The score and the grade are not the same claim" is served outside a closed <details>');
  const pillar = C.tags.find(t => t.tag === 'th' && C.textOf(t.at, true) === 'Pillar');
  if (pillar && !pillar.closed) p.push('/property/calculator: the pillar table is served outside a closed <details>');
  const gates = C.tags.filter(t => t.tag === 'li' && / evidence counter /.test(` ${attr(t.raw, 'class') || ''} `));
  if (gates.some(t => !t.closed)) p.push(`/property/calculator: ${gates.filter(t => !t.closed).length} of its ${gates.length} blockers stand outside a closed <details>`);
  /* The blocker is said in the one block "What these figures rest on" (B3,
     30 Oct 2026), as its second clause, not in a "Blocking" chip of its own. */
  const restsText = C.tags.find(t => attr(t.raw, 'id') === 'pc-rests-text');
  if (!restsText || !restsText.visible || !/hold back the research grade/.test(C.textOf(restsText.at))) p.push('/property/calculator: the blocker is not in sight, in "What these figures rest on", as "… hold back the research grade"');
  else said.worst = C.textOf(restsText.at).slice(0, 60);
  /* THE ANSWER SAYS WHAT IT RESTS ON ONCE AND ITS LIMIT ONCE (B3, fix 8,
     30 Oct 2026): exactly one defaults block, with its one link; none of the
     old "Illustrative defaults" box, "Blocking" chip or review bar under the
     card; "Not a valuation" once in the answer; the registered valuer's
     sentence whole, in a closed "Why this is not a valuation" in the page's
     head, said once on the page. Fails on 7e090ae37. */
  {
    const cls = (t, c) => ` ${attr(t.raw, 'class') || ''} `.includes(` ${c} `);
    const answer = C.tags.find(t => attr(t.raw, 'id') === 'pc-q-answer'), open = C.tags.find(t => cls(t, 'pc-q-open'));
    const rests = C.tags.filter(t => cls(t, 'pc-rests'));
    if (rests.length !== 1 || !rests[0].visible || (answer && (rests[0].at < answer.at || (open && rests[0].at > open.at)))) p.push(`/property/calculator: the answer holds ${rests.length} "What these figures rest on" blocks, not exactly one in sight`);
    if (!C.runs.some(r => r.visible && r.s.trim() === 'What these figures rest on')) p.push('/property/calculator: no visible "What these figures rest on"');
    const links = C.runs.filter(r => r.s.includes('Review the defaults'));
    if (links.length !== 1 || !links[0].visible) p.push(`/property/calculator: "Review the defaults" is served ${links.length} times, not once in sight`);
    const old = ['pc-review', 'pc-defaults', 'pc-worst'].filter(c => C.tags.some(t => cls(t, c)));
    if (old.length || C.runs.some(r => /sample inputs? needs? your evidence|Review \d+ sample input|^Illustrative defaults$|^Blocking$/.test(r.s.trim()))) p.push(`/property/calculator: the answer still serves the old defaults box, "Blocking" chip or review bar (${old.join(', ') || 'by their words'})`);
    const chips = C.tags.filter(t => cls(t, 'chip') && answer && t.at > answer.at && (!open || t.at < open.at) && C.textOf(t.at) === 'Not a valuation');
    if (chips.length !== 1) p.push(`/property/calculator: "Not a valuation" is said ${chips.length} times in the answer, not once`);
    const official = C.runs.filter(r => r.s.includes('Not an official property valuation'));
    if (official.length !== 1 || !official[0].closed || !official[0].s.includes('registered valuer')) p.push('/property/calculator: "Not an official property valuation — … registered valuer" is not served once, inside the closed "Why this is not a valuation"');
    if (!C.runs.some(r => r.visible && r.s.trim() === 'Why this is not a valuation')) p.push('/property/calculator: no visible "Why this is not a valuation"');
  }
  /* Each said once: the capstrip and the Summary table said the cash and
     the monthly position again. */
  const top = C.runs.filter(r => r.visible).map(r => r.s).join(' ').replace(/\s+/g, ' ');
  for (const k of ['Cash required (with a 3-month reserve)', 'Monthly position']) {
    const n = top.split(k).length - 1;
    if (n !== 1) p.push(`/property/calculator: "${k}" is visible ${n} times, not once`);
  }
  /* "ENTER MY FIGURES" (the customer-journey review of 30 Dec 2026;
     pcEnterLink, 75-property-grade.js): a first visit's calculator is served
     with one primary, a real link to the purchase price box standing in the
     head under the lede, and Save a secondary beside the sample's name. Fails
     on 8fa698e38, which serves Save as the one primary and no link to the box. */
  {
    const cls = (t, c) => ` ${attr(t.raw, 'class') || ''} `.includes(` ${c} `);
    const prim = C.tags.filter(t => cls(t, 'btn-primary'));
    const enter = C.tags.find(t => attr(t.raw, 'id') === 'pc-enter');
    const lede = C.tags.find(t => cls(t, 'page-lede'));
    const headEnd = C.tags.find(t => cls(t, 'pc-more-page'));
    const save = C.tags.find(t => attr(t.raw, 'id') === 'wb-property-save');
    if (prim.length !== 1 || prim[0] !== enter) p.push(`/property/calculator: serves the primary buttons ${JSON.stringify(prim.map(t => C.textOf(t.at, true)))}, not the one "Enter my figures"`);
    if (!enter || enter.tag !== 'a' || attr(enter.raw, 'href') !== '#d-price' || C.textOf(enter.at) !== 'Enter my figures' || !enter.visible) p.push(`/property/calculator: "Enter my figures" is ${enter ? `${enter.tag} "${C.textOf(enter.at, true)}" to ${attr(enter.raw, 'href')}${enter.visible ? '' : ', hidden'}` : 'not served'}, not a visible link to #d-price`);
    else if (!lede || !headEnd || enter.at < lede.at || enter.at > headEnd.at) p.push('/property/calculator: "Enter my figures" is not served in the head, under the lede and before "What this calculator models"');
    if (!save || cls(save, 'btn-primary')) p.push(`/property/calculator: Save is ${save ? 'served as a primary beside "Enter my figures"' : 'not served'}, not a secondary`);
    if (!C.tags.some(t => attr(t.raw, 'id') === 'd-price')) p.push('/property/calculator: serves no #d-price for "Enter my figures" to go to');
    said.enter = !!enter;
  }
  judge(p, `/property opens the Scenario Lab: ${said.words} visible words in <main> before the first form control (≤290), ${said.prose} of them in ${said.proseBlocks} blocks of eight or more (≤228); before it the identity line ("${said.identity}"), then the tiles ${(said.tiles || []).join(', ')}, with "They are not a property valuation or investment recommendation" in sight and the old line under the sample's name ${said.assume}; /property/calculator is served in the Quick model — no methodology, pillar table or blocker served outside a closed drawer, the worst in sight ("${said.worst}…"), the cash required and the monthly position said once, "Enter my figures" the one primary under the lede, a link to #d-price, Save a secondary (the full model, drawn: model-test qt-quick-full)`,
    '/property is not the Scenario Lab with its identity line and four tiles first, or the calculator\'s top is not compacted (N3, D18)');

  /* ---- p1-questions ---- */
  /* THE TWO QUESTIONS, SERVED FIRST (the property decision layer, P1; the
     owner's brief of 7 Oct 2026). On /property and /property/calculator, as
     a fetch reads them: the questions ([data-pq]) serve "What are you
     buying?" with Residential · Commercial · Land and "How are you
     buying?" with New development · Subsale · Auction, each a row of
     choices that is one line of chips on a phone (ls-chips), and the
     optional objective; their first choice is the page's first form
     control — before every slider, field and other choice in <main> — and
     on /property it stands after the identity line and before the tiles;
     and the sample is served answered as every deal was before the
     questions: Residential, Subsale, no objective. Since QT-003 (14 Oct
     2026) /property/calculator is served in the Quick model, which asks
     neither question and serves none ([data-pq]); the full model, drawn,
     is held to all of this (model-test, qt-quick-full; mobile,
     p1-questions). */
  {
    const q = [], qs = {};
    /* `anywhere`: the objective is optional, and since QT-D15-02 (28 Oct
       2026) it is served inside the closed "Refine the assumptions" group,
       not among the two questions — it is held to being served, optional and
       unanswered wherever it stands. */
    const choices = (S, group, anywhere = false) => {
      const fs = S.tags.find(t => t.tag === 'fieldset' && attr(t.raw, 'data-q') === group && (anywhere || t.pq));
      if (!fs) return null;
      const end = S.tags.find(t => t.at > fs.at && (anywhere
        ? (t.tag === 'fieldset' || t.tag === 'section' || t.tag === 'details' || / lab-outputs /.test(` ${attr(t.raw, 'class') || ''} `))
        : (t.tag === 'fieldset' || !t.pq)))?.at ?? Infinity;
      const opts = S.tags.filter(t => t.at > fs.at && t.at < end && / lab-seg-opt /.test(` ${attr(t.raw, 'class') || ''} `));
      const row = S.tags.find(t => t.at > fs.at && t.at < end && / lab-seg /.test(` ${attr(t.raw, 'class') || ''} `));
      return { legend: S.textOf(S.tags.find(t => t.at > fs.at && t.tag === 'legend')?.at ?? -1, anywhere),
        chips: !!row && / ls-chips /.test(` ${attr(row.raw, 'class') || ''} `), visible: fs.visible,
        opts: opts.map(o => { const all = S.textOf(o.at, true); return { label: S.textOf(o.at, anywhere).replace(/[☑☐]/g, '').trim(), on: all.includes('☑') }; }) };
    };
    if (C.tags.some(t => t.pq)) q.push('/property/calculator: serves the two questions — the full model\'s; the page is served in the Quick model (QT-003)');
    for (const [path, S, prefix] of [['/property', L, 'lab']]) {
      const what = choices(S, 'what'), how = choices(S, 'how'), why = choices(S, 'why', true);
      if (!what || !how) { q.push(`${path}: serves no ${!what ? '"What are you buying?"' : '"How are you buying?"'} among its questions ([data-pq])`); continue; }
      const W = [['What are you buying?', what, ['Residential', 'Commercial', 'Land'], 'Residential'], ['How are you buying?', how, ['New development', 'Subsale', 'Auction'], 'Subsale']];
      for (const [legend, g, want, on] of W) {
        if (g.legend !== legend) q.push(`${path}: a question reads "${g.legend}", not "${legend}"`);
        if (!g.visible) q.push(`${path}: "${legend}" is not visible`);
        if (JSON.stringify(g.opts.map(o => o.label)) !== JSON.stringify(want)) q.push(`${path}: "${legend}" offers ${JSON.stringify(g.opts.map(o => o.label))}, not ${JSON.stringify(want)}`);
        const ons = g.opts.filter(o => o.on).map(o => o.label);
        if (ons.join() !== on) q.push(`${path}: "${legend}" is served answered ${ons.join(', ') || 'with nothing'}, not ${on} — the answer every deal had before the question`);
        if (!g.chips) q.push(`${path}: "${legend}"'s choices are not a row of chips (ls-chips) for a phone`);
      }
      if (!why || why.legend !== 'Objective (optional)' || why.opts.filter(o => o.on).map(o => o.label).join() !== 'Not chosen') q.push(`${path}: the objective is served ${why ? `"${why.legend}" answered ${why.opts.filter(o => o.on).map(o => o.label).join(', ')}` : 'not at all'}, not optional and not chosen`);
      if (!S.qControl) q.push(`${path}: the questions serve no choice`);
      else if (S.control && S.qControl.at > S.control.at) q.push(`${path}: a form control comes before the questions`);
      /* On a phone the questions fold into one summary line (the owner's
         decision, 9 Oct 2026): served with it, saying the answers, its
         Change beside it; the questions themselves served whole under it, as
         a page with no script shows them. */
      const sumAt = S.tags.find(t => attr(t.raw, 'id') === `${prefix}-q-sum`);
      const sumWords = sumAt ? S.textOf(sumAt.at, true) : null;
      if (sumWords !== 'Residential · Subsale') q.push(`${path}: the questions' summary line is served ${sumWords == null ? 'not at all' : `reading "${sumWords}"`}, not "Residential · Subsale"`);
      if (!S.tags.some(t => attr(t.raw, 'id') === `${prefix}-q-change`)) q.push(`${path}: the summary line's Change is not served`);
      if (sumAt && S.qControl && sumAt.at > S.qControl.at) q.push(`${path}: the summary line is served after the questions`);
      qs[path] = `${what.opts.map(o => o.label + (o.on ? '*' : '')).join(' · ')} / ${how.opts.map(o => o.label + (o.on ? '*' : '')).join(' · ')}`;
    }
    if (L.qControl) {
      const id = L.tags.find(t => / lab-identity /.test(` ${attr(t.raw, 'class') || ''} `));
      const tile = L.tags.find(t => attr(t.raw, 'data-tile') !== null);
      if (!id || id.at > L.qControl.at) q.push('/property: the questions come before the identity line, or there is none');
      if (!tile || tile.at < L.qControl.at) q.push('/property: a tile comes before the questions');
    }
    judge(q, `the two questions are served first on /property (after the identity line, before the tiles), each a row of chips for a phone and, for a phone, their summary line served ahead of them ("Residential · Subsale" and Change), the sample answered as every deal was: ${Object.entries(qs).map(([k, v]) => `${k} ${v}`).join('; ')}; the objective optional, not chosen; /property/calculator, served in the Quick model, serves none (the full model, drawn: model-test qt-quick-full)`,
      'the two questions are not the first controls of /property and the calculator, or the sample is not served as a subsale of its class (the property decision layer, P1)');
  }
  /* ---- end p1-questions ---- */
}
/* ---- end n3-property-landing ---- */
/* ---- cash-required-estimates ---- */
/* WHEREVER THE CASH REQUIRED IS SHOWN, THE AMOUNT ON ESTIMATED LINES IS
   BESIDE IT (Day-8 report, copy-property-1; /data-sources promises it; the
   T7 preview of 24 Oct 2026, carried over on the owner's word, 20 Nov 2026).
   The sample card on / and on /property-investing, and the worked deal and
   the live card on /how-it-works, each serve "on estimated lines" (or
   "unverified", when a line is not an estimate) with an amount. And the
   scheme map's count of schemes leaves out the rows that are not a place
   (copy-property-9). */
{
  const p = [];
  const M = await import('./map-assets.mjs');
  /* What the page serves, in a closed <details> too (the worked examples). */
  const text = (html) => html.slice(html.indexOf('<div id="views"')).replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/\s+/g, ' ');
  const got = await getAll(['/', '/property-investing', '/how-it-works', '/property/areas/map']);
  const want = { '/': 1, '/property-investing': 1, '/how-it-works': 2 };
  for (const [path, n] of Object.entries(want)) {
    const r = got.get(path);
    if (r.status !== 200) { p.push(`${path}: ${described(r)}`); continue; }
    /* The cards on / and /property-investing say it short ("of which
       RM3,960 estimated" — a part of the cash required, the owner's words of
       28 Nov 2026, inside the homepage's 20-word budget); /how-it-works in
       the Lab's ("RM3,960 on estimated lines"). */
    const hits = (text(r.body).match(/RM\s?[\d,]+ (on (estimated|unverified) lines|estimated|unverified)\b/g) || []).length;
    if (hits < n) p.push(`${path}: serves the amount on estimated lines ${hits} time${hits === 1 ? '' : 's'} beside a cash required, not ${n}`);
  }
  const doc = JSON.parse(read(M.SCHEMES_FILE));
  const schemes = doc.schemes.filter(s => s.status !== 'not-a-place').length;
  const map = got.get('/property/areas/map');
  if (map.status !== 200) p.push(`/property/areas/map: ${described(map)}`);
  else {
    const t = text(map.body);
    if (!t.includes(`of ${schemes} residential schemes`) || !t.includes(`sample — ${schemes}`)) p.push(`/property/areas/map: its count of schemes is not ${schemes}, the rows that are a place (${doc.schemes.length} listed, ${doc.schemes.length - schemes} not a place)`);
  }
  judge(p, 'the amount resting on estimated lines is served beside the cash required on /, /property-investing and /how-it-works, and the scheme map counts only the rows that are a place',
    'the cash required is served without the amount resting on estimated lines, or the map counts rows that are not a place (Day-8 report, copy-property-1 and 9)');
}
/* ---- end cash-required-estimates ---- */
/* ---- admin-scanner-redirect ---- */
/* H-10 (from PR #8, shipped alone on the owner's choice, 21 Nov 2026): on a
   *.vercel.app host /admin/scanner and its sections are a 301 to /. The
   render harness is not that host, so it still serves the operations pages
   and the route checks still hold them. The rule itself is in vercel.json. */
{
  const ADMIN_SCANNER = ['/admin/scanner', '/admin/scanner/data', '/admin/scanner/jobs', '/admin/scanner/delivery'];
  const host = new URL(BASE).hostname;
  const publicHost = /(?:^|\.)vercel\.app$/.test(host);
  const rules = (VERCEL.redirects || []).filter(r => ADMIN_SCANNER.some(p => r.source === p || r.source === '/admin/scanner/:path+'));
  const p = [];
  const exact = rules.find(r => r.source === '/admin/scanner');
  const nested = rules.find(r => r.source === '/admin/scanner/:path+');
  for (const rule of [exact, nested]) {
    if (!rule) continue;
    const hostRule = (rule.has || []).find(h => h.type === 'host');
    if (rule.statusCode !== 301 || rule.destination !== '/' || !hostRule || !new RegExp(`^(?:${hostRule.value})$`).test('quantum-tradeworks.vercel.app'))
      p.push(`${rule.source} is not a 301 to / on a vercel.app host`);
  }
  if (!exact || !nested) p.push('vercel.json does not redirect /admin/scanner and /admin/scanner/:path+');
  /* The same pages at their file paths (26 Nov 2026): a host serves a file at
     its own path, so without these two rules the operations pages were still
     served at /pages/admin/scanner.html and under /pages/admin/scanner/. */
  const ADMIN_FILES = ADMIN_SCANNER.map(a => `/pages${a}.html`);
  const fileRules = (VERCEL.redirects || []).filter(r => r.source === '/pages/admin/scanner.html' || r.source === '/pages/admin/scanner/:path+');
  for (const rule of fileRules) {
    const hostRule = (rule.has || []).find(h => h.type === 'host');
    if (rule.statusCode !== 301 || rule.destination !== '/' || !hostRule || !new RegExp(`^(?:${hostRule.value})$`).test('quantum-tradeworks.vercel.app'))
      p.push(`${rule.source} is not a 301 to / on a vercel.app host`);
  }
  if (fileRules.length !== 2) p.push('vercel.json does not redirect /pages/admin/scanner.html and /pages/admin/scanner/:path+');
  const files = await getAll(ADMIN_FILES);
  for (const path of ADMIN_FILES) {
    const r = files.get(path);
    const loc = r.headers.get('location');
    const at = loc ? new URL(loc, BASE) : null;
    if (publicHost) {
      if (r.status !== 301 || !at || at.origin !== new URL(BASE).origin || at.pathname !== '/')
        p.push(`${path}: ${described(r)}${loc ? ` to ${loc}` : ''}, not 301 to /`);
    } else if (r.status !== 200) {
      p.push(`${path}: ${described(r)}, not the operations page's file (the public 301 applies on vercel.app only)`);
    }
  }
  const got = await getAll(ADMIN_SCANNER);
  for (const path of ADMIN_SCANNER) {
    const r = got.get(path);
    const loc = r.headers.get('location');
    const at = loc ? new URL(loc, BASE) : null;
    if (publicHost) {
      if (r.status !== 301 || !at || at.origin !== new URL(BASE).origin || at.pathname !== '/')
        p.push(`${path}: ${described(r)}${loc ? ` to ${loc}` : ''}, not 301 to /`);
    } else if (r.status !== 200 || !/text\/html/.test(r.type) || !r.body.includes(`data-served="${path}"`)) {
      p.push(`${path}: ${described(r)}, not the operations page (the public 301 applies on vercel.app only)`);
    }
  }
  judge(p, `vercel.json 301s /admin/scanner and its sections, and their files under /pages/admin/, to / on a vercel.app host; this host (${host}) ${publicHost ? 'answers 301' : 'still serves the operations pages'}`,
    '/admin/scanner is not a public redirect, or the operations page is gone from the harness');
}
/* ---- end admin-scanner-redirect ---- */
/* ---- layout-system ---- */
/* THE PAGES ON THE LAYOUT SYSTEM, AS SERVED (the owner's decision, 7 Oct
   2026; 37-layout-system.js). /property, /property/calculator and, since
   its first view (N5), /app/scanner, read as a fetch reads them:
   - the page is on the system: its view is .ls-view, its root .ls-page;
   - every card is one of the four types, and holds what its type holds —
     a metric its label, its value and its data badge; an action its title,
     one line and one call to action; an alert its count of what needs
     evidence and "Review"; an insight its figure, its finding and "See
     why" — and every other surface drawn as a card is a named one: a
     section (with its heading), the page's bar (with its controls), a form
     (with its fields), a figure of a section (with its figure) or L3
     evidence (a <details> or an <aside>);
   - the type is the scale's: a size written on the page is a token
     (var(--ls-…)), and the stylesheet the page loads defines the seven;
   - no block of text is let wider than 70 characters: the measure is a
     token of 70ch or less, the stylesheet holds every paragraph, item and
     definition on these pages to it, and no width written on the page is
     wider.
   Each fails on 740ceab merged with main: no page carried the system, the
   tiles and the calculator's 32 panels were none of the four, and sizes and
   widths were px and ch written past it (mobile.mjs holds what is drawn). */
{
  const p = [], said = { cards: {}, surfaces: {}, sizes: 0 };
  const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
  const attrOf = (raw, k) => { const m = new RegExp(`\\s${k}(?:="([^"]*)"|='([^']*)'|(?=[\\s>/]))`, 'i').exec(raw); return m ? (m[1] ?? m[2] ?? '') : null; };
  /* <main> as a tree: enough to ask what an element holds. */
  const tree = (html) => {
    const from = html.search(/<main\b/), to = html.indexOf('</main>', from);
    const body = from < 0 ? '' : html.slice(from, to < 0 ? undefined : to);
    const root = { tag: '#root', kids: [], text: '' }, stack = [root];
    const re = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)([^>]*)>|([^<]+)/g;
    let m;
    while ((m = re.exec(body))) {
      if (m[4] != null) { stack.forEach(n => { n.text += m[4]; }); continue; }
      if (!m[2]) continue;
      const tag = m[2].toLowerCase();
      if (m[1]) { for (let i = stack.length - 1; i > 0; i--) if (stack[i].tag === tag) { stack.length = i; break; } continue; }
      if (tag === 'script' || tag === 'style') { const e = body.indexOf(`</${tag}`, re.lastIndex); re.lastIndex = e < 0 ? body.length : e; continue; }
      const raw = m[0], cls = (attrOf(raw, 'class') || '').split(/\s+/).filter(Boolean);
      const n = { tag, raw, cls, kids: [], text: '', parent: stack[stack.length - 1] };
      n.parent.kids.push(n);
      if (!VOID.has(tag) && !raw.endsWith('/>')) stack.push(n);
    }
    return root;
  };
  const all = (n, out = []) => { for (const k of n.kids) { out.push(k); all(k, out); } return out; };
  const has = (n, test) => all(n).filter(test);
  const hasCls = (c) => (x) => x.cls.includes(c);
  const words = (n) => n.text.replace(/\s+/g, ' ').trim();
  const CARDISH = ['card', 'panel', 'ls-card', 'lab-tile', 'tile'];
  const FIELD = (x) => ['input', 'select', 'textarea'].includes(x.tag) || ['field', 'range', 'choice'].includes(attrOf(x.raw, 'data-inert'));
  const CONTROL = (x) => x.tag === 'button' || x.tag === 'a' || attrOf(x.raw, 'data-inert') !== null || FIELD(x);
  /* /app/scanner joined with its first view (N5, 8 Oct 2026); /app, My
     Dashboard, as a workspace (D12, 8 Oct 2026). */
  /* /research, Research's front page (N7, 9 Oct 2026). */
  /* /property-investing, the property landing for search (10 Oct 2026). */
  const LS_PAGES = ['/property', '/property/calculator', '/app/scanner', '/app', '/research', '/property-investing'];
  const got = await getAll(LS_PAGES);
  /* The stylesheet the pages load. */
  const cssHref = ((got.get('/property')?.body || '').match(/<link rel="stylesheet" href="([^"]+)"/) || [])[1];
  const css = cssHref ? (await get(cssHref)).body : '';
  const TOKENS = ['--ls-hero', '--ls-title', '--ls-section', '--ls-metric', '--ls-body', '--ls-support', '--ls-meta'];
  const missing = TOKENS.filter(t => !new RegExp(`${t}\\s*:`).test(css));
  if (!css) p.push(`the pages load no stylesheet that could be read (${cssHref || 'none named'})`);
  else if (missing.length) p.push(`the stylesheet defines no ${missing.join(', ')} — the type scale's tokens`);
  const measure = (css.match(/--ls-measure\s*:\s*([\d.]+)ch/) || [])[1];
  if (!measure || Number(measure) > 70) p.push(`the measure token --ls-measure is ${measure ? `${measure}ch, wider than 70ch` : 'not defined in ch'}`);
  if (!/\.ls-view\s+:is\(p,\s*li,\s*dd[^)]*\)\s*\{\s*max-width:\s*var\(--ls-measure\)/.test(css)) p.push('the stylesheet does not hold a page\'s paragraphs, items and definitions to --ls-measure');
  for (const [path, r] of got) {
    if (r.status !== 200) { p.push(`${path}: ${described(r)}`); continue; }
    const root = tree(r.body);
    const view = has(root, x => x.tag === 'section' && x.cls.includes('view'))[0];
    if (!view) { p.push(`${path}: serves no view`); continue; }
    /* Not on the system, its cards are still read: what it would have to change. */
    if (!view.cls.includes('ls-view')) p.push(`${path}: its view is not on the system (.ls-view)`);
    if (!has(view, hasCls('ls-page')).length) p.push(`${path}: no .ls-page in its view`);
    for (const n of all(view)) {
      if (!n.cls.some(c => CARDISH.includes(c))) continue;
      const type = attrOf(n.raw, 'data-card');
      const name = `${path}: ${n.tag}.${n.cls.join('.')} “${words(n).slice(0, 48)}”`;
      if (n.cls.includes('ls-card') && type) {
        if (!['metric', 'action', 'alert', 'insight'].includes(type)) { p.push(`${name} is a card of no type of the four ("${type}")`); continue; }
        said.cards[type] = (said.cards[type] || 0) + 1;
        const q = (test) => has(n, test);
        if (type === 'metric') {
          if (!q(x => x.cls.includes('ls-card-label') || x.cls.includes('stat-label')).length) p.push(`${name}: a metric card with no label`);
          if (!q(x => x.cls.includes('ls-card-value') || x.cls.includes('stat-value')).length) p.push(`${name}: a metric card with no value`);
          if (!q(x => x.cls.includes('ls-badge') && words(x)).length) p.push(`${name}: a metric card with no data badge`);
        } else if (type === 'action') {
          if (!q(x => x.cls.includes('ls-card-label') || x.cls.includes('ls-card-title')).length) p.push(`${name}: an action card with no title`);
          if (!q(hasCls('ls-card-sub')).length) p.push(`${name}: an action card with no line`);
          if (q(hasCls('ls-card-cta')).length !== 1) p.push(`${name}: an action card with ${q(hasCls('ls-card-cta')).length} calls to action, not one`);
        } else if (type === 'alert') {
          const t = q(hasCls('ls-card-title'))[0];
          if (!t || !/^\d+ .*\bneeds?\b/.test(words(t))) p.push(`${name}: an alert that does not count what needs the reader ("${t ? words(t) : ''}")`);
          if (!q(x => x.cls.includes('ls-card-cta') && /^Review\b/.test(words(x))).length) p.push(`${name}: an alert with no "Review"`);
        } else if (type === 'insight') {
          if (!q(hasCls('ls-card-figure')).length) p.push(`${name}: an insight with no figure`);
          if (!q(hasCls('ls-card-title')).length) p.push(`${name}: an insight with no finding`);
          if (!q(x => x.cls.includes('ls-card-cta') && /^See why\b/.test(words(x))).length) p.push(`${name}: an insight with no "See why"`);
        }
        continue;
      }
      const kind = ['ls-section', 'ls-bar', 'ls-form', 'ls-fig', 'ls-l3'].find(k => n.cls.includes(k));
      if (!kind) { p.push(`${name} is drawn as a card and is none of the four types, nor a named surface`); continue; }
      said.surfaces[kind] = (said.surfaces[kind] || 0) + 1;
      if (kind === 'ls-section' && !has(n, x => /^h[1-6]$/.test(x.tag)).length) p.push(`${name}: a section with no heading`);
      if (kind === 'ls-bar' && !has(n, CONTROL).length) p.push(`${name}: a bar with no control`);
      if (kind === 'ls-form' && !has(n, FIELD).length) p.push(`${name}: a form with no field`);
      if (kind === 'ls-fig' && !has(n, x => x.cls.includes('stat-value') || x.cls.includes('num')).length) p.push(`${name}: a figure with no figure`);
      if (kind === 'ls-l3' && !['details', 'aside'].includes(n.tag)) p.push(`${name}: L3 evidence that is not a <details> or an <aside>`);
    }
    /* Sizes and widths written on the page. */
    for (const n of all(view)) {
      const st = attrOf(n.raw, 'style');
      if (!st) continue;
      for (const [, v] of st.matchAll(/font-size\s*:\s*([^;]+)/g)) { said.sizes++; if (!/^var\(--ls-[a-z0-9-]+\)$/.test(v.trim())) p.push(`${path}: ${n.tag}.${n.cls.join('.')} is sized ${v.trim()}, not a token of the scale`); }
      for (const [, v] of st.matchAll(/max-width\s*:\s*([\d.]+)ch/g)) if (Number(v) > 70) p.push(`${path}: ${n.tag}.${n.cls.join('.')} is let ${v}ch wide, more than 70`);
    }
  }
  const tally = (o) => Object.entries(o).map(([k, v]) => `${v} ${k}`).join(', ');
  judge(p, `the pages on the layout system (${LS_PAGES.join(", ")}): every card one of the four types with what its type holds (${tally(said.cards)}), every other card-drawn surface a named one (${tally(said.surfaces)}); the seven type tokens defined and all ${said.sizes} sizes written on the pages tokens; the measure --ls-measure ${measure}ch, held on every paragraph, item and definition, and no width written past 70ch`,
    'a page on the layout system serves a card that is none of the four types, a size off the scale, or a text block let wider than 70ch');
}
/* ---- end layout-system ---- */

/* ---- d6-kind-badges ---- */
/* THE EIGHT KIND BADGES SITE-WIDE, AS SERVED (the owner's decision D6;
   Track B, 10 Oct 2026; the inventory in the handoff's results/d6-
   inventory.md). Read as a fetch reads them:
   - every page in the prerender's scope — each static route and each filed
     company's page — serves no metric card (data-card="metric") without a
     kind badge inside it, and every badge names one of the eight;
   - a sample of the inventory's surfaces serves the badges its figures
     call for, each a link to /data-sources#kinds unless it says why not.
   Fails on f11163b0: /property's and the Lab's tiles and the calculator's
   answer cards carried no badge, and the sample's surfaces (the
   screener's columns, the company page's cards, /status's checks, the
   area screen, the calculator's total) carried none of theirs. */
{
  const p = [], said = { pages: 0, cards: 0, surfaces: 0 };
  const scope = prerenderScope(RENDER_PLAN).map(s => s.path);
  const got = await getAll(scope);
  for (const [path, r] of got) {
    if (r.status !== 200) { p.push(`${path}: ${described(r)}`); continue; }
    said.pages++;
    const m = metricBadgeProblems([[path, r.body]]);
    said.cards += m.cards;
    p.push(...m.problems);
  }
  /* path → the kinds its served page must carry as badges, and why. */
  const SAMPLE = [
    ['/property', ['illustrative'], 'the sample deal’s tiles and seeded inputs'],
    /* Served in the Quick model since QT-003: its results and seeded
       inputs; the full model's fee lines (Placeholder, Derived) and total
       are held where it is drawn (model-test, qt-quick-full). */
    ['/property/calculator', ['illustrative'], 'the Quick model’s results'],
    ['/', ['filed', 'unavailable', 'illustrative'], 'the homepage’s three product pictures'],
    ['/research', ['filed', 'illustrative'], 'Research’s filed examples and illustrative lenses'],
    ['/app/scanner', ['illustrative'], 'the Scanner’s generated-series example'],
    ['/company/aapl-apple-inc', ['filed', 'modelled', 'unavailable'], 'a filer’s tiles, the model’s cards and the price it does not hold'],
    ['/discover/screener', ['modelled', 'derived'], 'the screener’s column headers'],
    ['/status', ['filed', 'illustrative'], 'the checks that report a filing’s and a fixture’s figures'],
    ['/property/areas', ['unavailable'], 'the area screen, before anything is recorded'],
    ['/data-sources', ['filed', 'derived', 'modelled', 'yours', 'quoted', 'illustrative', 'placeholder', 'unavailable'], 'the eight, defined'],
  ];
  const sampled = await getAll(SAMPLE.map(s => s[0]));
  for (const [path, kinds, what] of SAMPLE) {
    const r = sampled.get(path);
    if (!r || r.status !== 200) { p.push(`${path}: ${r ? described(r) : 'not fetched'}`); continue; }
    const from = r.body.indexOf('<div id="views"'), to = r.body.indexOf('</main>', from);
    const views = from < 0 ? '' : r.body.slice(from, to < 0 ? undefined : to);
    const badges = [...views.matchAll(/<(a|span)\b([^>]*\bdata-kind-badge="([a-z]+)"[^>]*)>/g)].map(x => ({ tag: x[1], attrs: x[2], kind: x[3] }));
    const missing = kinds.filter(k => !badges.some(b => b.kind === k));
    if (missing.length) p.push(`${path}: serves no ${missing.join(', ')} badge for ${what} (${badges.length} badges served)`);
    /* A badge that is a link goes to the eight's definitions. */
    const astray = badges.filter(b => b.tag === 'a' && !/\bhref="\/data-sources#kinds"/.test(b.attrs));
    if (astray.length) p.push(`${path}: ${astray.length} badge link(s) lead somewhere other than /data-sources#kinds`);
    said.surfaces++;
  }
  judge(p, `D6 kind badges: ${said.cards} metric cards on ${said.pages} served pages, each with its kind badge; ${said.surfaces} inventory surfaces serve the badges their figures call for, each link to /data-sources#kinds`,
    'a served metric card has no kind badge, or an inventory surface does not serve its figures’ badges');
}
/* ---- end d6-kind-badges ---- */

/* ---- home-3a ---- */
/* THE HOMEPAGE CLEANUP, AS SERVED (plan Phase 3A and 3B; the owner's
   decisions D5, D6, D17, D21 and D22, 5 Oct 2026), read as a fetch reads
   it — each item a [fetch] acceptance line of the plan, the addendum's N8,
   N9 and N2a. Each fails on the merged base 7d25484e (the homepage of
   557 drawn words, the strip a line and a button, Pricing of 1,002 words):
   3.1  the strip is a native <details> on every page — its summary holds
        "Beta preview. Do not use figures here for investment decisions."
        and "· SEC-filed and illustrative data, labelled · No licensed
        prices", with no link in it; its body Research mode, "No advice · No
        recommendations", /data-sources and /how-it-works#hiw-status;
   3.2  /'s hero: the held h1, POSITIONING's lede, 15 words or fewer, one
        call to action;
   3.3  three cards, each an <article> of 12 words or fewer outside its
        figure, its link described by its qualifier and its note (both
        served), no link, button or <details> inside a link; the Property
        card links /property/lab; the Scanner's ⓘ says "this site ships no
        prices"; the badges on /, /how-it-works and the footer read Beta,
        Beta, Live and Coming soon; Business is not on / or in the header or footer lists (QT-SCOPE-02);
   3.4, N9  the example path: an "Example" label, 50 words or fewer, two
        <ol>s of 5 and 4 links each served 200, no digit, ticker or company
        name; "Saved in this browser" once, one link to /my/data;
        /how-it-works#hiw-journey still holds its five steps;
   3.5  <div id="views"> within the first 16kB of every served page; no
        "My Dashboard" or "Saved Models" before /'s h1, no "My workspace" on
        /about; each positioning string one variant across the served pages;
   3.6  / within its budgets (homeBudgets, build.mjs);
   3.8  two cards or more with an <svg> of data marks and a source label;
        the Equities columns equal Apple's revenue and net income in the
        served data/us.json, in US$; no baseCcy among /'s served reads; no
        digit in the Scanner card but the 50; no "matched", "approaching" or
        "watching" on /;
   N8   /pricing: its h1 and "Paid plans are not on sale and have no prices
        yet" first, no RM figure anywhere on the page (the owner, 27 Oct 2026),
        three cards of 20 words or fewer besides name, each saying
        "Not on sale" or "Free now", no link, button or .btn in a card,
        no btn-primary in main, buttons only in the closed "Compare
        details", 300 words or fewer outside it, the coverage line once, and
        "not on sale" beside every link to /pricing in a page's main;
   N2a  on /, /property, /property/calculator, /property/lab, /how-it-works,
        /about and /status, every Property Live badge with "Your figures,
        sample to start" in sight beside it, as many qualifiers as badges. */
{
  const B = await import('./build.mjs');
  const P = RENDER_PLAN.POSITIONING || {};
  const p = [], said = {};
  const T = (html) => B.htmlTree(html);
  const all = B.allOf, has = B.hasClass, attr = B.attrOf, sight = B.sightText, wordsIn = B.wordsIn;
  const mainOf = (html) => all(T(html)).find(n => n.tag === 'main');
  /* Every word under n, in sight or not (what a closed <details> holds). */
  const rawText = (n) => { let o = ''; const w = (x) => { for (const k of x.kids || []) { if (k.tag === '#text') o += k.text; else { o += ' '; w(k); } } }; w(n); return o.replace(/\s+/g, ' ').trim(); };
  const { companies } = companyPlan(ORIGIN, router);
  const STRIP_PAGES = ['/', '/property', '/company/aapl-apple-inc', '/nope-for-home-3a'];
  const got = await getAll([...new Set([...statics, ...STRIP_PAGES, '/data/us.json'])]);
  /* 3.1 */
  for (const path of [...new Set([...STRIP_PAGES, ...statics])]) {
    const body = got.get(path)?.body || '';
    const nodes = all(T(body));
    const region = nodes.find(n => n.tag === 'div' && has(n, 'disclosure') && attr(n, 'role') === 'region');
    const det = region && all(region).find(n => n.tag === 'details');
    const sum = det && det.kids.find(k => k.tag === 'summary');
    if (!det || !sum) { p.push(`${path}: the strip is not a <details> with a summary inside its region`); continue; }
    if (attr(det, 'open') !== null) p.push(`${path}: the strip is served open`);
    const s = sight(sum);
    if (!s.includes('Beta preview. Do not use figures here for investment decisions.')) p.push(`${path}: the strip's summary does not hold the warning sentence word for word: "${s.slice(0, 100)}"`);
    if (!s.includes('· SEC-filed and illustrative data, labelled · No licensed prices')) p.push(`${path}: the strip's summary does not say "· SEC-filed and illustrative data, labelled · No licensed prices"`);
    if (all(sum).some(n => n.tag === 'a')) p.push(`${path}: a link inside the strip's summary`);
    const inside = all(det).filter(n => n !== sum && !all(sum).includes(n));
    const txt = rawText(det);
    for (const w of ['Research mode', 'No advice · No recommendations']) if (!txt.includes(w)) p.push(`${path}: the strip's Details do not hold "${w}"`);
    for (const h of ['/data-sources', '/how-it-works#hiw-status']) if (!inside.some(n => n.tag === 'a' && attr(n, 'href') === h)) p.push(`${path}: the strip's Details do not link ${h}`);
  }
  said.strips = STRIP_PAGES.length + statics.length;
  /* 3.2 */
  const home = got.get('/')?.body || '';
  const hm = mainOf(home);
  const hero = hm && all(hm).find(n => has(n, 'pub-hero'));
  if (!hero) p.push('/: no .pub-hero');
  else {
    const h1 = all(hero).find(n => n.tag === 'h1'), lede = all(hero).find(n => has(n, 'pub-lede'));
    if (!h1 || sight(h1) !== 'Understand what drives the result before relying on the number.') p.push(`/: the h1 reads "${h1 ? sight(h1) : ''}", not the held headline`);
    if (!lede || sight(lede) !== P.lede) p.push(`/: the lede reads "${lede ? sight(lede) : ''}", not POSITIONING's "${P.lede}"`);
    said.hero = wordsIn(`${h1 ? sight(h1) : ''} ${lede ? sight(lede) : ''}`).length;
    if (said.hero > HOME_BUDGET.hero) p.push(`/: the h1 and the lede are ${said.hero} words, more than ${HOME_BUDGET.hero}`);
    const acts = all(hero).filter(n => n.tag === 'a' || n.tag === 'button' || attr(n, 'data-inert') === 'button');
    if (acts.length !== 1) p.push(`/: the hero has ${acts.length} calls to action, not one`);
    /* QT-D03-02: that one action is "Choose a tool", to the products, a link with no script. */
    else if (!/^Choose a tool\b/.test(sight(acts[0])) || attr(acts[0], 'href') !== '#products' || !home.includes('id="products"')) p.push(`/: the hero's action reads "${sight(acts[0])}" to ${attr(acts[0], 'href')}, not "Choose a tool" to #products`);
  }
  /* 3.3 */
  const cards = hm ? all(hm).filter(n => n.tag === 'article' && has(n, 'pub-card')) : [];
  if (cards.length !== 3) p.push(`/: ${cards.length} product cards (<article>), not three`);
  for (const c of cards) {
    const id = attr(c, 'data-product') || '?';
    const w = wordsIn(sight(c, n => n.tag === 'figure' || has(n, 'pub-card-limit') || has(n, 'pub-card-outcome'))).length;
    if (w > 12) p.push(`/: the ${id} card is ${w} words outside its figure, its outcome and its limit, more than 12`);
    /* (Day-16, 29 Oct 2026; QT-D15-01) a card in sight is its purpose, its badge and qualifier, one short
       limit and ONE action: the title link. Nothing else links outside the figure and the ⓘ. */
    const det = all(c).find(n => n.tag === 'details' && has(n, 'pub-info'));
    const fig = all(c).find(n => n.tag === 'figure');
    const acts = all(c).filter(n => n.tag === 'a' && !(det && all(det).includes(n)) && !(fig && all(fig).includes(n)));
    if (acts.length !== 1 || !has(acts[0], 'pub-card-link')) p.push(`/: the ${id} card has ${acts.length} links outside its figure and its ⓘ (${acts.map(a => sight(a)).join(' | ')}), not the one action`);
    if (all(c).some(n => has(n, 'pub-card-also') || has(n, 'pub-card-bound')) || /Try the Scenario Lab/.test(rawText(c))) p.push(`/: the ${id} card still has a second action or the long limit paragraph in sight`);
    const limN = all(c).filter(n => has(n, 'pub-card-limit'));
    if (limN.length !== 1 || wordsIn(sight(limN[0])).length > 8) p.push(`/: the ${id} card has ${limN.length} limit lines, or one over 8 words`);
    const link = all(c).find(n => n.tag === 'a' && has(n, 'pub-card-link'));
    const ids = (link && attr(link, 'aria-describedby') || '').split(/\s+/).filter(Boolean);
    const q = ids.find(x => /-q$/.test(x)), note = ids.find(x => /-note$/.test(x));
    if (!q || !note || !home.includes(`id="${q}"`) || !home.includes(`id="${note}"`)) p.push(`/: the ${id} card's link is not described by its qualifier and its note, both served (${ids.join(' ')})`);
    if (!all(c).some(n => n.tag === 'details' && has(n, 'pub-info'))) p.push(`/: the ${id} card has no ⓘ (<details>)`);
  }
  if (hm) for (const a of all(hm).filter(n => n.tag === 'a')) if (all(a).some(n => ['a', 'button', 'details'].includes(n.tag))) p.push(`/: a link holds a ${all(a).find(n => ['a', 'button', 'details'].includes(n.tag)).tag}`);
  const cardOf = (id) => cards.find(c => attr(c, 'data-product') === id);
  /* (Day-16, 29 Oct 2026) the Property card's title opens the calculator; the Lab is the next tab there and a
     step of the example path below, so the card no longer links /property/lab itself. */
  if (!cardOf('property') || all(cardOf('property')).some(n => n.tag === 'a' && attr(n, 'href') === '/property/lab')) p.push('/: the Property card still links /property/lab (a second action)');
  if (!cardOf('property') || !all(cardOf('property')).some(n => n.tag === 'a' && has(n, 'pub-card-link') && attr(n, 'href') === '/property/calculator')) p.push('/: the Property card\'s one action does not open /property/calculator');
  /* QT-D02-02 and QT-D03-01: each card's first useful outcome and its limit,
     in sight, once each, as PRODUCTS states them; the Property card's limit
     is the 15 Oct report's boundary, word for word. */
  const lines = (cls) => cards.flatMap(c => all(c).filter(n => has(n, cls)).map(n => [attr(c, 'data-product'), sight(n)]));
  const wantOut = [['equities', 'Read a company’s filed financials and compare companies side by side.'], ['scanner', 'Write your own setup rules and see where they held in your price history.'], ['property', 'See the cash required, the monthly position and scenarios for a deal.']];
  /* QTW-04 (22 Nov 2026): the ⓘ printed the badge's note and a long limit that said the same things,
     and the limit in sight again. Now one detail each, nothing the card already shows, with its sources. */
  const wantBound = [['equities', 'US companies come from their audited SEC filings. The Malaysian companies, and any US listing marked illustrative, carry illustrative figures. A price measure needs a price you enter.'],
    ['scanner', 'Tests setups on daily price history you supply; this site ships no prices, so here it has nothing to scan. Recorded matches are not available yet.'],
    ['property', 'Computed from the figures you enter. The starting deal and the sample projects’ transactions are synthetic and labelled so, and fee lines not yet verified are marked as placeholders. Transaction evidence is not provided.']];
  const wantSrc = { equities: '/data-sources', scanner: '/data-sources', property: '/data-sources#fee-rulebook' };
  if (JSON.stringify(lines('pub-card-outcome')) !== JSON.stringify(wantOut)) p.push(`/: the cards' outcome lines are not one each, as stated (${JSON.stringify(lines('pub-card-outcome'))})`);
  /* (Day-16, 29 Oct 2026; QT-D15-01) the limit in sight is one short line; the long sentence is in the card's ⓘ, in the served page. */
  const wantLimit = [['equities', 'No licensed market prices.'], ['scanner', 'Hosted monitoring is not available.'], ['property', 'No listings or official valuation.']];
  if (JSON.stringify(lines('pub-card-limit')) !== JSON.stringify(wantLimit)) p.push(`/: the cards' limit lines are not one short line each, as stated (${JSON.stringify(lines('pub-card-limit'))})`);
  for (const [id, want] of wantBound) {
    const c = cardOf(id);
    const body = c && all(c).find(n => has(n, 'pub-info-body'));
    const det = c && all(c).find(n => n.tag === 'details' && has(n, 'pub-info'));
    if (!body || !rawText(body).includes(want)) p.push(`/: the ${id} card's ⓘ does not print its detail "${want.slice(0, 40)}…" in the served page`);
    if (det && attr(det, 'open') !== null) p.push(`/: the ${id} card's ⓘ is served open`);
    if (c && sight(c).includes(want)) p.push(`/: the ${id} card shows its detail in sight, not only in the ⓘ`);
    const lim = (wantLimit.find(([x]) => x === id) || [])[1];
    if (body && lim && rawText(body).includes(lim.replace(/\.$/, ''))) p.push(`/: the ${id} card's ⓘ repeats the limit in sight ("${lim}")`);
    const said = body ? rawText(body).replace(/\s+/g, ' ').trim() : '';
    if (body && said !== `${want} Data sources · What the labels mean`) p.push(`/: the ${id} card's ⓘ is not its detail and its two links alone: "${said.slice(0, 160)}"`);
    /* rawText, not sight: the ⓘ is served closed, and sight leaves a closed <details> out. */
    if (body && !all(body).some(n => n.tag === 'a' && attr(n, 'href') === wantSrc[id] && rawText(n).trim() === 'Data sources')) p.push(`/: the ${id} card's ⓘ links no "Data sources" at ${wantSrc[id]}`);
  }
  const scanNote = cardOf('scanner') && all(cardOf('scanner')).find(n => has(n, 'pub-info-body'));
  if (!scanNote || !/this site ships no prices/.test(rawText(scanNote))) p.push('/: the Scanner card\'s ⓘ does not say "this site ships no prices"');
  const WANT = { equities: 'Beta', scanner: 'Beta', property: 'Available' };
  const badgeIn = (n) => { const b = n && all(n).find(x => has(x, 'status-badge')); return b ? sight(b) : null; };
  for (const [id, want] of Object.entries(WANT)) {
    const onHome = badgeIn(cardOf(id));
    if (onHome !== want) p.push(`/: the ${id} badge reads ${JSON.stringify(onHome)}, not "${want}"`);
  }
  /* QT-SCOPE-02 (the owner's scope direction, 1 Nov 2026): the first view names only what exists.
     "Business Intelligence" is not in the homepage's main, the header, /app's "Choose a tool" or
     /how-it-works above its one "Not built yet" line; that line is the page's only mention, short,
     and below the three products' sections. */
  if (hm && all(hm).some(n => has(n, 'pub-soon'))) p.push('/: the line for the unbuilt product (.pub-soon) is back under the cards');
  if (hm && /Business Intelligence|Plan my business/.test(rawText(hm))) p.push('/: the homepage\'s main names the unbuilt product');
  {
    const hdr = (home.match(/<nav class="pubnav" id="pubnav"[\s\S]*?<\/nav>/) || [''])[0];
    if (/Business Intelligence|Plan my business/.test(hdr)) p.push('/: the header names the unbuilt product');
    const app = got.get('/app')?.body || (await getAll(['/app'])).get('/app')?.body || '';
    const am = mainOf(app);
    const ch = am && all(am).find(n => attr(n, 'id') === 'dash-tools-hd');
    const chSec = ch && all(am).find(n => n.tag === 'section' && all(n).includes(ch));
    if (am && /Business Intelligence|Plan my business/.test(rawText(chSec || am))) p.push('/app: "Choose a tool" names the unbuilt product');
    const hiwBody = (await getAll(['/how-it-works'])).get('/how-it-works')?.body || '';
    const hm2 = mainOf(hiwBody);
    const mine = hm2 ? all(hm2) : [];
    const line = mine.find(n => has(n, 'hiw-unbuilt'));
    if (!hm2) p.push('/how-it-works: no main');
    else if (!line) p.push('/how-it-works: no "Not built yet" line (.hiw-unbuilt)');
    else {
      const first = rawText(hm2).split(rawText(line))[0];
      if (/Business Intelligence|Plan my business/.test(first)) p.push('/how-it-works: the first view, above the "Not built yet" line, names the unbuilt product');
      if (!/^Not built yet: Business Intelligence/.test(rawText(line)) || wordsIn(rawText(line)).length > 25) p.push(`/how-it-works: the unbuilt line reads "${rawText(line)}", not one short "Not built yet" line`);
      const secs = mine.filter(n => n.tag === 'section' && /^hiw-(equities|scanner|property|business)$/.test(attr(n, 'id') || '')).map(n => attr(n, 'id'));
      if (JSON.stringify(secs) !== JSON.stringify(['hiw-equities', 'hiw-scanner', 'hiw-property'])) p.push(`/how-it-works: product sections ${JSON.stringify(secs)}, not the three that exist`);
      const toc = mine.find(n => has(n, 'hiw-toc'));
      if (toc && /Business/.test(rawText(toc))) p.push('/how-it-works: the contents list names the unbuilt product');
    }
  }
  /* QT-SCOPE-03 (the owner's scope direction, 1 Nov 2026): the completion lines.
     A filed company's page says its research is ready, naming the header's two real actions
     ("Add to watchlist" and "Compare"), under the identity header; a page served in the sample
     state says nothing of the sort (the calculator and the Lab on the untouched sample deal),
     and neither does an illustrative company's. The reader's own deals are judged in model-test. */
  {
    const co = (await getAll(['/company/aapl-apple-inc'])).get('/company/aapl-apple-inc')?.body || '';
    const line = all(T(co)).find(n => attr(n, 'id') === 'co-ready');
    /* The render is a first visit's: the seeded sample watchlist already holds Apple, so the line offers
       Compare alone, and the header's button says it is on the list. Either reading is held to its button. */
    const watchBtn = all(T(co)).find(n => attr(n, 'id') === 'co-watch');
    const onList = !!watchBtn && !/^Add to watchlist$/.test(rawText(watchBtn));
    const WANT_CO = `Your company research is ready. Review the data sources and assumptions, then ${onList ? '' : 'add it to a watchlist or '}compare it with other companies.`;
    if (!line || rawText(line) !== WANT_CO) p.push(`/company/aapl-apple-inc: the completion line reads ${line ? JSON.stringify(rawText(line)) : 'nothing'}, not "${WANT_CO}"`);
    const acts = all(T(co)).filter(n => attr(n, 'id') === 'co-watch' || (n.tag === 'a' && /^Compare$/.test(rawText(n))));
    if (acts.length < 2) p.push('/company/aapl-apple-inc: the completion line names "Add to watchlist" and "Compare", which are not both on the page');
    for (const path of ['/property', '/property/calculator']) {
      const body = (await getAll([path])).get(path)?.body || '';
      if (/id="(pc-ready|pc-q-ready|lab-ready)"/.test(body)) p.push(`${path}: a completion line is served on the untouched sample deal`);
    }
  }
  const hiw = got.get('/how-it-works')?.body || '';
  const hiwNodes = all(T(hiw));
  for (const [id, want] of Object.entries(WANT)) {
    const sec = hiwNodes.find(n => attr(n, 'id') === `hiw-${id}`);
    const st = sec && all(sec).find(n => has(n, 'hiw-product-status'));
    if (badgeIn(st) !== want) p.push(`/how-it-works: the ${id} badge reads ${JSON.stringify(badgeIn(st))}, not "${want}"`);
  }
  const foot = all(T(home)).find(n => attr(n, 'id') === 'footProducts');
  const footBadges = foot ? foot.kids.filter(k => k.tag === 'li').map(li => badgeIn(li)) : [];
  if (JSON.stringify(footBadges) !== JSON.stringify(Object.values(WANT))) p.push(`/: the footer's badges read ${JSON.stringify(footBadges)}, not ${JSON.stringify(Object.values(WANT))}`);
  /* 3.4 and N9 */
  const path = hm && all(hm).find(n => has(n, 'pub-path'));
  if (!path) p.push('/: no example path (.pub-path)');
  else {
    const text = sight(path);
    said.path = wordsIn(text).length;
    if (said.path > 50) p.push(`/: the example path is ${said.path} words, more than 50`);
    if (!/\bExample\b/.test(text)) p.push('/: the example path carries no "Example" label');
    const ols = all(path).filter(n => n.tag === 'ol');
    const counts = ols.map(o => all(o).filter(n => n.tag === 'a').length);
    if (JSON.stringify(counts) !== '[5,4]') p.push(`/: the example path's lists hold ${JSON.stringify(counts)} links, not two of 5 and 4`);
    const hrefs = [...new Set(ols.flatMap(o => all(o).filter(n => n.tag === 'a').map(n => attr(n, 'href'))))];
    const st = await getAll(hrefs);
    for (const h of hrefs) if (st.get(h)?.status !== 200) p.push(`/: the example path links ${h}, served ${described(st.get(h))}`);
    if (/\d/.test(text)) p.push(`/: the example path carries a digit: "${text.match(/.{0,20}\d.{0,20}/)[0]}"`);
    const tickers = new Set(companies.map(co => co.company.tk).filter(t => t && t.length > 1));
    const names = new Set(companies.map(co => co.company.name.split(/\s+/)[0]).filter(x => x.length > 3));
    const hit = text.split(/[\s,.]+/).find(t => tickers.has(t) || names.has(t));
    if (hit) p.push(`/: the example path names "${hit}", a ticker or a company`);
  }
  const homeText = pageText(home);
  const savedN = homeText.split('Saved in this browser').length - 1;
  const myData = hm ? all(hm).filter(n => n.tag === 'a' && attr(n, 'href') === '/my/data').length : 0;
  if (savedN !== 1 || myData !== 1) p.push(`/: "Saved in this browser" ${savedN} times and ${myData} links to /my/data in main, not one of each`);
  const journey = hiwNodes.find(n => attr(n, 'id') === 'hiw-journey');
  if (!journey || all(journey).filter(n => has(n, 'hiw-path-step')).length !== 5) p.push('/how-it-works#hiw-journey does not hold its five steps');
  /* 3.5 */
  const late = [];
  const pagesToCheck = [...statics, ...companies.map(co => co.path), params[0].replace(/:[A-Za-z]+/g, 'home-3a'), '/nope-for-home-3a'];
  const pg = await getAll(pagesToCheck);
  for (const path of pagesToCheck) {
    const r = pg.get(path);
    const at = Buffer.from(r?.body || '', 'utf8').indexOf('<div id="views"');
    if (at < 0 || at >= B.SERVED_VIEWS_BYTES) late.push(`${path} (${at < 0 ? 'none' : `byte ${at.toLocaleString('en')}`})`);
  }
  said.views = pagesToCheck.length;
  if (late.length) p.push(`<div id="views"> is not within the first 16kB of ${late.length} served page(s): ${late.slice(0, 6).join(', ')}${late.length > 6 ? ' …' : ''}`);
  const beforeH1 = pageText(home.slice(0, home.indexOf('<h1')));
  /* 'Saved work' is the public header's own link since 30 Oct 2026 (quick-wins fix 5), before the h1 by design; the sidebar's other names still are not. */
  for (const w of ['My Dashboard', 'Saved Models']) if (beforeH1.includes(w)) p.push(`/: "${w}" in its text before the h1`);
  if (pageText(got.get('/about')?.body || '').includes('My workspace')) p.push('/about: its text holds "My workspace"');
  const allowed = [P.title, P.oneLiner, P.description, P.lede, P.kicker].filter(Boolean);
  const variants = [];
  for (const path of statics) {
    const body = got.get(path)?.body || '';
    const metas = [...body.matchAll(/<meta (?:name|property)="(?:description|og:description|twitter:description|og:title|twitter:title)" content="([^"]*)">/g)].map(m => m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"'));
    let text = `${pageText(body)} ${metas.join(' ')} ${(/<title>([^<]*)<\/title>/.exec(body) || [])[1] || ''}`;
    for (const a of allowed) text = text.split(a).join(' ');
    /* "Research · Monitor" was the tagline until QTW-03 (22 Nov 2026); served anywhere now, it is the old one. */
    const m = /.{0,40}(decision workspace|market setups|evaluate property investments|Research · Monitor|Research · Test).{0,40}/i.exec(text);
    if (m) variants.push(`${path}: …${m[0].trim()}…`);
    const desc = /<p class="body foot-desc">([^<]*)<\/p>/.exec(body)?.[1];
    if (desc !== undefined && desc.replace(/&amp;/g, '&') !== P.oneLiner) variants.push(`${path}: the footer's line is "${desc}"`);
  }
  const hd = (k) => (new RegExp(`<meta (?:name|property)="${k}" content="([^"]*)">`).exec(home) || [])[1];
  if (![hd('description'), hd('og:description'), hd('twitter:description')].every(x => (x || '').replace(/&amp;/g, '&') === P.description)) variants.push(`/: its description, og:description and twitter:description are not POSITIONING's one description`);
  if (variants.length) p.push(`a positioning string served in another variant: ${variants.slice(0, 4).join(' · ')}${variants.length > 4 ? ` … and ${variants.length - 4} more` : ''}`);
  /* 3.6 */
  const budget = B.homeBudgets(home);
  budget.problems.forEach(x => p.push(`/ budgets: ${x}`));
  said.budget = budget.said;
  /* 3.8 */
  const visuals = cards.filter(c => all(c).some(n => n.tag === 'svg' && all(n).filter(x => attr(x, 'data-v') !== null).length >= 3) && all(c).some(n => has(n, 'pub-vis-src') && wordsIn(sight(n)).length));
  said.visuals = visuals.length;
  if (visuals.length < 2) p.push(`/: ${visuals.length} cards carry an <svg> of data marks with a source label, fewer than two`);
  let usj = null; try { usj = JSON.parse(got.get('/data/us.json')?.body || 'null'); } catch { usj = null; }
  const ser = usj && B.filedSeries(usj);
  const eq = cardOf('equities');
  if (!ser) p.push('/data/us.json: no Apple to compare the Equities columns with');
  else if (!eq) p.push('/: no Equities card');
  else {
    const marks = all(eq).filter(n => attr(n, 'data-fy') !== null);
    const bad = [];
    ser.years.forEach((fy, i) => {
      for (const [line, want] of [['rev', ser.rev[i]], ['ni', ser.ni[i]]]) {
        const m = marks.find(n => attr(n, 'data-fy') === String(fy) && attr(n, 'data-line') === line);
        if (!m || Number(attr(m, 'data-v')) !== want) bad.push(`FY${fy} ${line} ${m ? attr(m, 'data-v') : 'missing'} (filed ${want})`);
      }
    });
    if (marks.length !== ser.years.length * 2) bad.push(`${marks.length} columns for ${ser.years.length} years`);
    if (bad.length) p.push(`/: the Equities columns are not Apple's filed revenue and net income in the served data/us.json: ${bad.slice(0, 4).join('; ')}`);
    if (!/US\$/.test(sight(eq))) p.push('/: the Equities visual does not say US$');
    said.years = `${ser.years[0]}–${ser.years[ser.years.length - 1]}`;
  }
  const reads = /<html[^>]*data-served-reads="([^"]*)"/.exec(home)?.[1] || '';
  if (/baseCcy/.test(reads)) p.push(`/: its served reads name the base currency (${reads})`);
  const sc = cardOf('scanner');
  /* 30 Oct 2026 (the audit's real example output): the card's preview is the
     engine's evaluation on a generated series, so its figure carries digits —
     the 50 of EMA 50, the bar's number, and the values in the three evaluated
     conditions, which the scanner-first-view check below holds to the engine.
     Nowhere else on the card is there a digit: no count, no date. */
  const scFig = sc ? all(sc).find(n => n.tag === 'figure') : null;
  const scOut = sc ? (sight(sc, n => n.tag === 'figure').match(/\d+/g) || []) : ['no card'];
  if (scOut.length) p.push(`/: the Scanner card carries digits outside its figure: ${scOut.join(', ')}`);
  const scIn = scFig ? (sight(scFig, n => has(n, 'pub-scan-conds')).match(/\d+/g) || []) : ['no figure'];
  if (scIn.some(d => d !== '50' && d !== '66')) p.push(`/: the Scanner card's figure carries digits other than the 50 and the bar number (conditions apart): ${scIn.join(', ')}`);
  if (/\b(matched|approaching|watching)\b/i.test(sight(hm || { kids: [] }))) p.push('/: "matched", "approaching" or "watching" on the homepage');
  /* N8 */
  const pr = got.get('/pricing')?.body || '';
  const pm = mainOf(pr);
  const pmText = pm ? sight(pm) : '';
  const h1At = pmText.indexOf('What is free now, and what paid plans would add'), buyAt = pmText.indexOf('Paid plans are not on sale and have no prices yet');
  const pcards = pm ? all(pm).filter(n => n.tag === 'article' && has(n, 'plan-concept')) : [];
  const firstCard = pcards[0] ? pmText.indexOf(sight(pcards[0]).slice(0, 12)) : -1;
  if (h1At < 0 || buyAt < 0 || (firstCard >= 0 && (h1At > firstCard || buyAt > firstCard))) p.push('/pricing: the h1 and "Paid plans are not on sale and have no prices yet" do not both come before the cards');
  if (!pmText.includes('No payment is taken anywhere in this build')) p.push('/pricing: "No payment is taken anywhere in this build" is gone');
  /* No price figure on the served page (the owner, 27 Oct 2026): prices appear only for a product that can be bought. */
  if (/RM\s?\d/.test(pageText(pr))) p.push(`/pricing: the served page shows a price figure: "${(/.{0,30}RM\s?\d.{0,30}/.exec(pageText(pr)) || [''])[0]}"`);
  if (/proposed price/i.test(pageText(pr))) p.push('/pricing: the served page says "proposed price"');
  if (pcards.length !== 3) p.push(`/pricing: ${pcards.length} concept cards, not three`);
  for (const c of pcards) {
    const name = sight(all(c).find(n => n.tag === 'h3') || { kids: [] });
    const w = wordsIn(sight(c, n => n.tag === 'h3')).length;
    if (w > 20) p.push(`/pricing: the ${name} card is ${w} words besides its name, more than 20`);
    if (!/Not on sale|Free now/.test(sight(c))) p.push(`/pricing: the ${name} card says neither "Not on sale" nor "Free now"`);
    if (all(c).some(n => n.tag === 'a' || n.tag === 'button' || attr(n, 'data-inert') === 'button' || has(n, 'btn'))) p.push(`/pricing: the ${name} card holds a link or a button`);
  }
  const det = pm && all(pm).find(n => n.tag === 'details' && attr(n, 'id') === 'plan-compare');
  if (!det || attr(det, 'open') !== null || !/Compare details/.test(sight(det.kids.find(k => k.tag === 'summary') || { kids: [] }))) p.push('/pricing: no closed "Compare details"');
  if (pm && all(pm).some(n => has(n, 'btn-primary'))) p.push('/pricing: a btn-primary in main');
  const buttons = pm ? all(pm).filter(n => n.tag === 'button' || attr(n, 'data-inert') === 'button' || has(n, 'btn')) : [];
  if (buttons.some(b => !det || !all(det).includes(b))) p.push(`/pricing: ${buttons.filter(b => !det || !all(det).includes(b)).length} button(s) in main outside "Compare details"`);
  said.pricing = pm ? wordsIn(sight(pm)).length : null;
  if (said.pricing > 300) p.push(`/pricing: ${said.pricing} words in main outside the closed details, more than 300`);
  const cov = pageText(pr).split('It is not a complete listing of either market').length - 1;
  if (cov !== 1) p.push(`/pricing: the coverage line ${cov} times, not once`);
  const noSale = [];
  for (const path of statics) {
    const m = mainOf(got.get(path)?.body || '');
    if (!m) continue;
    for (const a of all(m).filter(n => n.tag === 'a' && attr(n, 'href') === '/pricing')) {
      /* A link inside a closed <details> is not in sight (the status page's register, Day-10 IW-21). */
      let cl = a.parent; while (cl && !(cl.tag === 'details' && attr(cl, 'open') === null)) cl = cl.parent;
      if (cl) continue;
      let blk = a.parent; while (blk && !/^(p|li|section|article|div)$/.test(blk.tag)) blk = blk.parent;
      while (blk && blk.parent && blk.tag !== '#root' && wordsIn(sight(blk)).length < 6) blk = blk.parent;
      if (!/not on sale/i.test(blk ? sight(blk) : '')) noSale.push(`${path}: "${sight(a)}"`);
    }
  }
  if (noSale.length) p.push(`a link to /pricing with no "not on sale" beside it: ${noSale.join(', ')}`);
  /* N2a (D17) */
  const PROPERTY_NOTE = 'Computed from the figures you enter; the starting deal and the sample projects’ transactions are synthetic and labelled so, and fee lines not yet verified are marked as placeholders.';
  said.qual = [];
  for (const path of ['/', '/property', '/property/calculator', '/how-it-works', '/about', '/status']) {
    const body = got.get(path)?.body || (await get(path)).body || '';
    const nodes = all(T(body));
    const badges = nodes.filter(n => has(n, 'status-live') && attr(n, 'title') === PROPERTY_NOTE && B.inSight(n));
    const quals = nodes.filter(n => has(n, 'pbadge-q') && sight(n) === 'Your figures, sample to start');
    const beside = badges.filter(b => { const i = b.parent.kids.indexOf(b); return has(b.parent, 'pbadge') && b.parent.kids.slice(i + 1).some(k => has(k, 'pbadge-q') && sight(k) === 'Your figures, sample to start'); });
    said.qual.push(`${path} ${badges.length}`);
    if (!badges.length) p.push(`${path}: serves no Property Available badge in sight`);
    if (beside.length !== badges.length || quals.length !== badges.length) p.push(`${path}: ${badges.length} Property Available badges, ${beside.length} with "Your figures, sample to start" in sight beside them, ${quals.length} qualifiers`);
  }
  judge(p, `the homepage cleanup as served: the strip a <details> on ${said.strips} pages, the warning and "No licensed prices" in its summary, Research mode and the links in its Details; the hero ${said.hero} words with one action; three cards, each 12 words or fewer outside its outcome and a limit line of 8 or fewer, one link outside the figure and the ⓘ, the long limit printed in the ⓘ, described by qualifier and note, the Property card to /property/calculator with no second link, badges Beta · Beta · Live · Coming soon on /, /how-it-works and the footer; the example path ${said.path} words, 5 and 4 links served 200, no digit or name; #views within 16kB on ${said.views} pages; one variant of each positioning string; budgets ${JSON.stringify(said.budget)}; ${said.visuals} visuals, Apple's ${said.years} columns as filed; /pricing ${said.pricing} words outside "Compare details", three cards, no button outside it; Property's qualifier beside every Live badge (${said.qual.join(', ')})`,
    'the homepage cleanup (plan 3.1–3.6, 3.8, N8, N9, D17) is not served as accepted');
}
/* ---- end home-3a ---- */

/* ---- scanner-first-view ---- */
/* THE SCANNER'S FIRST VIEW AND ITS EXAMPLE, AS SERVED (the 5 Oct audit's
   N5a and N5b; the owner's decision D14c, constrained). /app/scanner with
   no files open, read as a fetch reads it (in sight: not .sr-only, not
   [hidden], not inside a closed <details> but its summary — build.mjs's
   sightText, the measure homeBudgets uses; a word is wordsIn's):
   N5a  "node scanner/scan.mjs" and every data/*.json name are served only
        inside the closed <details> "Advanced: run locally",
        which also holds the three commands and the eight file names — but
        for an Unavailable badge's own note (.tool-off: its title and its
        screen-reader words name the file it lacks, and the badge stays as
        it is); "No scan recorded" and "by design,
        not by fault" are in sight, and so are four Unavailable badges (the
        tab bar's three and step 4's "Alert history"; step 2's own badge went
        on 30 Oct 2026, see scanner-four-steps);
   N5b  on /app/scanner and on /how-it-works#hiw-scanner, one <figure>:
        its caption "Example — generated series, not a market’s prices",
        the Illustrative badge linking /data-sources#kinds, an <svg> path of
        66 points (series A's closes, bars 1–66), the setup's three
        conditions in the engine's own words at bar 66 — scanEvaluate on
        scanFixture, from the engine in index.html — each Held or Not held,
        series B "Not held; RSI cannot be computed on a flat series.", and
        "Shows how a rule is evaluated — not whether it works, and nothing
        about any market."; inside it no date (YYYY-MM-DD), no "RM", "US$"
        or "$", no symbol of the instruments registry or of a filed company,
        none of "approaching", "watching", "signal", "buy" or "sell", and no
        state but Held, Not held and Unavailable — in its words and in its
        attributes;
        no "N match", "N matches" or "N matched" anywhere on either page;
        /app/scanner's <main> 300 words or fewer in sight (499 on 8763a283);
        /how-it-works no longer says "No example match is shown here".
   Each fails on 8763a283, which served no example and the commands, the
   file names and the run log's path in sight. */
{
  const B = await import('./build.mjs');
  const { loadEngine } = await import('./scanner/scan.mjs');
  const E = await loadEngine(join(ROOT, 'index.html'));
  const p = [], said = {};
  const all = B.allOf, has = B.hasClass, attr = B.attrOf, sight = B.sightText;
  const rawText = (n) => { let o = ''; const w = (x) => { for (const k of x.kids || []) { if (k.tag === '#text') o += k.text; else { o += ' '; w(k); } } }; w(n); return decode(o).replace(/\s+/g, ' ').trim(); };
  const attrsText = (n) => [n, ...all(n)].map(x => [...String(x.raw || '').matchAll(/\s[\w:-]+="([^"]*)"/g)].map(m => decode(m[1])).join(' ')).join(' ');
  const apos = (s) => String(s).replace(/[’‘]/g, "'");
  /* What the engine says at bar 66 of series A and of series B. */
  const fx = E.scanFixture(), setup = E.scanNormaliseSetup(fx.setup), C = E.scanCache();
  const barsOf = (sym) => E.scanBars(fx.history, sym, { timeframe: '1D', now: fx.now, calendar: E.scanCalendar(fx.history, [], null) });
  const A = barsOf('MATCH'), Bb = barsOf('FLAT');
  const rA = E.scanEvaluate(setup.ruleTree, A, { cache: C }), rB = E.scanEvaluate(setup.ruleTree, Bb, { cache: C });
  const WORD = { MET: 'Held', NOT_MET: 'Not held', UNAVAILABLE: 'Unavailable' };
  /* The registry's symbols and aliases, and every filed company's. */
  const reg = JSON.parse(read('data/instruments.json')).instruments || [];
  const us = JSON.parse(read('data/us.json')).results || [];
  const SYMBOLS = [...new Set([...reg.flatMap(e => [e.symbol, ...(e.aliases || [])]), ...us.map(c => c.id)].filter(Boolean).map(String))];
  const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const symbolIn = (t) => SYMBOLS.find(s => new RegExp(`(?<![\\w!:/=])${reEsc(s)}(?![\\w!])`).test(t)) || null;
  const got = await getAll(['/', '/app/scanner', '/how-it-works']);
  const figureProblems = (path, root) => {
    const figs = all(root).filter(n => n.tag === 'figure' && has(n, 'scan-ex'));
    if (figs.length !== 1) { p.push(`${path}: ${figs.length} example figures (figure.scan-ex), not one`); return; }
    const f = figs[0];
    if (!B.inSight(f)) p.push(`${path}: the example figure is not in sight`);
    const cap = all(f).find(n => n.tag === 'figcaption');
    const capT = cap ? apos(rawText(cap)) : '';
    if (!capT.includes("Example — generated series, not a market's prices")) p.push(`${path}: the figure's caption is "${capT.slice(0, 90)}", not "Example — generated series, not a market’s prices"`);
    const badge = all(f).find(n => n.tag === 'a' && has(n, 'kind-badge') && has(n, 'kind-illustrative'));
    if (!badge || attr(badge, 'href') !== '/data-sources#kinds' || rawText(badge) !== 'Illustrative') p.push(`${path}: the figure carries no Illustrative badge linking /data-sources#kinds`);
    const svg = all(f).find(n => n.tag === 'svg');
    const close = svg && all(svg).find(n => n.tag === 'path' && has(n, 'scan-ex-close'));
    const pts = close ? (attr(close, 'd') || '').match(/[ML]\s*-?[\d.]+[ ,]-?[\d.]+/g)?.length || 0 : 0;
    said[`${path} points`] = pts;
    if (pts !== 66) p.push(`${path}: the figure's svg path of series A's closes has ${pts} points, not 66`);
    const lis = all(f).filter(n => n.tag === 'li' && has(n, 'scan-ex-c'));
    if (lis.length !== rA.conditions.length) p.push(`${path}: ${lis.length} condition lines, not the setup's ${rA.conditions.length}`);
    lis.forEach((li, i) => {
      const c = rA.conditions[i];
      const text = rawText(all(li).find(n => has(n, 'scan-ex-x')) || { kids: [] });
      const state = rawText(all(li).find(n => has(n, 'scan-ex-s')) || { kids: [] });
      if (!c || text !== c.text) p.push(`${path}: condition ${i + 1} reads "${text}", where the engine says "${c?.text}"`);
      if (!c || state !== WORD[c.state] || attr(li, 'data-state') !== c.state) p.push(`${path}: condition ${i + 1} is marked "${state}" (${attr(li, 'data-state')}), where the engine says ${c?.state}`);
      if (!['Held', 'Not held'].includes(state)) p.push(`${path}: condition ${i + 1} at bar 66 is "${state}", not Held or Not held`);
    });
    const verdict = all(f).find(n => has(n, 'scan-ex-v'));
    if (!verdict || rawText(verdict) !== WORD[rA.state] || attr(verdict, 'data-state') !== rA.state) p.push(`${path}: the verdict at bar 66 reads "${verdict ? rawText(verdict) : ''}", where the engine says ${rA.state}`);
    const bLine = all(f).find(n => has(n, 'scan-ex-b'));
    const bT = bLine ? rawText(bLine) : '';
    const rsiB = rB.conditions.find(c => c.leftLabel === 'RSI14' || /^RSI/.test(c.text));
    if (!bT.includes('Not held; RSI cannot be computed on a flat series.') || rB.state !== 'NOT_MET' || rsiB?.state !== 'UNAVAILABLE') p.push(`${path}: series B reads "${bT}" (the engine: ${rB.state}, RSI ${rsiB?.state})`);
    const note = all(f).find(n => has(n, 'scan-ex-note'));
    if (!note || rawText(note) !== 'Shows how a rule is evaluated — not whether it works, and nothing about any market.') p.push(`${path}: the figure does not say "Shows how a rule is evaluated — not whether it works, and nothing about any market."`);
    /* Nothing inside it that a market's page would carry. */
    const inside = `${rawText(f)} ${attrsText(f)}`;
    const date = inside.match(/[0-9]{4}-[0-9]{2}-[0-9]{2}/);
    if (date) p.push(`${path}: a date inside the figure (${date[0]})`);
    const money = inside.match(/\bRM\b|US\$|\$/);
    if (money) p.push(`${path}: "${money[0]}" inside the figure`);
    const sym = symbolIn(inside);
    if (sym) p.push(`${path}: the symbol ${sym} inside the figure`);
    const banned = inside.match(/\b(approaching|watching|signal|buy|sell)\b/i);
    if (banned) p.push(`${path}: "${banned[0]}" inside the figure`);
    const states = all(f).filter(n => attr(n, 'data-state') !== null);
    for (const s of states) {
      if (!['MET', 'NOT_MET', 'UNAVAILABLE'].includes(attr(s, 'data-state'))) p.push(`${path}: a state "${attr(s, 'data-state')}" inside the figure`);
      const w = rawText(s.tag === 'li' ? (all(s).find(n => has(n, 'scan-ex-s')) || s) : s);
      if (!['Held', 'Not held', 'Unavailable'].includes(w)) p.push(`${path}: a state reads "${w}" inside the figure`);
    }
    said[`${path} states`] = states.length;
  };
  for (const [path, r] of got) {
    if (r.status !== 200) { p.push(`${path}: ${described(r)}`); continue; }
    const counts = r.body.match(/[0-9]+ (match|matches|matched)\b/gi);
    if (counts) p.push(`${path}: "${counts[0]}" on the page`);
  }
  /* /app/scanner. */
  const sc = got.get('/app/scanner');
  if (sc?.status === 200) {
    const main = all(B.htmlTree(sc.body)).find(n => n.tag === 'main');
    if (!main) p.push('/app/scanner: no <main>');
    else {
      figureProblems('/app/scanner', main);
      const run = all(main).filter(n => n.tag === 'details' && attr(n, 'open') === null && /^Advanced: run locally/.test(sight(n.kids.find(k => k.tag === 'summary') || { kids: [] })));
      /* The 30 Oct 2026 audit: the fold's summary reads "Advanced: run the
         worker on your computer" (it read
         "Run locally"). */
      if (run.length !== 1) p.push(`/app/scanner: ${run.length} closed <details> "Advanced: run locally", not one`);
      const fold = run[0] ? rawText(run[0]) : '';
      for (const want of ['How the scan runs', 'node scanner/scan.mjs', 'node ingest/daily.mjs', 'node scanner/scan.mjs --status',
        'scan-runs, scan-alerts, scan-setups, price-history, price-adjustments, scan-control, scan-deliveries, ingest-runs'])
        if (!fold.includes(want)) p.push(`/app/scanner: the closed <details> does not hold "${want}"`);
      /* Every run of words that names a command or a data file: inside the
         <details>, or an Unavailable badge's own note. */
      const texts = [];
      const walk = (n, inRun, inBadge) => { for (const k of n.kids || []) { if (k.tag === '#text') texts.push({ t: decode(k.text), inRun, inBadge }); else walk(k, inRun || run.includes(k), inBadge || has(k, 'tool-off')); } };
      walk(main, false, false);
      const loose = texts.filter(x => !x.inRun && !x.inBadge && /node scanner\/scan\.mjs|data\/[\w.-]+\.json/.test(x.t));
      said.loose = loose.length;
      loose.slice(0, 4).forEach(x => p.push(`/app/scanner: outside the closed <details>: "${x.t.trim().slice(0, 100)}"`));
      const seen = sight(main);
      for (const want of ['No scan recorded', 'by design, not by fault']) if (!seen.includes(want)) p.push(`/app/scanner: "${want}" is not in sight`);
      const unav = all(main).filter(n => has(n, 'status-badge') && has(n, 'status-unavailable') && B.inSight(n) && rawText(n) === 'Unavailable');
      said.unavailable = unav.length;
      if (unav.length < 4) p.push(`/app/scanner: ${unav.length} Unavailable badges in sight, not the four`);
      said.words = B.wordsIn(seen).length;
      if (said.words > 300) p.push(`/app/scanner: ${said.words} words in sight in <main>, more than 300`);
    }
  }
  /* / — the Scanner card's preview (the 30 Oct 2026 audit: "a genuine, clearly
     labelled example of what they will obtain"). It was chips and grey
     placeholder rows; it is now the engine's own evaluation of the example
     setup on its generated series, drawn into the served page: the verdict at
     bar 66 and each condition with its values and state, word for word what
     the engine says above (rA), the series' 66 closes, and the dashboard's
     label. All three previews open with one "Example output" caption. */
  const hm = got.get('/');
  if (hm?.status === 200) {
    const home = all(B.htmlTree(hm.body)).find(n => n.tag === 'main');
    const cardsH = home ? all(home).filter(n => n.tag === 'article' && has(n, 'pub-card')) : [];
    const firstEl = (n) => n.kids.find(k => k.tag !== '#text');
    for (const c of cardsH) {
      const fg = all(c).find(n => n.tag === 'figure');
      const eg = fg && firstEl(fg);
      if (!eg || !has(eg, 'pub-vis-eg') || rawText(eg) !== 'Example output') p.push(`/: the ${attr(c, 'data-product')} preview does not open with the "Example output" caption (it opens with ${eg ? `"${rawText(eg).slice(0, 40)}"` : 'nothing'})`);
    }
    said.homeCaptions = cardsH.length;
    if (cardsH.length !== 3) p.push(`/: ${cardsH.length} product cards, not three`);
    const sc = cardsH.find(c => attr(c, 'data-product') === 'scanner');
    const fig = sc && all(sc).find(n => n.tag === 'figure');
    if (!fig) p.push('/: the Scanner card has no preview figure');
    else {
      if (all(fig).some(n => has(n, 'pub-record') || has(n, 'pub-record-row') || has(n, 'pub-chip') || has(n, 'pub-rule') || has(n, 'pub-vis-empty'))) p.push('/: the Scanner preview still draws the mock-up (starting-rule chips, placeholder rows or the empty record)');
      const lis = all(fig).filter(n => n.tag === 'li' && has(n, 'scan-ex-c'));
      if (lis.length !== rA.conditions.length) p.push(`/: the Scanner preview has ${lis.length} evaluated conditions, not the engine's ${rA.conditions.length}`);
      lis.forEach((li, i) => {
        const c = rA.conditions[i];
        const text = rawText(all(li).find(n => has(n, 'scan-ex-x')) || { kids: [] });
        const state = rawText(all(li).find(n => has(n, 'scan-ex-s')) || { kids: [] });
        if (!c || text !== c.text) p.push(`/: the Scanner preview's condition ${i + 1} reads "${text}", where the engine says "${c?.text}"`);
        if (!c || state !== WORD[c.state] || attr(li, 'data-state') !== c.state) p.push(`/: the Scanner preview's condition ${i + 1} is "${state}" (${attr(li, 'data-state')}), where the engine says ${c?.state}`);
      });
      const vd = all(fig).find(n => has(n, 'pub-scan-verdict'));
      const vt = vd ? rawText(vd) : '';
      if (vt !== `The rule at bar ${A.closes.length} ${WORD[rA.state]}`) p.push(`/: the Scanner preview's verdict reads "${vt}", where the engine says "The rule at bar ${A.closes.length} ${WORD[rA.state]}"`);
      const close = all(fig).find(n => n.tag === 'path' && has(n, 'scan-ex-close'));
      const pts = close ? (attr(close, 'd') || '').match(/[ML]\s*-?[\d.]+[ ,]-?[\d.]+/g)?.length || 0 : 0;
      if (pts !== A.closes.length) p.push(`/: the Scanner preview's series has ${pts} points, not the generated series' ${A.closes.length}`);
      const src = all(fig).find(n => has(n, 'pub-vis-src'));
      const badge = src && all(src).find(n => n.tag === 'a' && has(n, 'kind-badge') && has(n, 'kind-illustrative'));
      if (!src || !badge || !apos(rawText(src)).includes("Generated series, not a market's prices")) p.push(`/: the Scanner preview's label is "${src ? rawText(src) : ''}", not Illustrative · generated series, not a market's prices`);
      const inside = `${rawText(fig)} ${attrsText(fig)}`;
      const date = inside.match(/[0-9]{4}-[0-9]{2}-[0-9]{2}/);
      if (date) p.push(`/: a date inside the Scanner preview (${date[0]})`);
      const sym = symbolIn(inside);
      if (sym) p.push(`/: the symbol ${sym} inside the Scanner preview`);
      const banned = inside.match(/\b(approaching|watching|matched|signal|buy|sell|live|works)\b/i);
      if (banned) p.push(`/: "${banned[0]}" inside the Scanner preview`);
      said.homeConds = lis.length;
    }
  }
  /* /how-it-works#hiw-scanner. */
  const hw = got.get('/how-it-works');
  if (hw?.status === 200) {
    const sec = all(hiwOpened(B, B.htmlTree(hw.body), p)).find(n => attr(n, 'id') === 'hiw-scanner');
    if (!sec) p.push('/how-it-works: no #hiw-scanner');
    else figureProblems('/how-it-works#hiw-scanner', sec);
    if (/No example match is shown here/.test(hw.body)) p.push('/how-it-works: still says "No example match is shown here"');
  }
  judge(p, `the Scanner's first view (N5a, N5b, D14c): /app/scanner ${said.words} words in sight (≤300), the commands and the data files only in the closed "Advanced: run locally" fold or an Unavailable badge's note, "No scan recorded" and "by design, not by fault" in sight with ${said.unavailable} Unavailable badges; one example figure there and on /how-it-works#hiw-scanner — "Example — generated series, not a market’s prices", Illustrative to /data-sources#kinds, ${said['/app/scanner points']} points, the engine's three conditions at bar 66 word for word, series B Not held for RSI on a flat series, the caption — with no date, currency, registry symbol, banned word or other state in it; no "N match" on either page; and on / the Scanner card's preview is the same evaluation (${said.homeConds} conditions, verdict, series and label) with no mock-up part, and "Example output" opens each of the ${said.homeCaptions} previews`,
    'the Scanner\'s first view and its example (N5a, N5b) are not served as accepted');
}
/* ---- end scanner-first-view ---- */

/* ---- scanner-four-steps ---- */
/* THE SCANNER'S FOUR STEPS, AS SERVED (QT-D15-03, 28 Oct 2026). What works
   here (saving rules) is told apart from what needs the worker on the
   reader's computer (scanning). /app/scanner, read as a fetch reads it:
   (a) four steps in order — Create a rule setup, Price history, Run locally,
       Review recorded results — each with its state: "None yet", "None
       supplied — this site ships no prices" (never a 0; tagged "You supply
       it", with no red Unavailable badge and one line saying what the worker
       reads: the 30 Oct 2026 audit), "Not available to download yet", "No
       scan recorded";
   (b) one .btn-primary in <main>, "Create a setup", in step 1;
   (c) the closed <details id="scan-run"> "Advanced: run locally", and step 3 links to it;
   (d) the lede says the site does not run scans or supply prices and the
       worker is not available to download;
   and the four steps come before the example figure and the details. */
{
  const B = await import('./build.mjs');
  const p = [], said = {};
  const all = B.allOf, has = B.hasClass, attr = B.attrOf;
  const rawText = (n) => { let o = ''; const w = (x) => { for (const k of x.kids || []) { if (k.tag === '#text') o += k.text; else { o += ' '; w(k); } } }; w(n); return decode(o).replace(/\s+/g, ' ').trim(); };
  const got = await getAll(['/app/scanner']);
  const r = got.get('/app/scanner');
  if (r?.status !== 200) p.push(`/app/scanner: ${described(r)}`);
  else {
    const main = all(B.htmlTree(r.body)).find(n => n.tag === 'main');
    if (!main) p.push('/app/scanner: no <main>');
    else {
      const nodes = all(main);
      const steps = nodes.filter(n => n.tag === 'li' && has(n, 'scan-step'));
      said.steps = steps.length;
      const TITLES = ['Create a rule setup', 'Price history', 'Run locally', 'Review recorded results'];
      const title = (li) => rawText(all(li).find(n => n.tag === 'strong') || { kids: [] });
      const state = (li) => rawText(all(li).find(n => has(n, 'scan-step-s')) || { kids: [] });
      if (steps.length !== 4 || steps.some((li, i) => title(li) !== TITLES[i])) p.push(`/app/scanner: the steps read ${JSON.stringify(steps.map(title))}, not ${JSON.stringify(TITLES)} in that order`);
      else {
        if (!/^None yet\b/.test(state(steps[0]))) p.push(`/app/scanner: step 1 reads "${state(steps[0])}", not "None yet"`);
        const s2 = state(steps[1]);
        const badge = all(steps[1]).find(n => has(n, 'status-badge'));
        const tag2 = rawText(all(steps[1]).find(n => has(n, 'scan-step-tag')) || { kids: [] });
        if (badge || tag2 !== 'You supply it' || !s2.includes('None supplied — this site ships no prices') || /\b0\b/.test(s2)) p.push(`/app/scanner: step 2 reads "${s2}" (tag "${tag2}", badge ${!!badge}), not "You supply it" · "None supplied — this site ships no prices" with no badge (and never a 0)`);
        /* What the worker reads, as the engine reads it (scanBars: a close
           per date, each of volume and open, high, low optional) — and no
           file name, no "Live", no promise of an import. */
        if (!s2.includes('The worker reads your price history on your own computer: for each symbol, a close for each date, and optionally open, high, low and volume')) p.push(`/app/scanner: step 2 does not say what the worker reads: "${s2}"`);
        if (/\bdata\/[\w.-]+\.json\b|\bLive\b|\b(import|upload|download) (your|a|the) /i.test(s2)) p.push(`/app/scanner: step 2 names a data file, says "Live", or promises an import: "${s2}"`);
        if (!/Not available to download yet/.test(state(steps[2]))) p.push(`/app/scanner: step 3 reads "${state(steps[2])}", not "Not available to download yet"`);
        if (!/^No scan recorded\b/.test(state(steps[3]))) p.push(`/app/scanner: step 4 reads "${state(steps[3])}", not "No scan recorded"`);
        const link = all(steps[2]).find(n => n.tag === 'a');
        if (!link || attr(link, 'href') !== '#scan-run') p.push('/app/scanner: step 3 does not link to #scan-run');
        const prim = nodes.filter(n => has(n, 'btn-primary'));
        said.primaries = prim.length;
        if (prim.length !== 1 || rawText(prim[0]) !== 'Create a setup' || !all(steps[0]).includes(prim[0])) p.push(`/app/scanner: ${prim.length} .btn-primary in <main> (${prim.map(rawText).join(', ')}), not one "Create a setup" in step 1`);
        const det = nodes.find(n => n.tag === 'details' && attr(n, 'id') === 'scan-run');
        const sum = det && det.kids.find(k => k.tag === 'summary');
        if (!det || attr(det, 'open') !== null || !sum || rawText(sum) !== 'Advanced: run locally') p.push('/app/scanner: no closed <details id="scan-run"> headed "Advanced: run locally"');
        else if (!rawText(det).includes('node scanner/scan.mjs')) p.push('/app/scanner: the "Advanced: run locally" fold does not hold the worker\'s commands');
        const at = (n) => nodes.indexOf(n);
        const fig = nodes.find(n => n.tag === 'figure' && has(n, 'scan-ex'));
        if (!fig || at(fig) < at(steps[3]) || (det && at(det) < at(steps[3]))) p.push('/app/scanner: the four steps do not come before "Run locally" and the example figure');
        const lede = rawText(nodes.find(n => has(n, 'page-lede')) || { kids: [] }) + ' ' + rawText(nodes.find(n => has(n, 'page-note')) || { kids: [] });
        said.lede = lede.length;
        /* QT-D18-02 (31 Oct 2026): the lede and the one limitation, in the owner's words, and the limitation once in the page's sight. */
        const ledeOnly = rawText(nodes.find(n => has(n, 'page-lede')) || { kids: [] }), noteOnly = rawText(nodes.find(n => has(n, 'page-note')) || { kids: [] });
        if (ledeOnly !== 'Create and save rules for checking price history you supply.' || noteOnly !== 'The website does not run scans or supply prices. The local worker is not available to download yet.') p.push(`/app/scanner: the head reads "${ledeOnly}" / "${noteOnly}", not the owner's lede and single limitation`);
        const said2 = (rawText(main).match(/does not run scans or supply prices/g) || []).length;
        if (said2 !== 1) p.push(`/app/scanner: "does not run scans or supply prices" is in the page ${said2} times, not once`);
        if (!/does not run scans or supply prices/.test(lede) || !/not available to download yet/.test(lede)) p.push(`/app/scanner: the lede reads "${lede.slice(0, 120)}", not that this website runs no scans and supplies no prices and the worker is not available to download`);
      }
    }
  }
  judge(p, `the Scanner's four steps (QT-D15-03): ${said.steps} steps in order (Create a rule setup → Price history → Run locally → Review recorded results), None yet · You supply it, "None supplied — this site ships no prices" · Not available to download yet · No scan recorded, step 3 linking the closed "Advanced: run locally" fold, ${said.primaries} .btn-primary in <main> (Create a setup, in step 1), the lede and the note under it saying the site runs no scans and supplies no prices and the worker is not available to download`,
    'the Scanner\'s four steps (QT-D15-03) are not served as accepted');
}
/* ---- end scanner-four-steps ---- */

/* ---- scanner-setups-first-use ---- */
/* THE SETUPS PAGE'S FIRST USE, AS SERVED (the 30 Oct 2026 audit: "lead with
   'Create a setup'… place local-worker commands in an advanced section").
   /app/scanner/setups for a visitor with nothing saved, read as a fetch
   reads it:
   (a) the empty state with its "Create a setup" comes before every
       technical card;
   (b) one <details id="scan-advanced">, closed, headed "Advanced — …", holds
       "Add a TradingView bot’s signals", "Evaluate now" and the worker's file
       (the export), and none of those three headings is anywhere else on the
       page;
   (c) "What this will and will not do" comes after it, last;
   (d) the head's one primary is "Create a setup".
   Each fails on d8b209a37, which served the worker's file, the TradingView
   import and "Evaluate now" before the empty state, in no fold. */
{
  const B = await import('./build.mjs');
  const p = [], said = {};
  const all = B.allOf, has = B.hasClass, attr = B.attrOf;
  const rawText = (n) => { let o = ''; const w = (x) => { for (const k of x.kids || []) { if (k.tag === '#text') o += k.text; else { o += ' '; w(k); } } }; w(n); return decode(o).replace(/\s+/g, ' ').trim(); };
  const got = await getAll(['/app/scanner/setups']);
  const r = got.get('/app/scanner/setups');
  if (r?.status !== 200) p.push(`/app/scanner/setups: ${described(r)}`);
  else {
    const main = all(B.htmlTree(r.body)).find(n => n.tag === 'main');
    if (!main) p.push('/app/scanner/setups: no <main>');
    else {
      const nodes = all(main);
      const at = (n) => nodes.indexOf(n);
      const empty = nodes.find(n => has(n, 'scan-empty'));
      const adv = nodes.find(n => n.tag === 'details' && attr(n, 'id') === 'scan-advanced');
      const bound = nodes.find(n => n.tag === 'details' && has(n, 'scan-boundary'));
      const sum = adv && adv.kids.find(k => k.tag === 'summary');
      if (!empty) p.push('/app/scanner/setups: no empty state (.scan-empty)');
      if (!adv) p.push('/app/scanner/setups: no <details id="scan-advanced">');
      else {
        said.advanced = rawText(sum || { kids: [] });
        if (attr(adv, 'open') !== null) p.push('/app/scanner/setups: Advanced is open on arrival');
        if (!/^Advanced — /.test(said.advanced)) p.push(`/app/scanner/setups: Advanced is headed "${said.advanced}"`);
        const inside = rawText(adv);
        for (const want of ['Add a TradingView bot’s signals', 'Evaluate now', 'This browser and the worker’s file'])
          if (!inside.includes(want)) p.push(`/app/scanner/setups: Advanced does not hold "${want}"`);
        const ids = ['scan-bot', 'scan-evaluate', 'scan-export'].filter(id => !all(adv).some(n => attr(n, 'id') === id));
        if (ids.length) p.push(`/app/scanner/setups: Advanced holds no #${ids.join(', #')}`);
        /* Outside it, none of the three. */
        const inAdv = new Set(all(adv));
        const loose = ['TradingView bot', 'Evaluate now', 'worker’s file'].filter(w => nodes.filter(n => has(n, 'h-card') && !inAdv.has(n)).some(n => rawText(n).includes(w)));
        said.loose = loose.length;
        if (loose.length) p.push(`/app/scanner/setups: ${loose.join(', ')} outside Advanced, in the open`);
      }
      if (empty && adv && at(empty) > at(adv)) p.push('/app/scanner/setups: the empty state comes after Advanced');
      if (!bound) p.push('/app/scanner/setups: no "What this will and will not do"');
      else if (adv && at(bound) < at(adv)) p.push('/app/scanner/setups: "What this will and will not do" comes before Advanced');
      else if (rawText(all(bound).find(n => n.tag === 'summary') || { kids: [] }) !== 'What this will and will not do') p.push('/app/scanner/setups: the boundary card is not headed "What this will and will not do"');
      const prim = nodes.filter(n => has(n, 'btn-primary'));
      said.primaries = prim.length;
      if (prim.length !== 1 || rawText(prim[0]) !== 'Create a setup') p.push(`/app/scanner/setups: ${prim.length} .btn-primary (${prim.map(rawText).join(', ')}), not one "Create a setup"`);
      if (empty && !rawText(empty).includes('Create a setup')) p.push('/app/scanner/setups: the empty state has no "Create a setup"');
    }
  }
  judge(p, `the setups page's first use (30 Oct 2026 audit): the empty state with "Create a setup" first, then one closed "${said.advanced || 'Advanced'}" holding the worker's file, the TradingView import and "Evaluate now" (none of them outside it), "What this will and will not do" last, ${said.primaries} .btn-primary ("Create a setup")`,
    'the setups page does not lead with "Create a setup" and keep the worker, the TradingView import and "Evaluate now" in one closed Advanced');
}
/* ---- end scanner-setups-first-use ---- */

/* ---- d12-workspace ---- */
/* MY DASHBOARD AS A WORKSPACE, AS SERVED (the owner's decision D12, 8 Oct
   2026; 40-views-discover.js). The served /app is a fresh visitor's page —
   a first visit — read as a fetch reads it (in sight: build.mjs's
   sightText):
   - the three product cards (li.dash-tool; QT-D15-01, 28 Oct 2026: they
     replaced the four-step checklist) each carry their schematic picture,
     an <svg> with no <text> in it, and one action: Research a company
     (/research), Create a scanner setup (/app/scanner/setups/new) and Model
     a property (/property, the Scenario Lab), none of them a primary button
     (a first visit has no one thing to promote); the watchlist is a link in
     the section "More in your workspace" and in no card;
   - the workspace's five parts are listed — Recently opened, Saved
     properties, Watchlists, Scanner setups, Your alerts — each with what it
     holds, which is nothing yet ("None yet", "None of your own yet");
   - no count: not one digit is in sight in #views (no "0 of 4 done", no
     "0" read as a figure of the reader's), and no "Tool snapshot";
   - the alerts' line says the samples are not counted.
   Each fails on 877e5eb4, which served the steps with no picture, the
   property step to /property/calculator, "0 of 4 done" and no list of the
   workspace's parts. */
{
  const B = await import('./build.mjs');
  const all = B.allOf, has = B.hasClass, attr = B.attrOf, sight = B.sightText;
  const p = [], said = {};
  const r = await get('/app');
  if (r.status !== 200) p.push(`/app: ${described(r)}`);
  else {
    const views = all(B.htmlTree(r.body)).find(n => attr(n, 'id') === 'views');
    if (!views) p.push('/app: serves no #views');
    else {
      const steps = all(views).filter(n => n.tag === 'li' && has(n, 'dash-tool'));
      said.steps = steps.length;
      if (steps.length !== 3) p.push(`/app: ${steps.length} product cards served, not three`);
      steps.forEach((li, i) => {
        const svg = all(li).filter(n => n.tag === 'svg');
        if (!svg.length) p.push(`/app: card ${i + 1} ("${sight(li).slice(0, 40)}") carries no <svg> picture`);
        if (all(li).some(n => n.tag === 'text')) p.push(`/app: card ${i + 1}'s picture has words in it`);
      });
      const WANT_CARDS = [['Research a company', '/research'], ['Create a scanner setup', '/app/scanner/setups/new'], ['Model a property', '/property/calculator']];
      WANT_CARDS.forEach(([label, to], i) => {
        const goes = steps[i] ? all(steps[i]).filter(n => n.tag === 'a' && has(n, 'dash-tool-go')) : [];
        if (goes.length !== 1 || sight(goes[0]) !== label || attr(goes[0], 'href') !== to) p.push(`/app: card ${i + 1}'s one action reads ${JSON.stringify(goes.map(g => [sight(g), attr(g, 'href')]))}, not "${label}" to ${to}`);
        if (goes[0] && has(goes[0], 'btn-primary')) p.push(`/app: card ${i + 1}'s action is a primary button`);
      });
      if (all(views).some(n => has(n, 'btn-primary'))) p.push('/app: a primary button is served on a first visit');
      const wlLinks = all(views).filter(n => n.tag === 'a' && /Create a watchlist/.test(sight(n)));
      if (wlLinks.length !== 1 || steps.some(li => all(li).includes(wlLinks[0]))) p.push(`/app: "Create a watchlist" is served ${wlLinks.length} time(s), or inside a product card`);
      if (!/More in your workspace/.test(sight(views))) p.push('/app: the section "More in your workspace" is not served');
      said.pics = steps.filter(li => all(li).some(n => n.tag === 'svg')).length;
      /* The property card opens the calculator's quick model (the owner's list
         of 11 Nov 2026, item 7); it opened the Scenario Lab at /property. */
      const prop = all(views).filter(n => n.tag === 'a' && attr(n, 'href') === '/property/calculator');
      if (!prop.length) p.push('/app: no link to /property/calculator (the property card opens the quick model)');
      const propStep = steps.find(li => attr(li, 'data-step') === 'property');
      if (propStep && !all(propStep).some(n => n.tag === 'a' && attr(n, 'href') === '/property/calculator')) p.push('/app: the property card does not open /property/calculator');
      if (propStep && all(propStep).some(n => n.tag === 'a' && attr(n, 'href') === '/property')) p.push('/app: the property card still opens /property, the Scenario Lab');
      const WANT = { recent: 'Recently opened', properties: 'Saved properties', watchlists: 'Watchlists', setups: 'Scanner setups', alerts: 'Your alerts' };
      for (const [k, name] of Object.entries(WANT)) {
        const li = all(views).find(n => n.tag === 'li' && attr(n, 'data-sec') === k);
        const text = li ? sight(li) : '';
        if (!li) p.push(`/app: the workspace's "${name}" is not listed`);
        else if (!text.includes(name) || !/\bNone (of your own )?yet\b/.test(text)) p.push(`/app: "${name}" reads "${text.slice(0, 90)}", not "None yet"`);
      }
      const seen = sight(views);
      const digits = seen.match(/[^\s]*\d[^\s]*/g) || [];
      said.digits = digits.length;
      if (digits.length) p.push(`/app: a count or figure is served in sight: ${digits.slice(0, 6).map(x => `"${x}"`).join(', ')}`);
      if (/Tool snapshot/i.test(seen)) p.push('/app: "Tool snapshot" is served');
      if (!/Sample alerts are not counted/.test(seen)) p.push('/app: the alerts\' line does not say the sample alerts are not counted');
    }
  }
  judge(p, `/app served as a first visit (D12): ${said.pics} of ${said.steps} product cards with a schematic <svg> and no words in it, one action each and none primary, the property card to /property (the Scenario Lab); Recently opened, Saved properties, Watchlists, Scanner setups and Your alerts listed, each "None yet"; no digit in sight (${said.digits}), no "Tool snapshot", and the sample alerts said not counted`,
    '/app is not served as D12\'s first visit');
}
/* ---- end d12-workspace ---- */

/* ---- n7-research-front ---- */
/* RESEARCH'S FRONT PAGE, AS SERVED (the 5 Oct addendum's N7; the owner's
   D20). /research read as a fetch reads it, by build.mjs's researchFront —
   the measure build --check holds the committed render to — with the
   served data/us.json and the company pages' addresses:
   - the search is the first form control in <main>, with 40 words or fewer
     in sight before it (144 on a4a8d0b4, a Start here panel's "Hide" the
     first control);
   - the Apple, JPMorgan Chase and Realty Income examples are links to
     their filed company pages, each an <svg> of 10 data marks or more, each
     mark that year's revenue or net income in the served data/us.json (a
     year it does not hold drawn as a gap), and "Filed · SEC 10-K · US$" in
     sight; no example links an illustrative company;
   - under "More ways in", the six lenses, the Trading Index ("Scanner
     tool") and the Cash Wheel are <a href>s, Banks and REITs badged
     Illustrative — and every one of those addresses is served 200;
   - data-served-reads names no baseCcy; the coverage line once; the page in
     N7's order; Recently viewed and saved cases each one line of nothing
     yet, no sample shown as the reader's.
   Each fails on a4a8d0b4 but the base currency, which /research never
   read. */
{
  const B = await import('./build.mjs');
  const p = [];
  const r = await get('/research');
  let said = {};
  if (r.status !== 200) p.push(`/research: ${described(r)}`);
  else {
    let usFile = null;
    try { usFile = JSON.parse((await get('/data/us.json')).body); } catch { usFile = null; }
    if (!usFile) p.push('/data/us.json: not served as JSON, so the examples cannot be held to it');
    const { companies } = companyPlan(ORIGIN, router);
    const res = B.researchFront(r.body, { usFile, companies });
    said = res.said;
    res.problems.forEach(x => p.push(`/research: ${x}`));
    const main = B.allOf(B.htmlTree(r.body)).find(n => n.tag === 'main');
    const hrefs = main ? [...new Set(B.allOf(main).filter(n => n.tag === 'a' && (B.hasClass(n, 'rf-ex') || B.hasClass(n, 'rf-way'))).map(n => B.attrOf(n, 'href')))] : [];
    const st = await getAll(hrefs);
    for (const h of hrefs) if (st.get(h)?.status !== 200) p.push(`/research links ${h}, served ${described(st.get(h))}`);
    said.links = hrefs.length;
  }
  judge(p, `/research served as N7 orders it: the search its first form control after ${said.wordsBeforeSearch} words (40 or fewer); the three filed examples, each a link to its filer's page with columns of its filed revenue and net income as data/us.json holds them (${(said.marks || []).join(', ')} marks) and "Filed · SEC 10-K · US$"; More ways in ${said.ways} links, the six lenses, the Trading Index and the Cash Wheel among them, Bursa Malaysia, Banks, REITs and Dividend research Illustrative; ${said.links} addresses served 200; no baseCcy among its reads (${said.reads}); the coverage line ${said.coverage} time; ${said.empty} one-line empty states`,
    '/research is not served as N7 accepts it');
}
/* ---- end n7-research-front ---- */

/* ---- deep-links ---- */
/* DEEP LINKS, AS SERVED (the 9 Oct 2026 audit, item #7; the owner's track
   B). A fetch of /company/AAPL-SEC, /my/alerts or /my/reports returned the
   app's shell and nothing of the page — no h1, no line saying what it
   holds — on production. Held here, before any script:
   - every SEC filer's id (/company/AAPL-SEC, in upper, lower and mixed
     case) is a 308 to the company's own pre-rendered page, and nothing
     else is: an illustrative company's address, an id no company has, a
     longer address and the report are the router's (the generic page), as
     before; the query rides along — /company/AAPL-SEC?tab=financials
     arrives at /company/aapl-apple-inc?tab=financials, which is served the
     company's own page with its h1;
   - each filer's own page previews as the company: its title names it, and
     its description, og: and twitter: tags name it, its ticker, the SEC,
     the fiscal years its statements span as data/us.json holds them and
     its CIK — and no price;
   - every My Workspace address (/my/…, and the aliases of its pages) is
     served its page as a fresh visitor's: #views marked data-served, its
     own h1, a lede saying what the page holds, what its render read on
     <html> (so the head's script can keep it from a reader holding their
     own), "None yet" where nothing is the reader's — no "0 of 1", "— 0" or
     "0/3" — and every sample under the banner that says it is one; and
     robots.txt still disallows each, and the sitemap names none.
   Each fails on 09e9083e, which served every one of those addresses the
   generic page or a page with an empty #views. */
{
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, has = B.hasClass, sight = B.sightText;
  const p = [], said = { redirects: 0, previews: 0, kept: [], my: 0, samples: 0 };
  const { companies } = companyPlan(ORIGIN, router);
  const filers = companies.filter(co => co.company.real);
  const US_FILE = JSON.parse(read('data/us.json'));
  const US = new Map((US_FILE.results || []).map(r => [`${r.id}-SEC`, r]));
  const GENERIC_PAGE = read(GENERIC);
  const locOf = (r) => { const l = r.headers.get('location'); try { return l ? new URL(l, BASE) : null; } catch { return null; } };
  /* 1. Each filer's id, in three cases, a 308 to its own page. */
  const forms = (id) => [...new Set([id, id.toLowerCase(), id[0] + id.slice(1).toLowerCase()])];
  const asked = filers.flatMap(co => forms(co.id).map(f => [co, `/company/${f}`]));
  const got = await getAll(asked.map(([, path]) => path), 12);
  for (const [co, path] of asked) {
    const r = got.get(path), to = locOf(r);
    if (r.status !== 308 || !to || to.pathname !== co.path || to.search) p.push(`${path}: ${described(r)}${to ? ` to ${to.pathname}${to.search}` : ''}, not a 308 to ${co.path}`);
    else said.redirects++;
  }
  const ids = (VERCEL.redirects || []).filter(x => /^\/company\//.test(x.source));
  const byDest = new Map(filers.map(co => [co.path, co]));
  if (ids.length !== filers.length || ids.some(x => !byDest.has(x.destination) || x.permanent !== true))
    p.push(`vercel.json carries ${ids.length} company redirects, where each of the ${filers.length} filers has one permanent redirect to its own page`);
  /* 2. The query kept, and the page it arrives at. */
  for (const [from, want] of [['/company/AAPL-SEC?tab=financials', '/company/aapl-apple-inc?tab=financials'],
    ['/company/msft-sec?tab=valuation&utm_source=served-check', '/company/msft-microsoft-corp?tab=valuation&utm_source=served-check']]) {
    const r = await get(from), to = locOf(r);
    if (r.status !== 308 || !to || to.pathname + to.search !== want) { p.push(`${from}: ${described(r)}${to ? ` to ${to.pathname}${to.search}` : ''}, not a 308 to ${want}, the query kept`); continue; }
    const page = await get(want);
    const co = filers.find(x => x.path === to.pathname);
    const views = page.status === 200 ? all(B.htmlTree(page.body)).find(n => attr(n, 'id') === 'views') : null;
    const h1 = views ? all(views).find(n => n.tag === 'h1') : null;
    if (page.status !== 200) p.push(`${want}: ${described(page)}`);
    else if (!views || attr(views, 'data-served') !== to.pathname || !h1 || sight(h1) !== US.get(co?.id)?.name)
      p.push(`${want}: not served its company's own page (#views ${views ? `marked ${attr(views, 'data-served')}` : 'missing'}, h1 ${JSON.stringify(h1 ? sight(h1) : null)})`);
    else said.kept.push(`${from} → ${want}`);
  }
  /* 3. Nothing else redirected. */
  for (const path of ['/company/MAYBANK', '/company/maybank', '/company/1155', '/company/ZZZZ-SEC', '/company/aapl-sec-x', '/company/AAPL-SEC/report', '/app/equities/AAPL-SEC']) {
    const r = await get(path);
    if (r.status !== 200 || r.body !== GENERIC_PAGE) p.push(`${path}: ${described(r)}${locOf(r) ? ` to ${locOf(r).pathname}` : ''}, not the generic page, 200 — the router's address`);
  }
  /* 4. Each filer's page previews as the company. */
  const own = await getAll(filers.map(co => co.path), 12);
  for (const co of filers) {
    const f = US.get(co.id), r = own.get(co.path);
    if (!f || r.status !== 200) { p.push(`${co.path}: ${f ? described(r) : `${co.id} is not in data/us.json`}`); continue; }
    const h = headOf(r.body);
    const ys = f.years.filter(Number.isInteger);
    const span = Math.min(...ys) === Math.max(...ys) ? `FY${ys[0]}` : `FY${Math.min(...ys)}–FY${Math.max(...ys)}`;
    const bad = [];
    if (!h.title || !h.title.includes(f.name)) bad.push(`title ${JSON.stringify(h.title)}`);
    if (!h.description || !h.description.startsWith(`${f.name} (`) || !h.description.includes(`filed with the SEC, ${span} (CIK ${Number(f.cik)})`)) bad.push(`description ${JSON.stringify(h.description)}`);
    if (h.ogTitle !== h.title || h.twitterTitle !== h.title || h.ogDescription !== h.description || h.twitterDescription !== h.description) bad.push('og:/twitter: tags that are not the title and the description');
    if (/(US\$|\$|RM)\s?\d/.test(`${h.title} ${h.description}`)) bad.push('a price in the title or the description');
    if (bad.length) p.push(`${co.path}: ${bad.join('; ')}`); else said.previews++;
  }
  /* 5. My Workspace's addresses. */
  const robots = (await get('/robots.txt')).body;
  const sitemap = (await get('/sitemap.xml')).body;
  const mine = statics.filter(path => myWorkspace({ path, head: router.headAt(path) }));
  const SAMPLE_BANNER = /Sample data These holdings, investment cases, watchlists and price alerts were written into this browser .* They are not yours/;
  const NONE = { '/my/reports': /No reports yet/, '/my/watchlists': /None of your own yet/, '/my/alerts': /Price alerts — none of your own yet/, '/my/data': /Tool snapshots — none yet/ };
  const pages = await getAll(mine);
  for (const path of mine) {
    const r = pages.get(path);
    if (r.status !== 200) { p.push(`${path}: ${described(r)}`); continue; }
    const tree = B.htmlTree(r.body);
    const views = all(tree).find(n => attr(n, 'id') === 'views');
    const html = all(tree).find(n => n.tag === 'html');
    const h1 = views ? all(views).find(n => n.tag === 'h1') : null;
    const lede = views ? all(views).find(n => n.tag === 'p' && has(n, 'page-lede')) : null;
    const text = views ? sight(views) : '';
    const bad = [];
    if (!views || attr(views, 'data-served') === null) bad.push('#views is not a served page');
    if (!h1 || !sight(h1)) bad.push('no h1');
    if (!lede || sight(lede).split(/\s+/).length < 5) bad.push('no lede saying what the page holds');
    if (!html || !attr(html, 'data-served-reads')) bad.push('<html> does not say what its render read, so the head\'s script could not keep it from a reader holding their own');
    const nought = text.match(/(^|\s)0 of \d|— 0(\s|$)|(^|\s)0\/\d/);
    if (nought) bad.push(`a nought of the reader's own in sight: …${text.slice(Math.max(0, nought.index - 30), nought.index + 40)}…`);
    if (NONE[path] && !NONE[path].test(text)) bad.push(`not "${NONE[path].source}"`);
    if (/\bsample\b/i.test(text)) {
      if (!SAMPLE_BANNER.test(text)) bad.push('samples in sight with no banner saying they are not the reader\'s');
      else said.samples++;
    }
    if (B.robotsAllows(robots, path).allowed) bad.push('robots.txt allows it');
    if (sitemap.includes(`${ORIGIN}${path}<`)) bad.push('sitemap.xml lists it');
    if (bad.length) p.push(`${path}: ${bad.join('; ')}`); else said.my++;
  }
  judge(p, `deep links (audit #7): ${said.redirects} filer ids (${filers.length} filers in three cases) are each a 308 to the company's own page, one permanent redirect each in vercel.json, and illustrative, unknown, longer and report addresses are not; ${said.kept.join(' and ')}, the query kept, each its company's page with its h1; ${said.previews} filers' pages preview with the company's name, the SEC, its fiscal years and CIK and no price; ${said.my} of ${mine.length} My Workspace addresses served their page as a fresh visitor's — h1, lede, its reads on <html>, "None yet" and no nought of the reader's, ${said.samples} with samples under the sample banner — and kept out of crawlers and the sitemap`,
    'a deep link is not served its page');
}
/* ---- end deep-links ---- */

/* ---- cost-schedule ---- */
/* THE COST-SCHEDULE FORMAT, AS SERVED (the owner's Track A of 10 Oct 2026,
   item 4; costScheduleCard, 84-property-costs.js). /data-sources read as a
   fetch reads it, before any script:
   - a section#cost-schedule headed "Cost schedule format, version 1", each
     of the eight fields (item, amount, currency, source, date, includes,
     excludes, kind) named with its rule, the JSON and CSV shapes, "nothing
     is fetched", and the strict rule (refused with the reason, nothing
     guessed, a file imported twice not counted twice);
   - two links to the examples, each served 200 — the JSON as JSON in the
     format and version with every line of the eight fields, currency RM;
     the CSV as text/csv beginning "qt-cost-schedule,1" and the header —
     both said to be synthetic, naming no real quotation or business.
   Fails on a8d9e5c1, which serves no format section and no example. */
{
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  const p = [], said = {};
  const FIELDS = ['item', 'amount', 'currency', 'source', 'date', 'includes', 'excludes', 'kind'];
  const r = await get('/data-sources');
  const views = r.status === 200 ? all(B.htmlTree(r.body)).find(n => attr(n, 'id') === 'views') : null;
  const sec = views ? all(views).find(n => attr(n, 'id') === 'cost-schedule') : null;
  if (r.status !== 200) p.push(`/data-sources: ${described(r)}`);
  else if (!sec) p.push('/data-sources serves no section#cost-schedule in #views');
  else {
    const text = sight(sec);
    const h2 = all(sec).find(n => n.tag === 'h2');
    if (!h2 || sight(h2) !== 'Cost schedule format, version 1') p.push(`the section is headed ${JSON.stringify(h2 ? sight(h2) : null)}`);
    const named = all(sec).filter(n => n.tag === 'dt').map(n => sight(n));
    const lost = FIELDS.filter(f => !named.includes(f));
    if (lost.length) p.push(`fields not named: ${lost.join(', ')}`);
    for (const [re, what] of [[/"format": "qt-cost-schedule", "version": 1/, 'the JSON shape'], [/“qt-cost-schedule,1”/, 'the CSV\'s first line'], [/nothing is fetched/, 'that nothing is fetched'],
      [/refused with the reason/, 'that a bad row is refused with the reason'], [/nothing is guessed/, 'that nothing is guessed'], [/imported twice is not counted twice/, 'that a duplicate import does not double'],
      [/RM — the only currency/, 'that RM is the only currency'], [/no real quotation, business or property/, 'that the examples are synthetic']])
      if (!re.test(text)) p.push(`the section does not say ${what}`);
    const links = all(sec).filter(n => n.tag === 'a' && attr(n, 'data-example'));
    said.links = links.length;
    const hrefs = Object.fromEntries(links.map(n => [attr(n, 'data-example'), attr(n, 'href')]));
    if (hrefs.json !== '/data/examples/cost-schedule-v1.json' || hrefs.csv !== '/data/examples/cost-schedule-v1.csv') p.push(`the example links are ${JSON.stringify(hrefs)}`);
    const j = await get('/data/examples/cost-schedule-v1.json'), c = await get('/data/examples/cost-schedule-v1.csv');
    let doc = null; try { doc = JSON.parse(j.body); } catch { doc = null; }
    if (j.status !== 200 || !doc) p.push(`the JSON example: ${described(j)}${doc ? '' : ', not JSON'}`);
    else {
      if (doc.format !== 'qt-cost-schedule' || doc.version !== 1 || doc.currency !== 'RM' || !Array.isArray(doc.lines) || !doc.lines.length) p.push('the JSON example is not in the format, version 1, RM, with lines');
      const off = (doc.lines || []).filter(x => JSON.stringify(Object.keys(x).sort()) !== JSON.stringify([...FIELDS].sort()) || x.currency !== 'RM' || typeof x.amount !== 'number');
      if (off.length) p.push(`${off.length} JSON example lines are not the eight fields in RM`);
      if (!/synthetic/i.test(doc.title || '')) p.push('the JSON example does not say it is synthetic');
      said.json = (doc.lines || []).length;
    }
    const lines = String(c.body || '').split(/\r?\n/);
    if (c.status !== 200) p.push(`the CSV example: ${described(c)}`);
    else {
      if (!/^text\/csv/.test(c.headers.get('content-type') || '')) p.push(`the CSV example is served as ${c.headers.get('content-type')}`);
      if (lines[0] !== 'qt-cost-schedule,1' || lines[1] !== FIELDS.join(',')) p.push(`the CSV example begins ${JSON.stringify(lines.slice(0, 2))}`);
      if (!/synthetic/i.test(c.body)) p.push('the CSV example does not say it is synthetic');
      said.csv = lines.filter(Boolean).length - 2;
    }
  }
  judge(p, `/data-sources serves the cost-schedule format before any script: "Cost schedule format, version 1", the eight fields each with its rule, the JSON and CSV shapes, nothing fetched, strict (refused with the reason, nothing guessed, an import twice not counted twice), RM only; ${said.links} example links, the JSON (${said.json} lines of the eight fields) and the CSV (${said.csv} rows, text/csv, its format line and header) served 200, both synthetic`,
    '/data-sources does not serve the cost-schedule format');
}
/* ---- end cost-schedule ---- */

/* ---- route-contracts ---- */
/* THE PROPERTY ROUTES, AS SERVED (the 11 Oct 2026 audit, #4; learnProperty,
   65-learn.js). /methodology/property read as a fetch reads it, before any
   script: the states a missing figure reads as, each defined, and the
   seven route-and-asset rows in order, each saying what it returns; the
   rows a gate applies to say "Not for this asset" with the gate's words,
   and the commercial and land rows name the fee lines not yet checked for
   the class, linking the rulebook's class rules. */
{
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  const p = [], said = {};
  const ROWS = ['subsale-residential', 'subsale-commercial', 'auction', 'newdev-residential', 'newdev-commercial', 'land', 'newdev-land'];
  const r = await get('/methodology/property');
  const views = r.status === 200 ? all(B.htmlTree(r.body)).find(n => attr(n, 'id') === 'views') : null;
  const states = views ? all(views).find(n => attr(n, 'id') === 'property-states') : null;
  const routes = views ? all(views).find(n => attr(n, 'id') === 'property-routes') : null;
  if (r.status !== 200) p.push(`/methodology/property: ${described(r)}`);
  else if (!states || !routes) p.push(`/methodology/property serves ${[!states && 'no section#property-states', !routes && 'no section#property-routes'].filter(Boolean).join(' and ')} in #views`);
  else {
    const dts = all(states).filter(n => n.tag === 'dt').map(n => sight(n));
    said.states = dts.length;
    for (const w of ['Unavailable', 'Not final', 'Not for this route', 'Not for this asset']) if (!dts.includes(w)) p.push(`the states do not define ${w}`);
    if (!/never shown as nought or left blank/.test(sight(states))) p.push('the states do not say a missing figure is never nought or blank');
    const rows = all(routes).filter(n => n.tag === 'li' && attr(n, 'data-route-contract'));
    said.rows = rows.length;
    const ids = rows.map(n => attr(n, 'data-route-contract'));
    if (JSON.stringify(ids) !== JSON.stringify(ROWS)) p.push(`the rows are ${ids.join(', ')}`);
    const row = (id) => rows.find(n => attr(n, 'data-route-contract') === id);
    for (const n of rows) if (!all(n).some(x => x.tag === 'dt' && sight(x) === 'It returns')) p.push(`${attr(n, 'data-route-contract')} does not say what it returns`);
    for (const id of ['newdev-commercial', 'land', 'newdev-land']) {
      const t = row(id) ? sight(row(id)) : '';
      if (!/Not for this asset/.test(t)) p.push(`${id} does not say what is not for this asset`);
    }
    for (const [id, cls] of [['subsale-commercial', 'commercial property'], ['auction', 'commercial property'], ['newdev-commercial', 'commercial property'], ['land', 'land']]) {
      const n = row(id);
      if (!n) continue;
      if (!new RegExp(`Not yet checked for ${cls}, so not charged: [^.]+ \\(fee rulebook \\d+\\.\\d+\\.\\d+\\)`).test(sight(n))) p.push(`${id} does not name the fee lines not yet checked for ${cls}`);
      if (!all(n).some(x => x.tag === 'a' && attr(x, 'href') === '/data-sources#fee-rulebook-class')) p.push(`${id} does not link the rulebook's class rules`);
    }
    /* The purchase legal fees by route (fee rulebook 1.3.0), and the new
       development timed from vacant possession (the 12 Oct 2026 audit,
       #3): the auction and new-development rows say the rules do not
       decide them and link the rulebook's route readings; the new
       development says what changed, and carries no known limit. */
    /* A row's fact by its term: the <dd> after the <dt> that says it. */
    const dd = (n, k) => { const dts = all(n).filter(x => x.tag === 'dt'), dds = all(n).filter(x => x.tag === 'dd'); const i = dts.findIndex(x => sight(x) === k); return i < 0 ? null : dds[i] || null; };
    const ddText = (n, k) => { const x = n ? dd(n, k) : null; return x ? sight(x) : ''; };
    for (const id of ['auction', 'newdev-residential', 'newdev-commercial']) {
      const n = row(id), legal = n ? dd(n, 'Legal fees') : null;
      if (!legal || !/Not decided by the Rules/.test(sight(legal)) || !all(legal).some(x => x.tag === 'a' && attr(x, 'href') === '/data-sources#fee-rulebook-route')) p.push(`${id} does not say how its purchase legal fees are priced, linking the rulebook's route readings`);
    }
    const nd = row('newdev-residential');
    if (nd) {
      const facts = all(nd).filter(x => x.tag === 'dt').map(x => sight(x));
      if (facts.includes('Known limit')) p.push('newdev-residential still states a known limit');
      if (!/count from vacant possession once both months are entered/.test(ddText(nd, 'What changed'))) p.push('newdev-residential does not say what changed');
      if (!/timed from vacant possession/.test(ddText(nd, 'It returns'))) p.push('newdev-residential does not say its rate of return is timed from vacant possession');
    }
  }
  judge(p, `/methodology/property serves the property routes before any script: ${said.states} states a missing figure reads as, ${said.rows} route-and-asset rows in order, each with what it returns; the gates and the fee lines not yet checked by class named, linking the rulebook; the auction's and the new development's purchase legal fees "not decided by the Rules", linking its route readings; the new development timed from vacant possession, what changed said, no known limit`,
    '/methodology/property does not serve the property routes');
}
/* ---- end route-contracts ---- */

/* ---- property-accuracy-served ---- */
/* THE PROPERTY ACCURACY BATCH, AS SERVED (the 12 Oct 2026 audit, #3):
   - /property and /property/lab serve the Lab's eight chain rows, each with
     its kind badge in its summary (D6 on the chain) — the sample's figures,
     so Illustrative, as its tiles;
   - /data-sources serves the fee rulebook at 1.3.0 with its purchase legal
     fees by route: the subsale's assumption, and the auction and the new
     development not decided by the Rules, each said with its reason and the
     gazette it was read in.
   Fails on 35ce93c4: no badge on a chain row, the rulebook at 1.2.0 with no
   route readings. */
{
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  const p = [], said = {};
  const got = await getAll(['/property', '/data-sources']);
  for (const path of ['/property']) {
    const r = got.get(path);
    if (!r || r.status !== 200) { p.push(`${path}: ${r ? described(r) : 'not fetched'}`); continue; }
    const views = all(B.htmlTree(r.body)).find(n => attr(n, 'id') === 'views');
    const rows = views ? all(views).filter(n => n.tag === 'details' && B.hasClass(n, 'lab-row')) : [];
    /* Four of the eight rows sit in the closed "4 more figures" since the 30 Oct 2026 audit: served whole, but not in sight, so their badge word is read raw. */
    const rawOf = (n) => (n.kids || []).map(k => (k.tag === '#text' ? k.text : rawOf(k))).join(' ').replace(/\s+/g, ' ').trim();
    const kinds = rows.map(n => { const s = all(n).find(x => x.tag === 'summary'); const b = s ? all(s).find(x => attr(x, 'data-kind-badge')) : null; return [attr(n, 'data-row'), b ? attr(b, 'data-kind-badge') : null, b ? rawOf(b) : null]; });
    said[path] = kinds.length;
    if (kinds.length !== 8) p.push(`${path} serves ${kinds.length} chain rows, not eight`);
    for (const [row, kind, word] of kinds) if (kind !== 'illustrative' || word !== 'Illustrative') p.push(`${path}: the ${row} row serves ${kind ? `a ${kind} badge ("${word}")` : 'no kind badge'}, not the sample's Illustrative`);
  }
  const ds = got.get('/data-sources');
  if (!ds || ds.status !== 200) p.push(`/data-sources: ${ds ? described(ds) : 'not fetched'}`);
  else {
    const tree = all(B.htmlTree(ds.body));
    const book = tree.find(n => attr(n, 'id') === 'fee-rulebook');
    const text = book ? sight(book) : '';
    if (!/Version 1\.5\.0, checked 15 Oct 2026/.test(text)) p.push('/data-sources does not serve the fee rulebook at version 1.5.0, checked 15 Oct 2026');
    /* 1.5.0: the valuation fee on the value the valuer finds, the price
       standing in until a valuation is entered. */
    if (!/Charged on the value the valuer finds — your bank or valuer estimate once you enter one, the price until then\./.test(text)) p.push('/data-sources does not serve the valuation fee\'s base: the value the valuer finds, the price until then');
    /* 1.4.0: Budget 2027's first-home proposal is held beside the law in
       force, said to be a proposal and applied to nothing. */
    if (!/Proposed in Budget 2027 \(9 October 2026; not yet law\)[^.]*RM750,000[\s\S]*Not applied\./.test(text)) p.push('/data-sources does not serve Budget 2027\'s first-home proposal as "not yet law" and "Not applied"');
    const routes = book ? all(book).filter(n => attr(n, 'data-fee-route')).map(n => [attr(n, 'data-fee-route'), attr(n, 'data-status'), sight(n)]) : [];
    said.routes = routes.length;
    if (JSON.stringify(routes.map(x => [x[0], x[1]])) !== '[["subsale","assumed"],["auction","not-decided"],["newdev","not-decided"]]') p.push(`/data-sources serves the route readings ${JSON.stringify(routes.map(x => [x[0], x[1]]))}`);
    for (const [id, , t] of routes) if (id !== 'subsale' && (!/your lawyer’s quote/.test(t) || !/rule 1’s full scale/.test(t))) p.push(`/data-sources: the ${id} reading does not say the line stands at rule 1's full scale and the quote takes its place`);
    if (!book || !all(book).some(n => n.tag === 'a' && /L\.N\.%20348/.test(attr(n, 'href') || '') && /Advocates’ Remuneration \(Amendment\) Rules, 2022/.test(sight(n)))) p.push('/data-sources: the route readings do not name the gazette they were read in');
    if (!/Purchase legal fees on a purchase at auction/.test(text) || !/Purchase legal fees on a purchase from a developer/.test(text)) p.push('/data-sources: what could not be verified does not name the auction\'s and the developer\'s purchase legal fees');
  }
  judge(p, `the property accuracy batch as served: /property serves ${said['/property'] ?? 0} chain rows with their Illustrative badge; /data-sources serves rulebook 1.5.0, the valuation fee on the valuer's figure, with ${said.routes ?? 0} purchase-route readings, the auction and the new development "not decided by the Rules", the gazette named`,
    'the chain rows or the rulebook\'s route readings are not served');
}
/* ---- end property-accuracy-served ---- */

/* ---- lab-phase2-served ---- */
/* THE SCENARIO LAB'S PHASE 2, AS SERVED (plan 4.1, 4.2 and 4.5; the owner's
   16 Oct 2026 decision, D9):
   - /property/lab lists nine labelled inputs, "Loan tenure (years)" and
     "Monthly maintenance (RM)" among them, each in the calculator's own
     words;
   - its chain shows "Debt-service cover" and "Monthly commitment";
   - "Save" is a secondary (btn-ghost; Day 18) placed before a non-primary "Export PDF / Share
     with client", off on the unsaved sample, its reason in sight.
   Fails on b7ce1a77: five inputs, no "Debt-service cover" or "Monthly
   commitment" and no export. */
{
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  const p = [], said = {};
  const got = await getAll(['/property']);
  const r = got.get('/property');
  if (!r || r.status !== 200) p.push(`/property/lab: ${r ? described(r) : 'not fetched'}`);
  else {
    const tree = all(B.htmlTree(r.body));
    const views = tree.find(n => attr(n, 'id') === 'views');
    const inside = views ? all(views) : [];
    /* A node's whole text, a closed <details>' body too: the group's four knobs are there, closed. */
    const rawText = (n) => (n.kids || []).map(k => (k.tag === '#text' ? k.text : rawText(k))).join(' ').replace(/\s+/g, ' ');
    const labels = inside.filter(n => n.tag === 'label' && B.hasClass(n, 'lab-knob-label')).map(n => rawText(n).trim());
    said.inputs = labels.length;
    if (labels.length !== 9) p.push(`/property/lab lists ${labels.length} labelled inputs, not nine: ${labels.join(' | ')}`);
    /* Five of the nine stand in the closed "Refine the assumptions" group (the
       owner, 16 Oct 2026 as "More inputs (4)"; widened by the Day-15 review,
       QT-D15-02, 28 Oct 2026: the price, deposit, rate and rent stand first,
       the renovation joins the group), so the first frame holds its words and
       its screen — and its summary says how many of them are the reader's own. */
    const group = inside.find(n => B.hasClass(n, 'lab-more'));
    const grouped = group ? all(group).filter(n => n.tag === 'label' && B.hasClass(n, 'lab-knob-label')).map(n => rawText(n).trim()) : [];
    said.grouped = grouped.length;
    if (!group) p.push('/property/lab serves no "Refine the assumptions" group');
    else {
      if (attr(group, 'open') !== null) p.push('the "Refine the assumptions" group is served open');
      if (JSON.stringify(grouped) !== JSON.stringify(['Renovation and furnishing (RM)', 'Loan tenure (years)', 'Vacancy allowance (% of the year)', 'Monthly maintenance (RM)', 'Holding period (years)']))
        p.push(`the "Refine the assumptions" group holds ${grouped.join(' | ') || 'no input'}, not renovation, tenure, vacancy, maintenance and holding period`);
      if (!all(group).some(n => /^Refine the assumptions all illustrative defaults$/.test(rawText(n).trim()))) p.push('the group\'s button does not read "Refine the assumptions" with "all illustrative defaults"');
    }
    for (const want of ['Loan tenure (years)', 'Monthly maintenance (RM)', 'Vacancy allowance (% of the year)', 'Holding period (years)'])
      if (!labels.includes(want)) p.push(`/property/lab does not list the input “${want}”`);
    /* A row's whole text, its closed body too: the cover is said in the body, one tap away. */
    const rows = inside.filter(n => n.tag === 'details' && B.hasClass(n, 'lab-row')).map(n => [attr(n, 'data-row'), rawText(all(n).find(x => x.tag === 'summary') || n), rawText(n)]);
    said.rows = rows.length;
    /* The row, in the calculator's words; the cover said inside it, with its figure. */
    const mc = rows.find(x => x[0] === 'monthlyCommitment');
    if (!mc || !mc[1].includes('Monthly commitment')) p.push('/property/lab\'s chain has no “Monthly commitment” row');
    if (!mc || !/Debt-service cover \d+\.\d\d×/.test(mc[2])) p.push('/property/lab\'s chain does not show “Debt-service cover” with its figure');
    const buttons = inside.filter(n => (n.tag === 'button' || n.tag === 'a' || attr(n, 'data-inert') === 'button') && B.hasClass(n, 'btn'));
    /* Day 18 (QT-D18-01): Save is a secondary (btn-ghost); the page's one primary is "Enter your property figures" in its head. */
    const save = buttons.findIndex(n => !B.hasClass(n, 'btn-primary') && B.hasClass(n, 'btn-ghost') && /^Save/.test(sight(n).trim()));
    const exp = buttons.findIndex(n => /^Export PDF \/ Share with client$/.test(sight(n).trim()));
    if (save < 0) p.push('/property/lab serves no secondary (btn-ghost) “Save …” button');
    const primaries = inside.filter(n => (n.tag === 'button' || n.tag === 'a' || attr(n, 'data-inert') === 'button') && B.hasClass(n, 'btn-primary')).map(n => sight(n).trim());
    if (primaries.join('|') !== 'Model a property') p.push(`/property/lab serves the primary buttons ${JSON.stringify(primaries)}, not the one “Model a property”`);
    if (exp < 0) p.push('/property/lab serves no “Export PDF / Share with client” button');
    if (save >= 0 && exp >= 0) {
      if (!(save < exp)) p.push('“Export PDF / Share with client” does not come after Save');
      if (B.hasClass(buttons[exp], 'btn-primary')) p.push('“Export PDF / Share with client” is btn-primary: “Model a property” is the one primary');
    }
    if (!/Save it first — a proposal is made from what is saved/.test(sight(views || tree[0]))) p.push('the reason “Save it first — a proposal is made from what is saved” is not in sight beside Export');
  }
  judge(p, `the Scenario Lab's phase 2 as served: /property/lab lists ${said.inputs} labelled inputs, ${said.grouped} of them — Loan tenure (years) and Monthly maintenance (RM) among them — in the closed "Refine the assumptions" group, ${said.rows} chain rows, Monthly commitment among them and Debt-service cover with its figure beside it, and Save (btn-primary) before a quiet “Export PDF / Share with client” with “Save it first — a proposal is made from what is saved” in sight`,
    'the Lab\'s phase 2 inputs, chain rows or export button are not served');
}
/* ---- end lab-phase2-served ---- */
/* ---- a4-lab-served ---- */
/* THE SCENARIO LAB, SIMPLIFIED, AS SERVED (the 30 Oct 2026 audit: "exposes the
   five-stage process, financial summaries, scenario controls and detailed
   assumptions together"; asked to prioritise the purchase price, the monthly
   position, the cash required, the assumptions, then compare and save).
   /property/lab, as a fetch reads it:
   - four tiles, in that order — Purchase price (tagged Illustrative default,
     no action of its own), Cash required, Monthly position, Net yield (Day 18's
     order, QT-D18-01) — and no "Next step" tile;
   - the introduction "Model your property’s cash requirement, monthly position
     and rental yield using figures you enter.", the one primary "Enter your
     property figures" (Save a secondary), and the supporting line "Sample
     figures are illustrative, not market evidence. Results are calculations,
     not an official valuation or investment recommendation." beside the chip;
   - one "What these figures rest on" block with one "Review the defaults"
     link, and neither the alert bar ("… sample inputs need evidence") nor
     the grade's "N gates; the most serious …" sentence;
   - the four rows the answer stands on — Monthly position, Cash required,
     Net yield, Monthly repayment — and the other four in one closed
     "4 more figures", all eight still in the page;
   - one sentence over the boxes and a "Default" tag on each of the nine, the
     eight-times-said "Illustrative default — not yours …" gone;
   - below the figures: Scenarios side by side, Columns, Keep B, then the
     closed "Check the price against your evidence".
   Fails on d8b209a37: tiles Cash required, Monthly position, Net yield, Next
   step; the alert bar and the grade's long sentence; eight rows in sight; the
   line under each box; the price's card above the comparison, open. */
{
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  const p = [], said = {};
  const got = await getAll(['/property']);
  const r = got.get('/property');
  if (!r || r.status !== 200) p.push(`/property/lab: ${r ? described(r) : 'not fetched'}`);
  else {
    const tree = all(B.htmlTree(r.body));
    const views = tree.find(n => attr(n, 'id') === 'views');
    const inside = views ? all(views) : [];
    const rawText = (n) => (n.kids || []).map(k => (k.tag === '#text' ? k.text : rawText(k))).join(' ').replace(/\s+/g, ' ').trim();
    const at = (n) => inside.indexOf(n);
    /* The tiles, in order. */
    const tiles = inside.filter(n => attr(n, 'data-tile') !== null && B.hasClass(n, 'lab-tile'));
    const labels = tiles.map(n => sight(all(n).find(x => B.hasClass(x, 'lab-tile-label')) || n).trim());
    said.tiles = labels.join(' · ');
    if (JSON.stringify(tiles.map(n => attr(n, 'data-tile'))) !== JSON.stringify(['price', 'safeCashRequired', 'cashflowMonthly', 'netYield'])) p.push(`/property/lab: its tiles are ${JSON.stringify(tiles.map(n => attr(n, 'data-tile')))}, not price, safeCashRequired, cashflowMonthly, netYield`);
    if (JSON.stringify(labels) !== JSON.stringify(['Purchase price', 'Cash required', 'Monthly position', 'Net yield'])) p.push(`/property/lab: its tiles read ${JSON.stringify(labels)}, not Purchase price, Cash required, Monthly position, Net yield`);
    if (inside.some(n => B.hasClass(n, 'lab-tile-next')) || /Next step/.test(views ? rawText(views) : '')) p.push('/property/lab: still serves a "Next step" tile');
    const price = tiles[0];
    if (price) {
      const tag = all(price).find(n => attr(n, 'data-own') !== null);
      if (!tag || attr(tag, 'data-own') !== 'default' || rawText(tag) !== 'Illustrative default') p.push(`/property/lab: the price tile's tag reads "${tag ? rawText(tag) : 'nothing'}", not the kind badge "Illustrative default"`);
      if (all(price).some(n => n.tag === 'a' || n.tag === 'button')) p.push('/property/lab: the price tile has an action of its own — "Model a property" in the head is the one call (Day 18)');
      if (!/^RM\s?572,000$/.test(sight(all(price).find(n => B.hasClass(n, 'ls-card-value')) || price).trim())) p.push('/property/lab: the price tile does not show the sample\'s RM572,000');
    }
    /* Day 18: the introduction, the one primary, the supporting line beside the chip. */
    const headTree = tree.find(n => B.hasClass(n, 'lab-page-hd'));
    const lede2 = headTree ? all(headTree).find(n => B.hasClass(n, 'page-lede')) : null;
    if (!lede2 || rawText(lede2) !== 'Model your property’s cash requirement, monthly position and rental yield using figures you enter.') p.push(`/property/lab: the introduction reads "${lede2 ? rawText(lede2) : 'nothing'}"`);
    const prim = inside.filter(n => (n.tag === 'button' || n.tag === 'a' || attr(n, 'data-inert') === 'button') && B.hasClass(n, 'btn-primary'));
    if (prim.length === 1 && (prim[0].tag !== 'a' || attr(prim[0], 'href') !== '/property/calculator#d-price' || attr(prim[0], 'aria-describedby') !== 'lab-enter-why' || !inside.some(n => attr(n, 'id') === 'lab-enter-why' && rawText(n) === 'Opens the calculator'))) p.push('/property/lab: "Model a property" is not a real link to /property/calculator#d-price described by "Opens the calculator"');
    if (prim.length !== 1 || rawText(prim[0]) !== 'Model a property' || attr(prim[0], 'id') !== 'lab-enter') p.push(`/property/lab: its primary buttons are ${JSON.stringify(prim.map(n => rawText(n)))}, not the one "Model a property"`);
    /* The first screen's four actions and the two closed explanations (the owner's list of 7 Nov 2026): served, so they are there before the script. */
    {
      const byId = (id) => inside.find(n => attr(n, 'id') === id);
      const acts = [['lab-act-compare', 'a', 'Compare scenarios', '/property#lab-cmp-h'], ['lab-act-save', 'a', 'Save', '/property#lab-commit-h'], ['lab-act-saved', 'a', 'Reopen saved work', '/property/models'], ['lab-act-backup', 'a', 'Export or restore', '/my/data']];
      for (const [id, tag, words, to] of acts) {
        const n = byId(id);
        if (!n || n.tag !== tag || rawText(n) !== words || (to && attr(n, 'href') !== to) || B.hasClass(n, 'btn-primary')) p.push(`/property/lab: "${words}" is ${n ? `${n.tag} "${rawText(n)}" to ${attr(n, 'href')}` : 'not served'}, not a secondary ${tag}${to ? ` to ${to}` : ''}`);
      }
      for (const [id, words] of [['lab-how', 'How calculated'], ['lab-why', 'Why this matters']]) {
        const d = byId(id), sum = d ? all(d).find(n => n.tag === 'summary') : null;
        if (!d || d.tag !== 'details' || attr(d, 'open') !== null || !sum || rawText(sum) !== words) p.push(`/property/lab: "${words}" is not served as a closed section of that name`);
      }
    }
    const claimLine = 'Sample figures are illustrative, not market evidence. Results are calculations, not an official valuation or investment recommendation.';
    const claimBox = inside.find(n => B.hasClass(n, 'lab-id-claim'));
    if (!claimBox || !rawText(claimBox).startsWith(`Not a valuation ${claimLine}`) ) p.push(`/property/lab: the line beside the "Not a valuation" chip reads "${claimBox ? rawText(claimBox).slice(0, 190) : 'nothing'}"`);
    /* What the figures rest on, once. */
    const rests = inside.filter(n => B.hasClass(n, 'pc-rests'));
    const links = inside.filter(n => n.tag === 'a' && /^Review the defaults/.test(rawText(n)));
    said.rests = rests.length;
    if (rests.length !== 1) p.push(`/property/lab: ${rests.length} "What these figures rest on" blocks, not one`);
    else {
      const t = rawText(rests[0]);
      if (!/^What these figures rest on 10 inputs are still the tool’s illustrative defaults, not yours: .*hold back the research grade\./.test(t)) p.push(`/property/lab: the rests block reads "${t.slice(0, 160)}"`);
      if (!rests[0].kids || !all(rests[0]).some(n => n.tag === 'details' && /Why these are defaults/.test(rawText(n)) && attr(n, 'open') === null)) p.push('/property/lab: no closed "Why these are defaults" in the rests block');
      if (inside.some(n => B.hasClass(n, 'lab-grade')) && at(rests[0]) < at(inside.find(n => B.hasClass(n, 'lab-grade')))) p.push('/property/lab: the rests block stands above the grade');
    }
    if (links.length !== 1 || links[0] && attr(links[0], 'href') !== '/property/calculator#d-price') p.push(`/property/lab: "Review the defaults" is served ${links.length} times${links[0] ? ` to ${attr(links[0], 'href')}` : ''}, not once to /property/calculator#d-price`);
    const text = views ? rawText(views) : '';
    if (inside.some(n => B.hasClass(n, 'lab-alert')) || /sample inputs? needs? evidence/.test(text)) p.push('/property/lab: still serves the alert bar "… sample inputs need evidence"');
    if (/gates?; the most serious/.test(text)) p.push('/property/lab: the grade still says "N gates; the most serious: …"');
    const grade = inside.find(n => B.hasClass(n, 'lab-grade'));
    if (!grade || !/^Research grade\s*U\b/.test(rawText(grade))) p.push(`/property/lab: the grade card reads "${grade ? rawText(grade).slice(0, 60) : 'nothing'}", the letter is not in it`);
    /* The rows. */
    const rowKeys = (n) => all(n).filter(x => x.tag === 'details' && B.hasClass(x, 'lab-row')).map(x => attr(x, 'data-row'));
    const chain = inside.find(n => B.hasClass(n, 'lab-chain'));
    const more = inside.find(n => n.tag === 'details' && B.hasClass(n, 'lab-chain-more'));
    const direct = chain ? (chain.kids || []).filter(x => x.tag === 'details' && B.hasClass(x, 'lab-row')).map(x => attr(x, 'data-row')) : [];
    said.rows = direct.length;
    if (JSON.stringify(direct) !== JSON.stringify(['safeCashRequired', 'cashflowMonthly', 'netYield', 'instalment'])) p.push(`/property/lab: the rows in sight are ${JSON.stringify(direct)}, not Cash required, Monthly position, Net yield, Monthly repayment`);
    if (!more || attr(more, 'open') !== null) p.push('/property/lab: "4 more figures" is not served closed');
    else {
      const sum = all(more).find(x => x.tag === 'summary');
      if (!sum || !/^4 more figures$/.test(rawText(sum))) p.push(`/property/lab: the fold's summary reads "${sum ? rawText(sum) : 'nothing'}", not "4 more figures"`);
      if (JSON.stringify(rowKeys(more)) !== JSON.stringify(['monthlyCommitment', 'breakEvenOccupancy', 'valueLessLoanAtExit', 'irrPct'])) p.push(`/property/lab: the folded rows are ${JSON.stringify(rowKeys(more))}`);
    }
    /* The boxes: one sentence, a tag on each, the eight lines gone. */
    const SENT = 'Fields marked Default hold the tool’s illustrative figures, not yours and not from any market.';
    if (text.split(SENT).length !== 2) p.push('/property/lab: the sentence over the boxes is not served exactly once');
    if (/Illustrative default — not yours/.test(text)) p.push('/property/lab: still says "Illustrative default — not yours, and not from any market" in a box\'s own line (it stays only as the tag\'s title)');
    const knobs = inside.filter(n => B.hasClass(n, 'lab-knob'));
    const untagged = knobs.filter(n => !all(n).some(x => x.tag === 'span' && /^lab-ev-/.test(attr(x, 'id') || '') && rawText(x) === 'Default')).map(n => attr(n, 'data-k'));
    said.knobs = knobs.length - untagged.length;
    if (knobs.length !== 9 || untagged.length) p.push(`/property/lab: ${knobs.length - untagged.length} of ${knobs.length} boxes carry a "Default" tag (without: ${untagged.join(', ')})`);
    const noteAt = inside.findIndex(n => B.hasClass(n, 'lab-default-note')), knobAt = inside.findIndex(n => B.hasClass(n, 'lab-knob'));
    if (noteAt < 0 || noteAt > knobAt) p.push('/property/lab: the sentence over the boxes does not come before the first box');
    /* The order: compare, then save, then the price check. */
    const head = (s) => inside.findIndex(n => ['h2', 'h3', 'summary', 'span'].includes(n.tag) && rawText(n).trim() === s);
    const order = ['Scenarios side by side', 'Columns', 'Keep B', 'Check the price against your evidence'].map(head);
    said.order = order.every(i => i >= 0) && order.every((i, k) => !k || i > order[k - 1]);
    if (!said.order) p.push(`/property/lab: its sections do not run Scenarios side by side, Columns, Keep B, Check the price against your evidence (positions ${order.join(', ')})`);
    const pe = inside.find(n => n.tag === 'details' && B.hasClass(n, 'lab-pe'));
    if (!pe || attr(pe, 'open') !== null) p.push('/property/lab: "Check the price against your evidence" is not a closed <details>');
    else if (!/Enter them in the calculator|Needs the asking price/.test(rawText(pe)) || !/Set a target/.test(rawText(pe))) p.push('/property/lab: the price check\'s contents are not in the page, closed');
    if (head('The price, against your evidence') >= 0) p.push('/property/lab: still serves "The price, against your evidence" as a heading');
    const claim = inside.find(n => n.tag === 'details' && /Why this is not a valuation/.test(rawText(all(n).find(x => x.tag === 'summary') || n)));
    if (!claim || attr(claim, 'open') !== null || !/registered valuer/.test(rawText(claim))) p.push('/property/lab: "Why this is not a valuation" is not served closed with the registered valuer\'s line');
    if (!inside.some(n => n.tag === 'span' && /Not a valuation/.test(rawText(n)) && B.hasClass(n, 'chip')) && !/Not a valuation/.test(text)) p.push('/property/lab: no "Not a valuation" chip');
  }
  judge(p, `the Scenario Lab, simplified, as served: tiles ${said.tiles}; one "What these figures rest on" (${said.rests}) with one "Review the defaults" link, no alert bar or gate sentence; ${said.rows} rows in sight and four more in a closed fold; one sentence over ${said.knobs} tagged boxes; Scenarios, Columns, Keep B, then the closed price check`,
    'the Scenario Lab is not served simplified (the 30 Oct 2026 audit)');
}
/* ---- end a4-lab-served ---- */
/* ---- d11-renames-served ---- */
/* THE RENAMES, AS SERVED (plan item 6.1(a); the owner's 16 Oct 2026
   decision, D11 "(a) renames only"). Reports no longer read as the
   destination:
   - the Start-here example on every Equities route opens the company's
     page, /company/aapl-apple-inc, not its /report (at least the six such
     routes in the sitemap and every other static route that serves the
     panel);
   - /property serves not more than one ">See plans<" (the Lab serves none:
     the duplicate was in the calculator's Decide section, which is drawn
     only by the script and is held in model-test, PP-D11), and its first
     btn-primary is "Enter your property figures" (it was "Save this property" until Day 18);
   - a btn-primary whose text names a report, a PDF, an export or print is
     served on /decision-record, a company's /report and the proposal only (and /my/data, whose "Export everything" is the backup, not a report: an exception the brief did not list, held for the owner);
   - the sidebar's entry for /my/reports reads "Print & share", and so does
     the page's h1 and title;
   - "not on sale" beside every Pricing link is held by N8 above.
   Fails on 3989f389: the example opens …/report on six routes, a
   btn-primary "Open the report form" is served on /corrections, and the
   sidebar and h1 read "Reports". */
{
  const B = await import('./build.mjs');
  const all = B.allOf, has = B.hasClass, attr = B.attrOf, sight = B.sightText;
  const p = [], said = {};
  const EX = '/company/aapl-apple-inc';
  const PROPOSAL = /^\/property\/models\/[^/]+\/proposal$/;
  const ALLOWED = (path) => path === '/decision-record' || path === '/my/data' || /^\/company\/[^/]+\/report$/.test(path) || /^\/app\/equities\/[^/]+\/report$/.test(path) || PROPOSAL.test(path);
  const REPORTISH = /report|pdf|export|print/i;
  const pages = [...new Set([...statics, '/company/aapl-apple-inc', '/company/aapl-apple-inc/report', '/property/models/the-sample/proposal'])];
  const got = await getAll(pages);
  const isButton = (n) => n.tag === 'a' || n.tag === 'button' || attr(n, 'data-inert') === 'button';
  const exs = [];
  const bad = [];
  for (const path of pages) {
    const r = got.get(path);
    if (!r || r.status !== 200) continue;
    const tree = all(B.htmlTree(r.body));
    const views = tree.find(n => attr(n, 'id') === 'views');
    const inside = views ? all(views) : [];
    const panel = inside.find(n => n.tag === 'section' && has(n, 'start-here') && attr(n, 'data-product') === 'equities');
    if (panel) {
      const links = all(panel).filter(n => n.tag === 'a' && has(n, 'start-here-ex'));
      links.forEach(a => { exs.push(path); if (attr(a, 'href') !== EX) p.push(`${path}: the Start-here example opens ${attr(a, 'href')}, not ${EX}`); });
    }
    for (const b of inside.filter(n => isButton(n) && has(n, 'btn-primary') && REPORTISH.test(sight(n))))
      if (!ALLOWED(path)) bad.push(`${path}: "${sight(b).trim()}"`);
  }
  said.examples = exs.length;
  if (exs.length < 6) p.push(`only ${exs.length} Equities routes serve a Start-here example link (at least six expected): ${exs.join(', ')}`);
  if (bad.length) p.push(`a btn-primary naming a report, PDF, export or print outside /decision-record, a company's /report and the proposal: ${bad.join('; ')}`);
  const prop = got.get('/property');
  if (!prop || prop.status !== 200) p.push('/property: not served');
  else {
    const tree = all(B.htmlTree(prop.body));
    const views = tree.find(n => attr(n, 'id') === 'views');
    const inside = views ? all(views) : [];
    said.plans = inside.filter(n => isButton(n) && sight(n).trim() === 'See plans').length;
    if (said.plans > 1) p.push(`/property serves ${said.plans} "See plans", not more than one`);
    const first = inside.find(n => isButton(n) && has(n, 'btn-primary'));
    /* Day 18 (QT-D18-01): the Lab's one primary is "Enter your property figures"; "Save this property" is a secondary. */
    if (!first || sight(first).trim() !== 'Model a property') p.push(`/property: its first btn-primary is "${first ? sight(first).trim() : 'none'}", not "Model a property"`);
  }
  for (const path of ['/property', '/my/reports']) {
    const r = got.get(path);
    const tree = r ? all(B.htmlTree(r.body)) : [];
    const link = tree.find(n => n.tag === 'a' && has(n, 'sb-link') && attr(n, 'data-nav-id') === 'reports');
    if (!link || sight(link).trim() !== 'Print & share') p.push(`${path}: the sidebar entry for /my/reports reads "${link ? sight(link).trim() : 'nothing'}", not "Print & share"`);
  }
  {
    const r = got.get('/my/reports');
    const tree = r ? all(B.htmlTree(r.body)) : [];
    const h1 = tree.find(n => n.tag === 'h1');
    if (!h1 || sight(h1).trim() !== 'Print & share') p.push(`/my/reports: its h1 reads "${h1 ? sight(h1).trim() : 'nothing'}", not "Print & share"`);
    if (!/<title>Print &amp; share · /.test(r?.body || '') && !/<title>Print & share · /.test(r?.body || '')) p.push('/my/reports: its title does not begin "Print & share · "');
  }
  judge(p, `the D11 renames as served: the Start-here example opens ${EX} on ${said.examples} Equities routes, /property serves ${said.plans} "See plans" and "Enter your property figures" first, no report-ish btn-primary outside /decision-record, a company's /report and the proposal, the sidebar and /my/reports read "Print & share"`,
    'the D11 renames are not served');
}
/* ---- end d11-renames-served ---- */

/* ---- backup-served ---- */
/* THE BACKUP LINE, SERVED (the 10 Oct 2026 audit, #8). /my/data and the
   workspace at /app say when this browser last exported, and what has
   changed since. Served, they are a fresh visitor's: "Never exported", and no
   count of anything — a fresh visitor holds only samples, which are never
   counted as theirs. Held here on the served HTML, before any script:
   - each page's #views holds one backup line (data-backup-line), its state
     "never", reading exactly "Never exported" on /my/data and "Backup: never
     exported. Back up everything" on /app — no digit in it;
   - its render read the export record (lastExport in data-served-reads), so
     a reader who has exported is kept from the fresh page until the script
     draws their own (FIRST_SCRIPT, build.mjs);
   - the line is the committed render's own (served = drawn: prerender
     --check holds the render to the page the app draws). */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  const WANT = { '/my/data': 'Never exported', '/app': 'Backup: never exported. Back up everything' };
  const got = await getAll(Object.keys(WANT));
  const said = [];
  for (const [path, want] of Object.entries(WANT)) {
    const r = got.get(path);
    if (!r || r.status !== 200) { p.push(`${path}: ${r?.status || 'no answer'}, not 200`); continue; }
    const tree = B.htmlTree(r.body);
    const views = all(tree).find(n => attr(n, 'id') === 'views');
    const html = all(tree).find(n => n.tag === 'html');
    const lines = views ? all(views).filter(n => attr(n, 'data-backup-line') !== null) : [];
    if (lines.length !== 1) { p.push(`${path}: ${lines.length} backup lines in the served page, not one`); continue; }
    /* sightText joins a node's pieces with a space; a full stop after an
       element is the page's own "exported." */
    const text = sight(lines[0]).replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1').trim();
    if (attr(lines[0], 'data-backup-state') !== 'never') p.push(`${path}: the backup line's state is "${attr(lines[0], 'data-backup-state')}", not "never"`);
    if (text !== want) p.push(`${path}: the backup line reads "${text}", not "${want}"`);
    if (/\d/.test(text)) p.push(`${path}: the backup line carries a figure ("${text}") — a fresh visitor has nothing of theirs to count`);
    if (!/(^|\s)lastExport:/.test(attr(html, 'data-served-reads') || '')) p.push(`${path}: its render did not read the export record (no lastExport in data-served-reads), so a reader who has exported would be shown "Never exported" before the script`);
    said.push(`${path} "${text}"`);
  }
  judge(p, `the backup line, served (audit #8): ${said.join(' and ')} — one line each, state "never", no count; each render read the export record, so a reader who has exported waits for their own`,
    'the backup line is not served honestly to a fresh visitor');
}
/* ---- end backup-served ---- */

/* ---- saved-protect-served ---- */
/* SAVED IN THIS BROWSER, AND THE WAY BACK, SERVED (the owner's quick-wins
   brief, fix 9, 30 Oct 2026). My properties and Saved work carry one block
   above their list (savedProtection, 55-views-public.js): the label, and the
   sentence that says how a cleared browser or a new device is recovered, its
   "Your data & settings" a link to /my/data. Served, they are a fresh
   visitor's, who has nothing of their own to export: the block is there once,
   with the label and the sentence exactly, and offers no Export backup and
   no "Never backed up" about nothing. The strips it replaced ("No account, no
   sync", "Back up everything" on the workspace) are gone. */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  const SAY = 'If this browser is cleared or you change device, open Your data & settings and choose Restore from a file with your backup.';
  const got = await getAll(['/property/models', '/my/workspace']);
  for (const path of ['/property/models', '/my/workspace']) {
    const r = got.get(path);
    if (!r || r.status !== 200) { p.push(`${path}: ${r?.status || 'no answer'}, not 200`); continue; }
    const tree = B.htmlTree(r.body);
    const views = all(tree).find(n => attr(n, 'id') === 'views');
    if (!views) { p.push(`${path}: no #views`); continue; }
    const blocks = all(views).filter(n => attr(n, 'data-saved-protect') !== null);
    if (blocks.length !== 1) { p.push(`${path}: ${blocks.length} saved-in-this-browser blocks in the served page, not one`); continue; }
    const text = sight(views).replace(/\s+/g, ' ').replace(/ ([.,])/g, '$1');
    const count = (s) => text.split(s).length - 1;
    if (count('Saved in this browser') !== 1) p.push(`${path}: "Saved in this browser" is said ${count('Saved in this browser')} times, not once`);
    if (count(SAY) !== 1) p.push(`${path}: the recovery sentence is not served exactly once`);
    if (/Export backup|Never backed up|Last backed up/.test(text)) p.push(`${path}: a fresh visitor is offered an export or a backup state for nothing of theirs`);
    if (/No account, no sync|Back up everything|The export on Your data/.test(text)) p.push(`${path}: the strip the block replaced is still served`);
    const links = all(blocks[0]).filter(n => n.tag === 'a' && attr(n, 'href') === '/my/data' && /Your data & settings/.test(sight(n)));
    if (links.length !== 1) p.push(`${path}: "Your data & settings" is ${links.length} links to /my/data in the block, not one`);
  }
  judge(p, 'the saved-in-this-browser block, served (fix 9): /property/models and /my/workspace each carry it once, with the label and the recovery sentence exactly, "Your data & settings" linked to /my/data, and nothing to export for a fresh visitor',
    'the saved-in-this-browser block is not served as it should be');
}
/* ---- end saved-protect-served ---- */

/* ---- claims-cash-required ---- */
/* ONE DEFINITION OF "CASH REQUIRED" (the claims audit of 11 Oct 2026, rank
   2: F-06, R-12). /how-it-works's deal check said "Cash required upfront
   RM107,211 — deposit, fees, renovation", which left the reserve out, while
   the homepage, the Scenario Lab and /property-investing call RM118,960
   "Cash required" with the 3-month reserve in it: one name, two figures.
   Held here on every served page, before any script: no tile reads "Cash
   required upfront"; and /how-it-works's deal check carries one "Cash
   required" tile (or its partial / so-far form) whose line names the
   reserve. model-test holds its figure to the model's safeCashRequired,
   the quantity the calculator and the Lab show under that name. */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText, has = B.hasClass;
  const got = await getAll(statics);
  const upfront = [];
  for (const path of statics) {
    const body = got.get(path)?.body || '';
    if (/Cash required upfront/i.test(body.replace(/<[^>]*>/g, ' '))) upfront.push(path);
  }
  if (upfront.length) p.push(`"Cash required upfront" is served on ${upfront.join(', ')} — the reserve left out of a figure every other page calls cash required with it`);
  const said = {};
  const hiw = got.get('/how-it-works');
  if (!hiw || hiw.status !== 200) p.push(`/how-it-works: ${hiw?.status || 'no answer'}, not 200`);
  else {
    const tree = hiwOpened(B, B.htmlTree(hiw.body), p);
    const box = all(tree).find(n => has(n, 'hiw-example') && all(n).some(h => h.tag === 'h4' && sight(h) === 'A Sarawak property deal check'));
    if (!box) p.push('/how-it-works serves no "A Sarawak property deal check" example');
    else {
      const tiles = all(box).filter(n => has(n, 'stat')).map(t => ({
        label: sight(all(t).find(n => has(n, 'stat-label')) || { kids: [] }),
        value: sight(all(t).find(n => has(n, 'stat-value')) || { kids: [] }),
        sub: sight(all(t).find(n => has(n, 'stat-sub')) || { kids: [] }) }));
      const cash = tiles.filter(t => /^Cash required\b/.test(t.label));
      if (cash.length !== 1) p.push(`/how-it-works's deal check carries ${cash.length} "Cash required" tiles (${tiles.map(t => t.label).join(', ')}), not one`);
      else {
        Object.assign(said, cash[0]);
        if (!/^Cash required(?: — partial| so far)?$/.test(cash[0].label)) p.push(`/how-it-works's deal check labels its cash "${cash[0].label}", not "Cash required" as the calculator and the Lab do`);
        if (!/\breserve\b/.test(cash[0].sub)) p.push(`/how-it-works's deal check says its cash required is "${cash[0].sub}" — the reserve the Lab and the calculator count is not named`);
        if (!/^RM[\d,]+$/.test(cash[0].value)) p.push(`/how-it-works's deal check prints its cash required as "${cash[0].value}"`);
      }
    }
  }
  judge(p, `one definition of cash required, as served (the claims audit, rank 2): no page serves "Cash required upfront"; /how-it-works's deal check reads "${said.label || '—'} ${said.value || '—'} — ${said.sub || '—'}"`,
    'a served page calls a figure without the reserve cash required');
}
/* ---- end claims-cash-required ---- */

/* ---- claims-meta ---- */
/* ONE ACCURATE DESCRIPTION A PAGE (the claims audit of 11 Oct 2026, rank 3:
   F-11, R-17–R-19). /learn, /learn/glossary, /methodology, /data-sources
   and /corrections all carried the methodology's sentence; the value map
   the screener's, which said "Screen Bursa Malaysia and US companies on …
   valuation" (the Bursa figures are synthetic; no filed company carries a
   price to value against); the calculator's said "a Malaysian property
   purchase to its real monthly cash flow" on a Sarawak fee rulebook and
   the reader's own figures. Held on what each address is served, before
   any script:
   1. no two canonical pages share a description (the addresses of one page
      — /wheel and /us-options/wheel — are one page), and the audit's seven
      pages each have their own, /learn's apart from /learn/glossary's;
   2. the calculator's names Sarawak and the reader's own figures, and not
      "Malaysian" or "real";
   3. the screener's names the SEC-filed set and the illustrative one, and
      promises no Bursa screen or valuation; the value map's says its
      prices are sample prices or the reader's. */
{
  const p = [];
  const got = await getAll(statics);
  const desc = (path) => headOf(got.get(path)?.body || '').description || '';
  const canon = (path) => headOf(got.get(path)?.body || '').canonical || path;
  const byDesc = new Map();
  for (const path of statics) {
    const d = desc(path);
    if (!byDesc.has(d)) byDesc.set(d, new Map());
    const m = byDesc.get(d); const c = canon(path);
    if (!m.has(c)) m.set(c, []); m.get(c).push(path);
  }
  for (const [d, m] of byDesc) if (m.size > 1) p.push(`${m.size} pages share one description — ${[...m.values()].map(x => x[0]).join(', ')}: "${d.slice(0, 70)}…"`);
  const AUDIT = ['/learn', '/learn/glossary', '/methodology', '/data-sources', '/corrections', '/discover/value-map', '/discover/screener', '/property/calculator'];
  const mine = AUDIT.map(desc);
  AUDIT.forEach((path, i) => { if (mine.indexOf(mine[i]) !== i) p.push(`${path} is served ${AUDIT[mine.indexOf(mine[i])]}'s description`); });
  const calc = desc('/property/calculator');
  if (!/\bSarawak\b/.test(calc) || !/\byour own figures\b/.test(calc)) p.push(`/property/calculator's description does not say Sarawak and your own figures: "${calc}"`);
  if (/\bMalaysian\b|\breal\b/i.test(calc)) p.push(`/property/calculator's description still says "Malaysian" or "real": "${calc}"`);
  const scr = desc('/discover/screener');
  if (!/\bSEC-filed\b/.test(scr) || !/\billustrative\b/.test(scr)) p.push(`/discover/screener's description does not name the SEC-filed set and the illustrative one: "${scr}"`);
  if (/Bursa Malaysia and US companies|\bvaluation\b/i.test(scr)) p.push(`/discover/screener's description promises a Bursa screen or a valuation: "${scr}"`);
  const vm = desc('/discover/value-map');
  if (!/\bsample prices?\b/.test(vm)) p.push(`/discover/value-map's description does not say whose prices it plots: "${vm}"`);
  judge(p, `one accurate description a page (the claims audit, rank 3): ${byDesc.size} descriptions on ${statics.length} addresses, none shared by two pages; the calculator's "${calc.slice(0, 60)}…"; the screener's names the SEC-filed and the illustrative sets; the value map's its sample prices`,
    'a meta description is shared by two pages, or claims what its page does not hold');
}
/* ---- end claims-meta ---- */


/* ---- claims-methodology ---- */
/* FILED COMPANIES LABELLED FILED ON /methodology (the claims audit of 11 Oct
   2026, rank 4: F-02). The router table's Companies column was served as
   the page's first draw, before the filings land: the illustrative
   stand-ins a filer replaces as they load, so "AAPL · illustrative", "JPM ·
   illustrative" — seventeen companies whose own pages say Filed. Held on
   the served page, before any script:
   1. its render is drawn with the filings in (the manifest's state);
   2. no company filed in data/us.json is served as illustrative — neither
      "TICKER · illustrative" nor under the table's "Illustrative:" lane;
   3. the "SEC-filed:" lanes, row by row, name every filer in data/us.json
      once, and nothing else. */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, sight = B.sightText;
  const US = new Set((JSON.parse(read('data/us.json')).results || []).map(r => String(r.id).toUpperCase()));
  const manifest = JSON.parse(read('prerender/manifest.json'));
  const state = manifest.pages?.['pages/methodology.html']?.state;
  if (state !== 'filings in') p.push(`/methodology's render is its ${state || 'missing'} state, drawn before the filings land — not "filings in"`);
  const r = (await getAll(['/methodology'])).get('/methodology');
  const said = { filed: 0, illus: 0 };
  if (!r || r.status !== 200) p.push(`/methodology: ${r?.status || 'no answer'}, not 200`);
  else {
    const tree = B.htmlTree(r.body);
    const table = all(tree).find(n => n.tag === 'table' && all(n).some(h => h.tag === 'th' && sight(h) === 'Companies'));
    if (!table) p.push('/methodology serves no router table with a Companies column');
    else {
      const filed = [];
      for (const tr of all(table).filter(n => n.tag === 'tr')) {
        const cells = all(tr).filter(n => n.tag === 'td' && n.parent === tr);
        if (cells.length < 4) continue;
        const text = sight(cells[3]);
        for (const m of text.matchAll(/\b([A-Z][A-Z0-9.-]{0,9}) · illustrative\b/g)) if (US.has(m[1])) p.push(`/methodology: ${m[1]} is served "${m[0]}", where data/us.json holds it as filed`);
        const lane = (name) => (new RegExp(`${name}:\\s*([^:]*?)(?=\\s+(?:SEC-filed|Personal research|Illustrative):|$)`).exec(text)?.[1] || '').split(/,\s*/).map(x => x.trim()).filter(Boolean);
        const il = lane('Illustrative'), fl = lane('SEC-filed');
        il.filter(t => US.has(t)).forEach(t => p.push(`/methodology: ${t} is served under "Illustrative:" in the ${sight(cells[0])} row, where data/us.json holds it as filed`));
        fl.filter(t => !US.has(t)).forEach(t => p.push(`/methodology: ${t} is served under "SEC-filed:" in the ${sight(cells[0])} row, and data/us.json holds no such filer`));
        filed.push(...fl); said.illus += il.length;
      }
      said.filed = filed.length;
      const missing = [...US].filter(t => !filed.includes(t)), twice = filed.filter((t, i) => filed.indexOf(t) !== i);
      if (missing.length) p.push(`/methodology's router table names ${filed.length} SEC-filed companies; data/us.json's ${missing.length} others are not under any "SEC-filed:" lane (${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ' …' : ''})`);
      if (twice.length) p.push(`/methodology names ${twice.join(', ')} twice`);
    }
  }
  judge(p, `/methodology serves each company under the label its own page wears (the claims audit, rank 4): drawn with the filings in, ${said.filed} SEC-filed — every filer in data/us.json, once — and ${said.illus} illustrative, none of them a filer`,
    '/methodology labels a filed company illustrative, or leaves a filer out');
}
/* ---- end claims-methodology ---- */


/* ---- claims-point-in-time ---- */
/* WHAT IS POLICY AND WHAT IS THIS BUILD (the claims audit of 11 Oct 2026,
   rank 5: F-07, R-09). /data-sources' point-in-time card said "Amended
   filings create a new version; history is never overwritten", and the
   same page, under Absent by design, "a restatement overwrites rather than
   branches". Held on the served page: no sentence says history is never
   overwritten; the card names the production policy and this build's
   state, each as such; and its restatement row says what this build does. */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, sight = B.sightText, has = B.hasClass;
  const r = (await getAll(['/data-sources'])).get('/data-sources');
  const said = {};
  if (!r || r.status !== 200) p.push(`/data-sources: ${r?.status || 'no answer'}, not 200`);
  else {
    const text = pageText(r.body);
    if (/history is never overwritten/i.test(text)) p.push('/data-sources still says "history is never overwritten", beside "a restatement overwrites rather than branches"');
    const tree = B.htmlTree(r.body);
    const card = all(tree).find(n => has(n, 'card') && all(n).some(h => /^h\d$/.test(h.tag) && sight(h) === 'Point-in-time policy'));
    if (!card) p.push('/data-sources serves no "Point-in-time policy" card');
    else {
      const t = sight(card);
      said.card = t;
      if (!/should use only what was known/i.test(t) || !/does not do that yet/i.test(t)) p.push(`the point-in-time card does not say what the policy is and that this product does not do it yet: "${t.slice(0, 160)}…"`);
      const dts = all(card).filter(n => n.tag === 'dt'), row = dts.find(d => sight(d) === 'Restatement link');
      const dd = row ? row.parent.kids.slice(row.parent.kids.indexOf(row) + 1).find(k => k.tag === 'dd') : null;
      said.row = dd ? sight(dd) : null;
      if (!said.row) p.push('the point-in-time card has no "Restatement link" row');
      else if (!/\bnot yet\b/i.test(said.row) || !/\breplaces/i.test(said.row)) p.push(`the restatement row does not say what this product does: "${said.row}"`);
    }
  }
  judge(p, `/data-sources says what is policy and what is this build (the claims audit, rank 5): no "history is never overwritten"; Restatement link — "${said.row || '—'}"`,
    '/data-sources contradicts itself on point-in-time history');
}
/* ---- end claims-point-in-time ---- */


/* ---- claims-wording ---- */
/* THE TRUTHFUL-WORDING BATCH, AS SERVED (the claims audit of 11 Oct 2026,
   rank 6). Each phrase the audit found claiming more than its page holds,
   held out of every served page (and every description), and its
   replacement held where it stands — a part a page family, each added
   with its fix:
   6a  the Sarawak watch: "Companies with material exposure to the Sarawak
       economy" (F-08, R-21), where the page says the exposure is not
       identified, is "Bursa companies that operate in Sarawak"; and a
       listing code "resolved against a live quote", an authoring-time
       check that read as a live feed, is "checked once against a
       published quote when the list was made". */
{
  const p = [];
  const got = await getAll(statics);
  const text = (path) => pageText(got.get(path)?.body || '');
  const desc = (path) => headOf(got.get(path)?.body || '').description || '';
  const said = [];
  const gone = (re, what) => { const at = statics.filter(path => re.test(text(path)) || re.test(desc(path))); if (at.length) p.push(`${what} is still served on ${at.join(', ')}`); };
  const here = (path, re, what) => { if (!re.test(text(path))) p.push(`${path} does not serve ${what}`); };
  /* 6a */
  gone(/material exposure to the Sarawak economy/i, '"material exposure to the Sarawak economy"');
  gone(/resolved against a live quote/i, '"resolved against a live quote"');
  {
    const h1 = pageText((/<h1\b[^>]*>([\s\S]*?)<\/h1>/.exec(got.get('/discover/sarawak')?.body || '') || [])[1] || '');
    if (h1 !== 'Bursa companies that operate in Sarawak') p.push(`/discover/sarawak's h1 reads "${h1}"`);
    here('/discover/sarawak', /checked once against a published quote when the list was made/, 'how the listing codes were checked');
    here('/research', /Sarawak Economy Watch Bursa companies that operate in Sarawak\./, 'the Sarawak watch\'s lens as "Bursa companies that operate in Sarawak"');
    said.push(`/discover/sarawak "${h1}"`);
  }
  /* 6b — the Shariah and PN17 flags (F-09, R-22): "carried from the
     source", where the source is the hand-authored illustrative set. The
     screener's two templates and /data-sources' Present list say where the
     flags come from, and that no regulator's list was checked. */
  gone(/carried from the source/i, 'the Shariah flag "carried from the source"');
  here('/discover/screener', /Only companies flagged Shariah-compliant in the illustrative set\. Its flags were authored for that set — not checked against the Securities Commission’s list of Shariah-compliant securities/, 'the Shariah template saying its flags were authored for the illustrative set');
  here('/discover/screener', /Removes companies flagged PN17 or GN3 \(Bursa’s financial-distress classifications\) in the illustrative set — flags authored for that set, not checked against Bursa’s lists/, 'the PN17 template saying where its flags come from');
  here('/data-sources', /PN17 flags for the Malaysian set — authored for the illustrative set, not checked against the Securities Commission’s or Bursa’s lists/, 'the flags\' provenance under Present');
  said.push('the Shariah and PN17 flags "authored for the illustrative set"');
  /* 6c — /welcome (F-18, R-28): "Research Bursa companies — Malaysian
     listed companies" with no word that the figures are illustrative, and
     "Monitor my existing portfolio — Track what you already hold", where
     nothing on this site monitors anything without prices. */
  gone(/Monitor my existing portfolio|Track what you already hold/, '"Monitor my existing portfolio — Track what you already hold"');
  /* Day-10 CL-15: /welcome no longer asks for a goal (one picker, /start), so the
     Bursa and portfolio options it qualified are no longer asked there (the
     /welcome check below), not reworded. */
  here('/welcome', /Step 1 of 3/, '/welcome\'s three preference questions');
  said.push('/welcome asks three preference questions and no goal');
  /* 6d — the Value Map's "As of" (F-19, R-29): "Latest reported period,
     current price", on a page whose every plotted company is on a sample
     price or a close the reader supplied. */
  gone(/Latest reported period, current price/, '"Latest reported period, current price"');
  here('/discover/value-map', /Latest reported period, sample price \(or the close you supplied\)\./, 'its As of line "Latest reported period, sample price (or the close you supplied)."');
  said.push('/discover/value-map "sample price (or the close you supplied)"');
  /* 6e — the calculator (F-16, R-13–R-15): a comparison with other tools no
     one surveyed and a "true" acquisition cost while some fee lines are
     estimates; a sensitivity ranking that said what is "worth paying for";
     and the renovation's recovery at exit, an input the reader sets,
     worded as what a buyer "will pay" — in English, Malay and Chinese. */
  gone(/Most property tools show you what things sold for/, '"Most property tools show you what things sold for"');
  gone(/true acquisition cost/, '"true acquisition cost"');
  gone(/worth paying for/, 'the sensitivity\'s "worth paying for"');
  gone(/a buyer will pay for at exit/, '"a buyer will pay for at exit"');
  /* "With an assumed equity return": 7.0% is the calculator's starting
     figure, not one the reader entered (the Day-10 pre-audit, OP-07). */
  here('/property/calculator', /This models the acquisition cost line by line — each fee with its source, estimates marked — then financing, vacancy, maintenance, exit costs and tax, and compares the result with an assumed equity return\./, 'what the calculator models, without a comparison or "true"');
  /* The sensitivity and the renovation recovery are the full model's,
     which is not the page served since QT-003: held where it is drawn
     (model-test, qt-quick-full). */
  {
    const row = /'in\.renoValueRecoveryPct':\{([^}]*)\}/.exec(read('src/js/70-property.js'))?.[1] || '';
    if (!/en:'Share of the renovation you assume a buyer pays for at exit \(%\)'/.test(row) || !/andaikan/.test(row) || !/假设/.test(row) || /akan dibayar|愿为/.test(row))
      p.push(`the calculator's Malay and Chinese labels for the renovation recovery do not say it is an assumption: {${row.slice(0, 200)}}`);
  }
  said.push('/property/calculator "compares the result with an assumed equity return" (the full model\'s "move the result most" and "you assume a buyer pays", en, ms, zh: model-test qt-quick-full and the labels\' source)');
  /* 6f — the Learn lede (F-15, R-10): "Every formula, weight, anchor range
     and limitation used anywhere in this prototype is published here" on
     the five Learn pages — a completeness guarantee no check holds (the
     valuation's risk-free rates and equity risk premiums are not
     published). */
  gone(/used anywhere in this prototype is published here/, 'the Learn lede\'s "Every formula … used anywhere in this prototype is published here"');
  for (const path of ['/learn', '/learn/glossary', '/methodology', '/data-sources', '/corrections'])
    here(path, /The formulas, weights, anchor ranges and limitations are published here; one that is missing is a gap to report — Report an error, under Corrections & model changes, records it\./, 'the Learn lede without its completeness guarantee');
  said.push('the Learn lede "one that is missing is a gap to report"');
  /* ---- parts above ---- */
  judge(p, `the truthful wording, as served (the claims audit, rank 6): ${said.join('; ')}`,
    'a served page still claims more than it holds');
}
/* ---- end claims-wording ---- */


/* ---- claims-status-splits ---- */
/* THE TOOLS' MODEL AND DATA ON TWO LINES (the claims audit of 11 Oct 2026,
   rank 7: F-12; D17's way, which N2d served for Property). The US Options
   Cash Wheel and the Sarawak comparables register wore "Live" under "What
   proves each Live badge" and sat in the register's "Data Gated" group;
   the scanner was "Beta" on its cards and "Data Gated" in the register —
   two status words for one tool, explained only for Property. Each of the
   three register rows now says, before any script:
   1. "Model: <its tool's badge> — <its journey's last recorded result>":
      the badge the registry gives the tool (TOOLS, 35-ui.js) and,
      exactly, journeysServed(record).proof(journey, step) of the record
      this same site serves;
   2. "Data: Data Gated — <what is gated>", the register's own label. */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText, has = B.hasClass;
  const rec = await fetch(`${BASE}/health/journeys.json?fetch=${Date.now()}`, { signal: AbortSignal.timeout(30000) }).then(r => r.json()).catch(e => ({ unreadable: e.message }));
  const want = journeysServed(rec);
  const WANT = {
    'US Options Cash Wheel': { badge: 'Available', journey: 'records', step: 'Enter a contract: the obligation, the shortfall and the payoff at expiry', data: /^Data: Data Gated — no authorised option-chain data/ },
    'Sarawak comparables register': { badge: 'Available', journey: 'registers', step: 'Record a transaction and a rent: each listed with what it rests on', data: /^Data: Data Gated — it ships empty/ },
    'Trade-setup scanner': { badge: 'Beta', journey: 'scanner', step: 'Its replay holds the rule only at bar 66', data: /^Data: Data Gated — no price history ships with this site/ },
  };
  const status = (await getAll(['/status'])).get('/status');
  const said = [];
  if (!status || status.status !== 200) p.push(`/status: ${status?.status || 'no answer'}, not 200`);
  else {
    /* The register is in a closed <details> since Day-10 IW-21; read it open here. */
    const tree = B.htmlTree(status.body.replace(/<details class="status-fold"/g, '<details class="status-fold" open'));
    const rows = all(tree).filter(n => n.tag === 'tr');
    for (const [name, w] of Object.entries(WANT)) {
      const tr = rows.find(r => all(r).some(n => n.tag === 'div' && sight(n) === name));
      if (!tr) { p.push(`/status serves no register row "${name}"`); continue; }
      const split = all(tr).find(n => n.tag === 'dl' && has(n, 'status-split'));
      if (!split) { p.push(`/status: "${name}" serves no Model / Data lines`); continue; }
      const line = (k) => all(split).find(n => has(n, 'status-split-row') && attr(n, 'data-split') === k);
      const model = line('model'), data = line('data');
      const mt = model ? sight(model) : '', dt = data ? sight(data) : '';
      if (!model || !new RegExp(`^Model: ${w.badge} — `).test(mt)) p.push(`/status: "${name}" does not read "Model: ${w.badge} — …": "${mt.slice(0, 90)}"`);
      const slot = model ? all(model).find(n => has(n, 'proof-result')) : null;
      if (!slot) p.push(`/status: "${name}"'s model line serves no recorded result`);
      else {
        if (attr(slot, 'data-proof-journey') !== w.journey) p.push(`/status: "${name}"'s model line is ${attr(slot, 'data-proof-journey')}'s journey, not ${w.journey}'s`);
        const inner = /<span class="proof-result"[^>]*>([\s\S]*?)<\/span><\/dd>/.exec(status.body.slice(status.body.indexOf(name)))?.[1];
        if (typeof want.proof === 'function' && inner !== want.proof(w.journey, w.step)) p.push(`/status: "${name}"'s last result is not the record's: served "${(inner || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90)}"`);
      }
      if (!data || !w.data.test(dt)) p.push(`/status: "${name}" does not read "Data: Data Gated — …" as written: "${dt.slice(0, 120)}"`);
      said.push(`${name}: "${mt.slice(0, 40)}…" / "${dt.slice(0, 50)}…"`);
    }
  }
  judge(p, `/status serves the Cash Wheel, the comparables register and the scanner each on two lines (the claims audit, rank 7): ${said.join('; ')}`,
    '/status does not say what a tool\'s badge and its Data Gated rest on');
}
/* ---- end claims-status-splits ---- */


/* ---- claims-filed-defaults ---- */
/* FILED COMPANIES AS THE DEFAULTS (the owner's decision of 11 Oct 2026; the
   claims audit, rank 13: F-05). /how-it-works's report preview opened on
   Maybank and /compare's first visit compared MAYBANK with PBBANK —
   synthetic figures on real banks' names, the example the owner kept out
   on 7 Oct. Held on what a first visit is served:
   1. /how-it-works is drawn with the filings in, and its report preview
      opens on JPMorgan Chase, from its filed statements; no pick is Maybank;
   2. /compare opens on Apple and Microsoft, both filed, and on no Bursa
      bank. (A reader's saved comparison stays theirs: the default is only
      what store.read falls back to.) */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText, has = B.hasClass;
  const manifest = JSON.parse(read('prerender/manifest.json'));
  const got = await getAll(['/how-it-works', '/compare']);
  const said = {};
  const hiw = got.get('/how-it-works');
  if (manifest.pages?.['pages/how-it-works.html']?.state !== 'filings in') p.push(`/how-it-works's render is its ${manifest.pages?.['pages/how-it-works.html']?.state || 'missing'} state — drawn before the filed statements it opens on could land`);
  if (!hiw || hiw.status !== 200) p.push(`/how-it-works: ${hiw?.status || 'no answer'}, not 200`);
  else {
    const tree = hiwOpened(B, B.htmlTree(hiw.body), p);
    const seg = all(tree).find(n => has(n, 'hiw-seg'));
    const picks = seg ? all(seg).filter(n => attr(n, 'data-inert') === 'button' || n.tag === 'button').map(n => ({ label: sight(n), on: attr(n, 'data-on') !== null || attr(n, 'aria-pressed') === 'true' })) : [];
    said.picks = picks.map(x => `${x.label}${x.on ? ' (open)' : ''}`).join(', ');
    const on = picks.find(x => x.on);
    if (!on || on.label !== 'JPMorgan Chase') p.push(`/how-it-works's report preview opens on ${on ? `"${on.label}"` : 'no pick'}, not JPMorgan Chase (picks: ${said.picks || 'none'})`);
    if (picks.some(x => /Maybank/i.test(x.label))) p.push(`/how-it-works still offers Maybank as an example (picks: ${said.picks})`);
    const panel = all(tree).find(n => has(n, 'hiw-panel') && all(n).some(x => has(x, 'hiw-label')));
    const label = panel ? sight(all(panel).find(x => has(x, 'hiw-label'))) : '';
    said.label = label;
    if (!/^JPMorgan Chase & Co\.?: from audited statements filed with the SEC\.$/i.test(label)) p.push(`/how-it-works's preview reads "${label.slice(0, 120)}", not JPMorgan Chase's filed statements`);
  }
  const cmp = got.get('/compare');
  if (!cmp || cmp.status !== 200) p.push(`/compare: ${cmp?.status || 'no answer'}, not 200`);
  else {
    const tree = B.htmlTree(cmp.body);
    const chosen = all(tree).filter(n => /^cmp-chip-/.test(attr(n, 'id') || '') && attr(n, 'data-on') !== null).map(n => sight(n));
    said.compare = chosen.join(', ');
    if (chosen.length !== 2 || !chosen.some(x => /^AAPL\b/.test(x)) || !chosen.some(x => /^MSFT\b/.test(x))) p.push(`/compare's first visit compares ${said.compare || 'nothing'}, not Apple and Microsoft`);
    if (chosen.some(x => /MAYBANK|PBBANK/.test(x))) p.push(`/compare's first visit still compares a Bursa bank (${said.compare})`);
  }
  judge(p, `filed companies as the defaults (the owner's decision of 11 Oct 2026): /how-it-works opens on JPMorgan Chase — "${said.label || '—'}" (picks ${said.picks || '—'}); /compare opens on ${said.compare || '—'}`,
    'a first visit opens on Maybank, or on a pair that is not Apple and Microsoft');
}
/* ---- end claims-filed-defaults ---- */


/* ---- eq-comparability ---- */
/* EQUITIES COMPARABILITY ON COMPARE (the 12 and 13 Oct 2026 audits,
   #5/#6; compareYears, 50-views-studio.js). Apple's latest fiscal year is
   FY2025 and Microsoft's FY2026, and every column read its own: the served
   first visit set FY2025 beside FY2026 under "Revenue, latest year". Held
   on /compare and /app/equities/compare as served (Apple and Microsoft, the
   default):
   1. the fiscal-year switch, on "Same fiscal year (FY2025)" — the year both
      hold — with "Each company’s latest" beside it;
   2. both columns' reporting period FY2025, the scale rows named FY2025,
      and no figure tagged with a year (the columns are on one label);
   3. each column head's year line: "year-end not in this dataset", as the
      shipped statements hold no year-end — never a month assumed. */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText, has = B.hasClass;
  const paths = ['/compare', '/app/equities/compare'];
  const got = await getAll(paths);
  const said = [];
  for (const path of paths) {
    const res = got.get(path);
    if (!res || res.status !== 200) { p.push(`${path}: ${res?.status || 'no answer'}, not 200`); continue; }
    const tree = B.htmlTree(res.body);
    const card = all(tree).find(n => has(n, 'cmp-years'));
    const picks = card ? all(card).filter(n => /^cmp-years-(common|latest)$/.test(attr(n, 'id') || '')).map(n => ({ label: sight(n), on: attr(n, 'data-on') !== null || attr(n, 'aria-pressed') === 'true' })) : [];
    const on = picks.filter(x => x.on).map(x => x.label);
    if (!card || attr(card, 'data-cmp-years') !== 'common') p.push(`${path}: no fiscal-year switch on the common year (${card ? attr(card, 'data-cmp-years') : 'none served'})`);
    if (on.join() !== 'Same fiscal year (FY2025)' || !picks.some(x => /^Each company[’']s latest$/.test(x.label))) p.push(`${path}: the switch offers ${picks.map(x => `"${x.label}"${x.on ? ' (on)' : ''}`).join(', ') || 'nothing'}, not "Same fiscal year (FY2025)" on and "Each company’s latest"`);
    const table = all(tree).find(n => n.tag === 'table' && has(n, 'dt-pagesticky'));
    const heads = table ? all(table).filter(n => n.tag === 'th' && all(n).some(x => has(x, 'filed-mark'))) : [];
    const lines = heads.map(th => { const y = all(th).find(x => has(x, 'cmp-yearend')); return y ? sight(y) : null; });
    if (heads.length !== 2 || !lines.every(l => l === 'year-end not in this dataset')) p.push(`${path}: the column heads' year lines read ${JSON.stringify(lines)} over ${heads.length} filed columns, not "year-end not in this dataset" for each`);
    if (table && lines.some(l => /January|February|March|April|May|June|July|August|September|October|November|December/.test(l || ''))) p.push(`${path}: a column head names a year-end month the shipped statements do not hold`);
    const rows = table ? all(table).filter(n => n.tag === 'tr') : [];
    const cellsOf = (label) => { const tr = rows.find(r => { const c = all(r).find(x => x.tag === 'td'); return c && sight(c) === label; }); return tr ? all(tr).filter(x => x.tag === 'td').slice(1).map(x => sight(x)) : null; };
    const period = cellsOf('Reporting period');
    if (!period || period.length !== 2 || !period.every(t => /^FY2025\b/.test(t))) p.push(`${path}: the reporting periods read ${JSON.stringify(period)}, not FY2025 for both`);
    if (!cellsOf('Revenue, FY2025') || cellsOf('Revenue, latest year')) p.push(`${path}: the revenue row is not named for FY2025`);
    const tags = table ? all(table).filter(x => has(x, 'cmp-fy')).length : 0;
    if (tags) p.push(`${path}: ${tags} figures carry a year tag, where both columns read FY2025`);
    said.push(`${path} "${on.join()}" on, periods ${(period || []).join(' / ')}, heads "${lines.join('" / "')}"`);
  }
  judge(p, `Compare's served first visit on the fiscal year Apple and Microsoft both hold (the 12 and 13 Oct 2026 audits, #5/#6): ${said.join('; ')}`,
    'the served comparison reads each company\'s latest year, or its column heads do not say the year-end is not held');
}
/* ---- end eq-comparability ---- */


/* ---- claims-cash-required-name ---- */
/* "CASH REQUIRED (WITH A 3-MONTH RESERVE)" (the owner's decision of 11 Oct
   2026; the claims audit, rank 9: F-06, R-11). The calculator, the client
   proposal, the decision record, the opportunity register and the property
   dock called the model's total "Safe cash (required)", and the cash chart
   said "to be safe": "safe" promised a safety the figure is not — the cash
   to complete, the renovation and set-up, and the reserve. Held on every
   page served: no "safe cash" and no "to be safe"; the calculator and the
   decision record say "Cash required (with a 3-month reserve)" on the
   sample, whose reserve is three months. */
{
  const p = [];
  const got = await getAll(statics);
  const at = statics.filter(path => /\bsafe cash\b|\bto be safe\b|\bbeing safe\b/i.test(pageText(got.get(path)?.body || '')));
  if (at.length) p.push(`"safe cash" or "to be safe" is still served on ${at.join(', ')}`);
  for (const path of ['/property/calculator', '/decision-record'])
    if (!/Cash required \(with a 3-month reserve\)/.test(pageText(got.get(path)?.body || ''))) p.push(`${path} does not serve "Cash required (with a 3-month reserve)"`);
  judge(p, `"Cash required (with a 3-month reserve)", not "safe cash" (the owner's decision of 11 Oct 2026): no page serves "safe cash" or "to be safe"; /property/calculator and /decision-record say it as approved`,
    'a served page still calls the cash required "safe"');
}
/* ---- end claims-cash-required-name ---- */


/* ---- claims-business-planning ---- */
/* "BUSINESS PLANNING IS NEXT." (the owner's decision of 11 Oct 2026; the
   claims audit, rank 20: R-20). The footer of every page and the site
   root's description, og: and twitter: tags promised a next release no plan
   or date is behind. They say "planned, not yet scheduled" — from
   POSITIONING, typed once (wording-check) — and Business Intelligence is
   named, since 1 Nov 2026 (QT-SCOPE-02), only in /how-it-works's one "Not built
   yet" line and never as a link (held by the homepage block above). Held on every page served: no "is next", and
   since 2 Nov 2026 (QT-D20-02) the footer's line and the root's description
   do not name the unbuilt product at all: the three tools that exist. */
{
  const p = [];
  const got = await getAll(statics);
  const next = statics.filter(path => /Business planning is next/i.test(got.get(path)?.body || ''));
  if (next.length) p.push(`"Business planning is next." is served on ${next.length} page(s): ${next.slice(0, 6).join(', ')}${next.length > 6 ? ' …' : ''}`);
  const foot = (/<p class="body foot-desc">([^<]*)<\/p>/.exec(got.get('/about')?.body || '') || [])[1]?.replace(/&amp;/g, '&') || '';
  const desc = headOf(got.get('/')?.body || '').description || '';
  if (/Business planning|Business Intelligence/.test(foot) || !/model a property\.$/.test(foot)) p.push(`the footer's line reads "${foot}"`);
  if (/Business planning|Business Intelligence/.test(desc) || !/model a property\./.test(desc)) p.push(`/'s description reads "${desc}"`);
  judge(p, `business planning (the owner's decision of 11 Oct 2026; QT-D20-02): no page says it "is next", and neither the footer nor the description names it; the footer reads "${foot}"`,
    'a page still says business planning is next');
}
/* ---- end claims-business-planning ---- */


/* ---- furthest-step-served ---- */
/* THE FURTHEST STEP, SERVED (the owner's decision D15c, 7 Oct 2026; the
   claims audit, rank 15). A record of how far the reader has got in each
   product, kept in this browser and never sent:
   - /my/data serves its card as a fresh visitor's: each product "Not
     started", no step and no date;
   - its render read the record (furthestStep in data-served-reads), so a
     reader who holds one waits for their own (FIRST_SCRIPT, build.mjs);
   - /privacy names it, and says the list it is in is never sent. */
{
  const p = [];
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  const got = await getAll(['/my/data', '/privacy']);
  const said = [];
  const r = got.get('/my/data');
  if (!r || r.status !== 200) p.push(`/my/data: ${r?.status || 'no answer'}, not 200`);
  else {
    const tree = B.htmlTree(r.body);
    const card = all(tree).find(n => attr(n, 'data-furthest') !== null);
    if (!card) p.push('/my/data serves no furthest-step card');
    else {
      const rows = all(card).filter(n => attr(n, 'data-furthest-product') !== null);
      if (rows.length !== 3) p.push(`/my/data's furthest-step card serves ${rows.length} products, not 3`);
      rows.forEach(n => {
        const t = sight(n);
        if (attr(n, 'data-furthest-n') !== '0' || !/^Not started · first step: /.test(t) || /\d/.test(t)) p.push(`/my/data serves ${attr(n, 'data-furthest-product')} as "${t}" to a fresh visitor`);
        said.push(`${attr(n, 'data-furthest-product')} "${t}"`);
      });
      if (!/never sent anywhere/.test(sight(card))) p.push('/my/data\'s furthest-step card does not say the record is never sent');
    }
    const html = all(tree).find(n => n.tag === 'html');
    if (!/(^|\s)furthestStep:/.test(attr(html, 'data-served-reads') || '')) p.push('/my/data\'s render did not read the furthest-step record (no furthestStep in data-served-reads)');
  }
  const pv = pageText(got.get('/privacy')?.body || '');
  if (!/the furthest step you have reached in each product/.test(pv)) p.push('/privacy does not name the furthest-step record');
  judge(p, `the furthest step, served (D15c): /my/data ${said.join(', ')}, its render reading the record; /privacy names it`,
    'the furthest-step record is not served as a fresh visitor\'s, or not named on /privacy');
}
/* ---- end furthest-step-served ---- */

/* ---- pu-provenance-served ---- */
/* ONE SOURCED RECORD (the 11 Oct 2026 daily audit, #7). What a record's
   provenance is made of is asked where it is recorded, as served before any
   script: /property/opportunities asks where the property was found and
   the date that source is from (beside the day it is recorded, which the
   register keeps itself); /property/comparables's guided flow says a
   record is the locality's, never a building's, and never a verified
   transaction. model-test (pu-provenance) holds the record's three carried
   to a Lab column, a comparison and a saved property. */
{
  const p = [];
  const got = await getAll(['/property/opportunities', '/property/comparables']);
  const opp = got.get('/property/opportunities'), cmp = got.get('/property/comparables');
  const ot = opp?.status === 200 ? pageText(opp.body) : '', ct = cmp?.status === 200 ? pageText(cmp.body) : '';
  if (!ot) p.push(`/property/opportunities: ${opp?.status || 'no answer'}, not 200`);
  else {
    if (!/Where you found it/.test(ot)) p.push('/property/opportunities does not ask where the property was found');
    if (!/The date it is from/.test(ot)) p.push('/property/opportunities does not ask the date its source is from');
  }
  if (!ct) p.push(`/property/comparables: ${cmp?.status || 'no answer'}, not 200`);
  else if (!/never a building/.test(ct) || !/never shown as a verified transaction/.test(ct)) p.push('/property/comparables\'s guided flow does not say a record is the locality\'s, never a building\'s, and never a verified transaction');
  judge(p, 'a record\'s provenance, as served: /property/opportunities asks where it was found and the date its source is from; /property/comparables says a record is the locality\'s, never a building\'s, never a verified transaction',
    'a page that records a property or a price does not ask, or say, what its record rests on');
}
/* ---- end pu-provenance-served ---- */

/* ---- kuching-map ---- */
/* THE KUCHING SCHEME MAP, AS SERVED (the owner's decision of 12 Oct 2026;
   92-kuching-map.js, map-assets.mjs). A fetch that runs no script reads:
   1. /property/areas/map served 200 with its own head and h1, and the area
      screen's two views linked from both pages;
   2. its list twin whole: every Kuching residential scheme in
      data/map/kuching-schemes.json, once — each placed one with its
      placement confidence (one of the map's two labels) and its evidence,
      word for word, and the not placed under their reasons; and no NAPIC
      figure in the served page (they come with the script, under each
      scheme, and are never on the map);
   3. the map's box with its attribution: "© OpenStreetMap contributors",
      linked to openstreetmap.org/copyright;
   4. no other site anywhere the map is made of: nothing the page loads, its
      stylesheet's url()s, MapLibre's stylesheet, the style (every address a
      path on this site, and its glyphs and sprites served from them), the
      map's own code in the app (src/js/92-kuching-map.js) and the vendored
      code (only the addresses reviewed in map-assets.mjs, none of which is
      fetched) — the one off-site address in the page is the attribution's
      link;
   5. the policy every address is sent: one text, naming no origin but this
      site's, and against the policy before the map exactly worker-src
      'self' and blob: images added (connect-src 'self'); the vendored files
      served with it, as JavaScript or CSS, nosniff, cached for their year;
   6. the tile file content-named (kuching-<YYYYMMDD>.pmtiles, as the
      manifest records), under 10MB, and answered in byte ranges (206);
   7. no figure in any feature the map draws: kmFeatures (the drawn layers'
      data, evaluated from the source over the placed schemes) holds a
      scheme's name, method and confidence and nothing else. */
{
  const p = [], said = {};
  const B = await import('./build.mjs');
  const M = await import('./map-assets.mjs');
  const all = B.allOf, attr = B.attrOf, cls = B.hasClass, sight = B.sightText;
  const PATH = '/property/areas/map';
  const doc = JSON.parse(read(M.SCHEMES_FILE));
  const man = JSON.parse(read(M.MANIFEST_FILE));
  const got = await getAll([PATH, '/property/areas']);
  const r = got.get(PATH);
  if (r.status !== 200) p.push(`${PATH}: ${described(r)}`);
  else {
    const head = headOf(r.body), want = expectHead(PATH);
    for (const k of ['title', 'description', 'canonical']) if (head[k] !== want[k]) p.push(`${PATH}: its ${k} is ${JSON.stringify(head[k])}, not the router's ${JSON.stringify(want[k])}`);
    const tree = B.htmlTree(r.body);
    const views = all(tree).find(n => attr(n, 'id') === 'views');
    const vt = views ? sight(views) : '';
    const h1 = views ? all(views).filter(n => n.tag === 'h1') : [];
    said.h1 = h1.length ? sight(h1[0]).trim() : null;
    if (h1.length !== 1 || said.h1 !== 'Kuching scheme map') p.push(`${PATH}: #views serves ${h1.length} h1 ("${said.h1}"), not its own one`);
    /* 2. The list twin. */
    const items = views ? all(views).filter(n => cls(n, 'km-item')) : [];
    said.items = items.length;
    const byName = new Map(items.map(n => [attr(n, 'data-scheme')?.replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"'), n]));
    if (items.length !== doc.schemes.length || byName.size !== doc.schemes.length) p.push(`${PATH}: the list serves ${items.length} schemes (${byName.size} names), where ${M.SCHEMES_FILE} holds ${doc.schemes.length}`);
    const LABELS = { 'named-feature': 'Named in OpenStreetMap', 'lanes-named': 'Its lanes carry the name' };
    let placed = 0;
    for (const s of doc.schemes) {
      const n = byName.get(s.scheme);
      if (!n) { p.push(`${PATH}: the list does not serve “${s.scheme}”`); continue; }
      const chip = all(n).find(x => cls(x, 'km-conf'));
      const ev = all(n).find(x => cls(x, 'km-ev'));
      if (s.status === 'placed') {
        placed++;
        if (!chip || sight(chip).trim() !== LABELS[s.confidence]) p.push(`${PATH}: placed “${s.scheme}” is served with ${chip ? `the label “${sight(chip).trim()}”` : 'no placement-confidence label'}, not “${LABELS[s.confidence]}”`);
        if (!ev || sight(ev).replace(/\s+/g, ' ').trim() !== s.evidence.said) p.push(`${PATH}: placed “${s.scheme}” is served without its evidence (“${s.evidence.said.slice(0, 60)}…”)`);
      } else if (chip) p.push(`${PATH}: “${s.scheme}” is not placed and is served with a placement label`);
      const group = (() => { for (let c = n.parent; c; c = c.parent) if (cls(c, 'km-group')) return (B.classOf(c).match(/km-group-([a-z-]+)/) || [])[1]; return null; })();
      const wantGroup = s.status === 'placed' ? 'placed' : s.status === 'not-a-place' ? 'not-a-place' : s.reason;
      if (group !== wantGroup) p.push(`${PATH}: “${s.scheme}” is served under ${group || 'no group'}, not ${wantGroup}`);
    }
    said.placed = placed;
    for (const [g, words] of [['weak', 'Not placed'], ['none', 'Not placed'], ['street', 'Not placed']]) {
      const sec = all(views || tree).find(n => cls(n, `km-group-${g}`));
      if (doc.schemes.some(s => s.reason === g) && (!sec || !sight(sec).includes(words))) p.push(`${PATH}: the not-placed group “${g}” is not served as “${words} …”`);
    }
    const figure = vt.match(/RM\s?\d[\d,]*/);
    if (figure) p.push(`${PATH}: the served page holds a figure (“${figure[0]}”) — NAPIC's ranges come with the script, under each scheme, and none is on the map`);
    /* 3. The attribution. */
    const box = all(views || tree).find(n => attr(n, 'id') === 'km-box');
    const credit = box ? all(box).find(n => cls(n, 'km-attrib')) : null;
    const link = credit ? all(credit).find(n => n.tag === 'a') : null;
    said.credit = credit ? sight(credit).replace(/\s+/g, ' ').trim() : null;
    if (!box) p.push(`${PATH}: serves no map box (#km-box)`);
    if (!credit || said.credit !== '© OpenStreetMap contributors' || attr(link, 'href') !== 'https://www.openstreetmap.org/copyright') p.push(`${PATH}: the map's attribution is ${said.credit ? `“${said.credit}”` : 'not served'}${link ? ` linked to ${attr(link, 'href')}` : ''}, not “© OpenStreetMap contributors” linked to https://www.openstreetmap.org/copyright`);
    /* 4. No other site: what the page loads, and its anchors. */
    const loads = [...r.body.matchAll(/<(?:script|img|iframe|source|video|audio|embed|track)\b[^>]*\b(?:src|srcset|poster)="([^"]*)"|<link\b[^>]*\bhref="([^"]*)"|url\(\s*['"]?([^'")]+)/gi)].map(m => m[1] || m[2] || m[3]);
    const offLoads = loads.filter(u => /^(https?:)?\/\//i.test(u) && !u.startsWith(ORIGIN));
    if (offLoads.length) p.push(`${PATH}: the page loads from another site: ${offLoads.join(', ')}`);
    const viewsHtml = r.body.slice(r.body.indexOf('<div id="views"'), r.body.indexOf('<div class="disclosure"'));
    const offLinks = [...viewsHtml.matchAll(/\bhref="((?:https?:)?\/\/[^"]+)"/g)].map(m => m[1]).filter(u => u !== 'https://www.openstreetmap.org/copyright' && !u.startsWith(ORIGIN));
    if (offLinks.length) p.push(`${PATH}: #views links off the site beyond the attribution: ${offLinks.join(', ')}`);
    const cssHref = (r.body.match(/<link rel="stylesheet" href="([^"]+)"/) || [])[1];
    const css = cssHref ? (await get(cssHref)).body : '';
    const cssOff = [...css.matchAll(/url\(\s*['"]?((?:https?:)?\/\/[^'")]+)|@import\s+(?:url\()?['"]?((?:https?:)?\/\/[^'")]+)/gi)].map(m => m[1] || m[2]);
    if (!css) p.push(`${PATH}: its stylesheet ${cssHref} could not be read`);
    if (cssOff.length) p.push(`the app's stylesheet loads from another site: ${cssOff.join(', ')}`);
    const mlCss = await get(`/${M.VENDOR_ML}/maplibre-gl.css`);
    const mlOff = [...mlCss.body.matchAll(/url\(\s*['"]?((?:https?:)?\/\/[^'")]+)/gi)].map(m => m[1]);
    if (mlCss.status !== 200 || mlOff.length) p.push(`/${M.VENDOR_ML}/maplibre-gl.css: ${mlCss.status !== 200 ? described(mlCss) : `loads from another site: ${mlOff.join(', ')}`}`);
    const mod = read('src/js/92-kuching-map.js');
    const modUrls = M.urlsIn(mod).filter(u => u !== 'https://www.openstreetmap.org/copyright');
    if (modUrls.length) p.push(`src/js/92-kuching-map.js names another site: ${modUrls.join(', ')}`);
    for (const [f, allowed] of Object.entries(M.VENDOR_URLS)) {
      const v = await get(`/${f}`);
      if (v.status !== 200) { p.push(`/${f}: ${described(v)}`); continue; }
      const extra = M.urlsIn(v.body).filter(u => !allowed.includes(u));
      if (extra.length) p.push(`/${f} names ${extra.join(', ')}, not reviewed as never fetched (VENDOR_URLS, map-assets.mjs)`);
      if (/\.(m?js)$/.test(f) && !/javascript/.test(v.type)) p.push(`/${f} is served as ${v.type}, not JavaScript (a module and a module worker refuse it)`);
      if (/\.css$/.test(f) && !/text\/css/.test(v.type)) p.push(`/${f} is served as ${v.type}, not CSS`);
      if (v.headers.get('cache-control') !== 'public, max-age=31536000, immutable') p.push(`/${f} is cached "${v.headers.get('cache-control')}", not for its year`);
      if (v.headers.get('x-content-type-options') !== 'nosniff') p.push(`/${f} is not served nosniff`);
      if (!v.headers.get('content-security-policy')) p.push(`/${f} is served no Content-Security-Policy (MapLibre's worker takes its policy from its own response)`);
    }
    /* The style, as the page asks for it, and the glyphs and sprites it names. */
    for (const [flavor, f] of Object.entries(M.STYLE_FILES)) {
      const v = DATA_VERSIONS[f.slice('data/'.length)];
      if (!v) { p.push(`${f} has no version stamped in the app (DATA_VERSIONS)`); continue; }
      const sr = await get(`/${f}?v=${v}`);
      if (sr.status !== 200) { p.push(`/${f}: ${described(sr)}`); continue; }
      let style = null;
      try { style = JSON.parse(sr.body); } catch { p.push(`/${f} is not JSON`); continue; }
      p.push(...M.styleProblems(style, { root: null, label: `/${f}`, tile: man.tiles.file, flavor }));
      const glyph = style.glyphs.replace('{fontstack}', encodeURIComponent('Noto Sans Regular')).replace('{range}', '0-255');
      for (const u of [glyph, `${style.sprite}.json`, `${style.sprite}.png`, `${style.sprite}@2x.json`, `${style.sprite}@2x.png`]) {
        const g = await get(u);
        if (g.status !== 200) p.push(`${u}, which /${f} names, is ${described(g)}`);
      }
      said.style = (said.style || 0) + 1;
    }
  }
  /* 1b. The area screen links its two views. */
  const ar = got.get('/property/areas');
  for (const [at, res] of [[PATH, r], ['/property/areas', ar]]) {
    const nav = /<nav class="km-views"[^>]*>([\s\S]*?)<\/nav>/.exec(res?.body || '')?.[1] || '';
    if (!/href="\/property\/areas"[^>]*>Localities</.test(nav) || !/href="\/property\/areas\/map"[^>]*>Kuching scheme map</.test(nav)) p.push(`${at}: does not serve the area screen's two views as links (Localities, Kuching scheme map)`);
  }
  /* 5. The policy. */
  const cspOf = (res) => res?.headers?.get('content-security-policy') || '';
  const tileRel = man.tiles.file;
  const sample = await getAll([`/${M.VENDOR_ML}/maplibre-gl-worker.mjs`]);
  const policies = [cspOf(r), cspOf(ar), cspOf(sample.get(`/${M.VENDOR_ML}/maplibre-gl-worker.mjs`))];
  if (policies.some(x => !x) || new Set(policies).size !== 1) p.push(`the map page, the area screen and MapLibre's worker are not sent one policy (${new Set(policies).size} different)`);
  else {
    const cfg = { headers: [{ source: PATH, headers: [{ key: 'Content-Security-Policy', value: policies[0] }] }, ...VERCEL.headers.filter(g => g.source === '/vendor/(.*)' || /^\/\(\(\?!data\//.test(g.source))] };
    p.push(...B.mapCspProblems(cfg));
    said.csp = Object.entries(B.CSP_MAP_ADDS).map(([k, v]) => `${k} +${v.join(' ')}`).join(', ');
  }
  /* 6. The tile file: its name, its size, its ranges. */
  if (!/^data\/tiles\/kuching-\d{8}\.pmtiles$/.test(tileRel || '')) p.push(`the manifest's tile file ${tileRel} is not named kuching-<YYYYMMDD>.pmtiles`);
  try {
    const t = await fetch(`${BASE}/${tileRel}`, { headers: { Range: 'bytes=0-126' }, signal: AbortSignal.timeout(30000) });
    const range = t.headers.get('content-range') || '';
    const size = Number((range.match(/\/(\d+)$/) || [])[1]);
    const body = Buffer.from(await t.arrayBuffer());
    said.tile = `${tileRel}, ${(size / 1048576).toFixed(2)}MB`;
    if (t.status !== 206) p.push(`/${tileRel} answered a byte range ${t.status}, not 206 — the map reads its tiles in ranges`);
    if (!(size > 0) || size >= M.TILE_LIMIT) p.push(`/${tileRel} is ${size} bytes, not under 10MB`);
    if (size !== man.files[tileRel]?.bytes) p.push(`/${tileRel} is ${size} bytes, where the manifest records ${man.files[tileRel]?.bytes}`);
    if (body.subarray(0, 7).toString('latin1') !== 'PMTiles') p.push(`/${tileRel} does not start as a PMTiles archive`);
    if (t.headers.get('cache-control') !== 'public, max-age=31536000, immutable') p.push(`/${tileRel} is cached "${t.headers.get('cache-control')}"`);
  } catch (e) { p.push(`/${tileRel}: ${e.message}`); }
  /* 7. No figure in the drawn layers' data. */
  {
    const src = read('src/js/92-kuching-map.js');
    const at = src.indexOf('\nfunction kmFeatures(');
    const end = src.indexOf('\n}\n', at);
    const placedSchemes = B.kuchingMapData().schemes.filter(s => s.status === 'placed');
    const vm = await import('node:vm');
    const f = at < 0 ? null : vm.runInNewContext(`(${src.slice(at + 1, end + 2).replace(/^function kmFeatures\(schemes = kmPlaced\(\)\)/, 'function (schemes)')})`, {});
    if (!f) p.push('src/js/92-kuching-map.js has no kmFeatures, the drawn layers\' data');
    else {
      const out = f(placedSchemes);
      const feats = [...out.areas.features, ...out.points.features];
      said.features = feats.length;
      if (out.areas.features.length !== placedSchemes.length) p.push(`kmFeatures draws ${out.areas.features.length} areas for ${placedSchemes.length} placed schemes`);
      for (const ft of feats) {
        const keys = Object.keys(ft.properties).sort().join(',');
        if (keys !== 'confidence,i,method,name') p.push(`a drawn feature carries ${keys}, not only its name, method and confidence`);
        const text = JSON.stringify({ ...ft.properties, i: undefined });
        if (/RM\s?\d|\d{1,3}(,\d{3})+|\bprice\b|\brent\b|observation/i.test(text)) p.push(`a drawn feature holds a figure: ${text}`);
      }
    }
  }
  judge(p, `${PATH} is served its own page (h1 "${said.h1}") with its list twin — ${said.items} schemes, ${said.placed} placed each with its confidence label and evidence, the rest under their reasons, no figure in the page — and the attribution "${said.credit}" linked to openstreetmap.org/copyright; no other site in the page, its stylesheet, MapLibre's, the ${said.style || 0} styles (glyphs and sprites served from their own paths), the map's code or the vendored code; one policy, adding only ${said.csp || '—'}; the tile file ${said.tile || '—'} answered in ranges; the ${said.features || 0} drawn features hold no figure`,
    'the Kuching scheme map is not served as it must be: its list, its attribution, its files on this site alone, its policy or its tile file');
}
/* ---- end kuching-map ---- */

/* ---- journey-bar-served ---- */
/* THE PROPERTY JOURNEY BAR, AS SERVED (the 13 Oct 2026 audit, #7, the
   owner's choice; 88-property-flow.js). A fetch that runs no script reads,
   on each of the eight served Property addresses:
   - the five steps, Explore · Analyse · Evidence · Compare · Save, the
     page's own marked — Evidence on the calculator, where a property's
     figures become the reader's;
   - under them the context line, a fresh visitor's: on the calculator, the
     explore pages and My properties "The sample deal · Residential ·
     Subsale · Sample figures: 10 of 10" — the property, how it is bought
     and what it is (the route questions' summary), its evidence as a
     count — and nothing of moves in a Lab not opened; on /property and
     /property/lab, whose heading names the property and the route, its
     evidence and "No unsaved moves", the same words beside the sliders
     for a phone;
   - a count and never a figure: no ringgit, no percentage, no other digit;
   - the calculator's line counting what its review counts (10 sample
     inputs);
   - each render having read the calculator's deal and the saved work, so
     a reader holding their own is kept from the sample deal's line until
     the script draws theirs (FIRST_SCRIPT, build.mjs).
   Fails on acc59142: four steps and no context line on any of the eight. */
{
  const B = await import('./build.mjs');
  const all = B.allOf, attr = B.attrOf, sight = B.sightText;
  /* The calculator marks Analyse, as the Lab does (the owner, 16 Nov 2026:
     the highlighted stage matches the activity): Evidence is marked there
     only once the Evidence step is pressed, which no served page has had. */
  const WANT = { '/property': ['analyse', 'lab'], '/property/calculator': ['analyse', 'calc'], '/property/models': ['save', 'calc'],
    '/property/opportunities': ['explore', 'calc'], '/property/comparables': ['explore', 'calc'], '/property/areas': ['explore', 'calc'], '/property/areas/map': ['explore', 'calc'] };
  const p = [], said = [];
  const got = await getAll(Object.keys(WANT));
  for (const [path, [here, where]] of Object.entries(WANT)) {
    const r = got.get(path);
    if (!r || r.status !== 200) { p.push(`${path}: ${r ? described(r) : 'not fetched'}`); continue; }
    const tree = all(B.htmlTree(r.body));
    const views = tree.find(n => attr(n, 'id') === 'views');
    const nodes = views ? all(views) : [];
    const flow = nodes.find(n => n.tag === 'nav' && B.hasClass(n, 'pf-flow'));
    if (!flow) { p.push(`${path} serves no property flow`); continue; }
    const inFlow = all(flow);
    /* Every Property page's track is one line from 640px (the owner, 29–30
       Nov 2026: "Replace any duplicated step navigation with a compact
       Current step / Next action indicator"): the step it is at, named and
       marked, and the count (not on the Lab, whose stages 1–2–3 say it).
       The five steps are a phone's alone — the app draws them under 640px,
       on the explore pages and My properties, in their own list (.pf-steps) —
       and the served page is the 1280px render, so no page serves them, and
       no step stands outside the one-line track. */
    const now = inFlow.find(n => attr(n, 'id') === 'pf-now');
    const nowSaid = now ? sight(now).replace(/\s+/g, ' ').trim() : '';
    const label = { explore: 'Explore', analyse: 'Analyse', save: 'Save' }[here];
    const nowWant = where === 'lab' ? `Current step ${label}` : `Current step ${label} · 0 of 5 done`;
    if (nowSaid !== nowWant) p.push(`${path}: the one-line track reads "${nowSaid}", not "${nowWant}"`);
    const nowStep = now ? all(now).find(n => attr(n, 'id') === 'pf-now-step') : null;
    if (!nowStep || attr(nowStep, 'data-pf-step') !== here || attr(nowStep, 'aria-current') !== 'step' || attr(flow, 'data-pf-here') !== here) p.push(`${path}: the track marks ${nowStep ? attr(nowStep, 'data-pf-step') : 'no step'} (data-pf-here ${attr(flow, 'data-pf-here')}), not ${here}`);
    const list = inFlow.find(n => n.tag === 'ol' && B.hasClass(n, 'pf-steps'));
    const more = inFlow.filter(n => B.hasClass(n, 'pf-step') && n !== nowStep);
    if (list || more.length) p.push(`${path}: serves ${more.length} more step(s)${list ? ' in a list' : ''} beside the one-line track — the five steps only a phone draws (the render is 1280px wide)`);
    const byId = (id) => inFlow.find(n => attr(n, 'id') === id) || null;
    const t = (id) => { const n = byId(id); return n ? sight(n).replace(/\s+/g, ' ').trim() : null; };
    const ctx = byId('pf-ctx');
    if (!ctx) { p.push(`${path} serves no context line under the steps`); continue; }
    if (attr(ctx, 'data-pf-ctx') !== where) p.push(`${path}: the line names ${attr(ctx, 'data-pf-ctx')}'s property, not ${where === 'lab' ? 'the Lab\'s (its evidence and moves only)' : 'the calculator\'s deal'}`);
    const ev = byId('pf-ctx-ev');
    if (t('pf-ctx-ev') !== 'Sample figures: 10 of 10' || attr(ev, 'data-sample') !== '10' || attr(ev, 'data-of') !== '10') p.push(`${path}: the evidence reads "${t('pf-ctx-ev')}" (${attr(ev, 'data-sample')} of ${attr(ev, 'data-of')}), not "Sample figures: 10 of 10"`);
    /* The count is the Evidence step: a link to where its figures are
       confirmed — for the sample deal, the calculator's review. */
    const evTo = where === 'calc' ? ['/property/calculator'] : ['/property/calculator', '/property/models', '/property/opportunities'];
    if (ev && (ev.tag !== 'a' || !evTo.includes(attr(ev, 'href')))) p.push(`${path}: the evidence count is ${ev.tag === 'a' ? `a link to ${attr(ev, 'href')}` : `a <${ev.tag}>`}, not the Evidence step's link to ${evTo.join(' or ')}`);
    if (where === 'calc') {
      if (t('pf-ctx-what') !== 'The sample deal' || t('pf-ctx-route') !== 'Residential · Subsale') p.push(`${path}: the line names "${t('pf-ctx-what')}", "${t('pf-ctx-route')}", not "The sample deal", "Residential · Subsale"`);
      if (byId('pf-unsaved') || byId('pf-resume')) p.push(`${path}: the line speaks of moves, or offers Resume, in a Lab a fresh visitor has not opened`);
    } else {
      if (byId('pf-ctx-what') || byId('pf-ctx-route')) p.push(`${path}: the Lab's line names the property or the route its own heading names`);
      if (t('pf-unsaved') !== 'No unsaved moves' || attr(byId('pf-unsaved'), 'data-unsaved') !== '0') p.push(`${path}: the Lab's line reads "${t('pf-unsaved')}", not "No unsaved moves"`);
      const strip = nodes.find(n => attr(n, 'id') === 'lab-unsaved');
      const s = strip ? sight(strip).replace(/\s+/g, ' ').trim() : '';
      if (!/Sample figures: 10 of 10 · No unsaved moves\.$/.test(s)) p.push(`${path}: the line beside the sliders, a phone's, reads "${s}"`);
    }
    const line = sight(ctx).replace(/\s+/g, ' ');
    if (/RM|%/.test(line) || /\d/.test(line.replace(/\b10 of 10\b/g, ''))) p.push(`${path}: the line carries a figure: "${line.trim()}"`);
    const reads = attr(tree.find(n => n.tag === 'html'), 'data-served-reads') || '';
    if (!/(^|\s)deal:/.test(reads) || !/(^|\s)savedWork:/.test(reads)) p.push(`${path}: its render did not read the calculator's deal and the saved work (data-served-reads), so a reader holding their own would be shown the sample deal's line`);
    said.push(`${path} ${here}`);
  }
  const calc = got.get('/property/calculator');
  if (calc?.status === 200) { /* The Quick model's one count is the sentence of "What these figures rest on" (B3, 30 Oct 2026), not a review bar. */ const m = /(\d+) inputs? (?:is|are) still the tool’s illustrative default/.exec(pageText(calc.body)); if (!m || m[1] !== '10') p.push(`/property/calculator's review counts ${m ? m[1] : 'nothing'}, its line 10`); }
  judge(p, `the property journey bar as served: ${said.length} Property pages each serve a one-line track — "Current step …", its own step marked, and no other step (the five steps are a phone's, drawn by the app) (${said.join(', ')}); the evidence count the Evidence step's link; the context line under them — "The sample deal · Residential · Subsale · Sample figures: 10 of 10" on six, "Sample figures: 10 of 10 · No unsaved moves" on the Lab's two (its heading names the rest) and beside its sliders — a count and no figure, the calculator's count its review's; each render read the deal and the saved work`,
    'the property journey bar is not served as it is drawn for a fresh visitor');
}
/* ---- end journey-bar-served ---- */


/* ---- contact-status ---- */
/* NO MARKER ON A CUSTOMER PAGE, AND WHICH LABEL IS WHICH (the Day-4 report,
   17 Oct 2026: QT-D03-01 and QT-D04-01; the owner's 16 Oct rule — public
   copy helps the customer decide and act, internal placeholders stay out).
   Held as served:
   - /contact and /about carry no "To be supplied" text and no marker, and no
     run of digits that reads as a telephone number; /about says the operating
     entity and its registered address are not published yet and links no
     mailto:. /contact follows LAUNCH.contactEmail (15-derivation.js): with no
     address it says "Customer support is not available yet." and what the
     correction tool does and does not do, and links no mailto:; with the
     address the owner supplied (georgewong1014@gmail.com, 23 Oct 2026, the
     Day-10/11 reports) it says "Write to" that address, once, that nothing
     on the site sends a message by itself, that the report's last step hands
     the report over to send and the case stays "recorded here, not confirmed
     received", and not to include confidential information — its only
     mailto: links are to that address, and the interim line is gone.
     /privacy and /terms are drafts for counsel and keep their markers
     (counted, not forbidden); with the address set, /privacy no longer says
     there is no contact address, and says what writing to it hands over.
     Never an address this check invents: it reads the one in LAUNCH;
   - /property serves "See how your purchase price, financing and rent affect
     the cash you need and your monthly position. The Scenario Lab is beta."
     (QT-D15-02, 28 Oct 2026; it was "Calculations run on the figures you
     enter; the Scenario Lab is beta.") once, as the Lab's lede under its heading and its
     Beta badge (it replaced "Move a slider and every figure below follows."),
     with the product's Live badge in the tab row; the Property product never
     wears Beta;
   - on /app, the property step is "Start a property model in the Scenario
     Lab" with the product's Live badge, and its note says "The Scenario Lab
     is beta." (the Day-10 report, QT-D10-01: the step had worn the Lab's
     Beta badge, which read as Property being Beta); no Beta badge on
     /property or /app stands beside Property Intelligence's name. */
{
  const p = [], said = [];
  const got = await getAll(['/contact', '/about', '/privacy', '/terms', '/property', '/app']);
  const html = (path) => got.get(path)?.body || '';
  const SUPPORT = /\bcontactEmail:\s*'([^']*)'/.exec(read('src/js/15-derivation.js'))?.[1] ?? '';
  for (const path of ['/contact', '/about']) {
    const h = html(path), t = pageText(h);
    if (got.get(path)?.status !== 200) { p.push(`${path} is served ${got.get(path)?.status}`); continue; }
    if (/To be supplied/i.test(t) || /data-tbs=/.test(h)) p.push(`${path} still serves a "To be supplied" marker`);
    const main = (/<main\b[\s\S]*?<\/main>/.exec(h) || [h])[0];
    const mailtos = [...main.matchAll(/href="mailto:([^"]*)"/gi)].map(m => m[1]);
    if (path === '/contact' && SUPPORT) { if (!mailtos.length || mailtos.some(a => a !== SUPPORT)) p.push(`/contact links mailto: ${mailtos.join(', ') || 'nothing'}, not only ${SUPPORT}`); }
    else if (/mailto:/i.test(main)) p.push(`${path} links a mailto: address`);
    const body = pageText(main);
    if (/(\+?\d[\d\s().-]{7,}\d)/.test(body.replace(/\b(19|20)\d{2}\b/g, ''))) p.push(`${path} carries a run of digits that reads as a telephone number: "${/(\+?\d[\d\s().-]{7,}\d)/.exec(body)[0]}"`);
  }
  const contact = pageText(html('/contact'));
  if (SUPPORT) {
    const at = SUPPORT.replace(/[.+]/g, '\\$&');
    /* (Day-16, 29 Oct 2026; QT-D05-01) whom the address reaches, and that opening the email program is not
       sending: no reply time, backup person or entity (none is approved), and no "whoever is responsible". */
    if (!new RegExp(`Write to ${at} ?, the site owner’s support address\\. It opens your own email program; this site does not send the message or confirm that it arrived\\.`).test(contact)) p.push(`/contact does not say "Write to ${SUPPORT}, the site owner’s support address." and that opening the email program is not sending and nothing confirms arrival`);
    if (/whoever is responsible/i.test(contact)) p.push('/contact still says "whoever is responsible"');
    if (!/How to reach the site’s owner, who handles support and corrections — and what does not exist yet\./.test(contact)) p.push('/contact\'s lede does not name the site owner who handles support and corrections');
    if (/\b(within|hours?|business days?|reply|respond)\b/i.test(contact)) p.push(`/contact carries a response-time word ("${/\b(within|hours?|business days?|reply|respond)\b/i.exec(contact)[0]}"): no response time is approved`);
    /* (QTW-002, the owner's decision of 18 Nov 2026, wording of 27 Nov) copy and email are the route, in a sentence of their own; nothing is sent from the page. */
    if (!/Its last step shows you the report: copy it, or open it in your own email program, and send it to that address yourself\. Nothing is sent from this page\. Every case stays listed under Corrections ?\./.test(contact)) p.push('/contact does not say the report is copied or opened in the visitor’s own email program and sent by them, and that nothing is sent from the page');
    if (/can also submit it|switched on/.test(contact)) p.push('/contact still says the page can submit a report, or speaks of submitting being switched on');
    if (/where submitting from the page is switched on/.test(contact)) p.push('/contact still offers submitting from the page beside copy and email, "where … switched on"');
    if (/submit it from here, and a receipt/.test(contact)) p.push('/contact says the report can be submitted from here whether or not the deployment has switched submitting on');
    if (!/Do not include confidential or sensitive information\./.test(contact)) p.push('/contact no longer says not to include confidential or sensitive information');
    if (/Customer support is not available yet|because nobody has received it/.test(contact)) p.push('/contact still serves the no-address copy beside the address');
    if (contact.split(SUPPORT).length - 1 !== 1) p.push(`/contact says ${SUPPORT} ${contact.split(SUPPORT).length - 1} times, not once`);
    const priv = pageText(html('/privacy'));
    if (/there is no contact address yet|Until these are supplied there is no one to send a request to/.test(priv)) p.push('/privacy still says there is no contact address');
    if (!new RegExp(`If you write to ${at} ?, your email address, your message and anything you attach reach that mailbox`).test(priv)) p.push('/privacy does not say what writing to the address hands over');
    said.push(`the support address ${SUPPORT} on /contact, once, its only mailto:`);
  } else {
    if (!/Customer support is not available yet\. Report a data error records a case in this browser and gives you its text to copy or to submit from here; it sends nothing by itself\. Every case is listed under Corrections ?\. Do not include confidential or sensitive information\./.test(contact)) p.push('/contact does not serve the interim support copy');
    if (/<strong>Customer support is not available yet\.<\/strong>/.test(html('/contact')) === false) p.push('/contact does not bold "Customer support is not available yet."');
  }
  if (/What works today|One route does work/.test(contact)) p.push('/contact still calls the report form a route that works');
  if (!/The operating entity and its registered address are not published yet\./.test(pageText(html('/about')))) p.push('/about does not say the operating entity and its registered address are not published yet');
  const marks = (path) => (html(path).match(/data-tbs=/g) || []).length;
  if (!marks('/privacy') || !marks('/terms')) p.push(`/privacy (${marks('/privacy')}) and /terms (${marks('/terms')}) keep their markers`);
  said.push(`${marks('/privacy')} markers on /privacy and ${marks('/terms')} on /terms`);
  /* The Lab's lede since the Day-15 review (QT-D15-02, 28 Oct 2026): what it does
     for the reader, then the one-sentence beta line the N2b decision keeps. */
  /* Day 18 (QT-D18-01, 31 Oct 2026): the owner's introduction; the Beta badge beside the heading says beta. */
  const LINE = 'Model your property’s cash requirement, monthly position and rental yield using figures you enter.';
  for (const path of ['/property']) {
    const h = html(path), t = pageText(h);
    const n = t.split(LINE).length - 1;
    if (n !== 1) p.push(`${path} serves the Available/Beta line ${n} times, not once`);
    if (/Move a slider and every figure below follows/.test(t)) p.push(`${path} still serves the Lab's old lede`);
    /* The Live badge is the product's, in the tab row; the Beta badge is the
       Lab's, on its heading; the line is the Lab's lede, under that heading. */
    const row = (/<nav class="ptabs[\s\S]*?<\/nav>/.exec(h) || [''])[0];
    if (!/status-live/.test(row) || !/data-badge-of="property"/.test(row)) p.push(`${path}: Property Intelligence's Available badge is not in the tab row`);
    if (!/>Scenario Lab<\/h1>\s*<span class="status-badge status-beta"[^>]*>Beta<\/span>[\s\S]{0,1200}?<p class="body-lg page-lede"[^>]*>Model your property’s cash requirement, monthly position and rental yield using figures you enter\.<\/p>/.test(h)) p.push(`${path}: the line is not the lede under "Scenario Lab" and its Beta badge`);
  }
  /* Every Beta badge on /property and /app: whose is it? */
  const OTHERS = /(Equities Research|Quantum Scanner|Research a company|Create a scanner setup)\s*$/;
  for (const path of ['/property', '/app']) {
    const h = html(path);
    for (const m of h.matchAll(/<span class="status-badge status-beta"/g)) {
      const before = pageText(h.slice(Math.max(0, m.index - 600), m.index));
      const tail = before.slice(-70);
      if (/Scenario Lab\s*$/.test(before) || OTHERS.test(before)) continue;
      p.push(`${path}: a Beta badge after "${tail}" names neither the Scenario Lab nor another product`);
    }
    if (/Property Intelligence\s*<\/span>\s*<span class="status-badge status-beta"|Property Intelligence\s*<span class="status-badge status-beta"/.test(h)) p.push(`${path}: Property Intelligence wears Beta`);
  }
  const app = html('/app');
  /* The four steps became three product cards (QT-D15-01, 28 Oct 2026):
     Property's card is headed by the product and wears its Available badge. */
  if (!/>Property Intelligence<\/h3>\s*(?:<span class="pbadge"[^>]*>)?<span class="status-badge status-live"/.test(app)) p.push('/app: the Property card is not "Property Intelligence" followed by the product\'s Available badge');
  if (!/The Scenario Lab is beta\./.test(app)) p.push('/app: the Property card does not say "The Scenario Lab is beta."');
  judge(p, `no marker on a customer page, and which label is which (17 Oct 2026): /contact and /about serve no "To be supplied" and no telephone-like digits, /about no mailto: and the not-published line, /contact ${SUPPORT ? 'the support address the owner supplied, and the report handed over to send' : 'no mailto: and the interim support copy'}; /property serves "${LINE}" once as the Lab's lede, under its Beta badge, the Live badge in the tab row; /app's Property card is "Property Intelligence" with its Available badge; ${said.join('; ')} left`,
    'a customer page serves a placeholder marker, or the Available/Beta labels are not said once');
}
/* ---- end contact-status ---- */

/* ---- clarity-served ---- */
/* WHAT A READER IS TOLD BEFORE RELYING ON IT, AS SERVED (the owner, 27 Oct
   2026). Held in the prerendered HTML, before any script runs:
   - no status badge on /, /property, /how-it-works, /status or /app reads
     "Live": the word is "Available", on the same status-live class (the
     internal id stays `live`);
   - /how-it-works serves "Before you rely on it" with its five items, each
     with its link: /status, /data-sources, /my/workspace, /my/data and
     /contact, and the block comes before "What the labels mean". */
{
  const p = [];
  const got = await getAll(['/', '/property', '/how-it-works', '/status', '/app']);
  const html = (path) => got.get(path)?.body || '';
  const text = (h) => h.replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
  let badges = 0;
  for (const path of ['/', '/property', '/how-it-works', '/status', '/app']) {
    const h = html(path);
    if (got.get(path)?.status !== 200) { p.push(`${path} is served ${got.get(path)?.status}`); continue; }
    for (const m of h.matchAll(/<span class="status-badge status-(\w+)"[^>]*>([^<]*)<\/span>/g)) {
      badges++;
      if (/^live$/i.test(m[2].trim())) p.push(`${path}: a ${m[1]} badge reads "${m[2].trim()}"`);
      if (m[1] === 'live' && m[2].trim() !== 'Available') p.push(`${path}: a status-live badge reads "${m[2].trim()}", not "Available"`);
    }
  }
  if (!badges) p.push('no status badge is served on any of the five pages');
  const hiw = html('/how-it-works');
  const sec = (/<section[^>]*id="hiw-rely"[\s\S]*?<\/section>/.exec(hiw) || [''])[0];
  if (!sec) p.push('/how-it-works serves no "Before you rely on it" block (#hiw-rely)');
  else {
    if (!/>Before you rely on it<\/h2>/.test(sec)) p.push('the block\'s heading is not "Before you rely on it"');
    const items = [...sec.matchAll(/<li\b[\s\S]*?<\/li>/g)].map(m => m[0]);
    if (items.length !== 5) p.push(`the block serves ${items.length} items, not five`);
    const WANT = ['/status', '/data-sources', '/my/workspace', '/my/data', '/contact'];
    WANT.forEach((href, i) => {
      const links = [...(items[i] || '').matchAll(/<a\b[^>]*href="([^"]*)"/g)].map(m => m[1]);
      if (links.length !== 1 || links[0] !== href) p.push(`item ${i + 1} links ${JSON.stringify(links)}, not [${href}]`);
      if (text(items[i] || '').length < 20) p.push(`item ${i + 1} is empty: "${text(items[i] || '')}"`);
    });
    if (!(hiw.indexOf('id="hiw-rely"') < hiw.indexOf('id="hiw-status"') && hiw.indexOf('id="hiw-status"') > 0)) p.push('the block does not come before "What the labels mean"');
  }
  judge(p, `no served status badge reads "Live" (${badges} badges on /, /property, /how-it-works, /status and /app), and /how-it-works serves "Before you rely on it" with five items linking /status, /data-sources, /my/workspace, /my/data and /contact`,
    'a served badge reads "Live", or /how-it-works does not serve "Before you rely on it" with its five links');
}
/* ---- end clarity-served ---- */

/* ---- copy-cleanup ---- */
/* THE COPY CLEANUP, AS SERVED (the owner's decision of 16 Oct 2026: public
   copy helps a reader choose and act; internal records and developer text
   stay out of primary copy, and what a reader needs moves to the page that
   holds it). Each move, and what is held where it went:
   - the footer's paragraph → /terms#full-disclosure (disclosure-guard, above);
   - the fee rulebook's version and checked day: out of /property-investing,
     which links /data-sources, where "Version N, checked <day>" is held;
   - the register's priority code, "feature-flagged" and "not counted as
     operational": out of the partial-feature notice on /compare, which says
     "Partial" and "Usable as it stands."; /status still lists the flagged rows;
   - the scanner's files, "never deployed" and the worker's command: out of
     the public scanner pages' sight text — what is missing is said in a
     sentence (an Unavailable reason keeps its sentence); the commands and
     files stay in /app/scanner's closed "Run the worker on your own
     computer" (scanner-first-view, above);
   - the Trading Index says it does not read the screenshot and names no off-page script (IW-05), with no file
     name; the Learn dictionary's wait on a contact address;
   - the assumption an answer depends on most (the 17 Oct "customer outcome"
     note): "Return driver: <assumption>" (the assumption that moves the rate of return most) under the Lab's four tiles, and
     "Biggest swing in the rate of return: <assumption>" under the Quick
     model's answer and the full model's tiles, from the model's own
     sensitivity — its figures are the model-test's, not held here. */
{
  const p = [];
  const B = await import('./build.mjs');
  const paths = ['/property-investing', '/data-sources', '/compare', '/status', '/trading-index', '/learn/glossary', '/property', '/property/calculator',
    '/app/scanner', '/app/scanner/market', '/app/scanner/setups', '/app/scanner/alerts', '/app/scanner/backtest', '/app/scanner/settings', '/app/scanner/watchlists'];
  const got = await getAll(paths);
  const text = (path) => got.get(path)?.body || '';
  const mainOf = (path) => { const m = B.allOf(B.htmlTree(text(path).replace(/<details class="status-fold"/g, '<details class="status-fold" open'))).find(n => n.tag === 'main'); return m ? B.sightText(m) : ''; };
  for (const path of paths) if (got.get(path)?.status !== 200) p.push(`${path} is served ${got.get(path)?.status}`);
  const pi = mainOf('/property-investing');
  if (/fee rulebook \d|checked \d{1,2} [A-Z][a-z]{2} \d{4}/.test(pi)) p.push(`/property-investing still serves the rulebook's version or checked day: "${(/fee rulebook \d[^.]*|checked \d{1,2} [A-Z][a-z]{2} \d{4}/.exec(pi) || [''])[0]}"`);
  if (!/Fees from the fee rulebook\./.test(pi)) p.push('/property-investing does not name the fee rulebook');
  if (!/Version \d+\.\d+\.\d+, checked \d{1,2} [A-Z][a-z]{2} \d{4}/.test(mainOf('/data-sources'))) p.push('/data-sources does not carry the fee rulebook\'s "Version N, checked <day>"');
  const cmp = mainOf('/compare');
  if (/feature-flagged|not counted as operational|\bP1\b/.test(cmp)) p.push('/compare still serves the register\'s words (feature-flagged, not counted as operational or a priority code)');
  if (!/Partial\s+Company comparison[\s\S]{0,400}Usable as it stands\. Checks and status/.test(cmp)) p.push('/compare\'s partial-feature notice does not read "Partial", the feature, what is missing, "Usable as it stands." and the Build status link');
  if (!/Flagged: /.test(mainOf('/status'))) p.push('/status no longer lists the flagged rows');
  for (const path of ['/app/scanner', '/app/scanner/market', '/app/scanner/setups', '/app/scanner/alerts', '/app/scanner/backtest', '/app/scanner/settings', '/app/scanner/watchlists']) {
    const t = mainOf(path);
    if (/never deployed|node scanner\/scan\.mjs|node ingest\/daily/.test(t)) p.push(`${path}: serves "${/never deployed|node scanner\/scan\.mjs|node ingest\/daily/.exec(t)[0]}" in sight`);
    if (/data\/price-history\.json|data\/scan-alerts\.json/.test(t)) p.push(`${path}: names a data file in an Unavailable reason or a note`);
  }
  /* The tab's reason is said to a screen reader (sr-only), so it is read from the markup. */
  for (const [path, want] of [['/app/scanner/market', /Market \(your series\)[\s\S]{0,300}No price history is loaded here\. This site ships none; open yours on the Scanner’s dashboard/],
    ['/app/scanner/alerts', /Alerts[\s\S]{0,300}No record of matches is loaded here\. The worker keeps it on the computer it runs on; open yours on the Scanner’s dashboard/]])
    if (!want.test(text(path))) p.push(`${path}: the Unavailable tab does not keep its one-sentence reason`);
  const ti = mainOf('/trading-index');
  if (!/does not read your screenshot/.test(ti) || /extraction script|extract\.mjs|qtti\//.test(ti)) p.push('/trading-index: it does not say it never reads the screenshot, or it still names an off-page extraction script');
  if (/contact address/.test(mainOf('/learn/glossary'))) p.push('/learn/glossary still says the SEC dataset waits on a contact address');
  const lab = text('/property'), quick = text('/property/calculator');
  if (!/<p class="metaline pc-driver lab-driver"[^>]*>Return driver: [a-z ]+<\/p>/.test(lab)) p.push('/property serves no "Return driver: <assumption>" line under the four tiles');
  if (!/<p class="metaline pc-driver"[^>]*>Biggest swing in the rate of return: [a-z ]+<\/p>/.test(quick)) p.push('/property/calculator serves no "Biggest swing in the rate of return: <assumption>" line under the answer');
  judge(p, 'the copy cleanup as served (16 Oct 2026): the rulebook\'s version and day only on /data-sources; the partial notice without the register\'s words; the scanner pages without a data file, "never deployed" or a command in sight (the Unavailable reasons in one sentence); the Trading Index\'s extraction note once; the Learn dictionary without the SEC contact wait; the driver line under the Lab\'s tiles and the Quick model\'s answer',
    'a page serves what the cleanup took out, or lacks what it moved');
}
/* ---- end copy-cleanup ---- */


/* ---- site-pages ---- */
/* THE SITE'S OWN PAGES, PLAIN (Day-10 pre-audit, track F3; the owner's decisions
   of 23 Oct 2026). Held on the served HTML, before any script:
   - /status opens with what a visitor needs — the journeys' latest result, the
     property lines and how old the data is, all in the open — and the engineering
     detail (the journeys' steps and suites, the register) is in two <details>
     closed on arrival, the same elements and ids inside them; no backlog id,
     brief or file name stands outside them;
   - /learn/glossary opens with the property terms a property buyer meets;
   - /corrections puts the reader's cases and the log before the product's
     boundaries;
   - /pricing's comparison has no All-Access column; /my/data is headed by its
     task and "Bring your own prices" is a section further down; /my/reports,
     empty, leads to the property calculator; the Resources pages carry no
     internal vocabulary the findings named. */
{
  const p = [];
  const got = await getAll(['/welcome', '/status', '/learn/glossary', '/corrections', '/pricing', '/my/data', '/my/reports', '/contact', '/data-sources']);
  const body = (path) => got.get(path)?.body || '';
  const main = (path) => (/<main\b[\s\S]*?<\/main>/.exec(body(path)) || [''])[0];
  const text = (path) => pageText(main(path));
  const at = (path, s) => main(path).indexOf(s);
  for (const path of got.keys()) if (got.get(path)?.status !== 200) p.push(`${path}: ${got.get(path)?.status}, not 200`);

  const st = main('/status');
  if (!/<h1>Checks and status<\/h1>/.test(st)) p.push('/status is not headed "Checks and status"');
  const folds = [...st.matchAll(/<details class="status-fold"[^>]*>/g)].map(m => m[0]);
  if (folds.length !== 2 || folds.some(f => /\sopen(=|\s|>)/.test(f))) p.push(`/status serves ${folds.length} fold(s), ${folds.filter(f => /\sopen(=|\s|>)/.test(f)).length} open; want two, closed`);
  const f1 = st.indexOf('id="status-record"'), f2 = st.indexOf('id="status-register"');
  if (!(f1 > 0 && f2 > f1)) p.push('/status: the check record and the register folds are missing or out of order');
  /* "What you can use today" (the owner's choice of 23 Nov 2026, #10): the page opens with it, above the
     journeys' result — the three products that work, and what is not available yet beside what to do instead. */
  {
    const im = st.indexOf('id="status-impact"'), gl = st.indexOf('id="status-glance"');
    if (im < 0 || !(im < gl)) p.push('/status does not open with "What you can use today" (#status-impact) above the journeys\' result');
    else {
      const card = st.slice(im, gl);
      for (const s of ['What you can use today', 'Equities Research', 'Quantum Scanner', 'Property Intelligence', 'Hosted monitoring and recorded matches',
        'Licensed market prices', 'Sending a data-error report from the page', 'Copy the report from its last step and email it'])
        if (!pageText(card).includes(s)) p.push(`/status's "What you can use today" does not say "${s}"`);
    }
  }
  for (const [id, want] of [['status-impact', 'before'], ['status-glance', 'before'], ['health-journeys-sum', 'before'], ['status-property', 'before'], ['status-dates', 'before'],
    ['health-h', 'inside'], ['health-journeys"', 'inside'], ['health-proofs', 'inside'], ['health-quick', 'inside']]) {
    const i = st.indexOf(`id="${id}`);
    if (i < 0) { p.push(`/status serves no #${id}`); continue; }
    if (want === 'before' && !(i < f1)) p.push(`/status: #${id} is not in the open part of the page`);
    if (want === 'inside' && !(i > f1)) p.push(`/status: #${id} is not inside a closed section`);
  }
  const open = st.slice(0, f1);
  if (/help you with|What would you like Quantum Tradeworks/.test(pageText(main('/welcome')))) p.push('/welcome still asks a goal question');
  for (const re of [/\bEQ-\d{3}\b/, /\bSC-\d{3}\b/, /\bP[01] ?·/, /Checked by:/, /\.mjs\b/, /docs\/phase/, /register-check/, /Receiving current build capacity/, /\bBook [12]\b/])
    if (re.test(open)) p.push(`/status: the open part of the page carries engineering detail (${re})`);
  if (/Receiving current build capacity/.test(st)) p.push('/status still defines a status as "Receiving current build capacity"');
  if (!/Available; work continues\./.test(st)) p.push('/status does not define Active Core Build as "Available; work continues."');
  if (/This build|this build/.test(open)) p.push('/status\'s open part says "this build"');

  const gl = text('/learn/glossary');
  if (!/<h1>Glossary<\/h1>/.test(main('/learn/glossary'))) p.push('/learn/glossary is not headed "Glossary"');
  for (const term of ['Cash required', 'Monthly position', 'Net yield', 'Break-even occupancy', 'Price gap', 'Effective acquisition cost', 'Proclamation of Sale', 'Underwriting grade'])
    if (!new RegExp(`<dt>${term}</dt>`).test(main('/learn/glossary'))) p.push(`/learn/glossary defines no "${term}"`);

  const co = main('/corrections');
  const iCases = co.indexOf('id="my-cases"'), iLog = co.indexOf('Corrections log'), iOffer = co.indexOf('What is on offer');
  if (!(iCases > 0 && iLog > iCases && iOffer > iLog)) p.push(`/corrections: cases ${iCases}, log ${iLog}, boundaries ${iOffer} — the reader's cases and the log must come first`);
  if (!/22 Oct 2026/.test(co) || !/09 Oct 2026/.test(co) || !/13 Oct 2026/.test(co)) p.push('/corrections: the log stops before the property changes of October');
  if (/state-machine test|surfaces call it|this build/.test(pageText(co))) p.push('/corrections still words an entry as an engineering note');

  const pr = text('/pricing');
  if (/All-Access/.test((/<thead>[\s\S]*?<\/thead>/.exec(main('/pricing')) || [''])[0])) p.push('/pricing: All-Access is still a column of the comparison');
  if (/not applied in this build/.test(pr)) p.push('/pricing: a cell still says "not applied in this build"');
  if (/comparable transactions you record|NAPIC’s published price and rental ranges/.test(pr)) p.push('/pricing: the investor report still claims comparable transactions or NAPIC ranges');

  const ud = main('/my/data');
  if (!/<h1>Your data &amp; settings<\/h1>/.test(ud)) p.push('/my/data is not headed "Your data & settings"');
  if (!(ud.indexOf('id="user-prices-h"') > ud.indexOf('Back up everything in this browser'))) p.push('/my/data: "Bring your own prices" is not a section below the backups');
  if ((ud.match(/is the only copy/g) || []).length !== 1) p.push(`/my/data says a file is "the only copy" ${(ud.match(/is the only copy/g) || []).length} times, not once`);

  const rp = text('/my/reports');
  if (/Start research/.test(rp)) p.push('/my/reports, empty, still leads to Start research');
  if (!/Analyse a property/.test(rp)) p.push('/my/reports, empty, does not lead to "Analyse a property"');

  const ds = text('/data-sources');
  if (/Connected for the US only/.test(ds) || !/A one-off US load/.test(ds)) p.push('/data-sources still says the US data is "connected"');
  if (/data workstream|feature architecture|production deployment would need/.test(ds)) p.push('/data-sources still reads as an internal planning memo');
  if (/can source and analyse/.test(ds)) p.push('/data-sources still says the product can source and analyse NAPIC transactions');

  judge(p, '/status opens with the journeys\' latest result, Property\'s lines and the data\'s age, and keeps the check record and the register in two closed sections; the glossary defines the property terms; /corrections opens with the reader\'s cases and the log, up to date; /pricing compares the plans that can be bought; /my/data is headed by its task with one "only copy"; the empty reports page leads to the property calculator; /data-sources says one-off load and no NAPIC transaction analysis',
    'a site page reads as the Day-10 pre-audit found it');
}
/* ---- end site-pages ---- */
/* ---- reach-served ---- */
/* THE EVERYDAY REACH, AS SERVED (the owner, 1 Nov 2026). The area screen's
   panel opens on a locality the reader picks, so it is not in a served page;
   what is served is the file it reads and the words around it.
   1. data/sarawak-reach.json is served 200 as JSON at its versioned address
      and its bare one, byte for byte the checkout's file, and the app's
      DATA_VERSIONS carries it — so it is cached by its content, like the
      positions beside it — and it names both licences and both attributions
      with the dates it carries.
   2. /property/areas serves the four sourced layers among its "Shade by"
      choices, each in the words the screen gives it, and does not serve the
      panel (nothing is opened) nor a count.
   3. /data-sources serves the card on this file: its three rows with their
      licences (CC BY 4.0, ODbL 1.0), "at least this many", "straight line",
      the DOSM and OpenStreetMap attributions, and — with no script — a line
      saying the dates are in the file, not a "Reading…" that never ends. */
{
  const p = [];
  const V = DATA_VERSIONS['sarawak-reach.json'];
  if (!V) p.push('the app\'s DATA_VERSIONS does not carry sarawak-reach.json, so it would be asked for by a plain address and never cached by its content');
  const got = await getAll([`/data/sarawak-reach.json?v=${V}`, '/data/sarawak-reach.json', '/property/areas', '/data-sources']);
  const want = read('data/sarawak-reach.json');
  let doc = null;
  for (const path of [`/data/sarawak-reach.json?v=${V}`, '/data/sarawak-reach.json']) {
    const r = got.get(path);
    if (r.status !== 200 || !/json/i.test(r.type)) p.push(`${path}: ${described(r)}, not 200 JSON`);
    else if (r.body !== want) p.push(`${path}: not this checkout's data/sarawak-reach.json`);
    else { try { doc = JSON.parse(r.body); } catch { p.push(`${path}: does not parse`); } p.push(...headerProblems(r, { html: false })); }
  }
  if (doc) {
    if (doc.sources?.population?.licence !== 'CC BY 4.0' || doc.sources?.places?.licence !== 'ODbL 1.0') p.push('the served file does not name CC BY 4.0 and ODbL 1.0');
    if (!doc.attribution?.includes('Source: Department of Statistics Malaysia (DOSM), CC BY 4.0') || !doc.attribution.includes('© OpenStreetMap contributors')) p.push('the served file does not carry both attributions');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(doc.populationAsOf || '') || !/^\d{4}-\d{2}-\d{2}T/.test(doc.osmBase || '') || !/^\d{4}-\d{2}-\d{2}$/.test(doc.retrieved || '')) p.push('the served file does not carry its dates (populationAsOf, osmBase, retrieved)');
  }
  const areas = pageText(got.get('/property/areas').body || '');
  for (const label of ['Hospitals within 5 km (mapped)', 'Schools within 5 km (mapped)', 'District population change since 2020', 'Places of work mapped within 5 km'])
    if (!areas.includes(label)) p.push(`/property/areas does not serve the layer "${label}"`);
  if (/Everyday reach —/.test(areas) || /\bat least \d/.test(areas)) p.push('/property/areas serves the Everyday reach panel or a count, which only an opened locality shows');
  const ds = pageText(got.get('/data-sources').body || '');
  const dsHas = (s, why) => { if (!ds.includes(s)) p.push(`/data-sources: ${why} ("${s}")`); };
  dsHas('Everyday reach: population and mapped places', 'the card on the reach file is missing');
  dsHas('Source: Department of Statistics Malaysia (DOSM), CC BY 4.0', 'the DOSM attribution is not there');
  dsHas('© OpenStreetMap contributors', 'the OpenStreetMap attribution is not there');
  dsHas('ODbL 1.0', 'the OpenStreetMap licence is not named');
  dsHas('at least this many, never a total', 'the "at least" caveat is not said');
  dsHas('straight line, not travel time', 'straight line is not said');
  dsHas('held in the file itself, data/sarawak-reach.json', 'the dates line does not say where the dates are');
  if (/Reading the file’s dates…/.test(ds)) p.push('/data-sources serves "Reading the file’s dates…", which a reader with no script would see for good');
  judge(p, `data/sarawak-reach.json is served 200 as JSON at /data/sarawak-reach.json?v=${V} and bare, the checkout's file, versioned in DATA_VERSIONS, naming CC BY 4.0 and ODbL 1.0, both attributions and its dates${doc ? ` (population as of ${doc.populationAsOf}, OpenStreetMap ${doc.osmBase.slice(0, 10)})` : ''}; /property/areas serves its four sourced layers and no panel; /data-sources serves the card on the file with both licences, both attributions, "at least this many" and "straight line, not travel time", and says where its dates are`,
    'the everyday-reach file or the words about it are not served as intended', 'data');
}
/* ---- end reach-served ---- */


console.log(`\ndata blocks (data/*.json, the NAPIC extract, /health/journeys.json, /health/checks.json): ${DATA.passed} passed, ${DATA.failed} failed`);
console.log(`\n${passes} passed, ${failures} failed`);
process.exit(failures ? 1 : 0);
