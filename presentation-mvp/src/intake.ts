// Immigration document intake prototype: tab navigation, OCR panel, application workflow (checklist → upload →
// scan → OCR → human review → Application Information Draft) and the synthetic test-document browser.
//
// Privacy: everything here lives in this tab's memory only. Nothing is uploaded, stored (no localStorage or
// IndexedDB) or logged. Reloading or closing the tab clears it; "Clear application data" clears it explicitly.
// All document-derived text is inserted with textContent, never as HTML.
import { FORMS, PERSON_LABELS, DOC_TYPE_LABELS, type DocTypeId, type FormDef, type FormId, type PersonId } from './forms';
import {
  extractFields, compareValues, parseDate, formatIsoDate, toUscisDate, FIELD_LABELS, DATE_FIELDS,
  type ExtractedFields, type FieldKey, type Comparison,
} from './extract';
import { OcrEngine, type OcrLang, type OcrResult } from './ocr';

export type ScannerApi = {
  loadBlob(blob: Blob, name: string): Promise<void>;
  resultCanvas: HTMLCanvasElement;
  hasFreshResult(): boolean;
  hasImage(): boolean;
  isBusy(): boolean;
  imageId(): number;
  imageName(): string | null;
};

// ---------- tiny DOM helper ----------
type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, unknown>;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'hidden') (el as unknown as Record<string, unknown>)[k] = v;
    else if (k.startsWith('data-') || k.startsWith('aria-') || typeof v !== 'object') el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c !== null && c !== undefined && c !== false) el.append(typeof c === 'number' ? String(c) : c);
  return el;
}
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const clear = (el: Element) => { el.replaceChildren(); return el; };

// ---------- state ----------
type Tab = 'home' | 'scanner' | 'apps' | 'tests';
type DocRecord = {
  id: number; formId: FormId; person: PersonId; docType: DocTypeId; fileName: string;
  text: string; fields: ExtractedFields; confidence: number; lang: OcrLang;
};
type ReviewEntry = { value: string; source: number | null; edited: boolean; confirmed: boolean };
type AppState = { docs: DocRecord[]; review: Map<string, ReviewEntry>; showDraft: boolean };
type Target = { formId: FormId; person: PersonId; docType: DocTypeId };
type PdfStatus = 'unknown' | 'checking' | 'ok' | 'different' | 'missing' | 'invalid';
type TestDoc = { title: string; file: string; docType?: DocTypeId; format: 'image' | 'pdf' | 'other' };
type TestPerson = { id: string; name: string; description?: string; documents: TestDoc[] };
type TestPackage = { notice: string; people: TestPerson[] };

const newApp = (): AppState => ({ docs: [], review: new Map(), showDraft: false });
const S = {
  tab: 'home' as Tab,
  current: null as FormId | null,
  apps: { i130: newApp(), i485: newApp() } as Record<FormId, AppState>,
  target: null as Target | null,
  nextDocId: 1,
  pdf: { i130: 'unknown', i485: 'unknown' } as Record<FormId, PdfStatus>,
  tests: 'idle' as 'idle' | 'loading' | 'missing' | 'invalid' | TestPackage,
  testPerson: null as string | null,
  ocr: {
    status: 'idle' as 'idle' | 'running' | 'done' | 'error',
    imageId: -1, stage: '', fraction: null as number | null,
    result: null as OcrResult | null, fields: null as ExtractedFields | null, error: '', lang: 'eng' as OcrLang,
  },
  attach: { formId: 'i130' as FormId, person: 'beneficiary' as PersonId, docType: 'birth-certificate' as DocTypeId },
  lastAdded: null as { formId: FormId; docId: number } | null,
};
const reviewKey = (p: PersonId, f: FieldKey) => `${p}:${f}`;
const hasAppData = () => Object.values(S.apps).some((a) => a.docs.length || [...a.review.values()].some((r) => r.value));

let api: ScannerApi;
let appliedTarget: Target | null = null; // the target the OCR "add to application" selectors were last prefilled from
const engine = new OcrEngine();

// ---------- tabs ----------
const TABS: Tab[] = ['home', 'scanner', 'apps', 'tests'];
function showTab(tab: Tab, opts: { focus?: boolean; history?: boolean } = {}) {
  S.tab = tab;
  for (const t of TABS) {
    const btn = $(`tab-${t}`); const view = $(`view-${t}`);
    const active = t === tab;
    btn.setAttribute('aria-selected', String(active)); btn.tabIndex = active ? 0 : -1;
    view.hidden = !active;
  }
  if (opts.history !== false && location.hash !== `#${tab}`) history.replaceState(null, '', `#${tab}`);
  if (opts.focus) $(`tab-${tab}`).focus();
  if (tab === 'apps') renderApps();
  if (tab === 'tests') renderTests();
  if (tab === 'scanner') renderScannerExtras();
  window.scrollTo({ top: 0 });
}

function initTabs() {
  for (const t of TABS) $(`tab-${t}`).addEventListener('click', () => showTab(t));
  $('tablist').addEventListener('keydown', (e) => {
    const i = TABS.indexOf(S.tab);
    const next = e.key === 'ArrowRight' ? TABS[(i + 1) % TABS.length] : e.key === 'ArrowLeft' ? TABS[(i + TABS.length - 1) % TABS.length]
      : e.key === 'Home' ? TABS[0] : e.key === 'End' ? TABS[TABS.length - 1] : null;
    if (next) { e.preventDefault(); showTab(next, { focus: true }); }
  });
  document.querySelectorAll<HTMLElement>('[data-goto]').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.goto as Tab)));
  const fromHash = () => { const t = location.hash.slice(1) as Tab; if (TABS.includes(t) && t !== S.tab) showTab(t, { history: false }); };
  window.addEventListener('hashchange', fromHash);
  const initial = location.hash.slice(1) as Tab;
  showTab(TABS.includes(initial) ? initial : 'home', { history: false });
}

// ---------- step indicator ----------
const STEPS = ['Select application', 'Review checklist', 'Upload documents', 'Scan', 'Extract text', 'Verify information', 'Prepare draft'];
function currentStep(): number {
  if (!S.current) return 1;
  const app = S.apps[S.current];
  if (S.target?.formId === S.current) {
    if (!api.hasImage()) return 3;
    if (!api.hasFreshResult()) return 4;
    return 5;
  }
  if (!app.docs.length) return 2;
  if (![...app.review.values()].some((r) => r.confirmed)) return 6;
  return 7;
}
function renderSteps(el: HTMLElement) {
  const cur = currentStep();
  const done = (i: number) => i < cur || (i === 7 && !!S.current && S.apps[S.current].showDraft);
  clear(el).append(...STEPS.map((s, i) => h('li', {
    'data-state': done(i + 1) ? 'done' : i + 1 === cur ? 'current' : 'todo',
    'aria-current': i + 1 === cur ? 'step' : undefined,
  }, h('span', { class: 'n', text: i + 1 }), h('span', { text: s }))));
}

// ---------- scanner extras: intake banner + OCR panel ----------
function renderScannerExtras() {
  const banner = $('intake-target');
  if (S.target) {
    const f = FORMS[S.target.formId];
    banner.hidden = false;
    clear(banner).append(
      h('div', {},
        h('strong', { text: `Form ${f.code} · ${DOC_TYPE_LABELS[S.target.docType]} · ${PERSON_LABELS[S.target.person]}` }),
        h('span', { class: 'meta', text: ` Step ${currentStep()} of 7: ${STEPS[currentStep() - 1]}` }),
        h('p', { text: 'Add a photo, check the corners, press "Scan document", then "Extract text" below and add the result to the application.' })),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn ghost', text: `Back to Form ${f.code}`, onclick: () => { S.current = S.target!.formId; showTab('apps'); } }),
        h('button', { type: 'button', class: 'btn ghost', text: 'Stop adding for this form', onclick: () => { S.target = null; renderScannerExtras(); } })),
    );
  } else banner.hidden = true;
  renderOcr();
}

function renderOcr() {
  const o = S.ocr;
  const fresh = api.hasFreshResult();
  const btn = $<HTMLButtonElement>('btn-ocr');
  const langSel = $<HTMLSelectElement>('ocr-lang');
  btn.disabled = !fresh || o.status === 'running' || api.isBusy();
  btn.textContent = o.status === 'done' || o.status === 'error' ? 'Extract text again' : 'Extract text';
  langSel.disabled = o.status === 'running';
  langSel.value = o.lang;

  const status = $('ocr-status');
  status.dataset.tone = o.status === 'error' ? 'error' : o.status === 'done' ? 'success' : 'info';
  status.dataset.busy = String(o.status === 'running');
  const st = $('ocr-status-text');
  if (o.status === 'running') st.textContent = `${o.stage || 'Working'}…${o.fraction !== null && o.fraction > 0 && o.fraction < 1 ? ` ${Math.round(o.fraction * 100)}%` : ''}`;
  else if (o.status === 'error') st.textContent = `Text extraction failed: ${o.error} Press "Extract text again" to retry. The scanned image is unchanged.`;
  else if (o.status === 'done' && o.result) {
    const n = Object.keys(o.fields ?? {}).length;
    st.textContent = `Recognized ${o.result.words.length} words in ${(o.result.ms / 1000).toFixed(1)} s (mean OCR confidence ${o.result.confidence}%). ${n} candidate field${n === 1 ? '' : 's'} found.`;
  } else if (!api.hasImage()) st.textContent = 'Add a document photo above first.';
  else if (!fresh) st.textContent = 'Press "Scan document" first. OCR reads the straightened scan, not the original photo.';
  else st.textContent = 'Ready. The first run loads the OCR engine and language data from this site (a few MB), then everything runs on this device.';

  const out = $('ocr-output');
  out.hidden = !(o.status === 'done' && o.result);
  if (out.hidden) return;
  $<HTMLTextAreaElement>('ocr-text').value = o.result!.text;
  const dl = clear($('ocr-fields'));
  const entries = Object.entries(o.fields ?? {}) as [FieldKey, NonNullable<ExtractedFields[FieldKey]>][];
  if (!entries.length) dl.append(h('p', { class: 'empty', text: 'No labelled fields were recognized. You can still add the document and type the values in the review step.' }));
  for (const [k, v] of entries) dl.append(h('dt', { text: FIELD_LABELS[k] }), h('dd', {}, v.value, h('span', { class: `conf ${v.confidence < 70 ? 'low' : ''}`, text: ` ${v.confidence}%` })));
  renderAttach();
}

function renderAttach() {
  const box = clear($('ocr-attach'));
  const a = S.attach;
  const form = FORMS[a.formId];
  const people = form.people.map((p) => p.id);
  if (!people.includes(a.person)) a.person = people[0];
  const docTypes = form.checklist.filter((c) => c.people.includes(a.person)).map((c) => c.docType);
  if (!docTypes.includes(a.docType)) a.docType = docTypes[0];
  const sel = (label: string, value: string, options: [string, string][], on: (v: string) => void, id: string) =>
    h('label', { class: 'field' }, h('span', { text: label }),
      h('select', { id, onchange: (e: Event) => { on((e.target as HTMLSelectElement).value); renderAttach(); } },
        ...options.map(([v, t]) => h('option', { value: v, selected: v === value, text: t }))));
  box.append(
    h('h4', { text: 'Use this text in an application' }),
    h('div', { class: 'attach-row' },
      sel('Application', a.formId, (Object.keys(FORMS) as FormId[]).map((id) => [id, `Form ${FORMS[id].code}`]), (v) => { a.formId = v as FormId; }, 'attach-form'),
      sel('Whose document', a.person, form.people.map((p) => [p.id, p.label]), (v) => { a.person = v as PersonId; }, 'attach-person'),
      sel('Document type', a.docType, docTypes.map((d) => [d, DOC_TYPE_LABELS[d]]), (v) => { a.docType = v as DocTypeId; }, 'attach-doctype'),
      h('button', { type: 'button', id: 'btn-attach', class: 'btn primary', text: 'Add to application', onclick: attachOcr })),
    h('p', { class: 'hint', text: 'Adding copies the recognized text and candidate fields into the application for review. Nothing is accepted until you confirm it.' }),
  );
}

async function runOcr() {
  if (!api.hasFreshResult() || S.ocr.status === 'running') return;
  const o = S.ocr;
  const imageId = api.imageId();
  o.status = 'running'; o.stage = 'Starting'; o.fraction = null; o.error = ''; o.imageId = imageId;
  o.lang = $<HTMLSelectElement>('ocr-lang').value as OcrLang;
  engine.onProgress = (stage, fraction) => { if (o.status === 'running') { o.stage = stage; o.fraction = fraction; renderOcr(); } };
  renderOcr();
  try {
    const r = await engine.recognize(api.resultCanvas, o.lang);
    if (api.imageId() !== imageId) return; // a different photo was loaded meanwhile
    o.result = r; o.fields = extractFields(r.words); o.status = 'done';
  } catch (e) {
    if (api.imageId() !== imageId) return;
    o.status = 'error'; o.error = e instanceof Error ? e.message.replace(/\.?$/, '.') : 'Unknown error.';
    console.warn('[pathfinder] OCR failed'); // no document content in logs
  } finally {
    renderOcr(); if (S.tab === 'apps') renderApps();
  }
}

function attachOcr() {
  const o = S.ocr;
  if (o.status !== 'done' || !o.result) return;
  const { formId, person, docType } = S.attach;
  const doc: DocRecord = {
    id: S.nextDocId++, formId, person, docType, fileName: api.imageName() ?? 'scan',
    text: o.result.text, fields: o.fields ?? {}, confidence: o.result.confidence, lang: o.result.lang,
  };
  const app = S.apps[formId];
  app.docs.push(doc);
  for (const df of FORMS[formId].fields) {
    if (df.person !== person) continue;
    const ex = doc.fields[df.field]; if (!ex) continue;
    const key = reviewKey(person, df.field);
    const cur = app.review.get(key);
    if (!cur || (!cur.value && !cur.confirmed)) app.review.set(key, { value: ex.value, source: doc.id, edited: false, confirmed: false });
  }
  S.lastAdded = { formId, docId: doc.id };
  S.target = null; S.current = formId;
  showTab('apps');
  document.getElementById('review')?.scrollIntoView({ block: 'start' });
}

// ---------- applications ----------
async function checkPdf(form: FormDef) {
  if (S.pdf[form.id] !== 'unknown') return;
  S.pdf[form.id] = 'checking';
  let status: PdfStatus = 'missing';
  try {
    const res = await fetch(`${import.meta.env.BASE_URL}${form.pdf.path}`, { cache: 'no-cache' });
    if (res.ok) {
      const buf = await res.arrayBuffer();
      const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(5, buf.byteLength)));
      if (head !== '%PDF-') status = 'invalid'; // e.g. a dev server answering a missing file with index.html
      else if (crypto.subtle) {
        const hash = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((b) => b.toString(16).padStart(2, '0')).join('');
        status = hash === form.pdf.sha256 ? 'ok' : 'different';
      } else status = 'ok';
    }
  } catch { status = 'missing'; }
  S.pdf[form.id] = status;
  if (S.tab === 'apps') renderApps();
}

function pdfPanel(form: FormDef) {
  const st = S.pdf[form.id];
  const href = `${import.meta.env.BASE_URL}${form.pdf.path}`;
  if (st === 'unknown' || st === 'checking') return h('div', { class: 'pdf-status', 'data-state': 'checking', text: 'Checking for the official blank PDF…' });
  if (st === 'missing' || st === 'invalid') return h('div', { class: 'pdf-status', 'data-state': 'missing' },
    h('strong', { text: 'Form PDF not yet installed. ' }),
    st === 'invalid' ? `A file exists at ${form.pdf.path} but it is not a valid PDF, so it is not offered.` : `The official blank Form ${form.code} PDF has not been added to this build.`,
    ' The checklist, scanning, OCR, review and draft below still work.');
  return h('div', { class: 'pdf-status', 'data-state': st },
    h('div', {},
      h('strong', { text: `Official blank Form ${form.code} PDF installed` }),
      h('span', { class: 'meta', text: ` · edition ${form.pdf.edition} · ${form.pdf.pages} pages` }),
      h('p', { text: st === 'ok'
        ? 'Unmodified copy as supplied (SHA-256 checked in your browser). Pathfinder Vision does not fill or change this PDF; the draft below lists where each confirmed value goes.'
        : 'Warning: this file differs from the copy recorded for this build. Check it before relying on it.' })),
    h('a', { class: 'btn ghost', href, target: '_blank', rel: 'noopener', text: 'Open blank PDF' }));
}

function chooseForm(id: FormId) {
  S.current = id; S.lastAdded = null;
  if (S.attach.formId !== id) S.attach = { formId: id, person: FORMS[id].people[0].id, docType: FORMS[id].checklist[0].docType };
  renderApps(); window.scrollTo({ top: 0 });
}

function renderApps() {
  renderSteps($('steps'));
  const select = $('app-select'); const detail = $('app-detail');
  select.hidden = !!S.current; detail.hidden = !S.current;
  if (!S.current) {
    clear(select).append(...(Object.values(FORMS)).map((f) => {
      const app = S.apps[f.id];
      return h('button', { type: 'button', class: 'card app-card', 'data-form': f.id, onclick: () => chooseForm(f.id) },
        h('span', { class: 'code', text: `Form ${f.code}` }),
        h('span', { class: 'title', text: f.title }),
        h('span', { class: 'desc', text: f.description }),
        h('span', { class: 'meta', text: app.docs.length ? `${app.docs.length} document${app.docs.length > 1 ? 's' : ''} added in this session` : 'Not started' }));
    }));
    return;
  }
  const form = FORMS[S.current]; const app = S.apps[S.current];
  void checkPdf(form);
  clear(detail).append(
    h('section', { class: 'card app-head' },
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn ghost', id: 'btn-back', text: '← All applications', onclick: () => { S.current = null; renderApps(); } }),
        h('button', { type: 'button', class: 'btn ghost danger', id: 'btn-clear-app', text: 'Clear application data', disabled: !app.docs.length && !app.review.size, onclick: () => clearApp(form.id) })),
      h('h2', {}, h('span', { class: 'code', text: `Form ${form.code}` }), ` ${form.title}`),
      h('p', { text: form.description }),
      pdfPanel(form)),
    h('div', { class: 'app-grid' }, checklistCard(form, app), uploadCard(form)),
    documentsCard(form, app),
    reviewCard(form, app),
    draftCard(form, app),
  );
}

function checklistCard(form: FormDef, app: AppState) {
  return h('section', { class: 'card', id: 'checklist' },
    h('h3', { text: 'Example supporting documents' }),
    h('ul', { class: 'checklist' }, ...form.checklist.map((c) => {
      const n = app.docs.filter((d) => d.docType === c.docType).length;
      return h('li', { 'data-done': n > 0 },
        h('span', { class: 'tick', 'aria-hidden': 'true', text: n ? '✓' : '' }),
        h('div', {}, h('strong', { text: c.label }), h('p', { text: c.note }),
          n ? h('span', { class: 'meta', text: `${n} added` }) : null));
    })),
    h('p', { class: 'hint', text: `Illustrative examples only, not a complete filing checklist. Actual requirements depend on the case; check the current Form ${form.code} instructions. Adding documents here does not establish eligibility or complete a filing.` }));
}

function uploadCard(form: FormDef) {
  const a = S.attach.formId === form.id ? S.attach : (S.attach = { formId: form.id, person: form.people[0].id, docType: form.checklist[0].docType });
  const docTypes = form.checklist.filter((c) => c.people.includes(a.person));
  if (!docTypes.some((d) => d.docType === a.docType)) a.docType = docTypes[0].docType;
  const setTarget = () => { S.target = { formId: form.id, person: a.person, docType: a.docType }; };
  const input = h('input', {
    type: 'file', accept: 'image/jpeg,image/png', id: 'app-file', class: 'visually-hidden',
    onchange: (e: Event) => {
      const el = e.target as HTMLInputElement; const f = el.files?.[0]; el.value = '';
      if (!f) return;
      if (api.isBusy()) { alert('The scanner is busy. Wait for it to finish, then try again.'); return; }
      setTarget(); showTab('scanner'); void api.loadBlob(f, f.name);
    },
  });
  return h('section', { class: 'card', id: 'doc-upload' },
    h('h3', { text: 'Add a supporting document' }),
    h('div', { class: 'attach-row' },
      h('label', { class: 'field' }, h('span', { text: 'Whose document' }),
        h('select', { id: 'upload-person', onchange: (e: Event) => { a.person = (e.target as HTMLSelectElement).value as PersonId; renderApps(); } },
          ...form.people.map((p) => h('option', { value: p.id, selected: p.id === a.person, text: p.label })))),
      h('label', { class: 'field' }, h('span', { text: 'Document type' }),
        h('select', { id: 'upload-doctype', onchange: (e: Event) => { a.docType = (e.target as HTMLSelectElement).value as DocTypeId; } },
          ...docTypes.map((d) => h('option', { value: d.docType, selected: d.docType === a.docType, text: DOC_TYPE_LABELS[d.docType] }))))),
    h('div', { class: 'row-actions' },
      h('label', { class: 'btn primary', for: 'app-file' }, 'Choose a photo (JPEG or PNG)', input),
      h('button', { type: 'button', class: 'btn ghost', id: 'btn-use-test', text: 'Use a synthetic test document', onclick: () => { setTarget(); showTab('tests'); } })),
    h('p', { class: 'hint', text: 'The photo opens in the Document Scanner. It stays on this device; nothing is uploaded.' }));
}

function documentsCard(form: FormDef, app: AppState) {
  return h('section', { class: 'card', id: 'doc-list' },
    h('h3', { text: 'Documents added' }),
    app.docs.length ? h('ul', { class: 'docs' }, ...app.docs.map((d) => {
      const n = Object.keys(d.fields).length;
      return h('li', { 'data-new': S.lastAdded?.docId === d.id },
        h('div', {},
          h('strong', { text: `${DOC_TYPE_LABELS[d.docType]} · ${PERSON_LABELS[d.person]}` }),
          h('span', { class: 'meta', text: ` ${d.fileName} · ${n} field${n === 1 ? '' : 's'} found · OCR ${d.lang === 'eng' ? 'English' : 'English + Spanish'}, confidence ${d.confidence}%` }),
          h('details', {}, h('summary', { text: 'Recognized text' }), h('pre', { text: d.text || '(no text recognized)' }))),
        h('button', { type: 'button', class: 'btn ghost small', text: 'Remove', onclick: () => removeDoc(form.id, d.id) }));
    })) : h('p', { class: 'empty', text: 'No documents yet. Choose a document type above, add a photo, scan it, and extract its text.' }));
}

type Issue = { level: Comparison['level']; reason: string; values: { doc: DocRecord; value: string }[] };
/** Compares every document's value for one person's field. Never picks a winner. */
function consistency(app: AppState, person: PersonId, field: FieldKey): Issue | null {
  const vals = app.docs.filter((d) => d.person === person && d.fields[field]).map((doc) => ({ doc, value: doc.fields[field]!.value }));
  if (vals.length < 2) return null;
  const rank = { same: 0, minor: 1, review: 2, conflict: 3 } as const;
  let worst: Comparison = { level: 'same' };
  for (let i = 0; i < vals.length; i++) for (let j = i + 1; j < vals.length; j++) {
    const c = compareValues(field, vals[i].value, vals[j].value);
    if (rank[c.level] > rank[worst.level]) worst = c;
  }
  // Differences only in accents, letter case, punctuation or date format are normal across documents: not flagged.
  return worst.level === 'same' || worst.level === 'minor' ? null : { level: worst.level, reason: 'reason' in worst ? worst.reason : '', values: vals };
}

function dateHint(value: string): string {
  const p = parseDate(value);
  if (!value.trim()) return '';
  if (!p) return 'Not recognized as a date. Check the format.';
  if ('iso' in p) return `Reads as ${formatIsoDate(p.iso)} (${toUscisDate(p.iso)} on the form).`;
  return `Ambiguous: ${formatIsoDate(p.ambiguous[0])} or ${formatIsoDate(p.ambiguous[1])}. Correct it to the intended date.`;
}

function reviewCard(form: FormDef, app: AppState) {
  const section = h('section', { class: 'card', id: 'review' },
    h('h3', { text: 'Verify information' }),
    h('p', { class: 'hint', text: 'OCR can misread text. Check every value against the document, correct it if needed, then confirm it. Only confirmed values go into the draft.' }));
  for (const person of form.people) {
    const rows = form.fields.filter((f) => f.person === person.id);
    const table = h('table', { class: 'review' },
      h('thead', {}, h('tr', {}, h('th', { text: 'Field' }), h('th', { text: 'Value' }), h('th', { text: 'Source' }), h('th', { text: 'Status' }), h('th', {}))));
    const tbody = h('tbody');
    for (const df of rows) tbody.append(reviewRow(form, app, person.id, df.field));
    table.append(tbody);
    section.append(h('h4', { text: person.label }), h('div', { class: 'table-wrap' }, table));
  }
  return section;
}

function reviewRow(form: FormDef, app: AppState, person: PersonId, field: FieldKey): HTMLTableRowElement {
  const key = reviewKey(person, field);
  const entry = app.review.get(key);
  const src = entry?.source != null ? app.docs.find((d) => d.id === entry.source) : undefined;
  const issue = consistency(app, person, field);
  const statusCell = h('td', { class: 'status-cell' });
  const hint = h('div', { class: 'field-hint' });
  const confirmBtn = h('button', { type: 'button', class: 'btn small', 'data-confirm': key });
  const paint = () => {
    const e = app.review.get(key);
    const value = e?.value ?? '';
    const conf = src && !e?.edited ? src.fields[field]?.confidence : undefined;
    let status: [string, string];
    if (!value) status = ['missing', 'Missing'];
    else if (e?.confirmed) status = ['confirmed', 'Confirmed'];
    else if (conf !== undefined && conf < 70) status = ['low', `Needs review · low OCR confidence (${conf}%)`];
    else status = ['review', conf !== undefined ? `Needs review · OCR ${conf}%` : e?.edited ? 'Edited · needs confirming' : 'Needs review'];
    clear(statusCell).append(h('span', { class: `badge ${status[0]}`, text: status[1] }),
      issue ? h('span', { class: `badge ${issue.level === 'conflict' ? 'conflict' : 'review'}`, text: issue.level === 'conflict' ? 'Documents disagree' : 'Check across documents' }) : '');
    hint.textContent = DATE_FIELDS.has(field) ? dateHint(value) : '';
    confirmBtn.textContent = e?.confirmed ? 'Unconfirm' : 'Confirm';
    confirmBtn.disabled = !value.trim();
  };
  const input = h('input', {
    type: 'text', value: entry?.value ?? '', 'aria-label': `${PERSON_LABELS[person]}: ${FIELD_LABELS[field]}`, 'data-key': key,
    placeholder: 'Not found. Type it if known.', autocomplete: 'off', spellcheck: 'false',
    oninput: (ev: Event) => {
      const v = (ev.target as HTMLInputElement).value;
      const e = app.review.get(key) ?? { value: '', source: null, edited: false, confirmed: false };
      app.review.set(key, { ...e, value: v, edited: true, confirmed: false });
      paint();
    },
    onchange: () => { renderSteps($('steps')); if (app.showDraft) refreshDraft(form, app); },
  });
  confirmBtn.addEventListener('click', () => {
    const e = app.review.get(key); if (!e || !e.value.trim()) return;
    e.confirmed = !e.confirmed; e.value = e.value.trim();
    renderApps();
    (document.querySelector(`[data-confirm="${CSS.escape(key)}"]`) as HTMLElement | null)?.focus();
  });
  const issueBox = issue ? h('div', { class: `issue ${issue.level}` },
    h('p', { text: `${issue.reason} The app does not choose between documents; pick or type the correct value.` }),
    h('ul', {}, ...issue.values.map((v) => h('li', {},
      h('span', { text: `${DOC_TYPE_LABELS[v.doc.docType]} (${v.doc.fileName}): ` }), h('strong', { text: v.value }), ' ',
      h('button', { type: 'button', class: 'btn small ghost', text: 'Use this', onclick: () => {
        app.review.set(key, { value: v.value, source: v.doc.id, edited: false, confirmed: false }); renderApps();
      } }))))) : null;
  paint();
  return h('tr', { 'data-field': field },
    h('th', { scope: 'row', text: FIELD_LABELS[field] }),
    h('td', {}, input, hint, issueBox),
    h('td', { class: 'src', text: entry?.edited ? 'Typed or corrected by you' : src ? `${DOC_TYPE_LABELS[src.docType]} (${src.fileName})` : '—' }),
    statusCell,
    h('td', {}, confirmBtn));
}

function removeDoc(formId: FormId, docId: number) {
  const app = S.apps[formId];
  const doc = app.docs.find((d) => d.id === docId);
  if (!doc || !confirm(`Remove "${doc.fileName}" from Form ${FORMS[formId].code}? Unconfirmed values taken from it will be cleared.`)) return;
  app.docs = app.docs.filter((d) => d.id !== docId);
  for (const [key, e] of app.review) {
    if (e.source !== docId || e.confirmed || e.edited) continue;
    const [person, field] = key.split(':') as [PersonId, FieldKey];
    const other = app.docs.find((d) => d.person === person && d.fields[field]);
    if (other) app.review.set(key, { value: other.fields[field]!.value, source: other.id, edited: false, confirmed: false });
    else app.review.delete(key);
  }
  renderApps();
}

function clearApp(formId: FormId) {
  if (!confirm(`Clear all documents, extracted text and reviewed values for Form ${FORMS[formId].code}? This cannot be undone.`)) return;
  S.apps[formId] = newApp();
  if (S.target?.formId === formId) S.target = null;
  renderApps();
}

// ---------- draft ----------
type DraftData = {
  form: FormDef; generated: string;
  people: { label: string; rows: { label: string; value: string; formValue: string; item: string; source: string }[] }[];
  pending: string[]; warnings: string[]; docs: string[];
};

function buildDraft(form: FormDef, app: AppState): DraftData {
  const pending: string[] = []; const warnings: string[] = [];
  const people = form.people.map((p) => {
    const rows: DraftData['people'][number]['rows'] = [];
    for (const df of form.fields.filter((f) => f.person === p.id)) {
      const e = app.review.get(reviewKey(p.id, df.field));
      const issue = consistency(app, p.id, df.field);
      if (issue) warnings.push(`${p.label}, ${FIELD_LABELS[df.field]}: documents differ (${issue.values.map((v) => `"${v.value}"`).join(' vs. ')}). ${issue.reason}`);
      if (!e?.confirmed || !e.value) { pending.push(`${p.label}: ${FIELD_LABELS[df.field]}${e?.value ? ' (not yet confirmed)' : ' (missing)'}`); continue; }
      const d = DATE_FIELDS.has(df.field) ? parseDate(e.value) : null;
      if (DATE_FIELDS.has(df.field) && !(d && 'iso' in d)) warnings.push(`${p.label}, ${FIELD_LABELS[df.field]}: "${e.value}" could not be read as one unambiguous date.`);
      const src = e.edited ? 'Entered or corrected by the user' : app.docs.find((x) => x.id === e.source);
      rows.push({
        label: FIELD_LABELS[df.field], value: e.value,
        formValue: d && 'iso' in d ? toUscisDate(d.iso) : e.value,
        item: df.item,
        source: typeof src === 'string' ? src : src ? `${DOC_TYPE_LABELS[src.docType]} (${src.fileName})` : '—',
      });
    }
    return { label: p.label, rows };
  });
  return {
    form, generated: new Date().toLocaleString(), people, pending, warnings,
    docs: app.docs.map((d) => `${DOC_TYPE_LABELS[d.docType]} · ${PERSON_LABELS[d.person]} · ${d.fileName} · OCR confidence ${d.confidence}%`),
  };
}

const DRAFT_NOTICE = 'Not an official USCIS form, and nothing has been filed or submitted. Prepared with Pathfinder Vision, a prototype; not legal advice. ' +
  'Values were read by OCR and confirmed by the user; they have not been verified against any official record. Transfer them to the official form yourself and check them against the current form instructions.';

function draftCard(form: FormDef, app: AppState) {
  const confirmed = [...app.review.values()].filter((r) => r.confirmed).length;
  const section = h('section', { class: 'card', id: 'draft-card' },
    h('h3', { text: 'Application Information Draft' }),
    h('p', { class: 'hint', text: 'A printable summary of the confirmed values and where each one belongs on the official form. It does not fill or alter the official PDF.' }),
    h('div', { class: 'row-actions' },
      h('button', { type: 'button', class: 'btn primary', id: 'btn-draft', text: app.showDraft ? 'Update draft' : 'Prepare draft', onclick: () => { app.showDraft = true; renderApps(); $('draft').scrollIntoView({ block: 'start' }); } }),
      app.showDraft ? h('button', { type: 'button', class: 'btn ghost', id: 'btn-print', text: 'Print or save as PDF', onclick: printDraft }) : null,
      app.showDraft ? h('button', { type: 'button', class: 'btn ghost', id: 'btn-draft-txt', text: 'Download as text', onclick: () => downloadDraft(buildDraft(form, app)) }) : null,
      h('span', { class: 'meta', text: `${confirmed} confirmed value${confirmed === 1 ? '' : 's'}` })),
    h('div', { id: 'draft', hidden: !app.showDraft }));
  if (app.showDraft) renderDraftInto(section.querySelector('#draft')!, buildDraft(form, app));
  return section;
}

function refreshDraft(form: FormDef, app: AppState) {
  const el = document.getElementById('draft'); if (el) renderDraftInto(el, buildDraft(form, app));
}

function renderDraftInto(el: Element, d: DraftData) {
  clear(el).append(
    h('header', {},
      h('p', { class: 'eyebrow', text: 'Application Information Draft · not an official form' }),
      h('h4', { text: `Form ${d.form.code}: ${d.form.title}` }),
      h('p', { class: 'meta', text: `Item references from the official PDF edition ${d.form.pdf.edition}. Prepared ${d.generated}.` })),
    h('p', { class: 'notice', text: DRAFT_NOTICE }),
    ...d.people.map((p) => h('div', {},
      h('h5', { text: p.label }),
      p.rows.length ? h('table', { class: 'draft-table' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Field' }), h('th', { text: 'Confirmed value' }), h('th', { text: 'Official form item' }), h('th', { text: 'Source' }))),
        h('tbody', {}, ...p.rows.map((r) => h('tr', {},
          h('td', { text: r.label }),
          h('td', {}, r.value, r.formValue !== r.value ? h('span', { class: 'meta', text: ` → ${r.formValue}` }) : null),
          h('td', { text: r.item }), h('td', { text: r.source })))))
        : h('p', { class: 'empty', text: 'No confirmed values yet.' }))),
    h('h5', { text: 'Missing or not yet confirmed' }),
    d.pending.length ? h('ul', {}, ...d.pending.map((x) => h('li', { text: x }))) : h('p', { text: 'None.' }),
    h('h5', { text: 'Warnings' }),
    d.warnings.length ? h('ul', { class: 'warn' }, ...d.warnings.map((x) => h('li', { text: x }))) : h('p', { text: 'None.' }),
    h('h5', { text: 'Source documents' }),
    d.docs.length ? h('ul', {}, ...d.docs.map((x) => h('li', { text: x }))) : h('p', { text: 'None.' }),
  );
}

function printDraft() {
  document.body.classList.add('print-draft');
  const done = () => { document.body.classList.remove('print-draft'); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done);
  window.print();
}

function downloadDraft(d: DraftData) {
  const lines = [
    'APPLICATION INFORMATION DRAFT (not an official USCIS form)',
    `Form ${d.form.code}: ${d.form.title}`,
    `Item references from the official PDF edition ${d.form.pdf.edition}. Prepared ${d.generated}.`,
    '', DRAFT_NOTICE, '',
    ...d.people.flatMap((p) => [
      `== ${p.label} ==`,
      ...(p.rows.length ? p.rows.map((r) => `${r.label}: ${r.value}${r.formValue !== r.value ? ` (${r.formValue})` : ''}\n    Form item: ${r.item}\n    Source: ${r.source}`) : ['No confirmed values yet.']),
      '']),
    '== Missing or not yet confirmed ==', ...(d.pending.length ? d.pending.map((x) => `- ${x}`) : ['None.']), '',
    '== Warnings ==', ...(d.warnings.length ? d.warnings.map((x) => `- ${x}`) : ['None.']), '',
    '== Source documents ==', ...(d.docs.length ? d.docs.map((x) => `- ${x}`) : ['None.']), '',
  ];
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/plain;charset=utf-8' }));
  const a = h('a', { href: url, download: `application-information-draft-${d.form.code.toLowerCase()}.txt` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

// ---------- synthetic test documents ----------
const TEST_BASE = `${import.meta.env.BASE_URL}test-documents/`;
async function loadTestPackage() {
  S.tests = 'loading';
  try {
    const res = await fetch(`${TEST_BASE}manifest.json`, { cache: 'no-cache' });
    if (!res.ok) { S.tests = 'missing'; return; }
    let raw: unknown;
    try { raw = await res.json(); } catch { S.tests = 'missing'; return; } // e.g. a dev server answering with index.html
    S.tests = parseManifest(raw) ?? 'invalid';
  } catch { S.tests = 'missing'; }
  finally { if (S.tab === 'tests') renderTests(); }
}

function parseManifest(raw: unknown): TestPackage | null {
  const m = raw as { synthetic?: unknown; notice?: unknown; people?: unknown };
  if (!m || m.synthetic !== true || !Array.isArray(m.people)) return null; // must declare itself synthetic
  const docTypes = Object.keys(DOC_TYPE_LABELS);
  const people: TestPerson[] = [];
  for (const p of m.people as Record<string, unknown>[]) {
    if (typeof p?.id !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.documents)) return null;
    const documents: TestDoc[] = [];
    for (const d of p.documents as Record<string, unknown>[]) {
      if (typeof d?.title !== 'string' || typeof d.file !== 'string' || d.file.includes('..') || /^[a-z]+:|^\//i.test(d.file)) return null;
      documents.push({
        title: d.title, file: d.file,
        docType: typeof d.docType === 'string' && docTypes.includes(d.docType) ? d.docType as DocTypeId : undefined,
        format: /\.(png|jpe?g)$/i.test(d.file) ? 'image' : /\.pdf$/i.test(d.file) ? 'pdf' : 'other',
      });
    }
    people.push({ id: p.id, name: p.name, description: typeof p.description === 'string' ? p.description : undefined, documents });
  }
  return { notice: typeof m.notice === 'string' ? m.notice : 'All people and documents in this package are fictional.', people };
}

function renderTests() {
  if (S.tests === 'idle') void loadTestPackage(); // looked up only when this tab is first opened
  const box = clear($('tests-body'));
  const t = S.tests;
  if (S.target) {
    const f = FORMS[S.target.formId];
    box.append(h('div', { class: 'card target-note' }, `Choosing a document for Form ${f.code} · ${DOC_TYPE_LABELS[S.target.docType]} · ${PERSON_LABELS[S.target.person]}.`));
  }
  if (t === 'idle' || t === 'loading') { box.append(h('p', { class: 'empty', text: 'Looking for the synthetic test-document package…' })); return; }
  if (t === 'missing' || t === 'invalid') {
    box.append(h('section', { class: 'card empty-state' },
      h('h3', { text: t === 'missing' ? 'No synthetic test-document package is installed in this build' : 'The test-document package could not be used' }),
      h('p', { text: t === 'missing'
        ? 'The fictional five-person document set has not been imported yet, so there is nothing to show here. The scanner, OCR and application workflow work with your own JPEG or PNG photos and with the two built-in samples on the Document Scanner tab.'
        : 'test-documents/manifest.json exists but is not in the expected format, or does not declare "synthetic": true. Nothing from it is shown.' }),
      h('p', {}, 'Import location: ', h('code', { text: 'presentation-mvp/public/test-documents/' }), ' with a ', h('code', { text: 'manifest.json' }), ' (format in the project README). Only clearly synthetic, public-safe files belong there: everything in that folder is published with the website.')));
    return;
  }
  const person = t.people.find((p) => p.id === S.testPerson) ?? null;
  box.append(
    h('p', { class: 'notice', text: t.notice }),
    h('div', { class: 'people' }, ...t.people.map((p) => h('button', {
      type: 'button', class: 'card person', 'aria-pressed': String(p.id === S.testPerson), 'data-person': p.id,
      onclick: () => { S.testPerson = p.id; renderTests(); },
    }, h('strong', { text: p.name }), h('span', { class: 'meta', text: `${p.documents.length} document${p.documents.length === 1 ? '' : 's'}${p.description ? ` · ${p.description}` : ''}` })))),
    person ? h('section', { class: 'card' },
      h('h3', { text: `${person.name}: sample documents` }),
      h('ul', { class: 'docs' }, ...person.documents.map((d) => h('li', {},
        h('div', {}, h('strong', { text: d.title }), h('span', { class: 'meta', text: ` ${d.file}${d.docType ? ` · ${DOC_TYPE_LABELS[d.docType]}` : ''}` })),
        d.format === 'image'
          ? h('button', { type: 'button', class: 'btn primary small', 'data-file': d.file, text: 'Load into scanner', onclick: () => loadTestDoc(d) })
          : d.format === 'pdf'
            ? h('a', { class: 'btn ghost small', href: `${TEST_BASE}${d.file}`, target: '_blank', rel: 'noopener', text: 'Open PDF (the scanner needs PNG or JPEG)' })
            : h('span', { class: 'meta', text: 'Not an image the scanner can open' }))))) : h('p', { class: 'empty', text: 'Choose a fictional person to see their sample documents.' }),
  );
}

async function loadTestDoc(d: TestDoc) {
  if (api.isBusy()) { alert('The scanner is busy. Wait for it to finish, then try again.'); return; }
  try {
    const res = await fetch(`${TEST_BASE}${d.file}`);
    if (!res.ok) throw new Error(String(res.status));
    const blob = await res.blob();
    if (d.docType && !S.target) {
      const formId = S.attach.formId;
      if (FORMS[formId].checklist.some((c) => c.docType === d.docType)) S.attach.docType = d.docType;
    }
    showTab('scanner');
    await api.loadBlob(blob, d.file.split('/').pop()!);
  } catch {
    alert(`The test document "${d.title}" could not be loaded.`);
  }
}

// ---------- public ----------
export function initIntake(scanner: ScannerApi) {
  api = scanner;
  $('btn-ocr').addEventListener('click', () => void runOcr());
  $<HTMLSelectElement>('ocr-lang').addEventListener('change', (e) => { S.ocr.lang = (e.target as HTMLSelectElement).value as OcrLang; });
  window.addEventListener('beforeunload', (e) => { if (hasAppData()) { e.preventDefault(); e.returnValue = ''; } });
  initTabs();
  return {
    /** Called whenever the scanner's state changes. */
    scannerChanged() {
      if (S.ocr.imageId !== api.imageId() && S.ocr.status !== 'idle' && S.ocr.status !== 'running') {
        S.ocr = { ...S.ocr, status: 'idle', result: null, fields: null, error: '', imageId: -1 }; // new photo: old text no longer applies
      }
      if (S.target && S.target !== appliedTarget) { S.attach = { ...S.target }; appliedTarget = S.target; }
      renderScannerExtras();
    },
    /** Scanner reset: drop the recognized text too (it may contain personal data). */
    scannerReset() {
      S.ocr = { ...S.ocr, status: 'idle', result: null, fields: null, error: '', imageId: -1 };
      renderScannerExtras();
    },
  };
}
