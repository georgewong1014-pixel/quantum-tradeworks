/* ==========================================================================
   MY PROPERTIES — ONE STORE FOR EVERY PROPERTY A READER SAVES
   --------------------------------------------------------------------------
   Four things each held part of "the property I am working on", and none of
   them knew about the others: the calculator's deal (one, overwritten by the
   next), the work bar's snapshots of it ("Save this deal", listed again as
   tool snapshots in Saved Models, each a frozen copy that nothing could
   edit), the deal a shared link or the launcher put aside ("Restore my
   previous deal"), and an opportunity opened in the calculator, which laid
   its figures over whatever deal was there and kept nothing. A second
   property meant retyping the first to get back to it, and there was no
   list of the properties a reader had.

   So a saved property is now a model the calculator edits, in ONE store.
   The store is the saved-work list the snapshots already lived in
   (15-derivation.js), because that list is already what the export, a
   backup, Your data, Saved Models and the dashboard read, and what the
   privacy page names: a property saved here is carried and listed by every
   one of them without a second list to fall out of step with the first. A
   property record is the snapshot's record, grown:

     { id, kind: 'property', name, createdAt, updatedAt,
       payload: { deal },   ← the inputs: the calculator's whole deal — price,
                              deposit, financing, rent, vacancy, expenses,
                              district, evidence, checklist — under the name
                              the saved-work store has always given them
       scenarios: [{ id, name, overrides, createdAt, updatedAt }],
       source?: { kind: 'opportunity', id, name },
       savedAt, modelVersion, asOf, editor, stamp }   ← as saved work carries

   The calculator's deal (State.deal, the `deal` key) is the working copy of
   the ACTIVE property: `modelId` names which one, `scenarioId` which of its
   scenarios is open. Every property tool — financing, returns, sensitivity,
   the tests, the grade, the decision record, the report — reads that one
   deal, so a figure is typed once. It is written as it is edited, so a
   reload keeps it; the property is changed by "Save this property", so a
   change can be tried, compared as a scenario, or discarded, and the page
   says which state it is in ("Editing: <name> · saved <time>" or "Unsaved
   changes").

   A scenario is the property with some inputs changed. It stores only what
   differs from the property as saved (its overrides); everything else
   follows the property, so a scenario saved on a rent of 2,000 still has
   the price the property has today.

   WHAT IS NOT MOVED. The deal kept aside by a shared link or the launcher
   stays where they put it (55-views-public.js writes it), and "Restore my
   previous deal" still puts it back — now as the property it belonged to,
   because it carries its `modelId`. Work that exists nowhere else is never
   replaced without being kept aside the same way (propertySetAside).
   ========================================================================== */

/* The two fields that say which property the deal on the calculator is a
   copy of. They are never part of a property's inputs, never in a shared
   link (SHARE_KEYS is the default deal's own fields), and never compared. */
const PM_POINTERS = ['modelId', 'scenarioId'];
const pmInputsOf = (rec) => (rec && isRecord(rec.payload?.deal) ? rec.payload.deal : null);
/* A snapshot saved by the old storage-reading save before anything was
   entered holds no deal at all. It is left as it is — Saved Models still
   lists it and says it holds nothing to restore — and is not a property. */
const pmIsProperty = (rec) => rec?.kind === 'property' && !!pmInputsOf(rec);
const pmCopy = (v) => JSON.parse(JSON.stringify(v));
const pmBare = (d) => { const o = { ...(d || {}) }; PM_POINTERS.forEach(k => delete o[k]); return o; };
/* JSON with its keys in order, so two deals that hold the same inputs compare
   equal however their keys were added. */
function pmCanon(v) {
  if (Array.isArray(v)) return `[${v.map(pmCanon).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).filter(k => v[k] !== undefined).sort()
    .map(k => `${JSON.stringify(k)}:${pmCanon(v[k])}`).join(',')}}`;
  return v === undefined ? 'null' : JSON.stringify(v);
}
const pmSame = (a, b) => pmCanon(pmBare(a)) === pmCanon(pmBare(b));
/* The inputs as the calculator holds them once loaded: a whole-year hold and
   a district on the city's own list (normHoldYears, dealDistrict — the rules
   70-property.js applies to the deal it boots with). A property is stored so,
   or it would open already "changed". */
function pmNormalInputs(d) {
  const x = pmBare(pmCopy(d));
  x.holdYears = normHoldYears(x.holdYears);
  x.district = dealDistrict(x.city, x.district);
  return x;
}
/* A scenario's inputs: the property's, with what the scenario changes. A
   figure is replaced; a record of figures — the evidence grades, which
   figures were entered, the checklist — is changed key by key, so a grade
   the scenario did not touch follows the property. */
function pmMerge(base, overrides) {
  const out = pmCopy(base);
  for (const [k, v] of Object.entries(overrides || {})) {
    if (PM_POINTERS.includes(k)) continue;
    out[k] = isRecord(v) && isRecord(out[k]) ? { ...out[k], ...pmCopy(v) } : pmCopy(v);
  }
  return out;
}
/* What a deal changes against its property: the overrides pmMerge undoes. */
function pmDiff(work, base) {
  const w = pmBare(work), b = pmBare(base), ov = {};
  for (const k of Object.keys(w)) {
    if (pmCanon(w[k]) === pmCanon(b[k])) continue;
    if (isRecord(w[k]) && isRecord(b[k])) {
      const sub = {};
      for (const sk of Object.keys(w[k])) if (pmCanon(w[k][sk]) !== pmCanon(b[k][sk])) sub[sk] = pmCopy(w[k][sk]);
      if (Object.keys(sub).length) ov[k] = sub;
    } else ov[k] = pmCopy(w[k]);
  }
  return ov;
}

const pmAll = () => loadWork().filter(pmIsProperty);
const pmFind = (id) => (id ? pmAll().find(r => r.id === id) || null : null);
const pmScenario = (rec, id) => (rec && id ? (rec.scenarios || []).find(s => s.id === id) || null : null);
/* The inputs a property or one of its scenarios holds as saved. */
const pmSavedInputs = (rec, sc) => (sc ? pmMerge(pmInputsOf(rec), sc.overrides) : pmInputsOf(rec));

/* Stored as the saved-work store stamps a record: savedAt in its UTC
   minute, which Saved Models, Your data and the dashboard read, beside the
   ISO time this module reads. */
const pmSavedAtOf = (iso) => String(iso).replace('T', ' ').slice(0, 16);
const pmIsoOfSavedAt = (v) => (/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(String(v || '')) ? `${String(v).replace(' ', 'T')}:00.000Z` : null);
function pmStampRecord(rec, at) {
  rec.updatedAt = at;
  rec.savedAt = pmSavedAtOf(at);
  rec.modelVersion = MODEL_VERSION;
  rec.asOf = AS_OF;
  rec.editor = 'this browser';
  /* The stamp carries the fee rulebook beside the model (buildStamp; the
     31 Oct 2026 operational audit, #3); modelVersion stays as it was. */
  rec.stamp = buildStamp('property');
}
/* When a property last changed. A record saved since this page loaded by
   the saved-work store's own save carries only its stamp and its UTC minute
   until the next load gives it the rest (migratePropertyStore). */
const pmUpdated = (rec) => rec?.updatedAt || rec?.stamp?.savedAt || pmIsoOfSavedAt(rec?.savedAt) || null;
/* When, on the reader's clock: "today at 14:32", or the date and time. */
function pmWhen(iso) {
  const t = iso ? new Date(iso) : null;
  if (!t || !Number.isFinite(t.getTime())) return 'date not recorded';
  const hm = t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
  return localDay(t) === localDay() ? `today at ${hm}`
    : `${t.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${hm}`;
}

/* --------------------------------------------------------------- migration */
/* WHAT WAS SAVED BEFORE THIS STORE IS THE STORE.
   A snapshot the work bar saved ("Save this deal"), listed as a tool
   snapshot in Saved Models, becomes a property: it gains its created and
   updated times — from its stamp, else its UTC save minute — and an empty
   list of scenarios, and its inputs are held as the calculator loads them.
   Nothing it held is dropped. The deal in progress and the deal kept aside
   before a shared link are not turned into properties nobody asked for:
   each is attached to the property it is an unchanged copy of, if there is
   one, and otherwise stays what it was — the calculator's unsaved deal,
   listed on My properties with Save, and the kept deal "Restore my previous
   deal" puts back. Run on every load, and changes nothing the second time:
   each step writes only what is absent. */
function migratePropertyStore() {
  const list = loadWork();
  let changed = false;
  for (const rec of list) {
    if (!pmIsProperty(rec)) continue;
    const before = pmCanon(rec);
    if (!('createdAt' in rec)) rec.createdAt = rec.stamp?.savedAt || pmIsoOfSavedAt(rec.savedAt) || null;
    if (!('updatedAt' in rec)) rec.updatedAt = rec.createdAt;
    if (!Array.isArray(rec.scenarios)) rec.scenarios = [];
    rec.scenarios = rec.scenarios.filter(s => isRecord(s) && s.id && isRecord(s.overrides));
    rec.payload = { ...rec.payload, deal: pmNormalInputs(rec.payload.deal) };
    if (pmCanon(rec) !== before) changed = true;
  }
  if (changed) persistWork(list);
  const props = list.filter(pmIsProperty);
  /* Newest first, as saveWork writes them: a copy of a deal saved twice is
     the later one. */
  const attach = (d) => {
    if (!isRecord(d) || 'modelId' in d) return false;
    const hit = props.find(r => pmSame(pmNormalInputs(d), pmInputsOf(r)));
    d.modelId = hit ? hit.id : null;
    d.scenarioId = null;
    return true;
  };
  /* Written only where it was stored: a first visit's default deal is not
     put into storage by being looked at. */
  const storedDeal = store.read('deal', null);
  if (attach(State.deal) && storedDeal) store.write('deal', State.deal);
  const kept = store.read('dealBeforeLink', null);
  if (attach(kept)) store.write('dealBeforeLink', kept);
}
migratePropertyStore();

/* ------------------------------------------------------------------ status */
/* Which property the calculator's deal is, and whether it differs from the
   property as saved. A pointer to a property deleted elsewhere (Saved
   Models, Your data, a restored file) is dropped here, so the deal is then
   what it is: an unsaved one. */
function propertyStatus(d = State.deal) {
  let rec = pmFind(d?.modelId);
  if (d && d.modelId && !rec) { d.modelId = null; d.scenarioId = null; }
  let sc = pmScenario(rec, d?.scenarioId);
  if (d && d.scenarioId && !sc) d.scenarioId = null;
  if (!rec) return { kind: dealIsTheReaders(d) ? 'unsaved' : 'sample', rec: null, sc: null, dirty: true };
  return { kind: 'model', rec, sc, dirty: !pmSame(d, pmSavedInputs(rec, sc)) };
}
/* SAVED AGAIN IN ANOTHER TAB (the operational audit of 31 Oct 2026, #10).
   Each save reads the list afresh, so two tabs saving different properties
   keep both; but with one property open in two tabs, the later Save wrote
   its figures over the earlier tab's without a word. The browser tells
   every OTHER tab of this origin when the saved work changes (`storage` —
   this tab's own writes, the Lab's or a restore's, never fire it here), so
   the property or scenario the calculator holds is compared as stored before
   that write and after it: changed, the time is kept, and this tab's next
   Save asks first (pmSaveProperty). It is held against the deal object it
   was heard for: every load gives the calculator a new one (propertyLoad,
   discarding the changes, an address, a page restored from the cache), and
   a save made here forgets it. */
let PM_ELSEWHERE = null;
const pmKeyOf = (d) => (d?.modelId ? `${d.modelId}/${d.scenarioId || ''}` : null);
window.addEventListener('storage', (e) => {
  if (e.storageArea && e.storageArea !== localStorage) return;
  if (e.key !== 'vl.savedWork') return;
  const d = State.deal, key = pmKeyOf(d);
  if (!key) return;
  const savedOf = (raw) => {
    try {
      const list = readAsWritten('savedWork', JSON.parse(raw || '[]'));
      const rec = (Array.isArray(list) ? list : []).find(r => isRecord(r) && r.id === d.modelId && pmIsProperty(r));
      const sc = pmScenario(rec, d.scenarioId);
      if (!rec || (d.scenarioId && !sc)) return null;
      return { rec, inputs: pmCanon(pmSavedInputs(rec, sc)) };
    } catch { return null; }
  };
  const was = savedOf(e.oldValue), now = savedOf(e.newValue);
  if (was && now && was.inputs !== now.inputs) PM_ELSEWHERE = { key, deal: d, at: pmUpdated(now.rec) || new Date().toISOString() };
});
/* The other tab's save, if it is of what the calculator holds and this tab
   has changes of its own to write over it. */
const pmSavedElsewhere = (st, d = State.deal) =>
  (st.kind === 'model' && st.dirty && PM_ELSEWHERE && PM_ELSEWHERE.deal === d && PM_ELSEWHERE.key === pmKeyOf(d) ? PM_ELSEWHERE : null);

/* Work that exists nowhere else: a deal the reader started and never saved,
   or a saved property with changes not saved. */
const propertyHasUnsavedWork = (d = State.deal) => { const st = propertyStatus(d); return st.kind === 'model' ? st.dirty : st.kind === 'unsaved'; };

/* ----------------------------------------------------------------- actions */
/* BEFORE THE CALCULATOR IS GIVEN ANOTHER DEAL, work that exists nowhere else
   is kept aside where a shared link and the launcher keep it, and "Restore
   my previous deal" puts it back. The slot holds one deal; if it already
   holds unsaved work of its own, that is saved as a property first rather
   than written over — nothing a reader entered is dropped by opening
   something else. */
function propertySetAside(d = State.deal) {
  if (!pmWorthKeeping(d)) return false;
  pmRescueKept(d);
  store.write('dealBeforeLink', pmCopy(d));
  return true;
}
/* WHAT WOULD BE LOST WITH A DEAL: unsaved work (propertyHasUnsavedWork), or
   the sample with anything of the reader's in it — a town and district
   chosen, the checklist answered — which the one rule for the reader's own
   figures (dealIsTheReaders) does not count, since no figure moved, and
   which "New property" or an opened property dropped without keeping. Only
   a saved property as saved and the untouched sample are kept elsewhere: in
   My properties, and in the tool itself. */
function pmWorthKeeping(d) {
  if (!isRecord(d)) return false;
  const st = propertyStatus(d);
  if (st.kind === 'model') return st.dirty;
  if (st.kind === 'unsaved') return true;
  /* An untouched shoplot starting scenario is the tool's, rebuilt on demand
     as the sample is (the owner, 1 Nov 2026; 94-shoplot-scenarios.js). */
  if (shoplotUntouched(d)) return false;
  return !pmSame({ touched: {}, ...pmNormalInputs(d) }, pmNormalInputs(pmSampleDeal()));
}
/* The deal already in the slot, saved as a property if it would be lost
   and is about to be written over by another. The record, or null when
   there was nothing to save. */
function pmRescueKept(d) {
  const held = store.read('dealBeforeLink', null);
  if (!isRecord(held) || pmSame(held, d) || !pmWorthKeeping(held)) return null;
  const rec = pmNewRecord(held, `${pmNameOf(held)} — kept aside ${localDay()}`, new Date().toISOString());
  return persistWork([rec, ...loadWork()]) ? rec : null;
}
/* A LINK, OR BACK TO AN OLDER ADDRESS, REPLACES THE DEAL ON THE CALCULATOR
   (arrivePropertyUrl, 70-property.js), and what it replaces goes to the same
   slot. The link wrote it there unconditionally, so a deal "New property", an
   opened property or an opportunity had just kept aside — work that existed
   nowhere else — was lost to the next link, overwritten by a saved property
   that was never at risk. What it replaces is kept as above, the slot's own
   work saved as a property first; but a deal kept elsewhere — a saved
   property as saved, the untouched sample — does not displace work kept
   nowhere else: the slot is left as it is. */
function propertyKeepReplaced(previous) {
  const held = store.read('dealBeforeLink', null);
  if (!pmWorthKeeping(previous) && isRecord(held) && !pmSame(held, previous) && pmWorthKeeping(held)) {
    const st = propertyStatus(previous);
    return { kept: false, saved: st.kind === 'model' ? st.rec : null };
  }
  const rescued = pmRescueKept(previous);
  store.write('dealBeforeLink', pmCopy(previous));
  return { kept: true, rescued };
}
/* What the arrival did, in the toast it shows (VIEWS.property). */
function propertyArrivalNote(arrival) {
  const st = propertyStatus(State.deal);
  const k = arrival.kept || { kept: true };
  const opened = !arrival.back ? 'Opened the linked deal'
    : st.kind === 'model'
      ? `Back to “${st.rec.name}”${st.sc ? `, scenario “${st.sc.name}”` : ''}${st.dirty ? ', with the figures this address held — not saved' : ''}`
      : 'Back to the deal this address held';
  const was = k.kept ? ' — the deal it replaced is kept; “Restore my previous deal” puts it back.'
    : k.saved ? ` — “${k.saved.name}” is still saved in My properties, and the deal kept aside before it is still there to restore.`
    : ' — the deal kept aside before it is still there to restore.';
  return `${opened}${was}${k.rescued ? ` The deal that was kept aside before is saved as “${k.rescued.name}” in My properties.` : ''}`;
}
/* A property's suggested name: the district and the price, as the work bar
   named a snapshot (WORK_KINDS.property), read off the deal given. */
const pmNameOf = (d) => `${d?.district || 'Property'} — ${fmtAmount(num0(d?.price), 'MYR')}`;
function pmNewRecord(deal, name, at, extra = {}) {
  const rec = { id: nextWorkId('property'), kind: 'property', name: String(name || pmNameOf(deal)).slice(0, 80),
    createdAt: at, payload: { deal: pmNormalInputs(deal) }, scenarios: [], ...extra };
  pmStampRecord(rec, at);
  return rec;
}
/* The calculator is given a deal: the one it had is kept aside if it holds
   work kept nowhere else, and the address follows (saveDeal). */
function propertyLoad(deal, { modelId = null, scenarioId = null } = {}) {
  const kept = propertySetAside(State.deal);
  State.deal = { ...pmNormalInputs(deal), modelId, scenarioId };
  saveDeal();
  return kept;
}
/* To the calculator, or — already on it — its top, with the keyboard on the
   line that says which property it now edits. */
function propertyShowCalculator() {
  if (State.view === 'property') {
    render();
    window.scrollTo({ top: 0, behavior: 'instant' });
    focusAfterRedraw('#pm-status');
  } else navigate('/property/calculator');
}
const pmKeptNote = (kept) => (kept ? ' Your unsaved deal is kept aside — “Restore my previous deal” puts it back.' : '');

function openPropertyModel(id, { scenarioId = null, show = true } = {}) {
  const rec = pmFind(id);
  if (!rec) { toast('That property is no longer saved in this browser'); return false; }
  const sc = pmScenario(rec, scenarioId);
  const kept = propertyLoad(pmSavedInputs(rec, sc), { modelId: rec.id, scenarioId: sc ? sc.id : null });
  if (show) propertyShowCalculator();
  toast(`${sc ? `Editing the scenario “${sc.name}” of` : 'Editing'} “${rec.name}”.${pmKeptNote(kept)}`);
  return true;
}
/* A new property starts from the sample deal — the figures a first visit
   sees, each marked an illustrative default until it is changed — because a
   calculator with no price, rent or tenure computes nothing. */
const pmSampleDeal = () => ({ ...PROPERTY_DEFAULT_DEAL, touched: {},
  evidence: { ...PROPERTY_DEFAULT_DEAL.evidence }, checks: { ...PROPERTY_DEFAULT_DEAL.checks } });
function newPropertyDeal({ show = true } = {}) {
  const kept = propertyLoad(pmSampleDeal());
  if (show) propertyShowCalculator();
  toast(`A new property, from the sample deal — replace its figures with yours, then save it.${pmKeptNote(kept)}`);
}

/* THE NAME, ASKED FOR IN THE PAGE — not the browser's native prompt. A native prompt is
   suppressed by some in-app browsers (it returns null, and the save is
   silently cancelled), drawn over the page on a phone, and announced out of
   place by a screen reader. The form is the Scenario Lab's (labNameForm,
   82-property-lab.js): a label, the name selected in a text box, Save (or
   Rename) and Cancel; Enter saves, Escape cancels. It opens under the
   control that was pressed (pmNameForm(key), appended by that control's
   owner), and one is open at a time. What is typed is held here, not in the
   box, so a redraw does not lose it. */
let PM_NAME = null;
function pmNameAsk(spec) {
  PM_NAME = { value: '', submit: 'Save', focus: null, ...spec, page: pageOnScreen() };
  render();
  const f = document.getElementById('pm-name-input') || document.getElementById('pm-name-save');
  if (f) { f.focus(); f.select?.(); }
}
/* The form closed: after a save, focus goes where that call site sent it
   before; after Cancel (or a save the browser refused), back to the button
   that opened the form. */
function pmNameDone(n, ok) {
  PM_NAME = null;
  render();
  focusAfterRedraw(...(ok && n.focus ? n.focus : []), `#${n.returnId}`);
}
function pmNameForm(key) {
  const n = PM_NAME;
  if (!n || n.key !== key) return null;
  /* Left behind by a page the reader has since gone from. */
  if (n.page !== pageOnScreen()) { PM_NAME = null; return null; }
  /* A question with no name to type (confirm: pmSaveProperty's "saved in
     another tab"): its words in place of the box, read with the button. */
  const asked = n.confirm
    ? [el('p', { class: 'lab-name-label pm-name-said', id: 'pm-name-said' }, n.label)]
    : [el('label', { for: 'pm-name-input', class: 'lab-name-label' }, n.label),
       el('input', { type: 'text', class: 'input', id: 'pm-name-input', maxlength: '80', value: n.value, autocomplete: 'off',
         oninput: (e) => { n.value = e.target.value; } })];
  return el('form', { class: 'lab-name-form pm-name-form', onsubmit: (e) => {
    e.preventDefault();
    pmNameDone(n, n.save(n.value));
  }, onkeydown: (e) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); e.stopPropagation();
    pmNameDone(n, false);
  } }, [
    ...asked,
    el('div', { class: 'lab-name-acts' }, [
      el('button', { type: 'submit', class: 'btn btn-primary btn-sm', id: 'pm-name-save', ...(n.confirm ? { 'aria-describedby': 'pm-name-said' } : {}) }, n.submit),
      el('button', { type: 'button', class: 'btn btn-quiet btn-sm', id: 'pm-name-cancel', onclick: () => pmNameDone(n, false) }, 'Cancel'),
    ]),
  ]);
}
/* The open form appended to `parent`, if it is one of `keys`'. */
function pmNameInto(parent, ...keys) {
  for (const k of keys) { const f = pmNameForm(k); if (f) { parent.append(f); return; } }
}
/* The buttons' own saves. A property already saved is updated at once, as
   before; an unsaved deal is named in the page first. `focus`: where focus
   goes after a save. */
function pmSaveProperty({ key, returnId, focus = [`#${returnId}`] }) {
  const st = propertyStatus(State.deal);
  if (st.kind === 'model') {
    /* Saved again in another tab since it was opened here: asked in the
       page, under the button, before it is written over (PM_ELSEWHERE). */
    const other = pmSavedElsewhere(st);
    if (other) {
      const what = st.sc ? `The scenario “${st.sc.name}” of “${st.rec.name}”` : `“${st.rec.name}”`;
      pmNameAsk({ key, returnId, focus, confirm: true, submit: 'Save over it',
        label: `${what} was saved in another tab ${pmWhen(other.at)}, after it was opened here. Saving replaces the figures saved there with the ones on this page.`,
        save: () => !!saveActiveProperty() });
      return;
    }
    if (saveActiveProperty()) { render(); focusAfterRedraw(...focus, `#${returnId}`); }
    return;
  }
  pmNameAsk({ key, returnId, focus, label: 'Name this property', value: pmNameOf(State.deal),
    save: (name) => !!saveActiveProperty({ name }) });
}
function pmSaveScenario({ key, returnId, focus = [`#${returnId}`] }) {
  const draft = pmScenarioDraft();
  if (!draft) return;
  pmNameAsk({ key, returnId, focus, label: `Name this scenario of “${draft.rec.name}”`, value: draft.suggested,
    save: (name) => !!saveAsScenario({ name }) });
}
/* A rename: an empty name changes nothing, as before. */
function pmRenameAsk({ key, returnId, label, value, rename, done }) {
  pmNameAsk({ key, returnId, label, value, submit: 'Rename', focus: [`#${returnId}`],
    save: (name) => {
      if (!String(name).trim()) return false;
      const refused = store.failed;
      rename(name);
      toast(store.failed !== refused ? STORE_REFUSED : done);
      return true;
    } });
}

/* SAVE THIS PROPERTY. Unsaved: it becomes a property, named by the reader
   (in the page: pmSaveProperty; saveActiveProperty({ name }) saves with the
   name given, and no screen).
   A saved property: its inputs are replaced by what is on the calculator —
   or, with a scenario open, the scenario's changes are. Confirmed only if
   the browser kept it (store.failed, 00-core.js). */
function saveActiveProperty({ name = null } = {}) {
  const d = State.deal;
  const st = propertyStatus(d);
  const at = new Date().toISOString();
  const refused = store.failed;
  const list = loadWork();
  if (st.kind !== 'model') {
    const suggested = pmNameOf(d);
    /* Named by the caller: the buttons ask in the page first (pmSaveProperty)
       and the Lab in its own field. With no name given the suggested one is
       used — never the native prompt, which an in-app browser may suppress, and the
       save lost without a word. */
    const rec = pmNewRecord(d, String(name ?? '').trim() || suggested, at);
    if (!persistWork([rec, ...list]) || store.failed !== refused) { toast(STORE_REFUSED); return null; }
    d.modelId = rec.id; d.scenarioId = null;
    saveDeal();
    toast(`Saved “${rec.name}” — it is listed in My properties.${backupToast()}`);
    return rec;
  }
  if (st.sc) {
    const rec = pmWriteScenario(st.rec.id, st.sc.id, pmDiff(d, pmInputsOf(st.rec)));
    if (!rec) { toast(STORE_REFUSED); return null; }
    PM_ELSEWHERE = null;
    toast(`Saved the scenario “${st.sc.name}” of “${rec.name}”`);
    return rec;
  }
  const rec = list.find(r => r.id === st.rec.id);
  rec.payload = { ...rec.payload, deal: pmNormalInputs(d) };
  pmStampRecord(rec, at);
  if (!persistWork(list) || store.failed !== refused) { toast(STORE_REFUSED); return null; }
  PM_ELSEWHERE = null;
  toast(`Saved “${rec.name}”`);
  return rec;
}

/* A SCENARIO'S CHANGES, WRITTEN. One writer for the calculator's "Save
   this scenario" (above) and the Scenario Lab's "Update scenario"
   (82-property-lab.js): the scenario keeps the overrides given and the
   time, the property is stamped, and the record is returned only if the
   browser kept it (store.failed) — null otherwise, and the caller says so. */
function pmWriteScenario(recId, scId, overrides) {
  const list = loadWork();
  const rec = list.find(r => r.id === recId && pmIsProperty(r));
  const sc = pmScenario(rec, scId);
  if (!rec || !sc) return null;
  const at = new Date().toISOString();
  sc.overrides = overrides;
  sc.updatedAt = at;
  pmStampRecord(rec, at);
  const refused = store.failed;
  if (!persistWork(list) || store.failed !== refused) return null;
  return rec;
}

/* SAVE AS A SCENARIO: what the calculator holds, as the property with those
   inputs changed. Only for a saved property, and only when something differs
   from it — a scenario identical to its property is the property twice. */
let PM_SC_SEQ = 0;
function pmScenarioDraft() {
  const d = State.deal;
  const st = propertyStatus(d);
  if (st.kind !== 'model') { toast('Save this property first — a scenario is a variation of a saved property'); return null; }
  const list = loadWork();
  const rec = list.find(r => r.id === st.rec.id);
  const overrides = pmDiff(d, pmInputsOf(rec));
  if (!Object.keys(overrides).length) { toast(`These are the inputs “${rec.name}” is saved with. Change a figure, then save the change as a scenario.`); return null; }
  /* A snapshot saved since this page loaded, by the saved-work store's own
     save, has no list yet until the next load gives it one. */
  if (!Array.isArray(rec.scenarios)) rec.scenarios = [];
  /* Offered in the client proposal's words, whole (cpScenarioName,
     72-property-proposal.js): a name accepted as offered heads the
     scenario's column on a proposal handed to a client. */
  const suggested = cpScenarioName(overrides, pmInputsOf(rec)) || `Scenario ${rec.scenarios.length + 1}`;
  return { d, rec, overrides, suggested };
}
function saveAsScenario({ name = null } = {}) {
  const draft = pmScenarioDraft();
  if (!draft) return null;
  const { d, rec, overrides, suggested } = draft;
  /* Named by the caller (pmSaveScenario asks in the page); none given, the
     suggested name — never the native prompt. */
  const sc = pmAddScenario(rec.id, overrides, String(name ?? '').trim() || suggested);
  if (!sc) { toast(STORE_REFUSED); return null; }
  d.scenarioId = sc.id;
  saveDeal();
  /* Compared at once beside the property as saved. */
  pmCompareSelect(rec.id, ['base', sc.id]);
  toast(`Saved the scenario “${sc.name}” of “${rec.name}”`);
  return sc;
}

/* A NEW SCENARIO, WRITTEN. One writer for the calculator's "Save as a
   scenario" (above, which asks for the name) and the Scenario Lab's "Save B
   as a scenario" (82-property-lab.js, which asks in a field of its own):
   the property's list gains the scenario, the property is stamped, and the
   scenario is returned only if the browser kept it — null otherwise, and
   the caller says so. */
function pmAddScenario(recId, overrides, name) {
  const list = loadWork();
  const rec = list.find(r => r.id === recId && pmIsProperty(r));
  if (!rec) return null;
  if (!Array.isArray(rec.scenarios)) rec.scenarios = [];
  const at = new Date().toISOString();
  const sc = { id: `sc-${Date.now().toString(36)}-${(PM_SC_SEQ++).toString(36)}`,
    name: String(name || `Scenario ${rec.scenarios.length + 1}`).slice(0, 80), overrides, createdAt: at, updatedAt: at };
  rec.scenarios.push(sc);
  pmStampRecord(rec, at);
  const refused = store.failed;
  if (!persistWork(list) || store.failed !== refused) return null;
  return sc;
}

/* Whether the calculator holds something to save as a new scenario: changes
   not yet saved, which differ from the property as saved. */
const pmCanSaveScenario = (d, st) => st.kind === 'model' && st.dirty && Object.keys(pmDiff(d, pmInputsOf(st.rec))).length > 0;

/* Put the deal back as it was last saved. */
function discardPropertyChanges() {
  const st = propertyStatus();
  if (st.kind !== 'model' || !st.dirty) return false;
  if (!confirm(`Discard the changes made since “${st.sc ? st.sc.name : st.rec.name}” was saved?`)) return false;
  State.deal = { ...pmCopy(pmSavedInputs(st.rec, st.sc)), modelId: st.rec.id, scenarioId: st.sc ? st.sc.id : null };
  saveDeal();
  toast('Changes discarded');
  return true;
}

function duplicatePropertyModel(id) {
  const list = loadWork();
  const rec = list.find(r => r.id === id && pmIsProperty(r));
  if (!rec) return null;
  const at = new Date().toISOString();
  const copy = { ...pmCopy(rec), id: nextWorkId('property'), name: `${rec.name} (copy)`.slice(0, 80), createdAt: at };
  /* The opportunity a property was opened from opens that property, not its copy. */
  delete copy.source;
  pmStampRecord(copy, at);
  const i = list.indexOf(rec);
  list.splice(i, 0, copy);
  return persistWork(list) ? copy : null;
}
function renamePropertyModel(id, name) {
  const list = loadWork();
  const rec = list.find(r => r.id === id && pmIsProperty(r));
  const clean = String(name || '').trim().slice(0, 80);
  if (!rec || !clean) return false;
  rec.name = clean;
  return persistWork(list);
}
/* A deleted property's deal stays on the calculator if it is open there —
   as an unsaved deal, so nothing on screen goes with it. */
function deletePropertyModel(id) {
  const ok = persistWork(loadWork().filter(r => r.id !== id));
  /* What it actually did goes with it (QT-06). */
  if (ok && actualsAll()[id]) actualsWrite(id, null);
  if (ok && State.deal?.modelId === id) { State.deal.modelId = null; State.deal.scenarioId = null; saveDeal(); }
  return ok;
}
function renameScenario(modelId, scId, name) {
  const list = loadWork();
  const sc = pmScenario(list.find(r => r.id === modelId), scId);
  const clean = String(name || '').trim().slice(0, 80);
  if (!sc || !clean) return false;
  sc.name = clean;
  return persistWork(list);
}
function deleteScenario(modelId, scId) {
  const list = loadWork();
  const rec = list.find(r => r.id === modelId);
  if (!rec) return false;
  rec.scenarios = (rec.scenarios || []).filter(s => s.id !== scId);
  const ok = persistWork(list);
  /* Open on the calculator: it stays there, as the property with changes. */
  if (ok && State.deal?.modelId === modelId && State.deal.scenarioId === scId) { State.deal.scenarioId = null; saveDeal(); }
  return ok;
}

/* ------------------------------------------------------------- the handoffs */
/* An opportunity opens as ITS property. The first time, the register's own
   figures — laid over the calculator's, as the register models it
   (candidateModel, 80-registers.js) — are saved as a property named for the
   record and tied to it; after that the same property opens, with whatever
   was changed in it since. Nothing is retyped, and the deal that was on the
   calculator is kept aside if it held unsaved work. */
function openOpportunityProperty(o, modelled) {
  /* ONE ID, ONE RECORD. A record's id was its position and its name until
     d7fec29 (28 Sep 2026): record two, remove one, add the same name, and
     two records shared "opp-2-…". The tie below is by id, so the second of
     them opened the first one's property, at the first one's price. The
     register's shared ids are made unique here, on the first Open of any of
     them — before a property can be tied to one, since a tie is made only
     below — the first record keeping its id. */
  const reg = State.opportunities || [];
  if (!o.id || reg.filter(x => x.id === o.id).length > 1) {
    const seen = new Set();
    reg.forEach((x, n) => {
      if (!x.id || seen.has(x.id)) x.id = `opp-${Date.now().toString(36)}r${n.toString(36)}-${String(x.name || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24)}`;
      seen.add(x.id);
    });
    saveOpportunities();
  }
  const tied = oppTied(o);
  if (tied) return openPropertyModel(tied.id);
  const at = new Date().toISOString();
  /* Tied to the record with its provenance: where it was found, the date
     the source is from and the day it was recorded (oppSourceOf). */
  const rec = pmNewRecord(modelled, o.name, at, { source: oppSourceOf(o) });
  const refused = store.failed;
  if (!persistWork([rec, ...loadWork()]) || store.failed !== refused) { toast(STORE_REFUSED); return false; }
  const kept = propertyLoad(pmInputsOf(rec), { modelId: rec.id });
  propertyShowCalculator();
  toast(`Opened “${rec.name}” — saved as a property from the opportunity register.${pmKeptNote(kept)}`);
  return true;
}
/* A locality from the area screen or the comparables register becomes the
   district of the property on the calculator. Only a district the town
   lists: the calculator models one of its city's districts, and a locality
   of the reader's own would be modelled as the town's first under a name the
   page did not show (dealDistrict, 70-property.js). The project follows the
   town, as choosing the town on the calculator does. */
const propertyPlaceListed = (city, area) => listedDistrict(city, area);
/* The place, put on the deal given — and only on it: the calculator's
   (below), or a Scenario Lab column's copy (82-property-lab.js), which must
   never reach the calculator's deal. The district as the town lists it, or
   null where the town does not list it and nothing is changed. */
function setDealPlace(d, city, area) {
  const district = listedDistrict(city, area);
  if (!district) return null;
  if (d.city !== city) {
    d.city = city;
    if (!projectsForCity(city).some(x => x.id === d.projectId)) d.projectId = customProjectId(city);
  }
  d.district = district;
  return district;
}
function usePlaceInCalculator(city, area) {
  const d = State.deal;
  const district = setDealPlace(d, city, area);
  if (!district) return false;
  saveDeal();
  navigate('/property/calculator');
  const st = propertyStatus(d);
  toast(`${district}, ${(SARAWAK_CITIES.find(c => c.id === city) || {}).name || city} is now the district of ${st.kind === 'model' ? `“${st.rec.name}” — unsaved until you save it` : 'the deal on the calculator'}`);
  return true;
}
/* The control both pages draw for it: a button for a listed district, and
   for a locality the town does not list, a sentence saying why there is none. */
function usePlaceControl(city, area, { id } = {}) {
  const town = (SARAWAK_CITIES.find(c => c.id === city) || {}).name || city;
  if (!propertyPlaceListed(city, area)) return el('p', { class: 'metaline' },
    `${area} is not one of ${town}'s listed districts, so the calculator cannot model it by name.`);
  return el('button', { class: 'btn btn-ghost btn-sm', id: id || null, onclick: () => usePlaceInCalculator(city, area) },
    `Use ${area} in the calculator`);
}

/* ---------------------------------------------------- the completion line */
/* THE ANSWER SAYS IT IS READY (the owner's scope direction, 1 Nov 2026,
   QT-SCOPE-03): one short line over the calculator's answer, so a first-time
   visitor knows the result is there and what to do with it. It names only
   actions that are on the page: "Save this property" (or "Save this scenario")
   in the model bar and the action bar; in the full model, the Share / Export
   row's proposal, report and decision record; once saved, the bar's "Compare
   scenarios". The Quick model has no export of its own, so its line does not
   offer one. THE SAMPLE DEAL GETS NO LINE: "Your property scenario is ready"
   would claim the reader's own work is ready when nothing here is theirs yet
   (dealIsTheReaders is false, propertyStatus 'sample'); nor does a deal with no
   purchase price, which the model cannot answer. No counter, no tracking. */
function propertyReadyLine(d = State.deal, { full = false } = {}) {
  const st = propertyStatus(d);
  if (st.kind === 'sample' || !(num0(d?.price) > 0)) return null;
  const keep = st.kind !== 'model' || st.dirty;
  const words = keep
    ? `Your property scenario is ready. Review the assumptions, save ${st.kind === 'model' && st.sc ? 'this scenario' : 'this property'}${full ? ' or export a copy' : ''}.`
    : `Your property scenario is ready and saved in this browser. Review the assumptions${full ? ', compare scenarios or export a copy' : ' or compare scenarios'}.`;
  return el('p', { class: 'body pc-ready', id: full ? 'pc-ready' : 'pc-q-ready', 'data-state': keep ? 'unsaved' : 'saved' }, words);
}

/* ---------------------------------------------------------- the model bar */
/* WHICH PROPERTY IS ON THE CALCULATOR, AND ITS ONE NEXT ACTION.
   The work bar said "This browser only" and offered Save, Resume, Duplicate
   latest and Reset, and nothing on the page said whether what was on screen
   was saved, or as what. The bar now says which property is being edited
   and whether it has changed since it was saved, and its one primary action
   is the next one: Save this property until the property is saved, then
   Compare scenarios. The primary slot keeps one id through the save, so the
   keyboard stays on it as it turns from one to the other — Save, Duplicate,
   Open a saved property and New property each keep theirs, as the work
   bar's did (renderKeepFocus). */
/* A RULE CHANGE WHERE THE PROPERTY REOPENS (D-16 of the 24 Nov 2026 audit;
   the owner's pricing-consistency brief of 26 Nov: a saved estimate says when
   its prices have changed, and keeps the reader's selections). Saved work
   flagged a property saved under another fee rulebook or other property data;
   the calculator, where it is opened again, said nothing, though every figure
   on it is worked under the versions in use now. The saved inputs are not
   touched, and opening does not stamp the record again: only a save does
   (pmStampRecord). The words are Saved work's (propertyStampDiff). */
function propertyMovedNote(st) {
  if (st.kind !== 'model') return null;
  const moved = propertyStampDiff(st.rec.stamp);
  if (!moved.feesMoved && !moved.dataMoved) return null;
  /* The chip says the label; the line does not say it again ("Fee rulebook
     moved Fee rulebook moved: saved on 1.4.0…", seen at 390 on 26 Nov). */
  const lead = `${moved.label}: `;
  const text = moved.text.startsWith(lead) ? moved.text.slice(lead.length).replace(/^./, c => c.toUpperCase()) : moved.text;
  return el('p', { class: 'caption pm-moved', id: 'pm-moved' }, [
    el('span', { class: 'chip chip-warn' }, moved.label), ' ', text,
    ' The figures here use the versions in use now; your saved inputs are unchanged. ',
    el('a', { href: href('/data-sources#fee-rulebook') }, 'What changed')]);
}
/* CONTINUE IT, OR START A NEW ONE (the owner's harmonisation brief of 29 Nov
   2026, item 5, from the orientation review of 28 Nov: the calculator
   "opened an existing browser-saved model" and "New property" was
   secondary). A returning reader opened the calculator on the last deal they
   worked on with nothing before the first box to say so: the bar that names
   it stands beside the page's head on a desk and under the model on a phone,
   and its "New property" is one quiet button among several. So once, where
   this tab opened on the calculator with the reader's own deal on it, the
   two choices stand above the inputs at every width. Looking writes nothing:
   no saved property and no stored deal changes until a choice is pressed,
   and "Start a new property" is "New property" (newPropertyDeal), which
   keeps work held nowhere else aside (propertySetAside). A link's own deal,
   an edit, another property opened, or a move to another page answers it,
   and it is not offered again in this tab. */
let pmResume = location.pathname.replace(/\/+$/, '').endsWith('/property/calculator') ? 'unasked' : 'done';
/* navigate (35-ui.js) calls this: leaving the calculator answers it. */
function pmResumeLeft(path) {
  if (pmResume !== 'done' && !String(path || '').split(/[?#]/)[0].replace(/\/+$/, '').endsWith('/property/calculator')) pmResume = 'done';
}
addEventListener('popstate', () => { if (pmResume !== 'done' && !location.pathname.replace(/\/+$/, '').endsWith('/property/calculator')) pmResume = 'done'; });
function propertyResumeChoice(d = State.deal, arrival = null) {
  if (pmResume === 'done') return null;
  const st = propertyStatus(d);
  const at = (s) => ({ id: s.rec ? s.rec.id : null, sc: s.sc ? s.sc.id : null });
  if (pmResume === 'unasked') {
    if (arrival?.replaced || (st.kind !== 'model' && st.kind !== 'unsaved')) { pmResume = 'done'; return null; }
    pmResume = { snap: pmCopy(pmNormalInputs(d)), ...at(st) };
  }
  const now = at(st);
  if (!pmSame(d, pmResume.snap) || now.id !== pmResume.id || now.sc !== pmResume.sc) { pmResume = 'done'; return null; }
  const unsavedWork = st.kind === 'unsaved' || st.dirty;
  const what = st.kind === 'model'
    ? ['You were working on ', el('strong', {}, st.rec.name), st.sc ? [' — scenario ', el('strong', {}, `“${st.sc.name}”`)] : null,
      st.dirty ? ', with changes not saved yet.' : `, saved ${pmWhen(st.sc ? st.sc.updatedAt : pmUpdated(st.rec))}.`]
    : ['You were working on a deal not saved as a property yet.'];
  const after = unsavedWork
    ? 'Starting a new one keeps this work aside: “Restore my previous deal” puts it back.'
    : `Starting a new one leaves “${st.rec.name}” saved in My properties.`;
  /* To the model's first part (the Quick model's section; the full model's bar), not to a box: a phone's keyboard is not opened by a choice. */
  const done = (focus) => { pmResume = 'done'; renderKeepFocus(); focusAfterRedraw(focus, '#pm-status'); };
  const box = el('section', { class: 'card pm-resume', id: 'pm-resume', 'aria-labelledby': 'pm-resume-h' }, [
    el('h2', { class: 'pm-resume-h', id: 'pm-resume-h' }, 'Continue, or start a new property?'),
    el('p', { class: 'pm-resume-what' }, what),
    el('div', { class: 'pm-resume-acts' }, [
      el('button', { class: 'btn btn-primary', type: 'button', id: 'pm-resume-continue', onclick: () => done('#pc-quick') },
        st.kind === 'model' ? 'Continue this property' : 'Continue this deal'),
      el('button', { class: 'btn', type: 'button', id: 'pm-resume-new', onclick: () => { newPropertyDeal({ show: false }); done('#pc-quick'); } },
        'Start a new property')]),
    el('p', { class: 'caption pm-resume-after' }, [after, ' Both stay in this browser only.'])]);
  return box;
}

/* quiet: while the price is the sample's (pcSaveQuiet, 75-property-grade.js)
   "Enter my figures" is the page's one primary, and the bar's action — Save,
   or Compare scenarios for a property saved with the sample's price — is a
   secondary. A name form or "Continue this property" ("this deal") in sight
   outranks both, settled once the page is drawn (pcPrimaries). */
function propertyModelBar(d = State.deal, { quiet = false } = {}) {
  const st = propertyStatus(d);
  const bar = el('section', { class: 'card pm-bar ls-bar', 'aria-label': 'The property on the calculator' });
  const status = el('p', { class: 'pm-status', id: 'pm-status', tabindex: '-1' });
  if (st.kind === 'model') {
    status.append('Editing: ', el('strong', {}, st.rec.name));
    if (st.sc) status.append(' — scenario ', el('strong', {}, `“${st.sc.name}”`));
    status.append(' · ', st.dirty
      ? el('span', { class: 'pm-unsaved' }, 'Unsaved changes')
      : `saved ${pmWhen(st.sc ? st.sc.updatedAt : pmUpdated(st.rec))}`);
  } else if (st.kind === 'unsaved') status.append(el('span', { class: 'pm-unsaved' }, 'Unsaved changes'), ' — not saved as a property yet');
  else status.append(el('strong', {}, shoplotOf(d) ? shoplotChip(d.shoplot) : 'Sample deal'), ' — not saved as a property.');
  /* "Illustrative default" is said once in words, in the answer's "What these
     figures rest on", with the tag on each figure and box (the owner, 18 Nov
     2026: the bar no longer repeats it). */
  bar.append(el('div', { class: 'pm-bar-hd' }, [el('span', { class: 'eyebrow' }, 'This browser only'), status, propertyMovedNote(st)]));
  /* Which shoplot starting scenario, and its one limit (94-shoplot-scenarios.js). */
  if (st.kind === 'sample' && shoplotOf(d)) bar.append(shoplotCalcNote(d));

  const acts = el('div', { class: 'pm-acts' });
  /* It says what it writes. With a scenario open a save writes the scenario
     and leaves the property as saved (saveActiveProperty), under a button
     that read "Save this property". */
  const primary = st.kind !== 'model' || st.dirty
    ? el('button', { class: quiet ? 'btn btn-ghost' : 'btn btn-primary', id: 'wb-property-save', onclick: () => pmSaveProperty({ key: 'bar-save', returnId: 'wb-property-save' }) },
      st.kind === 'model' && st.sc ? 'Save this scenario' : 'Save this property')
    /* The scenarios are a section of the full model. In the Quick model that
       section is not on the page, so the press did nothing at all: the one
       primary action after a save, under a line that says "compare
       scenarios" (found 15 Nov 2026 on a first-time walk-through). It opens
       the full model first, as the phone bar's Compare does (ls-act-compare).
       The full model is several screens longer and its upper sections grow
       as they are drawn, so the arrival is at once and is taken again two
       frames later: a single smooth scroll stopped a screen short, with the
       scenarios at the foot of the window behind the summary bar. */
    : el('button', { class: quiet ? 'btn btn-ghost' : 'btn btn-primary', id: 'wb-property-save', onclick: () => {
      const opened = !pcViewIsFull();
      if (opened) pcSwitchView(true);
      goToPropertySection('scenarios', { focus: '#pm-sc-title', instant: opened });
      if (opened) requestAnimationFrame(() => requestAnimationFrame(() =>
        document.getElementById('pm-sc-title')?.scrollIntoView({ block: 'start', behavior: 'instant' })));
    } }, 'Compare scenarios');
  acts.append(primary);
  if (st.kind === 'model') {
    /* Offered for changes not saved: an open scenario with none is already
       saved, and saving it again as a scenario made its twin. */
    if (pmCanSaveScenario(d, st)) acts.append(el('button', { class: 'btn btn-quiet btn-sm', id: 'wb-property-scenario',
      onclick: () => pmSaveScenario({ key: 'bar-scenario', returnId: 'wb-property-scenario', focus: ['#wb-property-scenario', '#pm-status'] }) },
      st.sc ? 'Save as a new scenario' : 'Save as a scenario'));
    if (st.sc) acts.append(el('button', { class: 'btn btn-quiet btn-sm', id: 'wb-property-base',
      onclick: () => { openPropertyModel(st.rec.id, { show: false }); renderKeepFocus(); focusAfterRedraw('#wb-property-base', '#pm-status'); } }, 'Back to the property'));
    if (st.dirty) acts.append(el('button', { class: 'btn btn-quiet btn-sm', id: 'wb-property-discard',
      onclick: () => { if (discardPropertyChanges()) { render(); focusAfterRedraw('#pm-status'); } } }, 'Discard changes'));
    acts.append(el('button', { class: 'btn btn-quiet btn-sm', id: 'wb-property-dup', onclick: () => {
      const refused = store.failed;
      const copy = duplicatePropertyModel(st.rec.id);
      renderKeepFocus();
      toast(store.failed !== refused || !copy ? STORE_REFUSED : `Duplicated as “${copy.name}” — open it from My properties`);
    } }, 'Duplicate'));
  }
  const others = pmAll().filter(r => r.id !== st.rec?.id);
  if (others.length) {
    const sel = el('select', { class: 'select select-sm', id: 'wb-property-resume', 'aria-label': 'Open a saved property',
      onchange: e => {
        const id = e.target.value;
        if (!id) return;
        openPropertyModel(id, { show: false });
        renderKeepFocus();
      } });
    sel.append(el('option', { value: '' }, `Open a saved property… (${others.length})`));
    others.forEach(r => sel.append(el('option', { value: r.id }, `${r.name} · ${pmWhen(pmUpdated(r))}`)));
    acts.append(sel);
  }
  acts.append(el('button', { class: 'btn btn-quiet btn-sm', id: 'wb-property-reset', onclick: () => { newPropertyDeal({ show: false }); renderKeepFocus(); } }, 'New property'));
  const link = (path, label, id) => el('a', { class: 'btn btn-quiet btn-sm', id, href: href(path),
    onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); navigate(path); } }, label);
  /* No "Scenario Lab" or "My properties" here: the tab row directly above
     holds both (the Day-10 pre-audit, CL-22, NAV-05) — seven controls
     stood before the first figure. The backup once there is something
     saved to back up. */
  bar.append(acts);
  /* The name form for Save / Save as a scenario here, or for the phone dock's Save this. */
  pmNameInto(bar, 'bar-save', 'bar-scenario');
  /* Under the name form, not between it and the buttons (the release check of
     12 Nov 2026): on a phone in a wide font a tap meant for the name form's
     Save landed on this link, and the journey ended on Your data & settings. */
  /* BACKUP GUIDANCE BESIDE SAVING (the owner, 12 Nov 2026): the bar says "This
     browser only" and its prominent action is Save. The sentence is the
     owner's; its link is the export on Your data & settings, which was the
     bar's "Back up everything" once something had been saved. Saving here is
     local: nothing in the sentence says a server holds it. With a saved
     property open it adds what is not in a backup yet (backupPrompt). */
  const notBacked = st.kind === 'model' ? backupPrompt() : null;
  /* What clearing the browser loses, said where saving happens (the owner's
     choice of 23 Nov 2026, the ten-improvements list #8; left open on 18 Nov). */
  bar.append(el('p', { class: 'caption pm-backup', id: 'pm-backup' }, [
    'Saved on this browser only: clearing this browser’s data deletes your saved work. ', link('/my/data', 'Export a backup', 'wb-property-backup'), ' to move or protect it.',
    notBacked ? ` ${notBacked.charAt(0).toUpperCase()}${notBacked.slice(1)}.` : null]));
  return bar;
}

/* --------------------------------------------- the calculator's sections */
/* ONE PAGE, FIVE SECTIONS, IN THE ORDER A PURCHASE IS WORKED THROUGH.
   Each opens with what the reader gives it and what it works out, and a
   sticky index reaches each without a route of its own: the address stays
   the deal (syncPropertyUrl). The ids are the anchors other pages link to —
   /property/calculator#scenarios opens at the Scenarios section. The last
   section reads "Decide" (plan item 6.1(a), the owner's 16 Oct 2026 decision
   D11): reports are what a decision is shared as, not where the work ends.
   Its id stays "report" — the anchor every old link, the Reports page and
   the checks already use — so #report lands on it as it always did, and
   #decide is taken for it too (propertyArrivalSection). */
const PC_SECTIONS = [
  { id: 'acquisition', label: 'Acquisition' },
  { id: 'financing',   label: 'Financing' },
  { id: 'rental',      label: 'Rental & expenses' },
  { id: 'scenarios',   label: 'Scenarios' },
  { id: 'report',      label: 'Decide' },
];
const PC_CONTRACT_OPEN = new Set();
/* The other name an address may use for a section. */
const PC_SECTION_ALIAS = { decide: 'report' };
/* ON A PHONE, ONE SECTION AT A TIME (the 11 Oct 2026 daily audit, #6,
   owner-approved 12 Oct). The calculator served about 6,200 words in some
   36,000px at 390px: every section, its methodology and its long tables one
   under another. Under 640px it is now the four figures (the one-page
   answer's metric cards), the one section the index has chosen, and the
   action bar — Analyse · Compare · Save. The index is the chooser: a chip
   a section, the chosen one marked (is-on); "Next: …" ends each section.
   The section chosen is this tab's (PC_ACTIVE), kept through a redraw,
   and Acquisition on arrival. From 640px every section stands as before:
   the rule is the window's (styles.css, pc-one), so the page served before
   the script is laid out as the page it draws, and a reader with no script
   reaches a section by its anchor (:target). Whatever takes the reader to
   a control — a field's address (#d-price), the review queue's "Go to it",
   Compare — chooses its section first (pcShowFor). */
let PC_ACTIVE = 'acquisition';
function pcActivate(id) {
  if (!PC_SECTIONS.some(s => s.id === id)) return false;
  PC_ACTIVE = id;
  document.querySelectorAll('.pc-page .pc-sec').forEach(n => n.classList.toggle('is-on', n.id === id));
  document.querySelectorAll('.pc-index-link').forEach(a => a.classList.toggle('is-on', a.dataset.sec === id));
  pcMarkCurrent();
  /* A name form in the section left, or in the one chosen, came into sight
     or went from it: which button is filled follows (pcPrimaries). */
  pcPrimaries();
  /* An anchor followed with no script (:target) chooses no more once the
     script has chosen. */
  if (PC_SECTIONS.some(s => `#${s.id}` === location.hash) || location.hash === '#decide') history.replaceState(history.state, '', location.pathname + location.search);
  return true;
}
/* The section a control is in, chosen: before it is scrolled to or given
   the keyboard, which a section out of sight could not take. */
function pcShowFor(node) {
  const sec = node?.closest?.('.pc-sec');
  if (sec && !sec.classList.contains('is-on')) pcActivate(sec.id);
  /* Or, in the Quick model, the other running costs it is one of, opened
     in place (pcQuickView, 75-property-grade.js). */
  const other = node?.closest?.('details.pc-q-other');
  if (other && !other.open) other.open = true;
}
/* L3 ON A PHONE (#6): methodology and a long table, a drawer under 640px —
   its summary says what is in it — and from 640px simply there, its summary
   out of sight, as before (styles.css: details::details-content). Open
   across a redraw once opened. */
const PC_L3_OPEN = new Set();
function pcL3(key, summary, kids) {
  const d = el('details', { class: 'pc-l3m', 'data-l3': key, open: PC_L3_OPEN.has(key) ? '' : null },
    [el('summary', { class: 'pc-more-sum pc-l3m-sum' }, summary), ...[].concat(kids).filter(Boolean)]);
  d.addEventListener('toggle', () => { if (d.open) PC_L3_OPEN.add(key); else PC_L3_OPEN.delete(key); });
  return d;
}
function propertySection(id, { provide, calculates }) {
  const i = PC_SECTIONS.findIndex(s => s.id === id);
  const s = PC_SECTIONS[i];
  const inputs = el('div', { class: 'card rail-sticky pc-inputs ls-form' });
  const outputs = el('div', { class: 'pc-outputs' });
  /* The section's contract — what it asks and what it works out, 40 to 80
     words — is a drawer under its heading (N3, the owner's decision D18):
     the section opens on its fields and its figures, the contract a tap
     away. Open across a redraw once opened, as each field redraws the page. */
  const contract = el('details', { class: 'pc-more pc-contract-more', open: PC_CONTRACT_OPEN.has(id) ? '' : null }, [
    el('summary', { class: 'pc-more-sum' }, 'What this section asks, and what it works out'),
    el('p', { class: 'pc-contract' }, [el('span', { class: 'pc-contract-k' }, 'You provide: '), provide]),
    el('p', { class: 'pc-contract' }, [el('span', { class: 'pc-contract-k' }, 'Quantum calculates: '), calculates]),
  ]);
  contract.addEventListener('toggle', () => { if (contract.open) PC_CONTRACT_OPEN.add(id); else PC_CONTRACT_OPEN.delete(id); });
  /* On a phone, the way on: the next section, chosen (#6). Out of sight
     from 640px, where every section stands. */
  const next = PC_SECTIONS[i + 1];
  const node = el('section', { class: `pc-sec${id === PC_ACTIVE ? ' is-on' : ''}`, id, 'aria-labelledby': `pc-h-${id}` }, [
    el('header', { class: 'pc-sec-hd' }, [
      el('p', { class: 'eyebrow' }, `${i + 1} of ${PC_SECTIONS.length}`),
      el('h2', { class: 'h-section', id: `pc-h-${id}`, tabindex: '-1' }, s.label),
      contract,
    ]),
    el('div', { class: 'studio-layout pc-sec-body' }, [inputs, outputs]),
    next ? el('p', { class: 'pc-sec-next' }, el('a', { class: 'btn btn-ghost pc-sec-next-go', href: `#${next.id}`, id: `pc-next-${id}`,
      onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); goToPropertySection(next.id); } },
      [`Next: ${next.label}`, el('span', { 'aria-hidden': 'true' }, ' →')])) : null,
  ]);
  return { node, inputs, outputs };
}
/* To a section, and the keyboard with it: its heading, or a control in it. */
/* A control named in `focus` is scrolled to itself: on a phone a section's
   outputs sit below its inputs, and scrolled to the section's top the
   control the keyboard was given was a screen or two out of sight. */
function goToPropertySection(id, { focus = null, instant = false } = {}) {
  const sec = document.getElementById(id);
  if (!sec) return false;
  pcActivate(id);
  const named = focus && document.querySelector(focus);
  const target = named || document.getElementById(`pc-h-${id}`);
  (named || sec).scrollIntoView({ block: 'start', ...(instant ? { behavior: 'instant' } : {}) });
  target?.focus({ preventScroll: true });
  pcMarkCurrent();
  return true;
}
function propertySectionIndex() {
  const nav = el('nav', { class: 'pc-index', 'aria-label': 'Calculator sections' });
  nav.append(el('ol', { class: 'pc-index-list' }, PC_SECTIONS.map(s => el('li', {},
    el('a', { class: `pc-index-link${s.id === PC_ACTIVE ? ' is-on' : ''}`, href: `#${s.id}`, data: { sec: s.id },
      /* The address is the deal, and a hash in it would be dropped by the next
         edit anyway: the link scrolls. A modified click opens the section's
         own address, which lands on it (propertyArrivalSection). */
      onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); goToPropertySection(s.id); } },
      s.label)))));
  return nav;
}
/* The index says which section is on screen: the last one whose top has
   reached the index's lower edge. */
function pcMarkCurrent() {
  const nav = document.querySelector('.pc-index');
  if (!nav) return;
  const edge = nav.getBoundingClientRect().bottom + 24;
  let here = null;
  for (const s of PC_SECTIONS) {
    const n = document.getElementById(s.id);
    if (n && n.getBoundingClientRect().top <= edge) here = s.id;
  }
  /* On a phone the one section shown is the one chosen (#6), wherever the
     page is scrolled. */
  if (lsPhone()) here = PC_ACTIVE;
  nav.querySelectorAll('.pc-index-link').forEach(a => {
    if (a.dataset.sec === here) a.setAttribute('aria-current', 'location'); else a.removeAttribute('aria-current');
  });
  /* On a phone the row is narrower than its five links, and the section on
     screen was the one cut off at its edge: the row is scrolled to it. */
  const list = nav.querySelector('.pc-index-list'), cur = here && nav.querySelector(`[data-sec="${here}"]`);
  if (list && cur && (cur.offsetLeft < list.scrollLeft || cur.offsetLeft + cur.offsetWidth > list.scrollLeft + list.clientWidth))
    list.scrollLeft = Math.max(0, cur.offsetLeft - 16);
}
{
  let queued = false;
  addEventListener('scroll', () => {
    if (queued || !document.querySelector('.pc-index')) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; pcMarkCurrent(); });
  }, { passive: true });
}
/* A section named in the address when the calculator is opened — a link to
   /property/calculator#scenarios — is scrolled to once the page is drawn.
   Read before the page writes its own address, which carries no hash. */
/* Not before the page has its data: the filings and the locality file each
   redraw it as they land, the district panel and the map growing by
   thousands of pixels above the section, and a scroll made before that
   was left a screen of Acquisition short of it (the redraw replaces every
   node, so the browser has nothing to anchor the scroll to). Held until the
   pages settle (propertyPagesSettled), for ten seconds at most. */
let pcArrivalSeen = null, pcArrivalWant = null, pcArrivalAt = 0;
/* Or a field: /property/calculator#d-price — the Scenario Lab's "Next step"
   (N3), the first figure still the tool's, opens the calculator at its box,
   the keyboard in it, in its own section. */
const PC_FIELD_HASH = /^d-[A-Za-z]+$/;
function propertyArrivalSection() {
  const want = (h => PC_SECTION_ALIAS[h] || h)(location.hash.replace(/^#/, ''));
  const key = location.pathname + location.search + location.hash;
  if ((PC_SECTIONS.some(s => s.id === want) || PC_FIELD_HASH.test(want) || want === 'review' || want === 'els-plan') && pcArrivalSeen !== key) { pcArrivalSeen = key; pcArrivalWant = want; pcArrivalAt = Date.now(); }
  if (!pcArrivalWant) return;
  const go = () => {
    if (!pcArrivalWant || State.view !== 'property') { pcArrivalWant = null; return; }
    if (!propertyPagesSettled() && Date.now() - pcArrivalAt < 10000) { setTimeout(go, 200); return; }
    const id = pcArrivalWant;
    pcArrivalWant = null;
    /* At once, as a browser lands on an anchor: a page's length of smooth
       scrolling is not an arrival. */
    /* Or the review list — the Scenario Lab's alert, "Review →": opened,
       in sight, the keyboard on its summary. */
    if (id === 'review') {
      const det = document.getElementById('pc-review-list');
      if (!det) return;
      pcShowFor(det);
      det.open = true;
      document.getElementById('review')?.scrollIntoView({ block: 'start', behavior: 'instant' });
      det.querySelector('summary')?.focus({ preventScroll: true });
      return;
    }
    /* The optional ELS panel (the owner's Day 18 instructions, 31 Oct 2026):
       opened, in sight, the keyboard on its name (pcOpenElsPanel). */
    if (id === 'els-plan') { pcOpenElsPanel(); return; }
    if (PC_FIELD_HASH.test(id)) {
      const field = document.getElementById(id);
      if (!field) return;
      pcShowFor(field);
      (field.closest('.assumption') || field).scrollIntoView({ block: 'center', behavior: 'instant' });
      field.focus({ preventScroll: true });
      field.select?.();
      pcMarkCurrent();
      return;
    }
    goToPropertySection(id, { instant: true });
  };
  setTimeout(go, 0);
}

/* THE DECIDE SECTION'S LAST WORD: A QUIET SHARE / EXPORT ROW (plan item
   6.1(a); the owner's 16 Oct 2026 decision, D11). The section ended in two
   cards — "Take the report with you" and "A proposal for a client" — each a
   paragraph and a button, below the offer. They are one row of the three
   actions the section already had, each opening where it always did:
     - the client proposal, a preview of the property as saved
       (propertyProposalNext, 72-property-proposal.js) — or, while the deal
       is not saved, the one thing to do first;
     - the investor report, which is this section: its first card, or the
       offer to preview it in this browser while nothing is previewed;
     - the decision record, the printable record of the same inputs. It
       draws whichever tool's work is chosen on it, so the link chooses the
       property.
   Nothing here is primary, and nothing new is offered. */
function propertyShareRow(d = State.deal, paid = false) {
  const st = propertyStatus(d);
  const row = el('section', { class: 'pc-share', id: 'pc-share', 'aria-labelledby': 'pc-share-hd' });
  row.append(el('h3', { class: 'eyebrow pc-share-hd', id: 'pc-share-hd' }, 'Share / Export'));
  const jump = () => {
    const card = document.getElementById(paid ? 'property-report-full' : 'property-report-offer');
    if (!card) return;
    card.scrollIntoView({ block: 'start' });
    const h = card.querySelector('h3');
    if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  };
  row.append(el('div', { class: 'pc-share-acts' }, [
    propertyProposalNext(d),
    el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'pc-share-report',
      title: paid ? 'The full investor report, in this section, previewed in this browser.' : 'The full investor report, in this section: the offer to preview it in this browser.',
      onclick: jump }, 'Full investor report'),
    el('a', { class: 'btn btn-ghost btn-sm', id: 'pm-record', href: href('/decision-record'),
      title: `Prints ${st.kind === 'model' ? `“${st.rec.name}”${st.sc ? `, scenario “${st.sc.name}”,` : ''}` : 'this deal'} on one page: the figures, every input with where it came from, and everything still open.`,
      onclick: e => { State.decisionSubject = 'property'; if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return; e.preventDefault(); navigate('/decision-record'); } },
      'Decision record'),
  ]));
  return row;
}

/* -------------------------------------------------------------- scenarios */
/* Which columns the comparison shows, per property, for the session: the
   property as saved and at most two scenarios, until the reader picks. */
const PM_COMPARE = {};
function pmCompareSelect(modelId, ids) { PM_COMPARE[modelId] = ids.slice(0, 3); }
/* What a scenario changes, in words: "Expected monthly rent (RM) 2,000;
   Loan interest rate (%) 4.8". The label is the calculator's own for the
   field; a record of grades or answers is named by what it is. */
const PM_RECORD_WORDS = { evidence: 'evidence grades', touched: 'which figures are yours', checks: 'checklist answers', checkEvidence: 'how checklist answers were established' };
/* The fields the rail does not label: named as the panels that set them do. */
const PM_FIELD_WORDS = {
  reserveMonths: 'Months of reserve', ownUseWeeks: 'Weeks a year of own use', marginalTaxPct: 'Marginal tax rate (%)',
  disposerCategory: 'Who is selling', flatQuotePct: 'Flat-rate quote (%)', flatQuoteAmount: 'Flat-rate amount (RM)',
  flatQuoteYears: 'Flat-rate term (years)', mrtaPremium: 'MRTA premium (RM)', mltaPremiumAnnual: 'MLTA premium a year (RM)',
  propertyClassOverride: 'Asset class', valuationRule: 'What the loan is calculated on', userStarted: 'started by you',
  /* The property decision layer's answers (P1, P2: 70-property.js). */
  route: 'How you are buying', commercialSubtype: 'Commercial kind', objective: 'Objective', askingPrice: 'Asking price (RM)',
  comparableIds: 'Comparables named', tenancy: 'Existing tenancy', tenancyRent: 'Rent under the existing tenancy (RM a month)',
  condition: 'Condition', buildingAge: 'Age of the building (years)', chargesToBuyer: 'Outstanding charges passed to you (RM)',
  targetKind: 'Target', targetValue: 'Target figure',
  /* The auction risk mode's answers (P3). */
  reservePrice: 'Reserve price (RM)', auctionComp1: 'Comparable price 1 (RM)', auctionComp2: 'Comparable price 2 (RM)', auctionComp3: 'Comparable price 3 (RM)',
  arrearsMaintenance: 'Arrears: maintenance (RM)', arrearsQuitRent: 'Arrears: quit rent (RM)', arrearsAssessment: 'Arrears: assessment (RM)', arrearsUtilities: 'Arrears: utilities (RM)',
  auctionRepairs: 'Repairs (RM)', possessionCost: 'Possession cost (RM)', possessionMonths: 'Possession time (months)', auctionLegal: 'Legal fees — your lawyer’s quote (RM)',
  auctionDepositPct: 'Deposit (%)', auctionDepositOf: 'Deposit of', auctionBalanceDays: 'Days to pay the balance', auctionBuffer: 'Financing buffer (RM)',
  auctionHoldMonths: 'Holding period (months)', auctionChecks: 'Auction checks ticked',
  /* The developer premium model's answers (P4). */
  ndCompPrice: 'Completed comparable price (RM)', ndCompSource: 'Completed comparable — where it came from', ndCompDate: 'Completed comparable — its date',
  ndSpaMonth: 'SPA signed (month)', ndVpMonth: 'Vacant possession expected (month)', ndSchedule: 'Progressive drawdown schedule', ndRebates: 'Developer rebates and incentives (RM)',
  ndLegal: 'Purchase legal fees — your lawyer’s quote (RM)', ndChecks: 'Show-unit questions found out',
  /* The commercial models' answers (P5). */
  cmAskingRent: 'Asking rent (RM a month)', rentComparableIds: 'Achieved rents named', cmLeaseExpiry: 'Lease expiry (month)',
  cmEscalation: 'Escalation', cmDeposit: 'Deposit held (months of rent)', cmFitOut: 'Fit-out for a re-let (RM)', cmTenant: 'Current tenant',
  cmBusiness: 'Tenant’s business', cmFrontage: 'Frontage (ft)', cmPosition: 'Corner or intermediate', cmFloor: 'Floor', cmParking: 'Parking and loading',
};
function pmOverrideLine(ov, max = 6) {
  /* Which figures were entered is bookkeeping that follows a changed figure
     (markTouched), not a change of its own worth naming. */
  const bits = Object.entries(ov || {}).filter(([k]) => k !== 'touched').map(([k, v]) => {
    if (isRecord(v)) return PM_RECORD_WORDS[k] || k;
    const label = PROPERTY_I18N[`in.${k}`]?.en || PM_FIELD_WORDS[k] || k;
    const shown = Array.isArray(v) ? `${v.length}` : typeof v === 'number' ? fmtNum(v, Number.isInteger(v) ? 0 : 2) : v === null ? 'not set' : String(v);
    return `${label} ${shown}`;
  });
  return bits.length > max ? `${bits.slice(0, max).join('; ')}; and ${bits.length - max} more` : bits.join('; ');
}
/* ONE RUN OF THE MODEL AND THE GRADE FOR A SET OF INPUTS, KEPT.
   The comparison here and the Scenario Lab's columns (82-property-lab.js)
   each run the calculator's own model on a column's inputs; the lab runs
   them again on every frame a slider moves, and a column not being moved
   has the same inputs each time. So a run is kept by the inputs it was
   given (pmCanon), for the 24 sets last asked about. A caller reads the
   result and never changes it: it is handed to the next caller as it is.
   The grade also reads the comparables recorded for the deal's district
   (comparableSupport, through the day's 24-month window), which are not
   among the inputs — so they are part of what a run is kept by, and a
   comparable recorded or edited is a new run, not the kept one. */
const PM_RUNS = new Map();
const pmRunKey = (d) => `${pmCanon(d)}\u0000${localDay()}\u0000${JSON.stringify((State.observations || [])
  .filter(o => o && o.city === d?.city && o.area === d?.district))}`;
function pmCompareRun(inputs) {
  const key = pmRunKey(inputs);
  const had = PM_RUNS.get(key);
  if (had) { PM_RUNS.delete(key); PM_RUNS.set(key, had); return had; }
  const m = dealModel(inputs), g = propertyGrade(inputs, m);
  const run = { m, g };
  PM_RUNS.set(key, run);
  while (PM_RUNS.size > 24) PM_RUNS.delete(PM_RUNS.keys().next().value);
  return run;
}
/* The five figures the comparison sets side by side, from the calculator's
   own model and grade — the same engine the page reads, never a second one. */
function pmCompareFigures(d, run = pmCompareRun(d)) {
  const { m, g } = run;
  const short = (m.missingCostLines || []).length;
  return [
    ['Monthly position', isNum(m.cashflowMonthly) ? fmtAmount(m.cashflowMonthly, 'MYR') : '—', isNum(m.cashflowMonthly) && m.cashflowMonthly < 0 ? 'neg' : ''],
    ['Cash required', isNum(m.safeCashRequired) ? `${fmtAmount(m.safeCashRequired, 'MYR')}${cashPartial(m) ? ' — partial' : short ? ' so far' : ''}` : '—', ''],
    ['Net yield', isNum(m.netYield) ? fmtPct(m.netYield, 2) : '—', ''],
    ['Break-even rent', isNum(m.breakEvenRent) ? fmtAmount(m.breakEvenRent, 'MYR') : '—', ''],
    ['Grade', `${g.grade}${g.verdict ? ` — ${g.verdict}` : ''}`, ''],
  ];
}
/* THE COLUMNS A SAVED PROPERTY OFFERS: the property as saved, each
   scenario, and — while the calculator holds changes to it not saved
   (st.dirty, for the deal d that is this property's working copy) — those
   changes as they stand. Read by the comparison below and by the Scenario
   Lab (82-property-lab.js), so the two offer the same columns under the
   same names. */
function pmColumns(rec, d, st) {
  const base = pmInputsOf(rec);
  const cols = [{ id: 'base', name: `${rec.name} as saved`, short: 'As saved', inputs: base, what: 'Every input as the property is saved — what each scenario changes is measured against it' }];
  (rec.scenarios || []).forEach(s => cols.push({ id: s.id, name: s.name, short: s.name, inputs: pmMerge(base, s.overrides), what: pmOverrideLine(s.overrides) || 'Nothing changed', sc: s }));
  if (st && st.dirty && st.rec?.id === rec.id) cols.push({ id: 'current', name: 'On the calculator now, unsaved', short: 'Unsaved changes', inputs: pmBare(d), what: pmOverrideLine(pmDiff(d, base)) || 'Nothing changed' });
  return cols;
}
function propertyScenariosPanel(d = State.deal) {
  const st = propertyStatus(d);
  const card = el('div', { class: 'card pm-scenarios ls-section' });
  card.append(el('div', { class: 'card-hd' }, el('div', {}, [
    el('h3', { class: 'h-card', id: 'pm-sc-title', tabindex: '-1' }, st.kind === 'model' ? `Scenarios of “${st.rec.name}”` : 'Scenarios'),
    el('p', { class: 'caption', style: 'margin-top:2px;max-width:60ch' },
      'A scenario is this property with some inputs changed. It keeps only what it changes; everything else follows the property as saved. Up to three are set side by side on the same model.'),
  ])));
  if (st.kind !== 'model') {
    card.append(el('p', { class: 'body' }, 'Scenarios belong to a saved property. Save this property, change a figure — the rent, the rate, the deposit — and save the change as a scenario to compare it with the property as saved.'));
    card.append(el('button', { class: 'btn btn-ghost btn-sm', style: 'margin-top:var(--sm)', id: 'pm-sc-save-first',
      onclick: () => pmSaveProperty({ key: 'sc-first', returnId: 'pm-sc-save-first', focus: ['#pm-sc-title'] }) }, 'Save this property first'));
    pmNameInto(card, 'sc-first');
    return card;
  }
  const rec = st.rec;
  const cols = pmColumns(rec, d, st);
  const valid = new Set(cols.map(c => c.id));
  let chosen = (PM_COMPARE[rec.id] || []).filter(id => valid.has(id));
  if (!PM_COMPARE[rec.id]) chosen = cols.slice(0, 3).map(c => c.id);
  PM_COMPARE[rec.id] = chosen;

  const list = el('ul', { class: 'pm-sc-list', 'aria-label': `Scenarios of ${rec.name}` });
  cols.forEach(c => {
    const on = chosen.includes(c.id);
    const cbId = `pm-sc-cmp-${c.id}`;
    /* The one the calculator has open — the property itself, or a scenario. */
    const open = c.id === 'base' ? !d.scenarioId : c.id === d.scenarioId;
    const row = el('li', { class: `pm-sc-row${open ? ' is-open' : ''}` });
    row.append(el('label', { class: 'checkline pm-sc-pick', for: cbId }, [
      el('input', { type: 'checkbox', id: cbId, checked: on ? '' : null, onchange: e => {
        const now = PM_COMPARE[rec.id] || [];
        if (e.target.checked && now.length >= 3) { e.target.checked = false; toast('Three at most side by side — clear one first'); return; }
        PM_COMPARE[rec.id] = e.target.checked ? [...now, c.id] : now.filter(x => x !== c.id);
        renderKeepFocus();
      } }),
      el('span', {}, [el('strong', {}, c.name),
        open ? el('span', { class: 'chip chip-brand', style: 'margin-left:6px' }, st.dirty ? 'open · unsaved changes' : 'open on the calculator') : null,
        el('span', { class: 'metaline pm-sc-what' }, c.what)]),
    ]));
    const acts = el('div', { class: 'pm-sc-acts' });
    if (c.sc) {
      acts.append(el('button', { class: 'btn btn-ghost btn-sm', id: `pm-sc-open-${c.id}`, 'aria-label': `Open the scenario ${c.name} to edit`,
        onclick: () => { openPropertyModel(rec.id, { scenarioId: c.id, show: false }); render(); window.scrollTo({ top: 0, behavior: 'instant' }); focusAfterRedraw('#pm-status'); } }, 'Open to edit'));
      acts.append(el('button', { class: 'btn btn-quiet btn-sm', id: `pm-sc-ren-${c.id}`, 'aria-label': `Rename the scenario ${c.name}`,
        onclick: () => pmRenameAsk({ key: `sc-ren-${c.id}`, returnId: `pm-sc-ren-${c.id}`, label: 'Rename this scenario', value: c.name,
          rename: (name) => renameScenario(rec.id, c.id, name), done: 'Renamed' }) }, 'Rename'));
      acts.append(el('button', { class: 'btn btn-quiet btn-sm', 'aria-label': `Delete the scenario ${c.name}`,
        onclick: () => {
          if (!confirm(`Delete the scenario “${c.name}”? This browser holds the only copy.`)) return;
          const refused = store.failed;
          deleteScenario(rec.id, c.id); render();
          focusAfterRedraw('#pm-sc-title');
          toast(store.failed !== refused ? STORE_UNDELETED : 'Scenario deleted');
        } }, 'Delete'));
    } else if (c.id === 'base' && d.scenarioId) {
      acts.append(el('button', { class: 'btn btn-ghost btn-sm', id: 'pm-sc-open-base',
        onclick: () => { openPropertyModel(rec.id, { show: false }); render(); window.scrollTo({ top: 0, behavior: 'instant' }); focusAfterRedraw('#pm-status'); } }, 'Open to edit'));
    }
    row.append(acts);
    if (c.sc) pmNameInto(row, `sc-ren-${c.id}`);
    list.append(row);
  });
  card.append(list);

  const add = el('div', { class: 'row row-wrap', style: 'gap:8px;margin-top:var(--sm)' });
  if (pmCanSaveScenario(d, st)) add.append(el('button', { class: 'btn btn-ghost btn-sm', id: 'pm-sc-save',
    onclick: () => pmSaveScenario({ key: 'sc-save', returnId: 'pm-sc-save', focus: ['#pm-sc-save', '#pm-sc-title'] }) },
    'Save what is on the calculator as a scenario'));
  else add.append(el('p', { class: 'metaline' }, 'To add a scenario, change an input in any section above — the rent, the rate, the deposit — and save the change here or from the bar at the top.'));
  card.append(add);
  pmNameInto(card, 'sc-save');

  const shown = cols.filter(c => chosen.includes(c.id));
  if (shown.length < 2) {
    card.append(el('p', { class: 'metaline', style: 'margin-top:var(--md)' },
      cols.length < 2 ? 'Nothing to set beside the property yet: save a scenario and it is compared here.' : 'Tick two or three to set them side by side.'));
    return card;
  }
  const figs = shown.map(c => pmCompareFigures(c.inputs));
  const t = el('table', { class: 'dt pm-sc-table' });
  t.append(el('caption', { class: 'sr-only' }, `${shown.map(c => c.short).join(', ')}, side by side`));
  t.append(el('thead', {}, el('tr', {}, [el('th', { scope: 'col', style: 'text-align:left' }, el('span', { class: 'sr-only' }, 'Figure')),
    /* Each column's kind once, in its header (D6): its weakest input. */
    ...shown.map(c => { const k = dealKind(c.inputs); return el('th', { scope: 'col', class: 'num' }, [c.short, kindTh(k.kind, k.fine)]); })])));
  const tb = el('tbody');
  figs[0].forEach(([label], r) => tb.append(el('tr', {}, [el('th', { scope: 'row', style: 'text-align:left' }, label),
    ...figs.map(f => el('td', { class: `num ${f[r][2]}`.trim() }, f[r][1]))])));
  tb.append(el('tr', {}, [el('th', { scope: 'row', style: 'text-align:left' }, 'Changes against the property'),
    ...shown.map(c => el('td', { class: 'caption', style: 'white-space:normal;min-width:8rem' }, c.id === 'base' ? '—' : c.what))]));
  t.append(tb);
  card.append(el('div', { class: 'tablewrap', style: 'margin-top:var(--md)' }, t));
  /* The same columns, moved live: the Scenario Lab opens on them. A link
     on a line of its own, not a word in a sentence, so on a phone it is a
     44px target as the row's own "Scenario Lab" is (btn-sm; it measured
     16px tall as a bare link — the verification of 4 Oct 2026). */
  const labPath = `/property?model=${encodeURIComponent(rec.id)}&cols=${shown.map(c => encodeURIComponent(c.id)).join(',')}`;
  card.append(el('p', { class: 'metaline', style: 'margin-top:var(--sm)' }, el('a', { href: href(labPath), id: 'pm-sc-lab', class: 'btn btn-ghost btn-sm',
    onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return; e.preventDefault(); navigate(labPath); } },
    'Open these in the Scenario Lab')));
  card.append(el('p', { class: 'metaline', style: 'margin-top:var(--sm)' },
    'Each column is the calculator’s own model run on that column’s inputs: monthly position after vacancy, costs and the loan; cash required including the reserve; net yield on the price; the rent at which the monthly position is nil; and the research grade. Scenarios, not forecasts — and nothing here is ranked.'));
  return card;
}

/* ------------------------------------------------------------ My properties */
/* /property/models: every property this browser holds, the one on the
   calculator marked, the sample deal said to be a sample, and any deal kept
   nowhere else — the calculator's unsaved one, the one kept aside before a
   shared link — listed with what saves or restores it. */
function pmRowFigures(d) {
  const m = dealModel(d);
  return { price: fmtAmount(num0(d.price), 'MYR'), monthly: isNum(m.cashflowMonthly) ? fmtAmount(m.cashflowMonthly, 'MYR') : '—',
    neg: isNum(m.cashflowMonthly) && m.cashflowMonthly < 0 };
}
const pmPlace = (d) => [d?.district, (SARAWAK_CITIES.find(c => c.id === d?.city) || {}).name].filter(Boolean).join(', ') || '—';

VIEWS.propertyModels = () => {
  const wrap = el('div', { class: 'pm-page', style: 'display:flex;flex-direction:column;gap:var(--md)' });
  /* The one head (pageHead, 36-layouts.js; Release B, B5), the page's one
     primary action at its end — it sat inside the storage note below. */
  wrap.append(pageHead({ title: 'My properties', lede: 'The properties you have saved, each with its inputs and its scenarios.',
    note: ['Open one and the calculator edits it — the financing, the returns, the sensitivity, the tests, the grade and the report all read the same figures, so nothing is typed twice. Everything else you have saved is in ', shellLink('/my/workspace', {}, 'Saved work'), '.'],
    action: el('button', { class: 'btn btn-primary', id: 'pm-new', onclick: () => newPropertyDeal() }, 'New property') }));

  const props = pmAll().sort((a, b) => String(pmUpdated(b) || '').localeCompare(String(pmUpdated(a) || '')));
  const st = propertyStatus(State.deal);

  /* Work that exists nowhere else comes first: it is what a cleared tab loses. */
  const loose = [];
  /* By the rule that keeps a deal aside (pmWorthKeeping): the sample with a
     district chosen or the checklist answered is work kept nowhere else too. */
  if (pmWorthKeeping(State.deal)) loose.push({ kind: 'current', d: State.deal,
    title: st.kind === 'model' ? `Unsaved changes to “${st.rec.name}”` : 'The deal on the calculator — not saved',
    note: st.kind === 'model' ? 'Changes on the calculator since this property was saved.' : 'Kept as you edit it, and on no list until it is saved.' });
  const kept = store.read('dealBeforeLink', null);
  if (isRecord(kept) && pmWorthKeeping(kept) && !pmSame(kept, State.deal)) loose.push({ kind: 'kept', d: kept,
    title: 'Kept aside — your previous deal', note: 'Put aside when a shared link, the launcher or another property was opened on the calculator.' });
  if (loose.length) {
    const lc = el('div', { class: 'card' });
    lc.append(cardHead('Not saved as a property', 'Each is held in this browser in one place only. Save it to keep it in the list below.'));
    const ul = el('ul', { class: 'pm-list pm-loose' });
    loose.forEach(x => {
      const f = pmRowFigures(x.d);
      ul.append(el('li', { class: 'pm-row' }, [
        el('div', { class: 'pm-row-main' }, [
          el('div', { class: 'row row-wrap', style: 'gap:6px;margin-bottom:4px' }, [el('span', { class: 'chip chip-bronze' }, 'Not saved')]),
          el('strong', {}, x.title),
          el('span', { class: 'metaline' }, `${pmPlace(x.d)} · ${f.price} · ${x.note}`),
        ]),
        el('div', { class: 'pm-cell' }, [el('span', { class: 'pm-label' }, 'Monthly position'), el('span', { class: `num${f.neg ? ' neg' : ''}` }, f.monthly)]),
        el('div', { class: 'pm-acts-row' }, x.kind === 'current'
          ? [el('button', { class: 'btn btn-ghost btn-sm', id: 'pm-loose-open', onclick: () => navigate('/property/calculator') }, 'Continue'),
             el('button', { class: 'btn btn-quiet btn-sm', id: 'pm-loose-save', onclick: () => pmSaveProperty({ key: 'loose-save', returnId: 'pm-loose-save', focus: ['#pm-list-hd'] }) }, 'Save it')]
          : [el('button', { class: 'btn btn-ghost btn-sm', id: 'pm-kept-restore', onclick: () => {
              if (restoreDealBeforeLink()) { toast('Your previous deal is restored'); navigate('/property/calculator'); }
            } }, 'Restore it')]),
        x.kind === 'current' ? pmNameForm('loose-save') : null,
      ]));
    });
    lc.append(ul);
    wrap.append(lc);
  }

  /* WHERE THEY LIVE, AND HOW TO KEEP THEM (the owner's quick-wins brief, fix 9,
     30 Oct 2026): directly above the list, the block Saved work carries too
     (savedProtection, 55-views-public.js). It replaced a strip of two chips
     and a sentence that sent the reader to Your data for the export; the
     export is on this page now. With no property of the reader's own — none,
     or only the sample — it offers no export. */
  wrap.append(savedProtection({ cls: 'pm-limits', own: props.some(r => !workIsSample(r)) }));

  /* pm-saved: the list's own width decides when a row's actions go to a
     line of their own (styles.css, property-proposal). */
  const lc = el('div', { class: 'card pm-saved', style: 'padding:0' });
  lc.append(el('div', { class: 'card-hd pm-list-hd' }, el('div', {}, [
    el('h2', { class: 'h-card', id: 'pm-list-hd', tabindex: '-1' }, props.length ? `${props.length} saved propert${props.length === 1 ? 'y' : 'ies'}` : 'No properties saved yet'),
    el('p', { class: 'caption', style: 'margin-top:2px' }, props.length
      ? 'Newest change first. The order is when each was last saved, not how it compares.'
      : 'Open the sample deal or start a new property, change its figures to yours, and save it. Every property you save is listed here.'),
    /* Each row's "Client proposal" is a preview, as the calculator's card
       and /my/reports say it is (72-property-proposal.js). */
    props.length ? el('p', { class: 'caption pm-cp-preview', id: 'pm-cp-preview', style: 'margin-top:2px' }, [
      el('span', { class: 'chip chip-bronze', style: 'margin-right:6px' }, 'Preview'),
      'Each property’s client proposal is a preview: it is part of no plan, nothing is on sale and nothing is charged.']) : null,
  ])));
  const ul = el('ul', { class: 'pm-list', 'aria-label': 'Saved properties' });
  ul.append(el('li', { class: 'pm-row pm-head', 'aria-hidden': 'true' }, [el('span', {}, 'Property'), el('span', {}, 'Price'),
    el('span', {}, 'Monthly position'), el('span', {}, 'Updated'), el('span', { class: 'pm-head-acts' }, '')]));
  props.forEach((rec, idx) => {
    const d = pmInputsOf(rec), f = pmRowFigures(d);
    const onCalc = st.rec?.id === rec.id;
    const sample = workIsSample(rec);
    const nSc = (rec.scenarios || []).length;
    const acts = el('div', { class: 'pm-acts-row' });
    acts.append(el('button', { class: 'btn btn-ghost btn-sm pm-open', id: `pm-open-${rec.id}`, 'aria-label': `Open ${rec.name}`,
      onclick: () => openPropertyModel(rec.id) }, 'Open'));
    /* Its client proposal, made from it as saved (72-property-proposal.js). */
    acts.append(cpLink(rec, { id: `pm-cp-${rec.id}` }));
    const kept = (act, done, refocus) => { const refused = store.failed; act(); render(); refocus(); toast(store.failed !== refused ? STORE_REFUSED : done); };
    acts.append(el('button', { class: 'btn btn-quiet btn-sm', id: `pm-dup-${rec.id}`, 'aria-label': `Duplicate ${rec.name}`,
      onclick: () => kept(() => duplicatePropertyModel(rec.id), 'Duplicated', () => focusAfterRedraw(`#pm-dup-${rec.id}`)) }, 'Duplicate'));
    acts.append(el('button', { class: 'btn btn-quiet btn-sm', id: `pm-ren-${rec.id}`, 'aria-label': `Rename ${rec.name}`,
      onclick: () => pmRenameAsk({ key: `ren-${rec.id}`, returnId: `pm-ren-${rec.id}`, label: 'Rename this property', value: rec.name,
        rename: (name) => renamePropertyModel(rec.id, name), done: 'Renamed' }) }, 'Rename'));
    acts.append(el('button', { class: 'btn btn-quiet btn-sm', 'aria-label': `Delete ${rec.name}`,
      onclick: () => {
        if (!confirm(`Delete “${rec.name}”${nSc ? ` and its ${nSc} scenario${nSc === 1 ? '' : 's'}` : ''}? This browser holds the only copy.${onCalc ? ' It stays on the calculator as an unsaved deal.' : ''}`)) return;
        const refused = store.failed;
        deletePropertyModel(rec.id); render();
        const opens = $$('#views .pm-list .pm-open');
        focusAfterRedraw(opens[Math.min(idx, opens.length - 1)], '#pm-new');
        toast(store.failed !== refused ? STORE_UNDELETED : 'Deleted');
      } }, 'Delete'));
    /* Its scenarios moved live, after the row's own actions. */
    const labPath = `/property?model=${encodeURIComponent(rec.id)}`;
    acts.append(el('a', { class: 'btn btn-quiet btn-sm', id: `pm-lab-${rec.id}`, href: href(labPath), 'aria-label': `Scenario Lab — ${rec.name}`,
      onclick: e => { if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button) return; e.preventDefault(); navigate(labPath); } }, 'Scenario Lab'));
    ul.append(el('li', { class: `pm-row${onCalc ? ' is-open' : ''}` }, [
      el('div', { class: 'pm-row-main' }, [
        el('div', { class: 'row row-wrap', style: 'gap:6px;margin-bottom:4px' }, [
          onCalc ? el('span', { class: 'chip chip-brand' }, st.dirty ? 'On the calculator · unsaved changes' : 'On the calculator') : null,
          sample ? el('span', { class: 'chip chip-bronze', title: 'Every figure in it is the calculator’s sample input. Not your figures.' }, 'sample') : null,
          /* The row's figures' kind (D6): its weakest input. */
          (() => { const k = dealKind(d); return kindBadge(k.kind, { fine: k.fine }); })(),
          rec.source?.kind === 'opportunity' ? el('span', { class: 'chip' }, 'From the opportunity register') : null,
          nSc ? el('span', { class: 'chip' }, `${nSc} scenario${nSc === 1 ? '' : 's'}`) : null,
        ]),
        el('strong', {}, rec.name),
        el('span', { class: 'metaline' }, `${pmPlace(d)} · ${d.propertyType || 'Property'}`),
        /* Saved from the register: the record's provenance, kept (#7). */
        rec.source?.kind === 'opportunity' ? el('span', { class: 'metaline pm-prov' }, oppProvenanceWords(rec.source)) : null,
      ]),
      el('div', { class: 'pm-cell' }, [el('span', { class: 'pm-label' }, 'Price'), el('span', { class: 'num' }, f.price)]),
      el('div', { class: 'pm-cell' }, [el('span', { class: 'pm-label' }, 'Monthly position'), el('span', { class: `num${f.neg ? ' neg' : ''}` }, f.monthly)]),
      el('div', { class: 'pm-cell' }, [el('span', { class: 'pm-label' }, 'Updated'), el('span', {}, pmWhen(pmUpdated(rec)))]),
      acts,
      pmNameForm(`ren-${rec.id}`),
    ]));
  });
  /* The sample, always offered and always called one. */
  const sd = pmSampleDeal(), sf = pmRowFigures(sd);
  const proj = PROJECTS.find(p => p.id === sd.projectId);
  ul.append(el('li', { class: 'pm-row pm-sample' }, [
    el('div', { class: 'pm-row-main' }, [
      el('div', { class: 'row row-wrap', style: 'gap:6px;margin-bottom:4px' }, [el('span', { class: 'chip chip-bronze' }, 'Sample — not a real listing'), kindBadge('illustrative', { fine: 'The sample deal' })]),
      el('strong', {}, `Sample deal${proj ? ` — ${proj.name}` : ''}`),
      el('span', { class: 'metaline' }, `${pmPlace(sd)} · ${sd.propertyType} · illustrative figures this tool carries, chosen by nobody for any property`),
    ]),
    el('div', { class: 'pm-cell' }, [el('span', { class: 'pm-label' }, 'Price'), el('span', { class: 'num' }, sf.price)]),
    el('div', { class: 'pm-cell' }, [el('span', { class: 'pm-label' }, 'Monthly position'), el('span', { class: `num${sf.neg ? ' neg' : ''}` }, sf.monthly)]),
    el('div', { class: 'pm-cell' }, [el('span', { class: 'pm-label' }, 'Updated'), el('span', {}, 'not saved')]),
    el('div', { class: 'pm-acts-row' }, el('button', { class: 'btn btn-ghost btn-sm', id: 'pm-open-sample', onclick: () => newPropertyDeal() }, 'Open the sample')),
  ]));
  lc.append(ul);
  wrap.append(lc);
  /* The one question, where a returning visitor lands (the sprint brief of
     13 Nov 2026, item 5). It opens the feedback form that exists — saved in
     this browser first, then copied or emailed — and nothing is sent by
     pressing it. Only once something has been saved: a first visit has not
     modelled anything to find difficult. */
  if (props.length) wrap.append(el('p', { class: 'caption pm-ask', id: 'pm-ask' }, [
    'Is part of modelling a property still difficult? ',
    el('button', { type: 'button', class: 'btn btn-ghost btn-sm', id: 'pm-ask-open', 'data-action': 'feedback' }, 'Tell the site’s owner which task')]));
  return wrap;
};
