import { useCallback, useEffect, useRef, useState } from 'react';
import { GeoLocation } from '../types/fixnow';
import { calculateHaversineKm } from '../utils/geo';

export type GeolocationStatus =
  | 'idle'
  | 'locating'
  | 'active'
  | 'paused'
  | 'denied'
  | 'unavailable'
  | 'offline'
  | 'error';

export function isValidCoordinatePair(lat: unknown, lng: unknown): boolean {
  if (typeof lat !== 'number' || typeof lng !== 'number') return false;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return false;
  if (lat === 0 && lng === 0) return false;
  return true;
}

interface UseGeolocationOptions {
  onLocationUpdate?: (location: GeoLocation) => void;
  minMoveMeters?: number;
  minIntervalMs?: number;
  stationaryHeartbeatMs?: number;
  maxAccuracyMeters?: number;
  staleAfterMs?: number;
}

export function useGeolocation(options: UseGeolocationOptions = {}) {
  const {
    onLocationUpdate,
    minMoveMeters = 8,
    minIntervalMs = 3500,
    stationaryHeartbeatMs = 20000,
    maxAccuracyMeters = 2500,
    staleAfterMs = 30000,
  } = options;

  const [status, setStatus] = useState<GeolocationStatus>(() =>
    typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'idle'
  );
  const [error, setError] = useState<string | null>(null);
  const [isWatching, setIsWatching] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  );
  const [lastUpdatedAt, setLastUpdatedAt] = useState<number | null>(null);
  const [lastFix, setLastFix] = useState<GeoLocation | null>(null);
  const [isStale, setIsStale] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const lastEmittedRef = useRef<{ lat: number; lng: number; time: number } | null>(null);
  const onUpdateRef = useRef(onLocationUpdate);

  useEffect(() => {
    onUpdateRef.current = onLocationUpdate;
  }, [onLocationUpdate]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => {
      setIsOnline(true);
      setStatus((prev) => (prev === 'offline' ? 'idle' : prev));
    };
    const handleOffline = () => {
      setIsOnline(false);
      setStatus('offline');
      setError('Internet connection lost. Live GPS updates will resume when online.');
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    if (!lastUpdatedAt) {
      setIsStale(false);
      return;
    }
    const timer = window.setInterval(() => {
      setIsStale(Date.now() - lastUpdatedAt > staleAfterMs);
    }, 4000);
    return () => window.clearInterval(timer);
  }, [lastUpdatedAt, staleAfterMs]);

  const toGeoLocation = (pos: GeolocationPosition): GeoLocation | null => {
    const rawLat = pos.coords.latitude;
    const rawLng = pos.coords.longitude;
    if (!isValidCoordinatePair(rawLat, rawLng)) {
      return null;
    }
    const speedMs =
      typeof pos.coords.speed === 'number' && Number.isFinite(pos.coords.speed) && pos.coords.speed >= 0
        ? pos.coords.speed
        : null;
    const heading =
      typeof pos.coords.heading === 'number' &&
      Number.isFinite(pos.coords.heading) &&
      pos.coords.heading >= 0 &&
      pos.coords.heading <= 360
        ? Math.round(pos.coords.heading)
        : undefined;

    return {
      lat: Number(rawLat.toFixed(6)),
      lng: Number(rawLng.toFixed(6)),
      accuracyMeters: Math.round(pos.coords.accuracy || 0),
      speedKmh: speedMs !== null ? Number((speedMs * 3.6).toFixed(1)) : undefined,
      headingDeg: heading,
      updatedAt: new Date().toISOString(),
      source: 'gps',
    };
  };

  const mapGeoError = (
    err: GeolocationPositionError
  ): { status: GeolocationStatus; message: string } => {
    if (err.code === err.PERMISSION_DENIED) {
      return {
        status: 'denied',
        message:
          'Location access was denied. Allow GPS access in browser settings or click on the map to pin your exact spot.',
      };
    }
    if (err.code === err.POSITION_UNAVAILABLE) {
      return {
        status: 'unavailable',
        message:
          'GPS signal is currently unavailable on this device. You can tap the map to set your exact pin.',
      };
    }
    return {
      status: 'error',
      message: 'GPS request timed out. Please retry or click the map to set your location.',
    };
  };

  const detectOnce = useCallback((): Promise<GeoLocation | null> => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable');
      setError('This browser does not support GPS geolocation. Click the map to set your pin.');
      return Promise.resolve(null);
    }

    setStatus('locating');
    setError(null);

    return new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const geo = toGeoLocation(pos);
          if (!geo) {
            setStatus('error');
            setError('Received invalid GPS coordinates from device. Please retry.');
            resolve(null);
            return;
          }
          const now = Date.now();
          lastEmittedRef.current = { lat: geo.lat, lng: geo.lng, time: now };
          setLastUpdatedAt(now);
          setLastFix(geo);
          setIsStale(false);
          setStatus('active');
          setError(null);
          onUpdateRef.current?.(geo);
          resolve(geo);
        },
        (err) => {
          const mapped = mapGeoError(err);
          setStatus(mapped.status);
          setError(mapped.message);
          resolve(null);
        },
        {
          enableHighAccuracy: true,
          timeout: 10000,
          maximumAge: 8000,
        }
      );
    });
  }, []);

  const stopWatching = useCallback((markPaused = false) => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsWatching(false);
    if (markPaused) {
      setStatus((prev) => (prev === 'active' || prev === 'locating' ? 'paused' : prev));
    }
  }, []);

  const startWatching = useCallback(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setStatus('unavailable');
      setError('This browser does not support continuous GPS tracking.');
      return;
    }
    if (watchIdRef.current !== null) return;

    setStatus('locating');
    setError(null);
    setIsWatching(true);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const geo = toGeoLocation(pos);
        if (!geo) return;

        if (
          typeof geo.accuracyMeters === 'number' &&
          geo.accuracyMeters > maxAccuracyMeters &&
          lastEmittedRef.current
        ) {
          // Reject severe GPS drift spikes while retaining the previous accurate fix
          return;
        }

        const now = Date.now();
        const prev = lastEmittedRef.current;

        if (prev) {
          const elapsed = now - prev.time;
          if (elapsed < minIntervalMs) {
            return;
          }
          const movedMeters = calculateHaversineKm(prev, geo) * 1000;
          // Stationary write suppression: skip redundant database updates if movement is below threshold
          if (movedMeters < minMoveMeters && elapsed < stationaryHeartbeatMs) {
            setLastUpdatedAt(now);
            setIsStale(false);
            setStatus('active');
            return;
          }
        }

        lastEmittedRef.current = { lat: geo.lat, lng: geo.lng, time: now };
        setLastUpdatedAt(now);
        setLastFix(geo);
        setIsStale(false);
        setStatus(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'active');
        setError(null);
        onUpdateRef.current?.(geo);
      },
      (err) => {
        const mapped = mapGeoError(err);
        setStatus(mapped.status);
        setError(mapped.message);
        stopWatching(false);
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 4000,
      }
    );
  }, [maxAccuracyMeters, minIntervalMs, minMoveMeters, stationaryHeartbeatMs, stopWatching]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  return {
    status,
    error,
    isWatching,
    isOnline,
    isStale,
    lastUpdatedAt,
    lastFix,
    detectOnce,
    startWatching,
    stopWatching,
  };
}
