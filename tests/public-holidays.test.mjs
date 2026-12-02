import test from 'node:test';
import assert from 'node:assert/strict';
import { publicHolidayLabel } from '../lib/public-holidays.js';

test('all eleven national holidays in the French general calendar in 2026', () => {
  const expected = new Map([
    ['01-01', 'Jour de l’an'], ['04-06', 'Lundi de Pâques'], ['05-01', 'Fête du Travail'],
    ['05-08', 'Victoire de 1945'], ['05-14', 'Ascension'], ['05-25', 'Lundi de Pentecôte'],
    ['07-14', 'Fête nationale'], ['08-15', 'Assomption'], ['11-01', 'Toussaint'],
    ['11-11', 'Armistice de 1918'], ['12-25', 'Noël'],
  ]);
  for (let day = 0; day < 365; day++) {
    const date = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
    assert.equal(publicHolidayLabel(date), expected.get(date.slice(5)) || '', date);
  }
});

test('movable holidays follow Easter each year and can coincide with a fixed holiday', () => {
  assert.equal(publicHolidayLabel('2025-04-21'), 'Lundi de Pâques');
  assert.equal(publicHolidayLabel('2027-03-29'), 'Lundi de Pâques');
  assert.equal(publicHolidayLabel('2027-05-06'), 'Ascension');
  assert.equal(publicHolidayLabel('2027-05-17'), 'Lundi de Pentecôte');
  assert.equal(publicHolidayLabel('2008-05-01'), 'Fête du Travail / Ascension');
});

test('ordinary dates, impossible dates and values that are not civil ISO dates have no label', () => {
  for (const value of ['2026-11-12', '2026-02-30', '2026-13-01', '2026-04-6', '2026-11-11T00:00:00Z', '', null, undefined, 0]) {
    assert.equal(publicHolidayLabel(value), '');
  }
});
