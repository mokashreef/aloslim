'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function createCell() {
  const classes = new Set(['worship-day-cell']);
  const cell = {
    textContent: '',
    onclick: null,
    children: [],
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name),
      toggle: (name, force) => {
        if (force === undefined ? !classes.has(name) : force) classes.add(name);
        else classes.delete(name);
      }
    },
    get className() {
      return [...classes].join(' ');
    },
    set className(value) {
      classes.clear();
      String(value).split(/\s+/).filter(Boolean).forEach((name) => classes.add(name));
    }
  };
  return cell;
}

function createEnv(initialLog) {
  const storage = new Map();
  if (initialLog !== undefined) {
    storage.set('almuslim_worshipLogMap', JSON.stringify(initialLog));
  }

  const grid = {
    children: [],
    set innerHTML(value) {
      if (value === '') this.children = [];
    },
    appendChild(child) {
      this.children.push(child);
      return child;
    }
  };

  const context = {
    console,
    Date,
    Math,
    JSON,
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key)
    },
    document: {
      getElementById: (id) => (id === 'worship-log-grid' ? grid : null),
      createElement: () => createCell()
    },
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

  const source = fs.readFileSync(path.join(ROOT, 'js', 'settings.js'), 'utf8');
  vm.runInNewContext(source, context, { filename: 'settings.js' });

  return { context, grid, storage };
}

test('toggling today cell keeps its today highlight through all states', () => {
  const env = createEnv({});
  env.context.loadWorshipLogGrid();

  const todayCell = env.grid.children[env.grid.children.length - 1];
  assert.equal(todayCell.classList.contains('today'), true);
  const todayKey = new Date().toDateString();

  env.context.toggleWorshipDayStatus(todayKey, todayCell);
  assert.equal(todayCell.classList.contains('today'), true);
  assert.equal(todayCell.classList.contains('level-partial'), true);
  assert.deepEqual(JSON.parse(env.storage.get('almuslim_worshipLogMap')), { [todayKey]: 'partial' });

  env.context.toggleWorshipDayStatus(todayKey, todayCell);
  assert.equal(todayCell.classList.contains('today'), true);
  assert.equal(todayCell.classList.contains('level-full'), true);
  assert.equal(todayCell.classList.contains('level-partial'), false);

  env.context.toggleWorshipDayStatus(todayKey, todayCell);
  assert.equal(todayCell.classList.contains('today'), true);
  assert.equal(todayCell.classList.contains('level-full'), false);
  assert.deepEqual(JSON.parse(env.storage.get('almuslim_worshipLogMap')), {});
});

test('older cells cycle partial -> full -> none without touching extra classes', () => {
  const env = createEnv({});
  env.context.loadWorshipLogGrid();

  const oldCell = env.grid.children[0];
  oldCell.classList.add('custom-marker');
  const oldDate = new Date();
  oldDate.setDate(oldDate.getDate() - 27);
  const oldKey = oldDate.toDateString();

  env.context.toggleWorshipDayStatus(oldKey, oldCell);
  assert.equal(oldCell.classList.contains('level-partial'), true);
  assert.equal(oldCell.classList.contains('custom-marker'), true);

  env.context.toggleWorshipDayStatus(oldKey, oldCell);
  assert.equal(oldCell.classList.contains('level-full'), true);
  assert.equal(oldCell.classList.contains('level-partial'), false);

  env.context.toggleWorshipDayStatus(oldKey, oldCell);
  assert.equal(oldCell.classList.contains('level-full'), false);
  assert.equal(oldCell.classList.contains('custom-marker'), true);
});

test('a null persisted worship log does not crash the grid', () => {
  const env = createEnv(null);
  assert.doesNotThrow(() => env.context.loadWorshipLogGrid());
  assert.equal(env.grid.children.length, 28);
  assert.equal(env.grid.children[27].classList.contains('today'), true);
});
