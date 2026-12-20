'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');
const RealDate = Date;

const TIMINGS = {
  Fajr: '05:00',
  Sunrise: '06:30',
  Dhuhr: '12:00',
  Asr: '15:15',
  Maghrib: '17:30',
  Isha: '19:00'
};

function createLocalStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key)
  };
}

function createDom() {
  return {
    getElementById: () => null,
    querySelectorAll: () => [],
    querySelector: () => null,
    createElement: () => ({ style: {}, classList: { add() {}, remove() {} } })
  };
}

function loadHome({ startTime, fetchImpl } = {}) {
  let clock = new RealDate(startTime || '2026-12-20T11:59:58');
  let intervalCallback = null;
  const alerts = [];
  const fetches = [];

  class FakeDate extends RealDate {
    constructor(...args) {
      if (args.length === 0) super(clock.getTime());
      else if (args.length === 1 && args[0] instanceof RealDate) super(args[0].getTime());
      else super(...args);
    }
    static now() {
      return clock.getTime();
    }
  }

  const context = {
    Date: FakeDate,
    Intl,
    Math,
    JSON,
    console,
    document: createDom(),
    localStorage: createLocalStorage(),
    setInterval: (fn) => {
      intervalCallback = fn;
      return 1;
    },
    clearInterval: (id) => {
      if (id === 1) intervalCallback = null;
    },
    showKhushoo: (name) => alerts.push(name),
    formatTime12: (t) => t,
    saveData: () => {},
    fetch: (url) => {
      const deferred = {};
      deferred.promise = new Promise((resolve) => {
        deferred.resolve = resolve;
      });
      fetches.push({ url: String(url), ...deferred });
      return deferred.promise;
    }
  };
  context.globalThis = context;
  context.window = context;

  if (fetchImpl) context.fetch = fetchImpl;

  const source = fs.readFileSync(path.join(ROOT, 'js', 'home.js'), 'utf8');
  const exposed = source + `
;globalThis.__home = {
  get prayerTimesData() { return prayerTimesData; },
  set prayerTimesData(v) { prayerTimesData = v; },
  get lastPrayerAlert() { return lastPrayerAlert; },
  set lastPrayerAlert(v) { lastPrayerAlert = v; }
};`;
  vm.runInNewContext(exposed, context, { filename: 'home.js' });

  return {
    context,
    home: context.__home,
    alerts,
    fetches,
    setClock(value) {
      clock = new RealDate(value);
    },
    async tick() {
      assert.ok(intervalCallback, 'countdown interval should be running');
      intervalCallback();
    }
  };
}

test('khushoo alert fires once when a prayer time enters', async () => {
  const env = loadHome({ startTime: '2026-12-20T11:59:58' });
  env.home.prayerTimesData = { date: new RealDate('2026-12-20T11:59:58').toDateString(), timings: TIMINGS, hijri: {} };

  env.context.startCountdown();
  assert.deepEqual(env.alerts, [], 'no alert before the prayer enters');

  env.setClock('2026-12-20T12:00:01');
  await env.tick();
  assert.deepEqual(env.alerts, ['الظهر']);

  env.setClock('2026-12-20T12:00:02');
  await env.tick();
  assert.deepEqual(env.alerts, ['الظهر'], 'alert is not repeated on later ticks');
});

test('no alert on initial load when a prayer already started', async () => {
  const env = loadHome({ startTime: '2026-12-20T13:00:00' });
  env.home.prayerTimesData = { date: new RealDate('2026-12-20T13:00:00').toDateString(), timings: TIMINGS, hijri: {} };

  env.context.startCountdown();
  assert.deepEqual(env.alerts, []);

  env.setClock('2026-12-20T15:15:01');
  await env.tick();
  assert.deepEqual(env.alerts, ['العصر']);
});

test('sunrise does not trigger the prayer alert', async () => {
  const env = loadHome({ startTime: '2026-12-20T06:29:50' });
  env.home.prayerTimesData = { date: new RealDate('2026-12-20T06:29:50').toDateString(), timings: TIMINGS, hijri: {} };

  env.context.startCountdown();
  env.setClock('2026-12-20T06:30:05');
  await env.tick();
  assert.deepEqual(env.alerts, []);

  env.setClock('2026-12-20T12:00:05');
  await env.tick();
  assert.deepEqual(env.alerts, ['الظهر']);
});

test('countdown refreshes stale prayer times after midnight', async () => {
  const env = loadHome({ startTime: '2026-12-20T00:00:05' });
  env.home.prayerTimesData = { date: new RealDate('2026-12-19T23:59:00').toDateString(), timings: TIMINGS, hijri: {} };

  let refreshCalls = 0;
  env.context.fetchPrayerTimes = () => {
    refreshCalls++;
  };

  env.context.startCountdown();
  assert.equal(refreshCalls, 1);
});

test('a slower API response from an older request cannot overwrite newer timings', async () => {
  const env = loadHome({ startTime: '2026-12-20T10:00:00' });
  env.context.PrayTimes = {
    setMethod() {},
    setAsrMadhab() {},
    getTimes: () => ({ ...TIMINGS })
  };

  env.context.fetchPrayerTimes();
  env.context.fetchPrayerTimes();
  assert.equal(env.fetches.length, 2);

  const payload = (fajr) => new Response(JSON.stringify({
    code: 200,
    data: {
      timings: { ...TIMINGS, Fajr: `${fajr} (EET)` },
      date: { hijri: { day: '1', month: { ar: 'رجب' }, year: '1448' } }
    }
  }), { status: 200, headers: { 'Content-Type': 'application/json' } });

  env.fetches[1].resolve(payload('05:10'));
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(env.home.prayerTimesData.timings.Fajr, '05:10');

  env.fetches[0].resolve(payload('04:50'));
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(env.home.prayerTimesData.timings.Fajr, '05:10');
});
