'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function makeElement(id) {
  const classes = new Set();
  return {
    id,
    style: {},
    className: '',
    textContent: '',
    innerHTML: '',
    children: [],
    appendChild(child) {
      this.children.push(child);
      return child;
    },
    classList: {
      add: (...names) => names.forEach((name) => classes.add(name)),
      remove: (...names) => names.forEach((name) => classes.delete(name)),
      contains: (name) => classes.has(name)
    }
  };
}

function createEnv(sharedStorage = new Map()) {
  const elements = new Map();
  const getElement = (id) => {
    if (!elements.has(id)) elements.set(id, makeElement(id));
    return elements.get(id);
  };

  let geoRequest = null;
  const fetchUrls = [];

  const context = {
    console,
    Date,
    Math,
    JSON,
    Number,
    Intl,
    Promise,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    localStorage: {
      get length() {
        return sharedStorage.size;
      },
      key: (index) => [...sharedStorage.keys()][index] ?? null,
      getItem: (key) => (sharedStorage.has(key) ? sharedStorage.get(key) : null),
      setItem: (key, value) => sharedStorage.set(key, String(value)),
      removeItem: (key) => sharedStorage.delete(key)
    },
    document: {
      getElementById: getElement,
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: (tag) => makeElement(tag)
    },
    navigator: {
      geolocation: {
        getCurrentPosition: (success, error) => {
          geoRequest = { success, error };
        }
      }
    },
    ISLAMIC_CITIES: [
      { id: 'makkah', name: 'مكة المكرمة', country: 'السعودية', lat: 21.4225, lng: 39.8262, method: 'Makkah' },
      { id: 'cairo', name: 'القاهرة', country: 'مصر', lat: 30.0444, lng: 31.2357, method: 'Egypt' }
    ],
    getCityById: (id) => context.ISLAMIC_CITIES.find((city) => city.id === id) || context.ISLAMIC_CITIES[0],
    PrayTimes: {
      setMethod: () => {},
      setAsrMadhab: () => {},
      getTimes: () => ({
        Fajr: '05:00',
        Sunrise: '06:30',
        Dhuhr: '12:00',
        Asr: '15:15',
        Maghrib: '17:30',
        Isha: '19:00'
      })
    },
    getMethodNumberForAlAdhan: () => 4,
    fetch: (url) => {
      fetchUrls.push(String(url));
      return Promise.resolve({ json: () => Promise.resolve({ code: 500 }) });
    },
    getIcon: () => '<svg></svg>',
    formatTime12: (t) => t,
    showToast: () => {},
    showModal: () => {},
    closeModal: () => {},
    updateQiblaLocation: () => {}
  };
  context.loadData = (key, fallback = null) => {
    try {
      const raw = sharedStorage.get(`almuslim_${key}`);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  };
  context.saveData = (key, value) => {
    sharedStorage.set(`almuslim_${key}`, JSON.stringify(value));
  };
  context.window = context;
  context.globalThis = context;

  const source = fs.readFileSync(path.join(ROOT, 'js', 'home.js'), 'utf8');
  const exposed = source + `
;globalThis.__home = {
  get currentCoords() { return currentCoords; },
  loadSavedCity,
  useGpsLocation,
  selectCity,
  fetchPrayerTimes
};`;
  vm.runInNewContext(exposed, context, { filename: 'home.js' });

  return {
    context,
    elements,
    fetchUrls,
    home: context.__home,
    resolveGps(lat, lng) {
      assert.ok(geoRequest, 'geolocation request should be pending');
      geoRequest.success({ coords: { latitude: lat, longitude: lng } });
    }
  };
}

test('GPS location persists across reloads and drives prayer times', () => {
  const storage = new Map();
  const first = createEnv(storage);
  first.home.loadSavedCity();
  assert.equal(first.elements.get('current-city-name').textContent, 'مكة المكرمة');

  first.home.useGpsLocation();
  first.resolveGps(31.5017, 34.4668);
  assert.equal(first.elements.get('current-city-name').textContent, 'موقعي الحالي');
  assert.equal(storage.has('almuslim_gpsLocation'), true);

  const second = createEnv(storage);
  second.home.loadSavedCity();
  assert.equal(second.elements.get('current-city-name').textContent, 'موقعي الحالي');
  assert.equal(second.elements.get('sidebar-city-name').textContent, 'موقعي الحالي');
  assert.equal(second.home.currentCoords.lat, 31.5017);
  assert.equal(second.home.currentCoords.lng, 34.4668);

  second.home.fetchPrayerTimes();
  assert.equal(second.fetchUrls.length, 1);
  assert.match(second.fetchUrls[0], /latitude=31\.5017&longitude=34\.4668/);
});

test('choosing a city after GPS clears the saved GPS coordinates', () => {
  const storage = new Map();
  const first = createEnv(storage);
  first.home.useGpsLocation();
  first.resolveGps(31.5017, 34.4668);

  first.home.selectCity('cairo');
  assert.equal(storage.has('almuslim_gpsLocation'), false);
  assert.equal(storage.get('almuslim_selected_city'), 'cairo');

  const second = createEnv(storage);
  second.home.loadSavedCity();
  assert.match(second.elements.get('current-city-name').textContent, /القاهرة/);
  assert.equal(second.home.currentCoords.lat, 30.0444);
  assert.equal(second.home.currentCoords.lng, 31.2357);

  second.home.fetchPrayerTimes();
  assert.match(second.fetchUrls[0], /latitude=30\.0444&longitude=31\.2357/);
});

test('corrupt or out-of-range saved GPS coordinates fall back to Makkah', () => {
  const storage = new Map();
  storage.set('almuslim_gpsLocation', '{"lat":999,"lng":10}');
  const env = createEnv(storage);
  env.home.loadSavedCity();
  assert.equal(env.elements.get('current-city-name').textContent, 'مكة المكرمة');
  assert.equal(env.home.currentCoords.lat, 21.4225);
  assert.equal(env.home.currentCoords.lng, 39.8262);

  storage.set('almuslim_gpsLocation', '{not-json');
  const broken = createEnv(storage);
  broken.home.loadSavedCity();
  assert.equal(broken.elements.get('current-city-name').textContent, 'مكة المكرمة');
  assert.equal(broken.home.currentCoords.lat, 21.4225);
});
