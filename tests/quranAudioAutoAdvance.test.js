'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

const flush = async () => {
  for (let i = 0; i < 8; i++) {
    await new Promise((resolve) => setImmediate(resolve));
  }
};

function makeElement(id) {
  const classes = new Set();
  const el = {
    id,
    style: {},
    className: '',
    textContent: '',
    innerHTML: '',
    value: '',
    disabled: false,
    children: [],
    selectedOptions: [{ text: 'مشاري العفاسي' }],
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    setAttribute() {},
    scrollIntoView() {},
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
  return el;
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

function createEnv() {
  const elements = new Map();
  const getElement = (id) => {
    if (id === 'reciter-select') {
      if (!elements.has(id)) {
        const select = makeElement(id);
        select.value = 'ar.alafasy';
        elements.set(id, select);
      }
      return elements.get(id);
    }
    if (!elements.has(id)) elements.set(id, makeElement(id));
    return elements.get(id);
  };

  const storage = new Map();
  const pendingFetches = [];
  const audioInstances = [];
  let plays = 0;

  class FakeAudio {
    constructor() {
      this.src = '';
      this.playbackRate = 1;
      this.duration = 0;
      this.currentTime = 0;
      audioInstances.push(this);
    }
    play() {
      plays++;
      return Promise.resolve();
    }
    pause() {}
  }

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
      getElementById: getElement,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
      createElement: (tag) => makeElement(tag)
    },
    navigator: {},
    Audio: FakeAudio,
    showToast: () => {},
    showModal: () => {},
    closeModal: () => {},
    getIcon: (icon) => `<svg data-icon="${icon}"></svg>`,
    fetch: (url) => {
      const entry = { url: String(url) };
      entry.promise = new Promise((resolve, reject) => {
        entry.resolve = resolve;
        entry.reject = reject;
      });
      pendingFetches.push(entry);
      return Promise.resolve({ json: () => entry.promise });
    },
    setTimeout,
    clearTimeout
  };
  context.loadData = (key, fallback = null) => {
    try {
      const raw = storage.get(`almuslim_${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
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
  set currentPageNumber(value) { currentPageNumber = value; },
  get currentAyahIndex() { return currentAyahIndex; },
  set currentAyahIndex(value) { currentAyahIndex = value; },
  get isAudioPlaying() { return isAudioPlaying; },
  get quranViewMode() { return quranViewMode; },
  set quranViewMode(value) { quranViewMode = value; },
  get audio() { return quranAudio; },
  loadPage,
  playFromAyah,
  playCurrentAyah,
  closeAudioPlayer,
  toggleAudioPlay
};`;
  vm.runInNewContext(exposed, context, { filename: 'quran.js' });

  return {
    context,
    storage,
    pendingFetches,
    elements,
    quran: context.__quran,
    getPlays: () => plays
  };
}

test('auto-advance waits for the next page to load before playing it', async () => {
  const env = createEnv();
  env.quran.currentPageNumber = 1;
  env.quran.currentSurahAyahs = [ayah(100, 1, 7, 1)];
  env.quran.playFromAyah(0);
  assert.equal(env.getPlays(), 1);
  assert.match(env.quran.audio.src, /\/100\.mp3$/);

  env.quran.audio.onended();
  assert.equal(env.pendingFetches.length, 1);
  assert.match(env.pendingFetches[0].url, /\/page\/2\//);

  await flush();
  assert.equal(env.getPlays(), 1, 'must not replay the old page while page 2 is still loading');
  assert.match(env.quran.audio.src, /\/100\.mp3$/);

  env.pendingFetches[0].resolve({ code: 200, data: { ayahs: [ayah(200, 2, 1, 2)] } });
  await flush();

  assert.equal(env.getPlays(), 2);
  assert.match(env.quran.audio.src, /\/200\.mp3$/);
  assert.equal(env.quran.currentAyahIndex, 0);
  assert.equal(env.quran.currentSurahAyahs[0].number, 200);
});

test('closing the player cancels a pending auto-advance', async () => {
  const env = createEnv();
  env.quran.currentPageNumber = 1;
  env.quran.currentSurahAyahs = [ayah(100, 1, 7, 1)];
  env.quran.playFromAyah(0);

  env.quran.audio.onended();
  await flush();
  env.quran.closeAudioPlayer();

  env.pendingFetches[0].resolve({ code: 200, data: { ayahs: [ayah(200, 2, 1, 2)] } });
  await flush();

  assert.equal(env.getPlays(), 1, 'no playback starts after closing the player');
  assert.equal(env.quran.isAudioPlaying, false);
});

test('pausing during a pending auto-advance prevents surprise playback', async () => {
  const env = createEnv();
  env.quran.currentPageNumber = 1;
  env.quran.currentSurahAyahs = [ayah(100, 1, 7, 1)];
  env.quran.playFromAyah(0);

  env.quran.audio.onended();
  await flush();
  env.quran.toggleAudioPlay();
  assert.equal(env.quran.isAudioPlaying, false);

  env.pendingFetches[0].resolve({ code: 200, data: { ayahs: [ayah(200, 2, 1, 2)] } });
  await flush();

  assert.equal(env.getPlays(), 1);
  assert.equal(env.quran.isAudioPlaying, false);
});

test('manual navigation during auto-advance wins over the stale page load', async () => {
  const env = createEnv();
  env.quran.currentPageNumber = 1;
  env.quran.currentSurahAyahs = [ayah(100, 1, 7, 1)];
  env.quran.playFromAyah(0);

  env.quran.audio.onended();
  await flush();
  env.context.loadPage(50);
  assert.equal(env.pendingFetches.length, 2);

  env.pendingFetches[1].resolve({ code: 200, data: { ayahs: [ayah(500, 3, 1, 50)] } });
  await flush();
  env.pendingFetches[0].resolve({ code: 200, data: { ayahs: [ayah(200, 2, 1, 2)] } });
  await flush();

  assert.equal(env.quran.currentPageNumber, 50);
  assert.equal(env.quran.currentSurahAyahs[0].number, 500);
  assert.equal(env.getPlays(), 1);
  assert.equal(env.quran.isAudioPlaying, false);
});

test('auto-advance from a cached next page starts playing right away', async () => {
  const env = createEnv();
  env.storage.set('almuslim_quran_page_2', JSON.stringify([ayah(200, 2, 1, 2)]));
  env.quran.currentPageNumber = 1;
  env.quran.currentSurahAyahs = [ayah(100, 1, 7, 1)];
  env.quran.playFromAyah(0);

  env.quran.audio.onended();
  await flush();

  assert.equal(env.pendingFetches.length, 0);
  assert.equal(env.getPlays(), 2);
  assert.match(env.quran.audio.src, /\/200\.mp3$/);
});

test('auto-advance failure stops playback state instead of playing stale ayahs', async () => {
  const env = createEnv();
  env.quran.currentPageNumber = 1;
  env.quran.currentSurahAyahs = [ayah(100, 1, 7, 1)];
  env.quran.playFromAyah(0);

  env.quran.audio.onended();
  await flush();
  env.pendingFetches[0].reject(new Error('offline'));
  await flush();

  assert.equal(env.getPlays(), 1);
  assert.equal(env.quran.isAudioPlaying, false);
  assert.match(env.elements.get('audio-play-toggle-btn').innerHTML, /data-icon="play"/);
});
