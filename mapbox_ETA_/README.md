# Mapbox vs Google Maps ETA Lab

A small local web tool for one job: request a route from the **Mapbox Directions API**, open the
same journey in **Google Maps**, and record how the two ETAs differ.

It is a testing instrument, not a product. Nothing is scraped from Google, nothing is guessed, and
the tool never claims that either provider is "correct".

- **Mapbox numbers** come straight from the Directions API response.
- **Google Maps numbers** are typed in by hand after you read them in Google Maps.
- Every saved test stays in your browser's `localStorage`.

Built for route experiments for **Clean C** in Jaipur, India. It is deliberately not the production
Clean C application.

---

## 1. Prerequisites

| Requirement | Notes |
| --- | --- |
| Node.js **18.17 or newer** | 20 LTS or 22 LTS recommended. `node -v` to check. |
| npm | Ships with Node. `npm -v` to check. |
| A Mapbox account | Free tier is enough for testing. |

### Installing Node.js

1. Download the LTS installer from <https://nodejs.org/>.
2. Run it and accept the defaults. On Windows, keep "Add to PATH" checked.
3. Open a **new** terminal and confirm:

   ```powershell
   node -v
   npm -v
   ```

If `node` is not recognised, reopen the terminal — the PATH change only applies to new shells.

---

## 2. Project setup

```powershell
cd "C:\Users\piyus\OneDrive\Desktop\Clean C\mapbox_ETA_"
npm install
```

That installs `express` and `dotenv` (plus `nodemon` for development).

---

## 3. Getting a Mapbox access token

1. Sign in at <https://account.mapbox.com/>.
2. Open **Tokens** → **Create a token**.
3. Give it a name such as `eta-lab-local`.
4. Keep the default public scopes, and make sure **Directions** and **Geocoding** are allowed
   (they are part of the default `styles:tiles`, `styles:read`, `fonts:read`, and
   `geocoding`/`directions` bundle for a default token).
5. Optionally restrict it by URL. This app runs on `http://localhost:3000`, but see the note below:
   URL restrictions only apply to browser requests, not server requests.
6. Copy the token.

**Which token type?** A default token is a *public* token (`pk.…`). That is fine here, because the
token is only ever used by the server and never reaches the browser. If you prefer, create a
**secret** token (`sk.…`) — the server accepts either.

### Token scopes this app actually needs

| API | Used for | Token scope |
| --- | --- | --- |
| Geocoding v5 | Address search | `geocoding` |
| Directions v5 | Route distance + duration | `directions` |
| Maps (only if you enable the map preview) | Vector tiles + style | `styles:tiles`, `styles:read`, `fonts:read` |

---

## 4. Configuring `.env`

Copy the example file:

```powershell
Copy-Item .env.example .env
```

Then edit `.env`:

```dotenv
# Required: server-side token for Geocoding + Directions
MAPBOX_ACCESS_TOKEN=pk.your_token_here

# Optional: public token for the map preview only (must start with "pk.")
MAPBOX_PUBLIC_TOKEN=

# Optional
MAPBOX_MAP_STYLE=mapbox://styles/mapbox/light-v11
PORT=3000
```

Notes:

- `.env` is already in `.gitignore`. Never commit it.
- `MAPBOX_ACCESS_TOKEN` is read **only** by `server.js`. It is never sent to the browser.
- `MAPBOX_PUBLIC_TOKEN` is the only token the browser can see, and the server refuses to hand out
  anything that does not start with `pk.`. That is a hard guard: a secret `sk.` token cannot leak
  through this path.
- Leave `MAPBOX_PUBLIC_TOKEN` empty to run entirely without the map preview. Routing and comparison
  work regardless.

If the token is missing, the app does not crash. The page shows a banner, the server returns
`503 missing_token` with setup instructions, and health checks still pass.

---

## 5. Starting the app

```powershell
npm start        # production-ish: plain node
npm run dev      # development: nodemon restarts on file changes
```

Open:

```
http://localhost:3000
```

Change the port with `PORT=4000` in `.env` if 3000 is taken. You can also run `npm start` with a
different port for a single session:

```powershell
$env:PORT=4000; npm start
```

---

## 6. Testing a route

1. **Origin** — type at least 2 characters (e.g. `Jaipur Railway Station`) and press **Search**.
   Pick a result. The chosen place name and coordinates are shown.
   Alternatively type latitude/longitude and press **Use these coordinates**.
2. **Destination** — repeat for the other end of the trip.
3. Choose a **routing profile**:
   - `Driving — standard` → `mapbox/driving`. **Not traffic-aware**, whatever the clock says.
   - `Driving — traffic-aware` → `mapbox/driving-traffic`. Mapbox is asked to use live/historic
     traffic. Coverage and quality vary by city and time of day.
4. Press **Get Mapbox route**. The server calls Mapbox and returns distance (km), duration (min),
   profile, request timestamp, HTTP status and (if provided) route geometry.
5. Coordinates are validated: latitude must be within −90…90, longitude within −180…180, and origin
   and destination cannot be the same point.

If `driving-traffic` fails (unsupported coverage, plan restriction, temporary outage), the real error
is displayed and a **Retry with standard driving** button appears. The tool never silently swaps
profiles and never invents a duration.

---

## 7. Comparing against Google Maps

1. With both points set, press **Open in Google Maps**. The link is built from the exact selected
   coordinates in `lat,lng` order:

   ```
   https://www.google.com/maps/dir/?api=1&origin=<lat>,<lng>&destination=<lat>,<lng>&travelmode=driving
   ```

2. Read the ETA Google shows (it usually includes traffic) and the distance if visible.
3. Type both into **Google Maps ETA (minutes)** and **Google Maps distance (km, optional)**.
4. The comparison table fills in immediately:

   ```
   ETA difference  = Mapbox ETA − Google ETA            (minutes)
   Difference %    = (Mapbox ETA − Google ETA) / Google ETA × 100
   ```

   - **Positive** → Mapbox estimates a **longer** trip.
   - **Negative** → Mapbox estimates a **shorter** trip.
   - Percentage is only shown when the Google ETA is greater than zero. With a zero or missing
     Google ETA, only the absolute difference logic is skipped and the cell shows `—`.

Two honest caveats: Google's displayed ETA usually reflects live traffic, so comparing it against the
non-traffic `driving` profile measures two different things. And Google rounds its ETA to whole
minutes, so a ±1 minute difference is noise, not signal.

---

## 8. History and CSV export

Press **Save test** to store a comparison in this browser. Each record keeps:

date/time, origin name + coordinates, destination name + coordinates, profile, Mapbox ETA and
distance, Google ETA and distance, ETA difference, difference percentage.

- **View** — the Test History table at the bottom.
- **Delete one** — the Delete button on its row.
- **Clear all** — asks for confirmation first.
- **Export CSV** — downloads `eta-lab-tests-YYYY-MM-DD.csv` with one row per saved test.

Storage is per browser and per origin (`http://localhost:3000`). It is capped at 500 entries. Opening
the app on a different port means a different storage bucket, and clearing site data deletes the
history.

---

## 9. API profiles and limitations

| Profile | Traffic-aware | Notes |
| --- | --- | --- |
| `mapbox/driving` | No | Fastest route by distance/time model, no live traffic. |
| `mapbox/driving-traffic` | Yes | Uses traffic data where Mapbox has coverage. Slower responses. |

Known limits, stated plainly:

- `driving-traffic` is **only available on some Mapbox plans/regions**. A failure is shown as-is.
- Mapbox durations are estimates on a model, not a promise.
- Google's ETA cannot be fetched through a supported API here — that is why it is entered manually.
  Scraping Google or reverse-engineering internal endpoints is out of scope and not implemented.
- No database, no accounts, no server-side history. Nothing leaves your machine except the Mapbox
  API calls.
- The map preview needs a *public* token. Without one, the route numbers are unaffected.

---

## 10. Endpoints (server-side)

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/api/health` | Liveness check, no token required. |
| `GET` | `/api/config` | Token presence flags, map style, available profiles. Never returns the secret. |
| `GET` | `/api/geocode?q=…&limit=5` | Mapbox Geocoding proxy. `limit` is clamped to 1–10. |
| `POST` | `/api/route` | Directions proxy. Body: `{ origin: {lat,lng}, destination: {lat,lng}, profile }`. |

Error shape:

```json
{
  "error": {
    "code": "mapbox_request_failed",
    "message": "Not Authorized - Invalid Token",
    "details": { "upstreamStatus": 401, "mapboxCode": "NoToken", "profile": "driving" }
  }
}
```

Common codes: `missing_token` (503), `invalid_coordinates` (400), `identical_locations` (400),
`unsupported_profile` (400), `invalid_query` (400), `invalid_json` (400), `mapbox_request_failed`
(502), `mapbox_no_route` (502), `upstream_timeout` (504), `upstream_unreachable` (502).

---

## 11. Verification

Run the built-in check suite:

```powershell
npm test
```

It requires **no Mapbox token** and does not call Mapbox successfully. It verifies:

- comparison maths (difference, percentage, zero/missing Google ETA)
- Google Maps link construction from coordinates
- CSV escaping and row structure
- `localStorage` payload parsing (including junk input)
- the HTTP contract: coordinate validation, identical points, bad profile, malformed JSON, unknown
  routes, `/api/config` never leaking the token
- missing-token behaviour (`503` with instructions, server stays up)
- that a failing upstream call is reported honestly as an error instead of fabricated numbers
- that no frontend file contains a token, and `.env` holds no real value

Manual checks worth doing once with a real token: search `Jaipur Railway Station` → `Hawa Mahal`,
request both profiles, open the Google Maps link, enter its ETA, save, export the CSV, reload the
page and confirm the history is still there.

---

## 12. Troubleshooting

| Symptom | Cause / fix |
| --- | --- |
| Banner: "Mapbox token not configured" | `.env` missing or `MAPBOX_ACCESS_TOKEN` empty. Add it, then **restart** the server (dotenv reads at boot). |
| `401 Not Authorized - Invalid Token` | Token copied wrong, revoked, or URL-restricted in a way that blocks server calls. Create a fresh token. |
| `403` / `Forbidden` on `driving-traffic` | Your plan does not include the traffic profile, or the region is unsupported. Use standard driving. |
| `No route returned` | Points are in the ocean, on a different continent with no road connection, or identical. Check the coordinates. |
| Address search finds nothing | Mapbox search is strongest on structured addresses. Try `Hawa Mahal, Jaipur` instead of a landmark nickname. |
| Map preview blank | `MAPBOX_PUBLIC_TOKEN` empty or not a `pk.` token, or its URL restrictions exclude `localhost:3000`. Results still work. |
| "Could not reach the local server" | `npm start` is not running, or you opened `index.html` directly from disk instead of `http://localhost:3000`. |
| Port already in use | Set `PORT=4000` in `.env`, restart, and open `http://localhost:4000`. History will start empty on the new port. |
| History disappeared | Different port, different browser, or site data was cleared. |
| `.env` changes ignored | The server must be restarted; hot reload only applies with `npm run dev`. |

---

## 13. Project layout

```
mapbox_ETA_/
├── server.js              Express server, all Mapbox calls, token stays here
├── package.json           start / dev / test scripts
├── .env                   your local secrets (git-ignored)
├── .env.example           template
├── .gitignore
├── README.md
├── scripts/
│   └── smoke-test.js      verification suite (npm test)
└── public/
    ├── index.html         Route Setup / Mapbox Results / Google Comparison / History
    ├── style.css          warm-white dashboard theme with green accent
    └── app.js             UI logic + pure helpers (exported for tests)
```

---

Local testing tool for Clean C, Jaipur. Mapbox values come from the Directions API; Google Maps
values are entered by hand.
