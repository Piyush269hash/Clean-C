'use strict';

require('dotenv').config();

const express = require('express');
const path = require('node:path');

const PORT = Number.parseInt(process.env.PORT || '3000', 10);
const ACCESS_TOKEN = (process.env.MAPBOX_ACCESS_TOKEN || '').trim();
const DISPLAY_TOKEN = (process.env.MAPBOX_PUBLIC_TOKEN || '').trim();
// Only a public (pk.) token is ever sent to the browser.
const PUBLIC_MAP_TOKEN = DISPLAY_TOKEN.startsWith('pk.') ? DISPLAY_TOKEN : '';

const DIRECTIONS_ROOT = 'https://api.mapbox.com/directions/v5/mapbox';
const GEOCODING_ROOT = 'https://api.mapbox.com/geocoding/v5/mapbox.places';
const REQUEST_TIMEOUT_MS = 12000;
const MAP_STYLE = process.env.MAPBOX_MAP_STYLE || 'mapbox://styles/mapbox/light-v11';

const PROFILES = {
  driving: {
    id: 'driving',
    label: 'Driving (standard)',
    trafficAware: false,
  },
  'driving-traffic': {
    id: 'driving-traffic',
    label: 'Driving (traffic-aware)',
    trafficAware: true,
  },
};

class RequestError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'RequestError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

function asyncHandler(handler) {
  return (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function redact(text) {
  if (!text) return '';
  const withoutQueryToken = String(text).replace(/access_token=[^&\s]+/gi, 'access_token=[redacted]');
  return ACCESS_TOKEN ? withoutQueryToken.split(ACCESS_TOKEN).join('[redacted]') : withoutQueryToken;
}

function requireAccessToken() {
  if (!ACCESS_TOKEN) {
    throw new RequestError(
      503,
      'missing_token',
      'MAPBOX_ACCESS_TOKEN is not configured on the server. Add it to .env and restart the server.',
      {
        instructions: [
          'Copy .env.example to .env if .env does not exist yet.',
          'Set MAPBOX_ACCESS_TOKEN to a Mapbox access token with Directions and Geocoding access.',
          'Restart the server with npm start (or npm run dev).',
        ],
      },
    );
  }
}

function readCoordinate(raw, label, min, max) {
  if (raw === null || raw === undefined || raw === '') {
    throw new RequestError(400, 'invalid_coordinates', `${label} is required.`);
  }
  const value = typeof raw === 'number' ? raw : Number(String(raw).trim());
  if (!Number.isFinite(value)) {
    throw new RequestError(400, 'invalid_coordinates', `${label} must be a number.`);
  }
  if (value < min || value > max) {
    throw new RequestError(400, 'invalid_coordinates', `${label} must be between ${min} and ${max}.`);
  }
  return value;
}

function readLocation(raw, label) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RequestError(400, 'invalid_location', `${label} is required as { lat, lng }.`);
  }
  return {
    lat: readCoordinate(raw.lat, `${label} latitude`, -90, 90),
    lng: readCoordinate(raw.lng, `${label} longitude`, -180, 180),
  };
}

async function readJsonBody(response) {
  const raw = await response.text();
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function callMapbox(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'application/json' },
    });
    const payload = await readJsonBody(response);
    return { response, payload };
  } catch (error) {
    if (error && error.name === 'AbortError') {
      throw new RequestError(504, 'upstream_timeout', 'Mapbox did not answer in time. Try the request again.');
    }
    throw new RequestError(502, 'upstream_unreachable', 'Could not reach the Mapbox API. Check the server network connection.');
  } finally {
    clearTimeout(timer);
  }
}

function upstreamError(response, payload, profile) {
  const fallback = `Mapbox returned HTTP ${response.status}.`;
  const message = payload && typeof payload.message === 'string' ? payload.message : fallback;
  return new RequestError(502, 'mapbox_request_failed', redact(message), {
    upstreamStatus: response.status,
    mapboxCode: payload && typeof payload.code === 'string' ? payload.code : null,
    profile,
  });
}

function geocodeQuery(raw) {
  const query = typeof raw === 'string' ? raw.trim() : '';
  if (query.length < 2) {
    throw new RequestError(400, 'invalid_query', 'Enter at least 2 characters to search for an address.');
  }
  if (query.length > 160) {
    throw new RequestError(400, 'invalid_query', 'Search text must be 160 characters or fewer.');
  }
  return query;
}

function readLimit(raw) {
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return 5;
  return Math.min(Math.max(parsed, 1), 10);
}

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '16kb' }));

app.use('/api', (req, res, next) => {
  res.set('cache-control', 'no-store');
  next();
});

app.use((req, res, next) => {
  const startedAt = Date.now();
  res.on('finish', () => {
    // Path only: query strings and bodies are never logged.
    const ms = Date.now() - startedAt;
    console.log(`[eta-lab] ${req.method} ${req.path} -> ${res.statusCode} (${ms}ms)`);
  });
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/health', (req, res) => {
  res.json({ ok: true, service: 'mapbox-eta-lab' });
});

app.get('/api/config', (req, res) => {
  res.json({
    hasAccessToken: Boolean(ACCESS_TOKEN),
    hasMapToken: Boolean(PUBLIC_MAP_TOKEN),
    mapToken: PUBLIC_MAP_TOKEN || null,
    mapStyle: MAP_STYLE,
    profiles: Object.values(PROFILES).map((profile) => ({ ...profile })),
  });
});

app.get('/api/geocode', asyncHandler(async (req, res) => {
  requireAccessToken();
  const query = geocodeQuery(req.query.q);
  const limit = readLimit(req.query.limit);

  const params = new URLSearchParams({
    autocomplete: 'true',
    limit: String(limit),
    language: 'en',
    access_token: ACCESS_TOKEN,
  });
  const url = `${GEOCODING_ROOT}/${encodeURIComponent(query)}.json?${params.toString()}`;

  const { response, payload } = await callMapbox(url);
  if (!response.ok) throw upstreamError(response, payload, 'geocoding');

  const features = Array.isArray(payload && payload.features) ? payload.features : [];
  const results = features
    .filter((feature) => feature && Array.isArray(feature.center) && feature.center.length >= 2)
    .map((feature) => ({
      id: typeof feature.id === 'string' ? feature.id : null,
      name: typeof feature.place_name === 'string' ? feature.place_name : String(feature.text || ''),
      text: typeof feature.text === 'string' ? feature.text : '',
      lat: feature.center[1],
      lng: feature.center[0],
    }));

  res.json({ query, results });
}));

app.post('/api/route', asyncHandler(async (req, res) => {
  requireAccessToken();

  const body = req.body && typeof req.body === 'object' ? req.body : {};
  const profile = typeof body.profile === 'string' ? body.profile : 'driving';
  if (!Object.prototype.hasOwnProperty.call(PROFILES, profile)) {
    throw new RequestError(400, 'unsupported_profile', 'Profile must be "driving" or "driving-traffic".');
  }

  const origin = readLocation(body.origin, 'Origin');
  const destination = readLocation(body.destination, 'Destination');
  if (origin.lat === destination.lat && origin.lng === destination.lng) {
    throw new RequestError(400, 'identical_locations', 'Origin and destination are the same point.');
  }

  // Mapbox expects longitude,latitude pairs separated by semicolons.
  const coordinates = `${origin.lng},${origin.lat};${destination.lng},${destination.lat}`;
  const params = new URLSearchParams({
    overview: 'full',
    geometries: 'geojson',
    steps: 'false',
    alternatives: 'false',
    access_token: ACCESS_TOKEN,
  });
  const url = `${DIRECTIONS_ROOT}/${profile}/${coordinates}?${params.toString()}`;

  const { response, payload } = await callMapbox(url);
  if (!response.ok) throw upstreamError(response, payload, profile);

  const route = payload && Array.isArray(payload.routes) ? payload.routes[0] : null;
  if (!route || typeof route.distance !== 'number' || typeof route.duration !== 'number') {
    throw new RequestError(502, 'mapbox_no_route', 'Mapbox returned no usable route for these coordinates.', {
      upstreamStatus: response.status,
      mapboxCode: payload && payload.code ? payload.code : null,
      profile,
    });
  }

  const geometry = route.geometry && route.geometry.type === 'LineString' && Array.isArray(route.geometry.coordinates)
    ? route.geometry
    : null;

  res.json({
    profile,
    profileLabel: PROFILES[profile].label,
    trafficAware: PROFILES[profile].trafficAware,
    requestedAt: new Date().toISOString(),
    upstreamStatus: response.status,
    distanceMeters: route.distance,
    distanceKm: round(route.distance / 1000, 2),
    durationSeconds: route.duration,
    durationMin: round(route.duration / 60, 1),
    geometry,
    weight: typeof route.weight === 'number' ? route.weight : null,
    requestId: payload && typeof payload.uuid === 'string' ? payload.uuid : null,
    apiMessage: payload && typeof payload.message === 'string' ? payload.message : null,
  });
}));

app.use('/api', (req, res) => {
  res.status(404).json({ error: { code: 'not_found', message: 'Unknown API endpoint.' } });
});

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error);

  if (error instanceof RequestError) {
    res.status(error.status).json({
      error: {
        code: error.code,
        message: error.message,
        ...(error.details ? { details: error.details } : {}),
      },
    });
    return;
  }

  if (error && error.type === 'entity.parse.failed') {
    res.status(400).json({ error: { code: 'invalid_json', message: 'Request body must be valid JSON.' } });
    return;
  }

  // Log only the error type: messages can contain request URLs.
  console.error(`[eta-lab] unexpected error: ${(error && error.name) || 'Error'}`);
  res.status(500).json({ error: { code: 'internal_error', message: 'Unexpected server error.' } });
});

app.listen(PORT, () => {
  console.log(`[eta-lab] Mapbox vs Google Maps ETA Lab listening on http://localhost:${PORT}`);
  console.log(`[eta-lab] MAPBOX_ACCESS_TOKEN is ${ACCESS_TOKEN ? 'configured' : 'MISSING (add it to .env)'}.`);
  if (DISPLAY_TOKEN && !PUBLIC_MAP_TOKEN) {
    console.warn('[eta-lab] MAPBOX_PUBLIC_TOKEN is ignored: it must be a public token starting with "pk.".');
  }
  if (PUBLIC_MAP_TOKEN) {
    console.log('[eta-lab] Map preview token is available to the browser (public pk. token).');
  }
});
