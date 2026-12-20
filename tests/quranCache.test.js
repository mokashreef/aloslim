'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function createQuotaStorage(limit) {
  const data = new Map();
  return {
    data,
    get length() {
      return data.size;
    },
    key(index) {
      return [...data.keys()][index] ?? null;
    },
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      if (!data.has(key) && data.size >= limit) {
        const error = new Error('Quota exceeded');
        error.name = 'QuotaExceededError';
        throw error;
      }
      data.set(key, String(value));
    },
    removeItem(key) {
      data.delete(key);
    }
  };
}

function loadQuran(storage) {
  const context = {
    console,
    Date,
    Math,
    JSON,
    localStorage: storage,
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {}
    },
    navigator: {},
    Audio: class {
      pause() {}
      play() {
        return Promise.resolve();
      }
    },
    setTimeout,
    clearTimeout
  };
  context.window = context;
  context.globalThis = context;
  const source = fs.readFileSync(path.join(ROOT, 'js', 'quran.js'), 'utf8');
  vm.runInNewContext(source, context, { filename: 'quran.js' });
  return context;
}

test('quota errors prune old Quran cache entries and retry the write', () => {
  const storage = createQuotaStorage(3);
  storage.setItem('almuslim_quran_page_1', '[{"id":1}]');
  storage.setItem('almuslim_quran_surah_2', '[{"id":2}]');
  storage.setItem('almuslim_quranBookmark', '{"ayahGlobalNumber":7}');
  const context = loadQuran(storage);

  context.saveQuranCacheSafe('quran_page_3', [{ id: 3 }]);

  assert.equal(storage.getItem('almuslim_quran_page_3'), '[{"id":3}]');
  assert.equal(storage.getItem('almuslim_quranBookmark'), '{"ayahGlobalNumber":7}');
  assert.equal(storage.getItem('almuslim_quran_page_1'), null, 'oldest cache entry was pruned');
  assert.equal(storage.getItem('almuslim_quran_surah_2'), '[{"id":2}]');
});

test('pruning keeps going until enough room is available and never drops user data', () => {
  const storage = createQuotaStorage(1);
  storage.data.set('almuslim_quran_page_1', '[]');
  storage.data.set('almuslim_quran_page_2', '[]');
  const context = loadQuran(storage);

  context.saveQuranCacheSafe('tafsir_muyassar_5', 'تفسير');

  assert.equal(storage.getItem('almuslim_tafsir_muyassar_5'), '"تفسير"');
  assert.equal(storage.getItem('almuslim_quran_page_1'), null);
  assert.equal(storage.getItem('almuslim_quran_page_2'), null);
});

test('a permanently full storage fails quietly and preserves non-cache data', () => {
  const storage = createQuotaStorage(2);
  storage.setItem('almuslim_quran_page_1', '[]');
  storage.setItem('almuslim_quranBookmark', '{"ayahGlobalNumber":7}');
  const context = loadQuran(storage);
  storage.setItem = () => {
    const error = new Error('Always full');
    error.name = 'QuotaExceededError';
    throw error;
  };

  assert.doesNotThrow(() => context.saveQuranCacheSafe('quran_page_2', []));
  assert.equal(storage.getItem('almuslim_quran_page_1'), null);
  assert.equal(storage.getItem('almuslim_quranBookmark'), '{"ayahGlobalNumber":7}');
});
