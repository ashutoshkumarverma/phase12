import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import type { SettingsService } from './settings.service.ts';

export type MapProviderType = 'OPENSTREETMAP' | 'OSRM' | 'GOOGLE_MAPS';

export interface CoordinatesResult {
  pincode: string;
  city: string;
  state: string;
  latitude: number;
  longitude: number;
  source: string;
}

export interface DistanceResult {
  geoDistanceKm: number;
  roadDistanceKm: number | null;
  roadDurationMinutes: number | null;
  distanceSource: 'HAVERSINE' | 'GOOGLE_ROUTES_API' | 'OSRM_API' | 'CACHED_ROAD';
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

function isSafeExternalUrl(rawUrl: string, allowHttpInTest: boolean): URL | null {
  try {
    const u = new URL(rawUrl);
    const isHttps = u.protocol === 'https:';
    const isHttpLocalTest = allowHttpInTest && u.protocol === 'http:';
    if (!isHttps && !isHttpLocalTest) return null;
    const host = u.hostname.toLowerCase();
    if (!allowHttpInTest && (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.startsWith('10.') || host.startsWith('192.168.') || host.startsWith('169.254.'))) {
      return null;
    }
    return u;
  } catch {
    return null;
  }
}

export class MapProviderService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;
  private readonly settings: SettingsService;

  constructor(db: AppDatabase, config: AppConfig, settings: SettingsService) {
    this.db = db;
    this.config = config;
    this.settings = settings;
  }

  getConfiguredProvider(): MapProviderType {
    const raw = String(this.settings.getJson<string>('maps.provider', 'OPENSTREETMAP')).toUpperCase();
    if (raw === 'GOOGLE_MAPS' || raw === 'OSRM' || raw === 'OPENSTREETMAP') {
      return raw;
    }
    return 'OPENSTREETMAP';
  }

  isRoadDistanceEnabled(): boolean {
    return this.settings.getBoolean('maps.enable_road_distance', true);
  }

  getPublicMapConfig() {
    const provider = this.getConfiguredProvider();
    const enableRoad = this.isRoadDistanceEnabled();
    const googleConfigured = Boolean(this.config.googleMapsApiKey);
    const osrmConfigured = Boolean(this.config.osrmBaseUrl);
    return {
      provider,
      roadDistanceEnabled: enableRoad,
      roadRoutingAvailable: enableRoad && ((provider === 'GOOGLE_MAPS' && googleConfigured) || osrmConfigured),
      tileUrlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      attribution: '© OpenStreetMap contributors',
      defaultCountry: String(this.settings.getJson<string>('maps.default_country', 'India')),
      googleKeyConfigured: googleConfigured,
      osrmConfigured,
      privacyPolicy: 'Seller street addresses and home coordinates are omitted from map views; only PIN-code centroids and hub coordinates are plotted.',
    };
  }

  buildDirectionsUrl(latitude: number | null, longitude: number | null, label?: string): string | null {
    if (latitude === null || longitude === null || !Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      return null;
    }
    const provider = this.getConfiguredProvider();
    if (provider === 'GOOGLE_MAPS') {
      const q = encodeURIComponent(`${latitude},${longitude}`);
      return `https://www.google.com/maps/search/?api=1&query=${q}`;
    }
    void label;
    return `https://www.openstreetmap.org/?mlat=${latitude}&mlon=${longitude}#map=15/${latitude}/${longitude}`;
  }

  async resolvePincodeCoordinates(pincode: string): Promise<CoordinatesResult | null> {
    const cleanPin = pincode.trim();
    if (!/^\d{6}$/.test(cleanPin)) return null;

    const cached = this.db
      .prepare(`
        SELECT pincode, city, state, latitude, longitude, source
        FROM pincode_coordinates
        WHERE pincode = ?
      `)
      .get(cleanPin) as CoordinatesResult | undefined;
    if (cached) return cached;

    // Fallback: match active checkpoint exact PIN if lat/lng present
    const cpExact = this.db
      .prepare(`
        SELECT pincode, city, state, latitude, longitude
        FROM checkpoints
        WHERE pincode = ? AND latitude IS NOT NULL AND longitude IS NOT NULL
        LIMIT 1
      `)
      .get(cleanPin) as { pincode: string; city: string; state: string; latitude: number; longitude: number } | undefined;
    if (cpExact) {
      return { ...cpExact, source: 'CHECKPOINT_HUB' };
    }

    // Optional external geocoding when GOOGLE_MAPS provider + server key configured
    if (this.getConfiguredProvider() === 'GOOGLE_MAPS' && this.config.googleMapsApiKey) {
      try {
        const url = new URL('https://maps.googleapis.com/maps/api/geocode/json');
        url.searchParams.set('components', `postal_code:${cleanPin}|country:IN`);
        url.searchParams.set('key', this.config.googleMapsApiKey);
        const resp = await fetch(url.toString(), { signal: AbortSignal.timeout(4000) });
        if (resp.ok) {
          const data = (await resp.json()) as {
            status?: string;
            results?: Array<{
              geometry?: { location?: { lat: number; lng: number } };
              address_components?: Array<{ long_name: string; types: string[] }>;
            }>;
          };
          const first = data.results?.[0];
          const loc = first?.geometry?.location;
          if (data.status === 'OK' && loc && Number.isFinite(loc.lat) && Number.isFinite(loc.lng)) {
            const comps = first?.address_components || [];
            const city =
              comps.find((c) => c.types.includes('locality'))?.long_name ||
              comps.find((c) => c.types.includes('administrative_area_level_2'))?.long_name ||
              'Unknown City';
            const state = comps.find((c) => c.types.includes('administrative_area_level_1'))?.long_name || 'India';
            this.db
              .prepare(`
                INSERT OR REPLACE INTO pincode_coordinates (pincode, city, state, district, latitude, longitude, source, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, 'GOOGLE_GEOCODING', datetime('now'))
              `)
              .run(cleanPin, city, state, city, loc.lat, loc.lng);
            return {
              pincode: cleanPin,
              city,
              state,
              latitude: loc.lat,
              longitude: loc.lng,
              source: 'GOOGLE_GEOCODING',
            };
          }
        }
      } catch {
        // Safe fallback: return null rather than fabricating coordinates
      }
    }

    return null;
  }

  async calculateDistance(params: {
    originLat: number;
    originLng: number;
    destLat: number;
    destLng: number;
    originKey: string;
    destKey: string;
  }): Promise<DistanceResult> {
    const geoDistanceKm = haversineDistanceKm(params.originLat, params.originLng, params.destLat, params.destLng);
    const provider = this.getConfiguredProvider();
    if (!this.isRoadDistanceEnabled()) {
      return {
        geoDistanceKm,
        roadDistanceKm: null,
        roadDurationMinutes: null,
        distanceSource: 'HAVERSINE',
      };
    }

    const cached = this.db
      .prepare(`
        SELECT road_distance_km AS roadDistanceKm, road_duration_minutes AS roadDurationMinutes
        FROM route_distance_cache
        WHERE origin_key = ? AND dest_key = ? AND provider = ?
          AND datetime(updated_at) >= datetime('now', '-7 days')
      `)
      .get(params.originKey, params.destKey, provider) as
      | { roadDistanceKm: number | null; roadDurationMinutes: number | null }
      | undefined;

    if (cached && cached.roadDistanceKm !== null) {
      return {
        geoDistanceKm,
        roadDistanceKm: cached.roadDistanceKm,
        roadDurationMinutes: cached.roadDurationMinutes,
        distanceSource: 'CACHED_ROAD',
      };
    }

    // 1. Google Maps Routes API v2 (Distance Matrix) when provider is GOOGLE_MAPS & API key configured
    if (provider === 'GOOGLE_MAPS' && this.config.googleMapsApiKey) {
      try {
        const resp = await fetch('https://routes.googleapis.com/distanceMatrix/v2:computeRouteMatrix', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Goog-Api-Key': this.config.googleMapsApiKey,
            'X-Goog-FieldMask': 'originIndex,destinationIndex,distanceMeters,duration,condition',
          },
          body: JSON.stringify({
            origins: [{ waypoint: { location: { latLng: { latitude: params.originLat, longitude: params.originLng } } } }],
            destinations: [{ waypoint: { location: { latLng: { latitude: params.destLat, longitude: params.destLng } } } }],
            travelMode: 'DRIVE',
          }),
          signal: AbortSignal.timeout(4000),
        });
        if (resp.ok) {
          const payload = (await resp.json()) as Array<{
            distanceMeters?: number;
            duration?: string;
            condition?: string;
          }>;
          const entry = Array.isArray(payload) ? payload[0] : undefined;
          if (entry && entry.condition === 'ROUTE_EXISTS' && typeof entry.distanceMeters === 'number') {
            const roadKm = Math.round((entry.distanceMeters / 1000) * 100) / 100;
            const secs = entry.duration ? Number(String(entry.duration).replace('s', '')) : NaN;
            const durationMins = Number.isFinite(secs) ? Math.max(1, Math.round(secs / 60)) : null;
            this.cacheRouteDistance(params.originKey, params.destKey, provider, geoDistanceKm, roadKm, durationMins);
            return {
              geoDistanceKm,
              roadDistanceKm: roadKm,
              roadDurationMinutes: durationMins,
              distanceSource: 'GOOGLE_ROUTES_API',
            };
          }
        }
      } catch {
        // Fall through to null road distance cleanly
      }
    }

    // 2. Configurable OSRM Routing API when OSRM base URL is set
    if (this.config.osrmBaseUrl) {
      const safeUrl = isSafeExternalUrl(this.config.osrmBaseUrl, this.config.nodeEnv === 'test');
      if (safeUrl) {
        try {
          const base = safeUrl.toString().replace(/\/$/, '');
          const routeUrl = `${base}/route/v1/driving/${params.originLng},${params.originLat};${params.destLng},${params.destLat}?overview=false`;
          const resp = await fetch(routeUrl, { signal: AbortSignal.timeout(4000) });
          if (resp.ok) {
            const data = (await resp.json()) as {
              code?: string;
              routes?: Array<{ distance?: number; duration?: number }>;
            };
            const firstRoute = data.routes?.[0];
            if (data.code === 'Ok' && firstRoute && typeof firstRoute.distance === 'number') {
              const roadKm = Math.round((firstRoute.distance / 1000) * 100) / 100;
              const durationMins =
                typeof firstRoute.duration === 'number' ? Math.max(1, Math.round(firstRoute.duration / 60)) : null;
              this.cacheRouteDistance(params.originKey, params.destKey, provider, geoDistanceKm, roadKm, durationMins);
              return {
                geoDistanceKm,
                roadDistanceKm: roadKm,
                roadDurationMinutes: durationMins,
                distanceSource: 'OSRM_API',
              };
            }
          }
        } catch {
          // Fall through cleanly without inventing road distance
        }
      }
    }

    return {
      geoDistanceKm,
      roadDistanceKm: null,
      roadDurationMinutes: null,
      distanceSource: 'HAVERSINE',
    };
  }

  private cacheRouteDistance(
    originKey: string,
    destKey: string,
    provider: string,
    geoDistanceKm: number,
    roadDistanceKm: number | null,
    roadDurationMinutes: number | null
  ) {
    this.db
      .prepare(`
        INSERT INTO route_distance_cache (
          origin_key, dest_key, provider, geo_distance_km, road_distance_km, road_duration_minutes, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
        ON CONFLICT(origin_key, dest_key, provider) DO UPDATE SET
          geo_distance_km = excluded.geo_distance_km,
          road_distance_km = excluded.road_distance_km,
          road_duration_minutes = excluded.road_duration_minutes,
          updated_at = datetime('now')
      `)
      .run(originKey, destKey, provider, geoDistanceKm, roadDistanceKm, roadDurationMinutes);
  }
}
