// Field extraction from OCR output, and value comparison for cross-document checks.
// Pure functions with no DOM, so they run in Node unit tests (tests/extract.test.mjs).
//
// The approach is label-driven: find known field labels (English and Spanish) in the OCR words, then take the value
// written after the label on the same line, in the next cell to the right, or directly below it in the same column.
// Nothing is guessed: a field whose label is not found, or whose value is empty, is reported as missing.
// Plain type aliases and objects only (Node's type stripping does not support enums).

export type FieldKey =
  | 'fullName' | 'givenNames' | 'surnames' | 'dateOfBirth' | 'placeOfBirth' | 'countryOfBirth'
  | 'fatherName' | 'motherName' | 'marriageDate' | 'spouseName';

export const FIELD_KEYS: FieldKey[] = [
  'fullName', 'givenNames', 'surnames', 'dateOfBirth', 'placeOfBirth', 'countryOfBirth',
  'fatherName', 'motherName', 'marriageDate', 'spouseName',
];

export const FIELD_LABELS: Record<FieldKey, string> = {
  fullName: 'Full name',
  givenNames: 'Given name(s)',
  surnames: 'Surname(s) / family name',
  dateOfBirth: 'Date of birth',
  placeOfBirth: 'Place of birth (city or town)',
  countryOfBirth: 'Country of birth',
  fatherName: "Father's name",
  motherName: "Mother's name",
  marriageDate: 'Date of marriage',
  spouseName: "Spouse's name",
};

export const DATE_FIELDS: ReadonlySet<FieldKey> = new Set<FieldKey>(['dateOfBirth', 'marriageDate']);

/** One recognized word with its bounding box in image pixels and Tesseract's confidence (0–100). */
export type OcrWord = { text: string; x0: number; y0: number; x1: number; y1: number; conf: number };

export type Extracted = {
  value: string;
  /** Mean OCR confidence (0–100) of the words in the value. */
  confidence: number;
  /** The label text as it appeared in the document, for the review screen. */
  label: string;
};
export type ExtractedFields = Partial<Record<FieldKey, Extracted>>;

type InternalKey = FieldKey | 'surname1' | 'surname2';

// Labels are written in normalized form: lower case, no accents, punctuation replaced by spaces.
// Single-word labels only count at the start of a text cell, to avoid matching words inside sentences.
const LABELS: [InternalKey, string[]][] = [
  ['fullName', ['full name', 'name of child', 'child s name', 'childs name', 'name of registrant', 'registrant s name',
    'nombre completo', 'nombre del registrado', 'nombre de la persona registrada', 'registrado', 'name', 'nombre']],
  ['givenNames', ['given names', 'given name s', 'given name', 'first names', 'first name', 'forenames', 'nombres',
    'nombre s', 'prenoms']],
  ['surnames', ['family names', 'family name', 'surnames', 'surname', 'last names', 'last name', 'apellidos',
    'apellido s', 'apellido']],
  ['surname1', ['primer apellido', 'apellido paterno', 'first surname', 'paternal surname']],
  ['surname2', ['segundo apellido', 'apellido materno', 'second surname', 'maternal surname']],
  ['dateOfBirth', ['date of birth', 'birth date', 'birthdate', 'dob', 'fecha de nacimiento', 'fecha nacimiento']],
  ['placeOfBirth', ['place of birth', 'city of birth', 'birthplace', 'lugar de nacimiento', 'municipio de nacimiento']],
  ['countryOfBirth', ['country of birth', 'pais de nacimiento']],
  ['fatherName', ['father s name', 'father name', 'name of father', 'father', 'nombre del padre', 'padre']],
  ['motherName', ['mother s maiden name', 'mother s name', 'mother name', 'name of mother', 'mother',
    'nombre de la madre', 'madre']],
  ['marriageDate', ['date of marriage', 'marriage date', 'fecha de matrimonio', 'fecha del matrimonio',
    'fecha de celebracion']],
  ['spouseName', ['spouse s name', 'spouse name', 'name of spouse', 'spouse', 'nombre del conyuge', 'conyuge',
    'husband', 'wife', 'esposo', 'esposa']],
];

type LabelDef = { key: InternalKey; tokens: string[]; startOnly: boolean };
const LABEL_DEFS: LabelDef[] = LABELS.flatMap(([key, list]) =>
  list.map((l) => ({ key, tokens: l.split(' '), startOnly: !l.includes(' ') })),
).sort((a, b) => b.tokens.length - a.tokens.length); // longest first: "date of birth" before "name"

export function normalizeText(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

// ---------- layout: words → rows → cells ----------
type Tok = { t: string; w: number }; // normalized token and index of its word in the cell
type Cell = { words: OcrWord[]; toks: Tok[]; x0: number; x1: number; y0: number; y1: number };
type Row = { cells: Cell[]; yc: number };

function median(a: number[]): number {
  if (!a.length) return 0;
  const s = [...a].sort((x, y) => x - y); const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

function makeCell(words: OcrWord[]): Cell {
  const toks: Tok[] = [];
  words.forEach((wd, i) => normalizeText(wd.text).split(' ').filter(Boolean).forEach((t) => toks.push({ t, w: i })));
  return {
    words, toks,
    x0: Math.min(...words.map((w) => w.x0)), x1: Math.max(...words.map((w) => w.x1)),
    y0: Math.min(...words.map((w) => w.y0)), y1: Math.max(...words.map((w) => w.y1)),
  };
}

function buildRows(words: OcrWord[]): { rows: Row[]; h: number } {
  const ws = words.filter((w) => w.text.trim() && w.x1 > w.x0 && w.y1 > w.y0);
  const h = median(ws.map((w) => w.y1 - w.y0)) || 1;
  const sorted = [...ws].sort((a, b) => (a.y0 + a.y1) - (b.y0 + b.y1));
  const groups: { ws: OcrWord[]; yc: number }[] = [];
  for (const w of sorted) {
    const yc = (w.y0 + w.y1) / 2;
    const g = groups.find((r) => Math.abs(r.yc - yc) < 0.55 * h);
    if (g) { g.ws.push(w); g.yc = g.ws.reduce((s, x) => s + (x.y0 + x.y1) / 2, 0) / g.ws.length; }
    else groups.push({ ws: [w], yc });
  }
  const rows: Row[] = groups.sort((a, b) => a.yc - b.yc).map((g) => {
    const line = g.ws.sort((a, b) => a.x0 - b.x0);
    const cells: Cell[] = []; let cur: OcrWord[] = [];
    for (const w of line) {
      // A wide horizontal gap separates columns (for example "FAMILY NAME      GIVEN NAME").
      if (cur.length && w.x0 - cur[cur.length - 1].x1 > 2.2 * h) { cells.push(makeCell(cur)); cur = []; }
      cur.push(w);
    }
    if (cur.length) cells.push(makeCell(cur));
    return { cells, yc: g.yc };
  });
  return { rows, h };
}

/** Label matches in a cell: [token start, token end (exclusive), label]. */
function findLabels(cell: Cell): { s: number; e: number; def: LabelDef }[] {
  const out: { s: number; e: number; def: LabelDef }[] = [];
  let i = 0;
  while (i < cell.toks.length) {
    const def = LABEL_DEFS.find((d) => (!d.startOnly || i === 0) && d.tokens.every((t, k) => cell.toks[i + k]?.t === t));
    if (!def) { i++; continue; }
    let e = i + def.tokens.length;
    // Bilingual labels such as "Surnames / Apellidos": swallow a following label for the same field.
    for (;;) {
      const again = LABEL_DEFS.find((d) => d.key === def.key && d.tokens.every((t, k) => cell.toks[e + k]?.t === t));
      if (!again) break;
      e += again.tokens.length;
    }
    out.push({ s: i, e, def });
    i = e;
  }
  return out;
}

const startsWithLabel = (cell: Cell) => findLabels(cell)[0]?.s === 0;

function wordsFromTokens(cell: Cell, s: number, e: number): OcrWord[] {
  if (s >= e) return [];
  const first = cell.toks[s].w, last = cell.toks[e - 1].w;
  return cell.words.slice(first, last + 1);
}

function cleanValue(words: OcrWord[]): { value: string; confidence: number } | null {
  if (!words.length) return null;
  const value = words.map((w) => w.text).join(' ')
    .replace(/^[\s:;|\-–—_.,=>]+/, '').replace(/[\s:;|\-–—_,=]+$/, '').replace(/\s+/g, ' ').trim();
  if ((value.match(/[\p{L}\p{N}]/gu) ?? []).length < 2) return null;
  return { value: value.slice(0, 120), confidence: Math.round(words.reduce((s, w) => s + w.conf, 0) / words.length) };
}

function plausible(key: InternalKey, value: string): boolean {
  const digits = (value.match(/\d/g) ?? []).length;
  if (key === 'dateOfBirth' || key === 'marriageDate') return digits >= 1;
  if (key === 'placeOfBirth' || key === 'countryOfBirth') return digits <= 2;
  return digits === 0; // names
}

/**
 * Extracts candidate field values from OCR words. Each result is only a candidate for human review.
 * The first plausible occurrence of each field wins; later occurrences are ignored.
 */
export function extractFields(words: OcrWord[]): ExtractedFields {
  const { rows, h } = buildRows(words);
  const found: Partial<Record<InternalKey, Extracted>> = {};

  rows.forEach((row, ri) => {
    row.cells.forEach((cell, ci) => {
      const labels = findLabels(cell);
      labels.forEach((lab, li) => {
        const key = lab.def.key;
        if (found[key]) return;
        const labelText = wordsFromTokens(cell, lab.s, lab.e).map((w) => w.text).join(' ').replace(/[:\s]+$/, '');
        const accept = (words: OcrWord[]) => {
          const v = cleanValue(words);
          if (!v || !plausible(key, v.value)) return false;
          found[key] = { ...v, label: labelText };
          return true;
        };
        // 1. Same cell, after the label and before the next label.
        const end = labels[li + 1]?.s ?? cell.toks.length;
        if (accept(wordsFromTokens(cell, lab.e, end))) return;
        if (lab.e < end) return; // there was text after the label, but it was not a usable value
        if (li !== labels.length - 1) return;
        // 2. Next cell to the right on the same row, if it is not itself a label.
        const right = row.cells[ci + 1];
        if (right && !startsWithLabel(right)) {
          const rl = findLabels(right);
          if (accept(wordsFromTokens(right, 0, rl[0]?.s ?? right.toks.length))) return;
        }
        // 3. Directly below, in the same column: the label's left edge up to the next cell on the label's row.
        const colX0 = cell.x0 - h, colX1 = (row.cells[ci + 1]?.x0 ?? Infinity) - 0.5 * h;
        for (let rj = ri + 1; rj < rows.length && rows[rj].yc - row.yc <= 3.2 * h; rj++) {
          const below = rows[rj].cells.find((c) => c.x0 < colX1 && c.x1 > colX0 && c.x0 >= colX0);
          if (!below) continue;
          if (startsWithLabel(below)) return; // the next thing below is another label: the value is empty
          const inCol = below.words.filter((w) => (w.x0 + w.x1) / 2 < colX1);
          const sub = makeCell(inCol);
          const bl = findLabels(sub);
          accept(wordsFromTokens(sub, 0, bl[0]?.s ?? sub.toks.length));
          return;
        }
      });
    });
  });

  // "Primer apellido" + "Segundo apellido" (Mexican civil registry layout) form the surnames when no single
  // surname field was found. Both parts are read from the document, not inferred.
  if (!found.surnames && found.surname1) {
    const parts = [found.surname1, found.surname2].filter((x): x is Extracted => !!x);
    found.surnames = {
      value: parts.map((p) => p.value).join(' '),
      confidence: Math.min(...parts.map((p) => p.confidence)),
      label: parts.map((p) => p.label).join(' + '),
    };
  }
  const result: ExtractedFields = {};
  for (const k of FIELD_KEYS) if (found[k]) result[k] = found[k];
  return result;
}

/**
 * Builds pseudo word boxes from plain text: one row per line, x from the character column (8 px per character).
 * Five or more spaces therefore form a column gap. Used in tests and when OCR layout data is unavailable.
 */
export function wordsFromPlainText(text: string, conf = 90): OcrWord[] {
  const out: OcrWord[] = [];
  text.split(/\r?\n/).forEach((line, li) => {
    for (const m of line.matchAll(/\S+/g)) {
      const x = (m.index ?? 0) * 8;
      out.push({ text: m[0], x0: x, y0: li * 30, x1: x + m[0].length * 8, y1: li * 30 + 16, conf });
    }
  });
  return out;
}

// ---------- dates ----------
const MONTHS: Record<string, number> = {
  jan: 1, january: 1, ene: 1, enero: 1, feb: 2, february: 2, febrero: 2, mar: 3, march: 3, marzo: 3,
  apr: 4, april: 4, abr: 4, abril: 4, may: 5, mayo: 5, jun: 6, june: 6, junio: 6, jul: 7, july: 7, julio: 7,
  aug: 8, august: 8, ago: 8, agosto: 8, sep: 9, sept: 9, september: 9, septiembre: 9, setiembre: 9,
  oct: 10, october: 10, octubre: 10, nov: 11, november: 11, noviembre: 11, dec: 12, december: 12, dic: 12, diciembre: 12,
};
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export type ParsedDate = { iso: string } | { ambiguous: [string, string] } | null;

function iso(y: number, m: number, d: number): string | null {
  if (y < 1800 || y > 2200 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // e.g. 31 April
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Parses common written date formats. Numeric day/month dates where both parts are ≤ 12 are reported as
 * ambiguous (US month-first vs. day-first) rather than guessed.
 */
export function parseDate(raw: string): ParsedDate {
  const s = normalizeText(raw);
  let m: RegExpMatchArray | null;
  if ((m = s.match(/^(\d{4}) (\d{1,2}) (\d{1,2})$/))) { const r = iso(+m[1], +m[2], +m[3]); return r ? { iso: r } : null; }
  if ((m = s.match(/^(\d{1,2}) (?:de )?([a-z]+) (?:de |del )?(\d{4})$/)) && MONTHS[m[2]]) {
    const r = iso(+m[3], MONTHS[m[2]], +m[1]); return r ? { iso: r } : null;
  }
  if ((m = s.match(/^([a-z]+) (\d{1,2}) (\d{4})$/)) && MONTHS[m[1]]) {
    const r = iso(+m[3], MONTHS[m[1]], +m[2]); return r ? { iso: r } : null;
  }
  if ((m = s.match(/^(\d{1,2}) (\d{1,2}) (\d{4})$/))) {
    const a = +m[1], b = +m[2], y = +m[3];
    if (a > 12) { const r = iso(y, b, a); return r ? { iso: r } : null; }
    if (b > 12) { const r = iso(y, a, b); return r ? { iso: r } : null; }
    if (a === b) { const r = iso(y, a, b); return r ? { iso: r } : null; }
    const mdy = iso(y, a, b), dmy = iso(y, b, a);
    return mdy && dmy ? { ambiguous: [mdy, dmy] } : null;
  }
  return null;
}

/** "1995-05-14" → "May 14, 1995". */
export function formatIsoDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return `${MONTH_NAMES[m - 1]} ${d}, ${y}`;
}

/** "1995-05-14" → "05/14/1995" (the mm/dd/yyyy format USCIS forms ask for). */
export function toUscisDate(isoDate: string): string {
  const [y, m, d] = isoDate.split('-');
  return `${m}/${d}/${y}`;
}

// ---------- comparison ----------
export type Comparison =
  | { level: 'same' }
  | { level: 'minor'; reason: string }
  | { level: 'review'; reason: string }
  | { level: 'conflict'; reason: string };

/**
 * Compares two values for the same field from different documents. Differences in accents, letter case,
 * punctuation, name order or a missing name part are review items, not conflicts: transliteration and naming
 * conventions vary, and none of this says anything about whether a document is genuine.
 */
export function compareValues(field: FieldKey, a: string, b: string): Comparison {
  if (a.trim() === b.trim()) return { level: 'same' };
  if (DATE_FIELDS.has(field)) {
    const pa = parseDate(a), pb = parseDate(b);
    const setA = pa ? ('iso' in pa ? [pa.iso] : pa.ambiguous) : null;
    const setB = pb ? ('iso' in pb ? [pb.iso] : pb.ambiguous) : null;
    if (setA && setB) {
      const shared = setA.filter((x) => setB.includes(x));
      if (!shared.length) return { level: 'conflict', reason: 'The dates are different.' };
      if (setA.length === 1 && setB.length === 1) return { level: 'minor', reason: 'Same date written in different formats.' };
      return { level: 'review', reason: 'A numeric date could be read as month/day or day/month. Confirm which is meant.' };
    }
    return normalizeText(a) === normalizeText(b)
      ? { level: 'minor', reason: 'Differs only in punctuation or letter case.' }
      : { level: 'conflict', reason: 'The values differ and could not both be read as dates.' };
  }
  const na = normalizeText(a), nb = normalizeText(b);
  if (na === nb) return { level: 'minor', reason: 'Differs only in accents, letter case or punctuation.' };
  const ta = na.split(' '), tb = nb.split(' ');
  if ([...ta].sort().join(' ') === [...tb].sort().join(' ')) return { level: 'review', reason: 'Same name parts in a different order.' };
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (short.every((t) => long.includes(t))) return { level: 'review', reason: 'One version is missing part of the name (for example a second surname).' };
  return { level: 'conflict', reason: 'The values are different.' };
}
