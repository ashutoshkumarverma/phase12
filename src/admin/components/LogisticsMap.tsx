import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { apiRequest } from '../lib/api.ts';

export interface MapCheckpointPin {
  publicId: string;
  code: string;
  name: string;
  city: string;
  state: string;
  pincode: string;
  addressLine1?: string;
  operatingHours?: string;
  status?: string;
  capacityPerDay?: number;
  usedCapacityToday?: number;
  latitude: number | null;
  longitude: number | null;
  geoDistanceKm?: number | null;
  roadDistanceKm?: number | null;
}

export interface PincodeCentroidPin {
  pincode: string;
  city: string;
  state: string;
  centroidLatitude: number;
  centroidLongitude: number;
}

interface PublicMapConfig {
  provider: string;
  tileUrlTemplate: string;
  attribution: string;
  roadRoutingAvailable: boolean;
  privacyPolicy: string;
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function LogisticsMap({
  checkpoints,
  pincodeCentroid,
  selectedCheckpointPublicId,
  onSelectCheckpoint,
  heightClass = 'h-80',
}: {
  checkpoints: MapCheckpointPin[];
  pincodeCentroid?: PincodeCentroidPin | null;
  selectedCheckpointPublicId?: string | null;
  onSelectCheckpoint?: (publicId: string) => void;
  heightClass?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const [mapConfig, setMapConfig] = useState<PublicMapConfig | null>(null);

  useEffect(() => {
    apiRequest<PublicMapConfig>('/api/v1/maps/config')
      .then((res) => setMapConfig(res.data))
      .catch(() => {
        setMapConfig({
          provider: 'OPENSTREETMAP',
          tileUrlTemplate: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
          attribution: '© OpenStreetMap contributors',
          roadRoutingAvailable: false,
          privacyPolicy: 'Only PIN-code centroids and hub coordinates are displayed.',
        });
      });
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [21.1458, 79.0882], // Central India default view
      zoom: 5,
      scrollWheelZoom: true,
    });

    const tileUrl = mapConfig?.tileUrlTemplate || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
    const attribution = mapConfig?.attribution || '© OpenStreetMap contributors';
    L.tileLayer(tileUrl, { attribution, maxZoom: 18 }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, [mapConfig?.tileUrlTemplate, mapConfig?.attribution]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = L.latLngBounds([]);

    if (pincodeCentroid) {
      const pinLatLng: L.LatLngExpression = [
        pincodeCentroid.centroidLatitude,
        pincodeCentroid.centroidLongitude,
      ];
      bounds.extend(pinLatLng);

      const pinMarker = L.circleMarker(pinLatLng, {
        radius: 9,
        color: '#d97706',
        weight: 2.5,
        fillColor: '#fbbf24',
        fillOpacity: 0.85,
      });
      pinMarker.bindPopup(
        `<div style="font-size:12px;line-height:1.4">
          <strong>Target PIN Centroid: ${escapeHtml(pincodeCentroid.pincode)}</strong><br/>
          ${escapeHtml(pincodeCentroid.city)}, ${escapeHtml(pincodeCentroid.state)}<br/>
          <span style="color:#64748b">Privacy-safe area centroid</span>
        </div>`
      );
      pinMarker.addTo(group);
    }

    for (const cp of checkpoints) {
      if (cp.latitude === null || cp.longitude === null) continue;
      const latLng: L.LatLngExpression = [cp.latitude, cp.longitude];
      bounds.extend(latLng);

      const isSelected = selectedCheckpointPublicId === cp.publicId;
      const isInactive = cp.status && cp.status !== 'ACTIVE';
      const stroke = isSelected ? '#047857' : isInactive ? '#64748b' : '#1d4ed8';
      const fill = isSelected ? '#10b981' : isInactive ? '#cbd5e1' : '#3b82f6';

      const marker = L.circleMarker(latLng, {
        radius: isSelected ? 10 : 8,
        color: stroke,
        weight: isSelected ? 3 : 2,
        fillColor: fill,
        fillOpacity: 0.9,
      });

      const distLine =
        cp.roadDistanceKm != null
          ? `<br/>Road: <strong>${cp.roadDistanceKm} km</strong> (Geo: ${cp.geoDistanceKm ?? '—'} km)`
          : cp.geoDistanceKm != null
            ? `<br/>Geo Distance: <strong>${cp.geoDistanceKm} km</strong>`
            : '';

      const capLine =
        cp.capacityPerDay !== undefined
          ? `<br/>Capacity today: ${cp.usedCapacityToday ?? 0}/${cp.capacityPerDay}`
          : '';

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.45">
          <strong>${escapeHtml(cp.name)}</strong> (${escapeHtml(cp.code)})<br/>
          ${escapeHtml(cp.city)}, ${escapeHtml(cp.state)} - ${escapeHtml(cp.pincode)}
          ${cp.operatingHours ? `<br/>Hours: ${escapeHtml(cp.operatingHours)}` : ''}
          ${capLine}
          ${distLine}
        </div>`
      );

      if (onSelectCheckpoint) {
        marker.on('click', () => onSelectCheckpoint(cp.publicId));
      }
      marker.addTo(group);

      if (pincodeCentroid) {
        L.polyline(
          [
            [pincodeCentroid.centroidLatitude, pincodeCentroid.centroidLongitude],
            [cp.latitude, cp.longitude],
          ],
          {
            color: isSelected ? '#059669' : '#3b82f6',
            weight: isSelected ? 2.5 : 1.5,
            dashArray: '5 5',
            opacity: 0.65,
          }
        ).addTo(group);
      }
    }

    if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [32, 32], maxZoom: 12 });
    }
  }, [checkpoints, pincodeCentroid, selectedCheckpointPublicId, onSelectCheckpoint]);

  return (
    <div className="space-y-2">
      <div className={`w-full overflow-hidden rounded-lg border border-slate-200 ${heightClass}`} ref={containerRef} />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
            Active Checkpoint Hub
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-400" />
            Inactive / Maintenance
          </span>
          {pincodeCentroid && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full bg-amber-400 border border-amber-600" />
              Target PIN Centroid ({pincodeCentroid.pincode})
            </span>
          )}
        </div>
        {mapConfig && (
          <span>
            Provider: <strong>{mapConfig.provider}</strong>
            {mapConfig.roadRoutingAvailable ? ' (Road Routing Active)' : ' (Haversine Geo)'} · {mapConfig.privacyPolicy}
          </span>
        )}
      </div>
    </div>
  );
}
