import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import { Database, get, getDatabase, onValue, ref, remove, set, update } from 'firebase/database';
import {
  AppNotification,
  LiveLocationNode,
  LiveLocationsBookingRecord,
  PushDeviceTokenRecord,
  RouteSessionRecord,
  ServiceRequest,
  TrackingStatus,
} from '../types/fixnow';
import { isValidCoordinatePair } from '../hooks/useGeolocation';
import { apiUrl } from '../utils/apiUrl';

export type TrackingBackendMode = 'firebase_rtdb' | 'local_sync';

const LOCAL_RTDB_LOCATIONS_KEY = 'fixnow_rtdb_liveLocations_v1';
const LOCAL_RTDB_ROUTES_KEY = 'fixnow_rtdb_routeSessions_v1';
const LOCAL_RTDB_CHANNEL_NAME = 'fixnow_rtdb_realtime_channel_v1';

interface FirebaseConfig {
  apiKey?: string;
  authDomain?: string;
  databaseURL?: string;
  projectId?: string;
  storageBucket?: string;
  messagingSenderId?: string;
  appId?: string;
}

function readFirebaseConfig(): FirebaseConfig {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  return {
    apiKey: env.VITE_FIREBASE_API_KEY?.trim(),
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim(),
    databaseURL: env.VITE_FIREBASE_DATABASE_URL?.trim(),
    projectId: env.VITE_FIREBASE_PROJECT_ID?.trim(),
    storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET?.trim(),
    messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim(),
    appId: env.VITE_FIREBASE_APP_ID?.trim(),
  };
}

let cachedApp: FirebaseApp | null = null;
let cachedDb: Database | null = null;

export function getFirebaseRtdbStatus(): {
  configured: boolean;
  mode: TrackingBackendMode;
  missingFields: string[];
} {
  const cfg = readFirebaseConfig();
  const missing: string[] = [];
  if (!cfg.apiKey) missing.push('VITE_FIREBASE_API_KEY');
  if (!cfg.databaseURL) missing.push('VITE_FIREBASE_DATABASE_URL');
  if (!cfg.projectId) missing.push('VITE_FIREBASE_PROJECT_ID');
  const configured = missing.length === 0;
  return {
    configured,
    mode: configured ? 'firebase_rtdb' : 'local_sync',
    missingFields: missing,
  };
}

function getRealtimeDbInstance(): Database | null {
  const status = getFirebaseRtdbStatus();
  if (!status.configured) return null;
  const cfg = readFirebaseConfig();
  try {
    if (!cachedApp) {
      cachedApp = getApps().length > 0 ? getApps()[0] : initializeApp(cfg);
    }
    if (!cachedDb && cachedApp) {
      cachedDb = getDatabase(cachedApp);
    }
    return cachedDb;
  } catch {
    return null;
  }
}

export function authorizeBookingTrackingAccess(params: {
  booking: Pick<ServiceRequest, 'id' | 'customerId' | 'assignedTechnicianId' | 'status'>;
  actorId: string;
  actorRole: 'customer' | 'technician' | 'admin';
  writeTargetRole?: 'customer' | 'technician';
}): { allowed: boolean; reason?: string } {
  const { booking, actorId, actorRole, writeTargetRole } = params;
  if (!booking?.id || !actorId) {
    return { allowed: false, reason: 'Booking ID and authenticated user ID are required.' };
  }
  const isBookingCustomer = actorRole === 'customer' && booking.customerId === actorId;
  const isAssignedTechnician =
    actorRole === 'technician' &&
    Boolean(booking.assignedTechnicianId) &&
    booking.assignedTechnicianId === actorId;

  if (!isBookingCustomer && !isAssignedTechnician && actorRole !== 'admin') {
    return {
      allowed: false,
      reason: 'Unauthorized: only the booking customer or assigned technician can access tracking data.',
    };
  }

  if (writeTargetRole) {
    if (booking.status === 'completed' || booking.status === 'cancelled') {
      return {
        allowed: false,
        reason: `GPS sharing is disabled because this booking is ${booking.status}.`,
      };
    }
    if (writeTargetRole === 'customer' && !isBookingCustomer) {
      return {
        allowed: false,
        reason: 'Forbidden: only the customer who owns this booking can write customer coordinates.',
      };
    }
    if (writeTargetRole === 'technician' && !isAssignedTechnician) {
      return {
        allowed: false,
        reason: 'Forbidden: only the assigned technician can write technician coordinates.',
      };
    }
  }

  return { allowed: true };
}

export function validateLiveLocationNode(node: Partial<LiveLocationNode> | null | undefined): {
  valid: boolean;
  sanitized?: LiveLocationNode;
  error?: string;
} {
  if (!node || typeof node !== 'object') {
    return { valid: false, error: 'Missing location payload.' };
  }
  if (!isValidCoordinatePair(node.lat, node.lng)) {
    return { valid: false, error: 'Invalid GPS latitude or longitude coordinates.' };
  }
  const updatedAt =
    typeof node.updatedAt === 'number' && Number.isFinite(node.updatedAt) && node.updatedAt > 0
      ? node.updatedAt
      : Date.now();
  const accuracy =
    typeof node.accuracy === 'number' && Number.isFinite(node.accuracy) && node.accuracy >= 0
      ? Math.round(node.accuracy)
      : 0;
  const speed =
    typeof node.speed === 'number' && Number.isFinite(node.speed) && node.speed >= 0
      ? Number(node.speed.toFixed(1))
      : null;
  const heading =
    typeof node.heading === 'number' &&
    Number.isFinite(node.heading) &&
    node.heading >= 0 &&
    node.heading <= 360
      ? Math.round(node.heading)
      : null;

  return {
    valid: true,
    sanitized: {
      lat: Number((node.lat as number).toFixed(6)),
      lng: Number((node.lng as number).toFixed(6)),
      accuracy,
      speed,
      heading,
      updatedAt,
      userId: node.userId,
      role: node.role,
      sharingActive: node.sharingActive ?? true,
    },
  };
}

function readLocalMap<T>(storageKey: string): Record<string, T> {
  if (typeof localStorage === 'undefined') return {};
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, T>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeLocalMap<T>(storageKey: string, nextMap: Record<string, T>, bookingId: string): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextMap));
    } catch {
      // Ignore storage quota errors
    }
  }
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(LOCAL_RTDB_CHANNEL_NAME);
      ch.postMessage({ bookingId, updatedAt: Date.now() });
      ch.close();
    }
  } catch {
    // Fallback uses storage event
  }
}

async function mirrorTrackingToServer(
  endpoint: string,
  payload: unknown
): Promise<void> {
  if (typeof fetch === 'undefined') return;
  try {
    await fetch(apiUrl(endpoint), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Local cross-tab + offline tolerant
  }
}

export async function publishLiveLocation(params: {
  booking: Pick<ServiceRequest, 'id' | 'customerId' | 'assignedTechnicianId' | 'status'>;
  actorId: string;
  actorRole: 'customer' | 'technician';
  location: Omit<LiveLocationNode, 'updatedAt' | 'userId' | 'role'> & { updatedAt?: number };
}): Promise<{ ok: boolean; mode: TrackingBackendMode; error?: string }> {
  const { booking, actorId, actorRole, location } = params;
  const authCheck = authorizeBookingTrackingAccess({
    booking,
    actorId,
    actorRole,
    writeTargetRole: actorRole,
  });
  if (!authCheck.allowed) {
    return {
      ok: false,
      mode: getFirebaseRtdbStatus().mode,
      error: authCheck.reason,
    };
  }

  const validation = validateLiveLocationNode({
    ...location,
    userId: actorId,
    role: actorRole,
    updatedAt: location.updatedAt ?? Date.now(),
  });
  if (!validation.valid || !validation.sanitized) {
    return {
      ok: false,
      mode: getFirebaseRtdbStatus().mode,
      error: validation.error || 'Invalid coordinate payload.',
    };
  }

  const sanitizedNode = validation.sanitized;
  const db = getRealtimeDbInstance();

  if (db) {
    try {
      await set(ref(db, `liveLocations/${booking.id}/${actorRole}`), sanitizedNode);
      return { ok: true, mode: 'firebase_rtdb' };
    } catch (err) {
      return {
        ok: false,
        mode: 'firebase_rtdb',
        error: err instanceof Error ? err.message : 'Failed to write live location to Firebase RTDB.',
      };
    }
  }

  const allLocations = readLocalMap<LiveLocationsBookingRecord>(LOCAL_RTDB_LOCATIONS_KEY);
  const currentRecord = allLocations[booking.id] || {};
  allLocations[booking.id] = {
    ...currentRecord,
    [actorRole]: sanitizedNode,
  };
  writeLocalMap(LOCAL_RTDB_LOCATIONS_KEY, allLocations, booking.id);
  void mirrorTrackingToServer(
    `/api/tracking/locations/${encodeURIComponent(booking.id)}`,
    { role: actorRole, actorId, node: sanitizedNode }
  );
  return { ok: true, mode: 'local_sync' };
}

export async function publishRouteSession(params: {
  booking: Pick<ServiceRequest, 'id' | 'customerId' | 'assignedTechnicianId' | 'status'>;
  actorId: string;
  actorRole: 'customer' | 'technician' | 'admin';
  session: RouteSessionRecord;
}): Promise<{ ok: boolean; mode: TrackingBackendMode; error?: string }> {
  const { booking, actorId, actorRole, session } = params;
  const authCheck = authorizeBookingTrackingAccess({
    booking,
    actorId,
    actorRole,
  });
  if (!authCheck.allowed) {
    return {
      ok: false,
      mode: getFirebaseRtdbStatus().mode,
      error: authCheck.reason,
    };
  }

  const cleanSession: RouteSessionRecord = {
    distanceRemaining: Math.max(0, Math.round(session.distanceRemaining)),
    estimatedArrival: session.estimatedArrival,
    estimatedMinutes: Math.max(0, Math.round(session.estimatedMinutes)),
    routeUpdatedAt: session.routeUpdatedAt || Date.now(),
    trackingStatus: session.trackingStatus,
    routeVersion: Math.max(1, Math.round(session.routeVersion)),
    algorithm: session.algorithm || 'astar',
    polylineCoords: session.polylineCoords,
    graphStatus: session.graphStatus,
    note: session.note,
  };

  const db = getRealtimeDbInstance();
  if (db) {
    try {
      await set(ref(db, `routeSessions/${booking.id}`), cleanSession);
      return { ok: true, mode: 'firebase_rtdb' };
    } catch (err) {
      return {
        ok: false,
        mode: 'firebase_rtdb',
        error: err instanceof Error ? err.message : 'Failed to update route session in Firebase RTDB.',
      };
    }
  }

  const allRoutes = readLocalMap<RouteSessionRecord>(LOCAL_RTDB_ROUTES_KEY);
  allRoutes[booking.id] = cleanSession;
  writeLocalMap(LOCAL_RTDB_ROUTES_KEY, allRoutes, booking.id);
  void mirrorTrackingToServer(
    `/api/tracking/sessions/${encodeURIComponent(booking.id)}`,
    { actorId, actorRole, session: cleanSession }
  );
  return { ok: true, mode: 'local_sync' };
}

export async function stopLiveLocationSharing(params: {
  booking: Pick<ServiceRequest, 'id' | 'customerId' | 'assignedTechnicianId' | 'status'>;
  actorId: string;
  actorRole: 'customer' | 'technician';
  finalStatus: TrackingStatus;
}): Promise<{ ok: boolean; mode: TrackingBackendMode }> {
  const { booking, actorId, actorRole, finalStatus } = params;
  const authCheck = authorizeBookingTrackingAccess({
    booking,
    actorId,
    actorRole,
  });
  if (!authCheck.allowed) {
    return { ok: false, mode: getFirebaseRtdbStatus().mode };
  }

  const db = getRealtimeDbInstance();
  const now = Date.now();
  if (db) {
    try {
      await update(ref(db, `liveLocations/${booking.id}/${actorRole}`), {
        sharingActive: false,
        updatedAt: now,
      });
      await update(ref(db, `routeSessions/${booking.id}`), {
        trackingStatus: finalStatus,
        routeUpdatedAt: now,
      });
      return { ok: true, mode: 'firebase_rtdb' };
    } catch {
      return { ok: false, mode: 'firebase_rtdb' };
    }
  }

  const allLocations = readLocalMap<LiveLocationsBookingRecord>(LOCAL_RTDB_LOCATIONS_KEY);
  const existingLoc = allLocations[booking.id]?.[actorRole];
  if (existingLoc) {
    allLocations[booking.id] = {
      ...allLocations[booking.id],
      [actorRole]: {
        ...existingLoc,
        sharingActive: false,
        updatedAt: now,
      },
    };
    writeLocalMap(LOCAL_RTDB_LOCATIONS_KEY, allLocations, booking.id);
  }

  const allRoutes = readLocalMap<RouteSessionRecord>(LOCAL_RTDB_ROUTES_KEY);
  const existingRoute = allRoutes[booking.id];
  if (existingRoute) {
    allRoutes[booking.id] = {
      ...existingRoute,
      trackingStatus: finalStatus,
      routeUpdatedAt: now,
    };
    writeLocalMap(LOCAL_RTDB_ROUTES_KEY, allRoutes, booking.id);
  }

  return { ok: true, mode: 'local_sync' };
}

export function getSnapshotBookingTracking(bookingId: string): {
  liveLocations: LiveLocationsBookingRecord;
  routeSession: RouteSessionRecord | null;
} {
  const allLocations = readLocalMap<LiveLocationsBookingRecord>(LOCAL_RTDB_LOCATIONS_KEY);
  const allRoutes = readLocalMap<RouteSessionRecord>(LOCAL_RTDB_ROUTES_KEY);
  return {
    liveLocations: allLocations[bookingId] || {},
    routeSession: allRoutes[bookingId] || null,
  };
}

export function subscribeBookingTracking(params: {
  booking: Pick<ServiceRequest, 'id' | 'customerId' | 'assignedTechnicianId' | 'status'>;
  actorId: string;
  actorRole: 'customer' | 'technician' | 'admin';
  onUpdate: (data: {
    liveLocations: LiveLocationsBookingRecord;
    routeSession: RouteSessionRecord | null;
    mode: TrackingBackendMode;
  }) => void;
  onError?: (message: string) => void;
}): () => void {
  const { booking, actorId, actorRole, onUpdate, onError } = params;
  const authCheck = authorizeBookingTrackingAccess({
    booking,
    actorId,
    actorRole,
  });
  if (!authCheck.allowed) {
    onError?.(authCheck.reason || 'Unauthorized tracking subscription.');
    return () => {};
  }

  const db = getRealtimeDbInstance();
  if (db) {
    let latestLocs: LiveLocationsBookingRecord = {};
    let latestRoute: RouteSessionRecord | null = null;
    const emit = () =>
      onUpdate({
        liveLocations: latestLocs,
        routeSession: latestRoute,
        mode: 'firebase_rtdb',
      });

    const unsubLoc = onValue(
      ref(db, `liveLocations/${booking.id}`),
      (snap) => {
        latestLocs = (snap.val() as LiveLocationsBookingRecord | null) || {};
        emit();
      },
      (err) => {
        onError?.(err.message);
      }
    );
    const unsubRoute = onValue(
      ref(db, `routeSessions/${booking.id}`),
      (snap) => {
        latestRoute = (snap.val() as RouteSessionRecord | null) || null;
        emit();
      },
      (err) => {
        onError?.(err.message);
      }
    );

    return () => {
      unsubLoc();
      unsubRoute();
    };
  }

  // Local cross-tab + server polling fallback using identical RTDB schema
  const emitLocalSnapshot = () => {
    const snap = getSnapshotBookingTracking(booking.id);
    onUpdate({
      ...snap,
      mode: 'local_sync',
    });
  };

  emitLocalSnapshot();

  // Also hydrate from Express server tracking cache if another browser/tab wrote there
  let cancelled = false;
  const pollServer = async () => {
    if (typeof fetch === 'undefined' || cancelled) return;
    try {
      const res = await fetch(apiUrl(`/api/tracking/bookings/${encodeURIComponent(booking.id)}`));
      if (!res.ok || cancelled) return;
      const serverData = (await res.json()) as {
        liveLocations?: LiveLocationsBookingRecord;
        routeSession?: RouteSessionRecord | null;
      };
      const localSnap = getSnapshotBookingTracking(booking.id);
      const mergedLocations: LiveLocationsBookingRecord = { ...localSnap.liveLocations };
      let changed = false;

      (['customer', 'technician'] as const).forEach((roleKey) => {
        const srvNode = serverData.liveLocations?.[roleKey];
        const locNode = mergedLocations[roleKey];
        if (srvNode && (!locNode || srvNode.updatedAt > locNode.updatedAt)) {
          mergedLocations[roleKey] = srvNode;
          changed = true;
        }
      });

      let mergedRoute = localSnap.routeSession;
      if (
        serverData.routeSession &&
        (!mergedRoute || serverData.routeSession.routeUpdatedAt > mergedRoute.routeUpdatedAt)
      ) {
        mergedRoute = serverData.routeSession;
        changed = true;
      }

      if (changed) {
        const mapLoc = readLocalMap<LiveLocationsBookingRecord>(LOCAL_RTDB_LOCATIONS_KEY);
        mapLoc[booking.id] = mergedLocations;
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(LOCAL_RTDB_LOCATIONS_KEY, JSON.stringify(mapLoc));
        }
        if (mergedRoute) {
          const mapRoute = readLocalMap<RouteSessionRecord>(LOCAL_RTDB_ROUTES_KEY);
          mapRoute[booking.id] = mergedRoute;
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(LOCAL_RTDB_ROUTES_KEY, JSON.stringify(mapRoute));
          }
        }
        onUpdate({
          liveLocations: mergedLocations,
          routeSession: mergedRoute,
          mode: 'local_sync',
        });
      }
    } catch {
      // Ignore network polling errors when offline
    }
  };

  void pollServer();
  const pollInterval = window.setInterval(() => void pollServer(), 3500);

  const onStorage = (ev: StorageEvent) => {
    if (
      ev.key === LOCAL_RTDB_LOCATIONS_KEY ||
      ev.key === LOCAL_RTDB_ROUTES_KEY ||
      ev.key === null
    ) {
      emitLocalSnapshot();
    }
  };
  window.addEventListener('storage', onStorage);

  let channel: BroadcastChannel | null = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(LOCAL_RTDB_CHANNEL_NAME);
      channel.onmessage = (ev: MessageEvent<{ bookingId?: string }>) => {
        if (!ev.data?.bookingId || ev.data.bookingId === booking.id) {
          emitLocalSnapshot();
        }
      };
    }
  } catch {
    // Ignore BroadcastChannel error
  }

  return () => {
    cancelled = true;
    window.clearInterval(pollInterval);
    window.removeEventListener('storage', onStorage);
    if (channel) channel.close();
  };
}

// ==================== REAL-TIME NOTIFICATIONS & FCM TOKENS (RTDB + FALLBACK) ====================

const LOCAL_RTDB_NOTIFICATIONS_KEY = 'fixnow_rtdb_notifications_v1';
const LOCAL_RTDB_FCM_TOKENS_KEY = 'fixnow_rtdb_fcm_tokens_v1';

export function getFirebaseMessagingApp(): FirebaseApp | null {
  getRealtimeDbInstance();
  return cachedApp;
}

export async function publishNotificationRecord(
  notification: AppNotification
): Promise<{ ok: boolean; mode: TrackingBackendMode }> {
  const db = getRealtimeDbInstance();
  if (db) {
    try {
      await set(ref(db, `notifications/${notification.userId}/${notification.id}`), notification);
      return { ok: true, mode: 'firebase_rtdb' };
    } catch {
      // Fall through to local/API sync mirror on write failure
    }
  }

  const allMap = readLocalMap<AppNotification[]>(LOCAL_RTDB_NOTIFICATIONS_KEY);
  const current = Array.isArray(allMap[notification.userId]) ? allMap[notification.userId] : [];
  if (
    !current.some(
      (n) =>
        n.id === notification.id ||
        (notification.dedupeKey && n.dedupeKey === notification.dedupeKey)
    )
  ) {
    allMap[notification.userId] = [notification, ...current].slice(0, 200);
    writeLocalMap(LOCAL_RTDB_NOTIFICATIONS_KEY, allMap, notification.userId);
  }

  if (typeof fetch !== 'undefined') {
    try {
      await fetch(apiUrl(`/api/notifications/${encodeURIComponent(notification.userId)}`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ notification }),
      });
    } catch {
      // Offline tolerant
    }
  }

  return { ok: true, mode: db ? 'firebase_rtdb' : 'local_sync' };
}

export async function markRtdbNotificationRead(
  userId: string,
  notificationId: string
): Promise<void> {
  const db = getRealtimeDbInstance();
  if (db) {
    try {
      await update(ref(db, `notifications/${userId}/${notificationId}`), { read: true });
      return;
    } catch {
      // Fallback below
    }
  }

  const allMap = readLocalMap<AppNotification[]>(LOCAL_RTDB_NOTIFICATIONS_KEY);
  if (Array.isArray(allMap[userId])) {
    allMap[userId] = allMap[userId].map((n) =>
      n.id === notificationId ? { ...n, read: true } : n
    );
    writeLocalMap(LOCAL_RTDB_NOTIFICATIONS_KEY, allMap, userId);
  }

  if (typeof fetch !== 'undefined') {
    try {
      await fetch(
        apiUrl(
          `/api/notifications/${encodeURIComponent(userId)}/${encodeURIComponent(notificationId)}/read`
        ),
        { method: 'PATCH' }
      );
    } catch {
      // Ignore network errors
    }
  }
}

export async function markAllRtdbNotificationsRead(
  userId: string,
  notificationIds: string[]
): Promise<void> {
  const db = getRealtimeDbInstance();
  if (db && notificationIds.length > 0) {
    try {
      const updates: Record<string, boolean> = {};
      notificationIds.forEach((id) => {
        updates[`notifications/${userId}/${id}/read`] = true;
      });
      await update(ref(db), updates);
      return;
    } catch {
      // Fallback below
    }
  }

  const allMap = readLocalMap<AppNotification[]>(LOCAL_RTDB_NOTIFICATIONS_KEY);
  if (Array.isArray(allMap[userId])) {
    allMap[userId] = allMap[userId].map((n) => ({ ...n, read: true }));
    writeLocalMap(LOCAL_RTDB_NOTIFICATIONS_KEY, allMap, userId);
  }

  if (typeof fetch !== 'undefined') {
    try {
      await fetch(apiUrl(`/api/notifications/${encodeURIComponent(userId)}/read-all`), {
        method: 'PATCH',
      });
    } catch {
      // Ignore network errors
    }
  }
}

export async function deleteRtdbNotification(
  userId: string,
  notificationId: string
): Promise<void> {
  const db = getRealtimeDbInstance();
  if (db) {
    try {
      await remove(ref(db, `notifications/${userId}/${notificationId}`));
      return;
    } catch {
      // Fallback below
    }
  }

  const allMap = readLocalMap<AppNotification[]>(LOCAL_RTDB_NOTIFICATIONS_KEY);
  if (Array.isArray(allMap[userId])) {
    allMap[userId] = allMap[userId].filter((n) => n.id !== notificationId);
    writeLocalMap(LOCAL_RTDB_NOTIFICATIONS_KEY, allMap, userId);
  }

  if (typeof fetch !== 'undefined') {
    try {
      await fetch(
        apiUrl(
          `/api/notifications/${encodeURIComponent(userId)}/${encodeURIComponent(notificationId)}`
        ),
        { method: 'DELETE' }
      );
    } catch {
      // Ignore network errors
    }
  }
}

export function subscribeUserNotifications(params: {
  userId: string;
  onUpdate: (notifications: AppNotification[], mode: TrackingBackendMode) => void;
}): () => void {
  const { userId, onUpdate } = params;
  if (!userId) return () => {};

  const db = getRealtimeDbInstance();
  if (db) {
    const unsub = onValue(ref(db, `notifications/${userId}`), (snap) => {
      const val = snap.val() as Record<string, AppNotification> | null;
      const list = val
        ? Object.values(val).sort(
            (a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
          )
        : [];
      onUpdate(list, 'firebase_rtdb');
    });
    return unsub;
  }

  let cancelled = false;
  const emitLocal = () => {
    const allMap = readLocalMap<AppNotification[]>(LOCAL_RTDB_NOTIFICATIONS_KEY);
    const list = Array.isArray(allMap[userId]) ? allMap[userId] : [];
    onUpdate(list, 'local_sync');
  };
  emitLocal();

  const pollServer = async () => {
    if (typeof fetch === 'undefined' || cancelled) return;
    try {
      const res = await fetch(apiUrl(`/api/notifications/${encodeURIComponent(userId)}`));
      if (!res.ok || cancelled) return;
      const data = (await res.json()) as { notifications?: AppNotification[] };
      if (Array.isArray(data.notifications) && data.notifications.length > 0) {
        onUpdate(data.notifications, 'local_sync');
      }
    } catch {
      // Ignore offline polling errors
    }
  };
  const pollTimer =
    typeof window !== 'undefined' ? window.setInterval(() => void pollServer(), 5000) : null;

  return () => {
    cancelled = true;
    if (pollTimer !== null) window.clearInterval(pollTimer);
  };
}

export async function savePushTokenRecord(
  record: PushDeviceTokenRecord
): Promise<{ ok: boolean; mode: TrackingBackendMode }> {
  const db = getRealtimeDbInstance();
  if (db) {
    try {
      await set(ref(db, `fcmTokens/${record.userId}/${record.id}`), record);
      return { ok: true, mode: 'firebase_rtdb' };
    } catch {
      // Fall back to local/API sync
    }
  }

  const allMap = readLocalMap<PushDeviceTokenRecord[]>(LOCAL_RTDB_FCM_TOKENS_KEY);
  const existing = Array.isArray(allMap[record.userId]) ? allMap[record.userId] : [];
  const next = [
    record,
    ...existing.filter((item) => item.id !== record.id && item.token !== record.token),
  ].slice(0, 15);
  allMap[record.userId] = next;
  writeLocalMap(LOCAL_RTDB_FCM_TOKENS_KEY, allMap, record.userId);

  if (typeof fetch !== 'undefined') {
    try {
      await fetch(apiUrl(`/api/push/tokens/${encodeURIComponent(record.userId)}`), {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ record }),
      });
    } catch {
      // Ignore network errors
    }
  }

  return { ok: true, mode: db ? 'firebase_rtdb' : 'local_sync' };
}

export async function removePushTokenRecord(userId: string, tokenId: string): Promise<void> {
  const db = getRealtimeDbInstance();
  if (db) {
    try {
      await remove(ref(db, `fcmTokens/${userId}/${tokenId}`));
      return;
    } catch {
      // Fallback below
    }
  }

  const allMap = readLocalMap<PushDeviceTokenRecord[]>(LOCAL_RTDB_FCM_TOKENS_KEY);
  if (Array.isArray(allMap[userId])) {
    allMap[userId] = allMap[userId].filter((item) => item.id !== tokenId);
    writeLocalMap(LOCAL_RTDB_FCM_TOKENS_KEY, allMap, userId);
  }

  if (typeof fetch !== 'undefined') {
    try {
      await fetch(
        apiUrl(
          `/api/push/tokens/${encodeURIComponent(userId)}/${encodeURIComponent(tokenId)}`
        ),
        { method: 'DELETE' }
      );
    } catch {
      // Ignore network errors
    }
  }
}

export async function getUserPushTokens(userId: string): Promise<PushDeviceTokenRecord[]> {
  const db = getRealtimeDbInstance();
  if (db) {
    try {
      const snap = await get(ref(db, `fcmTokens/${userId}`));
      const val = snap.val() as Record<string, PushDeviceTokenRecord> | null;
      if (val) return Object.values(val);
    } catch {
      // Fallback below
    }
  }

  const allMap = readLocalMap<PushDeviceTokenRecord[]>(LOCAL_RTDB_FCM_TOKENS_KEY);
  return Array.isArray(allMap[userId]) ? allMap[userId] : [];
}

