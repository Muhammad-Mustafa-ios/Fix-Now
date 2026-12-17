import { Channel, Permission, Query, Role } from 'appwrite';
import { isValidCoordinatePair } from '../hooks/useGeolocation';
import {
  APPWRITE_IDS,
  appwriteConfigStatus,
  getRealtime,
  getTablesDB,
  isAppwriteConfigured,
  makeAppwriteId,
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
import { AppwriteNotificationRow, mapNotificationRow } from './appwriteRepository';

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

function buildTrackingPermissions(
  booking: Pick<ServiceRequest, 'customerId' | 'assignedTechnicianId'>,
  writerId: string
): string[] {
  const perms = new Set([
    Permission.read(Role.user(booking.customerId)),
    Permission.read(Role.label('admin')),
    Permission.update(Role.user(writerId)),
  ]);
  if (booking.assignedTechnicianId) {
    perms.add(Permission.read(Role.user(booking.assignedTechnicianId)));
  }
  return Array.from(perms);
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
      const tablesDB = getTablesDB();
      await tablesDB.upsertRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.liveTrackingLocations,
        rowId: makeAppwriteId('loc', `${booking.id}_${actorRole}`),
        data: {
          requestId: booking.id,
          role: actorRole,
          technicianId: actorRole === 'technician' ? actorId : booking.assignedTechnicianId || null,
          customerId: booking.customerId,
          latitude: sanitizedNode.lat,
          longitude: sanitizedNode.lng,
          speed: sanitizedNode.speed ?? null,
          heading: sanitizedNode.heading ?? null,
          accuracy: sanitizedNode.accuracy ?? 0,
          sharingActive: sanitizedNode.sharingActive ?? true,
          recordedAt: new Date(sanitizedNode.updatedAt).toISOString(),
        },
        permissions: buildTrackingPermissions(booking, actorId),
      });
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
      const tablesDB = getTablesDB();
      const nowIso = new Date(cleanSession.routeUpdatedAt).toISOString();
      await tablesDB.upsertRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.routeSessions,
        rowId: makeAppwriteId('rte', booking.id),
        data: {
          requestId: booking.id,
          distance: cleanSession.distanceRemaining,
          estimatedDuration: cleanSession.estimatedMinutes,
          estimatedArrival: cleanSession.estimatedArrival || '',
          routePolyline: cleanSession.polylineCoords
            ? JSON.stringify(cleanSession.polylineCoords)
            : null,
          trackingStatus: cleanSession.trackingStatus,
          routeVersion: cleanSession.routeVersion,
          algorithm: cleanSession.algorithm ?? 'astar',
          graphStatus: cleanSession.graphStatus ?? null,
          note: cleanSession.note ?? null,
          startedAt: nowIso,
          updatedAt: nowIso,
        },
        permissions: buildTrackingPermissions(booking, actorId),
      });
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
    return { ok: false, mode: getRealtimeTrackingStatus().mode };
  }

  const now = Date.now();
  const nowIso = new Date(now).toISOString();
  if (isAppwriteConfigured) {
    const tablesDB = getTablesDB();
    await Promise.all([
      tablesDB
        .updateRow({
          databaseId: APPWRITE_IDS.databaseId,
          tableId: APPWRITE_IDS.tables.liveTrackingLocations,
          rowId: makeAppwriteId('loc', `${booking.id}_${actorRole}`),
          data: { sharingActive: false, recordedAt: nowIso },
        })
        .catch(() => undefined),
      tablesDB
        .updateRow({
          databaseId: APPWRITE_IDS.databaseId,
          tableId: APPWRITE_IDS.tables.routeSessions,
          rowId: makeAppwriteId('rte', booking.id),
          data: { trackingStatus: finalStatus, updatedAt: nowIso },
        })
        .catch(() => undefined),
    ]);
    return { ok: true, mode: 'appwrite_realtime' };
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
    const tablesDB = getTablesDB();
    const realtime = getRealtime();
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
    void realtime
      .subscribe(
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
      .then((sub) => {
        if (!active) {
          void sub.unsubscribe();
        } else {
          unsubscribeRealtime = sub.unsubscribe;
        }
      })
      .catch(() => undefined);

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
}): () => void {
  const { userId, onUpdate } = params;
  if (!userId || !isAppwriteConfigured) return () => {};

  let active = true;
  const tablesDB = getTablesDB();
  const realtime = getRealtime();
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
      // Ignore transient load error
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
    .catch(() => undefined);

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
): Promise<{ ok: boolean; mode: TrackingBackendMode }> {
  if (isAppwriteConfigured) {
    try {
      const tablesDB = getTablesDB();
      await tablesDB.upsertRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.pushDeviceTokens,
        rowId: makeAppwriteId('psh', record.id),
        data: {
          userId: record.userId,
          role: record.role,
          platform: record.platform,
          deviceToken: record.token,
          deviceLabel: record.deviceLabel,
          enabled: record.enabled,
          createdAt: record.createdAt,
          updatedAt: record.updatedAt,
        },
        permissions: [
          Permission.read(Role.user(record.userId)),
          Permission.update(Role.user(record.userId)),
          Permission.delete(Role.user(record.userId)),
        ],
      });
      return { ok: true, mode: 'appwrite_realtime' };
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
    try {
      const tablesDB = getTablesDB();
      await tablesDB.deleteRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.pushDeviceTokens,
        rowId: tokenId,
      });
    } catch {
      // Ignore
    }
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
