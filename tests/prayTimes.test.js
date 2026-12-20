'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function loadPrayTimes() {
  const context = { Math, Number };
  context.globalThis = context;
  const source = fs.readFileSync(path.join(ROOT, 'js', 'prayTimes.js'), 'utf8');
  vm.runInNewContext(`${source}\n;globalThis.__PrayTimes = PrayTimes;`, context, { filename: 'prayTimes.js' });
  return context.__PrayTimes;
}

test('zero latitude is treated as the equator, not as missing input', () => {
  const PrayTimes = loadPrayTimes();
  const date = new Date(2026, 5, 21, 12, 0, 0);
  const equator = PrayTimes.getTimes(date, { latitude: 0, longitude: 0 }, 0);
  const makkah = PrayTimes.getTimes(date, { latitude: 21.4225, longitude: 39.8262 }, 0);

  assert.notEqual(equator.Fajr, makkah.Fajr);
  assert.notEqual(equator.Maghrib, makkah.Maghrib);
});

test('zero longitude is treated as the prime meridian', () => {
  const PrayTimes = loadPrayTimes();
  const date = new Date(2026, 5, 21, 12, 0, 0);
  const greenwich = PrayTimes.getTimes(date, { lat: 51.5074, lng: 0 }, 0);
  const makkahMeridian = PrayTimes.getTimes(date, { lat: 51.5074, lng: 39.8262 }, 0);

  assert.notEqual(greenwich.Dhuhr, makkahMeridian.Dhuhr);
  assert.match(greenwich.Dhuhr, /^12:\d\d$/);
});

test('nullish and missing coordinates still fall back to Makkah', () => {
  const PrayTimes = loadPrayTimes();
  const date = new Date(2026, 5, 21, 12, 0, 0);
  const fallback = PrayTimes.getTimes(date, {}, 3);
  const explicit = PrayTimes.getTimes(date, { latitude: 21.4225, longitude: 39.8262 }, 3);
  const nullish = PrayTimes.getTimes(date, { latitude: null, longitude: null }, 3);

  assert.deepEqual(fallback, explicit);
  assert.deepEqual(nullish, explicit);
});
