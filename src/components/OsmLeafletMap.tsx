import React, { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { AlertTriangle, Crosshair, Layers } from 'lucide-react';
import { GeoCoord, ISLAMABAD_RAWALPINDI_BOUNDS, isValidCoord } from '../routing/haversine';

export interface OsmMapMarker {
  id: string;
  kind: 'customer' | 'technician' | 'destination';
  position: GeoCoord;
  label?: string;
  sublabel?: string;
  headingDeg?: number | null;
}

interface OsmLeafletMapProps {
  markers: OsmMapMarker[];
  routeCoordinates?: GeoCoord[];
  routeColor?: string;
  center?: GeoCoord | null;
  zoom?: number;
  heightClassName?: string;
  interactivePinMode?: boolean;
  onPickLocation?: (coords: GeoCoord) => void;
  focusTrigger?: number;
}

const DEFAULT_OSM_TILE_URL =
  ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_OSM_TILE_URL || '')
    .trim() || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function createPinIcon(marker: OsmMapMarker): L.DivIcon {
  const safeLabel = marker.label ? escapeHtml(marker.label) : '';

  if (marker.kind === 'technician') {
    return L.divIcon({
      className: 'fixnow-osm-marker',
      iconSize: [148, 56],
      iconAnchor: [20, 44],
      html: `
        <div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
          ${
            safeLabel
              ? `<div style="margin-bottom:4px;background:#ffffff;color:#143321;border:1px solid rgba(22, 128, 60,0.22);border-radius:10px;padding:3px 8px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 8px rgba(15,23,42,0.14);font-family:system-ui,-apple-system,sans-serif;">${safeLabel}</div>`
              : ''
          }
          <div style="position:relative;width:36px;height:36px;border-radius:9999px;background:#16803C;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(22, 128, 60,0.38);display:flex;align-items:center;justify-content:center;color:#ffffff;">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="5.5" cy="17.5" r="2.5"></circle>
              <circle cx="18.5" cy="17.5" r="2.5"></circle>
              <path d="M15 6h2l3 5.5v3.5h-2"></path>
              <path d="M8 17.5h7"></path>
              <path d="M5.5 15l3.5-6h4l1.5 3.5"></path>
            </svg>
          </div>
        </div>
      `,
    });
  }

  return L.divIcon({
    className: 'fixnow-osm-marker',
    iconSize: [152, 62],
    iconAnchor: [20, 52],
    html: `
      <div style="display:flex;flex-direction:column;align-items:center;pointer-events:auto;">
        ${
          safeLabel
            ? `<div style="margin-bottom:4px;background:#ffffff;color:#143321;border:1px solid rgba(22, 128, 60,0.22);border-radius:10px;padding:3px 8px;font-size:11px;font-weight:700;white-space:nowrap;box-shadow:0 2px 8px rgba(15,23,42,0.14);font-family:system-ui,-apple-system,sans-serif;">${safeLabel}</div>`
            : ''
        }
        <div style="width:36px;height:36px;border-radius:9999px 9999px 9999px 2px;transform:rotate(-45deg);background:#16803C;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(22, 128, 60,0.35);display:flex;align-items:center;justify-content:center;color:#ffffff;">
          <svg style="transform:rotate(45deg);" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round">
            <path d="M3 10.5L12 3l9 7.5"></path>
            <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5"></path>
          </svg>
        </div>
      </div>
    `,
  });
}

export const OsmLeafletMap: React.FC<OsmLeafletMapProps> = ({
  markers,
  routeCoordinates = [],
  routeColor = '#16803C',
  center,
  zoom = 13,
  heightClassName = 'h-[250px] sm:h-[300px]',
  interactivePinMode = false,
  onPickLocation,
  focusTrigger = 0,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const onPickRef = useRef(onPickLocation);
  const lastFittedSignatureRef = useRef<string>('');

  const [tileError, setTileError] = useState(false);

  useEffect(() => {
    onPickRef.current = onPickLocation;
  }, [onPickLocation]);

  const validMarkers = useMemo(
    () => markers.filter((m) => isValidCoord(m.position)),
    [markers]
  );

  const initialCenter = useMemo<GeoCoord>(() => {
    if (isValidCoord(center)) return center;
    if (validMarkers.length > 0) return validMarkers[0].position;
    return ISLAMABAD_RAWALPINDI_BOUNDS.center;
  }, [center, validMarkers]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [initialCenter.lat, initialCenter.lng],
      zoom,
      zoomControl: true,
      attributionControl: true,
    });

    const tileLayer = L.tileLayer(DEFAULT_OSM_TILE_URL, {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    });

    tileLayer.on('tileerror', () => {
      setTileError(true);
    });
    tileLayer.on('tileload', () => {
      setTileError(false);
    });

    tileLayer.addTo(map);

    const routeGroup = L.layerGroup().addTo(map);
    const markerGroup = L.layerGroup().addTo(map);

    map.on('click', (ev: L.LeafletMouseEvent) => {
      if (!interactivePinMode || !onPickRef.current) return;
      onPickRef.current({
        lat: Number(ev.latlng.lat.toFixed(6)),
        lng: Number(ev.latlng.lng.toFixed(6)),
      });
    });

    mapRef.current = map;
    routeLayerRef.current = routeGroup;
    markerLayerRef.current = markerGroup;

    // Ensure proper tile sizing inside flex/animated containers
    const resizeTimer = window.setTimeout(() => {
      map.invalidateSize();
    }, 120);

    return () => {
      window.clearTimeout(resizeTimer);
      map.remove();
      mapRef.current = null;
      markerLayerRef.current = null;
      routeLayerRef.current = null;
    };
  }, []);

  // Update interactive cursor if pin picking toggled
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    container.style.cursor = interactivePinMode ? 'crosshair' : '';
  }, [interactivePinMode]);

  // Update markers & DSA route polyline
  useEffect(() => {
    const map = mapRef.current;
    const markerGroup = markerLayerRef.current;
    const routeGroup = routeLayerRef.current;
    if (!map || !markerGroup || !routeGroup) return;

    markerGroup.clearLayers();
    routeGroup.clearLayers();

    if (routeCoordinates.length >= 2) {
      const latLngs: L.LatLngExpression[] = routeCoordinates
        .filter((c) => isValidCoord(c))
        .map((c) => [c.lat, c.lng]);

      if (latLngs.length >= 2) {
        L.polyline(latLngs, {
          color: '#FFFFFF',
          weight: 8,
          opacity: 0.75,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(routeGroup);

        L.polyline(latLngs, {
          color: routeColor,
          weight: 5,
          opacity: 0.96,
          lineJoin: 'round',
          lineCap: 'round',
        }).addTo(routeGroup);
      }
    }

    validMarkers.forEach((m) => {
      const leafletMarker = L.marker([m.position.lat, m.position.lng], {
        icon: createPinIcon(m),
        zIndexOffset: m.kind === 'technician' ? 600 : 400,
      });
      if (m.sublabel) {
        leafletMarker.bindPopup(
          `<div style="font-size:12px;line-height:1.35;"><strong>${escapeHtml(
            m.label || 'Location'
          )}</strong><br/><span>${escapeHtml(m.sublabel)}</span></div>`
        );
      }
      leafletMarker.addTo(markerGroup);
    });

    const pointsToFit: L.LatLngTuple[] = [
      ...validMarkers.map((m): L.LatLngTuple => [m.position.lat, m.position.lng]),
      ...routeCoordinates
        .filter((c) => isValidCoord(c))
        .map((c): L.LatLngTuple => [c.lat, c.lng]),
    ];

    const signature = `${focusTrigger}|${validMarkers
      .map((m) => `${m.id}:${m.position.lat.toFixed(4)},${m.position.lng.toFixed(4)}`)
      .join('|')}|${routeCoordinates.length}`;

    if (pointsToFit.length > 0 && lastFittedSignatureRef.current !== signature) {
      lastFittedSignatureRef.current = signature;
      if (pointsToFit.length === 1) {
        map.setView(pointsToFit[0], Math.max(map.getZoom(), 14), { animate: true });
      } else {
        const bounds = L.latLngBounds(pointsToFit);
        map.fitBounds(bounds, { padding: [38, 38], maxZoom: 16, animate: true });
      }
    } else if (pointsToFit.length === 0 && isValidCoord(center)) {
      map.setView([center.lat, center.lng], zoom);
    }
  }, [center, focusTrigger, routeColor, routeCoordinates, validMarkers, zoom]);

  const handleRecenter = () => {
    const map = mapRef.current;
    if (!map) return;
    const points: L.LatLngTuple[] = [
      ...validMarkers.map((m): L.LatLngTuple => [m.position.lat, m.position.lng]),
      ...routeCoordinates
        .filter((c) => isValidCoord(c))
        .map((c): L.LatLngTuple => [c.lat, c.lng]),
    ];

    if (points.length >= 2) {
      map.fitBounds(L.latLngBounds(points), { padding: [38, 38], maxZoom: 16, animate: true });
    } else if (points.length === 1) {
      map.setView(points[0], 15, { animate: true });
    } else if (isValidCoord(center)) {
      map.setView([center.lat, center.lng], zoom, { animate: true });
    } else {
      map.setView(
        [ISLAMABAD_RAWALPINDI_BOUNDS.center.lat, ISLAMABAD_RAWALPINDI_BOUNDS.center.lng],
        12,
        { animate: true }
      );
    }
  };

  return (
    <div
      className={`${heightClassName} w-full rounded-2xl border border-[#16803C]/20 overflow-hidden relative bg-[#E8F1EC] shadow-xs`}
    >
      <div ref={containerRef} className="w-full h-full z-0 bg-[#E8F1EC]" aria-label="OpenStreetMap live tracking map" />

      {tileError && (
        <div className="pointer-events-none absolute top-2.5 left-12 right-3 z-[450] bg-amber-50/95 border border-amber-200 rounded-xl px-3 py-1.5 text-[11px] text-amber-900 flex items-center gap-1.5 shadow-xs">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
          <span>Map tiles could not load (check internet). Live GPS telemetry remains active.</span>
        </div>
      )}

      {interactivePinMode && (
        <div className="pointer-events-none absolute top-2.5 left-12 z-[450] bg-white/95 border border-[#16803C]/20 rounded-xl px-3 py-1.5 text-[11px] font-semibold text-[#143321] shadow-xs inline-flex items-center gap-1.5">
          <Layers className="w-3.5 h-3.5 text-[#16803C]" />
          <span>Tap map to set exact pin</span>
        </div>
      )}

      <button
        type="button"
        onClick={handleRecenter}
        aria-label="Recenter map"
        title="Recenter map on active route"
        className="absolute bottom-7 right-2.5 z-[450] w-9 h-9 rounded-xl bg-white/95 hover:bg-white border border-[#16803C]/20 text-[#16803C] shadow-md flex items-center justify-center transition-colors"
      >
        <Crosshair className="w-4 h-4" />
      </button>
    </div>
  );
};
