'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function createElement(id) {
  const classes = new Set();
  return {
    id,
    style: {},
    className: '',
    textContent: '',
    innerHTML: '',
    dataset: {},
    children: [],
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      toggle: (name, force) => {
        if (force === undefined ? !classes.has(name) : force) classes.add(name);
        else classes.delete(name);
      },
      contains: (name) => classes.has(name)
    }
  };
}

function createEnv({ today = 'Sun Dec 20 2026', initialCounters } = {}) {
  const clock = { today };
  class MockDate extends Date {
    constructor(...args) {
      if (args.length === 0) super(clock.today);
      else super(...args);
    }
    toDateString() {
      return clock.today;
    }
    getHours() {
      return 8;
    }
  }

  const storage = new Map();
  if (initialCounters !== undefined) {
    storage.set('almuslim_azkarCountersToday', JSON.stringify(initialCounters));
  }

  const elements = new Map();
  for (const id of ['azkar-categories-container', 'azkar-cards-container', 'azkar-progress-text', 'azkar-progress-pct', 'azkar-progress-fill']) {
    elements.set(id, createElement(id));
  }

  const context = {
    console,
    Math,
    JSON,
    Number,
    Date: MockDate,
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key)
    },
    document: {
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: (tag) => createElement(tag)
    },
    navigator: {},
    getIcon: () => '<svg></svg>',
    showToast: () => {},
    playClickSound: () => {},
    loadData: (key, fallback = null) => {
      try {
        const raw = storage.get(`almuslim_${key}`);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return fallback;
      }
    },
    saveData: (key, value) => {
      storage.set(`almuslim_${key}`, JSON.stringify(value));
    },
    AZKAR_CATEGORIES: [{ id: 'morning', name: 'أذكار الصباح', icon: 'sun' }],
    HISN_AZKAR: {
      morning: [
        { id: 'm1', text: 'ذكر أول', ref: 'مرجع', benefit: 'فضل', count: 1 },
        { id: 'm2', text: 'ذكر ثاني', ref: 'مرجع', benefit: 'فضل', count: 3 }
      ]
    }
  };
  context.window = context;
  context.globalThis = context;

  const source = fs.readFileSync(path.join(ROOT, 'js', 'azkar.js'), 'utf8');
  const exposed = source + `
;globalThis.__azkar = {
  get counters() { return azkarCounters; },
  set counters(value) { azkarCounters = value; },
  incrementAzkar,
  resetSingleDhikr,
  resetAzkarCategory,
  renderAzkarCategory,
  renderAzkarCategoryTabs,
  ensureAzkarDayCurrent
};`;
  vm.runInNewContext(exposed, context, { filename: 'azkar.js' });

  return { context, storage, elements, clock, azkar: context.__azkar };
}

test('open tab crossing midnight resets counters before the next tap', () => {
  const env = createEnv();
  env.azkar.counters = { date: 'Sat Dec 19 2026', morning_m1: 1, morning_m2: 2 };
  env.clock.today = 'Sun Dec 20 2026';

  env.context.incrementAzkar('morning_m1', 1, 'm1');

  assert.equal(env.azkar.counters.date, 'Sun Dec 20 2026');
  assert.equal(env.azkar.counters.morning_m1, 1, 'previously completed dhikr can be counted on the new day');
  assert.equal(env.azkar.counters.morning_m2, undefined, 'yesterday counts are dropped');
  assert.deepEqual(JSON.parse(env.storage.get('almuslim_azkarCountersToday')), {
    date: 'Sun Dec 20 2026',
    morning_m1: 1
  });
});

test('same-day increments keep existing counts', () => {
  const env = createEnv();
  env.azkar.counters = { date: 'Sun Dec 20 2026', morning_m2: 1 };
  env.context.incrementAzkar('morning_m2', 3, 'm2');

  assert.equal(env.azkar.counters.morning_m2, 2);
  assert.equal(env.azkar.counters.date, 'Sun Dec 20 2026');
});

test('rendering after midnight clears stale completion counters', () => {
  const env = createEnv();
  env.azkar.counters = { date: 'Sat Dec 19 2026', morning_m1: 1, morning_m2: 3 };
  env.clock.today = 'Sun Dec 20 2026';

  env.context.renderAzkarCategory('morning');

  assert.equal(env.azkar.counters.date, 'Sun Dec 20 2026');
  assert.equal(env.azkar.counters.morning_m1, undefined);
  assert.equal(env.azkar.counters.morning_m2, undefined);
  const cards = env.elements.get('azkar-cards-container').children;
  assert.equal(cards.length, 2);
  assert.match(cards[0].innerHTML, /المتبقي: 1 من 1/);
});

test('reset actions after midnight roll over to the new day first', () => {
  const env = createEnv();
  env.azkar.counters = { date: 'Sat Dec 19 2026', morning_m1: 1, morning_m2: 3 };
  env.clock.today = 'Sun Dec 20 2026';

  env.context.resetSingleDhikr('morning_m1', 1, 'm1');

  assert.equal(env.azkar.counters.date, 'Sun Dec 20 2026');
  assert.equal(env.azkar.counters.morning_m2, undefined);
});

test('uncounted day rollover is persisted immediately', () => {
  const env = createEnv();
  env.azkar.counters = { date: 'Sat Dec 19 2026', morning_m1: 1 };
  env.clock.today = 'Sun Dec 20 2026';

  assert.equal(env.azkar.ensureAzkarDayCurrent(), true);
  assert.equal(env.azkar.counters.date, 'Sun Dec 20 2026');
  assert.equal(env.context.JSON.stringify(env.azkar.counters), '{"date":"Sun Dec 20 2026"}');
  assert.equal(env.azkar.ensureAzkarDayCurrent(), false);
});
