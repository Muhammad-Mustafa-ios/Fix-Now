import { Channel, Query } from 'appwrite';
import { isValidCoordinatePair } from '../hooks/useGeolocation';
import {
  APPWRITE_IDS,
  appwriteConfigStatus,
  getRealtime,
  getTablesDB,
  isAppwriteConfigured,
} from '../lib/appwrite';
import {
  AppNotification,
  LiveLocationNode,
  LiveLocationsBookingRecord,
  PushDeviceTokenRecord,
  PushPlatform,
  RouteSessionRecord,
  ServiceRequest,
  TrackingStatus,
  UserRole,
} from '../types/fixnow';
import { apiUrl } from '../utils/apiUrl';
import {
  AppwriteNotificationRow,
  callOperationsFunction,
  mapNotificationRow,
} from './appwriteRepository';

export type TrackingBackendMode = 'appwrite_realtime' | 'local_sync';

// Ephemeral in-memory fallback map ONLY used in non-browser/unconfigured Node test environments
const memoryLocationsMap = new Map<string, LiveLocationsBookingRecord>();
const memoryRoutesMap = new Map<string, RouteSessionRecord>();
const memoryPushTokensMap = new Map<string, PushDeviceTokenRecord[]>();

export function getRealtimeTrackingStatus(): {
  configured: boolean;
  mode: TrackingBackendMode;
  missingFields: string[];
} {
  if (isAppwriteConfigured) {
    return {
      configured: true,
      mode: 'appwrite_realtime',
      missingFields: [],
    };
  }
  return {
    configured: false,
    mode: 'local_sync',
    missingFields: appwriteConfigStatus.missingVars,
  };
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

interface AppwriteTrackingRow {
  $id: string;
  requestId: string;
  role: 'customer' | 'technician';
  technicianId?: string | null;
  customerId?: string | null;
  latitude: number;
  longitude: number;
  accuracy?: number;
  speed?: number | null;
  heading?: number | null;
  sharingActive?: boolean;
  recordedAt?: string;
}

interface AppwriteRouteSessionRow {
  $id: string;
  requestId: string;
  distance?: number;
  estimatedArrival?: string;
  estimatedDuration?: number;
  updatedAt?: string;
  trackingStatus?: TrackingStatus;
  routeVersion?: number;
  algorithm?: RouteSessionRecord['algorithm'];
  routePolyline?: string | null;
  graphStatus?: RouteSessionRecord['graphStatus'] | null;
  note?: string | null;
}

export interface AdminTrackingRecord {
  requestId: string;
  technicianId: string;
  location: LiveLocationNode;
  routeSession: RouteSessionRecord | null;
}

export interface AdminTrackingSnapshot {
  records: AdminTrackingRecord[];
  limited: boolean;
}

function mapTrackingRow(row: AppwriteTrackingRow): LiveLocationNode {
  const updatedMs = row.recordedAt ? Date.parse(row.recordedAt) : Date.now();
  return {
    lat: row.latitude,
    lng: row.longitude,
    accuracy: row.accuracy ?? 0,
    speed: row.speed ?? null,
    heading: row.heading ?? null,
    updatedAt: Number.isFinite(updatedMs) ? updatedMs : Date.now(),
    userId: row.role === 'technician' ? row.technicianId ?? undefined : row.customerId ?? undefined,
    role: row.role,
    sharingActive: row.sharingActive ?? true,
  };
}

function mapRouteRow(row: AppwriteRouteSessionRow): RouteSessionRecord {
  let polylineCoords: RouteSessionRecord['polylineCoords'] | undefined;
  if (row.routePolyline) {
    try {
      polylineCoords = JSON.parse(row.routePolyline) as RouteSessionRecord['polylineCoords'];
    } catch {
      polylineCoords = undefined;
    }
  }
  const updatedMs = row.updatedAt ? Date.parse(row.updatedAt) : Date.now();
  return {
    distanceRemaining: row.distance ?? 0,
    estimatedArrival: row.estimatedArrival || '',
    estimatedMinutes: row.estimatedDuration ?? 0,
    routeUpdatedAt: Number.isFinite(updatedMs) ? updatedMs : Date.now(),
    trackingStatus: row.trackingStatus || 'idle',
    routeVersion: row.routeVersion ?? 1,
    algorithm: row.algorithm ?? 'astar',
    polylineCoords,
    graphStatus: row.graphStatus ?? undefined,
    note: row.note ?? undefined,
  };
}

export function isAdminTrackingLocationStale(
  updatedAt: number,
  now = Date.now(),
  staleAfterMs = 30_000
): boolean {
  const ageMs = now - updatedAt;
  return !Number.isFinite(updatedAt) || ageMs > staleAfterMs || ageMs < -60_000;
}

export function mapAdminTrackingSnapshot(
  locations: AppwriteTrackingRow[],
  routes: AppwriteRouteSessionRow[],
  limited = false
): AdminTrackingSnapshot {
  const routesByRequest = new Map<string, RouteSessionRecord>();
  for (const row of routes) {
    const route = mapRouteRow(row);
    if (!row.updatedAt || !Number.isFinite(Date.parse(row.updatedAt))) {
      route.routeUpdatedAt = 0;
    }
    routesByRequest.set(row.requestId, route);
  }
  const records = locations
    .filter(
      (row): row is AppwriteTrackingRow & { technicianId: string } =>
        row.role === 'technician' &&
        Boolean(row.technicianId) &&
        row.sharingActive !== false &&
        isValidCoordinatePair(row.latitude, row.longitude)
    )
    .map((row) => {
      const location = mapTrackingRow(row);
      if (!row.recordedAt || !Number.isFinite(Date.parse(row.recordedAt))) {
        location.updatedAt = 0;
      }
      return {
        requestId: row.requestId,
        technicianId: row.technicianId,
        location,
        routeSession: routesByRequest.get(row.requestId) ?? null,
      };
    });

  return { records, limited };
}

export function subscribeAdminTracking(params: {
  onUpdate: (snapshot: AdminTrackingSnapshot) => void;
  onError: (message: string) => void;
  onConnectionChange: (status: 'connecting' | 'connected' | 'polling' | 'unavailable') => void;
}): () => void {
  const { onUpdate, onError, onConnectionChange } = params;
  if (!isAppwriteConfigured) {
    onConnectionChange('unavailable');
    onError('Live tracking is unavailable because Appwrite is not configured.');
    return () => {};
  }

  let active = true;
  let tablesDB: ReturnType<typeof getTablesDB>;
  let realtime: ReturnType<typeof getRealtime>;
  try {
    tablesDB = getTablesDB();
    realtime = getRealtime();
  } catch {
    onConnectionChange('unavailable');
    onError('Live tracking is unavailable. Check the Appwrite connection.');
    return () => {};
  }

  const databaseId = APPWRITE_IDS.databaseId;
  let unsubscribeRealtime: (() => Promise<void>) | null = null;
  let snapshotLoading = false;
  const loadSnapshot = async () => {
    if (snapshotLoading) return;
    snapshotLoading = true;
    try {
      const [locationsRes, routesRes] = await Promise.all([
        tablesDB.listRows({
          databaseId,
          tableId: APPWRITE_IDS.tables.liveTrackingLocations,
          queries: [Query.limit(500)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: APPWRITE_IDS.tables.routeSessions,
          queries: [Query.limit(500)],
        }),
      ]);
      if (!active) return;

      onUpdate(
        mapAdminTrackingSnapshot(
          locationsRes.rows as unknown as AppwriteTrackingRow[],
          routesRes.rows as unknown as AppwriteRouteSessionRow[],
          locationsRes.total > locationsRes.rows.length ||
            routesRes.total > routesRes.rows.length
        )
      );
    } catch {
      if (active) onError('Could not load live GPS tracking data. Retrying automatically.');
    } finally {
      snapshotLoading = false;
    }
  };

  onConnectionChange('connecting');
  void loadSnapshot();
  void realtime
    .subscribe(
      [
        Channel.tablesdb(databaseId).table(APPWRITE_IDS.tables.liveTrackingLocations).row(),
        Channel.tablesdb(databaseId).table(APPWRITE_IDS.tables.routeSessions).row(),
      ],
      () => {
        if (active) void loadSnapshot();
      }
    )
    .then((subscription) => {
      if (!active) {
        void subscription.unsubscribe();
        return;
      }
      unsubscribeRealtime = subscription.unsubscribe;
      onConnectionChange('connected');
      void loadSnapshot();
    })
    .catch(() => {
      if (active) {
        onConnectionChange('polling');
        onError('Realtime tracking disconnected; periodic refresh will continue.');
      }
    });

  const pollTimer =
    typeof window !== 'undefined' ? window.setInterval(() => void loadSnapshot(), 8000) : null;

  return () => {
    active = false;
    if (pollTimer !== null) window.clearInterval(pollTimer);
    if (unsubscribeRealtime) void unsubscribeRealtime();
  };
}

async function mirrorTrackingToServer(endpoint: string, payload: unknown): Promise<void> {
  if (typeof fetch === 'undefined') return;
  try {
    await fetch(apiUrl(endpoint), {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    // Ignore when Express server API is unavailable (e.g. static Netlify deployment)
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
      mode: getRealtimeTrackingStatus().mode,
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
      mode: getRealtimeTrackingStatus().mode,
      error: validation.error || 'Invalid coordinate payload.',
    };
  }

  const sanitizedNode = validation.sanitized;

  if (isAppwriteConfigured) {
    try {
      const response = await callOperationsFunction('publish_live_location', {
        requestId: booking.id,
        location: {
          lat: sanitizedNode.lat,
          lng: sanitizedNode.lng,
          speed: sanitizedNode.speed ?? null,
          heading: sanitizedNode.heading ?? null,
          accuracy: sanitizedNode.accuracy ?? 0,
          sharingActive: sanitizedNode.sharingActive ?? true,
        },
      });
      if (!response.ok) {
        return {
          ok: false,
          mode: 'appwrite_realtime',
          error: response.error || 'Unable to publish live location update.',
        };
      }
      return { ok: true, mode: 'appwrite_realtime' };
    } catch {
      return {
        ok: false,
        mode: 'appwrite_realtime',
        error: 'Unable to publish live location update.',
      };
    }
  }

  const existing = memoryLocationsMap.get(booking.id) || {};
  memoryLocationsMap.set(booking.id, { ...existing, [actorRole]: sanitizedNode });
  void mirrorTrackingToServer(`/api/tracking/locations/${encodeURIComponent(booking.id)}`, {
    role: actorRole,
    actorId,
    node: sanitizedNode,
  });
  return { ok: true, mode: 'local_sync' };
}

export async function publishRouteSession(params: {
  booking: Pick<ServiceRequest, 'id' | 'customerId' | 'assignedTechnicianId' | 'status'>;
  actorId: string;
  actorRole: 'technician';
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
      mode: getRealtimeTrackingStatus().mode,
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

  if (isAppwriteConfigured) {
    try {
      const response = await callOperationsFunction('publish_route_session', {
        requestId: booking.id,
        session: cleanSession,
      });
      if (!response.ok) {
        return {
          ok: false,
          mode: 'appwrite_realtime',
          error: response.error || 'Unable to publish route session.',
        };
      }
      return { ok: true, mode: 'appwrite_realtime' };
    } catch {
      return {
        ok: false,
        mode: 'appwrite_realtime',
        error: 'Unable to publish route session update.',
      };
    }
  }

  memoryRoutesMap.set(booking.id, cleanSession);
  void mirrorTrackingToServer(`/api/tracking/sessions/${encodeURIComponent(booking.id)}`, {
    actorId,
    actorRole,
    session: cleanSession,
  });
  return { ok: true, mode: 'local_sync' };
}

export async function stopLiveLocationSharing(params: {
  booking: Pick<ServiceRequest, 'id' | 'customerId' | 'assignedTechnicianId' | 'status'>;
  actorId: string;
  actorRole: 'technician';
  finalStatus: TrackingStatus;
}): Promise<{ ok: boolean; mode: TrackingBackendMode; error?: string }> {
  const { booking, actorId, actorRole, finalStatus } = params;
  const authCheck = authorizeBookingTrackingAccess({
    booking,
    actorId,
    actorRole,
  });
  if (!authCheck.allowed) {
    return { ok: false, mode: getRealtimeTrackingStatus().mode };
  }

  const now = Date.now();
  if (isAppwriteConfigured) {
    try {
      const response = await callOperationsFunction('stop_live_location_sharing', {
        requestId: booking.id,
        finalStatus,
      });
      if (!response.ok) {
        return {
          ok: false,
          mode: 'appwrite_realtime',
          error: response.error || 'Unable to stop live tracking.',
        };
      }
      return { ok: true, mode: 'appwrite_realtime' };
    } catch (err) {
      return {
        ok: false,
        mode: 'appwrite_realtime',
        error: err instanceof Error ? err.message : 'Unable to stop live tracking.',
      };
    }
  }

  const existing = memoryLocationsMap.get(booking.id);
  if (existing?.[actorRole]) {
    memoryLocationsMap.set(booking.id, {
      ...existing,
      [actorRole]: { ...existing[actorRole]!, sharingActive: false, updatedAt: now },
    });
  }
  const existingRoute = memoryRoutesMap.get(booking.id);
  if (existingRoute) {
    memoryRoutesMap.set(booking.id, {
      ...existingRoute,
      trackingStatus: finalStatus,
      routeUpdatedAt: now,
    });
  }
  return { ok: true, mode: 'local_sync' };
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

  if (isAppwriteConfigured) {
    let active = true;
    let tablesDB: ReturnType<typeof getTablesDB>;
    let realtime: ReturnType<typeof getRealtime>;
    try {
      tablesDB = getTablesDB();
      realtime = getRealtime();
    } catch {
      onError?.('Live tracking is unavailable. Check your Appwrite connection and retry.');
      return () => {};
    }
    const dbId = APPWRITE_IDS.databaseId;

    const loadSnapshot = async () => {
      try {
        const [locRes, routeRes] = await Promise.all([
          tablesDB.listRows({
            databaseId: dbId,
            tableId: APPWRITE_IDS.tables.liveTrackingLocations,
            queries: [Query.equal('requestId', booking.id), Query.limit(10)],
          }),
          tablesDB.listRows({
            databaseId: dbId,
            tableId: APPWRITE_IDS.tables.routeSessions,
            queries: [Query.equal('requestId', booking.id), Query.limit(1)],
          }),
        ]);

        if (!active) return;

        const liveLocations: LiveLocationsBookingRecord = {};
        (locRes.rows as unknown as AppwriteTrackingRow[]).forEach((row) => {
          liveLocations[row.role] = mapTrackingRow(row);
        });

        const firstRoute = routeRes.rows[0] as unknown as AppwriteRouteSessionRow | undefined;
        const routeSession = firstRoute ? mapRouteRow(firstRoute) : null;

        onUpdate({
          liveLocations,
          routeSession,
          mode: 'appwrite_realtime',
        });
      } catch {
        if (active) {
          onError?.('Unable to load live tracking data.');
        }
      }
    };

    void loadSnapshot();

    let unsubscribeRealtime: (() => Promise<void>) | null = null;
    void Promise.resolve()
      .then(() =>
        realtime.subscribe(
          [
            Channel.tablesdb(dbId).table(APPWRITE_IDS.tables.liveTrackingLocations).row(),
            Channel.tablesdb(dbId).table(APPWRITE_IDS.tables.routeSessions).row(),
          ],
          (event) => {
            if (!active) return;
            const payload = event.payload as { requestId?: string } | undefined;
            if (!payload?.requestId || payload.requestId === booking.id) {
              void loadSnapshot();
            }
          }
        )
      )
      .then((sub) => {
        if (!active) {
          void sub.unsubscribe();
        } else {
          unsubscribeRealtime = sub.unsubscribe;
        }
      })
      .catch(() => {
        if (active) {
          onError?.('Live tracking updates are unavailable. Periodic refresh will continue.');
        }
      });

    const pollTimer =
      typeof window !== 'undefined' ? window.setInterval(() => void loadSnapshot(), 8000) : null;

    return () => {
      active = false;
      if (pollTimer !== null) window.clearInterval(pollTimer);
      if (unsubscribeRealtime) {
        void unsubscribeRealtime();
      }
    };
  }

  onUpdate({
    liveLocations: memoryLocationsMap.get(booking.id) || {},
    routeSession: memoryRoutesMap.get(booking.id) || null,
    mode: 'local_sync',
  });
  return () => {};
}

export function subscribeUserNotifications(params: {
  userId: string;
  onUpdate: (notifications: AppNotification[], mode: TrackingBackendMode) => void;
  onError?: (message: string) => void;
}): () => void {
  const { userId, onUpdate, onError } = params;
  if (!userId || !isAppwriteConfigured) return () => {};

  let active = true;
  let tablesDB: ReturnType<typeof getTablesDB>;
  let realtime: ReturnType<typeof getRealtime>;
  try {
    tablesDB = getTablesDB();
    realtime = getRealtime();
  } catch {
    onError?.('Notifications are unavailable. Check your Appwrite connection and retry.');
    return () => {};
  }
  const dbId = APPWRITE_IDS.databaseId;

  const loadNotifications = async () => {
    try {
      const res = await tablesDB.listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.notifications,
        queries: [Query.equal('userId', userId), Query.orderDesc('createdAt'), Query.limit(200)],
      });
      if (!active) return;
      onUpdate(
        (res.rows as unknown as AppwriteNotificationRow[]).map(mapNotificationRow),
        'appwrite_realtime'
      );
    } catch {
      if (active) {
        onError?.('Could not load notifications. Check your connection and retry.');
      }
    }
  };

  void loadNotifications();

  let unsubscribeRealtime: (() => Promise<void>) | null = null;
  void realtime
    .subscribe(Channel.tablesdb(dbId).table(APPWRITE_IDS.tables.notifications).row(), (event) => {
      if (!active) return;
      const payload = event.payload as { userId?: string } | undefined;
      if (!payload?.userId || payload.userId === userId) {
        void loadNotifications();
      }
    })
    .then((sub) => {
      if (!active) {
        void sub.unsubscribe();
      } else {
        unsubscribeRealtime = sub.unsubscribe;
      }
    })
    .catch(() => {
      if (active) {
        onError?.('Live notification updates are unavailable. Reload the page to reconnect.');
      }
    });

  return () => {
    active = false;
    if (unsubscribeRealtime) {
      void unsubscribeRealtime();
    }
  };
}

interface AppwritePushTokenRow {
  $id: string;
  userId: string;
  role: UserRole;
  platform: PushPlatform;
  deviceToken: string;
  deviceLabel?: string;
  enabled?: boolean;
  createdAt?: string;
  updatedAt?: string;
  $createdAt?: string;
  $updatedAt?: string;
}

function mapPushTokenRow(row: AppwritePushTokenRow): PushDeviceTokenRecord {
  return {
    id: row.$id,
    userId: row.userId,
    role: row.role,
    platform: row.platform,
    token: row.deviceToken,
    deviceLabel: row.deviceLabel || 'Web Browser',
    enabled: Boolean(row.enabled),
    createdAt: row.createdAt || row.$createdAt || new Date().toISOString(),
    updatedAt: row.updatedAt || row.$updatedAt || new Date().toISOString(),
  };
}

export async function savePushTokenRecord(
  record: PushDeviceTokenRecord
): Promise<{ ok: boolean; mode: TrackingBackendMode; tokenId?: string }> {
  if (isAppwriteConfigured) {
    try {
      const response = await callOperationsFunction<{ tokenId?: string }>('save_push_token', {
        deviceId: record.id,
        deviceToken: record.token,
        platform: record.platform,
        deviceLabel: record.deviceLabel,
        enabled: record.enabled,
      });
      if (!response.ok || !response.tokenId) return { ok: false, mode: 'appwrite_realtime' };
      return { ok: true, mode: 'appwrite_realtime', tokenId: response.tokenId };
    } catch {
      return { ok: false, mode: 'appwrite_realtime' };
    }
  }

  const list = memoryPushTokensMap.get(record.userId) || [];
  memoryPushTokensMap.set(
    record.userId,
    [record, ...list.filter((t) => t.id !== record.id)].slice(0, 10)
  );
  return { ok: true, mode: 'local_sync' };
}

export async function removePushTokenRecord(userId: string, tokenId: string): Promise<void> {
  if (isAppwriteConfigured) {
    const response = await callOperationsFunction('remove_push_token', { tokenId });
    if (!response.ok) throw new Error(response.error || 'Unable to remove push token.');
    return;
  }

  const list = memoryPushTokensMap.get(userId) || [];
  memoryPushTokensMap.set(
    userId,
    list.filter((t) => t.id !== tokenId)
  );
}

export async function getUserPushTokens(userId: string): Promise<PushDeviceTokenRecord[]> {
  if (isAppwriteConfigured) {
    try {
      const tablesDB = getTablesDB();
      const res = await tablesDB.listRows({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.pushDeviceTokens,
        queries: [Query.equal('userId', userId), Query.orderDesc('updatedAt'), Query.limit(20)],
      });
      return (res.rows as unknown as AppwritePushTokenRow[]).map(mapPushTokenRow);
    } catch {
      return [];
    }
  }

  return memoryPushTokensMap.get(userId) || [];
}
