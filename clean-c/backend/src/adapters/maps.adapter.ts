import { env } from '../config/env';

export interface LatLng {
  lat: number;
  lng: number;
}

export interface EtaResult {
  configured: boolean;
  etaMinutes: number | null;
  distanceKm: number | null;
  source: 'GOOGLE_ROUTES' | 'HAVERSINE_ESTIMATE' | 'UNCONFIGURED';
  note?: string;
}

function haversineKm(a: LatLng, b: LatLng): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const lat1 = (a.lat * Math.PI) / 180;
  const lat2 = (b.lat * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

export const mapsAdapter = {
  status() {
    return {
      configured: env.mapsConfigured,
      provider: env.mapsConfigured ? 'GOOGLE_MAPS' : 'NOT_CONFIGURED',
      message: env.mapsConfigured
        ? 'Google Maps Platform is configured.'
        : 'Google Maps API key not configured. Manual address entry and external Google Maps navigation remain available.',
    };
  },

  buildExternalNavigationUrl(destination: LatLng, origin?: LatLng | null): string {
    const base = 'https://www.google.com/maps/dir/?api=1';
    const dest = `&destination=${destination.lat},${destination.lng}`;
    const orig = origin ? `&origin=${origin.lat},${origin.lng}` : '';
    return `${base}${orig}${dest}&travelmode=driving`;
  },

  async estimateRouteEta(origin: LatLng | null, destination: LatLng | null): Promise<EtaResult> {
    if (!origin || !destination) {
      return {
        configured: env.mapsConfigured,
        etaMinutes: null,
        distanceKm: null,
        source: 'UNCONFIGURED',
        note: 'Coordinates unavailable for origin or destination.',
      };
    }

    if (env.mapsConfigured) {
      try {
        const res = await fetch('https://routes.googleapis.com/directions/v2:computeRoutes', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': env.GOOGLE_MAPS_API_KEY,
            'X-Goog-FieldMask': 'routes.duration,routes.distanceMeters',
          },
          body: JSON.stringify({
            origin: { location: { latLng: { latitude: origin.lat, longitude: origin.lng } } },
            destination: {
              location: { latLng: { latitude: destination.lat, longitude: destination.lng } },
            },
            travelMode: 'DRIVE',
            routingPreference: 'TRAFFIC_AWARE',
          }),
        });

        if (res.ok) {
          const data = (await res.json()) as {
            routes?: Array<{ duration?: string; distanceMeters?: number }>;
          };
          const route = data.routes?.[0];
          if (route?.duration) {
            const seconds = Number.parseInt(route.duration.replace('s', ''), 10);
            const km = route.distanceMeters ? Math.round((route.distanceMeters / 1000) * 10) / 10 : null;
            return {
              configured: true,
              etaMinutes: Math.max(1, Math.ceil(seconds / 60)),
              distanceKm: km,
              source: 'GOOGLE_ROUTES',
            };
          }
        }
      } catch {
        // Fall through to honest unconfigured/fallback notice without fabricating live traffic
      }
    }

    // Distance-only geometric estimate (clearly marked as non-live-traffic estimate)
    const straightKm = haversineKm(origin, destination);
    const roadKm = Math.round(straightKm * 1.35 * 10) / 10;
    const approxMinutes = Math.max(5, Math.ceil((roadKm / 20) * 60));
    return {
      configured: env.mapsConfigured,
      etaMinutes: approxMinutes,
      distanceKm: roadKm,
      source: 'HAVERSINE_ESTIMATE',
      note: 'Google Maps Routes API not configured; using geometric distance estimate (not live traffic).',
    };
  },
};
