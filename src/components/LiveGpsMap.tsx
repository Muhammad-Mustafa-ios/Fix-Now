import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AdvancedMarker,
  APILoadingStatus,
  InfoWindow,
  Map as GoogleMap,
  MapCameraChangedEvent,
  MapCameraProps,
  MapMouseEvent,
  Pin,
  useApiLoadingStatus,
  useMap,
} from '@vis.gl/react-google-maps';
import { Crosshair, MapPin } from 'lucide-react';
import { DEFAULT_VIEWPORT_CENTER, formatCoordinates, formatDistanceKm, LatLngPoint } from '../utils/geo';

export type GpsMarkerKind =
  | 'customer'
  | 'technician_online'
  | 'technician_busy'
  | 'technician_offline'
  | 'request';

export interface GpsMapMarkerItem {
  id: string;
  kind: GpsMarkerKind;
  position: LatLngPoint;
  title: string;
  subtitle?: string;
  meta?: string;
  distanceKm?: number;
  updatedAt?: string;
  actionLabel?: string;
  onAction?: () => void;
}

interface LiveGpsMapProps {
  markers: GpsMapMarkerItem[];
  center?: LatLngPoint | null;
  zoom?: number;
  heightClassName?: string;
  interactivePinMode?: boolean;
  onPickLocation?: (coords: LatLngPoint) => void;
  emptyStateLabel?: string;
  focusKey?: string;
}

const PIN_STYLES: Record<
  GpsMarkerKind,
  { background: string; borderColor: string; glyphColor: string; label: string }
> = {
  customer: {
    background: '#0B1B36',
    borderColor: '#FFFFFF',
    glyphColor: '#34D399',
    label: 'C',
  },
  technician_online: {
    background: '#047857',
    borderColor: '#FFFFFF',
    glyphColor: '#FFFFFF',
    label: 'T',
  },
  technician_busy: {
    background: '#D97706',
    borderColor: '#FFFFFF',
    glyphColor: '#FFFFFF',
    label: 'B',
  },
  technician_offline: {
    background: '#64748B',
    borderColor: '#FFFFFF',
    glyphColor: '#FFFFFF',
    label: 'O',
  },
  request: {
    background: '#BE123C',
    borderColor: '#FFFFFF',
    glyphColor: '#FFFFFF',
    label: 'R',
  },
};

function getKindBadgeText(kind: GpsMarkerKind): string {
  switch (kind) {
    case 'customer':
      return 'Customer GPS';
    case 'technician_online':
      return 'Online Technician';
    case 'technician_busy':
      return 'On Active Job';
    case 'technician_offline':
      return 'Offline Technician';
    case 'request':
      return 'Service Request';
  }
}

interface MarkerWithAnchorProps {
  item: GpsMapMarkerItem;
  isSelected: boolean;
  onSelect: (id: string, marker: google.maps.marker.AdvancedMarkerElement | null) => void;
}

const MarkerWithAnchor: React.FC<MarkerWithAnchorProps> = ({
  item,
  isSelected,
  onSelect,
}) => {
  const markerInstanceRef = useRef<google.maps.marker.AdvancedMarkerElement | null>(null);
  const style = PIN_STYLES[item.kind];

  const setMarkerRef = useCallback(
    (marker: google.maps.marker.AdvancedMarkerElement | null) => {
      markerInstanceRef.current = marker;
    },
    []
  );

  return (
    <AdvancedMarker
      ref={setMarkerRef}
      position={item.position}
      title={item.title}
      zIndex={isSelected ? 1000 : item.kind === 'customer' ? 500 : 250}
      onClick={() => onSelect(item.id, markerInstanceRef.current)}
    >
      <Pin
        background={style.background}
        borderColor={style.borderColor}
        glyphColor={style.glyphColor}
        glyphText={style.label}
        scale={isSelected ? 1.18 : 1}
      />
    </AdvancedMarker>
  );
};

interface MapBoundsFitterProps {
  markers: GpsMapMarkerItem[];
  focusKey?: string;
}

const MapBoundsFitter: React.FC<MapBoundsFitterProps> = ({ markers, focusKey }) => {
  const map = useMap();
  const lastFittedKeyRef = useRef<string | null>(null);

  const fitKey = useMemo(() => {
    const coordsKey = markers
      .map((m) => `${m.id}:${m.position.lat.toFixed(4)},${m.position.lng.toFixed(4)}`)
      .join('|');
    return `${focusKey || ''}|${coordsKey}`;
  }, [focusKey, markers]);

  useEffect(() => {
    if (!map || markers.length === 0) return;
    if (lastFittedKeyRef.current === fitKey) return;
    lastFittedKeyRef.current = fitKey;

    if (markers.length === 1) {
      map.panTo(markers[0].position);
      return;
    }

    const bounds = new google.maps.LatLngBounds();
    markers.forEach((m) => bounds.extend(m.position));
    map.fitBounds(bounds, 48);
  }, [fitKey, map, markers]);

  return null;
};

const hasGoogleMapsKey = Boolean(
  (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim()
);

const LiveGpsMapInner: React.FC<LiveGpsMapProps> = ({
  markers,
  center,
  zoom = 13,
  heightClassName = 'h-[300px] sm:h-[360px]',
  interactivePinMode = false,
  onPickLocation,
  emptyStateLabel,
  focusKey,
}) => {
  const loadingStatus = useApiLoadingStatus();
  const initialCenter = center || markers[0]?.position || DEFAULT_VIEWPORT_CENTER;

  const [cameraProps, setCameraProps] = useState<MapCameraProps>({
    center: initialCenter,
    zoom,
  });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedAnchor, setSelectedAnchor] =
    useState<google.maps.marker.AdvancedMarkerElement | null>(null);

  const lastCenterStrRef = useRef<string>(
    `${initialCenter.lat.toFixed(5)},${initialCenter.lng.toFixed(5)}`
  );

  useEffect(() => {
    if (!center) return;
    const nextStr = `${center.lat.toFixed(5)},${center.lng.toFixed(5)}`;
    if (nextStr !== lastCenterStrRef.current) {
      lastCenterStrRef.current = nextStr;
      setCameraProps((prev) => ({
        ...prev,
        center,
        zoom: Math.max(prev.zoom || 13, 13),
      }));
    }
  }, [center?.lat, center?.lng]);

  const handleCameraChange = useCallback((ev: MapCameraChangedEvent) => {
    setCameraProps(ev.detail);
  }, []);

  const handleMarkerSelect = useCallback(
    (id: string, anchor: google.maps.marker.AdvancedMarkerElement | null) => {
      setSelectedId(id);
      setSelectedAnchor(anchor);
    },
    []
  );

  const handleMapClick = useCallback(
    (ev: MapMouseEvent) => {
      if (!interactivePinMode || !onPickLocation) return;
      const latLng = ev.detail?.latLng;
      if (!latLng) return;
      onPickLocation({
        lat: Number(latLng.lat.toFixed(6)),
        lng: Number(latLng.lng.toFixed(6)),
      });
    },
    [interactivePinMode, onPickLocation]
  );

  const handleRecenter = () => {
    const target = center || markers[0]?.position || DEFAULT_VIEWPORT_CENTER;
    setCameraProps({ center: target, zoom });
  };

  const selectedMarker = useMemo(
    () => markers.find((m) => m.id === selectedId) ?? null,
    [markers, selectedId]
  );

  if (
    loadingStatus === APILoadingStatus.FAILED ||
    loadingStatus === APILoadingStatus.AUTH_FAILURE
  ) {
    return (
      <div
        className={`${heightClassName} w-full rounded-2xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center p-6 text-center`}
      >
        <MapPin className="w-6 h-6 text-slate-400 mb-2" />
        <p className="text-xs font-semibold text-slate-800">
          Interactive Google Map could not be loaded right now
        </p>
        <p className="text-[11px] text-slate-500 mt-1 max-w-sm">
          {markers.length > 0
            ? `GPS telemetry remains active for ${markers.length} live pin${markers.length > 1 ? 's' : ''}.`
            : 'Use GPS coordinates and area details below to continue.'}
        </p>
      </div>
    );
  }

  return (
    <div
      className={`${heightClassName} w-full rounded-2xl border border-slate-200 overflow-hidden relative bg-slate-100`}
    >
      <GoogleMap
        {...cameraProps}
        mapId="DEMO_MAP_ID"
        gestureHandling="greedy"
        disableDefaultUI={false}
        streetViewControl={false}
        mapTypeControl={false}
        onCameraChanged={handleCameraChange}
        onClick={handleMapClick}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        style={{ width: '100%', height: '100%' }}
      >
        <MapBoundsFitter markers={markers} focusKey={focusKey} />

        {markers.map((item) => (
          <MarkerWithAnchor
            key={item.id}
            item={item}
            isSelected={item.id === selectedId}
            onSelect={handleMarkerSelect}
          />
        ))}

        {selectedMarker && selectedAnchor && (
          <InfoWindow
            anchor={selectedAnchor}
            pixelOffset={[0, -4]}
            onCloseClick={() => {
              setSelectedId(null);
              setSelectedAnchor(null);
            }}
          >
            <div className="min-w-[180px] max-w-[230px] p-1 space-y-1.5 text-slate-900">
              <p className="text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                {getKindBadgeText(selectedMarker.kind)}
              </p>
              <p className="text-xs font-bold text-[#0B1B36]">{selectedMarker.title}</p>
              {selectedMarker.subtitle && (
                <p className="text-[11px] text-slate-600">{selectedMarker.subtitle}</p>
              )}
              {typeof selectedMarker.distanceKm === 'number' && (
                <p className="text-[11px] font-semibold text-emerald-800 tabular-nums">
                  {formatDistanceKm(selectedMarker.distanceKm)} away
                </p>
              )}
              {selectedMarker.meta && (
                <p className="text-[11px] text-slate-500">{selectedMarker.meta}</p>
              )}
              {selectedMarker.updatedAt && (
                <p className="text-[10px] text-slate-400 tabular-nums">
                  Updated {new Date(selectedMarker.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                </p>
              )}
              {selectedMarker.actionLabel && selectedMarker.onAction && (
                <button
                  type="button"
                  onClick={selectedMarker.onAction}
                  className="mt-1 w-full px-2.5 py-1.5 rounded-lg bg-[#16803C] hover:bg-[#11662F] text-white text-[11px] font-bold"
                >
                  {selectedMarker.actionLabel}
                </button>
              )}
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {/* Top Overlay Hint / Empty State */}
      {interactivePinMode && (
        <div className="pointer-events-none absolute top-3 left-3 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl px-3 py-1.5 shadow-xs text-[11px] font-medium text-slate-700">
          Tap anywhere on map to adjust GPS pin
        </div>
      )}

      {!interactivePinMode && markers.length === 0 && emptyStateLabel && (
        <div className="pointer-events-none absolute top-3 left-3 bg-white/95 backdrop-blur-xs border border-slate-200 rounded-xl px-3 py-1.5 shadow-xs text-[11px] font-medium text-slate-700">
          {emptyStateLabel}
        </div>
      )}

      {/* Recenter Button */}
      <button
        type="button"
        onClick={handleRecenter}
        title="Recenter map"
        className="absolute bottom-3 left-3 bg-white/95 hover:bg-white border border-slate-200 text-slate-700 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold shadow-xs inline-flex items-center gap-1.5"
      >
        <Crosshair className="w-3.5 h-3.5 text-emerald-700" />
        <span>Recenter</span>
      </button>
    </div>
  );
};

export const LiveGpsMap: React.FC<LiveGpsMapProps> = (props) => {
  if (!hasGoogleMapsKey) {
    return (
      <div
        className={`${props.heightClassName || 'h-[280px] sm:h-[340px]'} w-full rounded-2xl border border-slate-200 bg-slate-50 flex flex-col items-center justify-center p-6 text-center space-y-2`}
      >
        <MapPin className="w-6 h-6 text-emerald-700" />
        <p className="text-xs font-semibold text-slate-900">
          GPS Telemetry Active ({props.markers.length} pin{props.markers.length === 1 ? '' : 's'})
        </p>
        {props.markers.length > 0 && (
          <div className="flex flex-wrap justify-center gap-2 max-w-md">
            {props.markers.slice(0, 4).map((m) => (
              <span
                key={m.id}
                className="text-[11px] bg-white border border-slate-200 rounded-lg px-2.5 py-1 text-slate-700 tabular-nums"
              >
                {m.title}: {formatCoordinates(m.position.lat, m.position.lng)}
              </span>
            ))}
          </div>
        )}
      </div>
    );
  }

  return <LiveGpsMapInner {...props} />;
};
