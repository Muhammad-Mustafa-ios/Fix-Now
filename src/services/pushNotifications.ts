import {
  AppNotification,
  NotificationActionRoute,
  PushDeviceTokenRecord,
  PushPermissionStatus,
  PushPlatform,
  UserRole,
} from '../types/fixnow';
import {
  getUserPushTokens,
  removePushTokenRecord,
  savePushTokenRecord,
} from './appwriteRealtime';

export interface PushEnvironmentInfo {
  platform: PushPlatform;
  browserNotificationSupported: boolean;
  permission: PushPermissionStatus;
  explanation: string;
}

export interface NotificationDeepLinkTarget {
  requestId?: string;
  assignmentId?: string;
  actionRoute?: NotificationActionRoute;
}

// Ephemeral per-tab in-memory cache; persistent source of truth lives in Appwrite push_device_tokens.
const memoryActiveTokenByUser = new Map<string, PushDeviceTokenRecord>();

export function detectPushEnvironment(): PushEnvironmentInfo {
  const platform: PushPlatform = 'web';
  const browserNotificationSupported =
    typeof window !== 'undefined' && typeof Notification !== 'undefined';

  const permission: PushPermissionStatus = browserNotificationSupported
    ? (Notification.permission as PushPermissionStatus)
    : 'unsupported';

  const explanation =
    'Appwrite Realtime + Browser Notification API mode: alerts sync across devices via Appwrite Realtime and trigger browser notifications once permission is granted.';

  return {
    platform,
    browserNotificationSupported,
    permission,
    explanation,
  };
}

export function getSavedDevicePushRecord(userId: string): PushDeviceTokenRecord | null {
  return memoryActiveTokenByUser.get(userId) ?? null;
}

export async function fetchSavedDevicePushRecord(userId: string): Promise<PushDeviceTokenRecord | null> {
  const tokens = await getUserPushTokens(userId);
  const active = tokens.find((t) => t.enabled) ?? tokens[0] ?? null;
  if (active) {
    memoryActiveTokenByUser.set(userId, active);
  } else {
    memoryActiveTokenByUser.delete(userId);
  }
  return active;
}

export async function requestAndRegisterPushDevice(params: {
  userId: string;
  role: UserRole;
}): Promise<{
  ok: boolean;
  permission: PushPermissionStatus;
  record?: PushDeviceTokenRecord;
  error?: string;
}> {
  const { userId, role } = params;
  const env = detectPushEnvironment();
  const now = new Date().toISOString();

  if (!env.browserNotificationSupported) {
    return {
      ok: false,
      permission: 'unsupported',
      error: 'Browser Notification API is not supported in this browser.',
    };
  }

  let permission: NotificationPermission = Notification.permission;
  if (permission === 'default') {
    permission = await Notification.requestPermission();
  }
  if (permission !== 'granted') {
    return {
      ok: false,
      permission: permission as PushPermissionStatus,
      error: 'Browser notification permission was denied.',
    };
  }

  const record: PushDeviceTokenRecord = {
    id: `web_${userId}`,
    userId,
    role,
    platform: 'web',
    token: `appwrite-web-alerts:${userId}`,
    deviceLabel:
      typeof navigator !== 'undefined'
        ? navigator.userAgent.includes('Mobile')
          ? 'Mobile Web Browser'
          : 'Desktop Web Browser'
        : 'Web Browser',
    enabled: true,
    createdAt: now,
    updatedAt: now,
  };

  const saved = await savePushTokenRecord(record);
  if (!saved.ok) {
    return {
      ok: false,
      permission: 'granted',
      error: 'Permission granted, but device registration could not be saved to Appwrite.',
    };
  }
  if (saved.tokenId) record.id = saved.tokenId;
  memoryActiveTokenByUser.set(userId, record);
  return { ok: true, permission: 'granted', record };
}

export async function unregisterPushDevice(userId: string): Promise<void> {
  const saved = getSavedDevicePushRecord(userId);
  if (saved) {
    await removePushTokenRecord(userId, saved.id);
    memoryActiveTokenByUser.delete(userId);
    return;
  }
  const tokens = await getUserPushTokens(userId);
  await Promise.all(tokens.map((t) => removePushTokenRecord(userId, t.id)));
  memoryActiveTokenByUser.delete(userId);
}

export function triggerForegroundBrowserAlert(notification: AppNotification): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') {
    return;
  }
  try {
    new Notification(notification.title, {
      body: notification.message,
      tag: notification.dedupeKey || notification.id,
    });
  } catch {
    // Ignore Notification constructor errors in restricted iframes
  }
}

export function parseNotificationDeepLink(
  payload: Partial<AppNotification> & { data?: Record<string, unknown> }
): NotificationDeepLinkTarget {
  const rawRoute =
    payload.actionRoute ||
    (typeof payload.data?.actionRoute === 'string'
      ? (payload.data.actionRoute as NotificationActionRoute)
      : undefined);
  const requestId =
    payload.requestId ||
    (typeof payload.data?.requestId === 'string' ? payload.data.requestId : undefined);
  const assignmentId =
    payload.assignmentId ||
    (typeof payload.data?.assignmentId === 'string' ? payload.data.assignmentId : undefined);

  return {
    requestId,
    assignmentId,
    actionRoute: rawRoute,
  };
}
