#!/usr/bin/env node
/**
 * Does each tool work, start to finish, on the site as it is served?
 *
 *   node journeys.mjs                               http://localhost:8123 (node serve.mjs)
 *   node journeys.mjs http://localhost:8221         another local server
 *   node journeys.mjs --url production              the live site (the template's canonical origin)
 *   node journeys.mjs --url https://…               any deployment
 *
 *   --json [file]        the result, in health/journeys.json's shape (stdout without a file)
 *   --markdown <file>    the result as a table: the workflow's job summary and its issue body
 *   --commit <sha>       the commit a deployment event names: wait up to --wait seconds (300)
 *                        for the site to serve that commit's build, and record it as served
 *   --only <id,id>       some journeys: equities, screener, compare, property-phone, property, quick, lab, evidence, newdev, commercial, routes, refurb, costs, property-flow, journey-bar, map, scanner, return, records, registers, cases, settings, backup, replay, research-case, corrections, submission, enquiry, ctas
 *   --trigger <what>     what started the run, recorded: deployment, schedule or dispatch
 *   --run <url>          the Actions run that made the result, recorded (its public log)
 *   --decide <recorded.json> <new.json> [--trigger <what>] [--deployed-files <list.txt>]
 *            [--deployed-author <name>]
 *                        offline: should the new result be committed over the recorded one?
 *                        After a deployment the list is the paths the deployed commit changed
 *                        and the author is its author: a commit that changed only the record
 *                        (and, by github-actions[bot], the island pages) serves the same app
 *                        as the deployment before it, and nothing is committed
 *                        Prints commit=, why=, fails=, degraded=, all_pass= lines (GITHUB_OUTPUT)
 *   --guard              offline: the working tree changes nothing but the record and the
 *                        island pages (ISLAND_PAGES), or exit 1 naming what else it changes
 *   --self-test          offline: the commit rule, the result's shape, the table, the served
 *                        result (journeysServed) and the guard, on fixtures, and the workflows
 *                        that apply them (concurrency, inputs, permissions, the bot's commit)
 *
 * Exit 0 when no journey FAILS (a DEGRADED one is reported, not fatal); 1 when
 * one does; 2 when the check itself cannot run (no browser, a bad argument).
 * ─────────────────────────────────────────────────────────────────────────────
 * WHY THIS EXISTS
 *
 * Every harness here asks whether a PAGE is right: it renders, its numbers are
 * the quantities their labels claim, it does not overflow. None asks whether a
 * reader can get from the front door to the thing they came for. An outside
 * audit put it plainly: a tool that is present is not a tool that works, and
 * the site said nothing about which of its tools had been seen working, when,
 * or on what build. /status listed what was built; it could not say whether
 * any of it worked on the site as served.
 *
 * So these are journeys, not pages. Each one is what a reader does — find a
 * company, read its filed statements and where a figure came from, keep it on
 * a list; filter the screener and open what it found; compare two filed
 * companies, save the comparison and reopen it; model a property,
 * change it, save it; build a scanner setup, save it and have it evaluated;
 * press each primary call to action — in real Chrome, by real clicks and key
 * presses, and it passes only when the whole path completes: entry → valid
 * input → calculation or data → a meaningful result → the save or next
 * action. A page that renders and a button that does nothing is a FAIL here.
 *
 * WHAT PROVES A LIVE BADGE (D15, the owner's decision of 6 Oct 2026)
 *
 * An outcome step: an action, and the result it must produce, checked. Each
 * journey names its outcome steps (outcomes, below; OUTCOME_STEPS); a step
 * that only opens a page is not one, and the calls-to-action journey, which
 * lands on every tool and does nothing there, has none. A 'live' row of
 * PRODUCTS or TOOLS (35-ui.js) names its journey and outcome step (proof),
 * and /status shows each badge beside that step's last recorded result;
 * register-check fails a live row that names none (plan item 6.5: the
 * records, registers, cases and settings journeys below were written for
 * the twelve that named none).
 *
 * WHAT A RESULT SAYS
 *
 *   PASS      the whole path completed, each step within its budget
 *   DEGRADED  it completed, but a step was slower than its stated budget or a
 *             part the path does not depend on failed (a console error, a
 *             source that named no XBRL concept) — the note says which
 *   FAIL      the path broke: the step and the route it broke on are named
 *
 * WHAT IT NEVER TOUCHES
 *
 * The personal lane. On the owner's machine the page asks serve.mjs for the
 * git-ignored files (price history, scanner records, prices); here every such
 * request is answered 404 inside the browser, before it reaches the server,
 * so a run reads none of them and behaves as the deployed site does. The one
 * exception is the scanner journey's evaluate step on a LOCAL run: its price
 * history is a synthetic series made in the page from the engine's own
 * fixture, dated to end on the session the engine expects now, so that step
 * proves an evaluation and a match. Against the deployed site the page asks
 * for no history at all, and the step instead holds the page to saying so.
 *
 * Nothing is written to the site. Each journey runs in its own browser
 * context, so its storage starts empty (bar what the journey seeds, said
 * where it does) and is discarded with it. A file a page hands the reader
 * (an export) is read back inside the page; nothing is downloaded.
 * ─────────────────────────────────────────────────────────────────────────────
 */
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, readdirSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { CHECKS_FILE } from './checks-record.mjs';

const ROOT = dirname(fileURLToPath(import.meta.url));
/* Imported (build.mjs reads journeysServed and ISLAND_PAGES), nothing below
   runs: only `node journeys.mjs …` parses arguments, starts a browser or
   reads a result. */
const MAIN = /journeys\.mjs$/.test(process.argv[1] || '');
const argv = MAIN ? process.argv.slice(2) : [];
const has = (n) => argv.includes(`--${n}`);
const flag = (n) => { const i = argv.indexOf(`--${n}`); return i > -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : null; };
const sleep = (ms) => new Promise(r => setTimeout(r, ms));

/* ─── THE RESULT FILE ─────────────────────────────────────────────────────── */
export const RESULT_KIND = 'quantum-tradeworks-journeys';
export const STATUSES = ['PASS', 'DEGRADED', 'FAIL'];
/* What started a run (N1b, the 5 Oct audit): a production deployment, the
   schedule, or a person (workflow_dispatch). Recorded with the result. */
export const TRIGGERS = ['deployment', 'schedule', 'dispatch'];
export const triggerOf = (event) => ({ deployment_status: 'deployment', schedule: 'schedule', workflow_dispatch: 'dispatch' })[event] || null;
/* The public log of the run that made a result: an Actions run of this
   repository's workflow, and nothing else, is linked from the served page. */
export const RUN_URL = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d+$/;
/* With no trigger named (a run decided by hand, an older workflow), a
   recorded run is refreshed once a day even when nothing changed. */
export const REFRESH_MS = 24 * 3600 * 1000;

/* What the page and the workflow both hold a result to. The page has its own
   copy of this rule (91-health.js, healthResultProblem); the self-test below
   and the /status block in sweep.mjs hold the two to the same fixtures.
   run, trigger and a step's gated (N1b) are optional — a record written
   before them is still a record — but one that is there must be what it
   says. */
export function resultProblem(doc) {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return 'not an object';
  if (doc.kind !== RESULT_KIND) return `kind is ${JSON.stringify(doc.kind)}, not ${RESULT_KIND}`;
  if (doc.ranAt == null && Array.isArray(doc.journeys) && !doc.journeys.length) return null;   /* the placeholder: no run yet */
  if (typeof doc.ranAt !== 'string' || !Number.isFinite(Date.parse(doc.ranAt))) return 'ranAt is not a date';
  if (doc.run != null && !RUN_URL.test(String(doc.run))) return `run is ${JSON.stringify(doc.run)}, not an Actions run's address`;
  if (doc.trigger != null && !TRIGGERS.includes(doc.trigger)) return `trigger is ${JSON.stringify(doc.trigger)}, not ${TRIGGERS.join(', ')}`;
  if (!Array.isArray(doc.journeys) || !doc.journeys.length) return 'it lists no journeys';
  for (const j of doc.journeys) {
    if (!j || typeof j.id !== 'string' || typeof j.name !== 'string') return 'a journey has no id or name';
    if (!STATUSES.includes(j.status)) return `journey ${j.id} has status ${JSON.stringify(j.status)}`;
    if (j.status === 'FAIL' && (typeof j.failedStep !== 'string' || !j.failedStep)) return `journey ${j.id} failed at no named step`;
    if (j.ms != null && !Number.isFinite(j.ms)) return `journey ${j.id} has a time that is not a number`;
    if (j.steps != null && !Array.isArray(j.steps)) return `journey ${j.id} has steps that are not a list`;
    for (const s of j.steps || []) {
      if (!s || typeof s.name !== 'string' || !['OK', 'SLOW', 'FAIL'].includes(s.status)) return `journey ${j.id} has a step with no name or a status outside OK, SLOW and FAIL`;
      if (s.gated != null && (typeof s.gated !== 'string' || !s.gated.trim() || s.status === 'FAIL')) return `journey ${j.id}: step "${s.name}" is gated with no reason, or gated and failed`;
    }
  }
  return null;
}
export const hasRun = (doc) => !!doc && typeof doc.ranAt === 'string' && Array.isArray(doc.journeys) && doc.journeys.length > 0;

/* The part of a result that decides whether it is news: each journey's
   status and the step it failed at. Times, the commit and the route move on
   every run and are not news. */
export function signature(doc) {
  return JSON.stringify((doc?.journeys || []).map(j => [j.id, j.status, j.status === 'FAIL' ? j.failedStep || null : null])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)));
}

/* THE ISLAND PAGES (N1c–N1e, the 5 Oct audit). The served pages that carry
   the recorded result in their HTML, so a fetch that runs no script reads it:
   /status's journeys block, and the one line beside the product's badge on
   the three product landing pages. build.mjs fills them from the committed
   health/journeys.json (journeysServed, below), and the workflow commits
   them with the record, rebuilt — so they change with every record, and no
   other page does: the line is never in a tab row, which every page of a
   product carries. Since 18 Oct 2026 (the owner, with the public copy
   cleanup) the product pages carry no journey line: verification detail
   lives on /status alone, so /status is the one island page. */
export const ISLAND_PAGES = ['pages/status.html'];
export const RECORD_FILE = 'health/journeys.json';
/* The page a commit serves at /: the file its vercel.json rewrites / to
   (pages/home.app.html since plan item 1.2, build.mjs HOME), or index.html
   where nothing rewrites / (every commit before 1.2). WHICH COMMIT IS
   SERVED, below, matches the served build by it. */
export const rootPageOf = (vercelJson) => { try { return JSON.parse(vercelJson).rewrites?.find(r => r.source === '/')?.destination?.replace(/^\//, '') || 'index.html'; } catch { return 'index.html'; } };
export const ROOT_PAGES = ['pages/home.app.html', 'index.html'];
export const BOT = 'github-actions[bot]';

/* WHAT THE RECORD SAYS, AND WHEN (D16, the owner's decision of 5 Oct 2026).
   It said whether a status changed, and refreshed the record once a day
   otherwise: three code deployments in a row (ee173ce, 4a6b6e5, 75312b2)
   passed their journeys and none was recorded, and the 03:17 schedule,
   started six or seven hours late, could leave a record 48 hours old. Now:
   - after every production deployment that changes the app, the result is
     recorded: it is the result of the build being served;
   - every scheduled run (twice a day) is recorded, and so is a run started
     by hand — a person asked for it;
   - NEVER FROM THE DEPLOYMENT OF ITS OWN RECORD. The record is committed and
     deployed, and that deployment runs the journeys again. A commit that
     changed nothing but the record — and, written by the workflow itself
     (github-actions[bot]), the island pages rebuilt from it — serves the same
     app as the deployment before it, so its run is not news about the site:
     it still reports (the summary, the issue), but it records nothing, and a
     status that flaps (a step a second over budget, DEGRADED then PASS)
     cannot loop. The island pages count as the record's only when the bot
     wrote them: a person's commit that changes /status is a deployment of
     the app like any other.
   - A deployment whose changed files are not known records nothing: it
     cannot be told from the deployment of a record.
   With no trigger named, the old rule stands: a status or a failing step
   changed, or the record is a day old. */
export const ownRecord = (files, author = null) => Array.isArray(files) && files.length > 0
  && files.every(f => f === RECORD_FILE || /^health\//.test(f) || (author === BOT && ISLAND_PAGES.includes(f)));
export function decide(recorded, fresh, now = Date.now(), { deployedFiles = null, deployedAuthor = null, trigger = null } = {}) {
  const p = resultProblem(fresh);
  if (p || !hasRun(fresh)) return { commit: false, why: `the new result cannot be recorded: ${p || 'it holds no run'}` };
  if (ownRecord(deployedFiles, deployedAuthor)) return { commit: false, why: `this run tested the deployment of a commit that changed only ${deployedFiles.join(', ')}${deployedAuthor ? ` (by ${deployedAuthor})` : ''} — the record, served with the same app as the deployment before it — so it records nothing: a status that differs on this run waits for the next scheduled run or code deployment, and a flapping status cannot loop` };
  if (trigger === 'deployment') {
    if (!Array.isArray(deployedFiles) || !deployedFiles.length) return { commit: false, why: 'this run followed a deployment whose changed files are not known, so it cannot be told from the deployment of a record: it records nothing' };
    return { commit: true, why: `the deployment of a commit that changed the app (${deployedFiles.length} file${deployedFiles.length === 1 ? '' : 's'}${deployedFiles.length <= 3 ? `: ${deployedFiles.join(', ')}` : `, ${deployedFiles.slice(0, 3).join(', ')} among them`}): its result is recorded` };
  }
  if (trigger === 'schedule') return { commit: true, why: 'a scheduled run: every scheduled run is recorded' };
  if (trigger === 'dispatch') return { commit: true, why: 'a run started by hand: it is recorded' };
  if (recorded == null) return { commit: true, why: 'no result is recorded yet' };
  const rp = resultProblem(recorded);
  if (rp) return { commit: true, why: `the recorded result cannot be read (${rp})` };
  if (!hasRun(recorded)) return { commit: true, why: 'the recorded file holds no run yet' };
  if (signature(recorded) !== signature(fresh)) {
    const was = new Map(recorded.journeys.map(j => [j.id, j]));
    const moved = fresh.journeys.filter(j => { const w = was.get(j.id); return !w || w.status !== j.status || (j.status === 'FAIL' && w.failedStep !== j.failedStep); })
      .map(j => `${j.id} ${was.get(j.id)?.status || 'new'} → ${j.status}`);
    const gone = recorded.journeys.filter(j => !fresh.journeys.some(x => x.id === j.id)).map(j => `${j.id} no longer run`);
    return { commit: true, why: `changed: ${[...moved, ...gone].join('; ') || 'a failing step'}` };
  }
  const age = now - Date.parse(recorded.ranAt);
  if (age > REFRESH_MS) return { commit: true, why: `the same results, and the recorded run is ${Math.round(age / 3600000)} hours old` };
  return { commit: false, why: `the same statuses and failing steps as the recorded run of ${recorded.ranAt}, which is under 24 hours old` };
}

/* THE BOT COMMITS THE RECORD AND ITS PAGES, AND NOTHING ELSE (N1d). After
   copying the record the workflow runs node build.mjs, which rewrites the
   island pages from it; anything else the build changes means main was not
   built from its own source, and that is not the bot's to commit. The paths
   are git's (status --porcelain), one a line; returns what may not be
   committed. */
export function guardProblems(changed) {
  /* And CI's results on the served commit (health/checks.json,
     checks-record.mjs), which the workflow copies in with the record. */
  const allowed = new Set([RECORD_FILE, CHECKS_FILE, ...ISLAND_PAGES]);
  return changed.filter(f => !allowed.has(f));
}

/* ─── THE RESULT, SERVED (N1c, N1e) ───────────────────────────────────────── */
/* ONE RENDERER. /status drew the journeys' result only in the reader's
   browser, from a fetch: served, the block said "Read from the site by this
   page's script.", so a fetch of the page — a crawler, an auditor's curl —
   read no result, no time and no commit (the 5 Oct audit, #1). Now the
   build writes the committed record into the served /status and the three
   product landing pages with this function, and the page's script draws the
   same words with the same function: build.mjs puts its source into the app
   in place of the marker in 91-health.js, so the served words and the drawn
   ones cannot part. It is pure and self-contained for that reason — it reads
   nothing outside itself — and it writes only escaped text, the record's
   own Actions run link and links to /status.
   Times are UTC, so a page served to anyone, anywhere, and the same page
   drawn in their browser, say one thing. What it returns:
     sum    the inner HTML of #health-journeys-sum: "Last recorded run
            <date, time UTC> on <sha>: N of N pass · public log"
     list   the inner HTML of #health-journeys: one li per journey, its
            result, and every step marked OK, FAIL or gated
     lines  the inner HTML of each product landing page's line, by address:
            "Journey: <name> · PASS · <time UTC> · <sha> · details"
     proof  proof(journey, step): the inner HTML of an Available badge's result on
            /status (D15, plan item 2.6) — the journey's last recorded
            result and what that run made of the badge's outcome step:
            "PASS · outcome step OK · <date, time UTC> · details"
     model  the inner HTML of /status's Property "Model:" line (N2d, the
            owner's decision D17): the property journey's and the Scenario
            Lab journey's last recorded results, the run's UTC time and its
            commit — "property journey PASS · Scenario Lab journey PASS ·
            <date, time UTC> · <sha> · details". The market data is the
            other line, and no journey speaks for it. */
export function journeysServed(doc) {
  const REPO = 'https://github.com/georgewong1014-pixel/quantum-tradeworks';
  const LINES = { '/property': 'property', '/research': 'equities', '/app/scanner': 'scanner' };
  const MODEL = [['property', 'property journey'], ['lab', 'Scenario Lab journey']];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const STATE = { PASS: ['chip-ok', 'Pass'], DEGRADED: ['chip-warn', 'Degraded'], FAIL: ['chip-critical', 'Fail'] };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const two = (n) => (n < 10 ? '0' : '') + n;
  const empty = { recorded: false, sum: 'Not run yet. No run of the journeys has been recorded for this site, so there is no result to show.', list: '', lines: {},
    proof: () => 'No recorded run to show.', model: 'no recorded run to show' };
  Object.keys(LINES).forEach(k => { empty.lines[k] = ''; });
  const at = doc && typeof doc.ranAt === 'string' ? new Date(doc.ranAt) : null;
  const list = doc && Array.isArray(doc.journeys) ? doc.journeys.filter(j => j && typeof j.id === 'string' && typeof j.name === 'string' && STATE[j.status]) : [];
  if (!at || !Number.isFinite(at.getTime()) || !list.length) return empty;
  const day = at.getUTCDate() + ' ' + MONTHS[at.getUTCMonth()];
  const time = two(at.getUTCHours()) + ':' + two(at.getUTCMinutes()) + ' UTC';
  const sha = /^[0-9a-f]{7,40}$/.test(String(doc.commit || '')) ? String(doc.commit).slice(0, 7) : null;
  const run = /^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/actions\/runs\/\d+$/.test(String(doc.run || '')) ? String(doc.run) : null;
  const n = (s) => list.filter(j => j.status === s).length;
  /* A JOURNEY A VISITOR COULD NOT COMPLETE HERE (QTW-01, 22 Nov 2026): its
     customer step was gated — this build offers no form, or submitting is
     not switched on — so what passed is the configuration checks, not the
     customer's journey. Said as two results, "Checks passed" and "Customer
     submission unavailable", and counted apart from the journeys that pass.
     The record's own status is not changed: CI, the release gate and the
     bot's commit read it. (checksServed, checks-record.mjs, counts the same
     way, with its own copy: each renderer is self-contained.) */
  const custGated = (j) => j.status !== 'FAIL' && (Array.isArray(j.steps) ? j.steps : []).some(s => s && /^Customer completion\b/.test(String(s.name)) && s.gated);
  const checksOnly = list.filter(j => j.status === 'PASS' && custGated(j)).length;
  const tally = (n('PASS') - checksOnly) + ' of ' + list.length + ' pass' + (checksOnly ? ', ' + checksOnly + ' checks only (customer submission unavailable)' : '')
    + (n('DEGRADED') ? ', ' + n('DEGRADED') + ' degraded' : '') + (n('FAIL') ? ', ' + n('FAIL') + ' failed' : '');
  const log = run ? '<a class="journeys-log" href="' + esc(run) + '">public log</a>'
    : '<a class="journeys-log" href="' + REPO + '/actions/workflows/journeys.yml">public run history</a>';
  const sum = 'Last recorded run ' + day + ' ' + at.getUTCFullYear() + ', ' + time + (sha ? ' on ' + sha : ', its commit not identified') + ': ' + tally + ' · ' + log;
  const idOf = (j) => 'journey-' + j.id.toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  /* A step that passes by checking an honest refusal — the scanner's
     evaluate step on the live site, which holds the page to saying there is
     no price history, because none ships — is "gated", with its reason. */
  const mark = (s) => (s.status === 'FAIL' ? 'FAIL' : s.gated ? 'gated' : 'OK');
  const steps = (j) => (Array.isArray(j.steps) ? j.steps : []).filter(s => s && typeof s.name === 'string' && ['OK', 'SLOW', 'FAIL'].includes(s.status));
  /* THE CALLS TO ACTION, COUNTED FROM THE STEPS (the daily audit of 10 Oct
     2026): the note said "30 calls to action pressed" over 31 listed steps.
     The first step opens the dashboard and is not a call to action; every
     step after it is one. A record written before the note said so is said
     the same way here, from its own steps. */
  const ctaCount = (j) => { const n = steps(j).length - 1; return n + ' calls to action pressed (' + (n + 1) + ' steps: the page opened, then each call)'; };
  const items = list.map(j => {
    const cg = custGated(j);
    let detail = j.status === 'FAIL' ? 'Failed at “' + j.failedStep + '”' + (j.route ? ' on ' + j.route : '') + '.' + (j.note ? ' ' + j.note : '')
      : j.note || (cg ? 'Configuration checks passed. Customer submission is unavailable on this deployment, so the steps marked gated were not walked here; each says why.'
        : j.status === 'PASS' ? 'Completed, each step within its time budget.' : 'Completed, but degraded; the recorded run gives no reason.');
    if (j.id === 'ctas' && j.status !== 'FAIL' && steps(j).length > 1) detail = detail.replace(/\b\d+ calls to action pressed(?: \(\d+ steps: the page opened, then each call\))?/, () => ctaCount(j));
    const st = steps(j);
    const chip = cg && j.status === 'PASS' ? ['chip-ok', 'Checks passed'] : STATE[j.status];
    return '<li class="journey-row" id="' + idOf(j) + '" data-status="' + j.status + '">'
      + '<span class="chip health-chip ' + chip[0] + '">' + chip[1] + '</span>'
      + (cg ? '<span class="chip health-chip chip-warn journey-cust">Customer submission unavailable</span>' : '')
      + '<p class="journey-name">' + esc(j.name) + '</p>'
      + '<div class="journey-body"><p class="caption">' + esc(detail) + '</p>'
      + (st.length ? '<ol class="journey-steps" aria-label="' + esc(j.name) + ': each step">' + st.map(s => '<li data-mark="' + mark(s).toLowerCase() + '">'
        + '<span class="journey-mark">' + mark(s) + '</span> ' + esc(s.name)
        + (s.gated ? '<span class="journey-why"> — ' + esc(s.gated) + '</span>' : s.status === 'SLOW' ? '<span class="journey-why"> — over its time budget</span>' : s.status === 'FAIL' && s.why ? '<span class="journey-why"> — ' + esc(s.why) + '</span>' : '')
        + '</li>').join('') + '</ol>' : '')
      + '</div></li>';
  }).join('');
  const lines = {};
  Object.keys(LINES).forEach(path => {
    const j = list.find(x => x.id === LINES[path]);
    if (!j) { lines[path] = ''; return; }
    const gated = steps(j).filter(s => s.gated && s.status !== 'FAIL')
      .map(s => ' · ' + esc(s.name.split(':')[0].replace(/\s+it$/i, '').toLowerCase()) + ': gated (' + esc(s.gated) + ')').join('');
    lines[path] = '<span class="journey-line-label">Journey:</span> ' + esc(j.name) + ' · ' + j.status
      + (j.status === 'FAIL' ? ' at “' + esc(j.failedStep) + '”' : '') + gated + ' · ' + day + ' ' + time
      + (sha ? ' · ' + sha : '') + ' · <a class="journey-line-link" href="/status#' + idOf(j) + '">details</a>';
  });
  /* A LIVE BADGE BESIDE ITS JOURNEY'S LAST RESULT (D15, plan item 2.6). The
     journey's status, and the badge's outcome step as that run recorded it:
     OK, FAIL or gated; "not reached" where the journey failed before it;
     "not in the recorded run" where the run has no step of that name (a
     journey recorded before the step was written). A journey the run did
     not include says so — nothing is carried over from an older run. */
  const proof = (id, stepName) => {
    const j = list.find(x => x.id === id);
    if (!j) return 'Not in the last recorded run.';
    const s = steps(j).find(x => x.name === stepName);
    const said = s ? 'outcome step ' + mark(s) : j.status === 'FAIL' ? 'outcome step not reached' : 'outcome step not in the recorded run';
    return '<span class="proof-status" data-status="' + j.status + '">' + j.status + '</span>'
      + (j.status === 'FAIL' ? ' at “' + esc(j.failedStep) + '”' : '') + ' · ' + said + ' · ' + day + ' ' + at.getUTCFullYear() + ', ' + time
      + ' · <a class="journey-line-link" href="#' + idOf(j) + '">details</a>';
  };
  /* PROPERTY'S MODEL LINE (N2d). Each property journey the run recorded,
     by its result — a failure with its step — then the run's time and
     commit; a journey the run did not include is left out, and a run with
     neither says so. */
  const ran = MODEL.map(([id, name]) => [list.find(x => x.id === id), name]).filter(([j]) => j);
  const model = ran.length
    ? ran.map(([j, name]) => name + ' <span class="proof-status" data-status="' + j.status + '">' + j.status + '</span>'
        + (j.status === 'FAIL' ? ' at “' + esc(j.failedStep) + '”' : '')).join(' · ')
      + ' · ' + day + ' ' + at.getUTCFullYear() + ', ' + time + (sha ? ' · ' + sha : '')
      + ' · <a class="journey-line-link" href="#' + idOf(ran[0][0]) + '">details</a>'
    : 'no property journey in the last recorded run';
  return { recorded: true, sum, list: items, lines, proof, model };
}

/* The calls-to-action journey's count, from its steps: n calls, n + 1 steps
   (journeysServed has its own copy: it is self-contained). */
export const ctaSaid = (n) => `${n} calls to action pressed (${n + 1} steps: the page opened, then each call)`;

const fmtS = (ms) => (ms == null ? '—' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`);
const cell = (s) => String(s ?? '—').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

export function markdown(doc) {
  const n = (s) => doc.journeys.filter(j => j.status === s).length;
  const lines = [];
  lines.push(`### Journeys: ${n('PASS')} pass, ${n('DEGRADED')} degraded, ${n('FAIL')} fail`);
  lines.push('');
  lines.push(`Ran ${doc.ranAt.slice(0, 16).replace('T', ' ')} UTC against ${doc.url}${doc.commit ? `, commit \`${doc.commit.slice(0, 12)}\`` : ', commit not identified'}${doc.commitFrom ? ` (${doc.commitFrom})` : ''}.`);
  lines.push('');
  lines.push('| Journey | Status | Failing step | Route | Time |');
  lines.push('| --- | --- | --- | --- | --- |');
  doc.journeys.forEach(j => lines.push(`| ${cell(j.name)} | ${j.status} | ${cell(j.failedStep)} | ${cell(j.route)} | ${fmtS(j.ms)} |`));
  const notes = doc.journeys.filter(j => j.note);
  if (notes.length) {
    lines.push('');
    notes.forEach(j => lines.push(`- **${cell(j.name)}** (${j.status}): ${cell(j.note)}`));
  }
  lines.push('');
  return lines.join('\n');
}

/* ─── OFFLINE MODES ───────────────────────────────────────────────────────── */
const readJson = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return undefined; } };

function selfTest() {
  let bad = 0;
  const t = (ok, what) => { if (ok) console.log(`ok    ${what}`); else { bad++; console.error(`FAIL  ${what}`); } };
  const j = (id, status, failedStep = null) => ({ id, name: id, status, failedStep, route: failedStep ? '/x' : null, ms: 1000, note: null });
  const doc = (ranAt, journeys) => ({ kind: RESULT_KIND, schema: 1, ranAt, url: 'https://example.test', commit: 'abc', commitFrom: 'test', journeys });
  const now = Date.parse('2026-09-30T12:00:00Z');
  const pass = doc('2026-09-30T10:00:00Z', [j('a', 'PASS'), j('b', 'PASS')]);
  const pass2 = doc('2026-09-30T11:30:00Z', [j('b', 'PASS'), j('a', 'PASS')]);
  t(decide(undefined, pass2, now).commit === true, 'no recorded file: the first result is committed');
  t(decide({ kind: RESULT_KIND, schema: 1, ranAt: null, journeys: [] }, pass2, now).commit === true, 'the placeholder file: the first result is committed');
  t(decide(pass, pass2, now).commit === false, 'the same statuses, recorded 2h ago: nothing is committed (the deploy loop ends here)');
  t(decide(doc('2026-09-29T11:00:00Z', pass.journeys), pass2, now).commit === true, 'the same statuses, recorded 25h ago: refreshed');
  t(decide(pass, doc('2026-09-30T11:30:00Z', [j('a', 'PASS'), j('b', 'DEGRADED')]), now).commit === true, 'a status changed: committed');
  const failA = doc('2026-09-30T11:00:00Z', [j('a', 'FAIL', 'Save'), j('b', 'PASS')]);
  t(decide(failA, doc('2026-09-30T11:30:00Z', [j('a', 'FAIL', 'Open')]), now).commit === true, 'a journey is gone: committed');
  t(decide(failA, doc('2026-09-30T11:30:00Z', [j('a', 'FAIL', 'Open'), j('b', 'PASS')]), now).commit === true, 'the failing step moved: committed');
  t(decide(failA, doc('2026-09-30T11:30:00Z', [j('a', 'FAIL', 'Save'), j('b', 'PASS')]), now).commit === false, 'the same failure at the same step: nothing committed');
  t(decide({ kind: 'nope' }, pass2, now).commit === true, 'an unreadable recorded file is replaced');
  t(decide(pass, { kind: RESULT_KIND, ranAt: 'soon', journeys: [] }, now).commit === false, 'an unreadable new result is never committed');
  /* The flapping loop: PASS recorded, the deployment of that record's own
     commit runs and a step is a second over budget — DEGRADED. Committed,
     that deploys again, and the next run may flip back. */
  const flap = doc('2026-09-30T11:30:00Z', [j('a', 'PASS'), j('b', 'DEGRADED')]);
  t(decide(pass, flap, now, { deployedFiles: ['health/journeys.json'] }).commit === false, 'the deployment of the record\'s own commit records nothing, even when a status flapped (no loop)');
  t(decide(undefined, pass2, now, { deployedFiles: ['health/journeys.json'] }).commit === false, 'the deployment of the record\'s own commit records nothing, even over no record');
  t(decide(pass, flap, now, { deployedFiles: ['health/journeys.json', 'src/js/91-health.js'] }).commit === true, 'a deployment that changed the app as well is news: a changed status is committed');
  t(decide(pass, flap, now, { deployedFiles: [] }).commit === true && decide(pass, flap, now).commit === true, 'with no trigger and no list of the deployed files, the old rule: a changed status is committed');
  /* D16 (the owner's decision of 5 Oct 2026): every production deployment
     that changes the app, and every scheduled run, is recorded — the same
     statuses as a record two hours old included — and the deployment of the
     record's own commit still records nothing. */
  const BOT_FILES = ['health/journeys.json', ...ISLAND_PAGES];
  const code = decide(pass, pass2, now, { trigger: 'deployment', deployedFiles: ['src/js/91-health.js', 'index.html', 'assets/app.0123456789ab.js'], deployedAuthor: 'MCD' });
  t(code.commit === true, `D16: a code deployment records its result, the same statuses as a record 2h old included (${code.why.slice(0, 70)}…)`);
  t(decide(pass, pass2, now, { trigger: 'schedule' }).commit === true, 'D16: a scheduled run records its result, the same statuses as a record 2h old included');
  t(decide(pass, pass2, now, { trigger: 'dispatch' }).commit === true, 'D16: a run started by hand records its result');
  t(decide(pass, flap, now, { trigger: 'deployment', deployedFiles: BOT_FILES, deployedAuthor: BOT }).commit === false, 'D16: a record-only commit by the bot (the record and the island pages it rebuilt) records nothing, even when a status flapped (no loop)');
  t(decide(pass, flap, now, { trigger: 'deployment', deployedFiles: ['health/journeys.json'], deployedAuthor: 'MCD' }).commit === false, 'D16: a commit of the record alone records nothing, whoever wrote it');
  t(decide(pass, pass2, now, { trigger: 'deployment', deployedFiles: ['health/journeys.json', 'pages/status.html'], deployedAuthor: 'MCD' }).commit === true, 'D16: the island pages count as the record\'s only from github-actions[bot]: a person\'s commit to /status is a code deployment');
  t(decide(pass, pass2, now, { trigger: 'deployment', deployedFiles: [...BOT_FILES, 'src/js/91-health.js'], deployedAuthor: BOT }).commit === true, 'D16: a bot commit that also changed the app is a code deployment');
  t(decide(pass, pass2, now, { trigger: 'deployment', deployedFiles: null }).commit === false, 'D16: a deployment whose changed files are not known records nothing (it cannot be told from a record\'s)');
  t(decide(pass, { ...pass2, journeys: [] }, now, { trigger: 'schedule' }).commit === false, 'D16: a scheduled run with no valid result records nothing');
  t(ownRecord(BOT_FILES, BOT) && !ownRecord(BOT_FILES, 'MCD') && ownRecord(['health/journeys.json'], 'MCD') && !ownRecord([], BOT), 'ownRecord: the record from anyone, the island pages only from github-actions[bot], and an empty list is no one\'s');
  /* The record's new fields (N1b). */
  const rec = { ...pass2, schema: 2, run: 'https://github.com/georgewong1014-pixel/quantum-tradeworks/actions/runs/37252405895', trigger: 'deployment' };
  t(resultProblem(rec) === null, 'the record: run (an Actions run) and trigger (deployment, schedule or dispatch) are valid');
  t(resultProblem({ ...rec, run: 'https://example.test/actions/runs/1' }) !== null && resultProblem({ ...rec, trigger: 'push' }) !== null, 'the record: a run that is not an Actions run\'s address, or a trigger outside the three, is not valid');
  const gatedDoc = { ...rec, journeys: [{ ...j('scanner', 'PASS'), name: 'Scanner: build, save and evaluate a setup', steps: [{ name: 'Save the setup', ms: 200, status: 'OK' }, { name: 'Evaluate it: the page says there is no price history here', ms: 230, status: 'OK', gated: 'no prices ship' }] }] };
  t(resultProblem(gatedDoc) === null, 'the record: a step that passes by checking a refusal is gated, with its reason');
  t(resultProblem({ ...gatedDoc, journeys: [{ ...gatedDoc.journeys[0], steps: [{ name: 'Evaluate', ms: 1, status: 'OK', gated: '' }] }] }) !== null, 'the record: a gated step with no reason is not valid');
  t(triggerOf('deployment_status') === 'deployment' && triggerOf('schedule') === 'schedule' && triggerOf('workflow_dispatch') === 'dispatch' && triggerOf('push') === null, 'the trigger: deployment_status, schedule and workflow_dispatch, and nothing else');
  /* The guard on the bot's commit (N1d). */
  t(!guardProblems(BOT_FILES).length && !guardProblems([...BOT_FILES, 'health/checks.json']).length && guardProblems(['health/journeys.json', 'pages/about.html', 'index.html']).join() === 'pages/about.html,index.html'
    && guardProblems(['health/other.json']).join() === 'health/other.json', 'the guard: the record, CI\'s results on the served commit (health/checks.json) and the island pages may be committed by the bot, and nothing else');
  /* The audit of 10 Oct 2026 (items 3 and 7): the bot's commit carries CI's
     results too, and its deployment still records nothing — no second loop. */
  t(decide(pass, flap, now, { trigger: 'deployment', deployedFiles: [...BOT_FILES, 'health/checks.json'], deployedAuthor: BOT }).commit === false
    && decide(pass, flap, now, { trigger: 'deployment', deployedFiles: ['health/checks.json'], deployedAuthor: 'MCD' }).commit === false,
    'the loop guard: a bot commit of the journeys record, the checks record and the island pages records nothing on its deployment, nor does a commit of the checks record alone');
  /* The served build is matched by the page its commit serves at / (plan
     item 1.2): the rewrite of "/" in that commit's vercel.json, or
     index.html before there was one; this checkout's own is the home page,
     which carries no slot of the record (build.mjs refuses one), so the bot
     never has it to commit. */
  t(rootPageOf('{"rewrites":[{"source":"/pricing","destination":"/pages/pricing.html"},{"source":"/","destination":"/pages/home.app.html"}]}') === 'pages/home.app.html'
    && rootPageOf('{"rewrites":[{"source":"/pricing","destination":"/pages/pricing.html"}]}') === 'index.html' && rootPageOf('') === 'index.html'
    && (!existsSync(join(ROOT, 'vercel.json')) || ROOT_PAGES.includes(rootPageOf(readFileSync(join(ROOT, 'vercel.json'), 'utf8'))))
    && !ISLAND_PAGES.some(f => ROOT_PAGES.includes(f)), 'the served build: matched by the page its own commit serves at /, the home page or, before plan item 1.2, index.html');
  /* The one renderer (N1c, N1e). */
  {
    const full = { ...rec, ranAt: '2026-10-05T10:30:28.776Z', commit: '75312b2bc2c9cf2dc016a2bd405fd403a4656be1', journeys: [
      { ...j('equities', 'PASS'), name: 'Equities: search, filed statements, watchlist', steps: [{ name: 'Open Equities Research', ms: 400, status: 'OK' }] },
      { ...j('property', 'PASS'), name: 'Property: calculate, change, save', steps: [{ name: 'Save the property', ms: 700, status: 'OK' }, { name: 'Slow <step>', ms: 9000, status: 'SLOW' }] },
      gatedDoc.journeys[0],
      { ...j('ctas', 'FAIL', 'Open My Dashboard'), name: 'Primary calls to action land on working pages', route: '/app', note: 'the app never started', steps: [{ name: 'Open My Dashboard', ms: 45000, status: 'FAIL', why: 'the app never started' }] }] };
    const out = journeysServed(full);
    t(out.sum === 'Last recorded run 5 Oct 2026, 10:30 UTC on 75312b2: 3 of 4 pass, 1 failed · <a class="journeys-log" href="https://github.com/georgewong1014-pixel/quantum-tradeworks/actions/runs/37252405895">public log</a>',
      `journeysServed: the summary — its run in UTC, a 7-character commit, the tally and the run's public log (${out.sum.slice(0, 80)}…)`);
    const lis = out.list.match(/<li class="journey-row" id="journey-[a-z-]+" data-status="(PASS|DEGRADED|FAIL)">/g) || [];
    t(lis.length === 4, `journeysServed: one li per journey (${lis.length} of 4)`);
    const marks = [...out.list.matchAll(/<li data-mark="([a-z]+)"><span class="journey-mark">([A-Za-z]+)<\/span> ([^<]*)/g)].map(m => `${m[2]} ${m[3]}`);
    t(marks.join(' | ') === 'OK Open Equities Research | OK Save the property | OK Slow &lt;step&gt; | OK Save the setup | gated Evaluate it: the page says there is no price history here | FAIL Open My Dashboard',
      `journeysServed: every step named and marked OK, FAIL or gated, escaped (${marks.join(' | ').slice(0, 120)})`);
    t(/gated Evaluate it[^<]*<span class="journey-why"> — no prices ship<\/span>/.test(out.list.replace(/<span class="journey-mark">gated<\/span>/, 'gated')) && /over its time budget/.test(out.list), 'journeysServed: a gated step says why; a slow one says it was over its budget');
    t(out.lines['/property'] === '<span class="journey-line-label">Journey:</span> Property: calculate, change, save · PASS · 5 Oct 10:30 UTC · 75312b2 · <a class="journey-line-link" href="/status#journey-property">details</a>',
      `journeysServed: /property's line — "Journey: <name> · PASS · <time UTC> · <sha> · details" (${out.lines['/property'].slice(0, 90)}…)`);
    t(/ · PASS · evaluate: gated \(no prices ship\) · 5 Oct 10:30 UTC · 75312b2 · <a [^>]*href="\/status#journey-scanner">details<\/a>$/.test(out.lines['/app/scanner']), `journeysServed: the Scanner's line adds "evaluate: gated (no prices ship)" (${out.lines['/app/scanner'].slice(-110)})`);
    t(/^<span class="journey-line-label">Journey:<\/span> Equities: search, filed statements, watchlist · PASS · /.test(out.lines['/research']), 'journeysServed: /research\'s line is the equities journey');
    const none = journeysServed({ kind: RESULT_KIND, schema: 1, ranAt: null, journeys: [] });
    t(!none.recorded && /^Not run yet\./.test(none.sum) && none.list === '' && Object.values(none.lines).every(l => l === '') && Object.keys(none.lines).length === 3, 'journeysServed: the placeholder serves "not run yet", no list and three empty lines');
    const old = journeysServed({ ...full, run: undefined });
    t(/<a class="journeys-log" href="https:\/\/github\.com\/georgewong1014-pixel\/quantum-tradeworks\/actions\/workflows\/journeys\.yml">public run history<\/a>$/.test(old.sum), 'journeysServed: a record with no run links the workflow\'s public run history, never a run it did not record');
    /* N2d: Property's model line on /status — the property and Scenario Lab
       journeys' results, the run's time and commit; a failure names its
       step; a run without them, and no run, say so. */
    const withLab = { ...full, journeys: [...full.journeys, { ...j('lab', 'FAIL', 'Save <B>'), name: 'Property landing: the Scenario Lab moves, compares and saves' }] };
    t(out.model === 'property journey <span class="proof-status" data-status="PASS">PASS</span> · 5 Oct 2026, 10:30 UTC · 75312b2 · <a class="journey-line-link" href="#journey-property">details</a>',
      `journeysServed: Property's model line — "property journey PASS · <date, time UTC> · <sha> · details" (${String(out.model).replace(/<[^>]*>/g, '').slice(0, 90)})`);
    t(journeysServed(withLab).model.replace(/<[^>]*>/g, '') === 'property journey PASS · Scenario Lab journey FAIL at “Save &lt;B&gt;” · 5 Oct 2026, 10:30 UTC · 75312b2 · details',
      'journeysServed: the model line adds the Scenario Lab journey, a failure with its step, escaped');
    t(journeysServed({ ...full, journeys: full.journeys.filter(x => x.id !== 'property') }).model === 'no property journey in the last recorded run' && none.model === 'no recorded run to show',
      'journeysServed: the model line says when the run has no property journey, and when there is no run');
    /* QTW-01 (22 Nov 2026): a journey whose customer step was gated passed
       its configuration checks, not the customer's journey. */
    {
      const cust = (status, note = null) => ({ ...j(status === 'PASS' ? 'enquiry' : 'submission', status), note,
        name: status === 'PASS' ? 'Enquiry: sent from the Contact page' : 'Report submission: a data error submitted',
        steps: [{ name: 'The form is offered only with its retention sentence', ms: 300, status: 'OK' },
          { name: 'Customer completion: sent from the page, a reference shown', ms: 0, status: 'OK', gated: 'this build does not offer the form' },
          { name: 'Operational completion: the record is found', ms: 0, status: 'OK', gated: 'nothing was sent' }] });
      const withCust = journeysServed({ ...full, journeys: [full.journeys[0], cust('PASS'), cust('DEGRADED', 'submitting is not switched on')] });
      const row = (id) => (withCust.list.match(new RegExp(`<li class="journey-row" id="journey-${id}" data-status="[A-Z]+">[\\s\\S]*?</div></li>`)) || [''])[0];
      const chips = (id) => [...row(id).matchAll(/<span class="chip health-chip [^"]*">([^<]*)<\/span>/g)].map(m => m[1]);
      t(JSON.stringify(chips('enquiry')) === '["Checks passed","Customer submission unavailable"]' && /Configuration checks passed\. Customer submission is unavailable on this deployment/.test(row('enquiry'))
        && !/Completed, each step within its time budget/.test(row('enquiry')),
        `journeysServed: a passing journey whose customer step was gated reads "Checks passed" beside "Customer submission unavailable", never "Pass" or "Completed" (${JSON.stringify(chips('enquiry'))})`);
      t(JSON.stringify(chips('submission')) === '["Degraded","Customer submission unavailable"]' && /submitting is not switched on/.test(row('submission')),
        `journeysServed: a degraded one keeps its state and its note, with "Customer submission unavailable" beside it (${JSON.stringify(chips('submission'))})`);
      t(/: 1 of 3 pass, 1 checks only \(customer submission unavailable\), 1 degraded · /.test(withCust.sum),
        `journeysServed: the tally counts it apart from the journeys that pass (${withCust.sum.replace(/<[^>]*>/g, '').slice(0, 110)})`);
      t(JSON.stringify(chips('equities')) === '["Pass"]' && !/checks only/.test(out.sum), 'journeysServed: a journey with no customer step, and a run with none gated, read as before');
    }
    /* The 10 Oct audit: "30 destinations" over 31 steps. The count is the
       steps' — the first opens the page, each after it is a call. */
    {
      const ctaSteps = (k) => Array.from({ length: k }, (_, i) => ({ name: i ? `Call ${i}` : 'Open My Dashboard', ms: 100, status: 'OK' }));
      const ctaRow = (rec) => /<li class="journey-row" id="journey-ctas"[\s\S]*?<p class="caption">([^<]*)<\/p>/.exec(journeysServed(rec).list)?.[1] || '';
      const ctaRec = (k, note) => ({ ...full, journeys: [{ ...j('ctas', 'PASS'), name: 'Primary calls to action land on working pages', note, steps: ctaSteps(k) }] });
      const said = ctaRow(ctaRec(31, '30 calls to action pressed, each landing on a working page'));
      const odd = ctaRow(ctaRec(5, '30 calls to action pressed, each landing on a working page'));
      const now2 = ctaRow(ctaRec(31, `${ctaSaid(30)}, each landing on a working page`));
      t(said === '30 calls to action pressed (31 steps: the page opened, then each call), each landing on a working page' && now2 === said && /^4 calls to action pressed \(5 steps: /.test(odd),
        `journeysServed: the calls-to-action count is its steps' — the page opened, then each call — whatever an older note says (${said.slice(0, 80)}…; 5 steps: ${odd.slice(0, 30)}…)`);
    }
    /* build.mjs imports this module, and this module imports build.mjs for
       --url production: a top-level await of it would wait on itself. */
    const own = readFileSync(join(ROOT, 'journeys.mjs'), 'utf8').split(/\r?\n/).filter(l => /^\S/.test(l) && /\bawait\b/.test(l) && !/^\s*(\/\/|\/\*|\*)/.test(l));
    t(!own.length, `journeys.mjs has no top-level await (build.mjs imports it; --url production imports build.mjs)${own.length ? `: ${own[0].slice(0, 60)}` : ''}`);
    t(!/[\s\S]<\/script|<!--/i.test(String(journeysServed)) && !/\b(document|window|location|el|fetch|HEALTH|BASE)\b\s*[.(]/.test(String(journeysServed)), 'journeysServed: self-contained (the build puts its source into the app) — no page globals, no </script or <!--');
  }
  /* PLAN ITEM 2.5: the compare journey — and D15: what each journey
     declares an outcome step is a step its run takes, and a landing is not
     one. Read from the journeys themselves (JOURNEYS, OUTCOME_STEPS). */
  {
    const ids = JOURNEYS.map(x => x.id);
    const cmp = JOURNEYS.find(x => x.id === 'compare');
    const WANT = ['Add AAPL and MSFT: a column each, from their SEC filings', 'Save this comparison', 'The workspace lists it', 'Open restores both columns'];
    t(!!cmp && JOURNEY_NAMES.compare === 'Equities compare: two filed companies, saved and reopened', `the compare journey is one of the journeys (${ids.join(', ')})`);
    t(!!cmp && WANT.every(n => OUTCOME_STEPS.compare.includes(n)), `the compare journey: AAPL and MSFT added, the comparison saved, listed in the workspace, and both columns restored by Open — each an outcome step (${(OUTCOME_STEPS.compare || []).length} declared)`);
    const run = String(cmp?.run || '');
    t(!!cmp && JSON.stringify(cmp.storage?.()) === '{"compare":[]}' && /cmp-chip-\$\{tk\}-SEC/.test(run) && /\['AAPL', 'MSFT'\]/.test(run) && !/personal|price-history|prices\.json|scan-/.test(run),
      'the compare journey: filed companies only (AAPL-SEC and MSFT-SEC), from an empty selection, seeding nothing else and naming no personal file — the same on the live site and on CI\'s server');
    t(!!cmp && /Clear the page’s selection/.test(run) && run.indexOf('Clear the page’s selection') < run.indexOf('Open restores both columns'), 'the compare journey empties the page\'s selection before Open, so the columns can only come back from the saved comparison');
    const undeclared = JOURNEYS.flatMap(x => (x.outcomes || []).filter(n => !String(x.run).includes(`step(j, tab, '${n}'`)).map(n => `${x.id}: “${n}”`));
    t(!undeclared.length, `D15: every outcome step a journey declares is a step its own run takes, by that name${undeclared.length ? ` — not: ${undeclared.join('; ')}` : ` (${Object.values(OUTCOME_STEPS).flat().length} across ${ids.length} journeys)`}`);
    t(Array.isArray(OUTCOME_STEPS.ctas) && OUTCOME_STEPS.ctas.length === 0 && ids.filter(id => id !== 'ctas').every(id => OUTCOME_STEPS[id].length > 0),
      'D15: the calls-to-action journey declares no outcome step (a landing proves the link, not the tool); every other journey declares at least one');
    t(readFileSync(join(ROOT, 'journeys.mjs'), 'utf8').includes(`--only <id,id>       some journeys: ${ids.join(', ')}\n`), 'the usage names every journey --only takes');
    /* PLAN ITEM 6.5: the journeys written for the twelve unproven Live
       badges touch nothing of the personal lane, and the one that starts
       from an empty workspace seeds no sample. */
    const own = ['records', 'registers', 'cases', 'settings', 'replay'].map(id => JOURNEYS.find(x => x.id === id));
    t(own.every(Boolean) && own.every(x => !/personal-|price-history|prices\.json|scan-[a-z]+\.json/.test(String(x.run))) && JSON.stringify(own.find(x => x.id === 'cases').storage?.())?.includes('"theses":[]'),
      `plan item 6.5: ${own.filter(Boolean).map(x => x.id).join(', ')} — each a journey, none naming a personal file, the cases journey starting from no sample case`);
    /* THE 9 OCT AUDIT, ITEM 4: the replay journey's bars are the generated
       series' own, worked here from its definition — and two of them are
       the held → not held transition. */
    const offBars = Object.entries(REPLAY_BARS).flatMap(([bar, want]) => {
      const got = replaySeriesA(Number(bar));
      const out = [];
      if (got.state !== want.state) out.push(`bar ${bar}: the rule ${want.state}, the series ${got.state}`);
      want.conds.forEach(([st, text, left, right], i) => {
        const g = got.conds[i];
        if (g[0] !== st || g[1] !== text) out.push(`bar ${bar} condition ${i + 1}: “${text}” (${st}), the series “${g[1]}” (${g[0]})`);
        const tol = i === 0 ? 5e-5 : 5e-3;
        if ((left === null) !== (g[2] === null) || (left !== null && Math.abs(g[2] - left) > tol)) out.push(`bar ${bar} condition ${i + 1}: value ${left}, the series ${g[2]}`);
        if (i < 2 && ((right === null) !== (g[3] === null) || (right !== null && Math.abs(g[3] - right) > tol))) out.push(`bar ${bar} condition ${i + 1}: against ${right}, the series ${g[3]}`);
      });
      return out;
    });
    t(!offBars.length && REPLAY_BARS[66]?.state === 'MET' && REPLAY_BARS[65]?.state === 'NOT_MET' && Object.keys(REPLAY_BARS).length >= 2,
      `the replay journey's bars (${Object.keys(REPLAY_BARS).join(', ')}) are generated series A's, worked from its definition by the textbook EMA, Wilder RSI and 20-bar mean volume — bar 66 Held, bar 65 Not held${offBars.length ? ` — not: ${offBars.slice(0, 3).join('; ')}` : ''}`);
    const rp = String(JOURNEYS.find(x => x.id === 'replay')?.run || '');
    t(/tab\.key\('ArrowLeft'\)[\s\S]*holds\(FIG, 65\)[\s\S]*tab\.key\('ArrowRight'\)[\s\S]*holds\(FIG, 66\)/.test(rp) && rp.includes('figure#hiw-scan-ex'),
      'the replay journey moves the bar by the keyboard from 66 to 65 and back, holding each to its bar, on /app/scanner and on /how-it-works');
    /* journeysServed shows it, and the result beside an Available badge. */
    const steps = (names, failAt = null) => names.map((name, i) => ({ name, ms: 300, status: failAt === null || i < failAt ? 'OK' : i === failAt ? 'FAIL' : null })).filter(s => s.status);
    const rec2 = { kind: RESULT_KIND, schema: 2, ranAt: '2026-10-06T03:17:44.000Z', commit: '67d0e5185f3c', journeys: [
      { ...j('compare', 'PASS'), name: JOURNEY_NAMES.compare || 'compare', steps: steps(['Open Compare', ...WANT.slice(0, 2), 'Clear the page’s selection', ...WANT.slice(2)]) },
      { ...j('property', 'FAIL', 'Save <the> property'), name: 'Property: calculate, change, save', steps: steps(['Open the property calculator', 'Change the rent: the cash flow and the yield move', 'Save <the> property'], 2) }] };
    const out = journeysServed(rec2);
    const cmpRow = /<li class="journey-row" id="journey-compare" data-status="PASS">([\s\S]*?)<\/div><\/li>/.exec(out.list)?.[1] || '';
    const cmpMarks = [...cmpRow.matchAll(/<li data-mark="ok"><span class="journey-mark">OK<\/span> ([^<]*)<\/li>/g)].map(m => m[1]);
    t(cmpMarks.length === 6 && WANT.every(n => cmpMarks.includes(n)), `journeysServed: a recorded compare journey is listed on /status, with each of its six steps marked (${cmpMarks.length})`);
    t(out.proof('compare', 'Open restores both columns') === '<span class="proof-status" data-status="PASS">PASS</span> · outcome step OK · 6 Oct 2026, 03:17 UTC · <a class="journey-line-link" href="#journey-compare">details</a>',
      `journeysServed: an Available badge's result — the journey's status, its outcome step as recorded, the run's UTC time, and its steps on this page (${out.proof('compare', 'Open restores both columns').replace(/<[^>]*>/g, '')})`);
    t(out.proof('property', 'Change the rent: the cash flow and the yield move') === '<span class="proof-status" data-status="FAIL">FAIL</span> at “Save &lt;the&gt; property” · outcome step OK · 6 Oct 2026, 03:17 UTC · <a class="journey-line-link" href="#journey-property">details</a>'
      && /^<span class="proof-status" data-status="FAIL">FAIL<\/span> at “Save &lt;the&gt; property” · outcome step FAIL · /.test(out.proof('property', 'Save <the> property'))
      && / · outcome step not reached · /.test(out.proof('property', 'It is listed with the saved properties')),
      'journeysServed: a failed journey names its failing step, escaped, and says of the badge\'s step OK, FAIL or not reached');
    t(/ · outcome step not in the recorded run · /.test(out.proof('compare', 'A step written after the run')) && out.proof('equities', 'The watchlist lists it') === 'Not in the last recorded run.'
      && journeysServed({ kind: RESULT_KIND, schema: 1, ranAt: null, journeys: [] }).proof('property', 'Save the property') === 'No recorded run to show.',
      'journeysServed: a step the run did not record, a journey it did not run, and no run at all are each said — nothing carried over from an older run');
  }
  t(resultProblem(doc('2026-09-30T11:30:00Z', [j('a', 'FAIL')])) !== null, 'a FAIL with no named step is not a valid result');
  t(resultProblem(doc('2026-09-30T11:30:00Z', [{ ...j('a', 'PASS'), status: 'OK' }])) !== null, 'a status outside PASS, DEGRADED and FAIL is not a valid result');
  t(resultProblem({ kind: RESULT_KIND, schema: 1, ranAt: null, journeys: [] }) === null && !hasRun({ kind: RESULT_KIND, ranAt: null, journeys: [] }), 'the placeholder is valid and holds no run');
  t(resultProblem({ ...doc('2026-09-30T11:30:00Z', [j('a', 'PASS')]), app: 'app.0123456789ab.js' }) === null, 'a result may name the app file the served root page loaded (app), the build it was run against');
  const md = markdown(doc('2026-09-30T11:30:00Z', [j('a', 'PASS'), { ...j('b|c', 'FAIL', 'Step | with a pipe'), note: 'why' }]));
  t(/\| a \| PASS \| — \| — \| 1\.0 s \|/.test(md) && /Step \\\| with a pipe/.test(md) && /1 pass, 0 degraded, 1 fail/.test(md), 'the table: one row per journey, pipes escaped, the counts in the heading');
  /* The workflow that applies the rule, read as text (no YAML parser here):
     its concurrency is the job's, so an event whose job is skipped (a
     preview deployment, a pending status) cannot cancel a production run
     waiting its turn; the deployed commit's files reach the rule; and it
     asks for the three permissions it uses and no others.
     And with Vercel's Deployment Checks holding a deployment until
     checks.yml passes on its commit (2026-10-03): a deployment's run waits
     45 minutes for its build to be served, inside a job allowed longer; and
     the record, pushed with the workflow's own token (which starts no
     workflow), has checks.yml started on it — or its deployment would wait
     for checks that never come. */
  const wf = join(ROOT, '.github/workflows/journeys.yml');
  if (existsSync(wf)) {
    const y = readFileSync(wf, 'utf8').replace(/\r\n/g, '\n');
    t(!/^concurrency:/m.test(y) && /^ {4}concurrency:\n {6}group: journeys\n {6}cancel-in-progress: false$/m.test(y), 'the workflow: one concurrency group, the job\'s — a skipped preview event cannot cancel a pending production run');
    /* Since the commit the record last ran on, with the parent as the
       fallback: a push ending in an empty commit listed no files and was not
       recorded (7f407394, 11 Oct 2026). */
    t(/--decide [^\n]*--deployed-files/.test(y) && /base="\$DEPLOY_SHA\^"/.test(y) && /git merge-base --is-ancestor "\$prev" "\$DEPLOY_SHA"/.test(y)
      && /git diff --name-only "\$base" "\$DEPLOY_SHA"/.test(y), 'the workflow: the deployment\'s files since the last recorded commit (or its parent) reach the commit rule');
    const perms = /^permissions:\n((?: {2}[^\n]*\n)+)/m.exec(y);
    t(!!perms && perms[1].trim().split('\n').map(s => s.trim()).sort().join(',') === 'actions: write,checks: read,contents: write,issues: write', 'the workflow: permissions actions, contents and issues write, and checks read (CI\'s annotations on the served commit), nothing else');
    const wait = Number((/--commit "\$DEPLOY_SHA" --wait (\d+)/.exec(y) || [])[1]);
    const limit = Number((/^ {4}timeout-minutes: (\d+)$/m.exec(y) || [])[1]);
    /* 2.3, and QT-D13-01 (6 Nov 2026): the checks take 83–87 minutes, so a
       deployment held for them goes live that long after it is made. A wait
       shorter than that gives up first, and the run tests and records the
       build the release replaced. */
    t(wait >= 7200 && limit * 60 >= wait + 600, `the workflow: a deployment's run waits ${wait || 'no'}s for its build (two hours at least) inside a ${limit || '?'}-minute job with ten to spare`);
    t(/git push --force origin HEAD:health-records; then\n\s+gh workflow run checks\.yml [^\n]*--ref main/.test(y) && /GH_TOKEN: \$\{\{ github\.token \}\}/.test(y.slice(y.indexOf('record the result on health-records'))), 'the workflow: the record is pushed to health-records, not main, and checks.yml is started on main, the commit the site serves');
    /* D16 and N1b–N1d. Comments may tell the history; the commands may not
       carry it. */
    const cmds = y.split('\n').filter(l => !/^\s*#/.test(l)).join('\n');
    t(/^ {4}- cron: '17 3,15 \* \* \*'/m.test(y), 'the workflow: two scheduled runs a day (17 3,15 * * *)');
    t(!/\[skip ci\]/i.test(cmds), 'the workflow: the record commit does not say [skip ci] — its checks run, so Deployment Checks can promote it');
    t(/TRIGGER: \$\{\{ github\.event_name == 'deployment_status' && 'deployment' \|\| github\.event_name == 'schedule' && 'schedule' \|\| 'dispatch' \}\}/.test(y)
      && /node journeys\.mjs --url production [^\n]*\\\n[^\n]*--trigger "\$TRIGGER" --run "\$RUN_URL"/.test(cmds) && /RUN_URL: \$\{\{ github\.server_url \}\}\/\$\{\{ github\.repository \}\}\/actions\/runs\/\$\{\{ github\.run_id \}\}/.test(y),
      'the workflow: the record carries what started the run and the run\'s public log');
    t(/node journeys\.mjs --decide [^\n]*--trigger "\$TRIGGER"[^\n]*--deployed-files[^\n]*--deployed-author/.test(cmds) && /git log -1 --format='%an' "\$DEPLOY_SHA"/.test(cmds), 'the workflow: the trigger, the deployed commit\'s files and its author reach the commit rule');
    const rec = cmds.slice(cmds.indexOf('record the result on health-records'));
    const at = (re) => { const m = re.exec(rec); return m ? m.index : -1; };
    const iCopy = at(/cp "\$RUNNER_TEMP\/journeys\.json" health\/journeys\.json/), iBuild = at(/node build\.mjs\b/), iGuard = at(/node journeys\.mjs --guard\b/), iCommit = at(/git commit\b/);
    t(iCopy > -1 && iCopy < iBuild && iBuild < iGuard && iGuard < iCommit, 'the workflow: the record is copied, the island pages rebuilt from it (node build.mjs), the guard run, then the commit');
    t(!/pull --rebase/.test(cmds) && /git fetch -q origin main\n\s+git reset -q --hard origin\/main\n\s+record \|\| exit 1/.test(rec), 'the workflow: a lost push starts again from main as it is now (fetch, reset, rebuild) — never git pull --rebase');
  }
  /* 2.3: the journeys against CI's server are a job of their own, beside the
     route checks rather than after them, so a failure before them cannot
     hide them; and the jobs' names, which Vercel's Deployment Checks are
     set to, are the ones the owner selected. */
  const cf = join(ROOT, '.github/workflows/checks.yml');
  if (existsSync(cf)) {
    const y = readFileSync(cf, 'utf8').replace(/\r\n/g, '\n');
    const jobs = {};
    for (const m of y.slice(y.indexOf('\njobs:\n')).matchAll(/^ {2}([a-z][a-z0-9-]*):\n((?: {4,}[^\n]*\n|\s*\n)*)/gm)) jobs[m[1]] = m[2];
    const named = (n) => Object.entries(jobs).find(([, b]) => new RegExp(`^ {4}name: ${n}$`, 'm').test(b));
    const tool = named('every tool works from start to finish'), runtime = named('every route renders'), stat = named('parses, and matches its source');
    t(!!stat && !!runtime && !!tool, `checks.yml: the three jobs Deployment Checks names — ${['parses, and matches its source', 'every route renders', 'every tool works from start to finish'].map(n => `"${n}" ${named(n) ? 'there' : 'MISSING'}`).join(', ')}`);
    t(!!tool && /^ {4}needs: static$/m.test(tool[1]) && /node journeys\.mjs http:\/\/localhost:\d+/.test(tool[1]) && !!runtime && !/node journeys\.mjs/.test(runtime[1]),
      'checks.yml: the journeys are their own job, after the static job and beside "every route renders", not a step of it');
  }
  console.log(bad ? `\n${bad} self-test check(s) failed` : '\nself-test: the commit rule (a code deployment records, a scheduled run records, a record-only bot commit records nothing), the result shape, the table, the served result, the compare journey, the outcome steps, the guard and the workflows hold');
  process.exit(bad ? 1 : 0);
}

/* The working tree's changes, as git names them: a rename's new path. */
function changedPaths() {
  const out = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' });
  return out.split('\n').filter(Boolean).map(l => l.slice(3).replace(/^"|"$/g, '')).map(p => (p.includes(' -> ') ? p.split(' -> ')[1] : p));
}

/* --self-test runs at the end of the module (below THE JOURNEYS), since it
   reads the journeys' own declarations. */
if (MAIN && has('guard')) {
  const changed = changedPaths();
  const bad = guardProblems(changed);
  if (bad.length) {
    console.error(`the bot may commit only ${RECORD_FILE}, ${CHECKS_FILE} and the island pages (${ISLAND_PAGES.join(', ')}); this tree also changes:`);
    bad.slice(0, 20).forEach(f => console.error(`  ${f}`));
    if (bad.length > 20) console.error(`  and ${bad.length - 20} more`);
    console.error('main was not built from its own source, or the build changed what the record does not decide — nothing is committed');
    process.exit(1);
  }
  console.log(`the tree changes ${changed.length ? changed.join(', ') : 'nothing'}: the record and the island pages only`);
  process.exit(0);
}
if (MAIN && has('decide')) {
  const i = argv.indexOf('--decide');
  const [recFile, newFile] = [argv[i + 1], argv[i + 2]];
  if (!newFile) { console.error('usage: node journeys.mjs --decide <recorded.json> <new.json>'); process.exit(2); }
  const recorded = existsSync(recFile) ? readJson(recFile) : undefined;
  const fresh = readJson(newFile);
  /* --deployed-files <file>: the paths the deployed commit changed, one a
     line (git diff --name-only <sha>^ <sha>), for a run after a deployment. */
  const df = flag('deployed-files');
  const deployedFiles = df && existsSync(df) ? readFileSync(df, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean) : null;
  /* --trigger: what started the run; --deployed-author: who wrote the
     deployed commit (git log -1 --format=%an <sha>). */
  const trigger = flag('trigger');
  if (trigger && !TRIGGERS.includes(trigger)) { console.error(`--trigger is ${trigger}, not ${TRIGGERS.join(', ')}`); process.exit(2); }
  const d = decide(recorded === undefined && existsSync(recFile) ? { unreadable: true } : recorded, fresh, Date.now(), { deployedFiles, deployedAuthor: flag('deployed-author'), trigger });
  const js = fresh?.journeys || [];
  const n = (s) => js.filter(x => x.status === s).length;
  console.log(`commit=${d.commit}`);
  console.log(`why=${d.why.replace(/\r?\n/g, ' ')}`);
  console.log(`fails=${n('FAIL')}`);
  console.log(`degraded=${n('DEGRADED')}`);
  console.log(`all_pass=${js.length > 0 && n('PASS') === js.length}`);
  console.log(`summary=${n('PASS')} pass, ${n('DEGRADED')} degraded, ${n('FAIL')} fail`);
  console.log(`commit_served=${fresh?.commit || ''}`);
  console.log(`ran_at=${fresh?.ranAt || ''}`);
  process.exit(0);
}

/* ─── WHERE ───────────────────────────────────────────────────────────────── */
/* --url production is resolved in main(), not here: build.mjs imports this
   module (journeysServed), so awaiting build.mjs at the top level while this
   module is still being evaluated would wait on itself — the run hung there
   with "unsettled top-level await" before it began. With no top-level await,
   this module has finished evaluating by the time main() asks for it. */
let BASE = (flag('url') || argv.find(a => /^https?:\/\//.test(a)) || 'http://localhost:8123').replace(/\/+$/, '');
let HOST = null;
/* The owner's machine, as the app decides it (25-universe.js, OWNER_MACHINE):
   only there does the page ask for the personal lane at all. */
let OWNER_MACHINE = false;
async function where() {
  if (BASE === 'production') {
    const { siteOrigin } = await import('./build.mjs');
    BASE = siteOrigin(readFileSync(join(ROOT, 'src/index.template.html'), 'utf8')).replace(/\/+$/, '');
  }
  try { HOST = new URL(BASE).hostname; } catch { console.error(`not an address: ${BASE}`); process.exit(2); }
  OWNER_MACHINE = ['localhost', '127.0.0.1', '[::1]', '::1'].includes(HOST);
}
/* What started the run and its public log, recorded with the result (N1b). */
const TRIGGER = flag('trigger');
const RUN = flag('run');
if (MAIN && TRIGGER && !TRIGGERS.includes(TRIGGER)) { console.error(`--trigger is ${TRIGGER}, not ${TRIGGERS.join(', ')}`); process.exit(2); }
if (MAIN && RUN && !RUN_URL.test(RUN)) { console.error(`--run is ${RUN}, not an Actions run's address`); process.exit(2); }
const ONLY = (flag('only') || '').split(',').map(s => s.trim()).filter(Boolean);

/* Budgets. A first load includes the 1.4MB of filed statements; an action
   is one click or entry and its answer. Over budget is DEGRADED, not FAIL:
   the reader got there, slowly. A step that has not finished at STEP_LIMIT
   has failed. */
const BUDGET = { load: 10000, action: 4000 };
const STEP_LIMIT = 45000;

/* ─── WHICH COMMIT IS SERVED ──────────────────────────────────────────────── */
/* The site carries no build stamp, so the served build is identified the way
   deploy-check.mjs identifies it: by the whole page its root is served. Its
   git blob id is compared with that page as committed at HEAD, then in every
   commit that changed it — the newest match is the build being served.
   The page is a commit's own: the file its vercel.json rewrites / to
   (pages/home.app.html since plan item 1.2), or index.html where it
   rewrites / to nothing (every commit before 1.2). */
const git = (...a) => { try { return execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 64 * 1024 * 1024 }).trim(); } catch { return null; } };
const rootPageAt = (rev) => rootPageOf(git('show', `${rev}:vercel.json`) || '');
const blobId = (text) => { const buf = Buffer.from(text.replace(/\r\n/g, '\n'), 'utf8'); return createHash('sha1').update(`blob ${buf.length}\0`).update(buf).digest('hex'); };
async function servedBlob() {
  try { const r = await fetch(`${BASE}/`, { cache: 'no-store', headers: { 'cache-control': 'no-cache' } }); return r.ok ? blobId(await r.text()) : null; }
  catch { return null; }
}
/* The app file the served root page loads (app.<12 hex>.js, build.mjs): the
   build the run was against, by the name /status knows its own build by
   (reportBuild). Recorded as `app`, so a page served by another build keeps
   the record it was served with (91-health.js, healthLatestRecord). */
async function servedApp() {
  try {
    const r = await fetch(`${BASE}/`, { cache: 'no-store', headers: { 'cache-control': 'no-cache' } });
    const m = r.ok ? /\/assets\/(app\.[0-9a-f]{12}\.js)(?:[?#"']|$)/.exec(await r.text()) : null;
    return m ? m[1] : null;
  } catch { return null; }
}
async function commitServed() {
  const want = flag('commit');
  if (want) {
    const target = git('rev-parse', `${want}:${rootPageAt(want)}`);
    const deadline = Date.now() + Number(flag('wait') || 300) * 1000;
    while (target) {
      if (await servedBlob() === target) return { commit: git('rev-parse', want) || want, commitFrom: 'the deployment event, and the site serves its build' };
      if (Date.now() > deadline) break;
      await sleep(10000);
    }
    const found = await matchServed();
    return found.commit
      ? { ...found, commitFrom: `${found.commitFrom}; the deployment event named ${want.slice(0, 12)}, whose build was not served within ${flag('wait') || 300}s` }
      : { commit: want, commitFrom: `the deployment event; the served build could not be matched to it${target ? '' : ' (that commit is not in this checkout)'}` };
  }
  return matchServed();
}
async function matchServed() {
  const blob = await servedBlob();
  if (!blob) return { commit: null, commitFrom: 'the site could not be fetched' };
  const head = git('rev-parse', 'HEAD');
  if (!head) return { commit: null, commitFrom: 'no git checkout to match the served build against' };
  const page = rootPageAt('HEAD');
  if (git('rev-parse', `HEAD:${page}`) === blob) return { commit: head, commitFrom: `the served root page (${page}) is the build of the commit checked out` };
  /* Each commit that changed a root page, the page its own vercel.json
     serves at / matched (a commit's index.html is not what it served once
     the home page was). */
  const log = git('log', '-n', '400', '--format=@%H', '--raw', '--no-abbrev', '--', ...ROOT_PAGES) || '';
  let sha = null, served = null;
  for (const line of log.split('\n')) {
    if (line.startsWith('@')) { sha = line.slice(1); served = null; continue; }
    const m = /^:\d+ \d+ [0-9a-f]+ ([0-9a-f]+) \S+\t(.+)$/.exec(line);
    if (!m || m[1] !== blob) continue;
    if (served === null) served = rootPageAt(sha);
    if (m[2] === served) return { commit: sha, commitFrom: `the served root page (${served}) is the build this commit made` };
  }
  return { commit: null, commitFrom: 'the served root page matches no commit in this checkout (an uncommitted build?)' };
}

/* ─── THE BROWSER ─────────────────────────────────────────────────────────── */
const CANDIDATES = [
  process.env.CHROME_PATH, process.env.CHROME_BIN,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);
const CI_FLAGS = process.env.CI ? ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] : [];

async function startBrowser() {
  const bin = CANDIDATES.find(existsSync);
  if (!bin) throw Object.assign(new Error('no Chrome or Edge found — set CHROME_PATH'), { setup: true });
  /* CDP_PORT pins the debugging port, as in every harness here, so runs side
     by side cannot land on the same Chrome. */
  const port = Number(process.env.CDP_PORT) || 9650 + (process.pid % 150);
  const profile = join(tmpdir(), `cdp-journeys-${process.pid}`);
  const proc = spawn(bin, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--disable-gpu', 'about:blank', ...CI_FLAGS], { stdio: 'ignore' });
  let url = null;
  for (let i = 0; i < 80 && !url; i++) {
    try { url = (await (await fetch(`http://127.0.0.1:${port}/json/version`)).json()).webSocketDebuggerUrl; } catch { await sleep(250); }
  }
  if (!url) { proc.kill(); throw Object.assign(new Error(`devtools never came up on port ${port}`), { setup: true }); }
  const ws = new WebSocket(url);
  await new Promise((res, rej) => { ws.addEventListener('open', res, { once: true }); ws.addEventListener('error', () => rej(new Error('could not connect to devtools')), { once: true }); });
  let id = 0;
  const pending = new Map(), listeners = new Set();
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) {
      const p = pending.get(m.id); pending.delete(m.id);
      if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`)); else p.resolve(m.result);
      return;
    }
    listeners.forEach(fn => { try { fn(m); } catch { /* a listener's own fault is not the page's */ } });
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
    const n = ++id; pending.set(n, { resolve, reject, method });
    ws.send(JSON.stringify({ id: n, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  /* Chrome holds its profile for a moment after the kill; removed at once the
     rm failed quietly on Windows and every run left its profile in TEMP
     (sweep.mjs has the story). Wait for the exit, then retry the removal. */
  const close = async () => {
    try { ws.close(); } catch { /* gone */ }
    proc.kill();
    await new Promise(res => { if (proc.exitCode !== null || proc.signalCode) return res(); proc.once('exit', res); setTimeout(res, 5000); });
    await rm(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 }).catch(() => {});
  };
  return { send, listeners, close };
}

/* Every file the app asks for only on the owner's machine: the reader's own
   prices, history, scanner records and operations logs. */
const PERSONAL = /\/data\/(prices|personal-[a-z-]+|price-history|price-adjustments|scan-[a-z-]+|ingest-runs|sarawak-income|watchlists)\.json/;
/* Absences the product expects (README-bughunt: "Expected, not defects"):
   the personal lane, which is answered 404 here; the analytics script, absent
   locally; and the journeys file itself before its first run. */
const EXPECTED_ABSENT = [PERSONAL, /\/_vercel\/insights\/script\.js/, /\/health\/(journeys|checks)\.json/];
const expected = (e) => !!e.url && EXPECTED_ABSENT.some(re => re.test(e.url));

class StepError extends Error {}
const STOP = Symbol('stop');

async function openTab(browser, { width = 1440, height = 900, storage = null, mobile = false } = {}) {
  const { browserContextId } = await browser.send('Target.createBrowserContext', { disposeOnDetach: true });
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', browserContextId });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p = {}) => browser.send(m, p, sessionId);
  const requests = new Map();
  /* sent: every request the page made, with what it carried (the corrections
     journey holds a saved case to having left in none of them). */
  const tab = { errors: [], prompt: 'Journey check', history: null, dialogs: 0, sent: [], S };
  const listener = (m) => {
    if (m.sessionId !== sessionId) return;
    const p = m.params || {};
    switch (m.method) {
      case 'Network.requestWillBeSent':
        requests.set(p.requestId, p.request.url);
        tab.sent.push({ url: p.request.url, method: p.request.method, body: p.request.postData || '' });
        break;
      case 'Network.responseReceived':
        if (p.response.status >= 400) tab.errors.push({ kind: 'http', text: `${p.response.status} ${p.response.url}`, url: p.response.url });
        break;
      case 'Network.loadingFailed':
        if (!p.canceled && !/ERR_ABORTED/.test(p.errorText || '')) tab.errors.push({ kind: 'network', text: `${p.errorText} ${requests.get(p.requestId) || ''}`.trim(), url: requests.get(p.requestId) || null });
        break;
      case 'Runtime.exceptionThrown':
        tab.errors.push({ kind: 'exception', text: String(p.exceptionDetails?.exception?.description || p.exceptionDetails?.text).split('\n')[0], url: p.exceptionDetails?.url || null });
        break;
      case 'Runtime.consoleAPICalled':
        if (p.type === 'error' || p.type === 'assert') tab.errors.push({ kind: 'console', text: (p.args || []).map(a => a.value ?? a.description ?? '').join(' ').slice(0, 300), url: null });
        break;
      case 'Log.entryAdded':
        if (p.entry.level === 'error') tab.errors.push({ kind: 'log', text: `${p.entry.text}`.slice(0, 300), url: p.entry.url || null });
        break;
      case 'Runtime.bindingCalled':
        if (p.name === '__cspViolation') tab.errors.push({ kind: 'csp', text: `CSP ${p.payload}`, url: null });
        break;
      /* A prompt is answered with the name the journey chose, a confirm with
         yes — what a reader saving their work does. */
      case 'Page.javascriptDialogOpening':
        tab.dialogs++;
        S('Page.handleJavaScriptDialog', { accept: true, ...(p.type === 'prompt' ? { promptText: tab.prompt } : {}) }).catch(() => {});
        break;
      /* The personal lane, answered here and never by the server. */
      case 'Fetch.requestPaused': {
        const url = p.request.url;
        const m2 = PERSONAL.exec(new URL(url).pathname);
        if (!m2) { S('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {}); break; }
        if (m2[1] === 'price-history' && tab.history) {
          S('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200,
            responseHeaders: [{ name: 'Content-Type', value: 'application/json; charset=utf-8' }, { name: 'Cache-Control', value: 'no-store' }],
            body: Buffer.from(tab.history, 'utf8').toString('base64') }).catch(() => {});
        } else {
          S('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 404,
            responseHeaders: [{ name: 'Content-Type', value: 'text/plain; charset=utf-8' }],
            body: Buffer.from('Not read by the journeys: the personal lane is answered 404 in the browser.').toString('base64') }).catch(() => {});
        }
        break;
      }
    }
  };
  browser.listeners.add(listener);
  await S('Runtime.enable'); await S('Page.enable'); await S('Log.enable'); await S('Network.enable');
  await S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  /* A Content-Security-Policy that blocks the app's own script renders
     nothing and says so once; this makes it an error a journey sees. */
  await S('Runtime.addBinding', { name: '__cspViolation' });
  await S('Page.addScriptToEvaluateOnNewDocument', { source:
    "document.addEventListener('securitypolicyviolation', e => __cspViolation(e.violatedDirective + ' blocked ' + String(e.blockedURI || e.sourceFile || 'inline').slice(0, 90)));" });
  if (OWNER_MACHINE) await S('Fetch.enable', { patterns: [{ urlPattern: '*/data/*', requestStage: 'Request' }] });
  /* JOURNEY_FONT=Verdana: every page drawn in another font, as CI's runner
     draws them in DejaVu Sans — a journey that passed here and failed there
     (the commercial journey's Rent box, 10 Oct 2026) is reproduced so. */
  if (process.env.JOURNEY_FONT) await S('Page.addScriptToEvaluateOnNewDocument', { source:
    `(() => { const add = () => { if (!document.head) return false; const s = document.createElement('style'); s.textContent = '*{font-family:${String(process.env.JOURNEY_FONT).replace(/[^\w ,-]/g, '')}, sans-serif !important}'; document.head.prepend(s); return true; }; if (!add()) new MutationObserver((r, o) => { if (add()) o.disconnect(); }).observe(document, { childList: true, subtree: true }); })();` });

  /* JOURNEY_TZ=UTC, JOURNEY_LOCALE=en-US: CI's runner, here. The reporting
     currency defaults from the time zone (05-plans.js), so a journey that
     assumed Malaysia passed here and failed there. */
  if (process.env.JOURNEY_TZ) await S('Emulation.setTimezoneOverride', { timezoneId: process.env.JOURNEY_TZ });
  if (process.env.JOURNEY_LOCALE) await S('Emulation.setLocaleOverride', { locale: process.env.JOURNEY_LOCALE });

  tab.eval = async (expression) => {
    const r = await S('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description?.split('\n')[0] || r.exceptionDetails.text || 'evaluation threw');
    return r.result?.value;
  };
  tab.waitFor = async (expr, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      try { if (await tab.eval(`!!(${expr})`)) return true; } catch { /* the page is between documents */ }
      await sleep(120);
    }
    return false;
  };
  tab.expect = async (expr, why, ms = 15000) => { if (!await tab.waitFor(expr, ms)) throw new StepError(typeof why === 'function' ? await why() : why); };
  tab.where = () => tab.eval('location.pathname + location.search').catch(() => null);
  /* A fresh load of an address, done when the app has drawn it with the
     filed statements in. What stopped it is said in the reader's terms. */
  tab.goto = async (path, { data = true } = {}) => {
    await tab.eval('window.__journeyMark = 1').catch(() => {});
    const nav = await S('Page.navigate', { url: BASE + path });
    if (nav.errorText) throw new StepError(`${path} could not be loaded: ${nav.errorText}`);
    const ready = `!window.__journeyMark && document.readyState === 'complete' && typeof State !== 'undefined' && !!State.view${data ? " && typeof realPending !== 'undefined' && !realPending" : ''}`;
    if (!await tab.waitFor(ready, 30000)) {
      const why = await tab.eval(`typeof State === 'undefined' ? 'the app never started — the page is “' + document.title + '”' : (typeof realPending !== 'undefined' && realPending) ? 'the filed statements never finished loading' : 'the page never settled'`).catch(() => 'the page never loaded');
      throw new StepError(`${path}: ${why}`);
    }
    await sleep(250);
  };
  /* A real click at the control's centre, through the input pipeline, as a
     mouse gives it. A control that is covered, hidden or disabled is said to
     be, rather than clicked through with element.click(). */
  tab.click = async (find, what) => {
    const box = await tab.eval(`(() => { const n = (${find}); if (!n) return null;
      n.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r = n.getBoundingClientRect(); if (!r.width || !r.height) return { hidden: true };
      const x = r.left + r.width / 2, y = r.top + r.height / 2, top = document.elementFromPoint(x, y);
      const name = (e) => e ? (e.id ? '#' + e.id : e.tagName.toLowerCase() + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\\s+/).join('.') : '')) : 'nothing';
      return { x, y, disabled: !!n.disabled || n.getAttribute('aria-disabled') === 'true', covered: top && (n === top || n.contains(top)) ? null : name(top) }; })()`);
    if (!box) throw new StepError(`${what} is not on the page`);
    if (box.hidden) throw new StepError(`${what} is on the page but not visible`);
    if (box.disabled) throw new StepError(`${what} is disabled`);
    if (box.covered) throw new StepError(`${what} is covered by ${box.covered}`);
    await S('Input.dispatchMouseEvent', { type: 'mouseMoved', x: box.x, y: box.y });
    await S('Input.dispatchMouseEvent', { type: 'mousePressed', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await S('Input.dispatchMouseEvent', { type: 'mouseReleased', x: box.x, y: box.y, button: 'left', clickCount: 1 });
    await sleep(200);
  };
  tab.key = async (key) => {
    const map = { Enter: [13, '\r'], Tab: [9, ''], Escape: [27, ''], ArrowLeft: [37, ''], ArrowUp: [38, ''], ArrowRight: [39, ''], ArrowDown: [40, ''], Home: [36, ''], End: [35, ''] };
    const [code, text] = map[key] || [key.toUpperCase().charCodeAt(0), key];
    await S('Input.dispatchKeyEvent', { type: 'keyDown', key, code: key, windowsVirtualKeyCode: code, ...(text ? { text } : {}) });
    await S('Input.dispatchKeyEvent', { type: 'keyUp', key, code: key, windowsVirtualKeyCode: code });
    await sleep(150);
  };
  /* Typed as a reader types it: focus by a click, everything in the box
     selected, the new text inserted over it. A number box commits on Tab. */
  tab.fill = async (find, value, what, { commit = false } = {}) => {
    await tab.eval(`(window.__fillBox = ${find}, true)`).catch(() => null);
    await tab.click(find, what);
    const focusOf = () => tab.eval(`(() => { const b = window.__fillBox; return { focused: !!b && document.activeElement === b, connected: !!b && b.isConnected }; })()`).catch(() => null);
    let afterClick = await focusOf();
    /* A click that did not take, clicked again, as a reader would: on CI's
       runner the Rent box, still the page's and under the pointer, did not
       take focus from a click just after the Lab drew for a changed field
       (10 Oct 2026). A second miss is reported, with what was found. */
    if (afterClick && afterClick.connected && !afterClick.focused) {
      await sleep(400);
      await tab.eval(`(window.__fillBox = ${find}, true)`).catch(() => null);
      await tab.click(find, `${what} (again)`);
      afterClick = await focusOf();
    }
    await S('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2, commands: ['selectAll'] });
    await S('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
    await S('Input.insertText', { text: String(value) });
    await sleep(150);
    const got = await tab.eval(`(${find})?.value ?? null`).catch(() => null);
    /* Say why, when it fails: a box redrawn under the typing, or the typing
       gone to another element. */
    if (got !== null && got !== String(value)) {
      const why = await tab.eval(`(() => { const a = document.activeElement, b = window.__fillBox, now = ${find};
        const name = (e) => e ? e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + (typeof e.className === 'string' && e.className.trim() ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : '') : 'nothing';
        const r = now?.getBoundingClientRect(); const at = r ? document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) : null;
        return [b && !b.isConnected ? 'the box was drawn again (the one clicked is gone)' : 'the box clicked is still the page’s',
          'after the click it ${afterClick ? (afterClick.focused ? 'had' : 'did not have') : 'may have had'} focus${afterClick && !afterClick.connected ? ' and was already gone' : ''}',
          'focus is now on ' + name(a), 'at its centre now: ' + name(at), 'window ' + innerWidth + '×' + innerHeight].join('; '); })()`).catch(() => '');
      throw new StepError(`${what} holds “${got}” after typing “${value}”${why ? ` (${why})` : ''}`);
    }
    if (commit) await tab.key('Tab');
  };
  tab.text = (sel = 'main') => tab.eval(`(document.querySelector(${JSON.stringify(sel)})?.innerText || '')`);
  /* A choice from a select, as a reader makes it: the control focused, the
     option chosen, and the change it fires. A select's own popup is the
     platform's, not the page's, and is not drawn headless, so the choice is
     set on the control — one that is hidden, disabled or lacks the option
     is said to, as a click would. */
  tab.choose = async (find, value, what) => {
    const r = await tab.eval(`(() => { const s = (${find}); if (!s) return 'missing';
      s.scrollIntoView({ block: 'center', behavior: 'instant' });
      if (!s.getClientRects().length) return 'hidden'; if (s.disabled) return 'disabled';
      if (![...s.options].some(o => o.value === ${JSON.stringify(String(value))})) return 'no option ' + JSON.stringify([...s.options].map(o => o.value).slice(0, 12));
      s.focus(); s.value = ${JSON.stringify(String(value))};
      s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return 'ok'; })()`);
    if (r === 'missing') throw new StepError(`${what} is not on the page`);
    if (r !== 'ok') throw new StepError(`${what} is ${r === 'hidden' || r === 'disabled' ? r : `offered without “${value}” (${r})`}`);
    await sleep(200);
  };
  /* A file the page hands the reader (a Blob behind a download link), read
     back in the page rather than written to disk: every Blob the page makes
     a link to is kept from here on, and the browser downloads nothing. */
  tab.keepDownloads = async () => {
    await browser.send('Browser.setDownloadBehavior', { behavior: 'deny', browserContextId }).catch(() => {});
    await tab.eval(`(() => { if (window.__journeyBlobs) return true; window.__journeyBlobs = [];
      const make = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => { if (b instanceof Blob) window.__journeyBlobs.push(b); return make(b); }; return true; })()`);
  };
  tab.lastDownload = (since) => tab.eval(`(async () => { const b = (window.__journeyBlobs || [])[${since}]; return b ? await b.text() : null; })()`);
  tab.downloads = () => tab.eval(`(window.__journeyBlobs || []).length`);
  /* A file the page hands over, saved as the browser saves a download: into
     a folder of the journey's own (the backup journey, which reads it back
     from disk, sets it on a file input, and deletes the folder). */
  tab.downloadInto = (dir) => browser.send('Browser.setDownloadBehavior', { behavior: 'allow', downloadPath: dir, browserContextId, eventsEnabled: true });
  /* The clipboard, readable for this journey's own context (the optional ELS
     panel's copy is held to what the clipboard then holds). */
  tab.grantClipboard = () => browser.send('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(BASE).origin, browserContextId });
  /* A file chosen in a file input, as a reader picks it. */
  tab.chooseFile = async (find, file, what) => {
    await S('DOM.enable').catch(() => {});
    const r = await S('Runtime.evaluate', { expression: `(${find})` });
    if (!r.result?.objectId || r.result.subtype === 'null') throw new StepError(`${what} is not on the page`);
    await S('DOM.setFileInputFiles', { files: [file], objectId: r.result.objectId });
    await sleep(200);
  };
  tab.close = async () => {
    browser.listeners.delete(listener);
    await browser.send('Target.closeTarget', { targetId }).catch(() => {});
    await browser.send('Target.disposeBrowserContext', { browserContextId }).catch(() => {});
  };
  /* Storage the journey needs before its first real page: open the origin,
     write, and every later load reads it. Written once the page's filings
     are in, not before: when they land, the page rewrites the watchlists it
     holds (remapSavedIds — the sample list's AAPL becomes AAPL-SEC), and on
     a cold, just-deployed site they landed after this write, while the next
     page's HTML was still on its way and this one still alive. The sample
     list, Apple on it, replaced the journey's empty one: "✓ On your
     watchlist" on every run after a deployment, from 2 Oct 2026 (issue #1);
     reproduced here with us.json held 1.2s and pages 1.5s. */
  if (storage) {
    await tab.goto('/privacy');
    await tab.eval(`(() => { ${Object.entries(storage).map(([k, v]) => `localStorage.setItem(${JSON.stringify('vl.' + k)}, ${JSON.stringify(JSON.stringify(v))});`).join('')} return true; })()`);
  }
  tab.errors.length = 0;
  return tab;
}

/* ─── A JOURNEY ───────────────────────────────────────────────────────────── */
class Journey {
  constructor(id, name) { Object.assign(this, { id, name, status: 'PASS', failedStep: null, route: null, ms: 0, notes: [], steps: [] }); }
  degrade(why, route = null) { if (this.status === 'PASS') this.status = 'DEGRADED'; this.notes.push(why); if (!this.route && route) this.route = route; }
  fail(step, route, why) { this.status = 'FAIL'; this.failedStep = step; this.route = route; this.notes.unshift(why); }
  toJSON() {
    return { id: this.id, name: this.name, status: this.status, failedStep: this.failedStep, route: this.route, ms: this.ms,
      note: this.notes.length ? this.notes.join(' · ').slice(0, 600) : null,
      steps: this.steps.map(s => ({ name: s.name, ms: s.ms, status: s.status, ...(s.why ? { why: s.why.slice(0, 200) } : {}), ...(s.gated ? { gated: s.gated } : {}) })) };
  }
}

/* One step: done within STEP_LIMIT or failed, and over its budget is said.
   Returns { ok, out } or { ok: false, why, route } — step() stops the journey
   on a failure, trial() records it and lets the journey go on. */
async function timed(j, tab, name, budget, fn, { gated = null } = {}) {
  const t0 = Date.now();
  let timer;
  try {
    const out = await Promise.race([fn(), new Promise((_, rej) => { timer = setTimeout(() => rej(new StepError(`did not finish within ${STEP_LIMIT / 1000}s`)), STEP_LIMIT); })]);
    const ms = Date.now() - t0;
    j.steps.push({ name, ms, status: ms > budget ? 'SLOW' : 'OK', ...(gated ? { gated } : {}) });
    if (ms > budget) j.degrade(`“${name}” took ${fmtS(ms)}, over its ${fmtS(budget)} budget`, await tab.where());
    return { ok: true, out };
  } catch (e) {
    const ms = Date.now() - t0;
    const why = e instanceof StepError ? e.message : `the check itself broke: ${e.message}`;
    j.steps.push({ name, ms, status: 'FAIL', why });
    return { ok: false, why, route: await tab.where() };
  } finally { clearTimeout(timer); }
}
/* gated: the step passes by checking an honest refusal, and says why the
   tool refuses there (N1b) — recorded with the step, and marked "gated"
   wherever the result is shown, never as a plain OK. */
async function step(j, tab, name, budget, fn, opts) {
  const r = await timed(j, tab, name, budget, fn, opts);
  if (!r.ok) { j.fail(name, r.route, r.why); throw STOP; }
  return r.out;
}

const unexpectedErrors = (list) => list.filter(e => !expected(e));

/* A figure on the page by its label: the label as the only text of an
   element, and the first number beside it within three levels. The
   calculator shows the same quantity under the same name wherever it
   draws it, so a label is a steadier handle than a position. */
const FIGURE = `(labels) => { for (const label of labels) {
  const lab = [...document.querySelectorAll('main *')].find(n => n.childElementCount === 0 && n.textContent.trim() === label && n.getClientRects().length);
  if (!lab) continue;
  let box = lab.parentElement;
  for (let i = 0; i < 3 && box; i++, box = box.parentElement) {
    const v = [...box.querySelectorAll('.num, .stat-value')].find(x => x !== lab && /\\d/.test(x.textContent));
    if (v) return { label, value: v.textContent.trim() };
  }
} return null; }`;
/* That figure's text, by one label, or null. */
const figureValue = (tab, label) => tab.eval(`(${FIGURE})(${JSON.stringify([label])})`).then(f => f?.value ?? null);

/* ─── THE JOURNEYS ────────────────────────────────────────────────────────── */
const visible = (sel) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find(n => n.getClientRects().length && getComputedStyle(n).visibility !== 'hidden')`;
/* A property or scenario is named in the page (the calculator's name form,
   71-property-models.js), never by a native prompt: some in-app browsers
   suppress that, and the save is silently cancelled. The journey presses
   the button, types into the form's input and presses Save — and fails if a
   native dialog opened on the way, which the dialog handler above would
   otherwise have answered for it. */
async function saveByNameForm(tab, buttonJs, buttonWhat, name) {
  const before = tab.dialogs;
  await tab.click(buttonJs, buttonWhat);
  await tab.expect(`document.activeElement?.id === 'pm-name-input'`, `pressing ${buttonWhat} opened no name form with its input focused`, 4000);
  await tab.fill(`document.getElementById('pm-name-input')`, name, 'The name, in the page');
  await tab.click(`document.getElementById('pm-name-save')`, 'Save, in the name form');
  await sleep(300);
  if (tab.dialogs !== before) throw new StepError(`pressing ${buttonWhat} opened a native dialog; the name must be asked for in the page`);
}
const byText = (sel, re) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find(n => n.getClientRects().length && ${re}.test(n.textContent.trim()))`;

/* THE SCANNER EXAMPLE'S BARS (the replay journey; the 9 Oct audit, item
   4). What each replayed bar of generated series A must show: the rule's
   state, and each condition's state, sentence and two values (data-left,
   data-right; null where the condition cannot be read). Written out, so a
   change to the series or to the engine's arithmetic shows here as a
   difference; held by the self-test to the series' own definition, worked
   by the textbook formulas (replaySeriesA, below) — never to the engine
   that draws the page. Bar 66 is the one bar the rule holds on, bar 65 the
   one before it. */
export const REPLAY_BARS = Object.freeze({
  66: { state: 'MET', conds: [['MET', 'price 104.5000 crossed above EMA50 99.5909', 104.5, 99.5909], ['MET', 'volume 2200.00 above 1.5× 20-bar average volume 1590.00', 2200, 1590], ['MET', 'RSI14 68.85 between 50.00 and 70.00', 68.85, null]] },
  65: { state: 'NOT_MET', conds: [['NOT_MET', 'price 96.3000 did not cross above EMA50 99.3906', 96.3, 99.3906], ['NOT_MET', 'volume 1000.00 not above 1.5× 20-bar average volume 1500.00', 1000, 1500], ['NOT_MET', 'RSI14 29.77 outside 50.00 and 70.00', 29.77, null]] },
  60: { state: 'NOT_MET', conds: [['NOT_MET', 'price 101.0938 did not cross above EMA50 99.9474', 101.0938, 99.9474], ['NOT_MET', 'volume 1000.00 not above 1.5× 20-bar average volume 1500.00', 1000, 1500], ['MET', 'RSI14 63.70 between 50.00 and 70.00', 63.70, null]] },
  20: { state: 'NOT_MET', conds: [['UNAVAILABLE', 'EMA50 needs 51 bars; 20 held', null, null], ['NOT_MET', 'volume 1000.00 not above 1.5× 20-bar average volume 1500.00', 1000, 1500], ['MET', 'RSI14 54.41 between 50.00 and 70.00', 54.41, null]] },
  14: { state: 'UNAVAILABLE', conds: [['UNAVAILABLE', 'EMA50 needs 51 bars; 14 held', null, null], ['UNAVAILABLE', '1.5× 20-bar average volume needs 20 bars; 14 held', null, null], ['UNAVAILABLE', 'RSI14 needs 15 bars; 14 held', null, null]] },
});
/* Series A by its definition (scanFixture, 24-market-engine.js): sixty
   closes of 100 + 1.5 sin(i/3) on 1,000 shares, five of 97.5 − 0.3i on
   1,000, then 104.5 on 2,200. Its 50-bar EMA seeded with the mean of the
   first fifty closes, Wilder's 14-bar RSI, and the 20-bar mean volume
   that includes the bar — each by the textbook, here, from nothing of
   the app's. Returns what each bar of REPLAY_BARS must read. */
export function replaySeriesA(bar) {
  const closes = [], vols = [];
  for (let i = 0; i < 60; i++) { closes.push(100 + Math.sin(i / 3) * 1.5); vols.push(1000); }
  for (let i = 0; i < 5; i++) { closes.push(97.5 - i * 0.3); vols.push(1000); }
  closes.push(104.5); vols.push(2200);
  const ema = [];
  for (let i = 0, e = null; i < closes.length; i++) {
    if (i === 49) e = closes.slice(0, 50).reduce((a, b) => a + b, 0) / 50;
    else if (i > 49) e = closes[i] * (2 / 51) + e * (1 - 2 / 51);
    ema.push(e);
  }
  const rsi = new Array(closes.length).fill(null);
  let g = 0, l = 0;
  for (let i = 1; i <= 14; i++) { const d = closes[i] - closes[i - 1]; g += Math.max(d, 0) / 14; l += Math.max(-d, 0) / 14; }
  rsi[14] = 100 - 100 / (1 + g / l);
  for (let i = 15; i < closes.length; i++) { const d = closes[i] - closes[i - 1]; g = (g * 13 + Math.max(d, 0)) / 14; l = (l * 13 + Math.max(-d, 0)) / 14; rsi[i] = 100 - 100 / (1 + g / l); }
  const i = bar - 1, c = closes[i];
  const conds = [];
  if (bar < 51) conds.push(['UNAVAILABLE', `EMA50 needs 51 bars; ${bar} held`, null, null]);
  else { const up = c > ema[i] && closes[i - 1] <= ema[i - 1]; conds.push([up ? 'MET' : 'NOT_MET', `price ${c.toFixed(4)} ${up ? 'crossed above' : 'did not cross above'} EMA50 ${ema[i].toFixed(4)}`, c, ema[i]]); }
  if (bar < 20) conds.push(['UNAVAILABLE', `1.5× 20-bar average volume needs 20 bars; ${bar} held`, null, null]);
  else { const lim = 1.5 * vols.slice(i - 19, i + 1).reduce((a, b) => a + b, 0) / 20, over = vols[i] > lim; conds.push([over ? 'MET' : 'NOT_MET', `volume ${vols[i].toFixed(2)} ${over ? 'above' : 'not above'} 1.5× 20-bar average volume ${lim.toFixed(2)}`, vols[i], lim]); }
  if (bar < 15) conds.push(['UNAVAILABLE', `RSI14 needs 15 bars; ${bar} held`, null, null]);
  else { const r = rsi[i], inside = r >= 50 && r <= 70; conds.push([inside ? 'MET' : 'NOT_MET', `RSI14 ${r.toFixed(2)} ${inside ? 'between' : 'outside'} 50.00 and 70.00`, r, null]); }
  const states = conds.map(x => x[0]);
  return { state: states.includes('NOT_MET') ? 'NOT_MET' : states.every(s => s === 'MET') ? 'MET' : 'UNAVAILABLE', conds };
}

/* An investment case as the site saved one before versions were recorded:
   no stamp, no snapshot, no suggested marks (the research-case journey). */
const OLD_CASE = { id: 'th-journey-older', ticker: 'MSFT-SEC', oneLine: 'An older case, saved before versions were recorded.', quality: '', valCase: '',
  catalysts: [], risks: [], conds: [], horizon: '3–5 years', review: '2027-01-19', conf: 'Low', questions: [], created: '2026-09-01' };

const JOURNEYS = [
  {
    id: 'equities', name: 'Equities: search, filed statements, watchlist',
    /* The seeded sample list already holds Apple, so a fresh browser's
       company page reads "On your watchlist" and there is nothing to add.
       The journey starts from one empty list of the reader's own — the state
       of a reader who has cleared the samples. */
    storage: () => ({ watchlists: [{ id: 'wl-journey', name: 'Journey list', ids: [], added: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), schema: 2 }], wlActive: 'wl-journey' }),
    outcomes: ['Search for “apple”', 'Financials: the filed statements, and where a figure came from', 'Add to watchlist', 'The watchlist lists it'],
    async run(j, tab) {
      await step(j, tab, 'Open Equities Research', BUDGET.load, () => tab.goto('/research'));
      /* RESEARCH'S FRONT PAGE (the 5 Oct addendum's N7; D20): its Apple
         example is one press from Apple's filed revenue — Financials, the
         Revenue columns drawn from the filed statements — where it took
         the search, a result and the tab (three actions). Then back, for
         the search. */
      await step(j, tab, 'One press on the Apple example: its filed revenue chart', BUDGET.action + BUDGET.load, async () => {
        const ex = `document.querySelector('main a.rf-ex[data-example="AAPL"]')`;
        if (!await tab.eval(`!!(${ex})`)) throw new StepError('/research shows no Apple example to press');
        await tab.click(ex, 'The Apple example');
        await tab.expect(`State.view === 'research' && /^\\/company\\/aapl/.test(location.pathname) && !!BY_ID.get(State.ticker)?.c.real
          && /^Financials$/.test(document.querySelector('main [role=tab][aria-selected="true"]')?.textContent.trim() || '')`,
          async () => `the Apple example opened ${await tab.eval('location.pathname + location.search')} (${await tab.eval('State.view')}), not Apple’s filed Financials`);
        await tab.expect(`(() => { const s = [...document.querySelectorAll('main svg.chart')].find(x => x.getAttribute('aria-label') === 'Reported financials');
          const card = s?.closest('.card'); return !!s && s.querySelectorAll('path').length >= 10 && [...(card?.querySelectorAll('.legend .legend-item') || [])].some(n => n.textContent.trim() === 'Revenue'); })()`,
          async () => `Apple’s Financials tab draws no revenue chart (its charts: ${await tab.eval(`JSON.stringify([...document.querySelectorAll('main svg')].filter(s => s.getAttribute('aria-label')).map(s => [s.getAttribute('class'), s.getAttribute('aria-label').slice(0, 40), s.querySelectorAll('path').length]).slice(0, 6))`)})`, 6000);
        await tab.goto('/research');
      });
      await step(j, tab, 'Search for “apple”', BUDGET.action, async () => {
        await tab.click(visible('[data-open-search]'), 'The search button');
        await tab.expect(`document.activeElement?.id === 'searchInput'`, 'the search box did not open with the cursor in it', 3000);
        await tab.S('Input.insertText', { text: 'apple' });
        await tab.expect(`[...document.querySelectorAll('#searchResults button')].some(b => /Apple/i.test(b.textContent) && b.textContent.includes('AAPL'))`,
          async () => `no result for Apple — the box lists: ${(await tab.text('#searchResults')).slice(0, 160).replace(/\s+/g, ' ')}`, 6000);
      });
      await step(j, tab, 'Open Apple’s company page', BUDGET.action, async () => {
        await tab.click(`[...document.querySelectorAll('#searchResults button')].find(b => /Apple/i.test(b.textContent) && b.textContent.includes('AAPL'))`, 'The Apple result');
        await tab.expect(`State.view === 'research' && /Apple/i.test(document.querySelector('main h1')?.textContent || '')`,
          async () => `the result did not open Apple's company page (view ${await tab.eval('State.view')})`);
      });
      await step(j, tab, 'Financials: the filed statements, and where a figure came from', BUDGET.action, async () => {
        await tab.click(byText('main [role=tab]', '/^Financials$/'), 'The Financials tab');
        await tab.expect(`document.querySelectorAll('main .stmt-table td.cell-sourced').length > 20`, 'the Financials tab shows no statement table');
        const latest = `(() => { const row = [...document.querySelectorAll('main .stmt-table tbody tr')].find(r => /^(Revenue|Total income)/.test((r.querySelector('.pin')?.textContent || '').trim()));
          const cells = row ? [...row.querySelectorAll('td.cell-sourced')].filter(td => /\\d/.test(td.textContent)) : []; return cells[cells.length - 1] || null; })()`;
        await tab.click(latest, 'The latest revenue figure');
        await tab.expect(`document.querySelector('#drawer')?.dataset.open === '1'`, 'selecting a figure opened no source');
        /* The source a filed figure must name: SEC EDGAR and the filer's CIK.
           Its XBRL concept is expected too, but a figure without one is still
           sourced — that is a degradation, not a broken path. */
        const src = await tab.text('#drawer');
        if (!/SEC EDGAR/.test(src) || !/CIK \d{6,}/.test(src)) throw new StepError(`the figure's source does not name SEC EDGAR and the filer's CIK: ${src.slice(0, 200).replace(/\s+/g, ' ')}`);
        if (!/XBRL concept\s+(us-gaap:)?[A-Z][A-Za-z]{6,}/.test(src)) j.degrade('the revenue figure\'s source names no XBRL concept', await tab.where());
        await tab.key('Escape');
      });
      await step(j, tab, 'Add to watchlist', BUDGET.action, async () => {
        const btn = `(document.getElementById('co-watch') || ${byText('main button', '/^Add to watchlist$/')})`;
        const said = await tab.eval(`(${btn})?.textContent.trim() || null`);
        if (!said) throw new StepError('the company page offers no watchlist action');
        if (!/^Add to watchlist$/.test(said)) throw new StepError(`the company page reads “${said}”, not “Add to watchlist”, for a company on no list of the reader's`);
        await tab.click(btn, 'Add to watchlist');
        await tab.expect(`/On your watchlist/.test((${btn})?.textContent || '') || /Added to/.test(document.getElementById('toast')?.textContent || '')`,
          'pressing Add to watchlist changed nothing on the page');
      });
      await step(j, tab, 'The watchlist lists it', BUDGET.action, async () => {
        await tab.click(visible('a[href="/my/watchlists"]'), 'The Watchlists link');
        await tab.expect(`State.view === 'watchlists'`, 'the Watchlists link did not open the watchlists');
        /* The only list in this browser is the reader's own (seeded above),
           so Apple listed on the page is Apple on that list, with its date. */
        await tab.expect(`/\\bAAPL\\s+Apple Inc\\.[^\\n]*\\d{4}-\\d{2}-\\d{2}/.test(document.querySelector('main').innerText)`,
          'the watchlists page does not list Apple, with the day it was added, on the reader\'s list');
      });
    },
  },
  {
    id: 'screener', name: 'Equities screener: filter, results, company',
    outcomes: ['Filter: return on equity of at least 20'],
    async run(j, tab) {
      const count = `(() => { const h = [...document.querySelectorAll('main h3')].find(x => /companies match/.test(x.textContent)); const m = h && /(\\d+) of (\\d+) compan(?:y|ies) match/.exec(h.textContent); return m ? +m[1] : null; })()`;
      let before;
      await step(j, tab, 'Open the screener', BUDGET.load, async () => {
        await tab.goto('/discover/screener');
        await tab.expect(`${count} !== null`, 'the screener states no result count');
        before = await tab.eval(count);
      });
      /* 9 Oct audit #8: a template that needs a price is off for the
         SEC-filed companies, which carry none, and says so where it
         stands — with the way to run it on the illustrative set. */
      await step(j, tab, 'Templates: a price-based one says why it is off for filed companies', BUDGET.action, async () => {
        const det = `[...document.querySelectorAll('main details')].find(d => d.querySelector('.scr-tpl-list'))`;
        if (!(await tab.eval(`!!(${det})`))) throw new StepError('the screener offers no templates (no list to start from)');
        await tab.click(`(${det}).querySelector('summary')`, 'Start from a template');
        await tab.expect(`(${det}).open`, 'pressing "Start from a template" did not open the templates');
        const off = `document.querySelector('main [data-template="div-cover"][data-off]')`;
        await tab.expect(`!!(${off}) && (${off}).getClientRects().length > 0`,
          async () => `Dividend cash coverage, which filters the dividend yield, is not shown off for the filed companies (${await tab.eval(`document.querySelector('main [data-template="div-cover"]')?.outerHTML.slice(0, 120) || 'not drawn'`)})`);
        const why = await tab.eval(`(${off}).querySelector('.scr-tpl-why')?.textContent.trim() || null`);
        if (why !== 'Needs a price; filed companies carry none — available on the illustrative set') throw new StepError(`Dividend cash coverage is off with ${JSON.stringify(why)} as its reason`);
        if (!(await tab.eval(`!!(${off}).querySelector('.scr-tpl-run')`))) throw new StepError('Dividend cash coverage, off, offers no way to run it on the illustrative set');
        const still = await tab.eval(count);
        if (still !== before) throw new StepError(`opening the templates changed the result count from ${before} to ${still}`);
        await tab.click(`(${det}).querySelector('summary')`, 'Start from a template (close)');
      });
      await step(j, tab, 'Filter: return on equity of at least 20', BUDGET.action, async () => {
        await tab.fill(`document.getElementById('crit-roe-min')`, '20', 'The return-on-equity minimum', { commit: true });
        await tab.expect(`(${count}) !== null && (${count}) !== ${before}`, async () => `the result count stayed at ${before} after the filter was set`);
        const after = await tab.eval(count);
        if (!(after < before)) throw new StepError(`a minimum raised the count from ${before} to ${after}`);
        if (after === 0) throw new StepError('the filter left no company to open');
        /* A lower count is not yet the filter the reader set: a screen that
           kept the companies BELOW the minimum lowers the count too. Every
           company listed must meet it — each one's return on equity as the
           screener itself reads it for the test (critValue), against the
           minimum the screen now holds, which must be the 20 typed. */
        const off = await tab.eval(`(() => {
          const sc = State.screen, min = sc?.crit?.roe?.min;
          if (min !== 20) return 'the screen holds a return-on-equity minimum of ' + JSON.stringify(min ?? null) + ', not the 20 typed';
          const all = [...new Set(BY_ID.values())];
          const tks = [...document.querySelectorAll('main table.dt tbody .tickerbtn .tk')].map(n => n.childNodes[0]?.textContent?.trim()).filter(Boolean);
          if (!tks.length) return 'the results list no company';
          const bad = tks.map(tk => { const row = all.find(r => r?.c?.tk === tk); const v = row ? critValue(row, 'roe', sc) : null;
            return isNum(v) && v >= min ? null : tk + ' (' + (isNum(v) ? v.toFixed(1) : 'none') + ')'; }).filter(Boolean);
          return bad.length ? bad.length + ' of the ' + tks.length + ' companies listed do not meet it: ' + bad.slice(0, 4).join(', ') : null; })()`);
        if (off) throw new StepError(`the filter is return on equity of at least 20, and ${off}`);
      });
      await step(j, tab, 'Open a result', BUDGET.action, async () => {
        const first = `document.querySelector('main table.dt tbody .tickerbtn')`;
        const tk = await tab.eval(`(${first})?.querySelector('.tk')?.childNodes[0]?.textContent?.trim() || null`);
        if (!tk) throw new StepError('the results list no company');
        await tab.click(first, `The first result (${tk})`);
        await tab.expect(`State.view === 'research' && (document.querySelector('main')?.innerText || '').includes(${JSON.stringify(tk)})`,
          async () => `opening ${tk} did not open its company page (view ${await tab.eval('State.view')})`);
      });
    },
  },
  {
    /* PLAN ITEM 2.5 (audit A #2). Two filed companies — Apple and
       Microsoft, from their SEC filings, the same on every site — compared,
       the comparison saved, found in the workspace and reopened. A fresh
       browser's selection is the sample pair of Malaysian banks
       (illustrative figures), so the journey starts from an empty one; and
       it empties the page's selection again before reopening, so the two
       columns can only have come back from the saved comparison. Nothing
       but this browser's own storage is written. */
    id: 'compare', name: 'Equities compare: two filed companies, saved and reopened',
    storage: () => ({ compare: [] }),
    /* EQUITIES COMPARABILITY (the 12 and 13 Oct 2026 audits, #5/#6):
       Apple's latest fiscal year is FY2025 and Microsoft's FY2026, so the
       two open on FY2025, the year both hold, under its label; the switch
       to "Each company’s latest" puts FY2026 in Microsoft's column and the
       year beside every figure. */
    outcomes: ['Add AAPL and MSFT: a column each, from their SEC filings', 'They open on the fiscal year both hold, FY2025',
      'Each company’s latest: every figure names its year', 'Save this comparison', 'The workspace lists it', 'Open restores both columns'],
    async run(j, tab) {
      /* The comparison table's company columns, by ticker, and whether each
         says it is filed (dataChip: .filed-mark), not illustrative. */
      const COLS = `[...document.querySelectorAll('main table.dt-pagesticky thead th')].slice(1).map(th => ({ tk: (th.childNodes[0]?.textContent || '').trim(), filed: !!th.querySelector('.filed-mark') }))`;
      const cols = () => tab.eval(COLS);
      const both = async (why) => {
        const c = await cols();
        if (c.map(x => x.tk).join() !== 'AAPL,MSFT') throw new StepError(`${why}: the table's columns are ${c.length ? c.map(x => x.tk).join(', ') : 'none'}, not AAPL and MSFT`);
        const not = c.filter(x => !x.filed).map(x => x.tk);
        if (not.length) throw new StepError(`${why}: ${not.join(' and ')} ${not.length === 1 ? 'is' : 'are'} not marked as filed`);
        /* Figures in both columns, from their statements: the revenue of the
           year compared, the row every operating business fills. */
        const rev = await tab.eval(`(() => { const tr = [...document.querySelectorAll('main table.dt-pagesticky tbody tr')].find(r => /^Revenue, (latest year|FY\\d{4})$/.test(r.querySelector('td.pin')?.textContent.trim() || ''));
          return tr ? [...tr.querySelectorAll('td')].slice(1).map(td => td.textContent.trim()) : null; })()`);
        if (!rev || rev.length !== 2 || !rev.every(v => /\d/.test(v))) throw new StepError(`${why}: the revenue row reads ${rev ? rev.map(v => `“${v || 'empty'}”`).join(' and ') : 'nowhere'}, not a figure for each`);
      };
      /* The year each column reads, and the year beside each figure: the
         switch pressed, the address, the reporting period row, the revenue
         row's name, and per period row the tag in each column (the price,
         the business, the basis and the model pack name no year). */
      const YEARS = `(() => { const rows = [...document.querySelectorAll('main table.dt-pagesticky tbody tr')].filter(tr => tr.cells.length === 3);
        const timeless = ['Price', 'Market capitalisation', 'Business model', 'Reporting period', 'Accounting basis', 'Model pack'];
        const period = rows.find(tr => tr.cells[0].textContent.trim() === 'Reporting period');
        return { pressed: [...document.querySelectorAll('main .cmp-years button[aria-pressed="true"]')].map(b => b.textContent.trim()),
          years: new URLSearchParams(location.search).get('years'),
          period: period ? [...period.cells].slice(1).map(td => (td.textContent.trim().match(/^FY\\d{4}/) || [''])[0]) : null,
          rev: (rows.find(tr => /^Revenue, /.test(tr.cells[0].textContent.trim()))?.cells[0].textContent.trim()) || null,
          periodRows: rows.filter(tr => !timeless.includes(tr.cells[0].textContent.trim())).length,
          tags: rows.filter(tr => !timeless.includes(tr.cells[0].textContent.trim())).map(tr => [...tr.cells].slice(1).map(td => td.querySelector('.cmp-fy')?.textContent || '').join('/')),
          timelessTags: rows.filter(tr => timeless.includes(tr.cells[0].textContent.trim())).reduce((n, tr) => n + tr.querySelectorAll('.cmp-fy').length, 0) }; })()`;
      const chip = (tk) => `document.getElementById('cmp-chip-${tk}-SEC')`;
      await step(j, tab, 'Open Compare', BUDGET.load, async () => {
        await tab.goto('/compare');
        await tab.expect(`State.view === 'compare'`, async () => `/compare opened ${await tab.eval('State.view')}, not the comparison`);
        await tab.expect(`!!(${chip('AAPL')}) && !!(${chip('MSFT')})`, 'the selection offers no chip for Apple or Microsoft as filed companies (AAPL-SEC, MSFT-SEC)');
        const held = await tab.eval('State.compare.length');
        if (held) throw new StepError(`the page holds ${held} compan${held === 1 ? 'y' : 'ies'} from this browser before any was chosen`);
      });
      await step(j, tab, 'Add AAPL and MSFT: a column each, from their SEC filings', BUDGET.action * 2, async () => {
        for (const tk of ['AAPL', 'MSFT']) {
          await tab.click(chip(tk), `The ${tk} chip`);
          await tab.expect(`(${chip(tk)})?.getAttribute('aria-pressed') === 'true'`, `pressing ${tk} did not add it to the comparison`, 4000);
        }
        await tab.expect(`${COLS}.map(x => x.tk).join() === 'AAPL,MSFT'`, 'the table did not gain a column each for AAPL and MSFT', 6000);
        await both('Added');
      });
      await step(j, tab, 'They open on the fiscal year both hold, FY2025', BUDGET.action, async () => {
        const y = await tab.eval(YEARS);
        if (y.pressed.join() !== 'Same fiscal year (FY2025)') throw new StepError(`the fiscal-year switch has ${y.pressed.length ? `“${y.pressed.join('”, “')}”` : 'nothing'} pressed, not “Same fiscal year (FY2025)”`);
        if (y.years) throw new StepError(`the address says years=${y.years} before any switch was pressed`);
        if ((y.period || []).join() !== 'FY2025,FY2025') throw new StepError(`the reporting periods read ${(y.period || []).join(' and ') || 'nothing'}, not FY2025 for both`);
        if (y.rev !== 'Revenue, FY2025') throw new StepError(`the revenue row is “${y.rev}”, not named for FY2025`);
        const tagged = y.tags.filter(t => t !== '/').length + y.timelessTags;
        if (tagged) throw new StepError(`${tagged} rows tag a year beside their figures, where both columns read FY2025`);
      });
      await step(j, tab, 'Each company’s latest: every figure names its year', BUDGET.action * 2, async () => {
        await tab.click(`document.getElementById('cmp-years-latest')`, '“Each company’s latest”');
        await tab.expect(`new URLSearchParams(location.search).get('years') === 'latest' && document.getElementById('cmp-years-latest')?.getAttribute('aria-pressed') === 'true'`,
          async () => `pressing “Each company’s latest” left the address at ${await tab.eval('location.search') || 'nothing'} and the switch ${await tab.eval(`document.getElementById('cmp-years-latest')?.getAttribute('aria-pressed')`)}`, 4000);
        const y = await tab.eval(YEARS);
        if ((y.period || []).join() !== 'FY2025,FY2026') throw new StepError(`the reporting periods read ${(y.period || []).join(' and ') || 'nothing'}, not FY2025 for AAPL and FY2026 for MSFT`);
        if (y.rev !== 'Revenue, latest year') throw new StepError(`the revenue row is “${y.rev}”, not the latest year's`);
        const off = y.tags.filter(t => t !== 'FY2025/FY2026');
        if (!y.periodRows || off.length) throw new StepError(`${off.length} of ${y.periodRows} figure rows do not name FY2025 in AAPL's column and FY2026 in MSFT's (e.g. “${off[0]}”)`);
        if (y.timelessTags) throw new StepError(`${y.timelessTags} figures that belong to no year (the price, the business, the basis) carry one`);
        await both('Each company’s latest');
        /* Back, so the comparison saved below is the one a first visit opens on. */
        await tab.click(`document.getElementById('cmp-years-common')`, '“Same fiscal year (FY2025)”');
        await tab.expect(`!new URLSearchParams(location.search).has('years') && document.getElementById('cmp-years-common')?.getAttribute('aria-pressed') === 'true'`, 'pressing “Same fiscal year (FY2025)” did not return to it', 4000);
      });
      const name = `Journey check AAPL vs MSFT ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      tab.prompt = name;
      await step(j, tab, 'Save this comparison', BUDGET.action, async () => {
        const before = tab.dialogs;
        await tab.click(byText('main button', '/^Save this comparison$/'), 'Save this comparison');
        await tab.expect(`/^Saved /.test(document.getElementById('toast')?.textContent || '')`, 'pressing Save said nothing was saved', 4000);
        if (tab.dialogs === before) throw new StepError('Save asked for no name, so the saved comparison cannot be told from any other');
        const said = await tab.eval(`document.getElementById('toast')?.textContent || ''`);
        if (!said.includes(name)) throw new StepError(`the page says “${said}”, not that “${name}” was saved`);
      });
      await step(j, tab, 'Clear the page’s selection', BUDGET.action * 2, async () => {
        for (const tk of ['AAPL', 'MSFT']) {
          await tab.click(chip(tk), `The ${tk} chip`);
          await tab.expect(`(${chip(tk)})?.getAttribute('aria-pressed') === 'false'`, `pressing ${tk} again did not take it out`, 4000);
        }
        await tab.expect(`!document.querySelector('main table.dt-pagesticky') && /Select at least one company/.test(document.querySelector('main')?.innerText || '')`, 'with both taken out, the page still shows a comparison', 4000);
      });
      await step(j, tab, 'The workspace lists it', BUDGET.load, async () => {
        /* The comparison's own Workspace link goes with its table; the
           sidebar's link to the saved work stays. */
        await tab.click(visible('a[href="/my/workspace"]'), 'The link to the saved work');
        await tab.expect(`State.view === 'workspace'`, 'the Workspace link did not open the workspace');
        /* Listed by its name, as a comparison of two companies; which two,
           Open shows (the next step). */
        await tab.expect(`[...document.querySelectorAll('main .ws-row')].some(r => r.querySelector('.ws-name strong')?.textContent === ${JSON.stringify(name)} && /^Comparison$/.test(r.querySelector('.ws-name .chip')?.textContent.trim() || '') && /^2 companies\\b/.test(r.querySelector('.ws-name .metaline')?.textContent.trim() || ''))`,
          async () => `the workspace does not list “${name}” as a comparison of 2 companies — it lists: ${(await tab.eval(`[...document.querySelectorAll('main .ws-row:not(.ws-head) .ws-name')].map(n => n.innerText.replace(/\\s+/g, ' ').trim()).join(' | ')`)).slice(0, 200) || 'nothing'}`);
      });
      await step(j, tab, 'Open restores both columns', BUDGET.load, async () => {
        await tab.click(`[...document.querySelectorAll('main button.ws-open')].find(b => b.getAttribute('aria-label') === ${JSON.stringify(`Open ${name}`)})`, `Open ${name}`);
        await tab.expect(`State.view === 'compare' && new URLSearchParams(location.search).has('saved')`, async () => `Open went to ${await tab.where()}, not to the saved comparison`);
        await tab.expect(`${COLS}.length === 2`, 'the reopened comparison shows no columns', 8000);
        await both('Reopened');
        const head = await tab.text();
        if (!head.includes(`Saved comparison — ${name}`)) throw new StepError('the reopened page does not say which saved comparison it is');
      });
    },
  },
  /* THE SAME WORK ON A PHONE (QT-D25-01, the Day 25 brief, 7 Nov 2026).
     A reader at 390×844 — the calculator one section at a time, its index
     and the action bar at the foot — types a price, a rent and a deposit,
     saves from the bar, finds the property in My properties, reopens it and
     finds its figures as typed, its scenario column A from them and its
     version carried. Emulation, not a phone: the owner's own device check is
     the handoff's PHONE-DEVICE-CHECK.md, and this journey never claims it. */
  {
    id: 'property-phone', name: 'Property on a phone: enter, save, reopen', phone: true,
    outcomes: ['On a phone, enter a price, a rent and a deposit, one section at a time', 'Save it from the action bar', 'It is listed with the saved properties', 'Reopen it: the figures as typed, not a sample'],
    async run(j, tab) {
      const fig = (labels) => tab.eval(`(${FIGURE})(${JSON.stringify(labels)})`);
      const input = (re) => `(() => { const l = [...document.querySelectorAll('main label[for]')].find(x => ${re}.test(x.textContent.trim())); return l ? document.getElementById(l.htmlFor) : null; })()`;
      const section = async (id, label) => {
        await tab.click(`document.querySelector('.pc-index-link[data-sec="${id}"]')`, `The section index's "${label}"`);
        await tab.expect(`document.querySelector('.pc-index-link[data-sec="${id}"]')?.classList.contains('is-on') && !!(${input('/./')})`, `the index's "${label}" did not open that section`, 4000);
      };
      const set = async (re, v, what) => { await tab.fill(input(re), v, what, { commit: true }); await sleep(250); };
      await step(j, tab, 'Open the property calculator on a phone', BUDGET.load, async () => {
        await tab.goto('/property/calculator?view=full');
        const w = await tab.eval('JSON.stringify({ w: innerWidth, index: !!document.querySelector(".pc-index-link"), bar: !!document.getElementById("ls-act-save"), wide: document.documentElement.scrollWidth > innerWidth })');
        const r = JSON.parse(w);
        if (r.w !== 390 || !r.index || !r.bar) throw new StepError(`not the phone layout: ${w}`);
        if (r.wide) throw new StepError('the page scrolls sideways at 390px');
      });
      let first;
      await step(j, tab, 'On a phone, enter a price, a rent and a deposit, one section at a time', BUDGET.action * 4, async () => {
        await section('acquisition', 'Acquisition');
        await set('/^Purchase price/', '600000', 'The purchase price');
        await section('rental', 'Rental & expenses');
        await set('/^Expected monthly rent/', '3000', 'The monthly rent');
        await section('financing', 'Financing');
        await set('/^Deposit \\(%\\)/', '30', 'The deposit, which sets the loan');
        first = { price: await tab.eval('State.deal.price'), rent: await tab.eval('State.deal.rent'), deposit: await tab.eval('State.deal.deposit ?? State.deal.depositPct ?? null') };
        if (first.price !== 600000 || first.rent !== 3000) throw new StepError(`the deal holds ${JSON.stringify(first)}, not the price 600000 and rent 3000 typed`);
        /* Decide, by the index: the yield from what was typed, on the screen. */
        await tab.click(`document.querySelector('.pc-index-link[data-sec="report"]')`, 'The section index’s "Decide"');
        await tab.expect(`!!(${FIGURE})(['Gross yield', 'Net yield'])`, 'the Decide section shows no yield', 4000);
      });
      const name = `Phone journey ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      await step(j, tab, 'Save it from the action bar', BUDGET.action * 2, async () => {
        const bar = await tab.eval(`(() => { const b = document.getElementById('ls-act-save'); if (!b) return null; const r = b.getBoundingClientRect(); return { h: r.height, w: r.width, bottom: r.bottom, vh: innerHeight, words: b.textContent.trim() }; })()`);
        if (!bar || bar.h < 43.5 || bar.w < 43.5 || bar.bottom > bar.vh + 1) throw new StepError(`the bar's Save is ${JSON.stringify(bar)}, not a 44px target on the screen`);
        await saveByNameForm(tab, `document.getElementById('ls-act-save')`, 'Save this, in the action bar', name);
        await tab.expect(`/Saved/.test(document.getElementById('toast')?.textContent || '') || /Saved/.test(document.getElementById('pm-status')?.textContent || '')`, 'pressing Save this said nothing was saved', 4000);
        const stored = await tab.eval(`pmAll().some(r => r.name === ${JSON.stringify(name)})`);
        if (!stored) throw new StepError('the property is not among those saved in this browser');
      });
      await step(j, tab, 'It is listed with the saved properties', BUDGET.load, async () => {
        await tab.goto('/property/models');
        await tab.expect(`(document.querySelector('main')?.innerText || '').includes(${JSON.stringify(name)})`, `the saved property “${name}” is not listed on My properties`);
        if (await tab.eval('document.documentElement.scrollWidth > innerWidth')) throw new StepError('My properties scrolls sideways at 390px');
        /* A page wider than the phone makes the phone zoom out: the two
           widths above then agree, at the wider figure, and every tap lands
           somewhere else (16 Nov 2026: a hidden label of the progress track
           stood outside its scroller once a step was done). */
        const vw = await tab.eval('innerWidth');
        if (vw !== 390) throw new StepError(`My properties is laid out ${vw}px wide on a 390px phone: something stands outside the screen`);
      });
      await step(j, tab, 'Reopen it: the figures as typed, not a sample', BUDGET.load * 2 + BUDGET.action, async () => {
        const id = await tab.eval(`pmAll().find(r => r.name === ${JSON.stringify(name)})?.id || null`);
        if (!id) throw new StepError('the saved property has no id');
        const open = `[...document.querySelectorAll('main a, main button')].find(n => n.getClientRects().length && /^Open\\b/.test(n.textContent.trim()) && (n.closest('article, li, tr, .ws-row, .pm-card, .card')?.textContent || '').includes(${JSON.stringify(name)}))`;
        await tab.click(open, 'The saved property’s Open');
        await tab.expect(`location.pathname === '/property/calculator' && State.deal.price === 600000 && State.deal.rent === 3000`,
          async () => `Open went to ${await tab.eval('location.pathname')} holding ${await tab.eval('JSON.stringify({ price: State.deal.price, rent: State.deal.rent })')}, not the calculator with price 600000 and rent 3000`);
        await tab.goto(`/property?model=${id}`);
        await tab.expect(`State.view === 'propertyLab'`, async () => `the saved property's address opened ${await tab.eval('State.view')}, not the Scenario Lab`);
        await tab.expect(`(document.getElementById('lab-status')?.textContent || '').includes(${JSON.stringify(name)})`, 'the Lab does not name the saved property');
        const got = JSON.parse(await tab.eval(`(() => { const rec = pmFind(${JSON.stringify(id)}), lab = LAB['m:' + rec?.id];
          const a = lab?.cols.find(x => x.key === 'A'); const i = pmSavedInputs(rec);
          return JSON.stringify({ base: { price: i.price, rent: i.rent }, a: a ? { price: a.work.price, rent: a.work.rent } : null, modelVersion: rec?.modelVersion === MODEL_VERSION, sample: (document.getElementById('lab-status')?.textContent || '').includes('Sample deal'), wide: document.documentElement.scrollWidth > innerWidth }); })()`));
        if (got.base.price !== 600000 || got.base.rent !== 3000 || got.a?.price !== 600000 || got.a?.rent !== 3000) throw new StepError(`the property came back as ${JSON.stringify(got.base)}, column A ${JSON.stringify(got.a)}, not price 600000 and rent 3000`);
        if (got.sample) throw new StepError('the Lab calls the saved property a sample');
        if (!got.modelVersion) throw new StepError('the saved property does not carry the model version it was saved under');
        if (got.wide) throw new StepError('the Lab scrolls sideways at 390px on the saved property');
      });
    },
  },
  {
    id: 'property', name: 'Property: calculate, change, save',
    outcomes: ['Enter a price, a rent and a loan', 'Change the rent: the cash flow and the yield move', 'Change the loan: the cash required moves',
      'Save the property', 'It is listed with the saved properties', 'Proposal hides the sale’s costs, proceeds and profit until unlocked'],
    async run(j, tab) {
      const fig = (labels) => tab.eval(`(${FIGURE})(${JSON.stringify(labels)})`);
      const read = async () => ({
        monthly: await fig(['Monthly position', 'Monthly cash flow']),
        cash: await fig(['Cash required (with a 3-month reserve)', 'Cash required', 'Cash to complete']),
        yield: await fig(['Gross yield', 'Net yield']),
      });
      /* A calculator input by its label, so a regrouped page is still typed
         into by the name a reader reads. */
      const input = (re) => `(() => { const l = [...document.querySelectorAll('main label[for]')].find(x => ${re}.test(x.textContent.trim())); return l ? document.getElementById(l.htmlFor) : null; })()`;
      const set = async (re, v, what) => { await tab.fill(input(re), v, what, { commit: true }); await sleep(250); };
      /* The figures once the named ones have moved from `prev`, or as they
         stand after 4s — the page redraws a moment after a change commits. */
      const moved = async (prev, keys) => {
        const t0 = Date.now();
        let now;
        do { now = await read(); if (keys.every(k => now[k]?.value !== prev[k]?.value)) break; await sleep(150); } while (Date.now() - t0 < 4000);
        return now;
      };
      /* The gross yield is the annual rent over the price, so the figure the
         page shows can be held to what was typed, not only to being there. */
      const grossIs = (fig, rent, price) => fig?.label !== 'Gross yield' || fig.value === `${(rent * 12 / price * 100).toFixed(2)}%`;
      let first;
      /* The full model (QT-003): its gross yield is held to the price and
         the rent typed, and the Quick model shows the net yield only — the
         quick journey, below, works the Quick model. */
      await step(j, tab, 'Open the property calculator', BUDGET.load, () => tab.goto('/property/calculator?view=full'));
      await step(j, tab, 'Enter a price, a rent and a loan', BUDGET.action * 3, async () => {
        await set('/^Purchase price/', '600000', 'The purchase price');
        await set('/^Expected monthly rent/', '2600', 'The monthly rent');
        await set('/^Deposit \\(%\\)/', '10', 'The deposit, which sets the loan');
        first = await read();
        const missing = Object.entries(first).filter(([, v]) => !v).map(([k]) => ({ monthly: 'the monthly cash flow', cash: 'the cash required', yield: 'the yield' }[k]));
        if (missing.length) throw new StepError(`the calculator shows no ${missing.join(', no ')}`);
        if (!grossIs(first.yield, 2600, 600000)) throw new StepError(`the gross yield reads ${first.yield.value} for RM2,600 a month on RM600,000, not 5.20%`);
      });
      await step(j, tab, 'Change the rent: the cash flow and the yield move', BUDGET.action, async () => {
        await set('/^Expected monthly rent/', '3000', 'The monthly rent');
        const now = await moved(first, ['monthly', 'yield']);
        if (now.monthly?.value === first.monthly.value) throw new StepError(`the monthly cash flow stayed ${first.monthly.value} when the rent rose`);
        if (now.yield?.value === first.yield.value) throw new StepError(`the yield stayed ${first.yield.value} when the rent rose`);
        if (!grossIs(now.yield, 3000, 600000)) throw new StepError(`the gross yield reads ${now.yield.value} for RM3,000 a month on RM600,000, not 6.00%`);
        first = now;
      });
      await step(j, tab, 'Change the loan: the cash required moves', BUDGET.action, async () => {
        await set('/^Deposit \\(%\\)/', '30', 'The deposit, which sets the loan');
        const now = await moved(first, ['cash', 'monthly']);
        if (now.cash?.value === first.cash.value) throw new StepError(`the cash required stayed ${first.cash.value} when the deposit went from 10% to 30%`);
        if (now.monthly?.value === first.monthly.value) throw new StepError(`the monthly cash flow stayed ${first.monthly.value} when the loan shrank`);
      });
      /* THE OPTIONAL ELS BRIEF (the owner's Day 18 instructions, 31 Oct 2026):
         opened, the requirements typed, copied; what the clipboard holds is
         what the panel shows, which names no figure of the deal typed above
         and calls the sample's renovation "Not set"; and the deal is as it
         was — modelling, saving and the reports needed none of it. Not an
         outcome step: the journey's declared outcomes are the tool's own. */
      /* (QT-D19-02, the Day 22 brief) The step's name says where the link
         goes and that the roles are stated, so /status shows what it checked. */
      await step(j, tab, 'The optional ELS panel: open it, the roles stated, copy the brief, the clipboard matches the panel, the link opens the ELS enquiry page (els.alumax.pro/contact) and the deal is unchanged', BUDGET.action * 3, async () => {
        let deal = await tab.eval('JSON.stringify(State.deal)');
        await tab.click(`document.getElementById('els-plan-sum')`, 'Need design or renovation planning?');
        await tab.expect(`document.getElementById('els-plan')?.open && !!document.getElementById('els-brief')?.checkVisibility()`, 'pressing "Need design or renovation planning?" did not open the panel');
        await tab.eval(`(() => { const r = document.getElementById('els-requirements'); r.value = 'A new kitchen and two bathrooms'; r.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
        let shown = await tab.eval(`document.getElementById('els-brief').value`);
        if (!shown.includes('Your requirements: A new kitchen and two bathrooms')) throw new StepError(`the brief does not carry the requirements typed: ${JSON.stringify(shown.slice(0, 200))}`);
        if (!shown.includes("Renovation allowance: Not set: the calculator's sample figure is not a budget")) throw new StepError(`the sample's renovation is not "Not set": ${JSON.stringify(shown.slice(0, 300))}`);
        const leak = shown.match(/RM|\d{3}|600|3,?000|2,?600/);
        if (leak) throw new StepError(`the brief carries a figure (${leak[0]}) though only an entered renovation may: ${JSON.stringify(shown.slice(0, 300))}`);
        await tab.expect("document.getElementById('els-copy').disabled && document.getElementById('els-copy-consent').disabled", 'the sample could be copied');
        if (await tab.eval('JSON.stringify(State.deal)') !== deal) throw new StepError('reviewing the brief changed the deal');
        await set('/^Renovation and furnishing/', '27500', 'Your renovation allowance');
        await tab.expect("!document.getElementById('els-copy-consent').disabled", 'the entered allowance did not enable review');
        deal = await tab.eval('JSON.stringify(State.deal)');
        await tab.click("document.getElementById('els-copy-consent')", 'Approve one copy');
        await tab.eval("(() => { const r = document.getElementById('els-requirements'); r.value += ' with storage'; r.dispatchEvent(new Event('input', { bubbles: true })); })()");
        await tab.expect("document.getElementById('els-copy').disabled && !document.getElementById('els-copy-consent').checked", 'editing did not clear approval');
        shown = await tab.eval("document.getElementById('els-brief').value");
        if (!shown.includes('with storage') || !shown.includes('27,500')) throw new StepError('the revised brief is stale');
        await tab.click("document.getElementById('els-copy-consent')", 'Approve the revised brief');
        await tab.grantClipboard();
        await tab.click(`document.getElementById('els-copy')`, 'Copy my property brief');
        await tab.expect("document.getElementById('els-copy').disabled && !document.getElementById('els-copy-consent').checked", 'approval was reusable');
        /* The owner's Day 19 wording (QT-D19-02, 1 Nov 2026). */
        await tab.expect(`document.getElementById('els-status')?.textContent === 'Brief copied. Nothing has been sent to ELS. You decide whether to share it.'`, async () => `Copy my property brief said “${await tab.eval(`document.getElementById('els-status')?.textContent || ''`)}”, not “Brief copied. Nothing has been sent to ELS. You decide whether to share it.”`, 4000);
        const clip = await tab.eval(`navigator.clipboard.readText()`);
        if (clip.split('\r\n').join('\n') !== shown) throw new StepError(`the clipboard holds ${JSON.stringify(clip.slice(0, 120))}, not the brief the panel shows`);
        const link = await tab.eval(`(() => { const a = document.getElementById('els-link'); return { href: a.getAttribute('href'), target: a.target, rel: a.rel, words: a.textContent.trim() }; })()`);
        if (link.href !== 'https://els.alumax.pro/contact' || link.target !== '_blank' || link.rel !== 'noopener noreferrer' || link.words !== 'Open the ELS enquiry') throw new StepError(`the link to ELS is ${JSON.stringify(link)}`);
        const roles = await tab.eval(`document.getElementById('els-roles')?.textContent || ''`);
        if (!/^ELS is a separate business\. ELS provides design and specification\. If ELS\+ is separately contracted, ELS\+ is responsible for/.test(roles) || !/nothing here is a quotation/.test(roles)) throw new StepError(`the panel's roles read “${roles.slice(0, 160)}”`);
        if (await tab.eval('JSON.stringify(State.deal)') !== deal) throw new StepError('opening the panel and copying the brief changed the deal');
        if (await tab.eval(`Object.keys(localStorage).some(k => (localStorage.getItem(k) || '').includes('two bathrooms'))`)) throw new StepError('the requirements were stored in this browser');
      });
      const name = `Journey check ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      await step(j, tab, 'Save the property', BUDGET.action, async () => {
        await saveByNameForm(tab, byText('main button', '/^Save this (property|deal)$/'), 'Save this property', name);
        await tab.expect(`/Saved/.test(document.getElementById('toast')?.textContent || '')`, 'pressing Save said nothing was saved', 4000);
      });
      await step(j, tab, 'It is listed with the saved properties', BUDGET.load, async () => {
        const models = await tab.eval(`ROUTES.some(r => r.path === '/property/models')`);
        if (models) {
          await tab.goto('/property/models');
        } else {
          /* Before the property store (the property owner's P-series) a saved
             deal is listed on Saved Models, the workspace. */
          await tab.click(visible('a[href="/my/workspace"]'), 'The Saved Models link');
          await tab.expect(`State.view === 'workspace'`, 'the Saved Models link did not open the saved models');
        }
        /* With the name the journey gave it, the saved property is found by
           that name. A save that asks for no name is found by the price that
           was typed (RM600,000, or RM600.0k as the tool's own suggested name
           writes it), which the sample deal (RM572,000) and no page heading
           carries — the word "Property" is on every property page, saved
           deal or none, so it proved nothing. */
        await tab.expect(`(document.querySelector('main')?.innerText || '').includes(${JSON.stringify(name)})`,
          `the saved property “${name}” is not listed on ${models ? 'My properties' : 'Saved Models'}`);
      });
      /* The owner's paywall rule (3 Oct 2026): the sale's costs, its net
         proceeds and the total profit are the full report's. A fresh
         browser has previewed no report, so its client proposal prints the
         Scenario Lab's two free rows of the sale and says where the rest
         is — and none of the nine others. The proposal printed all ten to
         anyone from ee173ce (plan item 1.4). */
      await step(j, tab, 'Proposal hides the sale’s costs, proceeds and profit until unlocked', BUDGET.action * 2, async () => {
        const link = `[...document.querySelectorAll('main a')].find(a => a.getClientRects().length && /^Client proposal/.test(a.getAttribute('aria-label') || '') && (a.getAttribute('aria-label') || '').endsWith(${JSON.stringify(name)}))`;
        await tab.click(link, 'The saved property’s Client proposal link');
        await tab.expect(`State.view === 'propertyProposal' && !!document.getElementById('cp-h-exit')`, 'the Client proposal link did not open a proposal with its sale');
        const sale = await tab.eval(`(() => { const doc = document.getElementById('cp-doc'), sec = document.getElementById('cp-h-exit').parentElement;
          /* Its words but its inputs (.cp-assume): "Agent commission on
             exit, 2%" is an assumption, not the sale's commission — and so
             are the same inputs listed again in the report split (QT-05,
             .cp-split-item[data-split-key="input"]). */
          const words = doc.cloneNode(true); words.querySelectorAll('.cp-assume, .cp-split-item[data-split-key="input"]').forEach(n => n.remove());
          return { rows: [...sec.querySelectorAll('tbody th')].map(th => th.textContent.replace(/\\s+/g, ' ').trim()), text: words.textContent.replace(/\\s+/g, ' '),
            notes: [...sec.querySelectorAll('.cp-note')].map(p => p.textContent.replace(/\\s+/g, ' ').trim()) }; })()`);
        const want = [/^Value less loan, year \d+ \(before selling costs\)$/, /^If sold in year \d+$/];
        if (sale.rows.length !== 2 || !want.every((re, i) => re.test(sale.rows[i]))) throw new StepError(`the proposal's sale lists ${sale.rows.length} rows (${sale.rows.join('; ').slice(0, 160)}), not the Lab's two free ones`);
        const shown = [['Sale value', /Sale value/], ['loan outstanding', /Loan outstanding/], ['agent commission', /Agent commission/], ['legal fees', /Legal fees on the sale/],
          ['months carried', /Carried while it sells/], ['gains tax', /Real property gains tax \(/], ['net proceeds', /Net proceeds/i], ['rental cash over the hold', /Rental cash over the hold|Cash to hold it over the hold/i], ['total profit', /Total profit/i]]
          .filter(([, re]) => re.test(sale.text)).map(([w]) => w);
        if (shown.length) throw new StepError(`before any report is unlocked the proposal shows the full report's ${shown.join(', ')}`);
        if (!sale.notes.includes('In the full analysis — preview in the calculator; nothing is on sale')) throw new StepError('the proposal does not say where the rest of the sale is');
      });
      /* THE SCENARIO LAB'S LINK TO THE PANEL, WITH A KEPT PARAMETER (the 31 Oct
         2026 review): navigate() put the kept ?real=0 after the hash
         ("#els-plan?real=0"), so the panel did not open and the parameter was
         the hash's. Now the address is /property/calculator?real=0#els-plan,
         the panel is open, and the parameter survived. */
      await step(j, tab, 'The Scenario Lab’s ELS link opens the calculator’s panel and keeps ?real=0', BUDGET.load + BUDGET.action, async () => {
        await tab.goto('/property?real=0');
        await tab.expect(`State.view === 'propertyLab' && !!document.querySelector('.lab-els a')`, 'the Scenario Lab shows no ELS link beside its Keep card');
        const words = await tab.eval(`document.querySelector('.lab-els a').textContent.trim()`);
        /* 1 Nov 2026 (the coordinator): the link says what it does and where it leads. */
        if (!/^Need design or renovation planning\? Copy a brief for ELS/.test(words)) throw new StepError(`the Lab's link reads "${words}"`);
        await tab.click(`document.querySelector('.lab-els a')`, 'The Lab’s ELS link');
        await tab.expect(`State.view === 'property' && !!document.getElementById('els-plan')?.open`, async () => `the link did not open the calculator's panel: ${await tab.where()}`, 8000);
        const at = await tab.eval(`({ path: location.pathname, search: location.search, hash: location.hash, view: new URLSearchParams(location.search).get('view') })`);
        if (at.path !== '/property/calculator' || new URLSearchParams(at.search).get('real') !== '0') throw new StepError(`the address is ${JSON.stringify(at)}, not the calculator with ?real=0 kept`);
        if (at.hash && at.hash !== '#els-plan') throw new StepError(`the address's hash is ${at.hash}, not #els-plan`);
        if (/#els-plan\?|\?[^#]*#.*\?/.test(await tab.eval('location.href'))) throw new StepError('a parameter sits inside the hash');
      });
    },
  },
  {
    /* THE CALCULATOR'S QUICK MODEL (the owner's QT-003, 14 Oct 2026).
       /property/calculator opens in Quick: the core boxes and the answer
       beside them. A price and a rent typed with no Tab commit at the pause
       and move the answer, the keyboard still in the box; the full model,
       opened, holds the same deal and says the same figures; the other
       running costs open in place and a box in them moves the answer; and
       a reload keeps the view the address names. */
    id: 'quick', name: 'Property Quick model: typed figures move the answer, the full model holds the same deal',
    outcomes: ['Type a price and a rent, no Tab: the answer moves', 'Open the full model: the same deal and the same figures',
      'Other running costs: opened in place, a box changed, the answer moves', 'A reload keeps the view the address names'],
    async run(j, tab) {
      const FIGS = `(() => { const v = (k) => document.querySelector('#pc-q-answer [data-quick="' + k + '"] .stat-value')?.textContent.trim() || null;
        return { safe: v('safe'), monthly: v('monthly'), netYield: v('netYield'), grade: v('grade') }; })()`;
      const figs = () => tab.eval(FIGS);
      const QUICK = `!!document.getElementById('pc-quick') && !document.querySelector('.pc-page .pc-sec') && document.getElementById('pc-view-quick')?.getAttribute('aria-current') === 'page'`;
      const FULL = `document.querySelectorAll('.pc-page .pc-sec').length === 5 && !document.getElementById('pc-quick') && document.getElementById('pc-view-full')?.getAttribute('aria-current') === 'page'`;
      /* Typed as a reader types, and not committed: the box clicked, its
         figure selected, the new one inserted a character at a time. */
      const type = async (id, value, what) => {
        await tab.click(`document.getElementById('${id}')`, what);
        await tab.S('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2, commands: ['selectAll'] });
        await tab.S('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA', windowsVirtualKeyCode: 65, modifiers: 2 });
        for (const ch of String(value)) { await tab.S('Input.insertText', { text: ch }); await sleep(60); }
      };
      let at;
      await step(j, tab, 'Open the calculator: the Quick model', BUDGET.load, async () => {
        await tab.goto('/property/calculator');
        await tab.expect(QUICK, async () => `/property/calculator opened ${await tab.eval(`document.getElementById('pc-quick') ? 'the Quick model, not marked so' : document.querySelector('.pc-sec') ? 'the full model' : 'neither view'`)}`);
        at = await figs();
        const none = Object.entries(at).filter(([, v]) => !v).map(([k]) => k);
        if (none.length) throw new StepError(`the Quick model's answer shows no ${none.join(', no ')}`);
      });
      await step(j, tab, 'Type a price and a rent, no Tab: the answer moves', BUDGET.action * 4, async () => {
        await type('d-price', '480000', 'The purchase price');
        await tab.expect(`State.deal.price === 480000`, async () => `the price typed with no Tab is not committed after the pause (the deal holds ${await tab.eval('State.deal.price')})`, 4000);
        await tab.expect(`document.activeElement?.id === 'd-price' && document.activeElement.value === '480000'`, async () => `after the pause the keyboard is on ${await tab.eval(`document.activeElement?.id || document.activeElement?.tagName`)}, holding “${await tab.eval(`document.activeElement?.value ?? ''`)}”, not the price box`, 3000);
        const p = await figs();
        if (p.safe === at.safe) throw new StepError(`the cash required stayed ${at.safe} when the price went to RM480,000`);
        await type('d-rent', '2400', 'The monthly rent');
        await tab.expect(`State.deal.rent === 2400 && document.activeElement?.id === 'd-rent'`, async () => `the rent typed with no Tab is not committed with the keyboard in its box (the deal holds ${await tab.eval('State.deal.rent')}, the keyboard on ${await tab.eval('document.activeElement?.id || document.activeElement?.tagName')})`, 4000);
        const r = await figs();
        if (r.monthly === p.monthly || r.netYield === p.netYield) throw new StepError(`the rent went to RM2,400 and the monthly position read ${p.monthly} → ${r.monthly}, the net yield ${p.netYield} → ${r.netYield}`);
        const toast = await tab.eval(`document.getElementById('toast')?.textContent || ''`);
        if (/stays at|not zero|cannot/.test(toast)) throw new StepError(`typing a valid figure toasted “${toast}”`);
        at = r;
      });
      await step(j, tab, 'Open the full model: the same deal and the same figures', BUDGET.action * 2, async () => {
        const deal = await tab.eval('JSON.stringify(State.deal)');
        await tab.click(`document.getElementById('pc-open-full')`, 'Open the full model');
        await tab.expect(FULL, async () => `"Open the full model" left ${await tab.where()} showing ${await tab.eval(`document.querySelectorAll('.pc-sec').length`)} sections`);
        if (!new URLSearchParams(await tab.eval('location.search')).get('view')) throw new StepError('the address does not name the full model (?view=full)');
        if (await tab.eval('JSON.stringify(State.deal)') !== deal) throw new StepError('opening the full model changed the deal');
        const boxes = await tab.eval(`[document.getElementById('d-price')?.value, document.getElementById('d-rent')?.value]`);
        if (boxes.join() !== '480000,2400') throw new StepError(`the full model's boxes read price ${boxes[0]} and rent ${boxes[1]}, not 480000 and 2400`);
        const f = await tab.eval(`(() => { const v = (k) => document.querySelector('#pc-answer [data-answer="' + k + '"] .stat-value')?.textContent.trim() || null;
          const g = [...document.querySelectorAll('#pc-answer .num')].find(n => /^[A-DU]$/.test(n.textContent.trim()))?.textContent.trim() || null;
          return { safe: v('safe'), monthly: v('monthly'), grade: g, netYield: [...document.querySelectorAll('.pc-summary tr')].find(r => /^Net yield/i.test(r.cells[0]?.textContent.trim() || ''))?.cells[1]?.textContent.trim() || null }; })()`);
        const differ = ['safe', 'monthly', 'grade', 'netYield'].filter(k => f[k] !== at[k]);
        if (differ.length) throw new StepError(`the full model says ${differ.map(k => `${k} ${f[k]}`).join(', ')}; the Quick model said ${differ.map(k => at[k]).join(', ')}`);
        /* And back: the Quick model, the same figures. */
        await tab.click(`document.getElementById('pc-view-quick')`, 'Quick model');
        await tab.expect(QUICK, 'Quick model did not bring the Quick model back');
        const back = await figs();
        if (JSON.stringify(back) !== JSON.stringify(at)) throw new StepError(`back in Quick the answer reads ${JSON.stringify(back)}, not ${JSON.stringify(at)}`);
      });
      await step(j, tab, 'Other running costs: opened in place, a box changed, the answer moves', BUDGET.action * 3, async () => {
        const sum = `document.querySelector('#pc-q-other > summary')`;
        const line = await tab.eval(`(${sum})?.textContent.replace(/\\s+/g, ' ').trim() || ''`);
        /* The line names what is counted as a list (Day 8: "…, insurance and
           repair reserve"; production before it: "…, insurance, repair
           reserve"), so either reads as the five a let condominium counts. */
        if (!/^Other running costs RM[\d,]+ a year: sinking fund, assessment, quit rent, insurance(?:,| and) repair reserve$/.test(line)) throw new StepError(`the other running costs read “${line}”`);
        if (await tab.eval(`document.getElementById('pc-q-other').open || !!document.getElementById('d-insurance')?.checkVisibility()`)) throw new StepError('the other running costs stand open before they are opened');
        /* They are in "Refine the assumptions" (B3, 30 Oct 2026), closed on a first visit: opened first. */
        if (await tab.eval(`document.getElementById('pc-q-more').open`)) throw new StepError('"Refine the assumptions" stands open on a first visit');
        await tab.click(`document.querySelector('#pc-q-more > summary')`, 'Refine the assumptions');
        await tab.expect(`document.getElementById('pc-q-more').open && !!document.getElementById('pc-q-other')?.checkVisibility()`, 'pressing "Refine the assumptions" did not open it');
        await tab.click(sum, 'Other running costs');
        await tab.expect(`document.getElementById('pc-q-other').open && !!document.getElementById('d-insurance')?.checkVisibility()`, 'pressing the other running costs did not open their boxes in place');
        const was = await tab.eval('State.deal.insurance');
        await tab.fill(`document.getElementById('d-insurance')`, String(was + 1200), 'The annual insurance', { commit: true });
        await tab.expect(`State.deal.insurance === ${was + 1200}`, 'the insurance did not take the figure entered');
        await tab.expect(`document.getElementById('pc-q-other').open`, 'the other running costs closed when a box in them changed');
        const now = await tab.eval(`(${sum})?.textContent.replace(/\\s+/g, ' ').trim() || ''`);
        const n = (s) => Number((/RM([\d,]+)/.exec(s) || [])[1]?.replace(/,/g, '') || NaN);
        if (n(now) - n(line) !== 1200) throw new StepError(`RM1,200 more insurance moved the line from “${line}” to “${now}”`);
        const f = await figs();
        if (f.monthly === at.monthly) throw new StepError(`the monthly position stayed ${at.monthly} with RM1,200 a year more insurance`);
      });
      await step(j, tab, 'A reload keeps the view the address names', BUDGET.load * 2, async () => {
        await tab.goto(await tab.where());
        await tab.expect(QUICK, 'a reload of the Quick model did not open the Quick model');
        /* Switching writes nothing: every key this browser holds, before and after. */
        const STORE = `JSON.stringify(Object.keys(localStorage).sort().map(k => [k, localStorage.getItem(k)]))`;
        const kept = await tab.eval(STORE);
        await tab.click(`document.getElementById('pc-view-full')`, 'Full model');
        await tab.expect(FULL, 'Full model did not open the full model');
        if (await tab.eval(STORE) !== kept) throw new StepError('switching to the full model wrote to this browser\'s storage');
        const path = await tab.where();
        if (new URLSearchParams(path.split('?')[1] || '').get('view') !== 'full') throw new StepError(`the full model's address, ${path}, does not name it`);
        await tab.goto(path);
        await tab.expect(FULL, async () => `a reload of ${path} opened ${await tab.eval(`document.getElementById('pc-quick') ? 'the Quick model' : 'something else'`)}`);
        if (await tab.eval(`document.getElementById('d-price')?.value`) !== '480000') throw new StepError('after a reload the full model does not hold the price typed');
      });
    },
  },
  {
    /* PROPERTY'S LANDING, THE SCENARIO LAB (plan item 2.2; N3, the owner's
       decision D18). /property opens the Lab on the sample deal: its identity
       line and four figures first; a slider moved by the keyboard works the
       chain out again with nothing pressed — the rent moves the monthly
       position and the net yield and not the repayment, the rate the
       repayment and not the net yield — and writes nothing; the comparison
       by cash flow keeps A before B; one Save beside the identity line asks
       for both names and saves the property and then B as its scenario, B's
       unsaved moves kept (the guided save, 8 Oct 2026); and My properties
       lists it. */
    id: 'lab', name: 'Property landing: the Scenario Lab moves, compares and saves',
    outcomes: ['Move the rent: the monthly position and the net yield follow, the repayment does not', 'Move the rate: the repayment follows, the net yield does not',
      'Moving tenure changes the repayment', 'Compare by cash flow: A, then B', 'Save the property, then B as a scenario',
      'Export is disabled until saved, then opens the proposal', 'It is listed with the saved properties',
      'Choose Commercial and Subsale, set a target: the price that makes it work is solved',
      'Choose Auction, enter the Proclamation’s terms: the effective cost is read'],
    async run(j, tab) {
      /* The chain's figures as the page holds them, by row. */
      const chain = `Object.fromEntries([...document.querySelectorAll('#lab-root .lab-chain [data-lab]')].map(n => [n.dataset.lab, n.dataset.value]))`;
      /* A knob's slider, picked first where a phone shows one at a time. */
      const knob = (k) => `(() => { const r = document.getElementById('lab-in-${k}'); if (r && !r.checked && !document.getElementById('lab-r-${k}')?.checkVisibility()) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
        const n = document.getElementById('lab-r-${k}'); if (!n) return false; n.scrollIntoView({ block: 'center', behavior: 'instant' }); n.focus(); return document.activeElement === n; })()`;
      const press = async (k, key, times) => {
        if (!await tab.eval(knob(k))) throw new StepError(`the ${k} slider is not on the page or cannot take the keyboard`);
        for (let i = 0; i < times; i++) await tab.key(key);
      };
      /* What exploring may not do: write the calculator's deal. */
      const dealAt = `JSON.stringify(store.read('deal', null))`;
      let deal0, before;
      const name = `Lab journey ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      await step(j, tab, 'Open /property: the Scenario Lab on the sample deal', BUDGET.load, async () => {
        await tab.goto('/property');
        await tab.expect(`State.view === 'propertyLab' && !!document.getElementById('lab-r-rent')`, async () => `/property opened ${await tab.eval('State.view')}, not the Scenario Lab with its sliders`);
        const id = await tab.eval(`(document.getElementById('lab-status')?.textContent || '').trim()`);
        if (!/^Sample deal/.test(id)) throw new StepError(`the identity line reads “${id.slice(0, 60)}”, not the sample deal`);
        const tiles = await tab.eval(`[...document.querySelectorAll('main .lab-tile .lab-tile-label')].map(n => n.textContent.trim()).join(' | ')`);
        /* The 30 Oct 2026 audit's order, Day 18's (QT-D18-01): the Next step tile went. */
        if (tiles !== 'Purchase price | Cash required | Monthly position | Net yield') throw new StepError(`the four tiles read “${tiles}”`);
        const exp = await tab.eval(`(() => { const n = document.getElementById('lab-export'); return n ? n.tagName + ':' + n.disabled + ':' + (document.getElementById('lab-export-why')?.textContent || '') : null; })()`);
        if (exp !== 'BUTTON:true:Save it first — a proposal is made from what is saved') throw new StepError(`on the unsaved sample deal, Export reads “${exp}”, not a disabled button with its reason`);
        deal0 = await tab.eval(dealAt);
      });
      await step(j, tab, 'Move the rent: the monthly position and the net yield follow, the repayment does not', BUDGET.action, async () => {
        before = await tab.eval(chain);
        await press('rent', 'ArrowRight', 5);
        const t0 = Date.now();
        let now;
        do { now = await tab.eval(chain); if (now.cashflowMonthly !== before.cashflowMonthly && now.netYield !== before.netYield) break; await sleep(50); } while (Date.now() - t0 < 1000);
        if (now.cashflowMonthly === before.cashflowMonthly) throw new StepError(`the monthly position stayed ${before.cashflowMonthly} when the rent rose five steps`);
        if (now.netYield === before.netYield) throw new StepError(`the net yield stayed ${before.netYield} when the rent rose five steps`);
        if (now.instalment !== before.instalment) throw new StepError(`the repayment moved from ${before.instalment} to ${now.instalment} with the rent`);
        if (await tab.eval(dealAt) !== deal0) throw new StepError('moving a slider wrote the calculator’s deal — exploring is a what-if until it is saved');
        before = now;
      });
      await step(j, tab, 'Move the rate: the repayment follows, the net yield does not', BUDGET.action, async () => {
        await press('ratePct', 'ArrowUp', 1);
        const t0 = Date.now();
        let now;
        do { now = await tab.eval(chain); if (now.instalment !== before.instalment) break; await sleep(50); } while (Date.now() - t0 < 1000);
        if (now.instalment === before.instalment) throw new StepError(`the repayment stayed ${before.instalment} when the rate rose a step`);
        if (now.netYield !== before.netYield) throw new StepError(`the net yield moved from ${before.netYield} to ${now.netYield} with the rate`);
      });
      /* PHASE 2 (plan 4.1, 4.2): a real slider move of the loan tenure — the
         repayment moves and the chain follows, the monthly commitment with
         the monthly position, the net yield not — and moved back, so B holds
         only the two moves the save below expects. */
      await step(j, tab, 'Moving tenure changes the repayment', BUDGET.action * 2, async () => {
        before = await tab.eval(chain);
        if (before.monthlyCommitment === undefined) throw new StepError('the chain has no “Monthly commitment” row');
        await press('tenureYears', 'ArrowRight', 5);
        const t0 = Date.now();
        let now;
        do { now = await tab.eval(chain); if (now.instalment !== before.instalment && now.monthlyCommitment !== before.monthlyCommitment) break; await sleep(50); } while (Date.now() - t0 < 1000);
        if (now.instalment === before.instalment) throw new StepError(`the repayment stayed ${before.instalment} when the loan tenure rose five years`);
        if (!(Number(now.instalment) < Number(before.instalment))) throw new StepError(`a longer tenure took the repayment from ${before.instalment} to ${now.instalment}, not down`);
        if (now.cashflowMonthly === before.cashflowMonthly) throw new StepError(`the monthly position stayed ${before.cashflowMonthly} with the repayment`);
        if (now.monthlyCommitment === before.monthlyCommitment) throw new StepError(`the monthly commitment stayed ${before.monthlyCommitment} with the monthly position`);
        if (now.netYield !== before.netYield) throw new StepError(`the net yield moved from ${before.netYield} to ${now.netYield} with the tenure`);
        if (await tab.eval(dealAt) !== deal0) throw new StepError('moving the tenure wrote the calculator’s deal');
        await press('tenureYears', 'ArrowLeft', 5);
        const back = await tab.eval(`Object.keys(labActive(LAB[labSubject]).moves).sort().join()`);
        if (back !== 'ratePct,rent') throw new StepError(`after the tenure was moved back, B's moves are ${back || 'none'}, not the rent and the rate`);
        before = await tab.eval(chain);
      });
      await step(j, tab, 'Compare by cash flow: A, then B', BUDGET.action, async () => {
        await tab.click(`document.querySelector('label[for="lab-by-cashflow"]')`, 'Compare by “Cash flow”');
        await tab.expect(`!!document.querySelector('#lab-cmp table[data-field="cashflowMonthly"]')`, 'the comparison did not change to the monthly position');
        const rows = await tab.eval(`[...document.querySelectorAll('#lab-cmp table[data-field="cashflowMonthly"] tr.lab-cmp-row')].map(r => r.dataset.labCol + ' ' + r.dataset.value)`);
        if (rows.map(r => r.split(' ')[0]).join('') !== 'AB') throw new StepError(`the comparison by cash flow lists ${rows.join(', ') || 'nothing'}, not A then B`);
        if (rows[0].split(' ')[1] === rows[1].split(' ')[1]) throw new StepError(`A and B show the same monthly position (${rows[0].split(' ')[1]}) after B's rent and rate moved`);
      });
      /* THE GUIDED SAVE (the owner's property track, 8 Oct 2026): on the
         unsaved deal one Save asks for the property's name and B's, and
         saves the property and then B as its scenario — B's rent and rate,
         moved above and never saved, kept in it and in its column. */
      await step(j, tab, 'Save the property, then B as a scenario', BUDGET.action * 3, async () => {
        const moved = await tab.eval(`(() => { const c = LAB.deal?.cols.find(x => x.key === 'B'), a = LAB.deal?.cols.find(x => x.key === 'A');
          return c ? JSON.stringify({ rent: c.work.rent, ratePct: c.work.ratePct, moves: Object.keys(c.moves).sort(), a: a ? { rent: a.work.rent, ratePct: a.work.ratePct } : null }) : null; })()`);
        if (!moved) throw new StepError('the Lab holds no column B on the unsaved deal');
        const was = JSON.parse(moved);
        if (!was.a || (was.a.rent === was.rent && was.a.ratePct === was.ratePct)) throw new StepError(`column A reads ${JSON.stringify(was.a)}, the same as B's moved rent and rate, so the save below could not show A kept apart`);
        if (was.moves.join() !== 'ratePct,rent') throw new StepError(`B's unsaved moves are ${was.moves.join(', ') || 'none'}, not the rent and the rate moved above`);
        await tab.expect(`/^Save this property and B as a scenario/.test(document.getElementById('lab-id-save')?.textContent || '')`, async () => `beside the identity line: “${await tab.eval(`document.querySelector('.lab-id-act')?.textContent || ''`)}”, not one Save for the property and B`);
        /* The phone's bar (Analyse · Compare · Save this) starts the same save. */
        const bar = await tab.eval(`labBarSave().aria`);
        if (bar !== 'Save this property and B as a scenario') throw new StepError(`the phone bar's “Save this” says “${bar}”, not the identity line's guided save`);
        await tab.click(`document.getElementById('lab-id-save')`, 'Save this property and B as a scenario, beside the identity line');
        await tab.expect(`!!document.getElementById('lab-property-name') && !!document.getElementById('lab-scenario-name') && document.getElementById('lab-name-with-sc')?.checked === true`,
          async () => `one Save asked for ${await tab.eval(`[...document.querySelectorAll('.lab-name-form input[type=text]')].map(n => n.id).join(', ') || 'no name'`)}, not the property's name and B's`);
        await tab.fill(`document.getElementById('lab-property-name')`, name, 'The property’s name');
        await tab.click(`document.getElementById('lab-name-save')`, 'Save — once, for both');
        await tab.expect(`/^Saved “/.test(document.getElementById('toast')?.textContent || '') && / and B as its scenario “/.test(document.getElementById('toast')?.textContent || '')`,
          async () => `one Save said “${await tab.eval(`document.getElementById('toast')?.textContent || ''`)}”, not that the property and B were saved`, 4000);
        const r = JSON.parse(await tab.eval(`(() => {
          const rec = pmFind(State.deal.modelId), sc = (rec?.scenarios || [])[0];
          const lab = rec && LAB['m:' + rec.id], col = lab?.cols.find(c => c.key === 'B');
          const inputs = sc ? pmSavedInputs(rec, sc) : null, base = rec ? pmSavedInputs(rec) : null, colA = lab?.cols.find(c => c.key === 'A');
          return JSON.stringify({ name: rec?.name || null, scenarios: (rec?.scenarios || []).length, source: col?.source || null,
            saved: inputs ? { rent: inputs.rent, ratePct: inputs.ratePct } : null, col: col ? { rent: col.work.rent, ratePct: col.work.ratePct } : null,
            base: base ? { rent: base.rent, ratePct: base.ratePct } : null, colA: colA ? { rent: colA.work.rent, ratePct: colA.work.ratePct } : null,
            identity: (document.querySelector('.lab-id-act')?.textContent || '').trim() });
        })()`));
        if (r.name !== name) throw new StepError(`the property saved is “${r.name}”, not “${name}”`);
        if (r.scenarios !== 1 || !String(r.source).startsWith('sc:')) throw new StepError(`after one Save the property has ${r.scenarios} scenarios and B is ${r.source}, not its saved scenario`);
        if (r.saved?.rent !== was.rent || r.saved?.ratePct !== was.ratePct) throw new StepError(`B's moves were rent ${was.rent} and rate ${was.ratePct}; the scenario saved rent ${r.saved?.rent} and rate ${r.saved?.ratePct}`);
        if (r.col?.rent !== was.rent || r.col?.ratePct !== was.ratePct) throw new StepError(`B's column went from rent ${was.rent} and rate ${was.ratePct} to ${r.col?.rent} and ${r.col?.ratePct} with the save`);
        /* Saving B as a scenario does not write over the property itself (Day 20, QT-D20-01: no silent overwriting of another scenario). */
        if (r.base?.rent !== was.a.rent || r.base?.ratePct !== was.a.ratePct) throw new StepError(`the property was saved with rent ${r.base?.rent} and rate ${r.base?.ratePct}, not A's ${was.a.rent} and ${was.a.ratePct}: B's moves reached the property`);
        if (r.colA?.rent !== was.a.rent || r.colA?.ratePct !== was.a.ratePct) throw new StepError(`A's column went from rent ${was.a.rent} and rate ${was.a.ratePct} to ${r.colA?.rent} and ${r.colA?.ratePct} with the save`);
        if (r.identity !== 'Saved in this browser') throw new StepError(`beside the identity line after the save: “${r.identity}”`);
      });
      /* "EXPORT PDF / SHARE WITH CLIENT" (plan 4.5): quiet, after Save, and off
         — its reason in sight — while the column holds figures no save has
         kept; on once they are kept or put back, a link to the property's
         client proposal naming its saved columns, which opens it. */
      await step(j, tab, 'Export is disabled until saved, then opens the proposal', BUDGET.action * 3, async () => {
        const ids = await tab.eval(`JSON.stringify((() => { const rec = pmFind(State.deal.modelId); return { id: rec.id, sc: (rec.scenarios || [])[0]?.id }; })())`);
        const { id, sc } = JSON.parse(ids);
        const state = `(() => { const n = document.getElementById('lab-export'); const why = document.getElementById('lab-export-why');
          return JSON.stringify({ tag: n?.tagName || null, cls: n?.className || '', disabled: !!n?.disabled, href: n?.getAttribute('href') || null, text: (n?.textContent || '').trim(),
            why: why && why.getClientRects().length ? why.textContent.trim() : null }); })()`;
        await press('rent', 'ArrowRight', 1);
        await tab.expect(`document.getElementById('lab-export')?.tagName === 'BUTTON'`, async () => `with B's rent moved and not saved, “Export” is ${await tab.eval(state)}, not a disabled button`);
        const off = JSON.parse(await tab.eval(state));
        if (!off.disabled || off.text !== 'Export PDF / Share with client' || /btn-primary/.test(off.cls)) throw new StepError(`unsaved, the export button reads ${JSON.stringify(off)}`);
        if (off.why !== 'Save it first — a proposal is made from what is saved') throw new StepError(`unsaved, the reason in sight is ${JSON.stringify(off.why)}`);
        await press('rent', 'ArrowLeft', 1);
        await tab.expect(`document.getElementById('lab-export')?.tagName === 'A'`, async () => `with B's moves put back, “Export” is ${await tab.eval(state)}, not a link`);
        const on = JSON.parse(await tab.eval(state));
        if (on.href !== `/property/models/${id}/proposal?cols=base,${sc}`) throw new StepError(`saved, the export link goes to ${on.href}, not /property/models/${id}/proposal?cols=base,${sc}`);
        await tab.click(`document.getElementById('lab-export')`, 'Export PDF / Share with client');
        await tab.expect(`State.view === 'propertyProposal'`, async () => `Export opened ${await tab.eval('State.view')}, not the client proposal`);
        const picks = await tab.eval(`JSON.stringify(CP_PICK[${JSON.stringify(id)}] || null)`);
        if (picks !== JSON.stringify([sc])) throw new StepError(`the proposal's scenarios are ${picks}, not the saved column ${sc}`);
      });
      await step(j, tab, 'It is listed with the saved properties', BUDGET.load, async () => {
        await tab.goto('/property/models');
        await tab.expect(`(document.querySelector('main')?.innerText || '').includes(${JSON.stringify(name)})`, `“${name}” is not listed on My properties`);
      });
      /* THE PROPERTY DECISION LAYER, P1 AND P2 (the owner's brief of 7 Oct
         2026, and the decision of 9 Oct: saving is the only write). Back on
         /property, the property just saved answers the two questions —
         Commercial; Auction, which draws the auction risk mode in the price
         section's place (P3), then Subsale — and a target (a monthly position of
         at least RM0) gives the price that makes this work, which the
         calculator's own model meets at that price and not one ringgit
         above it. Nothing of it is written until Save: the saved property
         is as it was, and its Save offers to save the answers; pressed, the
         property is Commercial, a subsale, with its target. */
      await step(j, tab, 'Choose Commercial and Subsale, set a target: the price that makes it work is solved', BUDGET.action * 3, async () => {
        await tab.goto('/property');
        await tab.expect(`State.view === 'propertyLab' && !!document.getElementById('lab-q-what')`, 'the Scenario Lab does not ask “What are you buying?”');
        /* On a phone the questions are folded behind their summary line. */
        if (await tab.eval(`(() => { const b = document.getElementById('lab-q-change'); return !!b && getComputedStyle(b).visibility !== 'hidden' && !!b.getClientRects().length; })() && document.getElementById('lab-q-change').getAttribute('aria-expanded') === 'false'`))
          await tab.click(`document.getElementById('lab-q-change')`, 'Change — what you are buying and how');
        const saved = `pmInputsOf(pmFind(State.deal.modelId)) || {}`;
        const was = await tab.eval(`JSON.stringify(${saved})`);
        const work = `labActive(LAB[labSubject]).work`;
        await tab.click(`document.querySelector('label[for="lab-q-what-commercial"]')`, 'What are you buying? — Commercial');
        await tab.expect(`propertyClassOf(${work}) === 'commercial' && !!document.getElementById('lab-q-sub')`, async () => `Commercial chosen, the columns hold ${await tab.eval(`propertyClassOf(${work})`)} and ${await tab.eval(`document.getElementById('lab-q-sub') ? 'its kinds are asked' : 'its kinds are not asked'`)}`);
        await tab.click(`document.querySelector('label[for="lab-q-how-auction"]')`, 'How are you buying? — Auction');
        /* Auction (P3) draws the auction risk mode in the price section's
           place; Subsale puts the price section back. */
        await tab.expect(`(${work}).route === 'auction' && !!document.getElementById('lab-au') && !document.getElementById('lab-pe')`, 'Auction chosen, the columns are not an auction or the auction risk mode is not drawn');
        await tab.click(`document.querySelector('label[for="lab-q-how-subsale"]')`, 'How are you buying? — Subsale');
        await tab.expect(`!(${work}).route && document.getElementById('lab-q-how-subsale')?.checked === true && !document.getElementById('lab-au') && !!document.getElementById('lab-pe')`, 'Subsale chosen, the columns do not read as a subsale');
        /* The price against the evidence is a closed disclosure at the foot (the 30 Oct 2026 audit): the reader opens it. */
        if (!await tab.eval(`!!document.getElementById('lab-pe')?.open`)) await tab.click(`document.querySelector('#lab-pe > summary')`, 'Check the price against your evidence');
        await tab.expect(`!!document.getElementById('lab-pe')?.open`, 'the price check did not open');
        await tab.click(`document.querySelector('label[for="lab-q-target-monthly"]')`, 'Target — Monthly position at least');
        await tab.fill(`document.getElementById('lab-pe-target-value')`, '0', 'The target figure', { commit: true });
        await tab.expect(`document.querySelector('#lab-pe-cards [data-pe="solve"]')?.dataset.status === 'solved'`, async () => `with a target of RM0 a month the card reads “${await tab.eval(`(document.querySelector('#lab-pe-cards [data-pe="solve"]')?.textContent || 'nothing').slice(0, 120)`)}”`, 4000);
        const r = JSON.parse(await tab.eval(`(() => {
          const card = document.querySelector('#lab-pe-cards [data-pe="solve"]');
          const price = Number(card.dataset.value), col = labActive(LAB[labSubject]);
          return JSON.stringify({ price, at: dealModel({ ...col.work, price }).cashflowMonthly, above: dealModel({ ...col.work, price: price + 1 }).cashflowMonthly,
            words: card.querySelector('.ls-card-title')?.textContent || '', unwritten: JSON.stringify(${saved}) === ${JSON.stringify(was)},
            save: (document.getElementById('lab-id-save')?.textContent || labBarSave().aria || '').trim() });
        })()`));
        if (!(r.price > 0) || !(r.at >= 0) || r.above >= 0) throw new StepError(`the price solved is RM${r.price}: the model gives ${r.at} a month there and ${r.above} one ringgit above`);
        if (!/the figures you entered give a monthly position of at least RM0/.test(r.words)) throw new StepError(`the solved price is said as “${r.words}”`);
        if (!r.unwritten) throw new StepError('the answers were written to the saved property before Save');
        if (!/^Save what and how you are buying to/.test(r.save)) throw new StepError(`with the answers not saved, Save says “${r.save}”`);
        /* Saved: the property takes them. */
        if (await tab.eval(`!!document.getElementById('lab-id-save')?.getClientRects().length`)) await tab.click(`document.getElementById('lab-id-save')`, 'Save what and how you are buying');
        else await tab.click(`document.getElementById('ls-act-save')`, 'Save this — in the action bar');
        await tab.expect(`propertyClassOf(${saved}) === 'commercial' && !(${saved}).route && (${saved}).targetKind === 'monthly' && (${saved}).targetValue === 0`,
          async () => `after Save the property holds ${await tab.eval(`JSON.stringify({ cls: propertyClassOf(${saved}), route: (${saved}).route ?? null, target: [(${saved}).targetKind, (${saved}).targetValue] })`)}`, 4000);
      });
      /* THE AUCTION RISK MODE (the decision layer, P3). The saved property
         answered Auction: the auction risk mode is drawn, "Not final: 6
         checks open", the forfeiture exposure Unavailable — the deposit and
         the days to pay the balance are never assumed. The Proclamation's
         terms entered — a reserve of RM420,000, a 10% deposit of the reserve,
         90 days — and two comparable prices: the exposure reads the deposit,
         RM42,000, and the effective acquisition cost is read, the model's
         own at the bid the column holds; still not final, and nothing written
         to the property until Save. */
      await step(j, tab, 'Choose Auction, enter the Proclamation’s terms: the effective cost is read', BUDGET.action * 4, async () => {
        const saved = `pmInputsOf(pmFind(State.deal.modelId)) || {}`;
        const work = `labActive(LAB[labSubject]).work`;
        const was = await tab.eval(`JSON.stringify(${saved})`);
        if (await tab.eval(`(() => { const b = document.getElementById('lab-q-change'); return !!b && getComputedStyle(b).visibility !== 'hidden' && !!b.getClientRects().length && b.getAttribute('aria-expanded') === 'false'; })()`))
          await tab.click(`document.getElementById('lab-q-change')`, 'Change — what you are buying and how');
        await tab.click(`document.querySelector('label[for="lab-q-how-auction"]')`, 'How are you buying? — Auction');
        await tab.expect(`!!document.getElementById('lab-au') && document.querySelector('#lab-au [data-au-fig="forfeiture"]')?.dataset.status === 'unavailable' && /Not final: 6 checks open/.test(document.getElementById('lab-au-alert')?.textContent || '')`,
          async () => `Auction chosen, the page shows ${await tab.eval(`document.getElementById('lab-au') ? 'the auction, its exposure ' + document.querySelector('#lab-au [data-au-fig="forfeiture"]')?.dataset.status + ', its alert “' + (document.getElementById('lab-au-alert')?.textContent || 'none').slice(0, 40) + '”' : 'no auction risk mode'`)}`);
        await tab.fill(`document.getElementById('lab-au-reservePrice')`, '420000', 'The reserve price', { commit: true });
        await tab.fill(`document.getElementById('lab-au-auctionDepositPct')`, '10', 'The deposit (%)', { commit: true });
        await tab.fill(`document.getElementById('lab-au-auctionBalanceDays')`, '90', 'The days to pay the balance', { commit: true });
        await tab.expect(`document.querySelector('#lab-au [data-au-fig="forfeiture"]')?.dataset.status === 'unavailable'`, 'with what the deposit is a share of not entered, the exposure is not Unavailable — a share was assumed');
        await tab.click(`document.querySelector('label[for="lab-q-au-depositOf-reserve"]')`, 'The deposit is a share of — the reserve price');
        await tab.fill(`document.getElementById('lab-au-auctionComp1')`, '600000', 'A comparable price', { commit: true });
        await tab.fill(`document.getElementById('lab-au-auctionComp2')`, '640000', 'A second comparable price', { commit: true });
        await tab.expect(`document.querySelector('#lab-au [data-au-fig="forfeiture"] [data-value]')?.dataset.value === '42000'`,
          async () => `the terms entered, the exposure reads “${await tab.eval(`(document.querySelector('#lab-au [data-au-fig="forfeiture"]')?.textContent || 'nothing').slice(0, 80)`)}”, not RM42,000`, 4000);
        const r = JSON.parse(await tab.eval(`(() => {
          const card = document.querySelector('#lab-au [data-au-fig="effective"]'), a = auctionModel(${work});
          return JSON.stringify({ shown: Number(card?.querySelector('[data-value]')?.dataset.value), model: a.effective, bid: a.bid, final: card?.dataset.final, text: (card?.textContent || '').replace(/\\s+/g, ' '),
            discount: document.querySelector('#lab-au [data-au-fig="discount"] [data-value]')?.dataset.value || '', market: a.market,
            unwritten: JSON.stringify(${saved}) === ${JSON.stringify(was)}, save: (document.getElementById('lab-id-save')?.textContent || labBarSave().aria || '').trim() });
        })()`));
        if (!(r.shown > r.bid) || r.shown !== r.model) throw new StepError(`the effective acquisition cost reads ${r.shown}; the model gives ${r.model} on a bid of ${r.bid}`);
        if (r.final !== 'false' || !/Not final\./.test(r.text)) throw new StepError(`with every check open the effective cost does not say it is not final: “${r.text.slice(0, 120)}”`);
        if (r.market !== 620000 || r.discount === '') throw new StepError(`your comparables’ median is ${r.market}, not the median of RM600,000 and RM640,000, and the true discount reads “${r.discount}”`);
        if (!r.unwritten) throw new StepError('the auction was written to the saved property before Save');
        if (!/^Save what and how you are buying to/.test(r.save)) throw new StepError(`with the auction not saved, Save says “${r.save}”`);
      });
    },
  },
  {
    /* THE GUIDED EVIDENCE FLOW (the owner's decision of 9 Oct 2026, the
       daily audit's item #6). A fresh browser, an empty register: the
       comparables register's guided flow records one transaction price —
       Tabuan, Kuching; a web page as its source, dated; checked by the
       reader — and lists it as theirs (Yours), at the locality's level,
       never Verified. "Use it in the Scenario Lab" names it in the Lab's
       comparables, a what-if until Save; with an asking price entered the
       price gap names it with its source and its date; and answered
       Auction, its median — "your comparables’ median" (the owner, 23 Oct
       2026) — is the value it implies, named with its
       source and date. Nothing is written to the calculator's deal. */
    id: 'evidence', name: 'Property evidence: record a comparable, use it in a scenario',
    outcomes: ['Record a transaction price, step by step: its locality, source and date', 'Use it in the Scenario Lab: it is named in the comparables',
      'Enter an asking price: the price gap names it with its source and date', 'Choose Auction: your comparables’ median is the value it implies'],
    async run(j, tab) {
      const SRC = 'https://example.com/journey-listing';
      const work = `labActive(LAB[labSubject]).work`;
      let recId = null;
      await step(j, tab, 'Open the comparables register: the guided flow, an empty register', BUDGET.load, async () => {
        await tab.goto('/property/comparables');
        await tab.expect(`State.view === 'comparables' && !!document.getElementById('evidence-flow')`, 'the comparables register has no guided flow');
        const n = await tab.eval(`(State.observations || []).length`);
        if (n !== 0) throw new StepError(`a fresh browser's register holds ${n} records, not none`);
      });
      await step(j, tab, 'Record a transaction price, step by step: its locality, source and date', BUDGET.action * 4, async () => {
        await tab.eval(`(() => { const t = document.getElementById('ef-town'); t.value = 'kuching'; t.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
        await tab.expect(`!!document.getElementById('ef-area')`, 'the locality is not asked');
        await tab.eval(`(() => { const a = document.getElementById('ef-area'); a.value = 'Tabuan'; a.dispatchEvent(new Event('change', { bubbles: true })); return a.value; })()`);
        await tab.click(`document.querySelector('label[for="ef-srckind-url"]')`, 'Where it came from — A web page');
        await tab.fill(`document.getElementById('ef-src')`, SRC, 'The page’s address');
        await tab.eval(`(() => { const d = document.getElementById('ef-date'); d.value = '2026-09-15'; d.dispatchEvent(new Event('change', { bubbles: true })); return d.value; })()`);
        await tab.click(`document.querySelector('label[for="ef-kind-sold-price"]')`, 'What it is — Transaction price');
        await tab.fill(`document.getElementById('ef-value')`, '540000', 'The amount');
        await tab.click(`document.querySelector('label[for="ef-checked-yes"]')`, 'Checked against the source — yes');
        await tab.click(`document.getElementById('ef-record')`, 'Record it');
        await tab.expect(`!!document.getElementById('ef-done')`, async () => `Record it saved nothing: “${await tab.eval(`document.getElementById('toast')?.textContent || ''`)}”`, 4000);
        const r = JSON.parse(await tab.eval(`(() => { const o = (State.observations || [])[0]; const done = document.getElementById('ef-done');
          return JSON.stringify({ o: o && { id: o.id, city: o.city, area: o.area, kind: o.kind, value: o.value, date: o.date, sourceRef: o.sourceRef, scope: o.scope, address: o.address },
            standing: o ? observationStanding(o).id : null, badge: done?.querySelector('[data-kind-badge]')?.dataset.kindBadge || null, text: (done?.textContent || '').replace(/\\s+/g, ' ') }); })()`));
        const o = r.o;
        if (!o || o.city !== 'kuching' || o.area !== 'Tabuan' || o.kind !== 'sold-price' || o.value !== 540000 || o.date !== '2026-09-15' || o.sourceRef !== SRC || o.scope !== 'area')
          throw new StepError(`the record is ${JSON.stringify(o)}`);
        if (o.address) throw new StepError(`a locality-level record names a building: “${o.address}”`);
        if (r.standing === 'verified' || r.standing !== 'area_checked') throw new StepError(`its standing is ${r.standing}, not “checked by you — locality level”`);
        if (r.badge !== 'yours' || !r.text.includes(SRC) || !r.text.includes('2026-09-15')) throw new StepError(`the record shown reads “${r.text.slice(0, 160)}” with the ${r.badge} badge`);
        recId = o.id;
      });
      await step(j, tab, 'Use it in the Scenario Lab: it is named in the comparables', BUDGET.load, async () => {
        const deal0 = await tab.eval(`JSON.stringify(store.read('deal', null))`);
        await tab.click(`document.getElementById('ef-use')`, 'Use it in the Scenario Lab');
        await tab.expect(`State.view === 'propertyLab' && (${work}).comparableIds?.includes(${JSON.stringify(recId)})`, async () => `the Lab opened with ${await tab.eval(`JSON.stringify((${work})?.comparableIds || null)`)} named`, 6000);
        const box = await tab.eval(`(() => { const n = document.querySelector('[data-comp=${JSON.stringify(JSON.stringify(recId)).slice(1, -1)}] input'); return n ? n.checked : null; })()`);
        if (box !== true) throw new StepError(`the record's box in the Lab's comparables is ${box === null ? 'not drawn' : 'not ticked'}`);
        if (await tab.eval(`JSON.stringify(store.read('deal', null))`) !== deal0) throw new StepError('using it wrote the calculator’s deal — it is a what-if until saved');
      });
      await step(j, tab, 'Enter an asking price: the price gap names it with its source and date', BUDGET.action * 2, async () => {
        /* The price against the evidence is a closed disclosure at the foot (the 30 Oct 2026 audit): the reader opens it. */
        if (!await tab.eval(`!!document.getElementById('lab-pe')?.open`)) await tab.click(`document.querySelector('#lab-pe > summary')`, 'Check the price against your evidence');
        await tab.expect(`!!document.getElementById('lab-pe')?.open`, 'the price check did not open');
        await tab.fill(`document.getElementById('lab-pe-asking')`, '600000', 'The asking price', { commit: true });
        await tab.expect(`document.querySelector('#lab-pe-cards [data-pe="gap"]')?.dataset.value === '60000'`,
          async () => `with RM600,000 asked against RM540,000 the gap card reads “${await tab.eval(`(document.querySelector('#lab-pe-cards [data-pe="gap"]')?.textContent || 'nothing').slice(0, 160)`)}”`, 4000);
        const t = await tab.eval(`(document.querySelector('#lab-pe-cards [data-pe="gap"]')?.textContent || '').replace(/\\s+/g, ' ')`);
        if (!t.includes(SRC) || !/Sept? 2026/.test(t)) throw new StepError(`the price gap does not name the record with its source and date: “${t.slice(0, 220)}”`);
      });
      await step(j, tab, 'Choose Auction: your comparables’ median is the value it implies', BUDGET.action * 2, async () => {
        if (await tab.eval(`(() => { const b = document.getElementById('lab-q-change'); return !!b && getComputedStyle(b).visibility !== 'hidden' && !!b.getClientRects().length && b.getAttribute('aria-expanded') === 'false'; })()`))
          await tab.click(`document.getElementById('lab-q-change')`, 'Change — what you are buying and how');
        await tab.click(`document.querySelector('label[for="lab-q-how-auction"]')`, 'How are you buying? — Auction');
        await tab.expect(`!!document.getElementById('lab-au')`, 'Auction chosen, the auction risk mode is not drawn');
        const r = JSON.parse(await tab.eval(`(() => { const a = auctionModel(${work}); const card = document.querySelector('#lab-au [data-au-fig="discount"]');
          return JSON.stringify({ market: a.market, named: a.marketFrom.named.map(c => c.id), text: (card?.textContent || '').replace(/\\s+/g, ' ') }); })()`));
        if (r.market !== 540000 || JSON.stringify(r.named) !== JSON.stringify([recId])) throw new StepError(`your comparables’ median is ${r.market} from ${JSON.stringify(r.named)}, not the RM540,000 the record implies`);
        if (!r.text.includes(SRC) || !/Sept? 2026/.test(r.text)) throw new StepError(`the true discount does not name the record with its source and date: “${r.text.slice(0, 220)}”`);
      });
    },
  },
  {
    /* NEW DEVELOPMENT: THE DEVELOPER PREMIUM MODEL (the property decision
       layer, P4). A fresh browser, the sample deal on /property: answered
       New development, the premium is Unavailable — no comparable is
       assumed. A completed comparable RM100,000 under the SPA price, typed
       with its source and date, and the SPA and VP months: the premium
       reads "You are paying RM100,000 / +…% over the completed comparable
       you entered", the model's own. Construction interest stays
       Unavailable until a schedule is entered: Sarawak's Form C template,
       applied by a press and named on the schedule, still Unavailable
       until its months are given; spaced evenly to VP, it is worked out —
       the model's own, a line of the cash required. Nothing is written to
       the calculator's deal: a what-if until saved. */
    id: 'newdev', name: 'Property new development: a comparable and a schedule, the premium read',
    outcomes: ['Choose New development: the premium is Unavailable without a comparable', 'Enter a completed comparable and the dates: the premium is read',
      'Apply the Form C template and space it to VP: construction interest is worked out'],
    async run(j, tab) {
      const work = `labActive(LAB[labSubject]).work`;
      const dealAt = `JSON.stringify(store.read('deal', null))`;
      let deal0;
      await step(j, tab, 'Open /property: the Scenario Lab on the sample deal', BUDGET.load, async () => {
        await tab.goto('/property');
        await tab.expect(`State.view === 'propertyLab' && !!document.getElementById('lab-q-how')`, async () => `/property opened ${await tab.eval('State.view')}, not the Scenario Lab with its questions`);
        deal0 = await tab.eval(dealAt);
      });
      await step(j, tab, 'Choose New development: the premium is Unavailable without a comparable', BUDGET.action * 2, async () => {
        if (await tab.eval(`(() => { const b = document.getElementById('lab-q-change'); return !!b && getComputedStyle(b).visibility !== 'hidden' && !!b.getClientRects().length && b.getAttribute('aria-expanded') === 'false'; })()`))
          await tab.click(`document.getElementById('lab-q-change')`, 'Change — what you are buying and how');
        await tab.click(`document.querySelector('label[for="lab-q-how-newdev"]')`, 'How are you buying? — New development');
        await tab.expect(`(${work}).route === 'newdev' && !!document.getElementById('lab-nd') && !document.getElementById('lab-pe')`, 'New development chosen, the developer premium model is not drawn in the price section’s place');
        const r = JSON.parse(await tab.eval(`JSON.stringify({ premium: (document.querySelector('#lab-nd [data-nd-fig="premium"] .ls-card-value')?.textContent || '').trim(),
          badge: document.querySelector('#lab-nd [data-nd-fig="premium"] [data-kind-badge]')?.dataset.kindBadge || null,
          idc: document.querySelector('#lab-nd [data-nd-fig="idc"]')?.dataset.status || null, dlp: (document.getElementById('lab-nd-dlp')?.textContent || '') })`));
        if (r.premium !== 'Unavailable' || r.badge !== 'unavailable') throw new StepError(`with no comparable the premium reads “${r.premium}” (${r.badge}), not Unavailable — a comparable was assumed`);
        if (r.idc !== 'unavailable') throw new StepError(`with no schedule entered, construction interest is ${r.idc} — a schedule was assumed`);
        if (!/Defect liability, 18 months from vacant possession/.test(r.dlp)) throw new StepError(`the route's defect liability reads “${r.dlp.slice(0, 80)}”`);
      });
      await step(j, tab, 'Enter a completed comparable and the dates: the premium is read', BUDGET.action * 4, async () => {
        const price = Number(await tab.eval(`(${work}).price`));
        await tab.fill(`document.getElementById('lab-nd-ndCompPrice')`, String(price - 100000), 'The completed comparable’s price', { commit: true });
        await tab.fill(`document.getElementById('lab-nd-ndCompSource')`, 'SPA of a completed unit, journey', 'Where it came from', { commit: true });
        for (const [id, v] of [['lab-nd-ndCompDate', '2026-08-01'], ['lab-nd-ndSpaMonth', '2026-10'], ['lab-nd-ndVpMonth', '2029-10']]) {
          await tab.eval(`(() => { const n = document.getElementById(${JSON.stringify(id)}); n.value = ${JSON.stringify(v)}; n.dispatchEvent(new Event('change', { bubbles: true })); return n.value; })()`);
          await sleep(300);
        }
        await tab.expect(`document.querySelector('#lab-nd [data-nd-fig="premium"] [data-value]')?.dataset.value === '100000'`,
          async () => `a comparable RM100,000 under the price, the premium reads “${await tab.eval(`(document.querySelector('#lab-nd [data-nd-fig="premium"]')?.textContent || 'nothing').slice(0, 120)`)}”`, 4000);
        const r = JSON.parse(await tab.eval(`(() => { const n = newDevModel(${work}); const card = document.querySelector('#lab-nd [data-nd-fig="premium"]');
          return JSON.stringify({ model: n.premium?.amount, pct: n.premium?.pct, text: (card?.textContent || '').replace(/\\s+/g, ' '), cols: LAB[labSubject].cols.map(c => c.work.ndCompPrice ?? null) }); })()`));
        if (r.model !== 100000) throw new StepError(`the model's premium is ${r.model}, not RM100,000`);
        if (!r.text.includes(`You are paying RM100,000 / +${r.pct.toFixed(1)}% over the completed comparable you entered`)) throw new StepError(`the premium is said as “${r.text.slice(0, 200)}”`);
        if (!r.text.includes('SPA of a completed unit, journey') || !/Aug 2026/.test(r.text)) throw new StepError(`the premium does not name the comparable with its source and date: “${r.text.slice(0, 220)}”`);
        if (r.cols.some(v => v !== price - 100000)) throw new StepError(`the comparable is not an answer of every column: ${JSON.stringify(r.cols)}`);
        if (await tab.eval(dealAt) !== deal0) throw new StepError('entering the comparable wrote the calculator’s deal — it is a what-if until saved');
      });
      await step(j, tab, 'Apply the Form C template and space it to VP: construction interest is worked out', BUDGET.action * 4, async () => {
        await tab.choose(`document.getElementById('lab-nd-tpl')`, 'swk-c', 'The template — Subdivided building, Form C');
        await tab.click(`document.getElementById('lab-nd-tpl-go')`, 'Apply this template');
        await tab.expect(`(${work}).ndSchedule === '10@,15@,20@,20@,10@,10@,5@,5@,2.5@,2.5@' && /Form C/.test(document.querySelector('#lab-nd-drawdown .nd-sched-kind')?.textContent || '')`,
          async () => `after Apply the schedule is “${await tab.eval(`(${work}).ndSchedule || 'none'`)}”, named “${await tab.eval(`(document.querySelector('#lab-nd-drawdown .nd-sched-kind')?.textContent || '').slice(0, 80)`)}”`);
        const still = await tab.eval(`document.querySelector('#lab-nd [data-nd-fig="idc"]')?.dataset.status || null`);
        if (still !== 'unavailable') throw new StepError(`with the template's months not entered, construction interest is ${still} — months were assumed`);
        await tab.click(`document.getElementById('lab-nd-even')`, 'Space the stages evenly to VP');
        await tab.expect(`document.querySelector('#lab-nd [data-nd-fig="idc"]')?.dataset.status === 'ok'`, 'spaced to VP, construction interest is not worked out', 4000);
        const r = JSON.parse(await tab.eval(`(() => { const d = ${work}, m = dealModel(d), b = ndConstruction(d, m.loan);
          const card = document.querySelector('#lab-nd [data-nd-fig="idc"] [data-value]'), cash = document.querySelector('#lab-nd [data-nd-fig="cash"] [data-value]');
          return JSON.stringify({ shown: Number(card?.dataset.value), model: b.idc, cash: Number(cash?.dataset.value), modelCash: Math.round(m.safeCashRequired),
            line: m.costGroups.flatMap(g => g.items).filter(it => it[0] === 'Interest during construction').map(it => it[1]), sched: d.ndSchedule }); })()`));
        if (!(r.model > 0) || r.shown !== r.model) throw new StepError(`construction interest reads ${r.shown}; the model gives ${r.model} on “${r.sched}”`);
        if (r.cash !== r.modelCash || JSON.stringify(r.line) !== JSON.stringify([r.model])) throw new StepError(`the cash required reads ${r.cash} (the model ${r.modelCash}) with construction lines ${JSON.stringify(r.line)}`);
        if (await tab.eval(dealAt) !== deal0) throw new StepError('the schedule wrote the calculator’s deal — it is a what-if until saved');
      });
    },
  },
  {
    /* COMMERCIAL: THE FOUR RENTS, RENT SUSTAINABILITY AND LEASE-DOWN (the
       property decision layer, P5). A fresh browser, the sample deal on
       /property: answered Commercial — whole shoplot, the commercial
       section is drawn and, with nothing entered, sustainability and the
       twelve-month reserve are Unavailable — nothing is assumed. The
       tenancy, a contract rent of RM4,600 and its expiry, and a model rent
       of RM4,000 on the Rent box: the yield both ways, the model's own.
       An achieved rent of RM4,180 recorded in the register's guided flow
       and used in the Lab: the sustainability line reads "Current rent is
       10% above the observed comparable you recorded", and the reserve for
       twelve months vacant is the model's own. Nothing is written to the
       calculator's deal: a what-if until saved. */
    id: 'commercial', name: 'Property commercial: the four rents, a comparable rent recorded, sustainability and the 12-month reserve read',
    outcomes: ['Choose Commercial — whole shoplot: sustainability and the reserve are Unavailable', 'Enter the contract rent, its expiry and the model rent: the yield both ways',
      'Record an achieved rent and use it in the Lab', 'Read the sustainability line and the 12-month reserve'],
    async run(j, tab) {
      const SRC = 'Tenancy agreement seen, journey';
      const work = `labActive(LAB[labSubject]).work`;
      const dealAt = `JSON.stringify(store.read('deal', null))`;
      const fig = (k) => `(document.querySelector('#lab-cm [data-cm-fig="${k}"]') || null)`;
      let deal0, recId;
      await step(j, tab, 'Open /property: the Scenario Lab on the sample deal', BUDGET.load, async () => {
        await tab.goto('/property');
        await tab.expect(`State.view === 'propertyLab' && !!document.getElementById('lab-q-what')`, async () => `/property opened ${await tab.eval('State.view')}, not the Scenario Lab with its questions`);
        deal0 = await tab.eval(dealAt);
      });
      await step(j, tab, 'Choose Commercial — whole shoplot: sustainability and the reserve are Unavailable', BUDGET.action * 3, async () => {
        if (await tab.eval(`(() => { const b = document.getElementById('lab-q-change'); return !!b && getComputedStyle(b).visibility !== 'hidden' && !!b.getClientRects().length && b.getAttribute('aria-expanded') === 'false'; })()`))
          await tab.click(`document.getElementById('lab-q-change')`, 'Change — what you are buying and how');
        await tab.click(`document.querySelector('label[for="lab-q-what-commercial"]')`, 'What are you buying? — Commercial');
        await tab.expect(`!!document.querySelector('label[for="lab-q-sub-whole-shoplot"]')`, 'Commercial chosen, its kinds are not asked');
        await tab.click(`document.querySelector('label[for="lab-q-sub-whole-shoplot"]')`, 'Which kind? — Whole shoplot');
        await tab.expect(`propertyClassOf(${work}) === 'commercial' && (${work}).commercialSubtype === 'whole-shoplot' && !!document.getElementById('lab-cm')`, 'Commercial — whole shoplot chosen, the commercial section is not drawn');
        const r = JSON.parse(await tab.eval(`JSON.stringify({ sustain: ${fig('sustain')}?.dataset.status || null, r12: ${fig('reserve-12')}?.querySelector('.ls-card-value')?.textContent.trim() || null,
          badge: ${fig('reserve-12')}?.querySelector('[data-kind-badge]')?.dataset.kindBadge || null, rents: [...document.querySelectorAll('#lab-cm [data-rent]')].map(n => n.dataset.rent) })`));
        if (r.sustain !== 'no-comparables') throw new StepError(`with no achieved rent named, sustainability is ${r.sustain} — a comparable was assumed`);
        if (r.r12 !== 'Unavailable' || r.badge !== 'unavailable') throw new StepError(`with no lease entered the 12-month reserve reads “${r.r12}” (${r.badge}) — a lease was assumed`);
        if (r.rents.join() !== 'contract,asking,observed,model') throw new StepError(`the four rents are drawn as ${JSON.stringify(r.rents)}`);
      });
      await step(j, tab, 'Enter the contract rent, its expiry and the model rent: the yield both ways', BUDGET.action * 5, async () => {
        await tab.click(`document.querySelector('label[for="lab-q-cm-tenancy-tenanted"]')`, 'Current tenancy — Tenanted');
        await tab.expect(`!!document.getElementById('lab-cm-tenancyRent')`, 'Tenanted chosen, the contract rent is not asked');
        await tab.fill(`document.getElementById('lab-cm-tenancyRent')`, '4600', 'The contract rent', { commit: true });
        /* Set, changed, and let go: focus left in the month box after the
           contract rent's Tab gave it a second change when the click moved to
           the Rent box, and the Lab drew again under the typing (CI, 10 Oct). */
        await tab.eval(`(() => { const n = document.getElementById('lab-cm-cmLeaseExpiry'); n.value = '2027-04'; n.dispatchEvent(new Event('change', { bubbles: true })); document.activeElement?.blur?.(); return n.value; })()`);
        /* Wait for the Lab to have taken the lease month and drawn again,
           not a fixed 300ms: on the production run's slower runner the draw
           the month started landed while the Rent box was being typed into,
           replaced the box, and it read the sample's "1850" (10 Oct 2026). */
        await tab.expect(`(${work}).cmLeaseExpiry === '2027-04' && (${work}).tenancyRent === 4600 && !!document.getElementById('lab-n-rent')`,
          async () => `the lease month and contract rent were not taken: ${await tab.eval(`JSON.stringify({ contract: (${work}).tenancyRent, expiry: (${work}).cmLeaseExpiry })`)}`, 4000);
        await tab.eval(`new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(() => r(true), 250))))`);
        await tab.fill(`document.getElementById('lab-n-rent')`, '4000', 'The model rent — the Rent box', { commit: true });
        await tab.expect(`(${work}).rent === 4000 && (${work}).tenancyRent === 4600 && (${work}).cmLeaseExpiry === '2027-04'`,
          async () => `the column holds ${await tab.eval(`JSON.stringify({ rent: (${work}).rent, contract: (${work}).tenancyRent, expiry: (${work}).cmLeaseExpiry })`)}`, 4000);
        await sleep(400);
        const r = JSON.parse(await tab.eval(`(() => { const d = ${work}, c = commercialModel(d);
          return JSON.stringify({ yc: c.yields.contract, ym: c.yields.model, mc: dealModel({ ...d, rent: 4600 }).netYield, mm: dealModel(d).netYield,
            shownC: Number(${fig('yield-contract')}?.querySelector('[data-value]')?.dataset.value), shownM: Number(${fig('yield-model')}?.querySelector('[data-value]')?.dataset.value),
            rents: [...document.querySelectorAll('#lab-cm [data-rent]')].map(n => [n.dataset.rent, n.dataset.value]) }); })()`));
        if (Math.abs(r.yc - r.mc) > 1e-9 || Math.abs(r.ym - r.mm) > 1e-9) throw new StepError(`the yields ${r.yc} and ${r.ym} are not the model's ${r.mc} and ${r.mm}`);
        if (Math.abs(r.shownC - r.yc) > 1e-3 || Math.abs(r.shownM - r.ym) > 1e-3) throw new StepError(`the cards read ${r.shownC}% and ${r.shownM}%, the model ${r.yc}% and ${r.ym}%`);
        if (JSON.stringify(r.rents) !== JSON.stringify([['contract', '4600'], ['asking', ''], ['observed', ''], ['model', '4000']])) throw new StepError(`the four rents read ${JSON.stringify(r.rents)} — not each its own`);
        if (await tab.eval(dealAt) !== deal0) throw new StepError('entering the rents wrote the calculator’s deal — it is a what-if until saved');
      });
      await step(j, tab, 'Record an achieved rent and use it in the Lab', BUDGET.load + BUDGET.action * 5, async () => {
        await tab.click(`document.getElementById('lab-cm-register')`, 'Record one in the comparables register');
        await tab.expect(`State.view === 'comparables' && !!document.getElementById('evidence-flow')`, 'the comparables register’s guided flow did not open');
        await tab.click(`document.querySelector('label[for="ef-srckind-doc"]')`, 'Where it came from — A document');
        await tab.fill(`document.getElementById('ef-src')`, SRC, 'The document');
        await tab.eval(`(() => { const d = document.getElementById('ef-date'); d.value = '2026-08-01'; d.dispatchEvent(new Event('change', { bubbles: true })); return d.value; })()`);
        await tab.click(`document.querySelector('label[for="ef-kind-let-rent"]')`, 'What it is — Achieved rent');
        await tab.fill(`document.getElementById('ef-value')`, '4180', 'The amount');
        await tab.click(`document.querySelector('label[for="ef-checked-yes"]')`, 'Checked against the source — yes');
        await tab.click(`document.getElementById('ef-record')`, 'Record it');
        await tab.expect(`!!document.getElementById('ef-done') && (State.observations || [])[0]?.kind === 'let-rent'`, async () => `Record it saved nothing: “${await tab.eval(`document.getElementById('toast')?.textContent || ''`)}”`, 4000);
        recId = await tab.eval(`State.observations[0].id`);
        await tab.click(`document.getElementById('ef-use')`, 'Use it in the Scenario Lab');
        await tab.expect(`State.view === 'propertyLab' && (${work}).rentComparableIds?.includes(${JSON.stringify(recId)})`,
          async () => `the Lab opened with ${await tab.eval(`JSON.stringify((${work})?.rentComparableIds || null)`)} named`, 6000);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ cls: propertyClassOf(${work}), contract: (${work}).tenancyRent, box: document.querySelector('[data-rent-comp=${JSON.stringify(JSON.stringify(recId)).slice(1, -1)}] input')?.checked ?? null })`));
        if (r.cls !== 'commercial' || r.contract !== 4600) throw new StepError(`back in the Lab the answers are ${JSON.stringify(r)} — the what-if was lost on the way`);
        if (r.box !== true) throw new StepError(`the record's box among the achieved rents is ${r.box === null ? 'not drawn' : 'not ticked'}`);
        if (await tab.eval(dealAt) !== deal0) throw new StepError('using it wrote the calculator’s deal — it is a what-if until saved');
      });
      await step(j, tab, 'Read the sustainability line and the 12-month reserve', BUDGET.action * 2, async () => {
        await tab.expect(`${fig('sustain')}?.dataset.status === 'ok'`, async () => `sustainability is ${await tab.eval(`${fig('sustain')}?.dataset.status || 'not drawn'`)}`, 4000);
        const r = JSON.parse(await tab.eval(`(() => { const d = ${work}, c = commercialModel(d), s = ${fig('sustain')}, r = ${fig('reserve-12')};
          return JSON.stringify({ title: s?.querySelector('.ls-card-title')?.textContent || '', sub: s?.querySelector('.ls-card-sub')?.textContent || '', lo: c.sustain.contract?.lo,
            shown: Number(r?.querySelector('[data-value]')?.dataset.value), model: c.lease.scenarios.find(x => x.months === 12).reserve, burn: c.lease.burn,
            table: [...document.querySelectorAll('#lab-cm-ld-table tbody tr')].map(t => Number(t.dataset.reserve)), models: c.lease.scenarios.map(x => x.reserve) }); })()`));
        if (r.title !== 'Current rent is 10% above the observed comparable you recorded.') throw new StepError(`the sustainability line reads “${r.title}”`);
        if (Math.abs(r.lo - (4600 - 4180) / 4180 * 100) > 1e-9) throw new StepError(`the model sets RM4,600 against RM4,180 at ${r.lo}%`);
        if (!r.sub.includes('RM4,180') || !/Aug 2026/.test(r.sub)) throw new StepError(`the line does not name the comparable with its amount and date: “${r.sub.slice(0, 200)}”`);
        if (!(r.model > 0) || r.shown !== r.model || Math.abs(r.model - Math.round(12 * r.burn)) > 0.5) throw new StepError(`the 12-month reserve reads ${r.shown}; the model gives ${r.model} (12 × ${r.burn})`);
        if (JSON.stringify(r.table) !== JSON.stringify(r.models)) throw new StepError(`the lease-down table reads ${JSON.stringify(r.table)}, the model ${JSON.stringify(r.models)}`);
        if (await tab.eval(dealAt) !== deal0) throw new StepError('reading the figures wrote the calculator’s deal');
      });
    },
  },
  {
    /* ACROSS ROUTES AND ASSETS (the property decision layer, P6; D15 — a
       journey for each route). Three properties saved in a fresh browser —
       a subsale condominium (the sample's figures), an auction condominium
       with the Proclamation's terms entered, a tenanted whole shoplot. The
       Lab opened on the condominium; column C added from the auction
       condominium and column B set to the shoplot, by the Columns card's
       own controls: each column is worked through on its own route and
       asset's model — the auction's effective cost its auction model's and
       "Not final" with its checks open, the shoplot's 12-month reserve its
       commercial model's, the condominium's auction figures "Not for this
       route". Every lens switched: the columns stay A, B, C, the lens
       leads with its own rows. Saved under a name, and reopened from the
       Lab's list: the same columns in the same order, the same lens. */
    id: 'routes', name: 'Property across routes: a subsale condo, an auction condo and a shoplot side by side, the lens switched, the order kept',
    outcomes: ['Add an auction condominium and a shoplot: each column on its own route', 'Switch the lens: the columns stay A, B, C', 'Save the comparison and reopen it'],
    async run(j, tab) {
      let ids;
      const order = `JSON.stringify({ heads: [...document.querySelectorAll('#lab-xr-grid .lab-xr-colhd')].map(n => n.dataset.col).join(''),
        bars: [...document.querySelectorAll('#lab-xr-chart .lab-xr-bar')].map(n => n.dataset.col).join(''),
        abc: [...document.querySelectorAll('#lab-cmp tr.lab-cmp-row')].map(n => n.dataset.labCol).join(''),
        lab: LAB[labSubject].cols.map(c => c.key).join(','), first: document.querySelector('#lab-xr-grid .lab-xr-row[data-row]')?.dataset.row || null })`;
      const cell = (row, col) => `(document.querySelector('#lab-xr-grid .lab-xr-cell[data-row="${row}"][data-col="${col}"]') || null)`;
      await step(j, tab, 'Open the Lab on a saved subsale condominium', BUDGET.load * 2, async () => {
        await tab.goto('/property');
        ids = JSON.parse(await tab.eval(`(() => {
          const base = () => ({ ...PROPERTY_DEFAULT_DEAL, evidence: { ...PROPERTY_DEFAULT_DEAL.evidence }, checks: {}, touched: {} });
          const save = (d, name) => { State.deal = d; saveDeal(); return saveActiveProperty({ name }).id; };
          return JSON.stringify({ a: save(base(), 'Journey condo, subsale'),
            b: save({ ...base(), route: 'auction', price: 420000, reservePrice: 400000, auctionDepositPct: 10, auctionDepositOf: 'reserve', auctionBalanceDays: 90, auctionComp1: 520000, auctionComp2: 540000 }, 'Journey condo, auction'),
            c: save({ ...base(), propertyType: 'Shophouse', commercialSubtype: 'whole-shoplot', sqft: 1600, price: 900000, rent: 4000, tenancy: 'tenanted', tenancyRent: 4600, cmLeaseExpiry: '2027-04', cmFitOut: 20000 }, 'Journey shoplot, subsale') });
        })()`));
        await tab.goto(`/property/lab?model=${ids.a}`);
        await tab.expect(`State.view === 'propertyLab' && labSubject === ${JSON.stringify('m:' + ids.a)} && !!document.getElementById('lab-add-from')`,
          async () => `the Lab opened ${await tab.eval('labSubject')}, ${await tab.eval(`document.getElementById('lab-add-from') ? 'with' : 'without'`)} a way to add another property`);
      });
      await step(j, tab, 'Add an auction condominium and a shoplot: each column on its own route', BUDGET.action * 5, async () => {
        await tab.choose(`document.getElementById('lab-add-from')`, `pm:${ids.b}`, 'Add column C from — the auction condominium');
        await tab.click(`document.getElementById('lab-add')`, 'Add C');
        await tab.expect(`LAB[labSubject].cols.map(c => c.key + ':' + c.source).join() === ${JSON.stringify(`A:base,B:variant,C:pm:${ids.b}`)} && !!document.getElementById('lab-xr')`,
          async () => `after Add the columns are ${await tab.eval(`LAB[labSubject].cols.map(c => c.key + ':' + c.source).join()`)}${await tab.eval(`document.getElementById('lab-xr') ? '' : ', and no comparison across routes is drawn'`)}`);
        await tab.choose(`document.getElementById('lab-shows-B')`, `pm:${ids.c}`, 'What column B shows — the shoplot');
        await tab.expect(`LAB[labSubject].cols[1]?.source === ${JSON.stringify(`pm:${ids.c}`)}`, async () => `column B shows ${await tab.eval(`LAB[labSubject].cols[1]?.source`)}`);
        const r = JSON.parse(await tab.eval(`(() => { const L = LAB[labSubject], v = (x) => x ? { t: x.querySelector('.lab-xr-v')?.textContent, v: x.dataset.value, nf: x.dataset.final === 'false', k: x.dataset.kind } : null;
          const b = pmInputsOf(pmFind(${JSON.stringify(ids.b)})), c = pmInputsOf(pmFind(${JSON.stringify(ids.c)}));
          return JSON.stringify({ routes: L.cols.map(x => labRouteAsset(x.work)), au: auctionModel(b).effective, r12: commercialModel(c).lease.scenarios.find(s => s.months === 12).reserve,
            effC: v(${cell('auEffective', 'C')}), resB: v(${cell('cmReserve', 'B')}), effA: v(${cell('auEffective', 'A')}), resA: v(${cell('cmReserve', 'A')}), gapC: v(${cell('priceGap', 'C')}) }); })()`));
        if (JSON.stringify(r.routes) !== JSON.stringify(['Subsale · Residential', 'Subsale · Commercial — whole shoplot', 'Auction · Residential'])) throw new StepError(`the columns' routes are ${JSON.stringify(r.routes)}`);
        if (!r.effC || Number(r.effC.v) !== r.au || !r.effC.nf) throw new StepError(`C's effective acquisition cost reads ${JSON.stringify(r.effC)}; its auction model gives ${r.au}, not final`);
        if (!r.resB || Number(r.resB.v) !== r.r12) throw new StepError(`B's 12-month reserve reads ${JSON.stringify(r.resB)}; its commercial model gives ${r.r12}`);
        if (r.effA?.t !== 'Not for this route' || r.gapC?.t !== 'Not for this route' || r.resA?.t !== 'Not for this asset') throw new StepError(`a figure a column's route has not reads ${JSON.stringify([r.effA, r.gapC, r.resA])}`);
      });
      await step(j, tab, 'Switch the lens: the columns stay A, B, C', BUDGET.action * 5, async () => {
        for (const [id, first] of [['risk', 'cmReserve'], ['growth', 'vll'], ['liquidity', 'cash'], ['cashflow', 'monthly']]) {
          await tab.click(`document.querySelector('label[for="lab-lens-${id}"]')`, `Lens — ${id}`);
          await tab.expect(`document.querySelector('#lab-xr-grid .lab-xr-row[data-row]')?.dataset.row === '${first}'`,
            async () => `the ${id} lens leads with ${await tab.eval(`document.querySelector('#lab-xr-grid .lab-xr-row[data-row]')?.dataset.row`)}, not ${first}`);
          const o = JSON.parse(await tab.eval(order));
          if (o.heads !== 'ABC' || o.bars !== 'ABC' || o.abc !== 'ABC' || o.lab !== 'A,B,C') throw new StepError(`with the ${id} lens the columns read ${JSON.stringify(o)} — the lens moved a column`);
        }
      });
      await step(j, tab, 'Save the comparison and reopen it', BUDGET.load * 2 + BUDGET.action * 3, async () => {
        await tab.click(`document.querySelector('label[for="lab-lens-risk"]')`, 'Lens — risk');
        if (await tab.eval(`localStorage.getItem('vl.labComparisons')`) !== null) throw new StepError('switching the lens wrote a comparison before Save');
        await tab.fill(`document.getElementById('lab-cmp-name')`, 'Journey: three routes', 'Name this comparison');
        await tab.click(`document.getElementById('lab-cmp-save')`, 'Save this comparison');
        await tab.expect(`(store.read('labComparisons', []) || []).length === 1 && store.read('labComparisons', [])[0].lens === 'risk'`,
          async () => `Save kept ${await tab.eval(`localStorage.getItem('vl.labComparisons')`)}`);
        await tab.goto('/property/calculator');
        await tab.goto('/property');
        await tab.click(`document.getElementById('lab-cmp-open-0')`, 'Open — the saved comparison');
        await tab.expect(`labSubject === ${JSON.stringify('m:' + ids.a)} && LAB[labSubject].cols.map(c => labColId(c)).join() === ${JSON.stringify(`base,pm:${ids.c},pm:${ids.b}`)} && LAB[labSubject].lens === 'risk'`,
          async () => `reopened: ${await tab.eval(`labSubject + ' ' + LAB[labSubject].cols.map(c => labColId(c)).join() + ' ' + LAB[labSubject].lens`)}`);
        const o = JSON.parse(await tab.eval(order));
        if (o.heads !== 'ABC' || o.first !== 'cmReserve') throw new StepError(`reopened, the comparison reads ${JSON.stringify(o)}`);
      });
    },
  },
  {
    /* REFURBISH OR NOT (the owner's approval of 10 Oct 2026): on a saved
       property, the four options on P6's columns — Do nothing, Refurbish,
       Upgrade, Sell — from the reader's figures, the improvement payback
       read (and "Not demonstrated" where no uplift is entered), the lens
       switched with the options kept in their order, and the figures
       saved to the property. */
    id: 'refurb', name: 'Property refurbish or not: four options built from your figures, the payback read, the order kept, saved',
    outcomes: ['Enter Refurbish and Upgrade: the cost, the rent each adds, the months without rent', 'Read the improvement payback', 'Save the figures to the property'],
    async run(j, tab) {
      let id;
      const cell = (row, col) => `(document.querySelector('#lab-rf-grid .lab-xr-cell[data-row="${row}"][data-col="${col}"]') || null)`;
      const heads = `[...document.querySelectorAll('#lab-rf-grid .lab-xr-colhd')].map(n => n.dataset.option).join(',')`;
      const typed = async (k, v, what) => {
        await tab.fill(`document.getElementById('lab-rf-${k}')`, v, what, { commit: true });
        await tab.expect(`LAB[labSubject].cols.every(c => c.work.${k} === ${Number(v)})`, async () => `${what}: the columns hold ${await tab.eval(`JSON.stringify(LAB[labSubject].cols.map(c => c.work.${k} ?? null))`)}`);
      };
      await step(j, tab, 'Open the Lab on a saved property', BUDGET.load * 2, async () => {
        await tab.goto('/property');
        id = await tab.eval(`(() => { State.deal = { ...PROPERTY_DEFAULT_DEAL, evidence: { ...PROPERTY_DEFAULT_DEAL.evidence }, checks: {}, touched: {} }; saveDeal(); return saveActiveProperty({ name: 'Journey condo, refurbish or not' }).id; })()`);
        await tab.goto(`/property/lab?model=${id}`);
        await tab.expect(`State.view === 'propertyLab' && !!document.getElementById('lab-rf') && ${heads} === 'none,refurb,upgrade,sell'`,
          async () => `the Lab opened ${await tab.eval(`document.getElementById('lab-rf') ? 'refurbish or not with ' + (${heads}) : 'without refurbish or not'`)}`);
      });
      await step(j, tab, 'Enter Refurbish and Upgrade: the cost, the rent each adds, the months without rent', BUDGET.action * 10, async () => {
        await typed('rfRefurbCost', '30000', 'Refurbish — cost of the works');
        await typed('rfRefurbUplift', '150', 'Refurbish — rent it adds');
        await typed('rfRefurbVoid', '2', 'Refurbish — months without rent');
        await tab.click(`document.querySelector('label[for="lab-q-rf-rfRefurbBasis-quoted"]')`, 'Refurbish — the cost is a quotation');
        await tab.expect(`LAB[labSubject].cols.every(c => c.work.rfRefurbBasis === 'quoted')`, async () => `the basis is ${await tab.eval(`LAB[labSubject].cols[0].work.rfRefurbBasis`)}`);
        await typed('rfUpgradeCost', '80000', 'Upgrade — cost of the works');
        await typed('rfUpgradeVoid', '4', 'Upgrade — months without rent');
        await typed('rfSalePrice', '650000', 'Sell — the sale price you assume');
        const c = JSON.parse(await tab.eval(`JSON.stringify({ q: ${cell('cost', 'refurb')}?.dataset.kind, s: ${cell('netExit', 'sell')}?.dataset.value, h: ${heads} })`));
        if (c.q !== 'quoted' || !(Number(c.s) > 0) || c.h !== 'none,refurb,upgrade,sell') throw new StepError(`the columns read ${JSON.stringify(c)}`);
      });
      await step(j, tab, 'Read the improvement payback', BUDGET.action * 6, async () => {
        const r = JSON.parse(await tab.eval(`(() => { const d = LAB[labSubject].cols[0].work, k = refurbModel(d);
          const o = Object.fromEntries(k.options.map(x => [x.id, x]));
          return JSON.stringify({ want: Math.round(o.refurb.payback.years * 1e4) / 1e4, got: ${cell('payback', 'refurb')}?.dataset.value, up: ${cell('payback', 'upgrade')}?.querySelector('.lab-xr-v')?.textContent,
            none: ${cell('payback', 'none')}?.querySelector('.lab-xr-v')?.textContent, say: document.getElementById('lab-rf-say')?.textContent || '' }); })()`));
        if (!(r.want > 0) || Number(r.got) !== r.want) throw new StepError(`Refurbish's payback reads ${r.got}; its model gives ${r.want}`);
        if (r.up !== 'Not demonstrated' || r.none !== 'Not for this option') throw new StepError(`Upgrade's payback reads "${r.up}" with no uplift entered, Do nothing's "${r.none}"`);
        if (!/The figures you entered imply/.test(r.say) || /\b(best|better|recommend\w*)\b/i.test(r.say)) throw new StepError(`the card says "${r.say.slice(0, 160)}"`);
        for (const [lens, first] of [['risk', 'cash'], ['growth', 'netYield'], ['cashflow', 'monthly']]) {
          await tab.click(`document.querySelector('label[for="lab-rf-lens-${lens}"]')`, `Lens — ${lens}`);
          await tab.expect(`document.querySelector('#lab-rf-grid .lab-xr-row[data-row]')?.dataset.row === '${first}' && ${heads} === 'none,refurb,upgrade,sell'`,
            async () => `the ${lens} lens leads with ${await tab.eval(`document.querySelector('#lab-rf-grid .lab-xr-row[data-row]')?.dataset.row`)}, the options ${await tab.eval(heads)}`);
        }
      });
      await step(j, tab, 'Save the figures to the property', BUDGET.action * 3, async () => {
        if (await tab.eval(`pmInputsOf(pmFind(${JSON.stringify(id)})).rfRefurbCost ?? null`) !== null) throw new StepError('the figures were written before Save');
        await tab.click(`document.getElementById('lab-rf-save')`, 'Save the refurbish-or-not figures');
        await tab.expect(`(() => { const d = pmInputsOf(pmFind(${JSON.stringify(id)})); return d.rfRefurbCost === 30000 && d.rfRefurbUplift === 150 && d.rfUpgradeCost === 80000 && d.rfSalePrice === 650000 && d.rfRefurbBasis === 'quoted'; })()`,
          async () => `the property holds ${await tab.eval(`JSON.stringify(Object.fromEntries(Object.entries(pmInputsOf(pmFind(${JSON.stringify(id)}))).filter(([k]) => k.startsWith('rf'))))`)}`);
      });
    },
  },
  {
    /* PROPERTY COSTS WITH PROVENANCE (the owner's Track A of 10 Oct 2026):
       on a saved property, the works of Refurbish entered as cost lines,
       each with its source, its date, what it includes and its kind — the
       cost their total, badged by the weakest line, saved with the
       property. */
    id: 'costs', name: 'Property costs: lines with their sources, the report in four parts, actual against modelled, a schedule imported',
    outcomes: ['Enter cost lines with sources', 'Open the report and see the four sections', 'Record an actual and see the difference', 'Import the synthetic schedule'],
    async run(j, tab) {
      let id;
      const pre = 'lab-rf-cl-refurb';
      await step(j, tab, 'Open the Lab on a saved property', BUDGET.load * 2, async () => {
        await tab.goto('/property');
        id = await tab.eval(`(() => { State.deal = { ...PROPERTY_DEFAULT_DEAL, evidence: { ...PROPERTY_DEFAULT_DEAL.evidence }, checks: {}, touched: {}, rfRefurbUplift: 150, rfRefurbVoid: 2 }; saveDeal(); return saveActiveProperty({ name: 'Journey condo, cost lines' }).id; })()`);
        await tab.goto(`/property/lab?model=${id}`);
        await tab.expect(`State.view === 'propertyLab' && !!document.getElementById('${pre}')`, async () => `the Lab opened ${await tab.eval(`document.getElementById('lab-rf') ? 'refurbish or not with no cost-lines editor' : 'without refurbish or not'`)}`);
      });
      await step(j, tab, 'Enter cost lines with sources', BUDGET.action * 12, async () => {
        await tab.click(`document.querySelector('#${pre} > summary')`, 'Itemise as lines, with sources');
        await tab.expect(`document.getElementById('${pre}')?.open`, 'the cost-lines editor did not open');
        /* A date as a value, not typed: what a date box takes from the keys
           depends on the locale (JOURNEY_LOCALE). */
        const line = async (x, what) => {
          await tab.fill(`document.getElementById('${pre}-item')`, x.item, `${what} — the item`);
          await tab.fill(`document.getElementById('${pre}-amount')`, x.amount, `${what} — the amount`);
          await tab.choose(`document.getElementById('${pre}-kind')`, x.kind, `${what} — its kind`);
          await tab.fill(`document.getElementById('${pre}-source')`, x.source, `${what} — its source`);
          await tab.eval(`(() => { const n = document.getElementById('${pre}-date'); n.value = ${JSON.stringify(x.date)}; n.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
          if (x.includes) await tab.fill(`document.getElementById('${pre}-includes')`, x.includes, `${what} — what it includes`);
          const n0 = await tab.eval(`(LAB[labSubject].cols[0].work.rfRefurbLines || []).length`);
          await tab.click(`document.getElementById('${pre}-add')`, `${what} — Add the line`);
          await tab.expect(`(LAB[labSubject].cols[0].work.rfRefurbLines || []).length === ${n0 + 1}`,
            async () => `${what} was not added: “${await tab.eval(`document.getElementById('${pre}-msg')?.textContent || ''`)}”`);
        };
        await line({ item: 'Kitchen cabinets', amount: '12000', kind: 'quoted', source: 'Written quote ref. J-1 (journey)', date: '2026-09-14', includes: 'carcasses and doors' }, 'A quoted line');
        await line({ item: 'Painting', amount: '8000', kind: 'estimate', source: 'My own estimate', date: '' }, 'An estimate');
        const c = JSON.parse(await tab.eval(`JSON.stringify((() => { const cell = document.querySelector('#lab-rf-grid .lab-xr-cell[data-row="cost"][data-col="refurb"]'); const s = document.getElementById('${pre}-sum');
          return { cols: LAB[labSubject].cols.map(c => [c.work.rfRefurbCost, c.work.rfRefurbBasis]), v: cell?.dataset.value, k: cell?.dataset.kind, sum: s?.dataset.clKind, text: s?.textContent || '' }; })())`));
        if (c.cols.some(x => x[0] !== 20000 || x[1] !== 'quoted') || c.v !== '20000' || c.k !== 'quoted' || c.sum !== 'quoted' || !/RM8,000 of RM20,000 rests on estimates/.test(c.text))
          throw new StepError(`the cost reads ${JSON.stringify(c)}`);
        await tab.click(`document.getElementById('lab-rf-save')`, 'Save the refurbish-or-not figures');
        await tab.expect(`(() => { const d = pmInputsOf(pmFind(${JSON.stringify(id)})); return d.rfRefurbCost === 20000 && (d.rfRefurbLines || []).length === 2 && d.rfRefurbLines[0].source === 'Written quote ref. J-1 (journey)' && d.rfRefurbLines[0].date === '2026-09-14'; })()`,
          async () => `the property holds ${await tab.eval(`JSON.stringify(pmInputsOf(pmFind(${JSON.stringify(id)})).rfRefurbLines ?? null)`)}`);
      });
      await step(j, tab, 'Open the report and see the four sections', BUDGET.load * 2, async () => {
        await tab.goto(`/property/models/${encodeURIComponent(id)}/proposal`);
        await tab.expect(`[...document.querySelectorAll('#cp-doc .cp-split-sec h2')].map(h => h.textContent).join('|') === 'Facts|Assumptions|Missing evidence|Risks'`,
          async () => `the report's sections read ${await tab.eval(`JSON.stringify([...document.querySelectorAll('#cp-doc h2')].map(h => h.textContent))`)}`);
        const r = JSON.parse(await tab.eval(`JSON.stringify((() => { const rows = (id) => [...document.querySelectorAll('#cp-doc .cp-split-sec[data-cp-split="' + id + '"] .cp-split-item')];
          return { kc: rows('facts').find(li => /Kitchen cabinets/.test(li.textContent))?.querySelector('[data-kind-badge]')?.dataset.kindBadge || null,
            paint: rows('assumptions').find(li => /Painting/.test(li.textContent))?.querySelector('[data-kind-badge]')?.dataset.kindBadge || null,
            unbadged: ['facts', 'assumptions', 'missing', 'risks'].flatMap(rows).filter(li => !li.querySelector('[data-kind-badge]')).length }; })())`));
        if (r.kc !== 'quoted' || r.paint !== 'yours' || r.unbadged) throw new StepError(`the four sections read ${JSON.stringify(r)}`);
      });
      await step(j, tab, 'Record an actual and see the difference', BUDGET.load * 2, async () => {
        await tab.goto(`/property/lab?model=${id}`);
        await tab.expect(`!!document.getElementById('lab-ac-record')`, 'the Lab has no actual-against-modelled card on the saved property');
        /* Months as values, not typed: what a month box takes from the keys
           depends on the locale (JOURNEY_LOCALE). */
        await tab.eval(`(() => { for (const [k, v] of [['start', '2025-01'], ['month', '2025-03']]) { const n = document.getElementById('lab-ac-' + k); n.value = v; n.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
        await tab.fill(`document.getElementById('lab-ac-rent')`, '1700', 'Rent received');
        await tab.fill(`document.getElementById('lab-ac-costs')`, '420', 'Running costs paid');
        await tab.click(`document.getElementById('lab-ac-record')`, 'Record');
        await tab.expect(`actualsOf(${JSON.stringify(id)}).entries.length === 1 && !!document.querySelector('#lab-ac-list [data-ac-entry="month:2025-03"]')`,
          async () => `not recorded: “${await tab.eval(`document.getElementById('lab-ac-msg')?.textContent || ''`)}”`);
        const r = JSON.parse(await tab.eval(`JSON.stringify((() => { const d = pmInputsOf(pmFind(${JSON.stringify(id)})), c = actualsCompare(d, dealModel(d), actualsOf(${JSON.stringify(id)}));
          const cell = (f) => document.querySelector('#lab-ac-list [data-ac-entry="month:2025-03"] .ac-row[data-ac-fig="' + f + '"] [data-ac="diff"]')?.dataset.value ?? null;
          return { rent: cell('rent'), want: String(Math.round(c.rows[0].diff.rent * 100) / 100), net: cell('net'), wantNet: String(Math.round(c.rows[0].diff.net * 100) / 100),
            year: document.querySelector('#lab-ac-years [data-ac-year="1"]')?.textContent || '' }; })())`));
        if (r.rent !== r.want || r.net !== r.wantNet || !/partial/.test(r.year) || /\d\.\d+%/.test(r.year)) throw new StepError(`the difference reads ${JSON.stringify(r)}`);
      });
      await step(j, tab, 'Import the synthetic schedule', BUDGET.action * 6, async () => {
        /* The published example, synthetic, written to a folder of its own
           and chosen in Upgrade's file control as a reader chooses a file
           (DOM.setFileInputFiles); the folder deleted after. */
        const dir = join(tmpdir(), `qt-journey-costs-${process.pid}-${Date.now()}`);
        mkdirSync(dir, { recursive: true });
        try {
          const file = join(dir, 'cost-schedule-v1.csv');
          const res = await fetch(`${BASE}/data/examples/cost-schedule-v1.csv`);
          if (!res.ok) throw new StepError(`the example schedule is served ${res.status}`);
          writeFileSync(file, await res.text());
          const box = `document.getElementById('lab-rf-cl-upgrade')`;
          await tab.click(`${box}?.querySelector(':scope > summary')`, 'Upgrade — Itemise as lines, with sources');
          await tab.expect(`${box}?.open`, 'Upgrade\'s cost-lines editor did not open');
          const { result } = await tab.S('Runtime.evaluate', { expression: `document.getElementById('lab-rf-cl-upgrade-file')` });
          if (!result?.objectId) throw new StepError('Upgrade\'s editor has no file control');
          await tab.S('DOM.enable');
          await tab.S('DOM.setFileInputFiles', { files: [file], objectId: result.objectId });
          await tab.expect(`(LAB[labSubject].cols[0].work.rfUpgradeLines || []).length === 4`,
            async () => `nothing imported: “${await tab.eval(`document.getElementById('lab-rf-cl-upgrade-import-msg')?.textContent || ''`)}”`);
          const r = JSON.parse(await tab.eval(`JSON.stringify({ msg: document.getElementById('lab-rf-cl-upgrade-import-msg')?.textContent || '',
            cols: LAB[labSubject].cols.map(c => [c.work.rfUpgradeCost, c.work.rfUpgradeBasis]), src: LAB[labSubject].cols[0].work.rfUpgradeLines[0].source })`));
          if (!/^Imported 4 lines from “cost-schedule-v1\.csv”/.test(r.msg) || r.cols.some(c => c[0] !== 26300.5 || c[1] !== 'placeholder') || !/EX-101/.test(r.src)) throw new StepError(`the import reads ${JSON.stringify(r)}`);
        } finally { await rm(dir, { recursive: true, force: true }); }
      });
    },
  },
  {
    /* THE PROPERTY FLOW (the 11 Oct 2026 daily audit, #7 and #8, owner-
       approved 12 Oct): a property saved in the Lab; a real property
       recorded in the opportunity register with where it was found and the
       date that source is from; opened in the Scenario Lab as a column
       beside the saved one, its provenance with it, compared across routes
       (P6); a price moved and Auction answered on it — what-ifs, nothing
       written; the comparables visited, where the work is named, not saved;
       resumed from there with the what-ifs intact; and saved: a property
       tied to the record, its source and dates kept. Every step reads what
       is stored: nothing is written before Save. */
    id: 'property-flow', name: 'Property flow: an opportunity recorded with its source, opened in the Lab beside a saved property, the comparables visited and the what-if kept, saved',
    outcomes: ['Record an opportunity with its source and date', 'Open it in the Scenario Lab: a column beside the saved property, its provenance with it',
      'Move its price and answer Auction: a what-if, nothing written', 'Visit the comparables: the work in the Lab is named, not saved',
      'Resume in the Lab: the what-if intact', 'Save it as a property: tied to the record, its provenance kept'],
    async run(j, tab) {
      const NAME = 'Journey flow residences';
      const SRC = 'Journey check — agent listing ref. JF-7';
      const DATED = '2026-10-01';
      let oppId = null, savedId = null;
      const KEYS = ['savedWork', 'deal', 'opportunities', 'labComparisons', 'dealBeforeLink'];
      const snap = () => tab.eval(`JSON.stringify(${JSON.stringify(KEYS)}.map(k => localStorage.getItem('vl.' + k)))`);
      const cols = `LAB[labSubject].cols.map(c => c.key + ':' + c.source).join(',')`;
      const colB = `LAB[labSubject].cols.find(c => c.key === 'B')`;
      await step(j, tab, 'Save a property in the Scenario Lab', BUDGET.load + BUDGET.action * 3, async () => {
        await tab.goto('/property');
        await tab.expect(`State.view === 'propertyLab' && !!document.getElementById('lab-id-save')`, 'the Lab offers no Save for the sample deal');
        await tab.click(`document.getElementById('lab-id-save')`, 'Save this property');
        await tab.expect(`!!document.getElementById('lab-property-name')`, 'Save asked for no name');
        await tab.fill(`document.getElementById('lab-property-name')`, 'Journey flow condo', 'Name this property');
        await tab.click(`document.getElementById('lab-name-save')`, 'Save');
        await tab.expect(`pmAll().length === 1 && /^m:/.test(labSubject || '')`, async () => `Save kept ${await tab.eval('pmAll().length')} properties, the Lab on ${await tab.eval('labSubject')}`);
        savedId = await tab.eval(`pmAll()[0].id`);
      });
      await step(j, tab, 'Record an opportunity with its source and date', BUDGET.load * 2 + BUDGET.action * 4, async () => {
        /* From 640px the Lab's track is one line, not five steps (the owner,
           29–30 Nov 2026: one navigation system): the explore pages are the
           tab row's. The Area screen first, then the register, its tab. */
        const now = await tab.eval(`JSON.stringify({ now: (document.getElementById('pf-now')?.textContent || '').replace(/\\s+/g, ' ').trim(), steps: [...document.querySelectorAll('#views .pf-flow button.pf-step, #views .pf-flow a.pf-step')].filter(n => n.getClientRects().length).length })`);
        if (JSON.parse(now).now !== 'Current step Analyse' || JSON.parse(now).steps) throw new StepError(`the Lab's track reads ${now}, not "Current step Analyse" with no step to press`);
        await tab.click(`document.querySelector('.ptabs-list a[href$="/property/areas"]')`, 'Area screen — the property tabs');
        await tab.expect(`State.view === 'areas'`, async () => `the Area screen tab opened ${await tab.eval('State.view')}`);
        await tab.click(`document.querySelector('.ptabs-list a[href$="/property/opportunities"]')`, 'Opportunities — the property tabs');
        await tab.expect(`State.view === 'opportunities' && !!document.getElementById('opp-add')`, async () => `Opportunities opened ${await tab.eval('State.view')}, not the opportunity register`);
        const before = await snap();
        await tab.fill(`document.getElementById('opp-new-name')`, NAME, 'Project or address');
        await tab.choose(`document.getElementById('opp-new-city')`, 'kuching', 'City');
        await tab.choose(`document.getElementById('opp-new-district')`, 'Tabuan', 'Area or district');
        await tab.choose(`document.getElementById('opp-new-type')`, 'Condominium', 'Property type');
        await tab.fill(`document.getElementById('opp-new-askingPrice')`, '450000', 'Asking price');
        await tab.fill(`document.getElementById('opp-new-sqft')`, '1100', 'Built-up area');
        await tab.fill(`document.getElementById('opp-new-source')`, SRC, 'Where you found it');
        await tab.eval(`(() => { const d = document.getElementById('opp-new-sourceDate'); d.value = ${JSON.stringify(DATED)}; d.dispatchEvent(new Event('change', { bubbles: true })); return d.value; })()`);
        if (await snap() !== before) throw new StepError('filling the form wrote to storage before Add');
        await tab.click(`document.getElementById('opp-add')`, 'Add to register');
        await tab.expect(`(document.getElementById('opp-0-name')?.textContent || '').trim() === ${JSON.stringify(NAME)}`, `“${NAME}” is not listed in the register`, 4000);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ o: State.opportunities[0], prov: document.getElementById('opp-0-prov')?.textContent || '' })`));
        oppId = r.o.id;
        if (r.o.source !== SRC || r.o.sourceDate !== DATED || !/^\d{4}-\d{2}-\d{2}$/.test(r.o.capturedAt || '')) throw new StepError(`the record keeps ${JSON.stringify({ source: r.o.source, sourceDate: r.o.sourceDate, capturedAt: r.o.capturedAt })}`);
        const want = `Source: ${SRC} · dated ${DATED} · recorded ${r.o.capturedAt}`;
        if (r.prov !== want) throw new StepError(`its card reads “${r.prov}”, not “${want}”`);
      });
      let before = null;
      await step(j, tab, 'Open it in the Scenario Lab: a column beside the saved property, its provenance with it', BUDGET.load + BUDGET.action, async () => {
        before = await snap();
        await tab.click(`document.getElementById('opp-0-lab')`, 'Open in the Scenario Lab');
        await tab.expect(`State.view === 'propertyLab' && labSubject === ${JSON.stringify('m:' + savedId)} && ${cols} === ${JSON.stringify(`A:base,B:opp:${oppId}`)} && !!document.getElementById('lab-xr')`,
          async () => `the Lab opened ${await tab.eval(`State.view + ' ' + labSubject + ' ' + (LAB[labSubject] ? ${cols} : '')`)}${await tab.eval(`document.getElementById('lab-xr') ? '' : ', no comparison across routes'`)}`, 6000);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ active: LAB[labSubject].active, prov: [...document.querySelectorAll('.lab-xr-prov[data-prov="B"], .lab-col-prov[data-prov="B"]')].map(n => n.textContent),
          head: document.querySelector('#lab-xr-grid .lab-xr-colhd[data-col="B"] .lab-xr-colname')?.textContent || '' })`));
        if (r.active !== 'B') throw new StepError(`the sliders move ${r.active}, not B`);
        if (r.prov.length !== 2 || r.prov.some(t => !t.includes(`Source: ${SRC} · dated ${DATED}`))) throw new StepError(`B's provenance reads ${JSON.stringify(r.prov)}`);
        if (!r.head.includes(NAME)) throw new StepError(`the comparison's B is “${r.head}”`);
        if (await snap() !== before) throw new StepError('opening it in the Lab wrote to storage');
      });
      await step(j, tab, 'Move its price and answer Auction: a what-if, nothing written', BUDGET.action * 5, async () => {
        await tab.fill(`document.getElementById('lab-n-price')`, '430000', 'Purchase price — B', { commit: true });
        await tab.expect(`${colB}?.work.price === 430000`, async () => `B's price is ${await tab.eval(`${colB}?.work.price`)} after typing 430000`);
        await tab.eval(`(document.activeElement && document.activeElement !== document.body && document.activeElement.blur(), true)`);
        if (await tab.eval(`(() => { const b = document.getElementById('lab-q-change'); return !!b && getComputedStyle(b).visibility !== 'hidden' && !!b.getClientRects().length && b.getAttribute('aria-expanded') === 'false'; })()`))
          await tab.click(`document.getElementById('lab-q-change')`, 'Change — what you are buying and how');
        await tab.click(`document.querySelector('label[for="lab-q-how-auction"]')`, 'How are you buying? — Auction');
        await tab.expect(`dealRoute(${colB}.work) === 'auction' && dealRoute(LAB[labSubject].cols[0].work) === 'subsale'`,
          async () => `B is ${await tab.eval(`dealRoute(${colB}.work)`)} and A ${await tab.eval(`dealRoute(LAB[labSubject].cols[0].work)`)} — Auction answered for B alone`);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ moves: labMoveCount(${colB}), price: ${colB}.work.price, ra: document.querySelector('#lab-xr-grid .lab-xr-colhd[data-col="B"] .lab-xr-ra')?.textContent || '' })`));
        if (r.moves < 2 || r.price !== 430000 || !/^Auction · Residential/.test(r.ra)) throw new StepError(`B holds ${JSON.stringify(r)}`);
        if (await snap() !== before) throw new StepError('a move or an answer wrote to storage before Save');
      });
      await step(j, tab, 'Visit the comparables: the work in the Lab is named, not saved', BUDGET.load, async () => {
        await tab.click(`[...document.querySelectorAll('#productTabs a')].find(a => /^Comparables/.test(a.textContent.trim()))`, 'Comparables — the product tabs');
        await tab.expect(`State.view === 'comparables' && !!document.getElementById('pf-ctx')`, async () => `the comparables opened ${await tab.eval('State.view')} with ${await tab.eval(`document.getElementById('pf-ctx') ? 'the work named' : 'no word of the work in the Lab'`)}`);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ text: (document.getElementById('pf-ctx')?.textContent || '').replace(/\\s+/g, ' '), n: Number(document.getElementById('pf-unsaved')?.dataset.unsaved || 0),
          route: (document.getElementById('pf-ctx-route')?.textContent || '').trim(), ev: (document.getElementById('pf-ctx-ev')?.textContent || '').trim(),
          here: document.querySelector('.pf-step[aria-current="step"]')?.dataset.pfStep || null, town: document.getElementById('ef-town')?.value, area: document.getElementById('ef-area')?.value })`));
        if (!r.text.includes('“Journey flow condo”') || !r.text.includes(`B — ${NAME}`) || r.n < 2 || !/not saved — lost on reload or close/.test(r.text)) throw new StepError(`the work is named “${r.text.slice(0, 220)}” (${r.n} moves)`);
        /* The journey bar (the 13 Oct audit, #7): B's route as answered in
           the Lab, and its evidence — what the record states (its price and
           its area), counted. */
        if (r.route !== 'Residential · Auction' || r.ev !== 'Figures not in the record: 8 of 10') throw new StepError(`the line says B is “${r.route}” with “${r.ev}”, not “Residential · Auction” with “Figures not in the record: 8 of 10”`);
        if (r.here !== 'explore') throw new StepError(`the flow marks ${r.here}, not Explore`);
        if (r.town !== 'kuching' || r.area !== 'Tabuan') throw new StepError(`the guided flow starts at ${r.area}, ${r.town}, not where B is (Tabuan, Kuching)`);
        if (await snap() !== before) throw new StepError('leaving the Lab wrote to storage');
      });
      await step(j, tab, 'Press Evidence: the record’s source, in the register', BUDGET.load + BUDGET.action * 2, async () => {
        /* The evidence count in the line is the Evidence step from 640px. */
        await tab.click(`document.getElementById('pf-ctx-ev')`, 'Figures not in the record: 8 of 10 — Evidence, in the line');
        await tab.expect(`State.view === 'opportunities' && !!document.activeElement?.closest?.('[data-opp]')`,
          async () => `Evidence opened ${await tab.eval('State.view')} with focus on ${await tab.eval(`document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName`)}`, 6000);
        /* Scrolled to, as the page scrolls (smoothly, where motion is not reduced). */
        await tab.waitFor(`(() => { const b = document.activeElement.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })()`, 3000);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ card: document.activeElement.closest('[data-opp]').dataset.opp, prov: document.activeElement.classList.contains('opp-prov'), text: document.activeElement.textContent,
          seen: (() => { const b = document.activeElement.getBoundingClientRect(); return b.top >= 0 && b.bottom <= innerHeight; })(), ctx: (document.getElementById('pf-ctx-ev')?.textContent || '').trim() })`));
        if (r.card !== oppId || !r.prov || !r.text.startsWith(`Source: ${SRC} · dated ${DATED}`) || !r.seen) throw new StepError(`Evidence landed on ${JSON.stringify(r)}, not the record's source line in sight`);
        if (r.ctx !== 'Figures not in the record: 8 of 10') throw new StepError(`the register's line counts “${r.ctx}”`);
        if (await snap() !== before) throw new StepError('Evidence wrote to storage');
        /* Back to the comparables, the explore page the rest of the journey
           returns to. */
        await tab.click(`[...document.querySelectorAll('#productTabs a')].find(a => /^Comparables/.test(a.textContent.trim()))`, 'Comparables — the product tabs');
        await tab.expect(`State.view === 'comparables' && !!document.getElementById('pf-resume')`, 'the comparables did not open with the work named');
      });
      await step(j, tab, 'Resume in the Lab: the what-if intact', BUDGET.load, async () => {
        await tab.click(`document.getElementById('pf-resume')`, 'Resume in the Lab');
        await tab.expect(`State.view === 'propertyLab' && labSubject === ${JSON.stringify('m:' + savedId)} && ${cols} === ${JSON.stringify(`A:base,B:opp:${oppId}`)}`,
          async () => `resumed on ${await tab.eval(`State.view + ' ' + labSubject + ' ' + (LAB[labSubject] ? ${cols} : '')`)}`, 6000);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ active: LAB[labSubject].active, price: ${colB}.work.price, route: dealRoute(${colB}.work), moves: labMoveCount(${colB}),
          box: document.getElementById('lab-n-price')?.value || null, au: !!document.getElementById('lab-au') })`));
        if (r.active !== 'B' || r.price !== 430000 || r.route !== 'auction' || r.moves < 2 || r.box !== '430000' || !r.au) throw new StepError(`back in the Lab B holds ${JSON.stringify(r)}`);
        if (await snap() !== before) throw new StepError('resuming wrote to storage');
      });
      await step(j, tab, 'Save it as a property: tied to the record, its provenance kept', BUDGET.action * 4 + BUDGET.load, async () => {
        await tab.expect(`/^Save B as a property/.test(document.getElementById('lab-id-save')?.textContent || '')`, async () => `the Lab's Save reads “${await tab.eval(`document.getElementById('lab-id-save')?.textContent || 'nothing'`)}”`);
        await tab.click(`document.getElementById('lab-id-save')`, 'Save B as a property');
        await tab.expect(`!!document.getElementById('lab-property-name')`, 'Save asked for no name');
        await tab.click(`document.getElementById('lab-name-save')`, 'Save');
        await tab.expect(`pmAll().length === 2`, async () => `Save kept ${await tab.eval('pmAll().length')} properties, not 2`);
        const r = JSON.parse(await tab.eval(`(() => { const rec = pmAll().find(x => x.id !== ${JSON.stringify(savedId)}); const d = pmInputsOf(rec);
          return JSON.stringify({ id: rec.id, source: rec.source, price: d.price, route: dealRoute(d), col: ${colB}.source, moves: labMoveCount(${colB}) }); })()`));
        const s = r.source || {};
        if (s.kind !== 'opportunity' || s.id !== oppId || s.ref !== SRC || s.dated !== DATED || !/^\d{4}-\d{2}-\d{2}$/.test(s.recordedAt || '')) throw new StepError(`the property's source is ${JSON.stringify(s)}`);
        if (r.price !== 430000 || r.route !== 'auction') throw new StepError(`the property holds ${r.price} by ${r.route}, not the what-if (430000, auction)`);
        if (r.col !== `pm:${r.id}` || r.moves) throw new StepError(`B is ${r.col} with ${r.moves} moves — not the saved property`);
        /* Saved: the Lab's line has no Save left to offer, and its track
           still names the step it is at. */
        await tab.expect(`(document.getElementById('pf-now')?.textContent || '').replace(/\\s+/g, ' ').trim() === 'Current step Analyse' && !(() => { const s = document.getElementById('pf-ctx-save'); return !!s && !s.hidden && s.getClientRects().length > 0; })()`,
          async () => `after Save the Lab's track reads "${await tab.eval(`(document.getElementById('pf-now')?.textContent || '').replace(/\\s+/g, ' ').trim()`)}", its line ${await tab.eval(`(() => { const s = document.getElementById('pf-ctx-save'); return !!s && !s.hidden && s.getClientRects().length > 0; })()`) ? 'still offering Save' : 'with no Save'}`);
        await tab.click(`[...document.querySelectorAll('#productTabs a')].find(a => /^Opportunities/.test(a.textContent.trim()))`, 'Opportunities — the product tabs');
        await tab.expect(`State.view === 'opportunities'`, 'the tab did not open the register');
        const c = JSON.parse(await tab.eval(`JSON.stringify({ chip: document.querySelector('#views [data-tied]')?.textContent || '', inLab: document.querySelector('#views [data-in-lab]')?.dataset.inLab || null,
          state: document.getElementById('pf-unsaved')?.dataset.unsaved ?? null })`));
        if (!/^Saved as a property: “Journey flow residences”$/.test(c.chip) || c.inLab !== 'B' || c.state !== '0') throw new StepError(`the register reads ${JSON.stringify(c)}`);
      });
    },
  },
  {
    /* ---- journey-bar ---- */
    /* THE PROPERTY JOURNEY BAR (the 13 Oct 2026 audit, #7, the owner's
       choice; 88-property-flow.js). Five steps — Explore, Analyse, Evidence,
       Compare, Save — over every Property page, and under them one line: the
       property worked on, how it is bought and what it is (the route
       questions' summary), its evidence as a count (the review queue's
       figures still the sample's, never a figure) and the moves not saved,
       with Resume or Save. A first visit to the comparables reads the sample
       deal; the Lab says its evidence and its moves (its heading line names
       the property and how it is bought); a price moved and Auction answered
       are counted as moves, the evidence unchanged (a move marks nothing as
       the reader's) and nothing written; the comparables then name the Lab's
       work; Evidence lands on the calculator's review of the figures still
       the sample's, Evidence marked there; a figure replaced on the
       calculator takes one off the count; Resume finds the moves intact,
       and the line's Save gives the keyboard to the Lab's own Save. Every
       step reads what is stored: the Lab writes nothing before Save. */
    id: 'journey-bar', name: 'Property journey bar: the property, how it is bought, its evidence and its moves on every page; Evidence lands where its figures are confirmed',
    outcomes: ['Move the price and answer Auction: the line counts the moves, the evidence stays the sample’s, nothing written',
      'Press Evidence: the calculator, at the figures still the sample’s, Evidence marked',
      'Replace the rent on the calculator: the count follows the review, 9 of 10'],
    async run(j, tab) {
      const KEYS = ['savedWork', 'opportunities', 'labComparisons', 'dealBeforeLink'];
      const snap = () => tab.eval(`JSON.stringify(${JSON.stringify(KEYS)}.map(k => localStorage.getItem('vl.' + k)))`);
      const dealKept = () => tab.eval(`localStorage.getItem('vl.deal')`);
      const line = async () => JSON.parse(await tab.eval(`(() => { const t = (id) => { const n = document.getElementById(id); return n ? n.textContent.replace(/\\s+/g, ' ').trim() : null; };
        const box = document.getElementById('pf-ctx'), ev = document.getElementById('pf-ctx-ev'), st = document.getElementById('pf-unsaved'), sv = document.getElementById('pf-ctx-save');
        const p = box?.querySelector('.pf-ctx-text');
        return JSON.stringify({ where: box?.dataset.pfCtx || null, what: t('pf-ctx-what'), route: t('pf-ctx-route'), ev: t('pf-ctx-ev'),
          n: ev ? Number(ev.dataset.sample) : null, of: ev ? Number(ev.dataset.of) : null, moves: st ? Number(st.dataset.unsaved) : null, state: t('pf-unsaved'),
          resume: !!document.getElementById('pf-resume'), save: !!sv && !sv.hidden && sv.getClientRects().length > 0,
          now: t('pf-now'), steps: [...document.querySelectorAll('#views .pf-flow button.pf-step, #views .pf-flow a.pf-step')].filter(s => s.getClientRects().length).length,
          here: document.getElementById('pf-now-step')?.dataset.pfStep || null,
          lines: p ? Math.round(p.getBoundingClientRect().height / parseFloat(getComputedStyle(p).lineHeight)) : null }); })()`));
      const said = (r) => JSON.stringify({ where: r.where, what: r.what, route: r.route, ev: r.ev, state: r.state });
      let before = null;
      await step(j, tab, 'A first visit to the comparables: the sample deal, how it is bought and its sample figures, Explore marked', BUDGET.load, async () => {
        await tab.goto('/property/comparables');
        await tab.expect(`State.view === 'comparables' && !!document.getElementById('pf-ctx')`, 'the comparables carry no context line under the steps');
        const r = await line();
        /* From 640px one line, no step to press (the owner, 29–30 Nov 2026). */
        if (r.now !== 'Current step Explore · 0 of 5 done' || r.steps || r.here !== 'explore') throw new StepError(`the track reads “${r.now}” with ${r.steps} step(s) to press, ${r.here || 'none'} marked`);
        if (r.where !== 'calc' || r.what !== 'The sample deal' || r.route !== 'Residential · Subsale' || r.ev !== 'Sample figures: 10 of 10' || r.n !== 10 || r.of !== 10)
          throw new StepError(`the line reads ${said(r)}`);
        if (r.moves !== null || r.resume) throw new StepError('the line speaks of moves in a Lab this tab has not opened');
        if (r.lines !== 1) throw new StepError(`the line takes ${r.lines} lines at 1440, not one`);
        before = await snap();
      });
      await step(j, tab, 'Open the Lab from the steps: its evidence and its moves under them, the property and how it is bought in its heading', BUDGET.load + BUDGET.action, async () => {
        await tab.click(`document.querySelector('.ptabs-list a[href$="/property"]')`, 'Scenario Lab — the property tabs');
        await tab.expect(`State.view === 'propertyLab' && document.getElementById('pf-ctx')?.dataset.pfCtx === 'lab'`, async () => `Analyse opened ${await tab.eval('State.view')}`, 8000);
        const r = await line();
        if (r.here !== 'analyse' || r.now !== 'Current step Analyse' || r.steps || r.what !== null || r.route !== null || r.ev !== 'Sample figures: 10 of 10' || r.moves !== 0 || r.state !== 'No unsaved moves' || r.save)
          throw new StepError(`the Lab's line reads ${said(r)}${r.save ? ', Save offered with nothing moved' : ''}, ${r.here} marked`);
        const id = JSON.parse(await tab.eval(`JSON.stringify({ name: (document.getElementById('lab-status')?.textContent || '').trim(), assume: document.getElementById('lab-assume') ? 'drawn' : '', route: (document.getElementById('lab-q-sum')?.textContent || '').trim() })`));
        if (id.name !== 'Sample deal' || id.route !== 'Residential · Subsale') throw new StepError(`the Lab's heading names “${id.name}”, “${id.route}”`);
        /* The line under the sample's name (QT-D08-02) went on 31 Oct 2026 (Day 18 follow-up: the chip's line says it). */
        if (id.assume) throw new StepError('the old line under the sample\'s name, “Illustrative scenario: …”, is still drawn beside the chip\'s line');
        if (r.lines !== 1) throw new StepError(`the Lab's line takes ${r.lines} lines at 1440, not one`);
        if (await snap() !== before) throw new StepError('opening the Lab wrote to storage');
      });
      await step(j, tab, 'Move the price and answer Auction: the line counts the moves, the evidence stays the sample’s, nothing written', BUDGET.action * 5, async () => {
        const deal = await dealKept();
        await tab.fill(`document.getElementById('lab-n-price')`, '540000', 'Purchase price — B', { commit: true });
        await tab.expect(`document.getElementById('pf-unsaved')?.dataset.unsaved === '1'`, async () => `after one move the line reads “${await tab.eval(`document.getElementById('pf-unsaved')?.textContent`)}”`);
        await tab.eval(`(document.activeElement && document.activeElement !== document.body && document.activeElement.blur(), true)`);
        if (await tab.eval(`(() => { const b = document.getElementById('lab-q-change'); return !!b && getComputedStyle(b).visibility !== 'hidden' && !!b.getClientRects().length && b.getAttribute('aria-expanded') === 'false'; })()`))
          await tab.click(`document.getElementById('lab-q-change')`, 'Change — what you are buying and how');
        await tab.click(`document.querySelector('label[for="lab-q-how-auction"]')`, 'How are you buying? — Auction');
        await tab.expect(`dealRoute(labActive(LAB[labSubject]).work) === 'auction' && Number(document.getElementById('pf-unsaved')?.dataset.unsaved) >= 2`,
          async () => `after Auction the line reads “${await tab.eval(`document.getElementById('pf-unsaved')?.textContent`)}”`);
        const r = await line();
        if (!/^[A-C] has \d+ moves?( and [A-C] has \d+)* not saved — lost on reload or close$/.test(r.state || '') || !r.save) throw new StepError(`the line reads “${r.state}”${r.save ? '' : ', no Save in it'}`);
        if (r.ev !== 'Sample figures: 10 of 10') throw new StepError(`a move changed the evidence: “${r.ev}”`);
        if (await snap() !== before || await dealKept() !== deal) throw new StepError('a move or an answer wrote to storage before Save');
      });
      await step(j, tab, 'Visit the comparables: the line names the Lab’s work, Auction and its moves, with Resume', BUDGET.load, async () => {
        await tab.click(`[...document.querySelectorAll('#productTabs a')].find(a => /^Comparables/.test(a.textContent.trim()))`, 'Comparables — the product tabs');
        await tab.expect(`State.view === 'comparables' && document.getElementById('pf-ctx')?.dataset.pfCtx === 'work'`, async () => `the comparables opened ${await tab.eval('State.view')} without the Lab's work named`);
        const r = await line();
        if (r.what !== 'In the Lab: the sample deal' || r.route !== 'Residential · Auction' || r.ev !== 'Sample figures: 10 of 10' || !(r.moves >= 2)
          || !/^\d+ moves not saved — lost on reload or close$/.test(r.state || '') || !r.resume) throw new StepError(`the line reads ${said(r)}${r.resume ? '' : ', no Resume'}`);
        if (r.lines !== 1) throw new StepError(`the line takes ${r.lines} lines at 1440, not one`);
        if (await snap() !== before) throw new StepError('leaving the Lab wrote to storage');
      });
      await step(j, tab, 'Press Evidence: the calculator, at the figures still the sample’s, Evidence marked', BUDGET.load + BUDGET.action, async () => {
        await tab.click(`document.getElementById('pf-ctx-ev')`, 'Sample figures: 10 of 10 — Evidence, in the line');
        await tab.expect(`State.view === 'property' && document.getElementById('pc-review-list')?.open && document.activeElement === document.querySelector('#pc-review-list > summary')`,
          async () => `Evidence opened ${await tab.eval('State.view')}, the review ${await tab.eval(`document.getElementById('pc-review-list')?.open ? 'open' : 'closed'`)}, focus on ${await tab.eval(`document.activeElement?.id || document.activeElement?.tagName`)}`, 8000);
        const r = await line();
        /* The review is "Review the defaults" under "What these figures rest on" (B3, 30 Oct 2026), the count in the sentence above it. */
        const review = await tab.eval(`((document.getElementById('pc-rests-text')?.textContent || '').match(/^(\\d+) inputs? /) || ['', ''])[1] + '|' + (document.querySelector('#pc-review-list > summary')?.textContent || '').replace(/\\s+/g, ' ')`);
        if (r.here !== 'evidence') throw new StepError(`the calculator marks ${r.here}, not Evidence`);
        if (r.where !== 'calc' || r.what !== 'The sample deal' || r.route !== 'Residential · Subsale' || r.ev !== 'Sample figures: 10 of 10'
          || !/^In the Lab: \d+ moves not saved — lost on reload or close$/.test(r.state || '') || !r.resume) throw new StepError(`the calculator's line reads ${said(r)}`);
        if (!new RegExp(`^${r.n}\\|Review the defaults`).test(review)) throw new StepError(`the line counts ${r.n}, the review “${review.trim().slice(0, 90)}”`);
        if (await snap() !== before) throw new StepError('Evidence wrote to storage');
      });
      await step(j, tab, 'Replace the rent on the calculator: the count follows the review, 9 of 10', BUDGET.action * 3, async () => {
        await tab.fill(`document.getElementById('d-rent')`, '2000', 'Expected monthly rent', { commit: true });
        await tab.expect(`document.getElementById('pf-ctx-ev')?.textContent.trim() === 'Sample figures: 9 of 10'`, async () => `after the rent the line counts “${await tab.eval(`document.getElementById('pf-ctx-ev')?.textContent`)}”`);
        const r = await line();
        const review = await tab.eval(`((document.getElementById('pc-rests-text')?.textContent || '').match(/^(\\d+) inputs? /) || ['', ''])[1] + '|' + (document.querySelector('#pc-review-list > summary')?.textContent || '').replace(/\\s+/g, ' ')`);
        if (!/^9\|Review the defaults/.test(review) || r.what !== 'The deal on the calculator') throw new StepError(`the review reads “${review.trim().slice(0, 90)}”, the line names “${r.what}”`);
        if (await snap() !== before) throw new StepError('a figure typed on the calculator wrote to the saved work');
      });
      await step(j, tab, 'Resume in the Lab: the moves intact, the evidence 9 of 10, Save in the line gives the keyboard to the Lab’s Save', BUDGET.load + BUDGET.action, async () => {
        await tab.click(`document.getElementById('pf-resume')`, 'Resume in the Lab');
        await tab.expect(`State.view === 'propertyLab' && document.getElementById('pf-ctx')?.dataset.pfCtx === 'lab'`, async () => `Resume opened ${await tab.eval('State.view')}`, 8000);
        const r = await line();
        const b = JSON.parse(await tab.eval(`JSON.stringify({ price: labActive(LAB[labSubject]).work.price, route: dealRoute(labActive(LAB[labSubject]).work) })`));
        if (!(r.moves >= 2) || r.ev !== 'Sample figures: 9 of 10' || !r.save || b.price !== 540000 || b.route !== 'auction') throw new StepError(`back in the Lab the line reads ${said(r)}, B holds ${JSON.stringify(b)}`);
        await tab.click(`document.getElementById('pf-ctx-save')`, 'Save — the context line');
        await tab.expect(`document.activeElement?.id === 'lab-id-save'`, async () => `Save in the line gave the keyboard to ${await tab.eval(`document.activeElement?.id || document.activeElement?.tagName`)}`, 4000);
        if (await snap() !== before) throw new StepError('resuming wrote to storage');
      });
    },
  },
  /* ---- end journey-bar ---- */
  {
    /* ---- map ---- */
    /* THE KUCHING SCHEME MAP (the owner's decision of 12 Oct 2026;
       92-kuching-map.js). A fresh browser opens /property/areas/map: the
       map, or — where the browser draws no WebGL2 on graphics hardware, as
       a headless runner with no GPU — the locality diagram in its place,
       saying why; the list of every scheme either way, and the attribution.
       What the map draws holds no figure: each drawn feature a scheme's
       name, method and confidence, and, the map drawn, every source and
       layer on it. A placed scheme found in the list by its name, with its
       confidence label, its evidence and NAPIC's rows under it (a single
       observation said as one); shown, the panel names it and Escape gives
       focus back; and opened in the Scenario Lab: the Lab's column moved to
       the listed locality nearest it, a what-if — the calculator's deal and
       the saved work unchanged. Nothing here depends on the clock, the time
       zone, the locale or the font. */
    id: 'map', name: 'Property map: Kuching’s placed schemes from the list, positions only, opened in the Scenario Lab',
    outcomes: ['Open the Kuching scheme map: the map or the locality diagram in its place, the list and the attribution',
      'What the map draws holds no figure', 'Find a placed scheme in the list: its confidence, its evidence and NAPIC’s rows',
      'Open the Scenario Lab from it: the column on the nearest listed locality, nothing written'],
    async run(j, tab) {
      let pick = null;
      await step(j, tab, 'Open the Kuching scheme map: the map or the locality diagram in its place, the list and the attribution', BUDGET.load * 2, async () => {
        await tab.goto('/property/areas/map');
        await tab.expect(`State.view === 'areaMap' && typeof KM !== 'undefined'`, 'the map page did not open');
        await tab.expect(`KM.mode === 'map' || (KM.mode === 'fallback' && !!document.querySelector('#km-canvas svg[data-city="kuching"]'))`,
          async () => `the map neither drew nor fell back to the locality diagram: mode ${await tab.eval('KM.mode')}, “${await tab.eval(`document.getElementById('km-say')?.textContent || ''`)}”`, 30000);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ mode: KM.mode, why: KM.why, say: document.getElementById('km-say')?.textContent || '',
          items: document.querySelectorAll('#km-list .km-item').length, schemes: KM_DATA.schemes.length,
          credit: (document.querySelector('#km-box .km-attrib')?.textContent || '').replace(/\\s+/g, ' ').trim(),
          link: document.querySelector('#km-box .km-attrib a')?.getAttribute('href') || null })`));
        if (r.items !== r.schemes || r.items < 100) throw new StepError(`the list holds ${r.items} schemes, where the map knows ${r.schemes}`);
        if (r.credit !== '© OpenStreetMap contributors' || r.link !== 'https://www.openstreetmap.org/copyright') throw new StepError(`the map's attribution reads “${r.credit}” linked to ${r.link}`);
        /* The fallback said honestly: why the diagram is drawn instead. */
        if (r.mode === 'fallback' && !(r.why === 'webgl' ? /WebGL2/.test(r.say) : r.why === 'reduce' ? /reduced motion/.test(r.say) : /could not be drawn/.test(r.say)))
          throw new StepError(`the diagram is drawn in the map's place (${r.why}) and the box says “${r.say}”`);
        /* Which way it went, for the run's log (not the record). */
        if (process.env.JOURNEY_VERBOSE) console.log(`          map: ${r.mode === 'map' ? 'drawn with WebGL2' : `the locality diagram in its place (${r.why})`}`);
      });
      await step(j, tab, 'What the map draws holds no figure', BUDGET.action, async () => {
        const r = JSON.parse(await tab.eval(`(() => { const out = [];
          const scan = (feats, where) => feats.forEach(f => { const p = { ...f.properties }; const keys = Object.keys(p).sort().join(',');
            if (keys !== 'confidence,i,method,name') out.push(where + ': ' + keys); delete p.i;
            if (/RM\\s?\\d|\\d{1,3}(,\\d{3})+|price|rent|observation/i.test(JSON.stringify(p))) out.push(where + ': ' + JSON.stringify(p)); });
          const f = kmFeatures(); scan(f.areas.features, 'areas'); scan(f.points.features, 'points');
          let layers = 0;
          if (KM.mode === 'map' && KM.map) {
            const style = KM.map.getStyle();
            for (const [id, s] of Object.entries(style.sources)) if (id.startsWith('km-') && id !== 'km-heights' && s.data && typeof s.data === 'object') scan(s.data.features || [], id);
            for (const l of style.layers.filter(l => l.id.startsWith('km-'))) { layers++; const tf = JSON.stringify(l.layout?.['text-field'] ?? null);
              if (tf !== 'null' && tf !== JSON.stringify(['get', 'name'])) out.push(l.id + ' writes ' + tf); }
          }
          return JSON.stringify({ out, n: f.areas.features.length, layers }); })()`));
        if (r.out.length) throw new StepError(`a drawn feature or layer carries more than a position: ${r.out.slice(0, 3).join(' | ')}`);
        if (!r.n) throw new StepError('the map draws no placed scheme');
      });
      await step(j, tab, 'Find a placed scheme in the list: its confidence, its evidence and NAPIC’s rows', BUDGET.action * 3, async () => {
        await tab.expect(`!!napicDoc('Kuching')`, 'NAPIC’s Kuching file never loaded', 20000);
        pick = JSON.parse(await tab.eval(`JSON.stringify((() => { const s = KM_DATA.schemes.find(x => x.status === 'placed' && kmRowsOf(x.scheme).some(b => b.sampleSize === 1)) || KM_DATA.schemes.find(x => x.status === 'placed');
          return { name: s.scheme, id: kmIdOf(s), near: s.nearest.name, said: s.said, single: kmRowsOf(s.scheme).some(b => b.sampleSize === 1) }; })())`));
        await tab.fill(`document.getElementById('km-find')`, pick.name, 'Find a scheme');
        await tab.expect(`(() => { const li = document.getElementById(${JSON.stringify(pick.id)}); return !!li && !li.hidden && [...document.querySelectorAll('#km-list .km-item')].filter(x => !x.hidden).length < KM_DATA.schemes.length; })()`,
          'typing its name did not narrow the list to it');
        const r = JSON.parse(await tab.eval(`(() => { const li = document.getElementById(${JSON.stringify(pick.id)});
          return JSON.stringify({ chip: li.querySelector('.km-conf')?.textContent || '', ev: (li.querySelector('.km-ev')?.textContent || '').replace(/\\s+/g, ' ').trim(),
            figs: [...li.querySelectorAll('.km-fig')].map(x => x.textContent.replace(/\\s+/g, ' ').trim()) }); })()`));
        if (!/^(Named in OpenStreetMap|Its lanes carry the name)$/.test(r.chip)) throw new StepError(`“${pick.name}” carries the label “${r.chip}”, not a placement confidence`);
        if (r.ev !== pick.said) throw new StepError(`“${pick.name}” is listed with the evidence “${r.ev.slice(0, 120)}”`);
        if (!r.figs.length || !r.figs.every(t => /RM[\d,]+/.test(t))) throw new StepError(`NAPIC’s rows under “${pick.name}” read ${JSON.stringify(r.figs)}`);
        if (pick.single && !r.figs.some(t => /1 observation in NAPIC’s H1 2025 sample/.test(t))) throw new StepError(`a single observation under “${pick.name}” is not said as one: ${JSON.stringify(r.figs)}`);
        /* Shown: the panel names it, and Escape hands focus back. */
        await tab.click(`document.getElementById(${JSON.stringify(`${pick.id}-show`)})`, `Show ${pick.name} on the map`);
        await tab.expect(`KM.sel === ${JSON.stringify(pick.name)} && document.getElementById('km-panel-h')?.textContent === ${JSON.stringify(pick.name)} && document.activeElement?.id === 'km-panel-h'`,
          async () => `the panel reads “${await tab.eval(`document.getElementById('km-panel-h')?.textContent`)}” with focus on ${await tab.eval('document.activeElement?.id || document.activeElement?.tagName')}`);
        await tab.key('Escape');
        await tab.expect(`KM.sel === null && document.activeElement?.id === ${JSON.stringify(`${pick.id}-show`)}`,
          async () => `Escape left ${await tab.eval('KM.sel')} chosen, focus on ${await tab.eval('document.activeElement?.id || document.activeElement?.tagName')}`);
      });
      await step(j, tab, 'Open the Scenario Lab from it: the column on the nearest listed locality, nothing written', BUDGET.load + BUDGET.action, async () => {
        const before = await tab.eval(`JSON.stringify([store.read('deal', null), store.read('savedWork', null), pmAll().length])`);
        await tab.click(`document.getElementById(${JSON.stringify(`${pick.id}-lab`)})`, `Open the Scenario Lab on ${pick.near}`);
        await tab.expect(`State.view === 'propertyLab' && typeof labSubject !== 'undefined' && !!LAB[labSubject] && labActive(LAB[labSubject]).work.district === ${JSON.stringify(pick.near)}`,
          async () => `the Lab opened ${await tab.eval(`State.view === 'propertyLab' && LAB[labSubject] ? labActive(LAB[labSubject]).work.city + ' / ' + labActive(LAB[labSubject]).work.district : State.view`)}, not ${pick.near}`, 8000);
        const r = JSON.parse(await tab.eval(`JSON.stringify({ city: labActive(LAB[labSubject]).work.city, moves: labMoveCount(labActive(LAB[labSubject])) })`));
        if (r.city !== 'kuching' || !(r.moves >= 1)) throw new StepError(`the Lab's column is in ${r.city} with ${r.moves} moves — the place should be a what-if`);
        if (await tab.eval(`JSON.stringify([store.read('deal', null), store.read('savedWork', null), pmAll().length])`) !== before) throw new StepError('opening the scheme in the Lab wrote to the calculator’s deal or the saved work');
      });
    },
  },
  /* ---- end map ---- */
  {
    id: 'scanner', name: 'Scanner: build, save and evaluate a setup',
    /* Not the evaluate step: on the live site it passes by checking a
       refusal (gated), and a refusal proves no evaluation. */
    outcomes: ['Build a condition: price crosses above its 20-bar EMA, on AAPL', 'Save the setup', 'The setup’s page shows it'],
    async run(j, tab) {
      const synthetic = OWNER_MACHINE;
      /* THE DASHBOARD'S EXAMPLE (N5b; the owner's decision D14c). With no
         file open, /app/scanner shows the fixture setup evaluated on a
         generated series: labelled so and Illustrative, its three
         conditions in the engine's own words at bar 66 — the page's
         scanEvaluate on scanFixture, asked here in the same tab — each Held,
         series B Not held for RSI on a flat series; and its replay, moved
         bar by bar from 1 to 66 and by the arrow keys, holds the rule at bar
         66 and on no bar before it, Not held from bar 15, the first it can
         be decided on, to 65. Before the synthetic history below: an open
         history is a file open, and the dashboard is then the reader's. */
      await step(j, tab, 'The dashboard shows the example on a generated series', BUDGET.load, async () => {
        await tab.goto('/app/scanner');
        await tab.expect(`!!document.querySelector('main figure.scan-ex')`, 'the dashboard shows no example (figure.scan-ex)');
        const got = await tab.eval(`(() => {
          const f = document.querySelector('main figure.scan-ex');
          const fx = scanFixture(), s = scanNormaliseSetup(fx.setup), C = scanCache();
          const bars = (sym) => scanBars(fx.history, sym, { timeframe: '1D', now: fx.now, calendar: scanCalendar(fx.history, [], null) });
          const rA = scanEvaluate(s.ruleTree, bars('MATCH'), { cache: C }), rB = scanEvaluate(s.ruleTree, bars('FLAT'), { cache: C });
          const badge = f.querySelector('a.kind-badge.kind-illustrative');
          return { cap: (f.querySelector('figcaption')?.textContent || '').replace(/\\s+/g, ' ').trim(),
            badge: badge ? [badge.textContent.trim(), badge.getAttribute('href')] : null,
            rows: [...f.querySelectorAll('li.scan-ex-c')].map(li => [li.querySelector('.scan-ex-x')?.textContent.trim(), li.querySelector('.scan-ex-s')?.textContent.trim(), li.dataset.state]),
            want: rA.conditions.map(c => [c.text, { MET: 'Held', NOT_MET: 'Not held', UNAVAILABLE: 'Unavailable' }[c.state], c.state]),
            verdict: f.querySelector('.scan-ex-v')?.textContent.trim(), state: rA.state,
            b: (f.querySelector('.scan-ex-b')?.textContent || '').replace(/\\s+/g, ' ').trim(), bState: rB.state,
            note: f.querySelector('.scan-ex-note')?.textContent.trim(), text: f.innerText };
        })()`);
        if (!/^Example — generated series, not a market’s prices/.test(got.cap)) throw new StepError(`the example is captioned “${got.cap.slice(0, 80)}”`);
        if (!got.badge || got.badge[0] !== 'Illustrative' || got.badge[1] !== '/data-sources#kinds') throw new StepError('the example carries no Illustrative badge linking /data-sources#kinds');
        if (JSON.stringify(got.rows) !== JSON.stringify(got.want) || got.rows.length !== 3) throw new StepError(`the example's conditions read ${JSON.stringify(got.rows)}, where the engine says ${JSON.stringify(got.want)}`);
        if (got.verdict !== 'Held' || got.state !== 'MET') throw new StepError(`at bar 66 the example says “${got.verdict}”, the engine ${got.state}`);
        if (!got.b.endsWith('Not held; RSI cannot be computed on a flat series.') || got.bState !== 'NOT_MET') throw new StepError(`series B reads “${got.b}”`);
        if (got.note !== 'Shows how a rule is evaluated — not whether it works, and nothing about any market.') throw new StepError('the example does not say it shows how a rule is evaluated, not whether it works');
        if (/\b(approaching|watching|signal|buy|sell)\b|[0-9]{4}-[0-9]{2}-[0-9]{2}|US\$|\bRM\b|\$/i.test(got.text)) throw new StepError('the example shows a date, a currency or a word it may not');
      });
      await step(j, tab, 'Its replay holds the rule only at bar 66', BUDGET.action * 3, async () => {
        const seq = await tab.eval(`(() => {
          const r = document.querySelector('main figure.scan-ex input[type=range]');
          if (!r) return null;
          const out = [];
          for (let i = Number(r.min); i <= Number(r.max); i++) {
            r.value = String(i); r.dispatchEvent(new Event('input', { bubbles: true }));
            out.push(document.querySelector('main figure.scan-ex .scan-ex-v')?.dataset.state || '?');
          }
          return { min: r.min, max: r.max, out };
        })()`);
        if (!seq) throw new StepError('the example has no bar slider');
        const s = seq.out;
        if (seq.min !== '1' || seq.max !== '66' || s.length !== 66) throw new StepError(`the slider replays bars ${seq.min}–${seq.max}, not 1–66`);
        const held = s.map((x, i) => (x === 'MET' ? i + 1 : null)).filter(Boolean);
        if (held.join() !== '66') throw new StepError(`the replay holds the rule at bar${held.length === 1 ? '' : 's'} ${held.join(', ') || 'none'}, not at bar 66 alone`);
        if (!s.slice(14, 65).every(x => x === 'NOT_MET') || !s.slice(0, 14).every(x => x === 'UNAVAILABLE')) throw new StepError(`the replay's verdicts are ${s.map(x => x[0]).join('')}: not Unavailable to bar 14 and Not held from 15 to 65`);
        /* And by the keyboard, as a reader moves it. */
        await tab.click(`document.querySelector('main figure.scan-ex input[type=range]')`, 'The bar slider');
        const at = () => tab.eval(`[document.querySelector('main figure.scan-ex input[type=range]').value, document.querySelector('main figure.scan-ex .scan-ex-v').textContent.trim()].join(' ')`);
        await tab.eval(`(() => { const r = document.querySelector('main figure.scan-ex input[type=range]'); r.value = '66'; r.dispatchEvent(new Event('input', { bubbles: true })); r.focus(); })()`);
        await tab.key('ArrowLeft');
        const left = await at();
        await tab.key('ArrowRight');
        const right = await at();
        if (left !== '65 Not held' || right !== '66 Held') throw new StepError(`by the arrow keys the replay read “${left}” then “${right}”, not “65 Not held” then “66 Held”`);
      });
      /* THE FOUR STEPS (QT-D15-03, 28 Oct 2026). What works here — saving
         rules — told apart from what needs the worker on the reader's own
         computer: four steps under the head, in order, each with its own
         state; one primary, "Create a setup", in step 1; "Run locally" the
         closed details step 3 links to; the lede saying this website runs
         no scans and supplies no prices. A fresh browser: no setup, no
         price history, no run. */
      await step(j, tab, 'The dashboard’s four steps, in order, with their states', BUDGET.action, async () => {
        await tab.goto('/app/scanner');
        const got = await tab.eval(`(() => {
          const steps = [...document.querySelectorAll('main ol.scan-steps > li.scan-step')];
          const t = (n) => (n?.innerText || '').replace(/\\s+/g, ' ').trim();
          const fig = document.querySelector('main figure.scan-ex'), det = document.querySelector('main details#scan-run');
          const prim = [...document.querySelectorAll('main .btn-primary')];
          const link = steps[2]?.querySelector('a');
          return { titles: steps.map(li => t(li.querySelector('strong'))), states: steps.map(li => t(li.querySelector('.scan-step-s'))),
            badge2: t(steps[1]?.querySelector('.status-badge')), tag2: t(steps[1]?.querySelector('.scan-step-tag')),
            prim: prim.map(t), primIn1: prim.length === 1 && !!steps[0]?.contains(prim[0]),
            detOpen: det ? det.open : null, detSum: t(det?.querySelector('summary')), detCmd: /node scanner\\/scan\\.mjs/.test(det?.textContent || ''),
            link: link ? link.getAttribute('href') : null, lede: t(document.querySelector('main .page-lede')) + ' ' + t(document.querySelector('main .page-note')),
            before: !!(steps[3] && fig && det && (steps[3].compareDocumentPosition(det) & Node.DOCUMENT_POSITION_FOLLOWING) && (steps[3].compareDocumentPosition(fig) & Node.DOCUMENT_POSITION_FOLLOWING)) };
        })()`);
        const want = ['Create a rule setup', 'Price history', 'Run locally', 'Review recorded results'];
        if (JSON.stringify(got.titles) !== JSON.stringify(want)) throw new StepError(`the steps read ${JSON.stringify(got.titles)}, not ${want.join(' → ')}`);
        if (!/^None yet\b/.test(got.states[0])) throw new StepError(`step 1 reads “${got.states[0]}”, not “None yet” on a fresh browser`);
        /* The 30 Oct 2026 audit: step 2 is "You supply it · None supplied —
           this site ships no prices" with a line on what the worker reads,
           and no red Unavailable badge (it was one). */
        if (got.badge2 || got.tag2 !== 'You supply it' || !/None supplied — this site ships no prices/.test(got.states[1]) || /\b0\b/.test(got.states[1])) throw new StepError(`step 2 reads “${got.states[1]}” (tag “${got.tag2}”, badge “${got.badge2}”), not “You supply it” and “None supplied — this site ships no prices” with no badge — and never a 0`);
        if (!/Not available to download yet/.test(got.states[2])) throw new StepError(`step 3 reads “${got.states[2]}”`);
        if (!/^No scan recorded\b/.test(got.states[3])) throw new StepError(`step 4 reads “${got.states[3]}”, not “No scan recorded”`);
        if (got.prim.length !== 1 || got.prim[0] !== 'Create a setup' || !got.primIn1) throw new StepError(`the page’s primary buttons are ${JSON.stringify(got.prim)}: not one, “Create a setup”, in step 1`);
        if (got.detOpen !== false || got.detSum !== 'Advanced: run locally' || !got.detCmd) throw new StepError(`“Advanced: run locally” is ${JSON.stringify({ open: got.detOpen, summary: got.detSum, commands: got.detCmd })}: not a closed details holding the commands`);
        if (got.link !== '#scan-run') throw new StepError(`step 3 links to ${got.link}, not #scan-run`);
        if (!/does not run scans or supply prices/.test(got.lede) || !/not available to download yet/.test(got.lede)) throw new StepError(`the lede reads “${got.lede.slice(0, 120)}”`);
        if (!got.before) throw new StepError('the four steps do not come before “Run locally” and the example');
        /* Step 3 opens the details it names. */
        await tab.click(`document.querySelector('main ol.scan-steps > li:nth-child(3) a')`, 'Step 3’s “Run locally” link');
        await tab.expect(`document.querySelector('main details#scan-run')?.open === true`, 'step 3’s link did not open “Run locally”', 2000);
      });
      if (synthetic) {
        /* LOCAL ONLY: a price history made in the page, from the engine's own
           fixture (a quiet series, a drift down, then a close through its
           averages), dated back from the session the engine expects to be
           held now, so the series is current and its last bar is the match.
           It is served to the page in place of data/price-history.json; the
           real file, if there is one, is never read. */
        await step(j, tab, 'Prepare a synthetic price history (local run only)', BUDGET.load, async () => {
          await tab.goto('/privacy', { data: false });
          tab.history = await tab.eval(`(() => {
            const { history } = scanFixture();
            const closes = Object.values(history.series.MATCH), vols = Object.values(history.volume.MATCH);
            const mk = scanRegistry(scanRegistryList()).get('AAPL')?.market || null;
            const expected = scanExpectedLastSession(scanWeekdayCalendar(mk), mk, new Date().toISOString());
            const dates = [];
            for (let d = expected; dates.length < closes.length; d = scanAddDays(d, -1)) if (scanWeekday(d) >= 1 && scanWeekday(d) <= 5) dates.unshift(d);
            const s = (arr) => Object.fromEntries(dates.map((d, i) => [d, arr[i]]));
            return JSON.stringify({ generated: new Date().toISOString(), source: 'synthetic — journeys.mjs, from the engine fixture', series: { AAPL: s(closes) }, volume: { AAPL: s(vols) } });
          })()`);
        });
      }
      const setupName = 'Journey check EMA 20 cross';
      await step(j, tab, 'Open the setup builder', BUDGET.load, () => tab.goto('/app/scanner/setups/new'));
      await step(j, tab, 'Build a condition: price crosses above its 20-bar EMA, on AAPL', BUDGET.action * 2, async () => {
        await tab.fill(`document.querySelector('main input[aria-label="Name"]')`, setupName, 'The setup’s name');
        await tab.fill(`[...document.querySelectorAll('main input')].find(n => /^Instruments/.test(n.getAttribute('aria-label') || ''))`, 'AAPL', 'The instruments');
        await tab.fill(`[...document.querySelectorAll('main input[type=number]')].find(n => /^Condition 1: right side (?!multiplier|value)/.test(n.getAttribute('aria-label') || ''))`, '20', 'The average’s length');
        await tab.expect(`/crosses above/i.test(document.querySelector('main .scan-prose')?.textContent || '') && /EMA\\s?20\\b/.test(document.querySelector('main .scan-prose')?.textContent || '')`,
          async () => `the condition reads “${await tab.eval(`document.querySelector('main .scan-prose')?.textContent || ''`)}”`);
        await tab.expect(`/^Ready to save/.test(document.querySelector('main .scan-status')?.textContent || '')`,
          async () => `the builder is not ready to save: ${await tab.eval(`document.querySelector('main .scan-status')?.textContent || ''`)} ${await tab.eval(`document.querySelector('main .scan-problems-all')?.innerText || ''`)}`);
      });
      await step(j, tab, 'Save the setup', BUDGET.action, async () => {
        await tab.click(`[...document.querySelectorAll('main button')].find(b => b.getAttribute('aria-label') === 'Save as version 1')`, 'Save');
        await tab.expect(`State.view === 'scannerSetup'`, async () => `Save did not open the setup's page (${await tab.eval(`document.getElementById('toast')?.textContent || State.view`)})`);
      });
      await step(j, tab, 'The setup’s page shows it', BUDGET.action, async () => {
        await tab.expect(`(document.querySelector('main h1')?.textContent || '').includes(${JSON.stringify(setupName)})`, 'the setup page is not headed with the setup’s name');
        const t = await tab.text();
        if (!/v1/.test(t)) throw new StepError('the setup page shows no version 1');
        if (!/crosses above/i.test(t) || !/EMA|exponential/i.test(t)) throw new StepError('the setup page does not show the condition that was saved');
        /* The condition as it was built, length and all: a save that kept the
           builder's default 50-bar average shows "crosses above" and "EMA"
           too, and on the deployed site nothing after this step would see
           the difference. */
        if (!/crosses above (the )?EMA\s?20\b/i.test(t)) {
          const said = (t.match(/[^\n]*crosses above[^\n]*/i) || [''])[0].trim();
          throw new StepError(`the setup page shows the condition as “${said.slice(0, 80)}”, not the 20-bar EMA that was built`);
        }
      });
      await step(j, tab, synthetic ? 'Evaluate it: a match on the synthetic history' : 'Evaluate it: the page says there is no price history here', BUDGET.action * 2, async () => {
        await tab.click(`[...document.querySelectorAll('main a')].find(a => a.textContent.trim() === 'Edit')`, 'Edit');
        await tab.expect(`State.view === 'scannerSetupEdit'`, 'Edit did not open the setup in the builder');
        const test = `[...document.querySelectorAll('main button')].find(b => b.getAttribute('aria-label') === 'Test against your history (not recorded)')`;
        await tab.expect(`!!(${test})`, 'the setup offers no way to evaluate it');
        const disabled = await tab.eval(`(${test}).disabled`);
        if (!synthetic) {
          /* No worker, no history, on the deployed site: the truthful answer
             is that there is nothing to evaluate here, said beside the
             control that cannot run. */
          if (!disabled) throw new StepError('Test is offered where no price history is loaded');
          const said = await tab.text();
          if (!/No price history is loaded here/.test(said)) throw new StepError('Test is switched off and the page does not say why');
          return;
        }
        if (disabled) throw new StepError('Test is switched off although a price history is loaded');
        await tab.click(test, 'Test against your history');
        await tab.expect(`/\\b1 match\\b/.test(document.querySelector('main .scan-test-out')?.innerText || '') && /\\bAAPL\\b/.test(document.querySelector('main .scan-test-out')?.innerText || '')`,
          async () => `the evaluation did not show the match: ${(await tab.text('.scan-test-out')).slice(0, 240).replace(/\s+/g, ' ')}`);
      /* On the deployed site the step passes by checking a refusal, and is
         recorded as gated: it proves the page says why it cannot evaluate,
         not that an evaluation ran (N1b). */
      }, synthetic ? undefined : { gated: 'no prices ship' });
      /* After a save (and after the evaluation, on the dashboard again), step 1 counts it (QT-D15-03, 28 Oct 2026). */
      await step(j, tab, 'The dashboard’s first step counts the saved setup', BUDGET.load, async () => {
        await tab.goto('/app/scanner');
        await tab.expect(`/^1 saved in this browser/.test(document.querySelector('main ol.scan-steps > li.scan-step .scan-step-s')?.textContent.trim() || '')`,
          async () => `step 1 reads “${await tab.eval(`document.querySelector('main ol.scan-steps > li.scan-step .scan-step-s')?.textContent.trim() || ''`)}”, not “1 saved in this browser”`);
        const prim = await tab.eval(`[...document.querySelectorAll('main .btn-primary')].map(b => b.textContent.trim()).join('|')`);
        if (prim !== 'Create a setup') throw new StepError(`the primary buttons are “${prim}”, not “Create a setup” alone`);
      });
    },
  },
  {
    /* THE RETURN JOURNEY (plan item 6.2; the owner's decision D12, 8 Oct
       2026). /app is the returning reader's workspace, in two variants:
       - a company opened, then /app: on a first visit its "Recently opened"
         row names it, and one press opens it again;
       - a property saved, then the homepage: "Open workspace" (the first
         press) opens My Dashboard with the reader's work first — the five
         counts, "Saved properties" reading 1 — and its "Continue" (the
         second) reopens the property in the Scenario Lab, by name.
       Nothing but this browser's own storage is written; Apple is a filed
       company, the same on every site. */
    id: 'return', name: 'Workspace: a returning reader resumes in two presses',
    outcomes: ['Its “Recently opened” row opens Apple', 'Saved properties tile reads 1', 'Continue reopens it: the second press'],
    async run(j, tab) {
      const name = `Return journey ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      await step(j, tab, 'Open Apple’s company page', BUDGET.load, async () => {
        await tab.goto('/company/aapl-apple-inc');
        await tab.expect(`State.view === 'research' && /Apple/i.test(document.querySelector('main h1')?.textContent || '')`, 'the address did not open Apple’s company page');
      });
      await step(j, tab, 'Open My Dashboard: a first visit', BUDGET.load, async () => {
        await tab.goto('/app');
        await tab.expect(`State.view === 'home' && !!document.querySelector('#views .dash-start')`, 'My Dashboard is not the first visit\'s, with nothing of the reader\'s saved');
      });
      await step(j, tab, 'Its “Recently opened” row opens Apple', BUDGET.action, async () => {
        const row = `document.querySelector('#views li[data-sec="recent"] a[href]')`;
        const said = await tab.eval(`(${row})?.textContent.replace(/\\s+/g, ' ').trim() || null`);
        if (!said) throw new StepError('the first visit lists no “Recently opened” row that is a link');
        if (!/AAPL/.test(said) || !/Apple/.test(said)) throw new StepError(`the “Recently opened” row reads “${said.slice(0, 120)}”, not Apple`);
        await tab.click(row, 'The “Recently opened” row');
        await tab.expect(`State.view === 'research' && /^\\/company\\/aapl/.test(location.pathname) && /Apple/i.test(document.querySelector('main h1')?.textContent || '')`,
          async () => `the row opened ${await tab.eval('location.pathname')}, not Apple’s company page`);
      });
      /* A property of the reader's own: a price typed in (one holding only
         the sample inputs is a sample, never counted as theirs). */
      await step(j, tab, 'Save a property of your own', BUDGET.load + BUDGET.action * 2, async () => {
        await tab.goto('/property/calculator');
        const price = `(() => { const l = [...document.querySelectorAll('main label[for]')].find(x => /^Purchase price/.test(x.textContent.trim())); return l ? document.getElementById(l.htmlFor) : null; })()`;
        await tab.fill(price, '615000', 'The purchase price', { commit: true });
        await sleep(300);
        await saveByNameForm(tab, byText('main button', '/^Save this (property|deal)$/'), 'Save this property', name);
        await tab.expect(`/Saved/.test(document.getElementById('toast')?.textContent || '') && pmAll().some(r => r.name === ${JSON.stringify(name)})`, `the property “${name}” was not saved`, 4000);
      });
      await step(j, tab, 'Open the homepage', BUDGET.load, () => tab.goto('/'));
      await step(j, tab, 'Press “Open workspace”: the reader’s work first', BUDGET.action, async () => {
        await tab.click(visible('a.pub-cta'), 'The header’s “Open workspace”');
        await tab.expect(`State.view === 'home' && location.pathname === '/app' && !document.getElementById('views').hasAttribute('data-served') && document.querySelectorAll('#views .dash-tile').length === 5`,
          async () => `“Open workspace” opened ${await tab.eval('location.pathname')} without the five counts`);
        /* (QT-D15-01, 28 Oct 2026) Continue is the first block under the heading, and the counts come before the three product cards. */
        const order = await tab.eval(`(() => { const t = document.querySelector('#views .dash-tiles'), s = document.querySelector('#views .dash-tools'), d = document.querySelector('#views .dash');
          return { start: !!document.querySelector('#views .dash-start'), before: !s || !!(t.compareDocumentPosition(s) & Node.DOCUMENT_POSITION_FOLLOWING),
            contFirst: d.children[1]?.classList.contains('dash-cont-card'), primaries: document.querySelectorAll('#views .btn-primary').length }; })()`);
        if (order.start || !order.before || !order.contFirst || order.primaries !== 1) throw new StepError(`the reader's work is not first: the first-visit cards ${order.start ? 'are shown' : 'come before the counts'}, Continue first ${order.contFirst}, ${order.primaries} primary buttons`);
      });
      await step(j, tab, 'Saved properties tile reads 1', BUDGET.action, async () => {
        const tiles = await tab.eval(`Object.fromEntries([...document.querySelectorAll('#views .dash-tile')].map(t => [t.dataset.tile, { v: t.querySelector('.dash-tile-v')?.textContent.trim(), sub: t.querySelector('.ls-card-sub')?.textContent.trim(), href: t.getAttribute('href') }]))`);
        const p = tiles.properties;
        if (!p || p.v !== '1') throw new StepError(`the Saved properties tile reads ${JSON.stringify(p?.v ?? null)}, not 1`);
        if (!p.sub.includes(name)) throw new StepError(`the Saved properties tile names “${p.sub}”, not “${name}”`);
        if (tiles.recent?.v !== 'AAPL' || !/^\/company\/aapl/.test(tiles.recent?.href || '')) throw new StepError(`the Recently opened count reads ${JSON.stringify(tiles.recent)}, not Apple`);
        const row = await tab.eval(`(document.querySelector('#views .dash-row-first')?.textContent || '').replace(/\\s+/g, ' ')`);
        if (!/Saved property/.test(row) || /Tool snapshot/i.test(row) || !row.includes(name)) throw new StepError(`the row Continue sits on reads “${row.slice(0, 120)}”, not the saved property`);
      });
      await step(j, tab, 'Continue reopens it: the second press', BUDGET.load, async () => {
        await tab.click(`document.querySelector('#views .dash-row-first .dash-continue')`, '“Continue”');
        const id = await tab.eval(`pmAll().find(r => r.name === ${JSON.stringify(name)})?.id || null`);
        await tab.expect(`State.view === 'propertyLab' && location.pathname === '/property' && new URLSearchParams(location.search).get('model') === ${JSON.stringify(id)}`,
          async () => `“Continue” opened ${await tab.eval('location.pathname + location.search')} (${await tab.eval('State.view')}), not the saved property in the Scenario Lab`);
        await tab.expect(`(document.getElementById('lab-status')?.textContent || '').includes(${JSON.stringify(name)})`,
          async () => `the Lab's identity line reads “${(await tab.eval(`document.getElementById('lab-status')?.textContent || ''`)).trim().slice(0, 100)}”, not “${name}”`);
      });
    },
  },
  /* ─── THE TOOLS' OWN JOBS (plan item 6.5; the owner's decision D15) ──────
     Twelve Live badges were proven by nothing but a landing. Each journey
     below does what a group of them is for and checks the result it must
     produce, as the tool's own statusNote (35-ui.js TOOLS) says it: a
     contract entered and its obligation worked out, chart evidence recorded
     and read, the reports that work prints opened; a comparable recorded
     and listed with what it rests on, a locality recorded and shaded, a
     property recorded and listed; an investment case written and checked,
     a price threshold crossed and listed, a holding listed with its
     return; closes pasted, listed and exported, the scanner's settings
     kept. Every one runs on what the deployed site serves — the filed
     statements, the illustrative set and its sample prices, the locality
     positions — and writes nothing but this browser's own storage, which
     goes with its context. */
  {
    id: 'records', name: 'Tools’ records: a Cash Wheel contract and Trading Index evidence, printed from Print & share',
    outcomes: ['Enter a contract: the obligation, the shortfall and the payoff at expiry', 'Reserve the cash: the put reads cash-secured',
      'Load the §14 worked example: it returns 38, 35 and 77', 'Record a stronger daily price structure: the trend regime rises and the change is logged',
      'Print & share lists the contract, the trend evidence and Apple', 'The Cash Wheel’s decision record opens from Print & share with the contract’s figures',
      'The Trading Index’s decision record opens from Print & share with the evidence’s figures', 'Apple’s research report opens from Print & share'],
    async run(j, tab) {
      const fig = (labels) => tab.eval(`(${FIGURE})(${JSON.stringify(labels)})`);
      /* The contract, and what it must come to — worked by hand, not by the
         page: one contract of 100 shares at a US$40 strike is a US$4,000
         obligation (no assignment fees); a US$1.25 credit a share less a
         US$1 commission is US$124 received; at zero the shares lose the
         whole US$4,000 less that US$124, US$3,876. With US$3,000 reserved
         the put is US$1,000 short; with US$5,000, US$1,000 beyond. */
      const CONTRACT = [['contractMultiplier', 100], ['contracts', 1], ['putStrike', 40], ['putCredit', 1.25], ['openCommission', 1], ['openFees', 0], ['assignmentFees', 0], ['eligibleCashUsd', 3000]];
      const usd = (v) => tab.eval(`fmtMoney(${v}, 'USD')`);
      const coverRow = `[...document.querySelectorAll('main table.dt tbody tr')].find(tr => tr.cells[0]?.textContent.trim() === 'Cash secures the put')?.cells[4]?.textContent.trim() || null`;
      await step(j, tab, 'Open the Cash Wheel', BUDGET.load, async () => {
        await tab.goto('/us-options/wheel');
        await tab.expect(`State.view === 'wheel' && !!document.getElementById('w-putStrike')`, async () => `/us-options/wheel opened ${await tab.eval('State.view')}, not the Cash Wheel and its contract`);
        /* A fresh browser holds no contract, and the page says so rather
           than drawing a payoff of nothing. */
        if (!(await tab.text()).includes('Nothing entered yet')) throw new StepError('before any contract is entered the page does not say that nothing is entered yet');
      });
      await step(j, tab, 'Enter a contract: the obligation, the shortfall and the payoff at expiry', BUDGET.action * 4, async () => {
        for (const [k, v] of CONTRACT) await tab.fill(`document.getElementById('w-${k}')`, String(v), `The contract's ${k}`, { commit: true });
        const [ob, short, worst] = [await usd(4000), await usd(1000), await usd(3876)];
        await tab.expect(`(${FIGURE})(['Full assignment cash'])?.value === ${JSON.stringify(ob)}`,
          async () => `one contract of 100 shares at a US$40 strike: the full assignment cash reads ${(await fig(['Full assignment cash']))?.value || 'nothing'}, not ${ob}`, 4000);
        const down = await fig(['Maximum modelled downside']);
        if (down?.value !== worst) throw new StepError(`the maximum modelled downside reads ${down?.value || 'nothing'}, not ${worst} (US$4,000 less the US$124 received)`);
        const text = await tab.text();
        if (!text.includes(`Short by ${short}`)) throw new StepError(`with US$3,000 reserved against a US$4,000 obligation the page does not say it is short by ${short}`);
        const chip = await tab.eval(coverRow);
        if (chip !== 'Not cash-secured') throw new StepError(`the collateral check reads “${chip || 'nothing'}”, not “Not cash-secured”`);
        const payoff = await tab.eval(`(() => { const h = [...document.querySelectorAll('main .card h3, main .card .h-card')].find(n => n.textContent.trim() === 'What this pays, at expiry');
          const card = h?.closest('.card'); return card ? [...card.querySelectorAll('svg')].reduce((a, s) => a + s.querySelectorAll('path, polyline, line').length, 0) : null; })()`);
        if (!payoff) throw new StepError(payoff === null ? 'no payoff at expiry is drawn for the contract' : 'the payoff at expiry is drawn with no line');
      });
      await step(j, tab, 'Reserve the cash: the put reads cash-secured', BUDGET.action, async () => {
        await tab.fill(`document.getElementById('w-eligibleCashUsd')`, '5000', 'The cash reserved', { commit: true });
        await tab.expect(`${coverRow} === 'Cash-secured'`, async () => `with US$5,000 reserved the collateral check reads “${await tab.eval(coverRow) || 'nothing'}”`, 4000);
        const beyond = await usd(1000);
        if (!(await tab.text()).includes(`Fully secured, with ${beyond} beyond the obligation`)) throw new StepError(`the page does not say the put is fully secured with ${beyond} beyond the obligation`);
      });
      /* The specification's own fixture (§14), which the page says returns
         38, 35 and 77; then one reading of the reader's own, which makes it
         their evidence rather than the example. */
      let regime = null;
      await step(j, tab, 'Open the Trading Index', BUDGET.load, async () => {
        await tab.goto('/research/trading-index');
        await tab.expect(`State.view === 'tradingIndex' && !!document.getElementById('q-load-worked')`, async () => `/research/trading-index opened ${await tab.eval('State.view')}, not the Trading Index`);
      });
      const three = async () => [await fig(['Trend regime']), await fig(['First-tranche readiness']), await fig(['Screenshot confidence'])].map(x => x?.value ?? null);
      await step(j, tab, 'Load the §14 worked example: it returns 38, 35 and 77', BUDGET.action, async () => {
        await tab.click(`document.getElementById('q-load-worked')`, 'Load the §14 worked example');
        await tab.expect(`(${FIGURE})(['Trend regime'])?.value === '38'`, async () => `the worked example's trend regime reads ${(await three())[0] ?? 'nothing'}, not 38`, 4000);
        const got = await three();
        if (got.join() !== '38,35,77') throw new StepError(`the worked example returns ${got.map(v => v ?? '—').join(', ')}, not 38, 35 and 77`);
      });
      await step(j, tab, 'Record a stronger daily price structure: the trend regime rises and the change is logged', BUDGET.action * 2, async () => {
        const was = await tab.eval(`JSON.stringify(State.qtti.timeframes.daily.priceStructure)`);
        if (was !== '{"state":"analyst","value":65}') throw new StepError(`the worked example's daily price structure is ${was}, not the analyst's 65`);
        await tab.choose(`document.getElementById('q-daily-priceStructure')`, 'strong_bullish', 'The daily price structure');
        await tab.expect(`Number((${FIGURE})(['Trend regime'])?.value) > 38`, async () => `a daily price structure raised from 65 to 100 left the trend regime at ${(await three())[0] ?? 'nothing'}`, 4000);
        const r = await tab.eval(`(() => { const run = qttiRun(State.qtti); const log = State.qtti.corrections || [];
          return { regime: run.regime, last: log[log.length - 1] || null, saved: JSON.stringify(store.read('qttiPlan', null)?.timeframes?.daily?.priceStructure || null) }; })()`);
        regime = (await three())[0];
        if (String(r.regime) !== regime) throw new StepError(`the page shows a trend regime of ${regime}, the index's own run ${r.regime}`);
        if (!r.last || !/Daily/.test(r.last.field) || !/Price structure/.test(r.last.field) || !/65/.test(String(r.last.oldValue)) || !/100/.test(String(r.last.newValue))) throw new StepError(`the change is not logged as the daily price structure going from 65 to 100: ${JSON.stringify(r.last)}`);
        if (r.saved !== '{"state":"strong_bullish","value":null}') throw new StepError(`the evidence kept in this browser reads ${r.saved}, not the strong bullish reading recorded`);
      });
      await step(j, tab, 'Open Apple’s company page', BUDGET.load, async () => {
        await tab.goto('/company/aapl-apple-inc');
        await tab.expect(`State.view === 'research' && /Apple/i.test(document.querySelector('main h1')?.textContent || '')`, 'the address did not open Apple’s company page');
      });
      const row = (id) => `document.querySelector('main li.rp-row[data-id=${JSON.stringify(id)}]')`;
      const toReports = async () => {
        await tab.goto('/my/reports');
        await tab.expect(`State.view === 'reports' && !!document.getElementById('rp-records')`, async () => `/my/reports opened ${await tab.eval('State.view')}, not Print & share`);
      };
      await step(j, tab, 'Print & share lists the contract, the trend evidence and Apple', BUDGET.load, async () => {
        await toReports();
        const got = await tab.eval(`[${['wheel', 'tradingIndex', 'AAPL-SEC'].map(row).join(', ')}].map(li => li ? (li.querySelector('.rp-name')?.textContent || '') + ' | ' + (li.querySelector('.metaline')?.textContent || '') + ' | ' + [...li.querySelectorAll('.rp-acts a, .rp-acts button')].map(a => a.getAttribute('aria-label') || a.textContent.trim()).join(', ') : null)`);
        const strike = await usd(40);
        if (!got[0] || !got[0].startsWith('Unnamed contract — cash-secured put and covered call | ') || !got[0].includes(`Put strike ${strike}`) || !got[0].includes('Decision record — Cash Wheel contract'))
          throw new StepError(`Print & share lists the Cash Wheel's contract as “${got[0] || 'nothing'}”`);
        const sym = await tab.eval(`State.qtti.symbol`);
        if (!got[1] || !got[1].startsWith(`${sym} — trend evidence | `) || !got[1].includes(`Decision record — Trading Index, ${sym}`)) throw new StepError(`Print & share lists the Trading Index evidence as “${got[1] || 'nothing'}”, with no decision record to open`);
        if (!got[2] || !got[2].startsWith('Apple Inc. | ') || !got[2].includes('Research report — Apple Inc.')) throw new StepError(`Print & share lists Apple as “${got[2] || 'nothing'}”, with no research report to open`);
      });
      await step(j, tab, 'The Cash Wheel’s decision record opens from Print & share with the contract’s figures', BUDGET.load, async () => {
        await tab.click(`document.getElementById('rp-rec-wheel')`, 'Decision record — Cash Wheel contract');
        await tab.expect(`State.view === 'decisionRecord' && /^Unnamed contract — cash-secured put and covered call$/.test(document.querySelector('main .decision-record h1')?.textContent.trim() || '')`,
          async () => `the Cash Wheel's decision record opened ${await tab.eval('location.pathname')} headed “${await tab.eval(`document.querySelector('main h1')?.textContent || ''`)}”`);
        const figs = await tab.eval(`Object.fromEntries([...document.querySelectorAll('main .decision-record .dr-fig')].map(f => [f.querySelector('.caption')?.textContent.trim(), f.querySelector('.dr-fig-v')?.textContent.trim()]))`);
        const want = { 'Cash to secure': await usd(4000), 'Premium received': await usd(124), 'Worst case at zero': await usd(3876) };
        const off = Object.entries(want).filter(([k, v]) => figs[k] !== v).map(([k, v]) => `${k} ${figs[k] || 'missing'} (not ${v})`);
        if (off.length) throw new StepError(`the record's figures are not the contract's: ${off.join('; ')}`);
        if (!await tab.eval(`[...document.querySelectorAll('main .decision-record svg')].some(s => s.querySelectorAll('path, polyline, line').length)`)) throw new StepError('the record draws no payoff at expiry');
      });
      await step(j, tab, 'The Trading Index’s decision record opens from Print & share with the evidence’s figures', BUDGET.load + BUDGET.action, async () => {
        await toReports();
        await tab.click(`document.getElementById('rp-rec-tradingIndex')`, 'Decision record — Trading Index');
        const sym = await tab.eval(`State.qtti.symbol`);
        await tab.expect(`State.view === 'decisionRecord' && (document.querySelector('main .decision-record h1')?.textContent.trim() || '') === ${JSON.stringify(`${sym} — trend evidence`)}`,
          async () => `the Trading Index's decision record is headed “${await tab.eval(`document.querySelector('main h1')?.textContent || ''`)}”`);
        const figs = await tab.eval(`Object.fromEntries([...document.querySelectorAll('main .decision-record .dr-fig')].map(f => [f.querySelector('.caption')?.textContent.trim(), f.querySelector('.dr-fig-v')?.textContent.trim()]))`);
        if (figs['Trend regime'] !== regime || figs['Screenshot confidence'] !== '77' || !/^\d+$/.test(figs['First-tranche readiness'] || ''))
          throw new StepError(`the record reads ${JSON.stringify(figs)}, not the trend regime ${regime} and the confidence 77 recorded`);
      });
      await step(j, tab, 'Apple’s research report opens from Print & share', BUDGET.load + BUDGET.action, async () => {
        await toReports();
        await tab.click(`document.querySelector('main a[aria-label="Research report — Apple Inc."]')`, 'Research report — Apple Inc.');
        await tab.expect(`State.view === 'researchReport' && /^\\/company\\/aapl[^/]*\\/report$/.test(location.pathname) && /Apple Inc\\./.test(document.querySelector('main h1')?.textContent || '')`,
          async () => `the research report link opened ${await tab.eval('location.pathname')} (${await tab.eval('State.view')})`);
      });
    },
  },
  {
    id: 'registers', name: 'Property registers: a comparable recorded, a locality shaded, a property listed',
    outcomes: ['Record a transaction and a rent: each listed with what it rests on', 'Record Tabuan’s flood exposure: its point is shaded, an unrecorded one stays hollow',
      'Shade by achieved rent: the rent recorded for Tabuan shades it', 'Record a property: it is listed with what is known and what is not', 'It is still listed after a reload'],
    async run(j, tab) {
      const PLACE = 'Tabuan';
      const REF = 'Journey check — tenancy agreement JC-1';
      /* Two rows as a reader pastes them: a sale on a verified transaction,
         sourced and not yet reviewed (Awaiting review), and an achieved rent
         they supplied themselves (Sourced — you supplied). */
      const CSV = ['city,area,propertyType,address,kind,value,date,evidence,sourceRef,sqft',
        `kuching,${PLACE},Condominium,Journey check unit A,sold-price,480000,2026-09-15,verified,${REF},1100`,
        `kuching,${PLACE},Condominium,Journey check unit B,let-rent,2100,2026-09-20,user,${REF},`].join('\n');
      await step(j, tab, 'Open the comparables register: empty', BUDGET.load, async () => {
        await tab.goto('/property/comparables');
        await tab.expect(`State.view === 'comparables' && !!document.getElementById('register-import')`, async () => `/property/comparables opened ${await tab.eval('State.view')}, not the register`);
        const n = await tab.eval(`(State.observations || []).length`);
        if (n) throw new StepError(`a fresh browser's register holds ${n} records`);
      });
      await step(j, tab, 'Record a transaction and a rent: each listed with what it rests on', BUDGET.action * 4, async () => {
        await tab.click(`document.getElementById('register-import')`, 'Import');
        await tab.expect(`document.querySelector('#drawer')?.dataset.open === '1' && !!document.querySelector('#drawer textarea')`, 'Import opened nothing to paste into');
        await tab.fill(`document.querySelector('#drawer textarea')`, CSV, 'The paste');
        await tab.click(byText('#drawer button', '/^Check this paste$/'), 'Check this paste');
        await tab.expect(`/\\b2 would be added\\./.test(document.querySelector('#drawer')?.innerText || '')`, async () => `the check says “${(await tab.text('#drawer')).replace(/\s+/g, ' ').slice(-200)}”, not that 2 would be added`, 4000);
        await tab.click(byText('#drawer button', '/^Import 2 records$/'), 'Import 2 records');
        await tab.expect(`(State.observations || []).length === 2 && document.querySelectorAll('main table.register-dt tbody tr').length === 2`, 'the two records are not listed in the register', 4000);
        const rows = await tab.eval(`[...document.querySelectorAll('main table.register-dt tbody tr')].map(tr => [...tr.cells].slice(0, 10).map(td => td.textContent.replace(/\\s+/g, ' ').trim()))`);
        const want = [
          ['Awaiting review', 'Transacted price', '480,000', null, null, null, `${PLACE}, Kuching`, 'Journey check unit A', '2026-09-15', REF],
          ['Sourced — you supplied', 'Achieved rent', '2,100 /month', '—', '—', null, `${PLACE}, Kuching`, 'Journey check unit B', '2026-09-20', REF],
        ];
        for (const w of want) {
          const r = rows.find(x => x[1] === w[1]);
          if (!r) throw new StepError(`the register lists no ${w[1].toLowerCase()} — it lists: ${rows.map(x => x[1]).join(', ')}`);
          const off = w.map((v, i) => (v === null || r[i] === v ? null : `${['standing', 'what', 'amount', 'area', 'rate', 'ownership', 'where', 'address', 'date', 'source'][i]} “${r[i]}”, not “${v}”`)).filter(Boolean);
          if (off.length) throw new StepError(`the ${w[1].toLowerCase()} is listed with ${off.join('; ')}`);
        }
        /* The sale's rate is its price over the floor area typed: RM480,000
           over 1,100 sq ft. */
        const sale = rows.find(x => x[1] === 'Transacted price');
        const rate = await tab.eval(`fmtMoney(480000 / 1100, 'MYR', rateDp('sqft')) + '/' + areaUnit('sqft').short`);
        if (sale[4] !== rate) throw new StepError(`the sale's rate reads “${sale[4]}”, not ${rate} (RM480,000 over 1,100 sq ft)`);
      });
      /* A locality's point on the map, as drawn: the marks on its own
         centre (not the hit circle, not the count badge beside it). */
      const point = (n) => tab.eval(`(() => { const g = document.querySelector('main svg[data-city="kuching"] g[data-area=${JSON.stringify(n)}]'); if (!g) return null;
        const cs = [...g.querySelectorAll('circle')], hit = cs[0];
        const marks = cs.slice(1).filter(c => c.getAttribute('cx') === hit.getAttribute('cx') && c.getAttribute('cy') === hit.getAttribute('cy'));
        return { label: g.getAttribute('aria-label') || '', filled: marks.some(c => !['none', 'transparent'].includes(c.getAttribute('fill'))),
          hollow: marks.some(c => c.getAttribute('fill') === 'none' && c.getAttribute('stroke-dasharray') === '3 2') }; })()`);
      const OTHER = 'City centre';
      await step(j, tab, 'Open the area screen: Kuching’s localities, each unrecorded one hollow', BUDGET.load, async () => {
        await tab.goto('/property/areas');
        await tab.expect(`State.view === 'areas' && !!document.querySelector('main svg[data-city="kuching"] g[data-area=${JSON.stringify(PLACE)}]')`,
          async () => `the area screen draws no map of Kuching with ${PLACE} on it (${await tab.eval(`geoLoadState`)})`);
        for (const n of [PLACE, OTHER]) {
          const p = await point(n);
          if (!p?.hollow || p.filled || !/Flood exposure: not recorded/.test(p.label)) throw new StepError(`with nothing recorded, ${n}'s point is ${p ? (p.filled ? 'shaded' : 'not drawn hollow') : 'not drawn'} (“${p?.label.slice(0, 90) || ''}”)`);
        }
      });
      await step(j, tab, 'Record Tabuan’s flood exposure: its point is shaded, an unrecorded one stays hollow', BUDGET.action * 4, async () => {
        await tab.click(`document.getElementById('area-rec-${PLACE}')`, `Record — ${PLACE}`);
        await tab.expect(`!!document.getElementById('ar-flood') && !!document.getElementById('ar-flood-save')`, `Record opened no recorder for ${PLACE}`);
        await tab.choose(`document.getElementById('ar-flood')`, 'occasional', 'The flood classification');
        await tab.choose(`document.getElementById('ar-flood-src')`, 'council', 'Where it was established');
        await tab.fill(`document.getElementById('ar-flood-ref')`, 'Journey check — council flood record', 'The reference');
        await tab.click(`document.getElementById('ar-flood-save')`, 'Save — flood exposure');
        await tab.expect(`/^Flood recorded for ${PLACE}/.test(document.getElementById('toast')?.textContent || '')`, async () => `Save said “${await tab.eval(`document.getElementById('toast')?.textContent || 'nothing'`)}”`, 4000);
        await tab.expect(`(() => { const g = document.querySelector('main svg[data-city="kuching"] g[data-area=${JSON.stringify(PLACE)}]'); return !!g && /Flood exposure: Occasional/.test(g.getAttribute('aria-label') || ''); })()`,
          async () => `${PLACE}'s point is labelled “${(await point(PLACE))?.label.slice(0, 120) || 'nothing'}” after its flood exposure was saved`, 4000);
        const p = await point(PLACE), o = await point(OTHER);
        if (!p.filled || p.hollow) throw new StepError(`${PLACE}, recorded, is not shaded on the map`);
        if (!o?.hollow || o.filled) throw new StepError(`${OTHER}, with nothing recorded, is ${o?.filled ? 'shaded' : 'not drawn hollow'} beside it`);
        const cell = await tab.eval(`(() => { const tr = [...document.querySelectorAll('main table.dt tbody tr')].find(r => r.querySelector('th')?.textContent.trim() === ${JSON.stringify(PLACE)}); return tr?.cells[1]?.textContent.trim() || null; })()`);
        if (cell !== 'Occasional') throw new StepError(`the table's flood cell for ${PLACE} reads “${cell || 'nothing'}”, not Occasional`);
      });
      await step(j, tab, 'Shade by achieved rent: the rent recorded for Tabuan shades it', BUDGET.action, async () => {
        await tab.click(`document.getElementById('af-layer-achievedRent')`, 'Shade by — Achieved rent');
        const rent = await tab.eval(`fmtMoney(2100, 'MYR', 0)`);
        await tab.expect(`(() => { const g = document.querySelector('main svg[data-city="kuching"] g[data-area=${JSON.stringify(PLACE)}]'); return !!g && (g.getAttribute('aria-label') || '').includes(${JSON.stringify(`Achieved rent, median: ${rent}`)}); })()`,
          async () => `shaded by achieved rent, ${PLACE}'s point is labelled “${(await point(PLACE))?.label.slice(0, 120) || 'nothing'}”, not its recorded ${rent}`, 4000);
        const p = await point(PLACE), o = await point(OTHER);
        if (!p.filled) throw new StepError(`the rent recorded for ${PLACE} does not shade it`);
        if (!o?.hollow || o.filled) throw new StepError(`${OTHER}, with no rent recorded, is not drawn hollow`);
      });
      const NAME = `Journey check ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`;
      const card = `document.getElementById('opp-0-name')?.closest('.card')`;
      const readCard = () => tab.eval(`(() => { const c = ${card}; if (!c) return null;
        return { name: document.getElementById('opp-0-name').textContent.trim(), where: c.querySelector('.metaline')?.textContent.trim(),
          chips: [...c.querySelectorAll('.chip')].map(x => x.textContent.trim()),
          kv: Object.fromEntries([...c.querySelectorAll('dl.kv dt')].map(dt => [dt.textContent.trim(), dt.nextElementSibling?.textContent.trim()])) }; })()`);
      await step(j, tab, 'Open the opportunity register: empty', BUDGET.load, async () => {
        await tab.goto('/property/opportunities');
        await tab.expect(`State.view === 'opportunities' && !!document.getElementById('opp-empty') && !!document.getElementById('opp-add')`, async () => `/property/opportunities opened ${await tab.eval('State.view')}, not an empty register`);
      });
      await step(j, tab, 'Record a property: it is listed with what is known and what is not', BUDGET.action * 4, async () => {
        await tab.fill(`document.getElementById('opp-new-name')`, NAME, 'Project or address');
        await tab.choose(`document.getElementById('opp-new-city')`, 'kuching', 'City');
        await tab.choose(`document.getElementById('opp-new-district')`, PLACE, 'Area or district');
        await tab.choose(`document.getElementById('opp-new-type')`, 'Condominium', 'Property type');
        await tab.fill(`document.getElementById('opp-new-askingPrice')`, '450000', 'Asking price');
        await tab.fill(`document.getElementById('opp-new-sqft')`, '1100', 'Built-up area');
        await tab.fill(`document.getElementById('opp-new-source')`, 'Journey check — agent call', 'Where you found it');
        await tab.click(`document.getElementById('opp-add')`, 'Add to register');
        await tab.expect(`(document.getElementById('opp-0-name')?.textContent || '').trim() === ${JSON.stringify(NAME)}`, `“${NAME}” is not listed in the register`, 4000);
        const c = await readCard();
        const day = await tab.eval(`State.opportunities[0]?.capturedAt || ''`);
        const asking = await tab.eval(`fmtAmount(450000, 'MYR')`);
        const want = { where: `Kuching · ${PLACE} · Condominium`, chips: ['Captured', 'Availability never checked', `Recorded ${day}`],
          kv: { 'Asking price': asking, 'Your negotiated price': 'none', 'Bank valuation': 'not obtained', 'Registered valuer': 'not obtained' } };
        if (c.where !== want.where) throw new StepError(`the property is placed “${c.where}”, not “${want.where}”`);
        const noChip = want.chips.filter(x => !c.chips.includes(x));
        if (noChip.length || !/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new StepError(`the property's card does not say ${noChip.join(', ')} (it says ${c.chips.join(', ')})`);
        const off = Object.entries(want.kv).filter(([k, v]) => c.kv[k] !== v).map(([k, v]) => `${k} “${c.kv[k] ?? 'missing'}”, not “${v}”`);
        if (off.length) throw new StepError(`what is known and not known reads: ${off.join('; ')}`);
      });
      await step(j, tab, 'It is still listed after a reload', BUDGET.load, async () => {
        await tab.goto('/property/opportunities');
        const c = await readCard();
        if (c?.name !== NAME) throw new StepError(`after a reload the register lists ${c ? `“${c.name}”` : 'nothing'}, not “${NAME}”`);
      });
    },
  },
  {
    id: 'cases', name: 'Investment case, alerts and portfolio: a case checked, a threshold crossed, a holding listed',
    /* From an empty workspace of the reader's own: no sample case, alert,
       portfolio or list (a fresh browser is given samples, and a sample is
       not the reader's work). Tenaga, of the illustrative set, carries a
       sample price on every site, so its case can be checked against a
       price and a threshold crossed. */
    storage: () => ({ theses: [], priceAlerts: [], portfolios: [{ id: 'pf-user', name: 'My portfolio', cash: 0, cashCcy: 'MYR', holdings: [] }],
      watchlists: [{ id: 'wl-journey', name: 'Journey list', ids: [], added: {}, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), schema: 2 }], wlActive: 'wl-journey' }),
    outcomes: ['Start a case: it is listed, its condition checked against the latest data held', 'Write the case in a sentence: kept after a reload',
      'My Alerts lists the case’s breached condition as research, with its source period', 'Set a price threshold: crossed, and listed with its source once price moves are shown',
      'Add a holding: listed, its price return worked from its cost, its case marked written'],
    async run(j, tab) {
      const CO = 'TENAGA';
      let breached = null, thesisId = null;
      await step(j, tab, 'Open Tenaga’s investment case tab', BUDGET.load, async () => {
        await tab.goto('/research');
        const path = await tab.eval(`BY_ID.get(${JSON.stringify(CO)}) ? companyPath(BY_ID.get(${JSON.stringify(CO)}).c) : null`);
        if (!path) throw new StepError(`${CO} is not among the companies loaded`);
        await tab.goto(`${path}?tab=thesis`);
        await tab.expect(`State.view === 'research' && State.ticker === ${JSON.stringify(CO)} && !!(${byText('main button', '/^Start an investment case$/')})`, async () => `${path}?tab=thesis opened ${await tab.eval('State.view')} with no “Start an investment case”`);
      });
      const condRow = `(() => { const tr = [...document.querySelectorAll('main table.dt tbody tr')].find(r => /base-case model estimate/.test(r.cells[0]?.textContent || '')); return tr ? [...tr.cells].map(td => td.textContent.replace(/\\s+/g, ' ').trim()) : null; })()`;
      await step(j, tab, 'Start a case: it is listed, its condition checked against the latest data held', BUDGET.action * 2, async () => {
        await tab.click(byText('main button', '/^Start an investment case$/'), 'Start an investment case');
        await tab.expect(`State.view === 'thesis' && location.pathname === '/my/theses' && [...document.querySelectorAll('main h3.h-card')].some(h => h.textContent.trim() === ${JSON.stringify(CO)})`, `“Start an investment case” did not list a case on ${CO} under My investment cases`);
        thesisId = await tab.eval(`State.theses.find(t => t.ticker === ${JSON.stringify(CO)})?.id || null`);
        const r = await tab.eval(condRow);
        if (!r) throw new StepError('the case lists no condition to check');
        /* The condition is "more than 15% above the base-case estimate": its
           current value, as the page states it, decides the state the page
           must give — breached above 15, not breached at or below. */
        const m = /^([+−-]?\d+(?:\.\d+)?)%$/.exec(r[2].replace('−', '-'));
        if (!m) throw new StepError(`the condition's current value reads “${r[2]}” — Tenaga carries a sample price, so it can be checked`);
        breached = Number(m[1]) > 15;
        if (r[1] !== '> 15.0%') throw new StepError(`the condition's threshold reads “${r[1]}”, not “> 15.0%”`);
        if (breached ? r[4] !== 'Breached' : !['Approaching threshold', 'Within threshold', 'Data stale'].includes(r[4])) throw new StepError(`at ${r[2]} against a threshold of more than 15% the condition reads “${r[4]}”`);
        const tile = await figureValue(tab, 'Conditions breached');
        if (tile !== (breached ? '1' : '0')) throw new StepError(`the Conditions breached tile reads ${tile}, with the condition ${breached ? '' : 'not '}breached`);
      });
      const CASE = 'Journey check: a regulated utility whose returns follow the tariff it is allowed.';
      await step(j, tab, 'Write the case in a sentence: kept after a reload', BUDGET.load + BUDGET.action * 2, async () => {
        await tab.click(`document.getElementById(${JSON.stringify(`thesis-edit-${thesisId}`)})`, 'Edit');
        await tab.expect(`document.querySelector('#drawer')?.dataset.open === '1' && !!document.getElementById('th-oneLine')`, 'Edit opened no editor');
        await tab.fill(`document.getElementById('th-oneLine')`, CASE, 'The one-sentence investment case');
        await tab.click(byText('#drawer button', '/^Save$/'), 'Save');
        await tab.expect(`/^Investment case saved/.test(document.getElementById('toast')?.textContent || '') && (document.querySelector('main')?.innerText || '').includes(${JSON.stringify(CASE)})`, 'Save did not show the case on its card', 4000);
        await tab.goto('/my/theses');
        if (!(await tab.text()).includes(CASE)) throw new StepError('after a reload the case no longer reads as written');
      });
      /* A research alert, by a test of its title. */
      const item = (test) => `[...document.querySelectorAll('#al-research .noteitem')].map(n => ({ title: n.querySelector('.row > span:first-child')?.textContent.trim() || '', chip: n.querySelector('.row .chip')?.textContent.trim() || '', text: n.innerText.replace(/\\s+/g, ' ') })).find(x => (${test})(x.title)) || null`;
      await step(j, tab, 'My Alerts lists the case’s breached condition as research, with its source period', BUDGET.load, async () => {
        await tab.goto('/my/alerts');
        await tab.expect(`State.view === 'alerts' && !!document.getElementById('al-research')`, async () => `/my/alerts opened ${await tab.eval('State.view')}`);
        /* The case was started by the button, so its one condition is the tool's
           suggestion and the alert says so (QT-D08-01). */
        const it = await tab.eval(item(`t => /^${CO}\\b.* — suggested condition breached, not yet confirmed by you$/.test(t)`));
        if (!breached) { if (it) throw new StepError('My Alerts lists a breach of a condition the case shows as not breached'); return; }
        if (!it) throw new StepError(`My Alerts lists no research alert for the breached condition on ${CO}`);
        if (it.chip !== 'Case condition') throw new StepError(`the breach is labelled “${it.chip}”, not as a case condition`);
        if (!/FY\d{4} reported · /.test(it.text) || !/against the tool’s suggested threshold of > 15\.0%/.test(it.text)) throw new StepError(`the breach does not give its source period and the threshold: ${it.text.slice(0, 200)}`);
      });
      await step(j, tab, 'Set a price threshold: crossed, and listed with its source once price moves are shown', BUDGET.action * 4, async () => {
        const add = `(() => { const h = [...document.querySelectorAll('main .card-hd h3, main .card-hd .h-card')].find(n => /^Price alerts — /.test(n.textContent.trim())); return h ? [...h.closest('.card').querySelectorAll('button')].find(b => /Add$/.test(b.textContent.trim())) : null; })()`;
        await tab.click(add, 'Price alerts — Add');
        await tab.expect(`document.querySelector('#drawer')?.dataset.open === '1' && !!document.getElementById('pa-co')`, 'Add opened no price alert');
        await tab.choose(`document.getElementById('pa-co')`, CO, 'The company');
        await tab.choose(`document.getElementById('pa-op')`, '>', 'Trigger when the price is');
        await tab.fill(`document.getElementById('pa-price')`, '7', 'The price', { commit: true });
        await tab.click(byText('#drawer button', '/^Add alert$/'), 'Add alert');
        await tab.expect(`/^Price alert set/.test(document.getElementById('toast')?.textContent || '')`, async () => `Add alert said “${await tab.eval(`document.getElementById('toast')?.textContent || 'nothing'`)}”`, 4000);
        const px = await tab.eval(`BY_ID.get(${JSON.stringify(CO)}).c.px.p`);
        if (!(px > 7)) throw new StepError(`${CO}'s sample price is ${px}, not above the RM7 threshold`);
        const rowSaid = await tab.eval(`(() => { const h = [...document.querySelectorAll('main .card-hd h3, main .card-hd .h-card')].find(n => /^Price alerts — /.test(n.textContent.trim()));
          const r = h ? [...h.closest('.card').querySelectorAll('.row')].find(x => x.textContent.includes(${JSON.stringify(CO)})) : null; return r ? r.innerText.replace(/\\s+/g, ' ') : null; })()`);
        const at = await tab.eval(`fmtMoney(7, 'MYR')`);
        if (!rowSaid || !rowSaid.includes(`> ${at}`) || !rowSaid.includes('Crossed · Price move is off')) throw new StepError(`the alert is listed as “${rowSaid || 'nothing'}”, not crossed above ${at} with price moves off`);
        if (await tab.eval(item(`t => / is above /.test(t)`))) throw new StepError('with price moves switched off, the research feed lists the crossed threshold');
        await tab.click(`document.getElementById('ak-on-price')`, 'Alert types — Price move');
        const title = `${CO}${await tab.eval(`illusText(BY_ID.get(${JSON.stringify(CO)}).c)`)} is above ${at}`;
        await tab.expect(`!!(${item(`t => t === ${JSON.stringify(title)}`)})`, `with price moves shown, the research feed does not list “${title}”`, 4000);
        const it = await tab.eval(item(`t => t === ${JSON.stringify(title)}`));
        const now = await tab.eval(`fmtMoney(${px}, 'MYR')`);
        if (it.chip !== 'Price move' || !it.text.includes(`Now ${now}.`) || !/ · threshold set by you/.test(it.text)) throw new StepError(`the crossed threshold is listed as “${it.text.slice(0, 220)}”`);
      });
      await step(j, tab, 'Scanner matches: the page says the scanner’s record cannot be seen here', BUDGET.action, async () => {
        const said = await tab.eval(`[document.getElementById('al-scanner')?.innerText || '', document.getElementById('al-kind-scanner')?.textContent || '']`);
        if (!said[0].includes('The scanner’s record cannot be seen from here') || !/no record here/.test(said[1])) throw new StepError(`with no scanner record here the page says “${said[0].replace(/\s+/g, ' ').slice(0, 160)}”`);
      }, { gated: 'no scanner record ships' });
      await step(j, tab, 'Add a holding: listed, its price return worked from its cost, its case marked written', BUDGET.load + BUDGET.action * 3, async () => {
        /* A ringgit portfolio, said rather than assumed: the reporting
           currency defaults from the browser's time zone (05-plans.js), and
           the production run's runner is on UTC, where it is the US dollar —
           a ringgit holding there rightly shows its currency effect. */
        await tab.eval(`(store.write('baseCcy', 'MYR'), State.baseCcy = 'MYR', true)`);
        await tab.goto('/my/portfolio');
        await tab.expect(`State.view === 'portfolio' && /This portfolio is empty/.test(document.querySelector('main')?.innerText || '')`, 'the reader’s own portfolio does not start empty');
        await tab.click(byText('main button', '/Add holding$/'), 'Add holding');
        await tab.expect(`document.querySelector('#drawer')?.dataset.open === '1' && !!document.getElementById('hd-co')`, 'Add holding opened nothing');
        await tab.choose(`document.getElementById('hd-co')`, CO, 'The company');
        await tab.fill(`document.getElementById('hd-qty')`, '100', 'The quantity', { commit: true });
        await tab.fill(`document.getElementById('hd-cost')`, '12', 'The cost per share', { commit: true });
        await tab.click(byText('#drawer button', '/^Add holding$/'), 'Add holding — in the drawer');
        await tab.expect(`/^Holding added/.test(document.getElementById('toast')?.textContent || '')`, async () => `Add holding said “${await tab.eval(`document.getElementById('toast')?.textContent || 'nothing'`)}”`, 4000);
        const r = await tab.eval(`(() => { const tr = [...document.querySelectorAll('main table.dt tbody tr')].find(x => x.cells[0]?.textContent.includes(${JSON.stringify(CO)})); return tr ? [...tr.cells].map(td => td.textContent.replace(/\\s+/g, ' ').trim()) : null; })()`);
        if (!r) throw new StepError(`the holdings list no ${CO}`);
        /* Bought at RM12 a share, priced at the sample close: the price
           return is (close − 12) ÷ 12, and 100 shares are worth 100 × close. */
        const px = await tab.eval(`BY_ID.get(${JSON.stringify(CO)}).c.px.p`);
        const ret = await tab.eval(`withSign(${(px - 12) / 12 * 100}, 1)`);
        if (r[1] !== '100') throw new StepError(`the holding's quantity reads “${r[1]}”, not 100`);
        if (r[4] !== ret) throw new StepError(`bought at RM12 and priced at RM${px}, the price return reads “${r[4]}”, not ${ret}`);
        if (r[5] !== 'same currency') throw new StepError(`a ringgit holding in a ringgit portfolio shows a currency effect of “${r[5]}”`);
        if (r[10] !== 'Written') throw new StepError(`the holding's thesis column reads “${r[10]}”, with the case on ${CO} written`);
        const value = await figureValue(tab, 'Portfolio value'), want = await tab.eval(`fmtAmount(${100 * px}, 'MYR')`);
        if (value !== want) throw new StepError(`the portfolio value reads ${value}, not ${want} (100 shares at RM${px})`);
      });
    },
  },
  {
    id: 'settings', name: 'Your data and settings: closes pasted, listed and exported; scanner settings kept',
    outcomes: ['Paste closes: read, and listed once the page reloads', 'Export: the prices, and everything you have made, carry the closes',
      'Change three scanner settings: each holds after a reload'],
    async run(j, tab) {
      const SYM = '1155';
      const CLOSES = [['2026-09-29', 10.8], ['2026-09-30', 10.84], ['2026-10-01', 10.9], ['2026-10-02', 10.88], ['2026-10-05', 10.92]];
      const same = (series) => !!series && Object.keys(series).length === CLOSES.length && CLOSES.every(([d, v]) => series[d] === v);
      await step(j, tab, 'Open Your data & settings', BUDGET.load, async () => {
        await tab.goto('/my/data');
        await tab.expect(`State.view === 'userdata' && !!document.querySelector('main textarea[aria-label="Paste closes"]')`, async () => `/my/data opened ${await tab.eval('State.view')}, with nowhere to paste closes`);
      });
      await step(j, tab, 'Paste closes: read, and listed once the page reloads', BUDGET.load + BUDGET.action * 3, async () => {
        await tab.fill(`document.getElementById('ud-sym')`, SYM, 'The symbol');
        await tab.fill(`document.querySelector('main textarea[aria-label="Paste closes"]')`, CLOSES.map(([d, v]) => `${d},${v}`).join('\n'), 'The closes');
        await tab.click(byText('main button', '/^Read what I pasted$/'), 'Read what I pasted');
        await tab.expect(`/\\b5 closes read across 1 symbol\\./.test(document.querySelector('main')?.innerText || '')`, 'the page does not say it read 5 closes for 1 symbol', 4000);
        await tab.eval('window.__journeyMark = 1');
        await tab.click(byText('main button', '/^Reload to apply$/'), 'Reload to apply');
        await tab.expect(`!window.__journeyMark && document.readyState === 'complete' && typeof State !== 'undefined' && State.view === 'userdata' && typeof realPending !== 'undefined' && !realPending`, 'the page did not come back after “Reload to apply”', 30000);
        const row = await tab.eval(`(() => { const tr = [...document.querySelectorAll('main table.dt tbody tr')].find(r => r.cells[0]?.textContent.trim() === ${JSON.stringify(SYM)}); return tr ? [...tr.cells].slice(0, 5).map(td => td.textContent.trim()) : null; })()`);
        if (!row) throw new StepError(`after the reload, “Loaded now” lists no ${SYM}`);
        const name = await tab.eval(`(instruments?.instruments || []).find(x => x.symbol === ${JSON.stringify(SYM)})?.name || 'not in the instrument registry'`);
        const want = [SYM, name, '5', CLOSES[0][0], CLOSES[CLOSES.length - 1][0]];
        if (row.join(' | ') !== want.join(' | ')) throw new StepError(`“Loaded now” lists ${row.join(' | ')}, not ${want.join(' | ')}`);
      });
      await step(j, tab, 'Export: the prices, and everything you have made, carry the closes', BUDGET.action * 3, async () => {
        await tab.keepDownloads();
        let n = await tab.downloads();
        await tab.click(byText('main button', '/^Export these prices$/'), 'Export these prices');
        await tab.expect(`(window.__journeyBlobs || []).length > ${n}`, '“Export these prices” handed over no file', 4000);
        let doc = null;
        try { doc = JSON.parse(await tab.lastDownload(n)); } catch { /* said below */ }
        if (!same(doc?.series?.[SYM])) throw new StepError(`the exported prices carry ${JSON.stringify(doc?.series?.[SYM] ?? null).slice(0, 160)}, not the 5 closes pasted`);
        const held = await tab.eval(`(() => { const dt = [...document.querySelectorAll('main dl.kv dt')].find(d => d.textContent.trim() === 'Price series you pasted'); return dt?.nextElementSibling?.textContent.trim() || null; })()`);
        if (held !== 'saved') throw new StepError(`“Everything you have made” lists the pasted series as ${held ? `“${held}”` : 'nothing'}`);
        n = await tab.downloads();
        await tab.click(byText('main button', '/^Export everything$/'), 'Export everything');
        await tab.expect(`(window.__journeyBlobs || []).length > ${n}`, '“Export everything” handed over no file', 4000);
        doc = null;
        try { doc = JSON.parse(await tab.lastDownload(n)); } catch { /* said below */ }
        if (doc?.format !== 'quantum-tradeworks/user-data' || !same(doc?.data?.userData?.series?.[SYM])) throw new StepError(`“Export everything” is ${doc ? `a ${doc.format} file whose pasted series are ${JSON.stringify(doc.data?.userData?.series ?? null).slice(0, 120)}` : 'not a JSON file'}`);
      });
      const sel = (label) => `document.querySelector(${JSON.stringify(`main select[aria-label="${label}"]`)})`;
      const box = `document.querySelector('main input[type=checkbox][aria-label="Show the unread count in the navigation"]')`;
      const read = () => tab.eval(`({ page: (${sel('Alerts per page')})?.value, precision: (${sel('Recorded values')})?.value, count: (${box})?.checked, kept: scanPrefsRead() })`);
      await step(j, tab, 'Open the scanner’s settings', BUDGET.load, async () => {
        await tab.goto('/app/scanner/settings');
        await tab.expect(`State.view === 'scannerSettings' && !!(${sel('Alerts per page')}) && !!(${box})`, async () => `/app/scanner/settings opened ${await tab.eval('State.view')}, without its settings`);
        const r = await read();
        if (r.page === '100' || r.precision === 'rounded' || r.count === false) throw new StepError(`a fresh browser's settings already read ${JSON.stringify(r)}`);
      });
      await step(j, tab, 'Change three scanner settings: each holds after a reload', BUDGET.load + BUDGET.action * 3, async () => {
        await tab.choose(sel('Alerts per page'), '100', 'Alerts per page');
        await tab.expect(`/^Saved in this browser/.test(document.getElementById('toast')?.textContent || '')`, 'changing a setting did not say it was saved', 4000);
        await tab.choose(sel('Recorded values'), 'rounded', 'Recorded values');
        await tab.click(box, 'Show the unread count in the navigation');
        await tab.expect(`(${box})?.checked === false`, 'the unread count could not be switched off');
        await tab.goto('/app/scanner/settings');
        const r = await read();
        if (r.page !== '100' || r.precision !== 'rounded' || r.count !== false) throw new StepError(`after a reload the settings read ${r.page} alerts a page, ${r.precision} values and the unread count ${r.count ? 'on' : 'off'} — not 100, rounded and off`);
        if (r.kept.pageSize !== 100 || r.kept.precision !== 'rounded' || r.kept.inApp !== false) throw new StepError(`this browser keeps ${JSON.stringify(r.kept)}, not the three settings changed`);
      });
    },
  },
  {
    /* BACKUP AND RESTORE (the 10 Oct 2026 audit, #8). Saved work lives in
       this browser and nowhere else, so the one copy that survives a cleared
       browser is the file "Export everything" hands over. Representative
       work, made by the app's own hand — a watchlist, an investment case, a
       price alert, a comparable with its source and date, a saved property
       with a scenario, a Scenario Lab comparison of the two, a saved
       equities comparison and two settings — is exported as a reader
       exports it: the button pressed, the file saved by the browser into a
       folder of the journey's own and read back from disk. The browser is
       cleared, as a new one is; the file is chosen in "Restore from a file"
       and restored; and again: each item back, once, as it was exported. The
       page says when it was exported, and that nothing has changed since.
       The folder is deleted at the end. */
    id: 'backup', name: 'Backup and restore: your work exported, the browser cleared, the file imported twice — each item back once',
    outcomes: ['Export everything: the file holds each item, and the page says when', 'Import the file: each item back, once', 'Import it again: nothing doubled', 'Reopen the restored property: A and B as saved, its version shown, not a sample'],
    async run(j, tab) {
      const dir = join(tmpdir(), `qt-backup-journey-${process.pid}-${Date.now()}`);
      mkdirSync(dir, { recursive: true });
      const NAMES = `({ lists: State.watchlists.filter(x => x.name === 'Backup journey list').length, cases: State.theses.filter(x => x.id === 't-backup-1').length,
        alerts: State.priceAlerts.filter(x => x.id === 'pa-backup-1').length, comparables: State.observations.filter(x => x.sourceRef === 'SPA ref BJ-0814').length,
        properties: pmAll().filter(x => x.name === 'Backup journey property').length,
        scenarios: pmAll().filter(x => x.name === 'Backup journey property').flatMap(x => x.scenarios || []).filter(s => s.name === 'Backup journey: lower rent').length,
        labComparisons: labComparisons().filter(x => x.name === 'Backup journey lab comparison').length, comparisons: loadComparisons().filter(x => x.name === 'Backup journey compare set').length })`;
      const SETTINGS = `({ withholding: State.wht?.US, baseCcy: store.read('baseCcy', null), provenance: (() => { const o = State.observations.find(x => x.sourceRef === 'SPA ref BJ-0814'); return o ? [o.date, o.sourceName, o.evidence].join(' · ') : null; })() })`;
      const LINE = `(document.querySelector('#views [data-backup-line]')?.textContent || '')`;
      const each = (names, n) => Object.entries(names || {}).filter(([, v]) => v !== n).map(([k, v]) => `${k} ${v}`);
      let file = null, doc = null;
      try {
        await step(j, tab, 'Save representative items', BUDGET.load * 2, async () => {
          await tab.goto('/my/data');
          const made = await tab.eval(`(async () => { const w = (ms) => new Promise(r => setTimeout(r, ms)); const at = new Date().toISOString();
            const r = wlCreate('Backup journey list'); if (!r.ok) return 'the watchlist was refused: ' + r.why; wlAdd(r.watchlist.id, 'MSFT-SEC');
            State.theses = [...State.theses, { id: 't-backup-1', ticker: 'MSFT-SEC', oneLine: 'Backup journey case.', quality: '', valCase: '', catalysts: [], risks: [], conds: [], horizon: '3–5 years', review: '2026-12-01', conf: 'Medium', questions: [], created: '2026-10-01' }]; saveTheses();
            State.priceAlerts = [...State.priceAlerts, { id: 'pa-backup-1', ticker: 'MSFT-SEC', op: '>', price: 600, note: 'Backup journey alert', updatedAt: at }]; store.write('priceAlerts', State.priceAlerts);
            addObservation({ district: 'Kuching', locality: 'Tabuan Jaya', date: '2026-08-14', price: 498000, sqft: 1250, propertyType: 'Terrace', sourceRef: 'SPA ref BJ-0814', sourceName: 'Own record', evidence: 'verified' });
            const rec = pmNewRecord({ ...pmSampleDeal(), price: 512000, rent: 2300, touched: { price: true, rent: true } }, 'Backup journey property', at);
            if (!persistWork([rec, ...loadWork()])) return 'the property was not kept';
            const sc = pmAddScenario(rec.id, { rent: 2100 }, 'Backup journey: lower rent'); if (!sc) return 'the scenario was not kept';
            store.write('labComparisons', [{ id: 'lc-backup-1', name: 'Backup journey lab comparison', model: rec.id, cols: ['pm:' + rec.id, 'pm:' + rec.id + '/' + sc.id], lens: LAB_LENS_DEFAULT, metric: 'yield', createdAt: at }, ...labComparisons()]);
            State.wht = { ...State.wht, US: 15 }; store.write('wht', State.wht); store.write('baseCcy', 'USD');
            navigate('/compare?companies=AAPL-SEC,MSFT-SEC'); await w(500);
            if (!saveComparison('Backup journey compare set')) return 'the comparison was not saved';
            return true; })()`);
          if (made !== true) throw new StepError(made || 'the work could not be made');
          await tab.goto('/my/data');
          const names = await tab.eval(NAMES);
          if (each(names, 1).length) throw new StepError(`the work made is not each held once: ${each(names, 1).join(', ')}`);
          const line = await tab.eval(LINE);
          if (!/^Never exported — \d+ items of yours are only in this browser$/.test(line)) throw new StepError(`before any export the backup line reads “${line}”`);
        });
        await step(j, tab, 'Export everything: the file holds each item, and the page says when', BUDGET.action * 3, async () => {
          await tab.downloadInto(dir);
          await tab.click(byText('main button', '/^Export everything$/'), 'Export everything');
          const t0 = Date.now();
          while (Date.now() - t0 < 10000) {
            const got = readdirSync(dir).filter(f => /^quantum-tradeworks-\d{4}-\d\d-\d\d\.json$/.test(f));
            if (got.length) { file = join(dir, got[0]); break; }
            await sleep(150);
          }
          if (!file) throw new StepError(`“Export everything” saved no file (the folder holds ${readdirSync(dir).join(', ') || 'nothing'})`);
          await sleep(300);
          try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new StepError(`the file saved is not JSON: ${e.message}`); }
          if (doc.format !== 'quantum-tradeworks/user-data') throw new StepError(`the file saved is “${doc.format}”, not an Export everything file`);
          const d = doc.data || {};
          const missing = [
            !(d.watchlists || []).some(x => x.name === 'Backup journey list' && (x.ids || []).includes('MSFT-SEC')) && 'the watchlist',
            !(d.theses || []).some(x => x.id === 't-backup-1') && 'the investment case',
            !(d.priceAlerts || []).some(x => x.id === 'pa-backup-1') && 'the price alert',
            !(d.observations || []).some(x => x.sourceRef === 'SPA ref BJ-0814' && x.date === '2026-08-14' && x.sourceName === 'Own record') && 'the comparable with its source and date',
            !(d.savedWork || []).some(x => x.name === 'Backup journey property' && (x.scenarios || []).some(s => s.name === 'Backup journey: lower rent')) && 'the property and its scenario',
            !(d.labComparisons || []).some(x => x.name === 'Backup journey lab comparison') && 'the Scenario Lab comparison',
            !(d.comparisons || []).some(x => x.name === 'Backup journey compare set') && 'the saved comparison',
            d.wht?.US !== 15 && 'the withholding setting', d.baseCcy !== 'USD' && 'the base currency',
          ].filter(Boolean);
          if (missing.length) throw new StepError(`the file does not hold ${missing.join(', ')}`);
          const want = await tab.eval(`'Last exported: ' + new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) + ' — no changes since'`);
          await tab.expect(`${LINE} === ${JSON.stringify(want)}`, async () => `after the export the backup line reads “${await tab.eval(LINE)}”, not “${want}”`, 4000);
          await tab.goto('/app');
          const app = await tab.eval(LINE);
          if (app !== `Backup: ${want.replace('Last exported:', 'last exported')}. Export again`) throw new StepError(`the workspace's backup line reads “${app}”`);
        });
        await step(j, tab, 'Clear this browser, as a new one', BUDGET.load, async () => {
          await tab.S('Storage.clearDataForOrigin', { origin: BASE, storageTypes: 'local_storage' });
          await tab.goto('/my/data');
          const names = await tab.eval(NAMES);
          if (each(names, 0).length) throw new StepError(`after clearing, still held: ${each(names, 0).join(', ')}`);
          const line = await tab.eval(LINE);
          if (line !== 'Never exported') throw new StepError(`a cleared browser's backup line reads “${line}”, not “Never exported”`);
        });
        const restore = async (round) => {
          await tab.click(byText('main button', '/^Restore from a file$/'), 'Restore from a file');
          await tab.expect(`!!document.querySelector('#drawerBody input[type=file]')`, '“Restore from a file” opened no file chooser', 4000);
          await tab.chooseFile(`document.querySelector('#drawerBody input[type=file]')`, file, 'The file chooser');
          await tab.expect(byText('#drawerBody button', '/^Restore \\d+ items?$/'), async () => `the file chosen was not read: “${(await tab.text('#drawerBody')).slice(0, 200)}”`, 6000);
          const said = await tab.text('#drawerBody');
          if (/not restored|Ignored/.test(said)) throw new StepError(`import ${round}: the drawer refuses part of this build's own file: “${said.slice(0, 300)}”`);
          if (!/Export first/.test(said)) throw new StepError(`import ${round}: no “Export first” before what is here is replaced`);
          await tab.eval('window.__journeyMark = 1');
          await tab.click(byText('#drawerBody button', '/^Restore \\d+ items?$/'), 'Restore');
          await tab.expect(`!window.__journeyMark && document.readyState === 'complete' && typeof State !== 'undefined' && State.view === 'userdata' && typeof realPending !== 'undefined' && !realPending`, `import ${round}: the page did not reload after the restore`, 30000);
          await sleep(300);
          const names = await tab.eval(NAMES);
          if (each(names, 1).length) throw new StepError(`after import ${round}, not each once: ${each(names, 1).join(', ')}`);
          const set = await tab.eval(SETTINGS);
          if (set.withholding !== 15 || set.baseCcy !== 'USD') throw new StepError(`after import ${round} the settings read withholding ${set.withholding}% and ${set.baseCcy}, not 15% and USD`);
          if (set.provenance !== '2026-08-14 · Own record · verified') throw new StepError(`after import ${round} the comparable's date, source and evidence read ${set.provenance}`);
          const off = await tab.eval(`(() => { const doc = ${JSON.stringify(doc)}; return Object.keys(doc.data).filter(k => JSON.stringify(store.read(k, null)) !== JSON.stringify(doc.data[k])); })()`);
          if (off.length) throw new StepError(`after import ${round} these are not as exported: ${off.join(', ')}`);
        };
        await step(j, tab, 'Import the file: each item back, once', BUDGET.load + BUDGET.action * 3, () => restore(1));
        await step(j, tab, 'Import it again: nothing doubled', BUDGET.load + BUDGET.action * 3, () => restore(2));
        /* WHAT A READER GETS BACK (QT-D24-01, the Day 24 brief, 6 Nov 2026). The
           steps above hold the storage to the file; this holds the page to it:
           Saved work lists the property as the reader's, with the rulebook it
           was priced under; its Open brings the figures back into the calculator;
           and the Scenario Lab (the dashboard's Continue) holds the property's
           own figures in A and the scenario's in B, neither over the other. */
        await step(j, tab, 'Reopen the restored property: A and B as saved, its version shown, not a sample', BUDGET.load * 3 + BUDGET.action, async () => {
          await tab.goto('/my/workspace');
          const row = `[...document.querySelectorAll('#views .ws-row')].find(r => r.querySelector('strong')?.textContent.trim() === 'Backup journey property')`;
          const seen = await tab.eval(`(() => { const r = ${row}; return r ? { chips: [...r.querySelectorAll('.chip')].map(c => c.textContent.trim()), version: (r.querySelector('.ws-ver')?.textContent || '').replace(/\\s+/g, ' ').trim(), fees: FEE_TABLE.version } : null; })()`);
          if (!seen) throw new StepError('Saved work does not list the restored property');
          if (!seen.chips.includes('Saved property') || seen.chips.includes('sample')) throw new StepError(`Saved work marks the restored property ${JSON.stringify(seen.chips)}, not as the reader's own`);
          if (!seen.version.includes(`Fee rulebook ${seen.fees}`)) throw new StepError(`its version reads “${seen.version}”, not fee rulebook ${seen.fees}`);
          await tab.click(`(${row})?.querySelector('.ws-open')`, 'The restored property’s Open');
          const id = await tab.eval(`pmAll().find(r => r.name === 'Backup journey property')?.id || null`);
          await tab.expect(`location.pathname === '/property/calculator' && State.deal.price === 512000 && State.deal.rent === 2300`,
            async () => `Open went to ${await tab.eval('location.pathname')} holding ${await tab.eval('JSON.stringify({ price: State.deal.price, rent: State.deal.rent })')}, not the calculator with price 512000 and rent 2300`);
          await tab.goto(`/property?model=${id}`);
          await tab.expect(`State.view === 'propertyLab'`, async () => `the saved property's address opened ${await tab.eval('State.view')}, not the Scenario Lab`);
          await tab.expect(`(document.getElementById('lab-status')?.textContent || '').includes('Backup journey property')`, 'the Lab does not name the restored property');
          const got = JSON.parse(await tab.eval(`(() => { const rec = pmFind(${JSON.stringify(id)}), sc = (rec?.scenarios || [])[0], lab = LAB['m:' + rec?.id];
            const col = (k) => { const c = lab?.cols.find(x => x.key === k); return c ? { price: c.work.price, rent: c.work.rent, source: c.source } : null; };
            const inputs = (x) => { const i = pmSavedInputs(rec, x); return { price: i.price, rent: i.rent }; };
            return JSON.stringify({ a: col('A'), b: col('B'), base: inputs(), scenario: sc ? { name: sc.name, ...inputs(sc) } : null, modelVersion: rec?.modelVersion === MODEL_VERSION }); })()`));
          if (got.base.price !== 512000 || got.base.rent !== 2300 || got.a?.price !== 512000 || got.a?.rent !== 2300) throw new StepError(`the property came back as ${JSON.stringify(got.base)}, column A ${JSON.stringify(got.a)}, not price 512000 and rent 2300`);
          if (got.scenario?.name !== 'Backup journey: lower rent' || got.scenario.rent !== 2100 || got.scenario.price !== 512000) throw new StepError(`the scenario came back as ${JSON.stringify(got.scenario)}, not rent 2100 on the same price`);
          if (got.b?.rent !== 2100 || !String(got.b.source).startsWith('sc:')) throw new StepError(`column B is ${JSON.stringify(got.b)}, not the saved scenario's rent 2100`);
          if (!got.modelVersion) throw new StepError('the restored property does not carry the model version it was saved under');
        });
      } finally {
        await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
      }
    },
  },
  {
    /* THE SCANNER'S EXAMPLE, REPLAYED (the 9 Oct audit, item 4). The replay
       bar moved by the keyboard and by its value, and at each bar every
       figure the page shows — the close, the 50-bar EMA, the volume against
       one and a half times its 20-bar average, the 14-bar RSI — held to the
       generated series' own values, worked out here from the series'
       definition (scanFixture, 24-market-engine.js: sixty closes of
       100 + 1.5 sin(i/3) on 1,000 shares, five of 97.5 − 0.3i, then 104.5 on
       2,200) by the textbook formulas — an EMA seeded with the mean of its
       first fifty closes, Wilder's RSI, a 20-bar mean volume that includes
       the bar — not read from the engine that draws them. Bar 66 is the
       one bar the rule holds on; bar 65 the one before it, where nothing
       does. Nothing about the replay's prominence or its words is changed
       or judged here. */
    id: 'replay', name: 'Scanner example: its replay, bar by bar, against the generated series',
    outcomes: ['Replay to bar 65 by the keyboard: Held becomes Not held, each figure the series’', 'Replay to bar 66 again: Not held becomes Held',
      'Replay to bars 60, 20 and 14: each condition reads what the series allows', 'The how-it-works example replays the same'],
    async run(j, tab) {
      const FIX = REPLAY_BARS;
      const WORD = { MET: 'Held', NOT_MET: 'Not held', UNAVAILABLE: 'Unavailable' };
      const shown = (f) => tab.eval(`(() => { const f = document.querySelector(${JSON.stringify(f)}); if (!f) return null;
        return { bar: f.querySelector('.scan-ex-verdict .num')?.textContent.trim(), value: f.querySelector('input[type=range]')?.value,
          verdict: [f.querySelector('.scan-ex-v')?.dataset.state, f.querySelector('.scan-ex-v')?.textContent.trim()],
          points: f.querySelector('path.scan-ex-close')?.getAttribute('data-points'),
          conds: [...f.querySelectorAll('li.scan-ex-c')].map(li => ({ state: li.dataset.state, word: li.querySelector('.scan-ex-s')?.textContent.trim(), text: li.querySelector('.scan-ex-x')?.textContent.trim(),
            left: JSON.parse(li.dataset.left || 'null'), right: JSON.parse(li.dataset.right || 'null') })) }; })()`);
      /* The bar shown, held to the series: the bar, the verdict, the chart
         drawn to that bar and no further, and each condition's state, word,
         sentence and two values (to the four places the sentence prints
         for prices, two for volume and the RSI). */
      const holds = async (f, bar) => {
        const s = await shown(f), want = FIX[bar];
        if (!s) throw new StepError(`${f} is not on the page`);
        const bad = [];
        if (s.bar !== String(bar) || s.value !== String(bar)) bad.push(`it says bar ${s.bar} with the slider at ${s.value}`);
        if (s.verdict[0] !== want.state || s.verdict[1] !== WORD[want.state]) bad.push(`the rule reads “${s.verdict[1]}” (${s.verdict[0]}), not “${WORD[want.state]}”`);
        if (s.points !== String(bar)) bad.push(`the chart is drawn to ${s.points} bars`);
        if (s.conds.length !== 3) bad.push(`${s.conds.length} conditions are shown, not 3`);
        want.conds.forEach(([st, text, left, right], i) => {
          const c = s.conds[i];
          if (!c) return;
          if (c.state !== st || c.word !== WORD[st]) bad.push(`condition ${i + 1} reads “${c.word}” (${c.state}), not “${WORD[st]}”`);
          if (c.text !== text) bad.push(`condition ${i + 1} says “${c.text}”, where the series gives “${text}”`);
          const tol = i === 0 ? 5e-5 : 5e-3;
          if (left === null ? c.left !== null : !(Math.abs(c.left - left) <= tol)) bad.push(`condition ${i + 1} holds the value ${c.left}, the series ${left}`);
          if (i < 2 && (right === null ? c.right !== null : !(Math.abs(c.right - right) <= tol))) bad.push(`condition ${i + 1} holds ${c.right} against it, the series ${right}`);
          if (i === 2 && left !== null && JSON.stringify(c.right) !== '[50,70]') bad.push(`the RSI's range is ${JSON.stringify(c.right)}, not 50 to 70`);
        });
        if (bad.length) throw new StepError(`at bar ${bar}: ${bad.join('; ')}`);
      };
      const FIG = 'main figure.scan-ex';
      const slider = (f) => `document.querySelector(${JSON.stringify(`${f} input[type=range]`)})`;
      const setBar = (f, bar) => tab.eval(`(() => { const r = ${slider(f)}; r.value = '${bar}'; r.dispatchEvent(new Event('input', { bubbles: true })); return r.value; })()`);
      await step(j, tab, 'Open the Scanner: its example at bar 66', BUDGET.load, async () => {
        await tab.goto('/app/scanner');
        await tab.expect(`!!document.querySelector(${JSON.stringify(`${FIG} input[type=range]`)})`, 'the Scanner shows no example with a replay bar');
        await holds(FIG, 66);
      });
      await step(j, tab, 'Replay to bar 65 by the keyboard: Held becomes Not held, each figure the series’', BUDGET.action, async () => {
        await tab.click(slider(FIG), 'The replay bar');
        await tab.eval(`${slider(FIG)}.focus()`);
        await tab.key('End');
        await tab.expect(`${slider(FIG)}.value === '66'`, 'End did not take the replay to bar 66', 2000);
        await holds(FIG, 66);
        await tab.key('ArrowLeft');
        await tab.expect(`${slider(FIG)}.value === '65'`, async () => `one step back the replay is at bar ${await tab.eval(`${slider(FIG)}.value`)}, not 65`, 2000);
        await holds(FIG, 65);
      });
      await step(j, tab, 'Replay to bar 66 again: Not held becomes Held', BUDGET.action, async () => {
        await tab.key('ArrowRight');
        await tab.expect(`${slider(FIG)}.value === '66'`, 'one step on, the replay is not at bar 66', 2000);
        await holds(FIG, 66);
      });
      await step(j, tab, 'Replay to bars 60, 20 and 14: each condition reads what the series allows', BUDGET.action, async () => {
        for (const bar of [60, 20, 14]) { await setBar(FIG, bar); await holds(FIG, bar); }
        await setBar(FIG, 66);
        await holds(FIG, 66);
      });
      await step(j, tab, 'The how-it-works example replays the same', BUDGET.load + BUDGET.action, async () => {
        const HIW = 'main figure#hiw-scan-ex';
        await tab.goto('/how-it-works');
        await tab.expect(`!!document.querySelector(${JSON.stringify(`${HIW} input[type=range]`)})`, '/how-it-works shows no example with a replay bar');
        /* The worked examples fold closed at every width (the streamlining list of
           13 Nov 2026, row 2): the reader opens the Scanner’s, by its summary. */
        if (await tab.eval(`(() => { const d = document.querySelector(${JSON.stringify(HIW)})?.closest('details'); return !!d && !d.open; })()`))
          await tab.click(`document.querySelector(${JSON.stringify(HIW)}).closest('details').querySelector('summary')`, 'The Scanner’s “Worked examples”');
        await tab.expect(`(document.querySelector(${JSON.stringify(HIW)})?.closest('details')?.open ?? true) === true`, 'the Scanner’s worked examples did not open', 2000);
        await holds(HIW, 66);
        await tab.click(slider(HIW), 'The replay bar');
        await tab.eval(`${slider(HIW)}.focus()`);
        await tab.key('End');
        await tab.key('ArrowLeft');
        await tab.expect(`${slider(HIW)}.value === '65'`, 'the how-it-works replay did not step back to bar 65', 2000);
        await holds(HIW, 65);
      });
    },
  },
  {
    /* WHAT "START A RESEARCH CASE" CREATES (the 21 Oct 2026 Day-8 report,
       QT-D08-01): from a filed company, a draft whose review date, horizon,
       confidence and condition are the tool's suggestions and are marked so,
       until the reader confirms or changes each; and the research as it stood
       when the case was started, reopened from Saved work. The reader's own
       words go into it, and an older case beside it — one saved before
       versions were recorded — must come back from the backup without a
       version it never had (the Day-11 report, QT-D09-01, steps 4 and 11).
       Not from a fresh browser, which is given sample cases. */
    id: 'research-case', name: 'Investment case: started from a company, a default confirmed, written in your words, reopened from Saved work, restored from a backup',
    storage: () => ({ theses: [OLD_CASE] }),
    outcomes: ['Start an investment case: a draft, its defaults marked suggested', 'Confirm the review date: its mark goes and the others stay',
      'Reopen from Saved work and write the case in your words: the research when saved, with its versions', 'Export everything: the file holds the case as saved',
      'Clear this browser, restore the file twice: the case back once, as saved, and an older case with no version added'],
    async run(j, tab) {
      const CO = 'AAPL-SEC', MARK = 'Suggested default — not yet confirmed by you.';
      const WORDS = 'Journey check: a case written in the reader’s own words, kept as typed.';
      const LINE = 'Draft created in this browser. Review the suggested assumptions before treating this as your investment case.';
      let id = null;
      await step(j, tab, 'Open a filed company', BUDGET.load, async () => {
        await tab.goto('/research');
        const path = await tab.eval(`BY_ID.get(${JSON.stringify(CO)}) ? companyPath(BY_ID.get(${JSON.stringify(CO)}).c) : null`);
        if (!path) throw new StepError(`${CO} is not among the companies loaded`);
        await tab.goto(path);
        await tab.expect(`State.view === 'research' && !!BY_ID.get(State.ticker)?.c.real && !!(${byText('main button', '/^Start an investment case$/')})`,
          async () => `${path} offers no “Start an investment case” (its buttons: ${await tab.eval(`JSON.stringify([...document.querySelectorAll('main .company-acts button')].map(b => b.textContent.trim()))`)})`);
      });
      await step(j, tab, 'Start an investment case: a draft, its defaults marked suggested', BUDGET.action * 2, async () => {
        await tab.click(byText('main button', '/^Start an investment case$/'), 'Start an investment case');
        await tab.expect(`State.view === 'thesis' && location.pathname === '/my/theses' && State.theses.some(t => t.ticker === ${JSON.stringify(CO)})`,
          '“Start an investment case” did not open My investment cases with a case on the company');
        id = await tab.eval(`State.theses.find(t => t.ticker === ${JSON.stringify(CO)}).id`);
        const r = await tab.eval(`(() => { const box = document.getElementById('thesis-draft-' + ${JSON.stringify(id)}); const q = box?.querySelector('.case-draft-line')?.getBoundingClientRect();
          const card = document.getElementById('thesis-card-' + ${JSON.stringify(id)});
          const cond = card ? [...card.querySelectorAll('table.dt tbody tr')].map(tr => [...tr.cells].map(td => td.textContent.replace(/\\s+/g, ' ').trim())) : [];
          return { toast: document.getElementById('toast')?.textContent || '', line: box?.querySelector('.case-draft-line')?.textContent || null,
            inSight: !!q && q.top >= 0 && q.bottom <= innerHeight, marks: box ? [...box.querySelectorAll('.caption')].filter(n => n.textContent.trim() === ${JSON.stringify(MARK)}).length : 0,
            condMarks: card ? [...card.querySelectorAll('table.dt .caption')].filter(n => n.textContent.trim() === ${JSON.stringify(MARK)}).length : 0,
            confirms: card ? [...card.querySelectorAll('.case-confirm')].map(b => Math.round(b.getBoundingClientRect().height)) : [], cond,
            priced: isNum(BY_ID.get(${JSON.stringify(CO)}).c.px?.p), snap: State.theses.find(t => t.id === ${JSON.stringify(id)}).snapshot?.at || null }; })()`);
        if (r.toast !== LINE) throw new StepError(`the toast reads “${r.toast}”, not “${LINE}”`);
        if (r.line !== LINE || !r.inSight) throw new StepError(`the draft line ${r.line ? `reads “${r.line}” and is ${r.inSight ? '' : 'not '}in sight` : 'is not on the case'} on arrival`);
        if (r.marks !== 3 || r.condMarks !== 1) throw new StepError(`the case marks ${r.marks} of its review date, horizon and confidence, and ${r.condMarks} of its condition, as suggested defaults — want 3 and 1`);
        if (r.confirms.length !== 4 || r.confirms.some(h => h < 44)) throw new StepError(`its Confirm controls are ${JSON.stringify(r.confirms)} high, not four of 44px or more`);
        if (r.priced) throw new StepError(`${CO} carries a price, so its price-based condition cannot be shown awaiting`);
        const row = r.cond.find(c => /base-case model estimate/.test(c[0] || ''));
        if (!row || !/^Awaiting update/.test(row[4]) || !/Not counted as passing/.test(row[4]) || /Within|Breached|Approaching/.test(row[4])) throw new StepError(`with no price the condition reads “${row ? row[4] : 'nothing'}”, not awaiting`);
        if (!r.snap) throw new StepError('the case holds no snapshot of the research when it was started');
      });
      await step(j, tab, 'Confirm the review date: its mark goes and the others stay', BUDGET.action * 2, async () => {
        await tab.click(`document.getElementById(${JSON.stringify(`case-confirm-${id}-review`)})`, 'Confirm beside the review date');
        await tab.expect(`!document.getElementById(${JSON.stringify(`case-confirm-${id}-review`)})`, 'the review date still asks to be confirmed');
        const r = await tab.eval(`(() => { const t = State.theses.find(x => x.id === ${JSON.stringify(id)}); const box = document.getElementById('thesis-draft-' + t.id);
          return { suggested: t.suggested, line: !!box?.querySelector('.case-draft-line'), rows: box ? [...box.querySelectorAll('.case-sug strong')].map(s => s.textContent.trim()) : [],
            kept: JSON.parse(localStorage.getItem('vl.theses')).find(x => x.id === t.id)?.suggested || null,
            focus: !!document.activeElement && document.activeElement !== document.body && !!document.activeElement.closest('main') }; })()`);
        if (r.suggested?.review !== false || r.suggested?.horizon !== true || r.suggested?.conf !== true) throw new StepError(`after Confirm the case holds ${JSON.stringify(r.suggested)}, not the review date settled and the other two still suggested`);
        if (JSON.stringify(r.kept) !== JSON.stringify(r.suggested)) throw new StepError('the confirmed state was not kept in the browser');
        if (!r.line || r.rows.some(s => /Next review/.test(s)) || r.rows.length !== 2) throw new StepError(`the draft block lists ${JSON.stringify(r.rows)} with its line ${r.line ? 'kept' : 'gone'} — want the horizon and the confidence, and the line, until every default is settled`);
        if (!r.focus) throw new StepError('after Confirm, keyboard focus is on nothing in the page');
      });
      await step(j, tab, 'Reopen from Saved work and write the case in your words: the research when saved, with its versions', BUDGET.load + BUDGET.action * 4, async () => {
        await tab.goto('/my/workspace');
        const row = `(() => { const li = [...document.querySelectorAll('.ws-list .ws-row')].find(x => /AAPL/.test(x.textContent) && /Investment case/.test(x.textContent)); return li || null; })()`;
        await tab.expect(`!!(${row})`, 'Saved work lists no investment case on AAPL');
        const said = await tab.eval(`(${row}).querySelector('.ws-name .metaline')?.textContent || ''`);
        if (!/Suggested defaults not yet confirmed by you: intended holding horizon, confidence, 1 condition/.test(said) || /next review date/.test(said)) throw new StepError(`the row says “${said}” of the defaults still the tool’s`);
        if (!/Research when saved, \d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/.test(said)) throw new StepError(`the row says “${said}”, with no research when saved`);
        await tab.click(`(${row}).querySelector('.ws-open')`, 'Open on the case’s row');
        await tab.expect(`location.pathname === '/my/theses' && document.querySelector('#drawer')?.dataset.open === '1'`, 'Open did not bring up the case');
        await tab.expect(`!!document.getElementById('th-oneLine')`, 'the case opened with no box for its one-sentence case');
        await tab.fill(`document.getElementById('th-oneLine')`, WORDS, 'The one-sentence investment case');
        await sleep(400);
        await tab.key('Escape');
        await tab.expect(`document.querySelector('#drawer')?.dataset.open !== '1'`, 'the case editor did not close');
        const r = await tab.eval(`(() => { const t = State.theses.find(x => x.id === ${JSON.stringify(id)}); const rec = document.getElementById('thesis-record-' + t.id);
          return { head: rec?.querySelector('h4')?.textContent.trim() || null, meta: rec?.querySelector('.metaline')?.textContent.replace(/\\s+/g, ' ').trim() || '',
            want: fmtSaved(t.snapshot.at), model: MODEL_VERSION, data: stampDataText(t.snapshot.stamp), summary: rec?.querySelector('summary')?.textContent.trim() || '',
            review: t.suggested?.review, line: !!document.querySelector('#thesis-draft-' + t.id + ' .case-draft-line'),
            words: t.oneLine, keptWords: JSON.parse(localStorage.getItem('vl.theses')).find(x => x.id === t.id)?.oneLine ?? null,
            shown: (document.getElementById('thesis-card-' + t.id)?.textContent || '').includes(${JSON.stringify(WORDS)}) }; })()`);
        if (r.head?.toLowerCase() !== `research when saved, ${r.want}`.toLowerCase()) throw new StepError(`the case reads “${r.head}” for its date, not “Research when saved, ${r.want}”`);
        if (!r.meta.includes(`Model version ${r.model}`) || !r.meta.includes(`Data version ${r.data}`)) throw new StepError(`its version labels read “${r.meta}”, not “Model version ${r.model} · Data version ${r.data}”`);
        if (!/^Beside today’s: none of \d+ moved$/.test(r.summary)) throw new StepError(`beside today's research the case says “${r.summary}” — nothing has moved in this run`);
        if (r.review !== false || !r.line) throw new StepError(`after reopening, the review date is ${r.review === false ? 'confirmed' : 'not confirmed'} and the draft line is ${r.line ? 'kept' : 'gone'}`);
        if (r.words !== WORDS || r.keptWords !== WORDS || !r.shown) throw new StepError(`the words typed read “${r.words}” on the case and “${r.keptWords}” in this browser${r.shown ? '' : ', and the case does not show them'}`);
      });
      /* THE SAME CASE THROUGH A BACKUP (the Day-10 report, QT-D09-01: the
         backup journey restores a representative case, and the auditor asked
         to see this one — its snapshot, versions and suggested marks — come
         back). Export everything, a cleared browser, the file restored twice:
         the case back once, byte for byte what was exported. */
      const dir = join(tmpdir(), `qt-case-journey-${process.pid}-${Date.now()}`);
      mkdirSync(dir, { recursive: true });
      const CASE = `(() => { const ts = (State.theses || []).filter(x => x.id === ${JSON.stringify(id)}); const t = ts[0];
        return { n: ts.length, t: t ? JSON.stringify({ ticker: t.ticker, suggested: t.suggested, snapshot: t.snapshot, stamp: t.stamp, conds: t.conds, review: t.review, horizon: t.horizon, conf: t.conf, oneLine: t.oneLine, risks: t.risks, catalysts: t.catalysts }) : null }; })()`;
      /* The older case, as the storage holds it: no stamp, no snapshot, no
         suggested marks — and none may be added on the way through. */
      const OLD = `(() => { const ts = (State.theses || []).filter(x => x.id === ${JSON.stringify(OLD_CASE.id)}); return { n: ts.length, t: ts[0] ? JSON.stringify(ts[0]) : null }; })()`;
      const OLD_KEPT = JSON.stringify(OLD_CASE);
      let file = null, kept = null;
      try {
        await step(j, tab, 'Export everything: the file holds the case as saved', BUDGET.load + BUDGET.action * 3, async () => {
          await tab.goto('/my/data');
          kept = (await tab.eval(CASE)).t;
          if (!kept) throw new StepError('the case is not in this browser before the export');
          await tab.downloadInto(dir);
          await tab.click(byText('main button', '/^Export everything$/'), 'Export everything');
          const t0 = Date.now();
          while (Date.now() - t0 < 10000) {
            const got = readdirSync(dir).filter(f => /^quantum-tradeworks-\d{4}-\d\d-\d\d\.json$/.test(f));
            if (got.length) { file = join(dir, got[0]); break; }
            await sleep(150);
          }
          if (!file) throw new StepError(`“Export everything” saved no file (the folder holds ${readdirSync(dir).join(', ') || 'nothing'})`);
          await sleep(300);
          let doc;
          try { doc = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new StepError(`the file saved is not JSON: ${e.message}`); }
          const inFile = (doc.data?.theses || []).filter(x => x.id === id);
          if (inFile.length !== 1 || !inFile[0].snapshot || !inFile[0].suggested)
            throw new StepError(`the file holds the case ${inFile.length} time(s)${inFile[0] ? `, ${inFile[0].snapshot ? 'with' : 'without'} its snapshot and ${inFile[0].suggested ? 'with' : 'without'} its suggested marks` : ''}`);
          if (inFile[0].oneLine !== WORDS) throw new StepError(`the file holds the case’s one line as “${inFile[0].oneLine}”, not the words typed`);
          const oldInFile = (doc.data?.theses || []).filter(x => x.id === OLD_CASE.id);
          if (oldInFile.length !== 1 || JSON.stringify(oldInFile[0]) !== OLD_KEPT)
            throw new StepError(`the file holds the older case ${oldInFile.length} time(s)${oldInFile[0] ? ', changed: ' + Object.keys(oldInFile[0]).filter(k => !(k in OLD_CASE)).join(', ') : ''}`);
        });
        await step(j, tab, 'Clear this browser, restore the file twice: the case back once, as saved, and an older case with no version added', BUDGET.load * 3 + BUDGET.action * 6, async () => {
          await tab.S('Storage.clearDataForOrigin', { origin: BASE, storageTypes: 'local_storage' });
          await tab.goto('/my/data');
          if ((await tab.eval(CASE)).n !== 0) throw new StepError('after clearing, the case is still in this browser');
          for (const round of [1, 2]) {
            await tab.click(byText('main button', '/^Restore from a file$/'), 'Restore from a file');
            await tab.expect(`!!document.querySelector('#drawerBody input[type=file]')`, '“Restore from a file” opened no file chooser', 4000);
            await tab.chooseFile(`document.querySelector('#drawerBody input[type=file]')`, file, 'The file chooser');
            await tab.expect(byText('#drawerBody button', '/^Restore \\d+ items?$/'), async () => `the file chosen was not read: “${(await tab.text('#drawerBody')).slice(0, 200)}”`, 6000);
            await tab.eval('window.__journeyMark = 1');
            await tab.click(byText('#drawerBody button', '/^Restore \\d+ items?$/'), 'Restore');
            await tab.expect(`!window.__journeyMark && document.readyState === 'complete' && typeof State !== 'undefined' && State.view === 'userdata' && typeof realPending !== 'undefined' && !realPending`,
              `restore ${round}: the page did not reload into Your data and settings`, 15000);
            await sleep(300);
            const r = await tab.eval(CASE);
            if (r.n !== 1) throw new StepError(`after restore ${round} the case is held ${r.n} time(s), not once`);
            if (r.t !== kept) throw new StepError(`after restore ${round} the case is not the one exported: its snapshot, versions, conditions, words or suggested marks changed`);
            const o = await tab.eval(OLD);
            if (o.n !== 1 || o.t !== OLD_KEPT) throw new StepError(`after restore ${round} the older case is held ${o.n} time(s)${o.t && o.t !== OLD_KEPT ? `, with ${Object.keys(JSON.parse(o.t)).filter(k => !(k in OLD_CASE)).join(', ') || 'a field changed'} it never had` : ''}`);
          }
          await tab.goto('/my/theses');
          const s = await tab.eval(`(() => { const t = State.theses.find(x => x.id === ${JSON.stringify(id)}); const rec = t && document.getElementById('thesis-record-' + t.id);
            const old = document.getElementById('thesis-record-' + ${JSON.stringify(OLD_CASE.id)});
            return { head: rec?.querySelector('h4')?.textContent.trim() || '', want: t ? fmtSaved(t.snapshot.at) : '', review: t?.suggested?.review, horizon: t?.suggested?.horizon,
              oldHead: old?.querySelector('h4')?.textContent.trim() || null }; })()`);
          if (s.oldHead !== 'Saved before snapshots') throw new StepError(`restored, the older case reads “${s.oldHead}”, not “Saved before snapshots”`);
          if (s.head.toLowerCase() !== `research when saved, ${s.want}`.toLowerCase()) throw new StepError(`restored, the case reads “${s.head}”, not “Research when saved, ${s.want}”`);
          if (s.review !== false || s.horizon !== true) throw new StepError(`restored, the review date is ${s.review === false ? 'confirmed' : 'not confirmed'} and the horizon ${s.horizon === true ? 'still suggested' : 'no longer suggested'} — the confirmation was not kept as it was`);
        });
      } finally {
        await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }).catch(() => {});
      }
    },
  },
  {
    /* THE CORRECTION CASE, KEPT ACROSS A RELOAD (QT-D17-01; the Day 22
       brief, 4 Nov 2026). equity-test proves the whole case in one page
       (report, keep, reopen, copy, export, recover); this is the same case
       on the site as served, through a fresh load: a wrong figure reported
       from Apple's page with synthetic values, saved here, the page loaded
       again from its address, the case listed on /corrections under the
       same id and reopened with the same text, copied — and no request the
       page made carries it, none leaves the site, and nothing says it was
       sent or received. Nothing but this browser's own storage is written,
       and that goes with the journey's context. */
    /* THE CUSTOMER-SERVICE TRIAL (1 Jan 2027): "Open in my email program" is
       pressed too (the mailto cancelled in the page, so no mail program
       starts), the flow is taken again at two phone widths, and the local
       report and enquiry stores are counted before and after: a case saved,
       copied or opened as an email is no incoming case. */
    id: 'corrections', name: 'Correction case: reported from a company page, saved in this browser, reopened after a reload and copied — nothing sent',
    outcomes: ['Save the case: “saved in this browser. Nothing has been sent”', 'Copy it: the clipboard holds the case', 'Load /corrections afresh: the case is listed under its id',
      'Open it: the same case, copied again', 'No request carried the case or left the site',
      'Press “Open in my email program”: a mailto to the published address', 'On a phone at 390×844: saved, copied and opened as an email',
      'On a phone at 360×800: saved, copied and opened as an email', 'The local report and enquiry stores hold no new case'],
    async run(j, tab) {
      const MARK = `synthetic journey case ${new Date().toISOString().slice(0, 16)}`;
      let id = null, saved = null, from = 0;
      const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(new URL(BASE).origin);
      /* The records a local server's two file stores hold, read from the
         directories it names (not through the page). */
      const cases = async () => {
        const { readdir } = await import('node:fs/promises');
        const out = {};
        for (const [api, re] of [['report', /^QTR-\d+\.json$/], ['enquiry', /^enquiry-.+\.json$/]]) {
          const probe = await fetch(new URL(`/api/${api}`, BASE + '/').href, { cache: 'no-store' }).then(r => r.json());
          if (!probe.dir) throw new StepError(`the local server names no ${api} file store: ${JSON.stringify(probe).slice(0, 160)}`);
          out[api] = (await readdir(probe.dir).catch(e => { if (e.code === 'ENOENT') return []; throw e; })).filter(f => re.test(f)).length;
        }
        return out;
      };
      const before = local ? await cases() : null;
      /* The link is pressed as a reader presses it; the page's own handler
         runs first, then the navigation is cancelled and the address kept. */
      const pressMailto = async (caseId) => {
        await tab.eval(`(window.__mailto = [], document.addEventListener('click', e => { const a = e.target.closest?.('a[href^="mailto:"]'); if (a) { window.__mailto.push(a.getAttribute('href')); e.preventDefault(); } }), true)`);
        const where = await tab.where();
        await tab.click(`document.querySelector('#drawer [data-support-mailto]')`, '“Open in my email program”');
        const r = await tab.eval(`({ pressed: window.__mailto, address: supportEmail(), text: document.querySelector('#drawer textarea')?.value || '' })`);
        const m = /^mailto:([^?]+)\?(.*)$/.exec(r.pressed[0] || '');
        const q = m ? new URLSearchParams(m[2]) : null;
        if (r.pressed.length !== 1 || !m || !r.address || m[1] !== r.address) throw new StepError(`pressing the link opened ${JSON.stringify(r.pressed).slice(0, 80)}, not one mailto to ${r.address}`);
        if (!(q.get('subject') || '').includes(caseId) || q.get('body') !== r.text) throw new StepError('the mailto does not carry the case id and the reviewed text');
        if (await tab.where() !== where) throw new StepError(`pressing the link moved the page to ${await tab.where()}`);
      };
      const phone = async (width, height) => {
        await tab.S('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: true });
        await tab.goto('/company/aapl-apple-inc');
        await tab.click(visible('[data-action="report-error"]'), '“Report a data error”');
        await tab.expect(`!!document.getElementById('err-description')`, '“Report a data error” opened no form');
        await tab.fill(`document.getElementById('err-description')`, `${MARK} (${width})`, 'What looks wrong?');
        await tab.click(byText('#drawer button', '/^Save this case here$/'), '“Save this case here”');
        await tab.expect(`/^Case \\S+ saved here, not sent$/.test(document.getElementById('drawerTitle')?.textContent.trim() || '')`, 'saving did not confirm the case');
        const r = await tab.eval(`({ id: State.corrections[0]?.id || null, text: document.querySelector('#drawer textarea')?.value || '', w: innerWidth, wide: document.documentElement.scrollWidth > innerWidth })`);
        if (r.w !== width || r.wide) throw new StepError(`not a ${width}px layout without sideways scrolling: ${r.w}px${r.wide ? ', scrolls sideways' : ''}`);
        if (!r.id || r.id === id || !r.text.includes(`(${width})`)) throw new StepError(`the case saved is not this one: ${r.id}`);
        await tab.eval('navigator.clipboard.writeText("")');
        await tab.click(byText('#drawer button', '/^Copy the (report|case)$/'), '“Copy the report”');
        await tab.expect(`/Case copied/.test(document.getElementById('toast')?.textContent || '')`, 'copying said nothing was copied', 4000);
        const clip = (await tab.eval('navigator.clipboard.readText()')).split('\r\n').join('\n');
        if (clip !== r.text) throw new StepError('the clipboard does not hold the case saved');
        await pressMailto(r.id);
        await tab.goto('/corrections');
        await tab.expect(`(document.getElementById('my-cases')?.innerText || '').includes(${JSON.stringify(r.id)})`, `/corrections does not list ${r.id}`);
      };
      await step(j, tab, 'Open Apple’s company page', BUDGET.load, async () => {
        await tab.goto('/company/aapl-apple-inc');
        await tab.expect(`State.view === 'research' && /Apple/i.test(document.querySelector('main h1')?.textContent || '')`, 'the address did not open Apple’s company page');
      });
      await step(j, tab, 'Report a data error: what is recorded is shown first', BUDGET.action, async () => {
        await tab.click(visible('[data-action="report-error"]'), '“Report a data error”');
        await tab.expect(`document.getElementById('drawerTitle')?.textContent.trim() === 'Report a data error' && !!document.getElementById('err-description')`, '“Report a data error” opened no form');
        const r = await tab.eval(`({ shown: (document.querySelector('#drawer .sunk')?.textContent || '').replace(/\\s+/g, ' '), model: MODEL_VERSION, asOf: AS_OF })`);
        if (!r.shown.includes(r.model) || !r.shown.includes(r.asOf)) throw new StepError(`before saving, the form says it records “${r.shown.slice(0, 160)}”, without model ${r.model} and data date ${r.asOf}`);
      });
      /* THE UNSAVED DRAFT (the launch-harmonisation audit, 24 Nov 2026):
         closed before saving and opened again, the form was empty — what was
         typed was lost. It is kept for the visit, in memory, never in storage. */
      await step(j, tab, 'Closed before saving and opened again: what was typed is still there, and nothing is stored', BUDGET.action * 3, async () => {
        const draft = `${MARK} (draft)`;
        await tab.fill(`document.getElementById('err-shownValue')`, '9,876', 'What the page shows');
        await tab.fill(`document.getElementById('err-description')`, draft, 'What looks wrong?');
        await tab.click(visible('#drawer [data-close-drawer]'), 'The form’s Close');
        await tab.expect(`document.getElementById('drawer')?.hidden`, 'Close did not close the form', 4000);
        await tab.click(visible('[data-action="report-error"]'), '“Report a data error”, again');
        await tab.expect(`!!document.getElementById('err-description')`, '“Report a data error” opened no form the second time');
        const r = await tab.eval(`({ description: document.getElementById('err-description').value, shown: document.getElementById('err-shownValue').value,
          stored: Object.keys(localStorage).filter(k => (localStorage.getItem(k) || '').includes(${JSON.stringify(draft)})) })`);
        if (r.description !== draft || r.shown !== '9,876') throw new StepError(`reopened, the form holds “${r.shown}” and “${r.description.slice(0, 80)}”, not what was typed before it closed`);
        if (r.stored.length) throw new StepError(`the unsaved draft was written to this browser's storage under ${r.stored.join(', ')}`);
      });
      await step(j, tab, 'Save the case: “saved in this browser. Nothing has been sent”', BUDGET.action * 2, async () => {
        await tab.fill(`document.getElementById('err-shownValue')`, '1,234', 'What the page shows');
        await tab.fill(`document.getElementById('err-expectedValue')`, '2,345', 'What it should be');
        await tab.fill(`document.getElementById('err-description')`, MARK, 'What looks wrong?');
        from = tab.sent.length;
        await tab.click(byText('#drawer button', '/^Save this case here$/'), '“Save this case here”');
        await tab.expect(`/^Case \\S+ saved here, not sent$/.test(document.getElementById('drawerTitle')?.textContent.trim() || '')`, async () => `saving titled the drawer “${await tab.eval(`document.getElementById('drawerTitle')?.textContent.trim() || ''`)}”, not “Case … saved here, not sent”`);
        const r = await tab.eval(`({ id: State.corrections[0]?.id || null, stored: (JSON.parse(localStorage.getItem('vl.corrections') || 'null') || []).map(c => c.id),
          said: (document.querySelector('#drawer p.body')?.textContent || '').replace(/\\s+/g, ' ').trim(), text: document.querySelector('#drawer textarea')?.value || '' })`);
        if (!r.id || r.stored.join() !== r.id) throw new StepError(`the case is not kept in this browser under one id: ${r.id} / stored ${r.stored.join()}`);
        if (!r.said.startsWith('Correction case saved in this browser. Nothing has been sent.')) throw new StepError(`the confirmation reads “${r.said.slice(0, 160)}”`);
        if (/\b(submitted|thank you|will be reviewed|will reply)\b/i.test(r.said) || /\breceived\b/i.test(r.said.replace(/not confirmed received/g, ''))) throw new StepError(`the confirmation implies the case was sent or received: “${r.said.slice(0, 200)}”`);
        if (!r.text.startsWith(`Correction case ${r.id}\n`) || !r.text.includes('Shown: 1,234') || !r.text.includes('Should be: 2,345') || !r.text.includes(MARK)) throw new StepError(`the case's text lacks its id or the figures typed: ${JSON.stringify(r.text.slice(0, 200))}`);
        id = r.id; saved = r.text;
      });
      await step(j, tab, 'Copy it: the clipboard holds the case', BUDGET.action, async () => {
        await tab.grantClipboard();
        await tab.click(byText('#drawer button', '/^Copy the (report|case)$/'), '“Copy the report”');
        await tab.expect(`/Case copied/.test(document.getElementById('toast')?.textContent || '')`, 'copying said nothing was copied', 4000);
        const clip = (await tab.eval('navigator.clipboard.readText()')).split('\r\n').join('\n');
        if (clip !== saved) throw new StepError(`the clipboard holds ${JSON.stringify(clip.slice(0, 120))}, not the case saved`);
      });
      await step(j, tab, 'Press “Open in my email program”: a mailto to the published address', BUDGET.action, async () => {
        await pressMailto(id);
      });
      await step(j, tab, 'Load /corrections afresh: the case is listed under its id', BUDGET.load, async () => {
        await tab.goto('/corrections');
        await tab.expect(`(document.getElementById('my-cases')?.innerText || '').includes(${JSON.stringify(id)})`, async () => `after a fresh load /corrections lists “${(await tab.eval(`(document.getElementById('my-cases')?.innerText || '').replace(/\\s+/g, ' ')`)).slice(0, 160)}”, not ${id}`);
      });
      await step(j, tab, 'Open it: the same case, copied again', BUDGET.action * 2, async () => {
        const open = `[...document.querySelectorAll('#my-cases tr')].find(r => r.querySelector('td')?.textContent.trim() === ${JSON.stringify(id)})?.querySelector('button')`;
        await tab.click(open, `The case's “Open”`);
        await tab.expect(`document.getElementById('drawerTitle')?.textContent.trim() === ${JSON.stringify(`Case ${id}`)}`, `“Open” did not show case ${id}`);
        const text = await tab.eval(`document.querySelector('#drawer textarea')?.value || ''`);
        if (text !== saved) throw new StepError(`reopened after the reload, the case reads ${JSON.stringify(text.slice(0, 160))}, not the text saved`);
        await tab.eval('navigator.clipboard.writeText("")');
        await tab.click(byText('#drawer button', '/^Copy$/'), '“Copy”');
        await tab.expect(`/Case copied/.test(document.getElementById('toast')?.textContent || '')`, 'copying said nothing was copied', 4000);
        const clip = (await tab.eval('navigator.clipboard.readText()')).split('\r\n').join('\n');
        if (clip !== saved) throw new StepError(`copied after the reload, the clipboard holds ${JSON.stringify(clip.slice(0, 120))}, not the case saved`);
      });
      await step(j, tab, 'On a phone at 390×844: saved, copied and opened as an email', BUDGET.load * 2 + BUDGET.action * 4, async () => {
        await phone(390, 844);
      });
      await step(j, tab, 'On a phone at 360×800: saved, copied and opened as an email', BUDGET.load * 2 + BUDGET.action * 4, async () => {
        await phone(360, 800);
      });
      await step(j, tab, 'No request carried the case or left the site', BUDGET.action, async () => {
        const site = new URL(BASE).origin;
        const sent = tab.sent.slice(from).filter(s => /^https?:/.test(s.url));
        /* The fresh load of /corrections asks for its page at least: none
           seen means the requests were not watched, and the check below
           would prove nothing. */
        if (!sent.some(s => new URL(s.url).pathname === '/corrections')) throw new StepError(`no request for /corrections was seen after the save (${sent.length} seen) — the page's requests were not watched`);
        const carried = sent.filter(s => [id, MARK, encodeURIComponent(MARK)].some(x => s.url.includes(x) || s.body.includes(x)));
        if (carried.length) throw new StepError(`the case went out in ${carried.length} request(s): ${carried[0].method} ${carried[0].url.slice(0, 100)}`);
        const away = sent.filter(s => new URL(s.url).origin !== site);
        if (away.length) throw new StepError(`the page asked ${away.length} address(es) off the site: ${away[0].url.slice(0, 100)}`);
        /* The whole journey, from the first page: neither function is asked,
           by any method, and nothing goes off the site. */
        const all = tab.sent.filter(s => /^https?:/.test(s.url));
        const apis = all.filter(s => /^\/api\/(report|enquiry)\b/.test(new URL(s.url).pathname));
        const off = all.filter(s => new URL(s.url).origin !== site);
        if (apis.length || off.length) throw new StepError(`${apis.length} request(s) to /api/report or /api/enquiry and ${off.length} off the site: ${(apis[0] || off[0]).url.slice(0, 100)}`);
        j.notes.push(`${all.length} requests: ${apis.length} to /api/report or /api/enquiry, ${off.length} off the site`);
        if (await tab.where() !== '/corrections') throw new StepError(`the journey ended on ${await tab.where()}, not /corrections — a mail program or another page was opened`);
      });
      await step(j, tab, 'The local report and enquiry stores hold no new case', BUDGET.action, async () => {
        if (!local) return;
        const after = await cases();
        if (after.report !== before.report || after.enquiry !== before.enquiry) throw new StepError(`the stores went from ${JSON.stringify(before)} to ${JSON.stringify(after)}`);
        j.notes.push(`stores before ${JSON.stringify(before)}, after ${JSON.stringify(after)}`);
      }, local ? undefined : { gated: 'the stores of a deployment are not readable from here; the request check above stands' });
    },
  },
  {
    /* SUBMISSION FROM THE PAGE (the owner's brief, 9 Nov 2026), verified
       twice, as the owner asked on the same day: once as the CUSTOMER sees
       it — the report submitted from the page, a receipt shown, no other
       program opened — and once as STAFF see it — the record found by that
       receipt, with the text the visitor reviewed and nothing else. A
       working button is not completion; a receipt without a record is not
       completion. Against a local server (serve.mjs, whose store is a
       directory it names) both halves run. Against any other address the
       journey does not submit — a synthetic report filed into the owner's
       tracker on every run is not a test — and says so: DEGRADED with the
       reason, whether the store is configured or not. The owner's live
       check is written in docs/report-submission.md. */
    id: 'submission', name: 'Report submission: a data error submitted from the page, a receipt only after the store accepted it, and the record found by that receipt',
    outcomes: ['Customer completion: submitted from the page, receipt shown, no other program opened', 'Operational completion: the record is found by its receipt with the text reviewed', 'Only the reviewed report went: one request, five fields, nothing from saved work'],
    async run(j, tab) {
      const MARK = `synthetic submission ${new Date().toISOString().slice(0, 16)}`;
      const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(new URL(BASE).origin);
      let id = null, text = null, receipt = null, from = 0;
      await step(j, tab, 'Open Apple’s company page and report a data error', BUDGET.load + BUDGET.action, async () => {
        await tab.goto('/company/aapl-apple-inc');
        /* THE OWNER'S DECISION OF 18 NOV 2026 (QTW-002): submitting from the
           page is off; the full submit-and-receipt journey runs against the
           local server only, under the test key the page reads
           (reportSubmitOff, 65-learn.js). Production never sets it. */
        if (local) await tab.eval(`(localStorage.setItem('qt.reportSubmitTest', '1'), true)`);
        await tab.click(visible('[data-action="report-error"]'), '“Report a data error”');
        await tab.expect(`document.getElementById('drawerTitle')?.textContent.trim() === 'Report a data error' && !!document.getElementById('err-description')`, '“Report a data error” opened no form');
        await tab.fill(`document.getElementById('err-shownValue')`, '1,234', 'What the page shows');
        await tab.fill(`document.getElementById('err-description')`, MARK, 'What looks wrong?');
        await tab.click(byText('#drawer button', '/^Save this case here$/'), '“Save this case here”');
        await tab.expect(`/^Case \\S+ saved here, not sent$/.test(document.getElementById('drawerTitle')?.textContent.trim() || '')`, 'saving did not confirm the draft');
        const r = await tab.eval(`({ id: State.corrections[0]?.id || null, text: document.querySelector('#drawer textarea')?.value || '' })`);
        if (!r.id || !r.text.includes(MARK)) throw new StepError(`the draft lacks its id or text: ${JSON.stringify(r).slice(0, 160)}`);
        id = r.id; text = r.text;
      });
      const probe = await fetch(new URL('/api/report', BASE + '/').href, { cache: 'no-store' }).then(r => (r.ok ? r.json() : { configured: false, status: r.status })).catch(e => ({ configured: false, error: e.message }));
      if (!local) {
        /* NOT A LOCAL SERVER — THE EMAIL ROUTE (the owner's decision of 18
           Nov 2026, QTW-002): submitting from the page is off, and the
           journey expects exactly that. It FAILS, never degrades, if a Submit
           button appears here or /api/report answers configured: true. The
           customer step is the email route itself: the draft kept with its
           case id, Copy offered with the id in the text, and "Open in my
           email program" a mailto: to the one address with the id in the
           subject. No mail program is opened and nothing is sent. The
           operational half — the owner finding the report in the mailbox —
           is the owner's by-hand check, gated and said so. */
        const EMAIL_ROUTE = 'email route - submit off by owner decision 18 Nov 2026';
        if (probe.configured === true) throw new StepError('/api/report answers configured: true on this deployment, but submitting from the page is off by the owner’s decision of 18 Nov 2026 (docs/report-submission.md) — the store must not be configured');
        await step(j, tab, 'Customer completion: submitted from the page, receipt shown, no other program opened', BUDGET.action + BUDGET.load, async () => {
          const r = await tab.eval(`(() => {
            const a = document.querySelector('#drawer [data-support-mailto]');
            return { block: document.querySelector('#drawer [data-case-submit]')?.textContent.replace(/\\s+/g, ' ').trim() || null,
              control: !!document.querySelector('#drawer [data-submit-report]'), copy: !!document.querySelector('#drawer [data-copy-case]'),
              text: document.querySelector('#drawer textarea')?.value || '', mailto: a ? a.getAttribute('href') : null,
              address: typeof supportEmail === 'function' ? supportEmail() : null, where: location.pathname };
          })()`);
          if (r.control) throw new StepError('a Submit button is drawn on this deployment: submitting from the page is off by the owner’s decision of 18 Nov 2026');
          if (!r.block || !/^Reports are sent by email\./.test(r.block) || /switched on/.test(r.block)) throw new StepError(`the drawer’s last step says “${(r.block || '').slice(0, 160)}”, not that reports are sent by email`);
          if (!r.copy || !r.text.includes(id)) throw new StepError(`Copy is ${r.copy ? 'offered' : 'missing'} and the text to copy ${r.text.includes(id) ? 'carries' : 'does not carry'} the case id ${id}`);
          if (!r.address) throw new StepError('no report address is published, so the email route cannot be taken');
          const m = /^mailto:([^?]+)\?(.*)$/.exec(r.mailto || '');
          const q = m ? new URLSearchParams(m[2]) : null;
          if (!m || m[1] !== r.address) throw new StepError(`“Open in my email program” links ${r.mailto ? r.mailto.slice(0, 60) : 'nothing'}, not mailto:${r.address}`);
          if (!(q.get('subject') || '').includes(id)) throw new StepError(`the mailto subject “${q.get('subject') || ''}” does not carry the case id ${id}`);
          if ((q.get('body') || '') !== r.text || /[?#]/.test((/^Page: (.*)$/m.exec(q.get('body') || '') || [])[1] || '')) throw new StepError('the mailto body is not the reviewed text, or its page line carries a query string');
          if (r.where !== '/company/aapl-apple-inc') throw new StepError(`the page moved to ${r.where}: another page or program was opened`);
          /* The privacy page says the same (wording approved 27 Nov 2026). */
          await tab.goto('/privacy');
          const pv = await tab.eval(`document.getElementById('views')?.innerText || ''`);
          if (/One form sends something, and only when you press Submit|sends something only where submitting is switched on/.test(pv) || !/The report form does not send anything\. A report reaches the owner only if you copy it, or open it in your email program, and send it yourself to/.test(pv))
            throw new StepError('/privacy describes the report form’s Submit as available, or does not say that copying and emailing is the way to report');
          /* "What you can use today" on /status (23 Nov 2026) lists sending a
             report from the page as not available: true, by decision. */
          await tab.goto('/status');
          const listed = await tab.eval(`[...document.querySelectorAll('#status-impact .status-impact-not dt')].some(d => /^Sending a data-error report from the page/.test(d.textContent.trim()))`);
          if (!listed) throw new StepError('/status does not list sending a report from the page as not available, although it is off by decision');
        });
        await step(j, tab, 'Operational completion: the record is found by its receipt with the text reviewed', BUDGET.action, async () => {}, { gated: 'the owner’s by-hand check: the report arrives in the mailbox with its case id in the subject, and is answered from there' });
        await step(j, tab, 'Only the reviewed report went: one request, five fields, nothing from saved work', BUDGET.action, async () => {
          /* Only the report address counts: the host may inject its own
             bot-protection script, which posts to obfuscated same-origin
             paths (seen on production from 10 Nov 2026) — not this page's
             doing, and nothing of the case. */
          const posts = tab.sent.filter(s => s.method === 'POST' && new URL(s.url).pathname === '/api/report');
          if (posts.length) throw new StepError(`${posts.length} POST request(s) to /api/report were made without anyone pressing Submit: ${posts.slice(0, 3).map(s => `(body ${s.body.length} chars: ${JSON.stringify(s.body.slice(0, 160))})`).join(' | ')}`);
        }, { gated: 'nothing is sent from the page by decision; the mailto carries the reviewed text only, checked above' });
        j.notes.push(EMAIL_ROUTE);
        return;
      }
      if (!probe.configured || probe.store !== 'file' || !probe.dir) throw new StepError(`the local server names no file store (/api/report answered ${JSON.stringify(probe).slice(0, 160)}) — serve.mjs sets QT_REPORTS_DIR itself`);
      await step(j, tab, 'Customer completion: submitted from the page, receipt shown, no other program opened', BUDGET.action * 2, async () => {
        await tab.expect(`!!document.querySelector('#drawer [data-submit-report]')`, async () => `no Submit control appeared: the drawer says “${await tab.eval(`document.querySelector('#drawer [data-case-submit]')?.textContent || ''`)}”`, 6000);
        from = tab.sent.length;
        await tab.click(`document.querySelector('#drawer [data-submit-report]')`, '“Submit this report”');
        await tab.expect(`/^Case \\S+ submitted — receipt QTR-\\d+$/.test(document.getElementById('drawerTitle')?.textContent.trim() || '')`,
          async () => `submitting left the drawer titled “${await tab.eval(`document.getElementById('drawerTitle')?.textContent.trim() || ''`)}” saying “${await tab.eval(`document.querySelector('#drawer [data-submit-status]')?.textContent || document.querySelector('#drawer [data-case-submit]')?.textContent || ''`)}”`, 8000);
        const r = await tab.eval(`({ title: document.getElementById('drawerTitle')?.textContent.trim(), status: State.corrections[0]?.status, sub: State.corrections[0]?.submitted || null,
          stored: (JSON.parse(localStorage.getItem('vl.corrections') || 'null') || [])[0]?.submitted?.receipt || null, where: location.pathname })`);
        receipt = r.sub?.receipt || null;
        if (!receipt || r.stored !== receipt || r.status !== `submitted — receipt ${receipt}`) throw new StepError(`the case is not kept as submitted under its receipt: ${JSON.stringify(r).slice(0, 200)}`);
        if (r.where !== '/company/aapl-apple-inc') throw new StepError(`the page moved to ${r.where}: another page or program was opened`);
        await tab.goto('/corrections');
        await tab.expect(`[...document.querySelectorAll('#my-cases tr')].some(r => r.querySelector('td')?.textContent.trim() === ${JSON.stringify(id)} && /submitted — receipt ${receipt}/.test(r.textContent))`,
          async () => `after a fresh load /corrections does not list ${id} as submitted with ${receipt}: “${(await tab.eval(`document.getElementById('my-cases')?.innerText || ''`)).replace(/\\s+/g, ' ').slice(0, 200)}”`);
      });
      await step(j, tab, 'Operational completion: the record is found by its receipt with the text reviewed', BUDGET.action, async () => {
        const { readFile } = await import('node:fs/promises');
        const { join } = await import('node:path');
        let rec;
        try { rec = JSON.parse(await readFile(join(probe.dir, `${receipt}.json`), 'utf8')); }
        catch (e) { throw new StepError(`staff would not find ${receipt} in the store (${probe.dir}): ${e.message}`); }
        if (rec.receipt !== receipt || rec.id !== id || rec.kind !== 'data-error') throw new StepError(`the record found is not this case: ${JSON.stringify(rec).slice(0, 160)}`);
        if (rec.report !== text) throw new StepError(`the record's text differs from the text the visitor reviewed: ${JSON.stringify(rec.report.slice(0, 120))}`);
        if (rec.page !== '/company/aapl-apple-inc' || /[?#]/.test(rec.page)) throw new StepError(`the record's page is ${rec.page}`);
        if (!/^\d{4}-\d{2}-\d{2}T/.test(rec.acceptedAt || '')) throw new StepError('the record carries no acceptance time');
      });
      await step(j, tab, 'Only the reviewed report went: one request, five fields, nothing from saved work', BUDGET.action, async () => {
        const sent = tab.sent.slice(from).filter(s => /^https?:/.test(s.url));
        const posts = sent.filter(s => s.method === 'POST');
        if (posts.length !== 1 || new URL(posts[0].url).pathname !== '/api/report') throw new StepError(`${posts.length} POST request(s) were made: ${posts.map(s => `${s.method} ${s.url}`).join(', ').slice(0, 200)}`);
        let body;
        try { body = JSON.parse(posts[0].body); } catch { throw new StepError('the submission was not JSON'); }
        const keys = Object.keys(body).sort().join(',');
        if (!['build,id,kind,page,report', 'id,kind,page,report'].includes(keys)) throw new StepError(`the submission carried fields beyond the report: ${keys}`);
        if (body.report !== text || body.id !== id || /[?#]/.test(body.page)) throw new StepError('the submission is not the reviewed text, or its page carries a query');
        const away = sent.filter(s => new URL(s.url).origin !== new URL(BASE).origin);
        if (away.length) throw new StepError(`the page asked ${away.length} address(es) off the site: ${away[0].url.slice(0, 100)}`);
        await tab.eval(`(localStorage.removeItem('qt.reportSubmitTest'), true)`);
      });
    },
  },
  {
    /* THE ENQUIRY FORM (the owner, 16 Nov 2026), verified twice like the
       report submission: as the VISITOR sees it — an enquiry sent from the
       Contact page, a reference shown only after the store held it, no
       other program opened — and as STAFF see it — the record found by its
       submission ID, holding what the visitor wrote and nothing else.
       The form is offered only when LAUNCH.enquiry.retention holds the
       sentence saying how long an enquiry is kept, and source ships it
       empty until the owner's store is working. So the first step checks
       the state the build is actually in: no sentence, no button, and a
       privacy page that names no enquiry. Against a local server the
       journey then sets the sentence in the page (never in source) and
       sends one made-up enquiry into the directory serve.mjs names.
       Against any other address it sends nothing — a synthetic enquiry in
       the owner's store on every run is not a test — and the outcome steps
       are gated with that reason; DEGRADED only if that build offers the
       form, because then a visitor's path exists that nothing here walked. */
    id: 'enquiry', name: 'Enquiry: sent from the Contact page, a reference only after the store held it, and the record found by its submission',
    outcomes: ['The form is offered only with its retention sentence, and the privacy page says so with it', 'Customer completion: an enquiry sent from the page, a reference shown, no other program opened', 'A send that fails confirms nothing and keeps what was typed', 'Operational completion: the record is found by its submission ID with what the visitor wrote', 'Only the enquiry went: one request, its own fields, nothing from saved work'],
    async run(j, tab) {
      const local = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(new URL(BASE).origin);
      const KEPT = 'An enquiry is kept for a journey’s length and then deleted (a sentence set by the test, not the site’s).';
      const NEED = `Synthetic enquiry ${new Date().toISOString().slice(0, 16)}: comparing two ways to buy one flat.`;
      const read = `({ offered: typeof enquiryOffered === 'function' ? enquiryOffered() : null, button: !!document.querySelector('[data-enquiry-open]'), text: document.getElementById('views').innerText })`;
      let shipped = null, from = 0, reference = null, submissionId = null;
      await step(j, tab, 'The form is offered only with its retention sentence, and the privacy page says so with it', BUDGET.load * 3 + BUDGET.action, async () => {
        await tab.goto('/contact');
        const c = await tab.eval(read);
        if (c.offered === null) throw new StepError('this build has no enquiry form at all (enquiryOffered is not defined)');
        if (c.button !== c.offered) throw new StepError(`Contact ${c.button ? 'draws' : 'draws no'} enquiry button although the build ${c.offered ? 'offers' : 'does not offer'} the form`);
        await tab.goto('/privacy');
        const p = await tab.eval(read);
        const names = /\/api\/enquiry/.test(p.text);
        if (names !== c.offered) throw new StepError(`Privacy ${names ? 'describes' : 'does not describe'} the enquiry form although the build ${c.offered ? 'offers' : 'does not offer'} it`);
        if (c.offered && !/Supabase/.test(p.text)) throw new StepError('Privacy describes the enquiry form without naming where an enquiry is stored');
        /* "What you can use today" on /status (23 Nov 2026) lists sending an
           enquiry as not available only while the build offers no form. */
        await tab.goto('/status');
        const listed = await tab.eval(`[...document.querySelectorAll('#status-impact .status-impact-not dt')].some(d => /^Sending an enquiry from the site/.test(d.textContent.trim()))`);
        if (listed === c.offered) throw new StepError(`/status ${listed ? 'lists' : 'does not list'} sending an enquiry as not available, although the build ${c.offered ? 'offers' : 'does not offer'} the form`);
        shipped = c.offered;
      });
      const probe = await fetch(new URL('/api/enquiry', BASE + '/').href, { cache: 'no-store' }).then(r => (r.ok ? r.json() : { configured: false, status: r.status })).catch(e => ({ configured: false, error: e.message }));
      if (!local) {
        const why = shipped
          ? 'not exercised against this deployment: an enquiry sent here would put a synthetic record in the owner’s store and a notice in their inbox on every run; the owner’s one controlled check is in docs/enquiry-submission.md'
          : 'this build does not offer the enquiry form (no retention sentence is set), so there is nothing a visitor could send; sending is proven on the local server in CI';
        await step(j, tab, 'Customer completion: an enquiry sent from the page, a reference shown, no other program opened', BUDGET.action, async () => {
          if (shipped && !probe.configured) throw new StepError(`the build offers the enquiry form but the deployment has no store (/api/enquiry answered ${probe.status || 'configured: false'}): a visitor would be told it is not switched on`);
        }, { gated: why });
        await step(j, tab, 'A send that fails confirms nothing and keeps what was typed', BUDGET.action, async () => {}, { gated: 'no enquiry is sent here, so no failure is staged; proven on the local server in CI' });
        await step(j, tab, 'Operational completion: the record is found by its submission ID with what the visitor wrote', BUDGET.action, async () => {}, { gated: shipped ? 'the owner’s by-hand check (docs/enquiry-submission.md): find the row by its submission ID, set its owner, then delete it' : why });
        await step(j, tab, 'Only the enquiry went: one request, its own fields, nothing from saved work', BUDGET.action, async () => {
          const posts = tab.sent.filter(s => s.method === 'POST' && new URL(s.url).pathname === '/api/enquiry');
          if (posts.length) throw new StepError(`${posts.length} POST request(s) to /api/enquiry were made without anyone pressing Send`);
        }, { gated: 'no enquiry was sent, so there is no request to inspect; proven on the local server in CI' });
        if (shipped) j.degrade(why, '/contact');
        return;
      }
      if (probe.notifies) throw new StepError('the local server has an email key in its environment (QT_ENQUIRY_RESEND_KEY): this journey would send a real email, so it sends nothing — unset the key and run again');
      if (!probe.configured || !probe.dir) throw new StepError(`the local server names no file store (/api/enquiry answered ${JSON.stringify(probe).slice(0, 160)}) — serve.mjs sets QT_ENQUIRY_DIR itself`);
      await step(j, tab, 'A send that fails confirms nothing and keeps what was typed', BUDGET.load + BUDGET.action * 4, async () => {
        /* The notice's three details are set in this page only, as a
           deployment's source would have them, and the page is drawn again. */
        await tab.goto('/contact');
        await tab.eval(`(Object.assign(LAUNCH.enquiry, { retention: ${JSON.stringify(KEPT)}, storeRegion: 'Testregion', mailboxHost: 'Testmailhost' }), navigate('/privacy'), true)`);
        await tab.expect(`(t => /\\/api\\/enquiry/.test(t) && t.includes(${JSON.stringify(KEPT)}) && /Supabase hosts in Testregion/.test(t) && /which Testmailhost hosts/.test(t))(document.getElementById('views').innerText)`, 'with the notice’s three details set, Privacy does not describe the enquiry form with its retention sentence, the store’s region and the mailbox’s host');
        const stale = await tab.eval(`(t => ['which collects nothing on a server', 'this build collects none on a server', 'This build collects none on a server', 'holds nothing about you on a server', 'This build does not read or keep those requests', 'no server-side record of you', 'One form sends something'].filter(x => t.includes(x)))(document.getElementById('views').innerText)`);
        if (stale.length) throw new StepError(`with the form offered, Privacy still says: “${stale.join('”, “')}”`);
        await tab.eval(`(navigate('/contact'), true)`);
        await tab.expect(`!!document.querySelector('[data-enquiry-open]')`, 'with the sentence set, Contact draws no enquiry button');
        await tab.click(`document.querySelector('[data-enquiry-open]')`, '“Send an enquiry”');
        await tab.expect(`!!document.querySelector('#drawer [data-enquiry-form]')`, async () => `the drawer shows no form: “${(await tab.eval(`document.getElementById('drawer')?.innerText || ''`)).replace(/\s+/g, ' ').slice(0, 200)}”`, 6000);
        const said = await tab.eval(`document.querySelector('#drawer [data-enquiry-form]').innerText`);
        if (!said.includes(KEPT)) throw new StepError('the form does not say how long an enquiry is kept, beside the Send button');
        /* Pressed with nothing typed: nothing is sent, and the form says so. */
        from = tab.sent.length;
        await tab.click(`document.querySelector('#drawer [data-enquiry-send]')`, '“Send this enquiry”, with nothing typed');
        await tab.expect(`/^Not sent yet/.test(document.querySelector('#drawer [data-enquiry-status]')?.textContent || '') && document.querySelectorAll('#drawer [aria-invalid="true"]').length >= 3 && document.activeElement?.id === 'enq-topic'`, 'an empty form was not refused in the page with its fields marked invalid and focus on the first');
        if (tab.sent.slice(from).some(s => s.method === 'POST')) throw new StepError('an empty form made a request');
        await tab.choose(`document.getElementById('enq-topic')`, 'property', 'What it is about — Property Intelligence');
        await tab.fill(`document.getElementById('enq-name')`, 'TEST Journey', 'Your name');
        await tab.fill(`document.getElementById('enq-email')`, 'journey@example.test', 'Email address');
        await tab.fill(`document.getElementById('enq-need')`, NEED, 'What you need');
        /* The store fails, staged in the page: the one request the form
           makes is answered 502 as the function answers it. No reference,
           no "received", every answer still in its field, focus back on
           the button — and nothing reached the server. */
        from = tab.sent.length;
        await tab.eval(`(window.__enqFetch = window.fetch, window.fetch = (u, o) => (o && o.method === 'POST'
          ? Promise.resolve(new Response(JSON.stringify({ ok: false, reason: 'store-failed', error: 'staged' }), { status: 502, headers: { 'content-type': 'application/json' } }))
          : window.__enqFetch(u, o)), true)`);
        await tab.click(`document.querySelector('#drawer [data-enquiry-send]')`, '“Send this enquiry”, with the store failing');
        await tab.expect(`/may not have arrived/.test(document.querySelector('#drawer [data-enquiry-status]')?.textContent || '')`,
          async () => `a failed send left the form saying “${await tab.eval(`document.querySelector('#drawer [data-enquiry-status]')?.textContent || ''`)}”`, 6000);
        const f = await tab.eval(`(window.fetch = window.__enqFetch, { title: document.getElementById('drawerTitle')?.textContent.trim(), received: !!document.querySelector('#drawer [data-enquiry-received]'),
          name: document.getElementById('enq-name')?.value, email: document.getElementById('enq-email')?.value, need: document.getElementById('enq-need')?.value, topic: document.getElementById('enq-topic')?.value,
          text: document.getElementById('drawer').innerText, focus: document.activeElement?.hasAttribute('data-enquiry-send'), disabled: document.querySelector('#drawer [data-enquiry-send]')?.disabled })`);
        if (f.received || f.title !== 'Send an enquiry' || /QTE-\d{6}/.test(f.text)) throw new StepError(`a failed send was confirmed: titled “${f.title}”`);
        if (f.name !== 'TEST Journey' || f.email !== 'journey@example.test' || f.need !== NEED || f.topic !== 'property') throw new StepError(`a failed send lost what was typed: ${JSON.stringify({ name: f.name, email: f.email, topic: f.topic, need: (f.need || '').slice(0, 40) })}`);
        if (!f.focus || f.disabled) throw new StepError('after a failed send the Send button is not focused and ready to press again');
        if (tab.sent.slice(from).some(s => s.method === 'POST')) throw new StepError('the staged failure reached the server');
      });
      await step(j, tab, 'Customer completion: an enquiry sent from the page, a reference shown, no other program opened', BUDGET.action * 3, async () => {
        /* Sent again with the same answers: the retry a visitor would make. */
        from = tab.sent.length;
        await tab.click(`document.querySelector('#drawer [data-enquiry-send]')`, '“Send this enquiry”');
        await tab.expect(`/^Enquiry received — reference QTE-\\d{6}-[2-9A-HJKMNP-Z]{4}$/.test(document.getElementById('drawerTitle')?.textContent.trim() || '')`,
          async () => `sending left the drawer titled “${await tab.eval(`document.getElementById('drawerTitle')?.textContent.trim() || ''`)}” saying “${await tab.eval(`document.querySelector('#drawer [data-enquiry-status]')?.textContent || ''`)}”`, 8000);
        const r = await tab.eval(`({ ref: document.querySelector('#drawer [data-enquiry-received]')?.getAttribute('data-enquiry-received') || null, text: document.getElementById('drawer').innerText, where: location.pathname,
          focus: document.activeElement?.hasAttribute('data-enquiry-received') })`);
        reference = r.ref;
        if (!reference) throw new StepError('the confirmation carries no reference');
        if (!r.focus) throw new StepError('focus was dropped when the form was replaced by the confirmation');
        if (!/not been read yet/.test(r.text) || !/no reply time is promised/.test(r.text) || !/not an order/.test(r.text)) throw new StepError(`the confirmation does not say it is unread, unpromised and not an order: “${r.text.replace(/\s+/g, ' ').slice(0, 200)}”`);
        if (r.where !== '/contact') throw new StepError(`the page moved to ${r.where}: another page or program was opened`);
      });
      await step(j, tab, 'Operational completion: the record is found by its submission ID with what the visitor wrote', BUDGET.action, async () => {
        const post = tab.sent.slice(from).find(s => s.method === 'POST' && new URL(s.url).pathname === '/api/enquiry');
        try { submissionId = JSON.parse(post.body).submissionId; } catch { throw new StepError('the request that was sent could not be read back'); }
        const { readFile, rm } = await import('node:fs/promises');
        const { join } = await import('node:path');
        const file = join(probe.dir, `enquiry-${String(submissionId).toLowerCase()}.json`);
        let rec;
        try { rec = JSON.parse(await readFile(file, 'utf8')); }
        catch (e) { throw new StepError(`staff would not find submission ${submissionId} in the store (${probe.dir}): ${e.message}`); }
        if (rec.reference !== reference) throw new StepError(`the record's reference is ${rec.reference}, the visitor was shown ${reference}`);
        if (rec.name !== 'TEST Journey' || rec.email !== 'journey@example.test' || rec.phone !== null || rec.topic !== 'property' || rec.reply_by !== 'email') throw new StepError(`the record is not what was typed: ${JSON.stringify({ name: rec.name, email: rec.email, phone: rec.phone, topic: rec.topic, reply_by: rec.reply_by })}`);
        if (rec.values?.need !== NEED || rec.values?.page !== '/contact') throw new StepError(`the record's words or page differ: ${JSON.stringify(rec.values).slice(0, 200)}`);
        if (!['not-configured', 'sent', 'failed', 'pending'].includes(rec.notify_status)) throw new StepError(`the record does not say what became of the notice: ${rec.notify_status}`);
        for (const k of ['owner', 'status', 'next_action', 'logged_at']) if (rec[k] != null) throw new StepError(`the site wrote the staff field ${k}`);
        /* The journey's own made-up record, in a directory the local server
           named: removed so that repeated runs never meet the daily limit. */
        await rm(file, { force: true });
      });
      await step(j, tab, 'Only the enquiry went: one request, its own fields, nothing from saved work', BUDGET.action, async () => {
        const sent = tab.sent.slice(from).filter(s => /^https?:/.test(s.url));
        const posts = sent.filter(s => s.method === 'POST');
        if (posts.length !== 1 || new URL(posts[0].url).pathname !== '/api/enquiry') throw new StepError(`${posts.length} POST request(s) were made: ${posts.map(s => `${s.method} ${s.url}`).join(', ').slice(0, 200)}`);
        const body = JSON.parse(posts[0].body), keys = Object.keys(body).sort().join(',');
        if (!['build,email,name,need,page,phone,replyBy,submissionId,timing,topic', 'email,name,need,page,phone,replyBy,submissionId,timing,topic'].includes(keys)) throw new StepError(`the enquiry carried fields beyond its own: ${keys}`);
        if (body.need !== NEED || /[?#]/.test(body.page)) throw new StepError('the enquiry is not what was typed, or its page carries a query');
        const away = sent.filter(s => new URL(s.url).origin !== new URL(BASE).origin);
        if (away.length) throw new StepError(`the page asked ${away.length} address(es) off the site: ${away[0].url.slice(0, 100)}`);
      });
    },
  },
  {
    id: 'ctas', name: 'Primary calls to action land on working pages',
    /* Landings only: a press that reaches a working page proves the link,
       not the tool behind it (D15). */
    outcomes: [],
    async run(j, tab) {
      const failures = [];
      let checked = 0;
      /* Served as a first visit would be: 200, or a redirect on this site to
         a page that is — and the address it ends at. */
      const served = async (href) => {
        let url = new URL(href, BASE + '/').href;
        for (let hop = 0; hop < 3; hop++) {
          const r = await fetch(url, { redirect: 'manual' }).catch(e => ({ status: 0, error: e.message }));
          if ([301, 302, 307, 308].includes(r.status)) { url = new URL(r.headers.get('location'), url).href; continue; }
          return { status: r.status, path: new URL(url).pathname };
        }
        return { status: 'a redirect loop', path: null };
      };
      /* One press, and the page it lands on: the address the call to action
         names (or the one the site redirects that address to), drawn by the
         app as a page that is not the not-found card, with something in it,
         logging no error, and served 200. A press that leaves the reader
         where they were is a call to action that goes nowhere, whatever its
         href says — the page it stays on is a working page, which is why
         the address is held to, not only the page. A failure here is
         recorded and the rest are still pressed, so one run names every
         broken call to action. */
      const press = async (source, find, label, stepName) => {
        const errsAt = tab.errors.length;
        const from = await tab.where() || source;
        const href = await tab.eval(`(${find})?.getAttribute('href') || null`).catch(() => null);
        const r = await timed(j, tab, stepName, BUDGET.action, async () => {
          if (!href) throw new StepError(`“${label}” on ${source} is not a link`);
          const target = new URL(href, BASE + '/').pathname;
          const fin = await served(href);
          const want = [...new Set([target, fin.path].filter(Boolean))];
          await tab.click(find, `“${label}”`);
          await tab.waitFor(`${JSON.stringify(want)}.includes(location.pathname)`, 6000);
          await tab.waitFor(`typeof realPending !== 'undefined' && !realPending && !!State.view`, 15000);
          await sleep(400);
          const at = await tab.eval(`({ view: State.view, path: location.pathname + location.search, pathname: location.pathname, len: (document.querySelector('main')?.innerText || '').trim().length })`);
          if (!want.includes(at.pathname)) {
            throw new StepError(at.pathname === new URL(from, BASE + '/').pathname
              ? `“${label}” (${href}) goes nowhere: pressed, it left the reader on ${at.path}`
              : `“${label}” (${href}) lands on ${at.path}, not on ${want.join(' or ')}`);
          }
          if (at.view === 'notfound') throw new StepError(`“${label}” (${href}) lands on the not-found card at ${at.path}`);
          if (at.len < 80) throw new StepError(`“${label}” (${href}) lands on an empty page at ${at.path}`);
          const errs = unexpectedErrors(tab.errors.slice(errsAt));
          if (errs.length) throw new StepError(`“${label}” (${href}) logs ${errs.length} error(s) at ${at.path}: ${errs[0].text}`);
          if (fin.status !== 200) throw new StepError(`“${label}” links to ${href}, which is served ${fin.status}`);
        });
        if (r.ok) checked++;
        else failures.push({ step: stepName, route: r.route, why: r.why });
      };
      /* The product cards under "What would you like to do?": each card's
         task (its one action, plan 3.3), the Property card's "Try the
         Scenario Lab", and the Equities chart's link to Apple's page — not
         what a closed ⓘ holds. */
      const CARDS = '#products a.pub-card-link[href], #products .pub-card-also a[href], #products a.pub-vis-link[href]';
      /* A control's name as a reader reads it: a card's or a link's heading
         where it has one, else its text. */
      const LABEL = `(n) => (n.getAttribute('aria-label') || n.querySelector('h3, strong')?.textContent || n.textContent).trim().replace(/\\s+/g, ' ').slice(0, 60)`;
      const list = (sel) => tab.eval(`[...document.querySelectorAll(${JSON.stringify(sel)})].filter(n => n.getClientRects().length).map(${LABEL})`);

      /* The pages the calls to action are pressed FROM. press() judges the
         page each one lands on; an error logged while a source page loads
         was judged by nothing — the homepage could throw on every load and
         all five journeys passed, since no call to action lands on it. It
         is a part of the path the press does not need, so it degrades the
         journey (DEGRADED, the page named) rather than failing a press. */
      const sourceErrs = new Map();
      const load = async (path) => {
        const at = tab.errors.length;
        try { await tab.goto(path); } finally {
          const errs = unexpectedErrors(tab.errors.slice(at));
          if (errs.length && !sourceErrs.has(path)) sourceErrs.set(path, `${errs.length} error(s) logged while ${path} loaded: ${errs[0].text}`);
        }
      };

      /* The dashboard first, while this browser holds nothing of its own:
         the three product cards are what a new reader sees. */
      await step(j, tab, 'Open My Dashboard', BUDGET.load, () => load('/app'));
      const steps = await list('main .dash-tools a[href], main .dash-more a[href]');
      if (!steps.length) failures.push({ step: 'Open My Dashboard', route: '/app', why: 'the dashboard shows no product or supporting actions to a first-time reader' });
      for (let i = 0; i < steps.length; i++) {
        await load('/app').catch(() => {});
        await press('/app', `[...document.querySelectorAll('main .dash-tools a[href], main .dash-more a[href]')].filter(n => n.getClientRects().length)[${i}]`, steps[i], `Dashboard action “${steps[i]}”`);
      }

      await load('/').catch(() => {});
      await press('/', visible('a.pub-cta'), 'Open workspace', 'The header’s “Open workspace”');

      await load('/').catch(() => {});
      const cards = await list(CARDS);
      if (!cards.length) failures.push({ step: 'Homepage cards', route: '/', why: 'the homepage shows no product card that opens anything' });
      for (let i = 0; i < cards.length; i++) {
        await load('/').catch(() => {});
        await press('/', `[...document.querySelectorAll(${JSON.stringify(CARDS)})].filter(n => n.getClientRects().length)[${i}]`, cards[i], `Homepage card “${cards[i]}”`);
      }

      /* THE PROPERTY LANDING (/property-investing): its one primary call to
         action, into the calculator's quick model. */
      await load('/property-investing').catch(() => {});
      await press('/property-investing', visible('#views a.pi-cta-primary'), 'Start with the quick model', '/property-investing: “Start with the quick model”');

      /* THE HOMEPAGE'S PROPERTY CARD (plan item 3.8): the compact Scenario
         Lab on the sample deal. Its price, moved to the far end of its
         span, moves all three of its figures — Monthly repayment, Cash
         required and Monthly position — in place. A failure here is
         recorded with the presses. */
      await load('/').catch(() => {});
      {
        const r = await timed(j, tab, 'Homepage Property card: moving the price moves its three figures', BUDGET.action, async () => {
          const m = await tab.eval(`(async () => {
            const r = document.querySelector('#pub-lab-price');
            if (!r) return null;
            const read = () => [...document.querySelectorAll('[data-product="property"] .pub-lab-figs dd')].map(d => d.textContent.trim());
            const before = read();
            r.focus();
            r.value = String(Number(r.max)); r.dispatchEvent(new Event('input', { bubbles: true }));
            await new Promise(res => setTimeout(res, 150));
            return { before, after: read(), price: document.querySelector('#pub-lab-price-v')?.textContent.trim() };
          })()`);
          if (!m) throw new StepError('the homepage has no Property price to move');
          if (m.before.length !== 3) throw new StepError(`the Property card shows ${m.before.length} figures, not three`);
          const still = m.after.map((v, i) => (v === m.before[i] ? i : -1)).filter(i => i >= 0);
          if (still.length) throw new StepError(`at ${m.price} the Property card's figures ${m.before.join(', ')} became ${m.after.join(', ')} — ${still.length} did not move`);
        });
        if (r.ok) checked++;
        else failures.push({ step: 'Homepage Property card: moving the price moves its three figures', route: '/', why: r.why });
      }

      /* Each product's own row of tabs, pressed along the row as a reader
         moves through a product — from its landing: Property's is the
         Scenario Lab since N3 (D18), the calculator one of its tabs. */
      for (const [product, source] of [['Equities', '/research'], ['Property', '/property'], ['Scanner', '/app/scanner']]) {
        await load(source).catch(() => {});
        const tabs = await list('nav.ptabs a[href]');
        if (!tabs.length) { failures.push({ step: `${product} tabs`, route: source, why: `no row of product tabs on ${source}` }); continue; }
        for (let i = 0; i < tabs.length; i++) {
          const find = `[...document.querySelectorAll('nav.ptabs a[href]')].filter(n => n.getClientRects().length).find(n => (${LABEL})(n) === ${JSON.stringify(tabs[i])})`;
          if (!await tab.eval(`!!(${find})`)) await load(source).catch(() => {});
          await press(source, find, tabs[i], `${product} tab “${tabs[i]}”`);
        }
      }
      /* Every call to action was pressed; the first that failed is the
         journey's failing step, and the note names them all. */
      if (failures.length) {
        j.fail(failures[0].step, failures[0].route,
          `${failures.length} of ${checked + failures.length} calls to action failed — ${failures.map(f => `${f.step}: ${f.why}`).join(' · ')}`);
        sourceErrs.forEach(why => j.notes.push(why));
      } else {
        sourceErrs.forEach((why, path) => j.degrade(why, path));
        /* COUNTED FROM THE STEPS (the daily audit of 10 Oct 2026): "30
           destinations" sat over 31 steps. The first step opens the
           dashboard and is not a call to action; every step after it is
           one — journeysServed says it the same way, from the steps. */
        j.notes.push(`${ctaSaid(j.steps.length - 1)}, each landing on a working page`);
      }
    },
    /* A console error on a page a call to action lands on is that call
       to action failing, so it is judged there (press); one on a page they
       are pressed from degrades the journey (load, above). Neither is
       judged again at the end. */
    errorsJudged: true,
  },
];

/* THE OUTCOME STEPS (D15). By journey: the steps that do something and
   check the result it must produce — what a 'live' row's proof may name
   (register-check). A journey's own declaration, held to its code twice:
   the self-test finds each name as a step the journey's run takes, and a
   run that completes without taking one of them fails (main, below). */
export const OUTCOME_STEPS = Object.freeze(Object.fromEntries(JOURNEYS.map(x => [x.id, Object.freeze([...(x.outcomes || [])])])));
export const JOURNEY_NAMES = Object.freeze(Object.fromEntries(JOURNEYS.map(x => [x.id, x.name])));

/* ─── RUN ─────────────────────────────────────────────────────────────────── */
async function main() {
  await where();
  const ranAt = new Date().toISOString();
  const who = await commitServed();
  const app = await servedApp();
  const todo = JOURNEYS.filter(x => !ONLY.length || ONLY.includes(x.id));
  if (!todo.length) { console.error(`no journey is called ${ONLY.join(', ')} — they are ${JOURNEYS.map(x => x.id).join(', ')}`); process.exit(2); }
  console.log(`journeys against ${BASE}${who.commit ? ` — commit ${who.commit.slice(0, 12)} (${who.commitFrom})` : ` — ${who.commitFrom}`}${OWNER_MACHINE ? ' — the personal lane answered 404 in the browser; the scanner reads a synthetic history' : ''}`);
  let browser;
  try { browser = await startBrowser(); }
  catch (e) { console.error(`FAIL  ${e.message}`); process.exit(2); }
  const results = [];
  try {
    for (const def of todo) {
      const j = new Journey(def.id, def.name);
      const t0 = Date.now();
      let tab = null;
      try {
        tab = await openTab(browser, { storage: def.storage ? def.storage() : null, ...(def.phone ? { width: 390, height: 844, mobile: true } : {}) });
        await def.run(j, tab);
      } catch (e) {
        if (e !== STOP) j.fail(j.steps.length ? j.steps[j.steps.length - 1].name : 'Start', tab ? await tab.where() : null, `the check itself broke: ${e.message}`);
      }
      /* A journey that completed without one of the outcome steps it
         declares would be recorded as proving what it never checked. */
      const skipped = (def.outcomes || []).filter(n => !j.steps.some(s => s.name === n));
      if (j.status !== 'FAIL' && skipped.length) j.fail(skipped[0], tab ? await tab.where() : null, `the check itself broke: the journey declares “${skipped.join('”, “')}” an outcome step and never took it`);
      j.ms = Date.now() - t0;
      if (tab && !def.errorsJudged && j.status !== 'FAIL') {
        const errs = unexpectedErrors(tab.errors);
        if (errs.length) j.degrade(`${errs.length} error(s) logged along the way: ${errs.slice(0, 2).map(e => e.text).join(' | ')}`);
      }
      if (tab) await tab.close();
      results.push(j);
      const tag = j.status.padEnd(9);
      console.log(`${tag} ${j.id.padEnd(9)} ${j.name}  ${fmtS(j.ms)}`);
      if (j.status === 'FAIL') console.log(`          failed at “${j.failedStep}” on ${j.route || 'no page'}: ${j.notes[0]}`);
      else if (j.notes.length) console.log(`          ${j.notes.join(' · ')}`);
    }
  } finally { await browser.close(); }

  const doc = { kind: RESULT_KIND, schema: 2, ranAt, url: BASE, commit: who.commit, commitFrom: who.commitFrom, ...(app ? { app } : {}), ...(TRIGGER ? { trigger: TRIGGER } : {}), ...(RUN ? { run: RUN } : {}), journeys: results.map(r => r.toJSON()) };
  const problem = resultProblem(doc);
  if (problem) { console.error(`FAIL  the result is not a valid result: ${problem}`); process.exit(2); }
  if (has('json')) {
    const f = flag('json');
    if (f) { mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, JSON.stringify(doc, null, 2) + '\n'); console.log(`wrote ${f}`); }
    else process.stdout.write(JSON.stringify(doc, null, 2) + '\n');
  }
  const md = flag('markdown');
  if (md) { mkdirSync(dirname(md), { recursive: true }); writeFileSync(md, markdown(doc)); console.log(`wrote ${md}`); }
  const n = (s) => results.filter(r => r.status === s).length;
  console.log(`\n${n('PASS')} pass, ${n('DEGRADED')} degraded, ${n('FAIL')} fail — ${results.length} journeys against ${BASE}`);
  process.exit(n('FAIL') ? 1 : 0);
}

if (MAIN && has('self-test')) selfTest();
if (MAIN) main().catch(e => { console.error(`FAIL  the journeys could not run: ${e.stack || e.message}`); process.exit(2); });
