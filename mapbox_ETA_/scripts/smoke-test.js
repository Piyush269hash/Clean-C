'use strict';

/*
 * Local verification script — no test framework, no network to Mapbox required.
 *
 * It does three things:
 *   1. Exercises the pure helpers in public/app.js (comparison maths, Google
 *      Maps link, CSV builder, storage parser).
 *   2. Boots server.js twice (fake token, then no token) and checks the HTTP
 *      contract: validation, error shapes, missing-token behaviour.
 *   3. Confirms the secret token never appears in the files we serve.
 *
 * Run with: npm test
 */

const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const FAKE_TOKEN = 'pk.fake-token-for-local-tests';
const serverEntry = path.join(ROOT, 'server.js');

let passed = 0;
const failures = [];

function check(name, fn) {
  try {
    fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.log(`  FAIL ${name}`);
    console.log(`       ${error.message}`);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`  ok   ${name}`);
  } catch (error) {
    failures.push({ name, error });
    console.log(`  FAIL ${name}`);
    console.log(`       ${error.message}`);
  }
}

// ------------------------------------------------------------ pure client code

function testClientHelpers() {
  console.log('\nClient helpers (public/app.js)');
  const EtaLab = require(path.join(ROOT, 'public', 'app.js'));

  check('ETA difference is Mapbox minus Google', () => {
    const { diffMin } = EtaLab.computeComparison(24, 20);
    assert.equal(diffMin, 4);
  });

  check('ETA difference is negative when Mapbox is faster', () => {
    const { diffMin } = EtaLab.computeComparison(18, 24);
    assert.equal(diffMin, -6);
  });

  check('Percentage uses the Google ETA as denominator', () => {
    const { diffPct } = EtaLab.computeComparison(24, 20);
    assert.equal(diffPct, 20);
  });

  check('Percentage is null when Google ETA is zero', () => {
    const { diffMin, diffPct } = EtaLab.computeComparison(24, 0);
    assert.equal(diffPct, null);
    assert.equal(diffMin, null);
  });

  check('Comparison is null when Google ETA is missing', () => {
    const { diffMin, diffPct } = EtaLab.computeComparison(24, '');
    assert.equal(diffMin, null);
    assert.equal(diffPct, null);
  });

  check('Google Maps link uses lat,lng coordinates and driving mode', () => {
    const url = EtaLab.buildGoogleMapsUrl({ lat: 26.9124, lng: 75.7873 }, { lat: 26.9239, lng: 75.8267 });
    assert.ok(url.startsWith('https://www.google.com/maps/dir/?api=1&'));
    assert.ok(url.includes('origin=26.9124,75.7873'));
    assert.ok(url.includes('destination=26.9239,75.8267'));
    assert.ok(url.includes('travelmode=driving'));
  });

  check('Google Maps link is null without both points', () => {
    assert.equal(EtaLab.buildGoogleMapsUrl(null, { lat: 1, lng: 2 }), null);
  });

  check('CSV escapes commas and quotes', () => {
    assert.equal(EtaLab.csvEscape('plain'), 'plain');
    assert.equal(EtaLab.csvEscape('a,b'), '"a,b"');
    assert.equal(EtaLab.csvEscape('say "hi"'), '"say ""hi"""');
  });

  const record = EtaLab.createTestRecord({
    id: 'test-1',
    createdAt: '2026-01-01T10:00:00.000Z',
    origin: { name: 'Jaipur Railway Station', lat: 26.9189, lng: 75.7885 },
    destination: { name: 'Hawa Mahal', lat: 26.9239, lng: 75.8267 },
    route: { profile: 'driving', profileLabel: 'Driving (standard)', trafficAware: false, durationMin: 21.5, distanceKm: 8.42 },
    googleEtaMin: 18,
    googleDistanceKm: 8.1,
  });

  check('Saved record keeps the fields the history table needs', () => {
    assert.equal(record.originName, 'Jaipur Railway Station');
    assert.equal(record.mapboxEtaMin, 21.5);
    assert.equal(record.mapboxDistanceKm, 8.42);
    assert.equal(record.etaDiffMin, 3.5);
    assert.equal(record.etaDiffPct, 19.4);
  });

  check('CSV export has one header row plus one row per test', () => {
    const lines = EtaLab.buildCsv([record]).split('\r\n');
    assert.equal(lines.length, 2);
    assert.ok(lines[0].startsWith('saved_at,origin_name,origin_lat'));
    assert.ok(lines[1].includes('Jaipur Railway Station'));
    assert.ok(lines[1].includes('21.5'));
  });

  check('Storage parser rejects junk and keeps valid rows', () => {
    assert.deepEqual(EtaLab.parseSavedTests('not json'), []);
    assert.deepEqual(EtaLab.parseSavedTests('{"nope":true}'), []);
    assert.equal(EtaLab.parseSavedTests(JSON.stringify([record])).length, 1);
    assert.equal(EtaLab.parseSavedTests(JSON.stringify([record, { id: 5 }])).length, 1);
  });

  check('Empty storage string yields an empty list', () => {
    assert.deepEqual(EtaLab.parseSavedTests(''), []);
  });

  check('Delta formatting labels positive and negative values', () => {
    assert.equal(EtaLab.formatDelta(4), '+4.0 min');
    assert.equal(EtaLab.formatDelta(-4), '−4.0 min');
    assert.equal(EtaLab.formatDelta(null), '—');
    assert.equal(EtaLab.formatPct(20), '+20.0%');
    assert.equal(EtaLab.formatPct(-12.5), '−12.5%');
  });

  // Regression: classList.add('') throws a DOMException. An unknown delta
  // (no Google ETA yet) must leave the cell unclassed instead of breaking
  // the whole route-success render path.
  check('Unknown delta applies no CSS class and never calls add("")', () => {
    assert.equal(EtaLab.comparisonClass(null), '');

    const added = [];
    const cell = {
      classList: {
        add(name) {
          if (!name) throw new Error('empty class token');
          added.push(name);
        },
      },
    };

    EtaLab.applyDeltaClass(cell, null);
    EtaLab.applyDeltaClass(cell, '');
    EtaLab.applyDeltaClass(cell, NaN);
    assert.deepEqual(added, []);

    EtaLab.applyDeltaClass(cell, 3.5);
    EtaLab.applyDeltaClass(cell, -3.5);
    EtaLab.applyDeltaClass(cell, 0);
    assert.deepEqual(added, ['delta-up', 'delta-down', 'delta-flat']);
  });
}

// ------------------------------------------------------------- HTTP contract

function startServer(env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [serverEntry], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    let output = '';
    const timer = setTimeout(() => {
      child.kill();
      reject(new Error(`Server did not start in time. Output:\n${output}`));
    }, 15000);

    child.stdout.on('data', (chunk) => {
      output += chunk.toString();
      if (output.includes('listening on')) {
        clearTimeout(timer);
        resolve({ child, output: () => output });
      }
    });
    child.stderr.on('data', (chunk) => {
      output += chunk.toString();
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`Server exited early with code ${code}. Output:\n${output}`));
    });
  });
}

function stopServer(child) {
  return new Promise((resolve) => {
    child.once('exit', () => resolve());
    child.kill();
  });
}

async function request(base, route, options) {
  const response = await fetch(base + route, options);
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  return { status: response.status, body, headers: response.headers };
}

async function testServerWithFakeToken() {
  console.log('\nHTTP contract (server running with a placeholder token)');
  const port = 3987;
  const base = `http://127.0.0.1:${port}`;
  const { child, output } = await startServer({
    PORT: String(port),
    MAPBOX_ACCESS_TOKEN: FAKE_TOKEN,
    MAPBOX_PUBLIC_TOKEN: '',
  });

  try {
    await checkAsync('GET /api/health returns ok', async () => {
      const res = await request(base, '/api/health');
      assert.equal(res.status, 200);
      assert.equal(res.body.ok, true);
    });

    await checkAsync('GET /api/config reports the token without leaking it', async () => {
      const res = await request(base, '/api/config');
      assert.equal(res.status, 200);
      assert.equal(res.body.hasAccessToken, true);
      assert.equal(res.body.mapToken, null);
      assert.equal(JSON.stringify(res.body).includes(FAKE_TOKEN), false);
    });

    await checkAsync('GET /api/config lists both routing profiles', async () => {
      const res = await request(base, '/api/config');
      const ids = res.body.profiles.map((profile) => profile.id);
      assert.deepEqual(ids.sort(), ['driving', 'driving-traffic']);
      const standard = res.body.profiles.find((profile) => profile.id === 'driving');
      assert.equal(standard.trafficAware, false);
    });

    await checkAsync('POST /api/route rejects out-of-range latitude', async () => {
      const res = await request(base, '/api/route', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ origin: { lat: 999, lng: 75 }, destination: { lat: 26.9, lng: 75.8 } }),
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'invalid_coordinates');
    });

    await checkAsync('POST /api/route rejects out-of-range longitude', async () => {
      const res = await request(base, '/api/route', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ origin: { lat: 26.9, lng: 400 }, destination: { lat: 26.9, lng: 75.8 } }),
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'invalid_coordinates');
    });

    await checkAsync('POST /api/route rejects non-numeric coordinates', async () => {
      const res = await request(base, '/api/route', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ origin: { lat: 'abc', lng: 'def' }, destination: { lat: 26.9, lng: 75.8 } }),
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'invalid_coordinates');
    });

    await checkAsync('POST /api/route rejects identical points', async () => {
      const res = await request(base, '/api/route', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ origin: { lat: 26.9, lng: 75.8 }, destination: { lat: 26.9, lng: 75.8 } }),
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'identical_locations');
    });

    await checkAsync('POST /api/route rejects an unsupported profile', async () => {
      const res = await request(base, '/api/route', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ profile: 'walking', origin: { lat: 26.9, lng: 75.8 }, destination: { lat: 26.5, lng: 75.5 } }),
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'unsupported_profile');
    });

    await checkAsync('POST /api/route rejects malformed JSON', async () => {
      const res = await request(base, '/api/route', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{"origin": ',
      });
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'invalid_json');
    });

    await checkAsync('GET /api/geocode rejects a too-short query', async () => {
      const res = await request(base, '/api/geocode?q=a');
      assert.equal(res.status, 400);
      assert.equal(res.body.error.code, 'invalid_query');
    });

    await checkAsync('A real upstream call is attempted and its failure is reported, not invented', async () => {
      const res = await request(base, '/api/route', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ profile: 'driving', origin: { lat: 26.9189, lng: 75.7885 }, destination: { lat: 26.9239, lng: 75.8267 } }),
      });
      // The placeholder token cannot authenticate, so Mapbox answers with an
      // error. What matters: nothing is made up, and the status is surfaced.
      assert.equal(res.status, 502);
      assert.equal(res.body.error.code, 'mapbox_request_failed');
      assert.equal(typeof res.body.error.details.upstreamStatus, 'number');
      assert.equal(res.body.error.details.upstreamStatus, 401);
      assert.equal('distanceKm' in res.body, false);
    });

    await checkAsync('Unknown API routes return a JSON 404', async () => {
      const res = await request(base, '/api/nope');
      assert.equal(res.status, 404);
      assert.equal(res.body.error.code, 'not_found');
    });

    await checkAsync('The secret token is not printed in server logs', async () => {
      assert.equal(output().includes(FAKE_TOKEN), false);
    });

    await checkAsync('Frontend is served from public/', async () => {
      const res = await fetch(`${base}/`);
      const html = await res.text();
      assert.equal(res.status, 200);
      assert.ok(html.includes('Mapbox vs Google Maps ETA Lab'));
      assert.equal(html.includes(FAKE_TOKEN), false);
    });
  } finally {
    await stopServer(child);
  }
}

async function testServerWithoutToken() {
  console.log('\nMissing-token behaviour (no MAPBOX_ACCESS_TOKEN)');
  const port = 3988;
  const base = `http://127.0.0.1:${port}`;
  const { child } = await startServer({
    PORT: String(port),
    MAPBOX_ACCESS_TOKEN: '',
    MAPBOX_PUBLIC_TOKEN: '',
  });

  try {
    await checkAsync('The server still starts and reports the missing token', async () => {
      const res = await request(base, '/api/config');
      assert.equal(res.status, 200);
      assert.equal(res.body.hasAccessToken, false);
    });

    await checkAsync('GET /api/geocode returns 503 with setup instructions', async () => {
      const res = await request(base, '/api/geocode?q=jaipur');
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, 'missing_token');
      assert.ok(Array.isArray(res.body.error.details.instructions));
      assert.ok(res.body.error.details.instructions.length >= 2);
    });

    await checkAsync('POST /api/route returns 503 instead of crashing', async () => {
      const res = await request(base, '/api/route', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ origin: { lat: 26.9, lng: 75.8 }, destination: { lat: 26.5, lng: 75.5 } }),
      });
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, 'missing_token');
    });
  } finally {
    await stopServer(child);
  }
}

// ------------------------------------------------------------ static scanning

function scanFrontendForToken() {
  console.log('\nStatic checks');

  check('.env is listed in .gitignore', () => {
    const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    assert.match(ignore, /^\.env$/m);
    assert.match(ignore, /node_modules/);
  });

  check('.env.example documents MAPBOX_ACCESS_TOKEN', () => {
    const example = fs.readFileSync(path.join(ROOT, '.env.example'), 'utf8');
    assert.match(example, /MAPBOX_ACCESS_TOKEN=your_mapbox_access_token_here/);
  });

  check('No frontend file reads env vars or hardcodes a token', () => {
    const files = fs.readdirSync(path.join(ROOT, 'public'));
    files.forEach((file) => {
      const text = fs.readFileSync(path.join(ROOT, 'public', file), 'utf8');
      // A documented env var name in UI copy is fine; reading it in the
      // browser is not.
      assert.equal(/process\.env/.test(text), false, `${file} reads process.env`);
      assert.equal(/access_token\s*[:=]\s*['"`]/.test(text), false, `${file} assigns an access token`);
      assert.equal(/[ps]k\.[A-Za-z0-9_-]{20,}/.test(text), false, `${file} embeds a token-like literal`);
    });
  });

  check('Frontend never talks to Mapbox directly', () => {
    const files = fs.readdirSync(path.join(ROOT, 'public'));
    files.forEach((file) => {
      const text = fs.readFileSync(path.join(ROOT, 'public', file), 'utf8');
      const direct = /api\.mapbox\.com\/(?!mapbox-gl-js|styles)/.test(text);
      assert.equal(direct, false, `${file} calls api.mapbox.com directly instead of the local proxy`);
    });
  });

  check('No literal Mapbox token is committed anywhere in the project source', () => {
    const scanned = ['.env.example', 'server.js', 'package.json', 'README.md'].filter((file) =>
      fs.existsSync(path.join(ROOT, file)));
    scanned.forEach((file) => {
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
      assert.equal(/pk\.[A-Za-z0-9]{20,}/.test(text), false, `${file} contains a token-like string`);
      assert.equal(/sk\.[A-Za-z0-9]{20,}/.test(text), false, `${file} contains a token-like string`);
    });
  });

  // Whatever the developer puts in .env, it must stay out of the served files.
  check('The .env token value never appears in frontend or README', () => {
    const env = fs.readFileSync(path.join(ROOT, '.env'), 'utf8');
    const match = env.match(/^MAPBOX_ACCESS_TOKEN=(.*)$/m);
    assert.ok(match, '.env has no MAPBOX_ACCESS_TOKEN line');

    const token = match[1].trim();
    if (token === '' || token === 'your_mapbox_access_token_here') {
      console.log('       (no token configured — nothing to leak)');
      return;
    }

    const served = ['public/index.html', 'public/app.js', 'public/style.css', 'README.md'];
    served.forEach((file) => {
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
      assert.equal(text.includes(token), false, `${file} contains the configured token`);
    });
  });
}

// ------------------------------------------------------------------- main run

async function main() {
  testClientHelpers();
  scanFrontendForToken();
  await testServerWithFakeToken();
  await testServerWithoutToken();

  console.log(`\n${passed} passed, ${failures.length} failed`);
  if (failures.length > 0) {
    console.log('\nFailures:');
    failures.forEach(({ name, error }) => console.log(`- ${name}: ${error.message}`));
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('\nVerification script crashed:', error);
  process.exitCode = 1;
});
