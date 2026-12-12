// Unit tests for src/extract.ts (run with: npm test). All names and values are invented test data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { extractFields, wordsFromPlainText, parseDate, compareValues, formatIsoDate, toUscisDate, normalizeText } from '../src/extract.ts';

const fields = (text) => {
  const r = extractFields(wordsFromPlainText(text));
  return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.value]));
};

test('label and value on the same line, English and Spanish', () => {
  assert.deepEqual(fields([
    'CERTIFICATE OF BIRTH (SYNTHETIC)',
    'Full name: Ana Prueba Ejemplo',
    'Date of birth: March 3, 1991',
    'Place of birth: Testville',
    'Country of birth: Examplestan',
    "Father's name: Bruno Prueba",
    "Mother's name: Carla Ejemplo",
  ].join('\n')), {
    fullName: 'Ana Prueba Ejemplo', dateOfBirth: 'March 3, 1991', placeOfBirth: 'Testville',
    countryOfBirth: 'Examplestan', fatherName: 'Bruno Prueba', motherName: 'Carla Ejemplo',
  });
  assert.deepEqual(fields([
    'Nombre(s): Ana Lucía',
    'Primer apellido: Prueba',
    'Segundo apellido: Ejemplo',
    'Fecha de nacimiento: 3 de marzo de 1991',
    'Lugar de nacimiento: Ciudad Ficticia',
    'Padre: Bruno Prueba',
    'Madre: Carla Ejemplo',
  ].join('\n')), {
    givenNames: 'Ana Lucía', surnames: 'Prueba Ejemplo', dateOfBirth: '3 de marzo de 1991',
    placeOfBirth: 'Ciudad Ficticia', fatherName: 'Bruno Prueba', motherName: 'Carla Ejemplo',
  });
});

test('labels above values in two columns (like the bundled synthetic sample)', () => {
  assert.deepEqual(fields([
    'FAMILY NAME          GIVEN NAME',
    'Example              Alex Sample',
    'DATE OF BIRTH        REFERENCE NO.',
    '01 Jan 1990          EX-0000-0001',
  ].join('\n')), { givenNames: 'Alex Sample', surnames: 'Example', dateOfBirth: '01 Jan 1990' });
});

test('an empty field is reported missing, not filled from the next label', () => {
  assert.deepEqual(fields(['Spouse name:', 'Date of marriage: 12/24/2019'].join('\n')), { marriageDate: '12/24/2019' });
  assert.deepEqual(fields(['FATHER', 'MOTHER', 'Carla Ejemplo'].join('\n')), { motherName: 'Carla Ejemplo' });
});

test('implausible values are rejected (digits in a name)', () => {
  assert.deepEqual(fields('Name: 12345 678'), {});
});

test('bilingual passport-style labels', () => {
  assert.deepEqual(fields(['Surnames / Apellidos', 'PRUEBA EJEMPLO', 'Given names / Nombres', 'ANA'].join('\n')),
    { givenNames: 'ANA', surnames: 'PRUEBA EJEMPLO' });
});

test('confidence is the mean word confidence', () => {
  const words = wordsFromPlainText('Name: Ana Prueba', 80);
  words[2].conf = 60;
  assert.equal(extractFields(words).fullName.confidence, 70);
});

test('parseDate: unambiguous formats', () => {
  assert.deepEqual(parseDate('May 14, 1995'), { iso: '1995-05-14' });
  assert.deepEqual(parseDate('14 MAY 1995'), { iso: '1995-05-14' });
  assert.deepEqual(parseDate('14 de mayo de 1995'), { iso: '1995-05-14' });
  assert.deepEqual(parseDate('1995-05-14'), { iso: '1995-05-14' });
  assert.deepEqual(parseDate('14/05/1995'), { iso: '1995-05-14' });
  assert.deepEqual(parseDate('05/14/1995'), { iso: '1995-05-14' });
  assert.deepEqual(parseDate('01 Jan 1990'), { iso: '1990-01-01' });
});

test('parseDate: ambiguous and invalid', () => {
  assert.deepEqual(parseDate('03/04/1991'), { ambiguous: ['1991-03-04', '1991-04-03'] });
  assert.equal(parseDate('31 April 2000'), null);
  assert.equal(parseDate('sometime in 1990'), null);
});

test('date formatting helpers', () => {
  assert.equal(formatIsoDate('1995-05-14'), 'May 14, 1995');
  assert.equal(toUscisDate('1995-05-14'), '05/14/1995');
});

test('compareValues: names', () => {
  assert.equal(compareValues('fullName', 'Ana Prueba', 'Ana Prueba').level, 'same');
  assert.equal(compareValues('fullName', 'Lucía Prueba', 'LUCIA PRUEBA').level, 'minor');
  assert.equal(compareValues('fullName', 'Prueba Ana', 'Ana Prueba').level, 'review');
  assert.equal(compareValues('fullName', 'Ana Prueba', 'Ana Prueba Ejemplo').level, 'review');
  assert.equal(compareValues('fullName', 'Ana Prueba', 'Berta Prueba').level, 'conflict');
});

test('compareValues: dates', () => {
  assert.equal(compareValues('dateOfBirth', 'May 14, 1995', '14 de mayo de 1995').level, 'minor');
  assert.equal(compareValues('dateOfBirth', 'May 14, 1995', 'May 15, 1995').level, 'conflict');
  assert.equal(compareValues('dateOfBirth', '03/04/1991', 'March 4, 1991').level, 'review');
});

test('normalizeText strips accents and punctuation', () => {
  assert.equal(normalizeText("  Cónyuge's  Name: "), 'conyuge s name');
});
