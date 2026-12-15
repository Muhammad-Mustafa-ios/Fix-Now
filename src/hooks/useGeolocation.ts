import { useCallback, useEffect, useRef, useState } from 'react';
import { GeoLocation } from '../types/fixnow';
import { calculateHaversineKm } from '../utils/geo';

export type GeolocationStatus =
  | 'idle'
  | 'locating'
  | 'active'
  | 'denied'
  | 'unavailable'
  | 'error';

interface UseGeolocationOptions {
  onLocationUpdate?: (location: GeoLocation) => void;
  minMoveMeters?: number;
  minIntervalMs?: number;
}

export function useGeolocation(options: UseGeolocationOptions = {}) {
  const {
    onLocationUpdate,
    minMoveMeters = 15,
    minIntervalMs = 4000,
  } = options;

  const [status, setStatus] = useState<GeolocationStatus>('idle');
  const [error, setError] = useState<string | null>(null);
  const [isWatching, setIsWatching] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const lastEmittedRef = useRef<{ lat: number; lng: number; time: number } | null>(null);
  const onUpdateRef = useRef(onLocationUpdate);

  useEffect(() => {
    onUpdateRef.current = onLocationUpdate;
  }, [onLocationUpdate]);

  const toGeoLocation = (pos: GeolocationPosition): GeoLocation => ({
    lat: Number(pos.coords.latitude.toFixed(6)),
    lng: Number(pos.coords.longitude.toFixed(6)),
    accuracyMeters: Math.round(pos.coords.accuracy || 0),
    updatedAt: new Date().toISOString(),
    source: 'gps',
  });

  const mapGeoError = (err: GeolocationPositionError): { status: GeolocationStatus; message: string } => {
    if (err.code === err.PERMISSION_DENIED) {
      return {
        status: 'denied',
        message: 'Location access was denied. Allow GPS access in browser settings or click on the map to pin your exact spot.',
      };
    }
    if (err.code === err.POSITION_UNAVAILABLE) {
      return {
        status: 'unavailable',
        message: 'GPS signal is currently unavailable on this device. You can tap the map to set your exact pin.',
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
          lastEmittedRef.current = { lat: geo.lat, lng: geo.lng, time: Date.now() };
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
          maximumAge: 10000,
        }
      );
    });
  }, []);

  const stopWatching = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setIsWatching(false);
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
        const now = Date.now();
        const prev = lastEmittedRef.current;

        if (prev) {
          const movedMeters = calculateHaversineKm(prev, geo) * 1000;
          if (movedMeters < minMoveMeters && now - prev.time < minIntervalMs) {
            return;
          }
        }

        lastEmittedRef.current = { lat: geo.lat, lng: geo.lng, time: now };
        setStatus('active');
        setError(null);
        onUpdateRef.current?.(geo);
      },
      (err) => {
        const mapped = mapGeoError(err);
        setStatus(mapped.status);
        setError(mapped.message);
        stopWatching();
      },
      {
        enableHighAccuracy: true,
        timeout: 15000,
        maximumAge: 5000,
      }
    );
  }, [minIntervalMs, minMoveMeters, stopWatching]);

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
    detectOnce,
    startWatching,
    stopWatching,
  };
}
