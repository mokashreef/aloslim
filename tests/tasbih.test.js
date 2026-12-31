'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function createPill(target) {
  const classes = new Set();
  return {
    dataset: { target: String(target) },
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

function createElement(id) {
  const classes = new Set();
  return {
    id,
    style: {},
    textContent: '',
    innerHTML: '',
    value: '',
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

function createEnv(savedState, rawStorage = {}) {
  const storage = new Map();
  if (savedState !== undefined) {
    storage.set('almuslim_tasbihState', typeof savedState === 'string' ? savedState : JSON.stringify(savedState));
  }
  for (const [key, value] of Object.entries(rawStorage)) {
    storage.set(key, value);
  }

  const elements = new Map();
  for (const id of [
    'tasbih-preset-select',
    'tasbih-count-display',
    'tasbih-target-display',
    'tasbih-cycles-display',
    'tasbih-current-text',
    'tasbih-current-subtext',
    'tasbih-circle-progress',
    'tasbih-sound-btn',
    'tasbih-vibrate-btn',
    'tasbih-today-total'
  ]) {
    elements.set(id, createElement(id));
  }

  const pills = [createPill(33), createPill(100), createPill(0)];

  const context = {
    console,
    Math,
    JSON,
    Number,
    Date,
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key)
    },
    document: {
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: (selector) => (selector === '.target-pill' ? pills : []),
      createElement: (tag) => createElement(tag)
    },
    navigator: { vibrate: () => {} },
    setTimeout,
    clearTimeout,
    showToast: () => {},
    getIcon: () => '<svg></svg>',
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
    }
  };
  context.window = context;
  context.globalThis = context;

  const source = fs.readFileSync(path.join(ROOT, 'js', 'tasbih.js'), 'utf8');
  vm.runInNewContext(source, context, { filename: 'tasbih.js' });

  return {
    context,
    elements,
    pills,
    storage,
    activeTargets() {
      return pills.filter((pill) => pill.classList.contains('active')).map((pill) => pill.dataset.target);
    }
  };
}

test('restored target selects the matching target pill instead of leaving 33 active', () => {
  const env = createEnv({ count: 5, target: 100, cycles: 0, dhikrIndex: 3 });
  env.context.initTasbih();

  assert.deepEqual(env.activeTargets(), ['100']);
  assert.equal(env.elements.get('tasbih-target-display').textContent, 100);
  assert.equal(env.elements.get('tasbih-preset-select').value, 3);
});

test('open counter restores the "مفتوح" pill', () => {
  const env = createEnv({ count: 7, target: 0, cycles: 0, dhikrIndex: 9 });
  env.context.initTasbih();

  assert.deepEqual(env.activeTargets(), ['0']);
  assert.equal(env.elements.get('tasbih-target-display').textContent, '∞');
});

test('switching the dhikr preset updates its target and the active pill', () => {
  const env = createEnv({ count: 0, target: 33, cycles: 0, dhikrIndex: 0 });
  env.context.initTasbih();
  assert.deepEqual(env.activeTargets(), ['33']);

  env.context.onTasbihDhikrChange('3');
  assert.deepEqual(env.activeTargets(), ['100']);
  assert.equal(env.elements.get('tasbih-target-display').textContent, 100);

  env.context.onTasbihDhikrChange('9');
  assert.deepEqual(env.activeTargets(), ['0']);
});

test('invalid persisted state falls back safely and invalid dhikr changes are ignored', () => {
  const env = createEnv({ count: -5, target: 'oops', cycles: null, dhikrIndex: 99 });
  env.context.initTasbih();

  assert.equal(env.elements.get('tasbih-count-display').textContent, 0);
  assert.equal(env.elements.get('tasbih-cycles-display').textContent, 0);
  assert.equal(env.elements.get('tasbih-preset-select').value, 0);
  assert.equal(env.elements.get('tasbih-target-display').textContent, 33);
  assert.deepEqual(env.activeTargets(), ['33']);

  env.context.onTasbihDhikrChange('not-a-number');
  env.context.onTasbihDhikrChange('42');
  assert.equal(env.elements.get('tasbih-preset-select').value, 0);
  assert.equal(env.elements.get('tasbih-target-display').textContent, 33);
});

test('corrupt saved JSON does not break tasbih initialisation', () => {
  const env = createEnv('{not json');
  assert.doesNotThrow(() => env.context.initTasbih());
  assert.deepEqual(env.activeTargets(), ['33']);
  assert.equal(env.elements.get('tasbih-count-display').textContent, 0);
});

test('null, primitive or array tasbih state falls back to defaults', () => {
  for (const raw of ['null', '"foo"', '42', 'true', '[]']) {
    const env = createEnv(raw);
    assert.doesNotThrow(() => env.context.initTasbih(), raw);
    assert.equal(env.elements.get('tasbih-count-display').textContent, 0, raw);
    assert.equal(env.elements.get('tasbih-target-display').textContent, 33, raw);
    assert.equal(env.elements.get('tasbih-cycles-display').textContent, 0, raw);
    assert.deepEqual(env.activeTargets(), ['33'], raw);
  }
});

test('null, primitive or array daily stats do not crash and a tap rewrites a valid object', () => {
  for (const raw of ['null', '"foo"', '42', 'true', '[]']) {
    const env = createEnv(undefined, { almuslim_dailyTasbihStats: raw });
    assert.doesNotThrow(() => env.context.initTasbih(), raw);
    assert.equal(env.elements.get('tasbih-today-total').textContent, 0, raw);

    assert.doesNotThrow(() => env.context.handleTasbihTap(), raw);
    assert.equal(env.elements.get('tasbih-today-total').textContent, 1, raw);
    const saved = JSON.parse(env.storage.get('almuslim_dailyTasbihStats'));
    assert.equal(saved.date, new Date().toDateString(), raw);
    assert.equal(saved.total, 1, raw);
  }
});

test('invalid daily total is reset and fractional values are floored', () => {
  const today = new Date().toDateString();
  for (const total of ['oops', null, -5, true]) {
    const env = createEnv(undefined, {
      almuslim_dailyTasbihStats: JSON.stringify({ date: today, total })
    });
    env.context.initTasbih();
    assert.equal(env.elements.get('tasbih-today-total').textContent, 0, String(total));
    env.context.handleTasbihTap();
    assert.equal(env.elements.get('tasbih-today-total').textContent, 1, String(total));
  }

  const env = createEnv(
    { count: 2.9, target: 33.5, cycles: 1.9, dhikrIndex: 0 },
    { almuslim_dailyTasbihStats: JSON.stringify({ date: today, total: 2.9 }) }
  );
  env.context.initTasbih();
  assert.equal(env.elements.get('tasbih-count-display').textContent, 2);
  assert.equal(env.elements.get('tasbih-target-display').textContent, 33);
  assert.equal(env.elements.get('tasbih-cycles-display').textContent, 1);
  assert.equal(env.elements.get('tasbih-today-total').textContent, 2);
});
