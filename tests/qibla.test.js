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
    textContent: '',
    innerHTML: '',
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
    'compass-dial-ring',
    'qibla-compass-needle',
    'compass-live-heading',
    'compass-sensor-notice',
    'qibla-status-text',
    'qibla-degree-val',
    'qibla-direction-name',
    'qibla-distance-val'
  ]) {
    elements.set(id, createElement(id));
  }

  const listeners = new Map();
  const timers = new Map();
  let nextTimerId = 1;
  const storage = new Map();

  const context = {
    console,
    Math,
    JSON,
    Number,
    localStorage: {
      getItem: (key) => (storage.has(key) ? storage.get(key) : null),
      setItem: (key, value) => storage.set(key, String(value)),
      removeItem: (key) => storage.delete(key)
    },
    document: {
      getElementById: (id) => elements.get(id) || null,
      querySelectorAll: () => [],
      querySelector: () => null,
      addEventListener: () => {},
      createElement: () => createElement('')
    },
    navigator: {
      geolocation: {
        getCurrentPosition: () => {}
      }
    },
    DeviceOrientationEvent: function DeviceOrientationEvent() {},
    showToast: () => {},
    setTimeout: (fn, ms) => {
      const id = nextTimerId++;
      timers.set(id, { fn, ms });
      return id;
    },
    clearTimeout: (id) => {
      timers.delete(id);
    }
  };
  context.window = context;
  context.globalThis = context;

  context.addEventListener = (type, fn, capture) => {
    const list = listeners.get(type) || [];
    list.push({ fn, capture });
    listeners.set(type, list);
  };
  context.removeEventListener = (type, fn, capture) => {
    const list = listeners.get(type) || [];
    listeners.set(type, list.filter((item) => item.fn !== fn || item.capture !== capture));
  };

  function run(file) {
    const source = fs.readFileSync(path.join(ROOT, 'js', file), 'utf8');
    vm.runInNewContext(source, context, { filename: file });
  }

  return {
    context,
    elements,
    listeners,
    timers,
    run,
    count(type) {
      return (listeners.get(type) || []).length;
    },
    dispatch(type, event) {
      for (const item of [...(listeners.get(type) || [])]) item.fn(event);
    },
    fireTimers() {
      for (const [id, timer] of [...timers]) {
        timers.delete(id);
        timer.fn();
      }
    }
  };
}

test('starting the compass sensor twice registers each listener only once', () => {
  const env = createEnv();
  env.run('qibla.js');

  env.context.calculateQiblaValues(30, 31, 'القاهرة');
  env.context.startOrientationSensor();
  env.context.startOrientationSensor();
  env.context.startOrientationSensor();

  assert.equal(env.count('deviceorientation'), 1);
  assert.equal(env.count('deviceorientationabsolute'), 1);

  env.dispatch('deviceorientation', { alpha: 90 });
  assert.equal(env.elements.get('compass-dial-ring').style.transform, 'rotate(-270deg)');
  assert.match(env.elements.get('compass-live-heading').textContent, /270°/);
  assert.equal(env.elements.get('compass-sensor-notice').style.display, 'none');
});

test('sensor notice appears only when no heading event arrives', () => {
  const env = createEnv();
  env.run('qibla.js');

  env.context.startOrientationSensor();
  assert.notEqual(env.elements.get('compass-sensor-notice').style.display, 'block');
  env.fireTimers();
  assert.equal(env.elements.get('compass-sensor-notice').style.display, 'block');

  const other = createEnv();
  other.run('qibla.js');
  other.context.startOrientationSensor();
  other.dispatch('deviceorientationabsolute', { webkitCompassHeading: 45 });
  assert.equal(other.timers.size, 0, 'valid heading clears the pending notice timer');
  assert.match(other.elements.get('compass-live-heading').textContent, /45°/);
  assert.equal(other.elements.get('compass-sensor-notice').style.display, 'none');
});

test('orientation events without a usable heading are ignored', () => {
  const env = createEnv();
  env.run('qibla.js');
  env.context.startOrientationSensor();

  env.dispatch('deviceorientation', { alpha: null });
  env.dispatch('deviceorientation', {});

  assert.equal(env.elements.get('compass-live-heading').textContent, '');
  env.fireTimers();
  assert.equal(env.elements.get('compass-sensor-notice').style.display, 'block');
});

test('stopping the sensor removes both listeners and allows a clean restart', () => {
  const env = createEnv();
  env.run('qibla.js');
  env.context.startOrientationSensor();

  env.context.stopOrientationSensor();
  assert.equal(env.count('deviceorientation'), 0);
  assert.equal(env.count('deviceorientationabsolute'), 0);
  assert.equal(env.timers.size, 0);

  env.context.startOrientationSensor();
  assert.equal(env.count('deviceorientation'), 1);
  assert.equal(env.count('deviceorientationabsolute'), 1);
});

test('navigating away from the More page stops the compass sensor', () => {
  const env = createEnv();
  env.run('qibla.js');
  env.run('app.js');
  env.context.startOrientationSensor();
  assert.equal(env.count('deviceorientation'), 1);

  env.context.navigateTo('home');
  assert.equal(env.count('deviceorientation'), 0);
  assert.equal(env.count('deviceorientationabsolute'), 0);
});
