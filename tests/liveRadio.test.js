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
  let html = '';
  return {
    id,
    style: {},
    className: '',
    textContent: '',
    get innerHTML() {
      return html;
    },
    set innerHTML(value) {
      html = String(value);
      this.children = [];
    },
    value: '80',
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

function createEnv() {
  const elements = new Map();
  for (const id of [
    'radio-stations-list',
    'live-now-playing-title',
    'live-waveform',
    'live-volume-slider'
  ]) {
    elements.set(id, makeElement(id));
  }
  elements.get('live-waveform').classList.add('paused');

  const pendingPlays = [];
  const toasts = [];
  let playCalls = 0;

  class FakeAudio {
    constructor() {
      this.paused = true;
      this.src = '';
      this.volume = 1;
      this.onerror = null;
    }
    play() {
      playCalls++;
      this.paused = false;
      return new Promise((resolve, reject) => {
        pendingPlays.push({
          resolve: () => {
            this.paused = false;
            resolve();
          },
          reject: () => {
            this.paused = true;
            reject(new Error('play blocked'));
          }
        });
      });
    }
    pause() {
      this.paused = true;
    }
  }

  const context = {
    console,
    Math,
    JSON,
    Date,
    localStorage: {
      getItem: () => null,
      setItem: () => {},
      removeItem: () => {}
    },
    document: {
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: (tag) => makeElement(tag)
    },
    Audio: FakeAudio,
    getIcon: (icon) => `<svg data-icon="${icon}"></svg>`,
    showToast: (msg, icon) => toasts.push({ msg, icon })
  };
  context.window = context;
  context.globalThis = context;

  const source = fs.readFileSync(path.join(ROOT, 'js', 'live.js'), 'utf8');
  const exposed = source + `
;globalThis.__live = {
  get liveAudio() { return liveAudio; },
  get currentStationId() { return currentStationId; },
  toggleStation,
  initLive
};`;
  vm.runInNewContext(exposed, context, { filename: 'live.js' });

  const container = elements.get('radio-stations-list');
  return {
    context,
    elements,
    pendingPlays,
    toasts,
    container,
    live: context.__live,
    clickStation(index) {
      container.children[index].onclick();
    },
    cardIsPlaying(index) {
      return /data-icon="pause"/.test(container.children[index].innerHTML)
        && / active/.test(container.children[index].className);
    },
    getPlayCalls: () => playCalls
  };
}

test('resuming the same station updates title, waveform and card icon after play resolves', async () => {
  const env = createEnv();
  env.live.initLive();
  assert.equal(env.container.children.length, 10);

  env.clickStation(0);
  assert.equal(env.getPlayCalls(), 1);
  env.pendingPlays[0].resolve();
  await flush();

  assert.equal(env.elements.get('live-now-playing-title').textContent, 'إذاعة القرآن الكريم العامة');
  assert.equal(env.elements.get('live-waveform').classList.contains('paused'), false);
  assert.equal(env.cardIsPlaying(0), true);

  env.clickStation(0);
  assert.equal(env.live.liveAudio.paused, true);
  assert.equal(env.elements.get('live-waveform').classList.contains('paused'), true);
  assert.equal(env.cardIsPlaying(0), false);

  env.clickStation(0);
  assert.equal(env.getPlayCalls(), 2);
  env.pendingPlays[1].resolve();
  await flush();

  assert.equal(env.elements.get('live-now-playing-title').textContent, 'إذاعة القرآن الكريم العامة');
  assert.equal(env.elements.get('live-waveform').classList.contains('paused'), false);
  assert.equal(env.cardIsPlaying(0), true);
});

test('a rejected play resets the station UI and a retry can succeed', async () => {
  const env = createEnv();
  env.live.initLive();

  env.clickStation(0);
  env.pendingPlays[0].reject();
  await flush();

  assert.equal(env.elements.get('live-now-playing-title').textContent, 'تعذر تشغيل البث');
  assert.equal(env.elements.get('live-waveform').classList.contains('paused'), true);
  assert.equal(env.cardIsPlaying(0), false);
  assert.equal(env.toasts.length, 1);
  assert.match(env.toasts[0].msg, /تعذر الاتصال/);

  env.clickStation(0);
  assert.equal(env.getPlayCalls(), 2);
  env.pendingPlays[1].resolve();
  await flush();

  assert.equal(env.elements.get('live-now-playing-title').textContent, 'إذاعة القرآن الكريم العامة');
  assert.equal(env.cardIsPlaying(0), true);
});

test('pausing while a resume is pending prevents the late resolution from showing playing', async () => {
  const env = createEnv();
  env.live.initLive();

  env.clickStation(0);
  env.pendingPlays[0].resolve();
  await flush();
  env.clickStation(0);
  assert.equal(env.live.liveAudio.paused, true);

  env.clickStation(0);
  assert.equal(env.getPlayCalls(), 2);
  env.clickStation(0);
  assert.equal(env.live.liveAudio.paused, true);

  env.pendingPlays[1].resolve();
  await flush();

  assert.equal(env.elements.get('live-waveform').classList.contains('paused'), true);
  assert.equal(env.cardIsPlaying(0), false);
});

test('switching stations ignores a slower play result from the previous station', async () => {
  const env = createEnv();
  env.live.initLive();

  env.clickStation(0);
  env.clickStation(1);
  assert.equal(env.getPlayCalls(), 2);
  assert.equal(env.live.currentStationId, 'alafasy-radio');

  env.pendingPlays[1].resolve();
  await flush();
  assert.equal(env.elements.get('live-now-playing-title').textContent, 'مشاري بن راشد العفاسي');
  assert.equal(env.cardIsPlaying(1), true);
  assert.equal(env.cardIsPlaying(0), false);

  env.pendingPlays[0].reject();
  await flush();
  assert.equal(env.elements.get('live-now-playing-title').textContent, 'مشاري بن راشد العفاسي');
  assert.equal(env.toasts.length, 1, 'stale failure must not show a toast');
  assert.match(env.toasts[0].msg, /تم بدء البث/);
});

test('stream error stops the playing UI for the active station', async () => {
  const env = createEnv();
  env.live.initLive();

  env.clickStation(2);
  env.pendingPlays[0].resolve();
  await flush();
  assert.equal(env.cardIsPlaying(2), true);

  env.live.liveAudio.onerror();
  assert.equal(env.elements.get('live-waveform').classList.contains('paused'), true);
  assert.equal(env.cardIsPlaying(2), false);
  assert.match(env.toasts[env.toasts.length - 1].msg, /انقطع البث/);
});
