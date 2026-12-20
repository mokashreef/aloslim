'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

const flush = async () => {
  for (let i = 0; i < 6; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

function makeElement(id) {
  const classes = new Set();
  return {
    id,
    style: {},
    className: '',
    textContent: '',
    _innerHTML: '',
    _children: [],
    get innerHTML() {
      return this._innerHTML;
    },
    set innerHTML(value) {
      this._innerHTML = String(value);
      this._children = [];
    },
    appendChild(child) {
      this._children.push(child);
      return child;
    },
    setAttribute() {},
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

function createEnv() {
  const elements = new Map();
  for (const id of [
    'quran-loading',
    'quran-empty',
    'ayah-container',
    'quran-reader-box',
    'tafsir-modal-title',
    'tafsir-ayah-text',
    'tafsir-body-text',
    'tafsir-prev-btn',
    'tafsir-next-btn',
    'verse-search-results'
  ]) {
    elements.set(id, makeElement(id));
  }

  const storage = new Map();
  const timers = new Map();
  const pendingFetches = [];
  let nextTimerId = 1;

  const context = {
    console,
    Date,
    Math,
    JSON,
    Number,
    Promise,
    SURAHS_INDEX: [
      { n: 1, name: 'الفاتحة', type: 'مكية', ayahs: 7, page: 1 },
      { n: 2, name: 'البقرة', type: 'مدنية', ayahs: 286, page: 2 },
      { n: 3, name: 'آل عمران', type: 'مدنية', ayahs: 200, page: 50 }
    ],
    localStorage: {
      get length() {
        return storage.size;
      },
      key: (index) => [...storage.keys()][index] ?? null,
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key)
    },
    document: {
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
      createElement: () => makeElement('')
    },
    navigator: {},
    Audio: class {
      pause() {}
      play() {
        return Promise.resolve();
      }
    },
    showToast: () => {},
    showModal: () => {},
    closeModal: () => {},
    getIcon: () => '<svg></svg>',
    fetch: (url) => {
      const json = {};
      json.promise = new Promise((resolve, reject) => {
        json.resolve = resolve;
        json.reject = reject;
      });
      pendingFetches.push({ url: String(url), ...json });
      return Promise.resolve({ json: () => json.promise });
    },
    setTimeout: (fn) => {
      const id = nextTimerId++;
      timers.set(id, fn);
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    }
  };
  context.loadData = (key, fallback = null) => {
    const raw = storage.get(`almuslim_${key}`);
    return raw ? JSON.parse(raw) : fallback;
  };
  context.saveData = (key, value) => {
    storage.set(`almuslim_${key}`, JSON.stringify(value));
  };
  context.window = context;
  context.globalThis = context;

  const source = fs.readFileSync(path.join(ROOT, 'js', 'quran.js'), 'utf8');
  const exposed = source + `
;globalThis.__quran = {
  get currentSurahAyahs() { return currentSurahAyahs; },
  set currentSurahAyahs(value) { currentSurahAyahs = value; },
  get currentPageNumber() { return currentPageNumber; },
  get currentSurahNumber() { return currentSurahNumber; },
  loadPage,
  loadSurah,
  openAyahTafsir,
  searchQuranVerses
};`;
  vm.runInNewContext(exposed, context, { filename: 'quran.js' });

  return {
    context,
    elements,
    storage,
    pendingFetches,
    quran: context.__quran,
    runNextTimer() {
      const entry = timers.entries().next();
      if (entry.done) throw new Error('no pending timer');
      const [id, fn] = entry.value;
      timers.delete(id);
      fn();
    }
  };
}

function ayah(globalNumber, surahNumber, numberInSurah, page) {
  return {
    number: globalNumber,
    numberInSurah,
    page,
    juz: 1,
    hizbQuarter: 1,
    text: `نص الآية ${globalNumber}`,
    surah: { number: surahNumber, name: 'سورة' }
  };
}

test('a slower Quran page response cannot overwrite a newer page', async () => {
  const env = createEnv();
  env.context.loadPage(2);
  env.context.loadPage(3);
  assert.equal(env.pendingFetches.length, 2);

  env.pendingFetches[1].resolve({ code: 200, data: { ayahs: [ayah(300, 3, 1, 50)] } });
  await flush();
  assert.equal(env.quran.currentPageNumber, 3);
  assert.equal(env.quran.currentSurahAyahs[0].number, 300);

  env.pendingFetches[0].resolve({ code: 200, data: { ayahs: [ayah(200, 2, 1, 2)] } });
  await flush();
  assert.equal(env.quran.currentSurahAyahs[0].number, 300, 'stale page 2 response must be ignored');
});

test('a stale surah response cannot replace a newer page', async () => {
  const env = createEnv();
  env.context.loadSurah(2);
  env.context.loadPage(3);
  assert.equal(env.pendingFetches.length, 2);

  env.pendingFetches[1].resolve({ code: 200, data: { ayahs: [ayah(300, 3, 1, 50)] } });
  await flush();
  env.pendingFetches[0].resolve({ code: 200, data: { ayahs: [ayah(200, 2, 1, 2)] } });
  await flush();

  assert.equal(env.quran.currentPageNumber, 3);
  assert.equal(env.quran.currentSurahNumber, 3);
  assert.equal(env.quran.currentSurahAyahs[0].number, 300);
});

test('a stale load failure does not replace the loading state of the newest request', async () => {
  const env = createEnv();
  env.context.loadPage(4);
  env.context.loadPage(5);

  env.pendingFetches[0].reject(new Error('network down'));
  await flush();
  const empty = env.elements.get('quran-empty');
  assert.equal(empty.style.display, 'none');
  assert.doesNotMatch(empty.innerHTML, /تعذر تحميل/);

  env.pendingFetches[1].resolve({ code: 200, data: { ayahs: [ayah(500, 5, 1, 82)] } });
  await flush();
  assert.equal(env.quran.currentSurahAyahs[0].number, 500);
});

test('surah load failures are shown even when older ayahs are still in memory', async () => {
  const env = createEnv();
  env.quran.currentSurahAyahs = [ayah(100, 1, 1, 1)];
  env.context.loadSurah(2);
  env.pendingFetches[0].reject(new Error('offline'));
  await flush();

  const empty = env.elements.get('quran-empty');
  assert.equal(empty.style.display, 'flex');
  assert.match(empty.innerHTML, /تعذر تحميل السورة/);
  assert.equal(env.elements.get('quran-loading').style.display, 'none');
});

test('a slower tafsir response cannot overwrite the tafsir the user moved to', async () => {
  const env = createEnv();
  env.quran.currentSurahAyahs = [ayah(101, 2, 1, 2), ayah(102, 2, 2, 2)];
  env.context.openAyahTafsir(0);
  env.context.openAyahTafsir(1);
  assert.equal(env.pendingFetches.length, 2);

  env.pendingFetches[1].resolve({ code: 200, data: { text: 'تفسير الآية الثانية' } });
  await flush();
  const body = env.elements.get('tafsir-body-text');
  assert.equal(body.textContent, 'تفسير الآية الثانية');

  env.pendingFetches[0].resolve({ code: 200, data: { text: 'تفسير الآية الأولى' } });
  await flush();
  assert.equal(body.textContent, 'تفسير الآية الثانية');
});

test('a slower verse search cannot overwrite newer search results', async () => {
  const env = createEnv();
  env.context.searchQuranVerses('first');
  env.runNextTimer();
  env.context.searchQuranVerses('second');
  env.runNextTimer();
  assert.equal(env.pendingFetches.length, 2);

  const results = env.elements.get('verse-search-results');
  env.pendingFetches[1].resolve({
    code: 200,
    data: {
      count: 1,
      matches: [{ number: 202, surah: { number: 2 }, numberInSurah: 2, text: 'نتيجة ثانية' }]
    }
  });
  await flush();
  assert.equal(results._children.length, 1);
  assert.match(results._children[0].innerHTML, /نتيجة ثانية/);

  env.pendingFetches[0].resolve({
    code: 200,
    data: {
      count: 1,
      matches: [{ number: 201, surah: { number: 2 }, numberInSurah: 1, text: 'نتيجة أولى' }]
    }
  });
  await flush();
  assert.equal(results._children.length, 1);
  assert.match(results._children[0].innerHTML, /نتيجة ثانية/);
});
