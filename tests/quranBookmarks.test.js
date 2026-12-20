'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

const bm = (globalNumber) => ({
  surahNumber: 2,
  surahName: 'البقرة',
  ayahNumber: globalNumber,
  ayahGlobalNumber: globalNumber,
  ayahIndex: 0,
  page: 10
});

function createEnv(bookmarks, current) {
  const data = new Map();
  const homeBannerCalls = [];
  if (bookmarks !== undefined) data.set('almuslim_quranBookmarksList', JSON.stringify(bookmarks));
  if (current !== undefined) data.set('almuslim_quranBookmark', JSON.stringify(current));

  const context = {
    console,
    Date,
    Math,
    JSON,
    localStorage: {
      getItem: (key) => (data.has(key) ? data.get(key) : null),
      setItem: (key, value) => data.set(key, String(value)),
      removeItem: (key) => data.delete(key)
    },
    document: {
      getElementById: () => null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
      createElement: () => ({ style: {}, classList: { add() {}, remove() {}, toggle() {} } })
    },
    navigator: {},
    Audio: class {
      pause() {}
      play() {
        return Promise.resolve();
      }
    },
    showToast: () => {},
    loadData: (key, fallback = null) => {
      const raw = data.get(`almuslim_${key}`);
      return raw ? JSON.parse(raw) : fallback;
    },
    saveData: (key, value) => {
      data.set(`almuslim_${key}`, JSON.stringify(value));
    },
    loadLastReadQuranBanner: () => homeBannerCalls.push(1),
    setTimeout,
    clearTimeout
  };
  context.window = context;
  context.globalThis = context;

  const source = fs.readFileSync(path.join(ROOT, 'js', 'quran.js'), 'utf8');
  vm.runInNewContext(source, context, { filename: 'quran.js' });
  return { context, data, homeBannerCalls };
}

test('deleting the active bookmark promotes the next bookmark and refreshes banners', () => {
  const first = bm(10);
  const second = bm(20);
  const env = createEnv([first, second], first);

  env.context.deleteBookmark(10);

  assert.deepEqual(JSON.parse(env.data.get('almuslim_quranBookmarksList')), [second]);
  assert.deepEqual(JSON.parse(env.data.get('almuslim_quranBookmark')), second);
  assert.equal(env.homeBannerCalls.length, 1);
});

test('deleting the last remaining bookmark clears the active bookmark', () => {
  const env = createEnv([bm(10)], bm(10));

  env.context.deleteBookmark(10);

  assert.deepEqual(JSON.parse(env.data.get('almuslim_quranBookmarksList')), []);
  assert.equal(env.data.get('almuslim_quranBookmark'), undefined);
  assert.equal(env.homeBannerCalls.length, 1);
});

test('deleting a different bookmark leaves the active bookmark intact', () => {
  const first = bm(10);
  const second = bm(20);
  const env = createEnv([first, second], first);

  env.context.deleteBookmark(20);

  assert.deepEqual(JSON.parse(env.data.get('almuslim_quranBookmarksList')), [first]);
  assert.deepEqual(JSON.parse(env.data.get('almuslim_quranBookmark')), first);
});
