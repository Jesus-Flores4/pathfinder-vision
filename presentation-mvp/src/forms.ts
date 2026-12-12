// Application definitions for the immigration intake prototype: checklists, people, and the mapping from reviewed
// fields to items on the official forms.
//
// Layers (kept separate on purpose):
//   OCR output (ocr.ts) → candidate fields (extract.ts) → reviewed applicant data (intake.ts, human-confirmed)
//   → form item mapping (this file) → Application Information Draft (intake.ts).
//
// The item references below were read from the official blank PDFs installed in public/forms/ (editions listed in
// OFFICIAL_PDFS). They tell the user where a reviewed value belongs; the app does not write into the PDFs. The PDFs
// carry an /Encrypt dictionary (editing restrictions), and no PDF field filling is implemented or claimed.
import type { FieldKey } from './extract';

export type FormId = 'i130' | 'i485';
export type PersonId = 'petitioner' | 'beneficiary' | 'applicant';
export type DocTypeId =
  | 'birth-certificate' | 'marriage-certificate' | 'petitioner-status' | 'relationship-evidence'
  | 'passport-bio' | 'entry-evidence' | 'category-evidence';

export type ChecklistItem = { docType: DocTypeId; label: string; note: string; people: PersonId[] };
export type DraftField = { person: PersonId; field: FieldKey; item: string };
export type OfficialPdf = { path: string; edition: string; pages: number; sha256: string; bytes: number };

export type FormDef = {
  id: FormId;
  code: string;
  title: string;
  description: string;
  pdf: OfficialPdf;
  people: { id: PersonId; label: string; hint: string }[];
  checklist: ChecklistItem[];
  fields: DraftField[];
};

export const PERSON_LABELS: Record<PersonId, string> = {
  petitioner: 'Petitioner',
  beneficiary: 'Beneficiary (the relative)',
  applicant: 'Applicant',
};

export const FORMS: Record<FormId, FormDef> = {
  i130: {
    id: 'i130',
    code: 'I-130',
    title: 'Petition for Alien Relative',
    description:
      'Filed by a U.S. citizen or lawful permanent resident (the petitioner) to establish a qualifying family relationship ' +
      'with a relative (the beneficiary) who wants to immigrate to the United States.',
    pdf: {
      path: 'forms/i-130.pdf', edition: '04/01/24', pages: 12, bytes: 729861,
      sha256: '7fc733d4639995d6ad4798f1031464d044bd0da4233caa4ada886e79e762a88f',
    },
    people: [
      { id: 'beneficiary', label: PERSON_LABELS.beneficiary, hint: 'The relative the petition is for.' },
      { id: 'petitioner', label: PERSON_LABELS.petitioner, hint: 'The U.S. citizen or permanent resident filing the petition.' },
    ],
    checklist: [
      { docType: 'birth-certificate', label: 'Birth certificate', people: ['beneficiary', 'petitioner'],
        note: "The beneficiary's birth certificate, and the petitioner's where it shows the relationship." },
      { docType: 'marriage-certificate', label: 'Marriage certificate, where applicable', people: ['petitioner', 'beneficiary'],
        note: 'For a petition for a spouse, or where a name changed through marriage.' },
      { docType: 'petitioner-status', label: "Proof of the petitioner's qualifying status", people: ['petitioner'],
        note: 'For example a U.S. birth certificate, U.S. passport, naturalization certificate or permanent resident card.' },
      { docType: 'relationship-evidence', label: 'Other relationship evidence, where applicable', people: ['beneficiary', 'petitioner'],
        note: 'Further documents showing the family relationship.' },
    ],
    fields: [
      { person: 'beneficiary', field: 'fullName', item: 'Part 4, Items 4.a–4.c (split into family, given and middle name)' },
      { person: 'beneficiary', field: 'surnames', item: 'Part 4, Item 4.a (Family Name)' },
      { person: 'beneficiary', field: 'givenNames', item: 'Part 4, Item 4.b (Given Name)' },
      { person: 'beneficiary', field: 'dateOfBirth', item: 'Part 4, Item 8 (Date of Birth, mm/dd/yyyy)' },
      { person: 'beneficiary', field: 'placeOfBirth', item: 'Part 4, Item 6 (City/Town/Village of Birth)' },
      { person: 'beneficiary', field: 'countryOfBirth', item: 'Part 4, Item 7 (Country of Birth)' },
      { person: 'beneficiary', field: 'marriageDate', item: 'Part 4, Item 19 (Date of Current Marriage)' },
      { person: 'beneficiary', field: 'spouseName', item: "Part 4, Items 21.a–21.c (Spouse 1)" },
      { person: 'petitioner', field: 'fullName', item: 'Part 2, Items 4.a–4.c (split into family, given and middle name)' },
      { person: 'petitioner', field: 'surnames', item: 'Part 2, Item 4.a (Family Name)' },
      { person: 'petitioner', field: 'givenNames', item: 'Part 2, Item 4.b (Given Name)' },
      { person: 'petitioner', field: 'dateOfBirth', item: 'Part 2, Item 8 (Date of Birth, mm/dd/yyyy)' },
      { person: 'petitioner', field: 'placeOfBirth', item: 'Part 2, Item 6 (City/Town/Village of Birth)' },
      { person: 'petitioner', field: 'countryOfBirth', item: 'Part 2, Item 7 (Country of Birth)' },
      { person: 'petitioner', field: 'fatherName', item: "Part 2, Items 24.a–24.c or 30.a–30.c (Parent 1 or Parent 2)" },
      { person: 'petitioner', field: 'motherName', item: "Part 2, Items 24.a–24.c or 30.a–30.c (Parent 1 or Parent 2)" },
      { person: 'petitioner', field: 'marriageDate', item: 'Part 2, Item 18 (Date of Current Marriage)' },
      { person: 'petitioner', field: 'spouseName', item: 'Part 2, Items 20.a–20.c (Spouse 1)' },
    ],
  },
  i485: {
    id: 'i485',
    code: 'I-485',
    title: 'Application to Register Permanent Residence or Adjust Status',
    description:
      'Filed by certain people who are in the United States to apply for lawful permanent resident status (a Green Card).',
    pdf: {
      path: 'forms/i-485.pdf', edition: '09/18/26', pages: 24, bytes: 1764293,
      sha256: '796eefb646ae1be6a6bd4c3eb52d0798fb06a209a7ee5317b14cdfcaf10dce18',
    },
    people: [{ id: 'applicant', label: PERSON_LABELS.applicant, hint: 'The person applying for permanent residence.' }],
    checklist: [
      { docType: 'birth-certificate', label: 'Birth certificate', people: ['applicant'], note: "The applicant's birth certificate." },
      { docType: 'passport-bio', label: 'Passport biographic page', people: ['applicant'], note: 'The page with the photo, name and date of birth.' },
      { docType: 'entry-evidence', label: 'Evidence of entry or admission, where applicable', people: ['applicant'],
        note: 'For example a Form I-94 record or an admission stamp.' },
      { docType: 'category-evidence', label: 'Other category-specific evidence', people: ['applicant'],
        note: 'Depends on the basis of the application; see the current form instructions.' },
    ],
    fields: [
      { person: 'applicant', field: 'fullName', item: 'Part 1, Item 1 (Current Legal Name: family, given, middle)' },
      { person: 'applicant', field: 'surnames', item: 'Part 1, Item 1 (Family Name)' },
      { person: 'applicant', field: 'givenNames', item: 'Part 1, Item 1 (Given Name)' },
      { person: 'applicant', field: 'dateOfBirth', item: 'Part 1, Item 3 (Date of Birth, mm/dd/yyyy)' },
      { person: 'applicant', field: 'placeOfBirth', item: 'Part 1, Item 7 (City or Town of Birth)' },
      { person: 'applicant', field: 'countryOfBirth', item: 'Part 1, Item 7 (Country of Birth)' },
      { person: 'applicant', field: 'fatherName', item: "Part 5, Item 1 or Item 5 (Parent 1's or Parent 2's Legal Name)" },
      { person: 'applicant', field: 'motherName', item: "Part 5, Item 1 or Item 5 (Parent 1's or Parent 2's Legal Name)" },
      { person: 'applicant', field: 'spouseName', item: "Part 6, Item 4 (Current Spouse's Legal Name)" },
      { person: 'applicant', field: 'marriageDate', item: 'Part 6, Item 9 (Date of Marriage to Current Spouse)' },
    ],
  },
};

export const DOC_TYPE_LABELS: Record<DocTypeId, string> = {
  'birth-certificate': 'Birth certificate',
  'marriage-certificate': 'Marriage certificate',
  'petitioner-status': 'Proof of petitioner status',
  'relationship-evidence': 'Relationship evidence',
  'passport-bio': 'Passport biographic page',
  'entry-evidence': 'Evidence of entry or admission',
  'category-evidence': 'Category-specific evidence',
};
