'use strict';

/*
 * Mapbox vs Google Maps ETA Lab — browser app.
 *
 * Pure helpers are exported at the bottom when running under Node so the
 * comparison math, Google Maps link, CSV builder and storage parser can be
 * smoke-tested without a browser.
 */

const STORAGE_KEY = 'etaLab.tests.v1';
const MAX_TESTS = 500;
const MAX_NAME_LENGTH = 220;
const MAPBOX_GL_VERSION = 'v3.6.0';

// ---------------------------------------------------------------------------
// Pure helpers
// ---------------------------------------------------------------------------

function toNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * ETA difference = Mapbox ETA - Google ETA.
 * Percentage is only defined when the Google ETA is a positive number.
 */
function computeComparison(mapboxEtaMin, googleEtaMin) {
  const mapbox = toNumber(mapboxEtaMin);
  const google = toNumber(googleEtaMin);
  if (mapbox === null || google === null || google <= 0) {
    return { diffMin: null, diffPct: null };
  }
  const diffMin = Math.round((mapbox - google) * 10) / 10;
  const diffPct = Math.round(((mapbox - google) / google) * 1000) / 10;
  return { diffMin, diffPct };
}

/** Google Maps directions URL built from exact coordinates (lat,lng order). */
function buildGoogleMapsUrl(origin, destination) {
  if (!origin || !destination) return null;
  const originValue = `${origin.lat},${origin.lng}`;
  const destinationValue = `${destination.lat},${destination.lng}`;
  return `https://www.google.com/maps/dir/?api=1&origin=${originValue}&destination=${destinationValue}&travelmode=driving`;
}

function csvEscape(value) {
  if (value === null || value === undefined) return '';
  const text = String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function buildCsv(tests) {
  const headers = [
    'saved_at',
    'origin_name',
    'origin_lat',
    'origin_lng',
    'destination_name',
    'destination_lat',
    'destination_lng',
    'profile',
    'traffic_aware',
    'mapbox_eta_min',
    'mapbox_distance_km',
    'google_eta_min',
    'google_distance_km',
    'eta_diff_min',
    'eta_diff_pct',
  ];
  const rows = Array.isArray(tests) ? tests : [];
  const lines = [headers.join(',')];
  rows.forEach((test) => {
    lines.push([
      test.createdAt,
      test.originName,
      test.originLat,
      test.originLng,
      test.destinationName,
      test.destinationLat,
      test.destinationLng,
      test.profile,
      test.trafficAware,
      test.mapboxEtaMin,
      test.mapboxDistanceKm,
      test.googleEtaMin,
      test.googleDistanceKm,
      test.etaDiffMin,
      test.etaDiffPct,
    ].map(csvEscape).join(','));
  });
  return lines.join('\r\n');
}

function createTestRecord({ id, createdAt, origin, destination, route, googleEtaMin, googleDistanceKm }) {
  const comparison = computeComparison(route.durationMin, googleEtaMin);
  const googleDistance = toNumber(googleDistanceKm);
  return {
    id: String(id),
    createdAt,
    originName: String(origin.name || '').slice(0, MAX_NAME_LENGTH),
    originLat: origin.lat,
    originLng: origin.lng,
    destinationName: String(destination.name || '').slice(0, MAX_NAME_LENGTH),
    destinationLat: destination.lat,
    destinationLng: destination.lng,
    profile: route.profile,
    profileLabel: route.profileLabel,
    trafficAware: Boolean(route.trafficAware),
    mapboxEtaMin: route.durationMin,
    mapboxDistanceKm: route.distanceKm,
    googleEtaMin: toNumber(googleEtaMin),
    googleDistanceKm: googleDistance,
    etaDiffMin: comparison.diffMin,
    etaDiffPct: comparison.diffPct,
  };
}

function parseSavedTests(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') return [];
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  return parsed.filter((item) => (
    item
    && typeof item === 'object'
    && typeof item.id === 'string'
    && typeof item.createdAt === 'string'
    && Number.isFinite(Number(item.originLat))
    && Number.isFinite(Number(item.originLng))
    && Number.isFinite(Number(item.destinationLat))
    && Number.isFinite(Number(item.destinationLng))
    && Number.isFinite(Number(item.mapboxEtaMin))
  ));
}

function formatDelta(value) {
  const number = toNumber(value);
  if (number === null) return '—';
  if (number === 0) return '±0 min';
  const sign = number > 0 ? '+' : '−';
  return `${sign}${Math.abs(number).toFixed(1)} min`;
}

function formatPct(value) {
  const number = toNumber(value);
  if (number === null) return '—';
  if (number === 0) return '0%';
  const sign = number > 0 ? '+' : '−';
  return `${sign}${Math.abs(number).toFixed(1)}%`;
}

// ---------------------------------------------------------------------------
// Browser-only code
// ---------------------------------------------------------------------------

const el = (id) => document.getElementById(id);

let state = {
  config: null,
  origin: null,
  destination: null,
  profile: 'driving',
  route: null,
  routeError: null,
  routeLoading: false,
};

const searchControllers = { origin: null, destination: null };
let mapInstance = null;
let mapMarkers = [];
let mapboxLoader = null;

function setState(patch) {
  state = { ...state, ...patch };
}

function makeId() {
  if (window.crypto && typeof window.crypto.randomUUID === 'function') {
    return window.crypto.randomUUID();
  }
  return `test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function formatDateTime(iso) {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? String(iso) : date.toLocaleString();
}

function samePoint(origin, destination) {
  return Boolean(origin && destination && origin.lat === destination.lat && origin.lng === destination.lng);
}

function validateCoordinateInput(raw, min, max, label) {
  if (raw === '') return { value: null, error: `${label} is required.` };
  const value = Number(raw);
  if (!Number.isFinite(value)) return { value: null, error: `${label} must be a number.` };
  if (value < min || value > max) {
    return { value: null, error: `${label} must be between ${min} and ${max}.` };
  }
  return { value, error: null };
}

function readJson(response) {
  return response.json().catch(() => null);
}

// ---------------------------------------------------------------- rendering

function renderLocations() {
  ['origin', 'destination'].forEach((role) => {
    const location = state[role];
    el(`${role}-selected`).textContent = location ? location.name : 'Not set';
    el(`${role}-coords`).textContent = location
      ? `${location.lat.toFixed(5)}, ${location.lng.toFixed(5)}`
      : '';
  });
}

function renderProfileNote() {
  const trafficAware = state.profile === 'driving-traffic';
  el('profile-note').textContent = trafficAware
    ? 'Traffic-aware profile: Mapbox is asked to account for traffic. Coverage and quality vary by region, so a result here is not a guarantee of real-world conditions.'
    : 'Standard driving profile: this route is not traffic-aware, even if the road is congested right now.';
}

function renderRouteAvailability() {
  const ready = Boolean(state.origin && state.destination) && !state.routeLoading;
  el('route-btn').disabled = !ready;
  if (state.routeLoading) {
    el('route-hint').textContent = 'Requesting route from the local server…';
  } else if (!state.origin || !state.destination) {
    el('route-hint').textContent = 'Select an origin and a destination first.';
  } else if (samePoint(state.origin, state.destination)) {
    el('route-hint').textContent = 'Origin and destination are the same point.';
  } else {
    el('route-hint').textContent = 'Ready. The server calls Mapbox with the secret token.';
  }
}

function errorTitle(code) {
  switch (code) {
    case 'missing_token': return 'Mapbox token missing';
    case 'mapbox_request_failed': return 'Mapbox rejected the request';
    case 'mapbox_no_route': return 'No route returned';
    case 'upstream_timeout': return 'Mapbox timed out';
    case 'upstream_unreachable': return 'Could not reach Mapbox';
    case 'validation_error': return 'Check the route inputs';
    case 'network_error': return 'Local server unreachable';
    default: return 'Request failed';
  }
}

function renderRouteSection() {
  const status = el('route-status');
  const stats = el('route-stats');
  const geometryNote = el('stat-geometry');
  const errorBox = el('route-error');
  const retryButton = el('retry-driving');

  errorBox.hidden = true;
  retryButton.hidden = true;

  if (state.routeLoading) {
    status.hidden = false;
    status.className = 'route-status is-loading';
    status.textContent = 'Requesting route from Mapbox…';
    stats.hidden = true;
    geometryNote.hidden = true;
    return;
  }

  if (state.routeError) {
    status.hidden = false;
    status.className = 'route-status';
    status.textContent = 'No Mapbox route to display.';
    stats.hidden = true;
    geometryNote.hidden = true;

    errorBox.hidden = false;
    el('route-error-title').textContent = errorTitle(state.routeError.code);
    const upstream = state.routeError.upstreamStatus
      ? ` (Mapbox HTTP ${state.routeError.upstreamStatus})`
      : '';
    el('route-error-message').textContent = `${state.routeError.message}${upstream}`;
    retryButton.hidden = state.profile !== 'driving-traffic';
    return;
  }

  if (!state.route) {
    status.hidden = false;
    status.className = 'route-status';
    status.textContent = 'No route requested yet.';
    stats.hidden = true;
    geometryNote.hidden = true;
    return;
  }

  const route = state.route;
  status.hidden = false;
  status.className = 'route-status';
  status.textContent = `Route received from Mapbox. Requested ${formatDateTime(route.requestedAt)}.`;
  stats.hidden = false;
  el('stat-distance').textContent = `${Number(route.distanceKm).toFixed(2)} km`;
  el('stat-duration').textContent = `${Number(route.durationMin).toFixed(1)} min`;
  el('stat-profile').textContent = route.profileLabel;
  el('stat-traffic').textContent = route.trafficAware
    ? 'Traffic-aware profile'
    : 'Standard profile — no traffic data';
  el('stat-time').textContent = formatDateTime(route.requestedAt);
  el('stat-http').textContent = `HTTP ${route.upstreamStatus}`;

  geometryNote.hidden = false;
  geometryNote.textContent = route.geometry
    ? `Route geometry: ${route.geometry.type} with ${route.geometry.coordinates.length} points (longitude,latitude order, overview=full).`
    : 'Mapbox did not return route geometry for this request.';
}

function renderGooglePanel() {
  const url = buildGoogleMapsUrl(state.origin, state.destination);
  el('google-open').disabled = !url;
  el('google-url').textContent = url || 'Select origin and destination to build the link.';
}

function comparisonClass(value) {
  const number = toNumber(value);
  if (number === null) return '';
  if (number > 0) return 'delta-up';
  if (number < 0) return 'delta-down';
  return 'delta-flat';
}

/**
 * Adds a delta class only when one applies. `classList.add('')` throws a
 * DOMException, so an unknown delta must stay unclassed.
 */
function applyDeltaClass(cell, value) {
  const className = comparisonClass(value);
  if (className) cell.classList.add(className);
}

function renderComparison() {
  const body = el('comparison-body');
  body.replaceChildren();

  if (!state.route) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 7;
    cell.className = 'empty-cell';
    cell.textContent = 'Request a Mapbox route and enter the Google Maps ETA to compare.';
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  const route = state.route;
  const googleEta = toNumber(el('google-eta').value);
  const googleDistance = toNumber(el('google-distance').value);
  const comparison = computeComparison(route.durationMin, googleEta);

  const row = document.createElement('tr');
  const values = [
    route.profileLabel,
    `${Number(route.distanceKm).toFixed(2)} km`,
    `${Number(route.durationMin).toFixed(1)} min`,
    googleDistance === null ? '—' : `${googleDistance.toFixed(2)} km`,
    googleEta === null || googleEta <= 0 ? '—' : `${googleEta.toFixed(1)} min`,
    formatDelta(comparison.diffMin),
    formatPct(comparison.diffPct),
  ];

  values.forEach((value, index) => {
    const cell = document.createElement('td');
    cell.textContent = value;
    if (index >= 4) cell.classList.add('num');
    if (index === 5) applyDeltaClass(cell, comparison.diffMin);
    if (index === 6) applyDeltaClass(cell, comparison.diffPct);
    row.appendChild(cell);
  });

  body.appendChild(row);
}

function renderSaveState() {
  const googleEta = toNumber(el('google-eta').value);
  const canSave = Boolean(state.route) && googleEta !== null && googleEta > 0 && !state.routeLoading;
  el('save-test').disabled = !canSave;

  if (!state.route) {
    el('save-note').textContent = 'Request a Mapbox route first.';
  } else if (googleEta === null || googleEta <= 0) {
    el('save-note').textContent = 'Enter the Google Maps ETA (greater than zero) to save a comparison.';
  } else {
    el('save-note').textContent = 'Saves this comparison to this browser only.';
  }
}

function renderHistory() {
  const tests = loadTests();
  const body = el('history-body');
  body.replaceChildren();

  el('history-count').textContent = `${tests.length} saved test${tests.length === 1 ? '' : 's'}`;

  if (tests.length === 0) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = 10;
    cell.className = 'empty-cell';
    cell.textContent = 'No saved tests yet. Request a route, enter the Google Maps values, then press Save test.';
    row.appendChild(cell);
    body.appendChild(row);
    return;
  }

  tests.forEach((test) => {
    const row = document.createElement('tr');

    const dateCell = document.createElement('td');
    dateCell.textContent = formatDateTime(test.createdAt);
    row.appendChild(dateCell);

    const routeCell = document.createElement('td');
    routeCell.className = 'route-cell';
    routeCell.textContent = `${test.originName} → ${test.destinationName}`;
    routeCell.title = [
      `Origin: ${test.originName} (${test.originLat}, ${test.originLng})`,
      `Destination: ${test.destinationName} (${test.destinationLat}, ${test.destinationLng})`,
    ].join('\n');
    row.appendChild(routeCell);

    const profileCell = document.createElement('td');
    profileCell.textContent = test.profile;
    row.appendChild(profileCell);

    const numericValues = [
      `${Number(test.mapboxEtaMin).toFixed(1)} min`,
      `${Number(test.mapboxDistanceKm).toFixed(2)} km`,
      `${Number(test.googleEtaMin).toFixed(1)} min`,
      toNumber(test.googleDistanceKm) === null ? '—' : `${Number(test.googleDistanceKm).toFixed(2)} km`,
      formatDelta(test.etaDiffMin),
      formatPct(test.etaDiffPct),
    ];

    numericValues.forEach((value, index) => {
      const cell = document.createElement('td');
      cell.className = 'num';
      cell.textContent = value;
      if (index === 4) applyDeltaClass(cell, test.etaDiffMin);
      if (index === 5) applyDeltaClass(cell, test.etaDiffPct);
      row.appendChild(cell);
    });

    const actionCell = document.createElement('td');
    const deleteButton = document.createElement('button');
    deleteButton.type = 'button';
    deleteButton.className = 'btn btn-danger-ghost table-btn';
    deleteButton.textContent = 'Delete';
    deleteButton.setAttribute('data-delete-id', test.id);
    actionCell.appendChild(deleteButton);
    row.appendChild(actionCell);

    body.appendChild(row);
  });
}

function renderAll() {
  renderLocations();
  renderProfileNote();
  renderRouteAvailability();
  renderRouteSection();
  renderGooglePanel();
  renderComparison();
  renderSaveState();
}

// ------------------------------------------------------------------- storage

function loadTests() {
  try {
    return parseSavedTests(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return [];
  }
}

function persistTests(tests) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(tests.slice(0, MAX_TESTS)));
    return true;
  } catch {
    return false;
  }
}

// -------------------------------------------------------------------- search

function selectLocation(role, location, fromSearch) {
  const lat = Number(location.lat);
  const lng = Number(location.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;

  const name = String(location.name || `${lat.toFixed(5)}, ${lng.toFixed(5)}`).slice(0, MAX_NAME_LENGTH);
  setState({ [role]: { name, lat, lng }, route: null, routeError: null });

  el(`${role}-lat`).value = String(lat);
  el(`${role}-lng`).value = String(lng);
  el(`${role}-error`).textContent = '';

  if (fromSearch) {
    el(`${role}-query`).value = name;
    el(`${role}-results`).hidden = true;
    el(`${role}-search-note`).textContent = 'Selected from search results.';
  } else {
    el(`${role}-query`).value = '';
    el(`${role}-search-note`).textContent = 'Location set from coordinates.';
  }

  renderAll();
  void updateMap();
}

function renderSearchResults(role, results) {
  const list = el(`${role}-results`);
  list.replaceChildren();

  results.forEach((result) => {
    const item = document.createElement('li');
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'result-item';
    button.appendChild(document.createTextNode(result.name || `${result.lat}, ${result.lng}`));

    const coords = document.createElement('span');
    coords.className = 'result-coords';
    coords.textContent = `${Number(result.lat).toFixed(5)}, ${Number(result.lng).toFixed(5)}`;
    button.appendChild(coords);

    button.addEventListener('click', () => selectLocation(role, result, true));
    item.appendChild(button);
    list.appendChild(item);
  });

  list.hidden = results.length === 0;
}

async function searchAddress(role, event) {
  event.preventDefault();

  const query = el(`${role}-query`).value.trim();
  const note = el(`${role}-search-note`);
  const results = el(`${role}-results`);

  if (query.length < 2) {
    note.textContent = 'Type at least 2 characters to search.';
    note.classList.add('is-error');
    return;
  }

  if (searchControllers[role]) searchControllers[role].abort();
  const controller = new AbortController();
  searchControllers[role] = controller;

  note.classList.remove('is-error');
  note.textContent = 'Searching Mapbox Geocoding…';
  results.hidden = true;

  try {
    const response = await fetch(`/api/geocode?q=${encodeURIComponent(query)}&limit=5`, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    const payload = await readJson(response);

    if (!response.ok) {
      throw new Error(payload?.error?.message || `Address search failed with HTTP ${response.status}.`);
    }

    const found = Array.isArray(payload?.results) ? payload.results : [];
    if (found.length === 0) {
      note.textContent = 'No matching places found. Try a more specific address.';
      return;
    }

    renderSearchResults(role, found);
    note.textContent = `${found.length} result${found.length === 1 ? '' : 's'} found. Pick one to set the location.`;
  } catch (error) {
    if (error && error.name === 'AbortError') return;
    note.textContent = error instanceof TypeError
      ? 'Could not reach the local server. Is npm start still running?'
      : error.message;
    note.classList.add('is-error');
  } finally {
    if (searchControllers[role] === controller) searchControllers[role] = null;
  }
}

function applyCoordinates(role) {
  const errorEl = el(`${role}-error`);
  errorEl.textContent = '';

  const lat = validateCoordinateInput(el(`${role}-lat`).value.trim(), -90, 90, 'Latitude');
  const lng = validateCoordinateInput(el(`${role}-lng`).value.trim(), -180, 180, 'Longitude');
  const error = lat.error || lng.error;

  if (error) {
    errorEl.textContent = error;
    return;
  }

  selectLocation(role, {
    name: `${lat.value.toFixed(5)}, ${lng.value.toFixed(5)}`,
    lat: lat.value,
    lng: lng.value,
  }, false);
}

// -------------------------------------------------------------------- routing

async function requestRoute() {
  if (state.routeLoading) return;

  if (!state.origin || !state.destination) {
    setState({ route: null, routeError: { code: 'validation_error', message: 'Select an origin and a destination first.' } });
    renderRouteSection();
    return;
  }

  if (samePoint(state.origin, state.destination)) {
    setState({ route: null, routeError: { code: 'validation_error', message: 'Origin and destination are the same point.' } });
    renderRouteSection();
    return;
  }

  setState({ routeLoading: true, routeError: null });
  renderRouteAvailability();
  renderRouteSection();
  renderSaveState();

  // Only the transport is inside the try block: a bug while rendering must
  // surface as a real error, not as a fake "server unreachable" message.
  let outcome;
  try {
    const response = await fetch('/api/route', {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify({
        origin: { lat: state.origin.lat, lng: state.origin.lng },
        destination: { lat: state.destination.lat, lng: state.destination.lng },
        profile: state.profile,
      }),
    });
    const payload = await readJson(response);

    if (!response.ok) {
      const apiError = payload?.error || {};
      outcome = {
        route: null,
        routeError: {
          code: apiError.code || 'request_failed',
          message: apiError.message || `Server returned HTTP ${response.status}.`,
          upstreamStatus: apiError.details?.upstreamStatus ?? null,
        },
      };
    } else {
      outcome = { route: payload, routeError: null };
    }
  } catch {
    outcome = {
      route: null,
      routeError: {
        code: 'network_error',
        message: 'Could not reach the local server. Is npm start still running?',
      },
    };
  }

  setState({ routeLoading: false, ...outcome });
  renderRouteAvailability();
  renderRouteSection();
  renderComparison();
  renderSaveState();
  if (state.route) void updateMap();
}

// ------------------------------------------------------------------------ map

function setMapNote(text) {
  el('map-note').textContent = text;
}

function loadMapboxGl() {
  if (window.mapboxgl) return Promise.resolve(true);
  if (mapboxLoader) return mapboxLoader;

  mapboxLoader = new Promise((resolve) => {
    const stylesheet = document.createElement('link');
    stylesheet.rel = 'stylesheet';
    stylesheet.href = `https://api.mapbox.com/mapbox-gl-js/${MAPBOX_GL_VERSION}/mapbox-gl.css`;
    document.head.appendChild(stylesheet);

    const script = document.createElement('script');
    script.src = `https://api.mapbox.com/mapbox-gl-js/${MAPBOX_GL_VERSION}/mapbox-gl.js`;
    script.async = true;
    script.onload = () => resolve(Boolean(window.mapboxgl));
    script.onerror = () => resolve(false);
    document.head.appendChild(script);
  });

  return mapboxLoader;
}

function drawRoute(geometry) {
  if (!mapInstance) return;

  mapMarkers.forEach((marker) => marker.remove());
  mapMarkers = [];

  if (mapInstance.getLayer('eta-route-line')) mapInstance.removeLayer('eta-route-line');
  if (mapInstance.getSource('eta-route')) mapInstance.removeSource('eta-route');

  mapInstance.addSource('eta-route', {
    type: 'geojson',
    data: { type: 'Feature', properties: {}, geometry },
  });
  mapInstance.addLayer({
    id: 'eta-route-line',
    type: 'line',
    source: 'eta-route',
    layout: { 'line-join': 'round', 'line-cap': 'round' },
    paint: { 'line-color': '#177a4c', 'line-width': 4, 'line-opacity': 0.85 },
  });

  mapMarkers.push(new window.mapboxgl.Marker({ color: '#1d2420' })
    .setLngLat([state.origin.lng, state.origin.lat])
    .addTo(mapInstance));
  mapMarkers.push(new window.mapboxgl.Marker({ color: '#177a4c' })
    .setLngLat([state.destination.lng, state.destination.lat])
    .addTo(mapInstance));

  const bounds = new window.mapboxgl.LngLatBounds();
  geometry.coordinates.forEach((coordinate) => bounds.extend(coordinate));
  mapInstance.fitBounds(bounds, { padding: 44, duration: 0 });
}

async function updateMap() {
  const mapEl = el('map');
  const geometry = state.route && state.route.geometry;

  if (!state.config || !state.config.mapToken) {
    mapEl.hidden = true;
    setMapNote('Map preview is off. Add MAPBOX_PUBLIC_TOKEN (a public pk. token) to .env and restart to enable it. Route results do not need the map.');
    return;
  }

  if (!geometry || !Array.isArray(geometry.coordinates) || geometry.coordinates.length < 2) {
    mapEl.hidden = true;
    setMapNote('Map preview appears after Mapbox returns route geometry.');
    return;
  }

  const loaded = await loadMapboxGl();
  if (!loaded) {
    mapEl.hidden = true;
    setMapNote('Mapbox GL JS could not load (offline or blocked). Route results above are still valid.');
    return;
  }

  mapEl.hidden = false;

  try {
    if (!mapInstance) {
      mapInstance = new window.mapboxgl.Map({
        container: 'map',
        style: state.config.mapStyle,
        accessToken: state.config.mapToken,
        center: geometry.coordinates[0],
        zoom: 10,
      });

      mapInstance.on('error', () => {
        setMapNote('Map preview reported an error. Check the public token, its URL restrictions, and style permissions. Route results are unaffected.');
      });

      await new Promise((resolve) => {
        if (mapInstance.loaded()) {
          resolve();
          return;
        }
        const timer = setTimeout(resolve, 10000);
        mapInstance.once('load', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }

    mapInstance.resize();
    drawRoute(geometry);
    setMapNote('Map preview uses the route geometry returned by Mapbox (longitude,latitude). Results above do not depend on it.');
  } catch {
    mapEl.hidden = true;
    setMapNote('Map preview could not start in this browser. Route results above are still valid.');
  }
}

// -------------------------------------------------------------- save / export

function saveCurrentTest() {
  if (!state.route || !state.origin || !state.destination) {
    el('save-note').textContent = 'Request a Mapbox route first.';
    return;
  }

  const googleEta = toNumber(el('google-eta').value);
  if (googleEta === null || googleEta <= 0) {
    el('save-note').textContent = 'Enter the Google Maps ETA (greater than zero) before saving.';
    return;
  }

  const record = createTestRecord({
    id: makeId(),
    createdAt: new Date().toISOString(),
    origin: state.origin,
    destination: state.destination,
    route: state.route,
    googleEtaMin: googleEta,
    googleDistanceKm: toNumber(el('google-distance').value),
  });

  const saved = persistTests([record, ...loadTests()]);
  if (!saved) {
    el('save-note').textContent = 'Browser storage is blocked or full, so the test was not saved.';
    return;
  }

  el('save-note').textContent = `Saved at ${formatDateTime(record.createdAt)} in this browser.`;
  renderHistory();
}

function exportCsv() {
  const tests = loadTests();
  if (tests.length === 0) {
    el('history-count').textContent = 'No saved tests to export yet.';
    setTimeout(renderHistory, 2500);
    return;
  }

  const blob = new Blob([buildCsv(tests)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `eta-lab-tests-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ------------------------------------------------------------------- start-up

async function loadConfig() {
  try {
    const response = await fetch('/api/config', { headers: { accept: 'application/json' } });
    if (!response.ok) throw new Error(`Config request failed with HTTP ${response.status}.`);

    const payload = await response.json();
    // Treat anything that is not an object as a malformed response.
    const config = payload && typeof payload === 'object' && !Array.isArray(payload) ? payload : null;
    if (!config) throw new Error('Config response was not an object.');

    setState({ config });

    if (!config.hasAccessToken) {
      el('token-banner').hidden = false;
    }
    renderRouteSection();
    void updateMap();
  } catch {
    const banner = el('token-banner');
    banner.hidden = false;
    banner.replaceChildren();
    const title = document.createElement('strong');
    title.textContent = 'Could not load server configuration.';
    const detail = document.createElement('span');
    detail.textContent = 'The local server may not be running. Start it with npm start, then reload this page.';
    banner.append(title, detail);
  }
}

function attachEvents() {
  ['origin', 'destination'].forEach((role) => {
    el(`${role}-search-form`).addEventListener('submit', (event) => searchAddress(role, event));
    el(`${role}-apply`).addEventListener('click', () => applyCoordinates(role));
  });

  el('profile').addEventListener('change', (event) => {
    setState({ profile: event.target.value, route: null, routeError: null });
    renderProfileNote();
    renderRouteAvailability();
    renderRouteSection();
    renderComparison();
    renderSaveState();
    void updateMap();
  });

  el('route-btn').addEventListener('click', () => void requestRoute());

  el('retry-driving').addEventListener('click', () => {
    el('profile').value = 'driving';
    setState({ profile: 'driving', routeError: null });
    renderProfileNote();
    renderRouteAvailability();
    renderRouteSection();
    void requestRoute();
  });

  el('google-open').addEventListener('click', () => {
    const url = buildGoogleMapsUrl(state.origin, state.destination);
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  });

  el('google-eta').addEventListener('input', () => {
    renderComparison();
    renderSaveState();
  });
  el('google-distance').addEventListener('input', () => {
    renderComparison();
    renderSaveState();
  });

  el('save-test').addEventListener('click', saveCurrentTest);
  el('export-csv').addEventListener('click', exportCsv);

  el('clear-history').addEventListener('click', () => {
    const tests = loadTests();
    if (tests.length === 0) return;
    const confirmed = window.confirm(`Delete all ${tests.length} saved test${tests.length === 1 ? '' : 's'}? This cannot be undone.`);
    if (!confirmed) return;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Storage may be blocked; nothing to clear.
    }
    renderHistory();
  });

  el('history-body').addEventListener('click', (event) => {
    const button = event.target.closest('button[data-delete-id]');
    if (!button) return;
    const id = button.getAttribute('data-delete-id');
    persistTests(loadTests().filter((test) => test.id !== id));
    renderHistory();
  });
}

function init() {
  attachEvents();
  renderAll();
  renderHistory();
  void loadConfig();
}

const EtaLab = {
  computeComparison,
  buildGoogleMapsUrl,
  buildCsv,
  csvEscape,
  createTestRecord,
  parseSavedTests,
  formatDelta,
  formatPct,
  comparisonClass,
  applyDeltaClass,
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = EtaLab;
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  window.EtaLab = EtaLab;
  if (document.getElementById('route-btn')) {
    document.addEventListener('DOMContentLoaded', init);
  }
}
