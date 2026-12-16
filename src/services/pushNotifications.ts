import {
  AppNotification,
  NotificationActionRoute,
  PushDeviceTokenRecord,
  PushPermissionStatus,
  PushPlatform,
  UserRole,
} from '../types/fixnow';
import {
  getFirebaseMessagingApp,
  getUserPushTokens,
  removePushTokenRecord,
  savePushTokenRecord,
} from './firebaseRealtime';

export interface PushEnvironmentInfo {
  platform: PushPlatform;
  isNativeAndroid: boolean;
  browserNotificationSupported: boolean;
  webVapidConfigured: boolean;
  permission: PushPermissionStatus;
  explanation: string;
}

export interface NotificationDeepLinkTarget {
  requestId?: string;
  assignmentId?: string;
  actionRoute?: NotificationActionRoute;
}

interface CapacitorPushBridge {
  requestPermission?: () => Promise<{ granted: boolean }>;
  registerForPush?: () => Promise<{ token?: string; platform?: string; deviceLabel?: string }>;
  getToken?: () => Promise<{ token?: string }>;
  addListener?: (
    eventName: string,
    cb: (payload: Record<string, unknown>) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

interface CapacitorWindowShape {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: {
      FixNowPush?: CapacitorPushBridge;
    };
  };
}

const LOCAL_ACTIVE_TOKEN_KEY = 'fixnow_push_device_token_v1';

function readEnvVapidKey(): string | undefined {
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};
  const val = env.VITE_FIREBASE_VAPID_KEY?.trim();
  return val || undefined;
}

function getCapacitorGlobal(): CapacitorWindowShape['Capacitor'] | null {
  try {
    if (typeof window === 'undefined') return null;
    return (window as unknown as CapacitorWindowShape).Capacitor ?? null;
  } catch {
    return null;
  }
}

function getAndroidBridge(): CapacitorPushBridge | null {
  return getCapacitorGlobal()?.Plugins?.FixNowPush ?? null;
}

export function detectPushEnvironment(): PushEnvironmentInfo {
  const cap = getCapacitorGlobal();
  const isNativeAndroid = Boolean(
    cap &&
      typeof cap.isNativePlatform === 'function' &&
      cap.isNativePlatform() &&
      typeof cap.getPlatform === 'function' &&
      cap.getPlatform() === 'android'
  );

  const platform: PushPlatform = isNativeAndroid ? 'android_fcm' : 'web';
  const browserNotificationSupported =
    typeof window !== 'undefined' && typeof Notification !== 'undefined';
  const webVapidConfigured = Boolean(readEnvVapidKey());

  let permission: PushPermissionStatus = 'unsupported';
  if (isNativeAndroid) {
    permission = 'default';
  } else if (browserNotificationSupported) {
    permission = Notification.permission as PushPermissionStatus;
  }

  const explanation = isNativeAndroid
    ? 'Android Native FCM mode: device registration uses the native FixNowPush Capacitor bridge and FirebaseMessaging token saved under fcmTokens/{userId}.'
    : webVapidConfigured
      ? 'Browser Web Notifications + Firebase Web Push VAPID mode: foreground alerts use browser Notification API when granted, with FCM Web Push token stored under fcmTokens/{userId}.'
      : 'Browser Notification API mode: foreground desktop/mobile web alerts work in-browser once permission is granted. True background Web Push requires VITE_FIREBASE_VAPID_KEY & a registered messaging service worker, while Android background FCM uses the native Capacitor plugin.';

  return {
    platform,
    isNativeAndroid,
    browserNotificationSupported,
    webVapidConfigured,
    permission,
    explanation,
  };
}

export function getSavedDevicePushRecord(userId: string): PushDeviceTokenRecord | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(`${LOCAL_ACTIVE_TOKEN_KEY}:${userId}`);
    if (!raw) return null;
    return JSON.parse(raw) as PushDeviceTokenRecord;
  } catch {
    return null;
  }
}

function setSavedDevicePushRecord(userId: string, record: PushDeviceTokenRecord | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const key = `${LOCAL_ACTIVE_TOKEN_KEY}:${userId}`;
    if (record) {
      localStorage.setItem(key, JSON.stringify(record));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage errors
  }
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

  // 1. Native Android Capacitor FCM bridge path (distinct from browser Web Push)
  if (env.isNativeAndroid) {
    const bridge = getAndroidBridge();
    if (!bridge?.requestPermission || !bridge?.registerForPush) {
      return {
        ok: false,
        permission: 'unsupported',
        error:
          'Native FixNowPush Capacitor plugin is not registered in this Android build. Ensure FixNowPushPlugin.kt is added to MainActivity.',
      };
    }

    try {
      const perm = await bridge.requestPermission();
      if (!perm.granted) {
        return {
          ok: false,
          permission: 'denied',
          error: 'Android notification permission was denied.',
        };
      }
      const reg = await bridge.registerForPush();
      const fcmToken = reg.token?.trim();
      if (!fcmToken) {
        return {
          ok: false,
          permission: 'granted',
          error: 'FirebaseMessaging did not return a device token yet.',
        };
      }

      const record: PushDeviceTokenRecord = {
        id: `android_${userId}`,
        userId,
        role,
        platform: 'android_fcm',
        token: fcmToken,
        deviceLabel: reg.deviceLabel || 'Android Device (FCM)',
        enabled: true,
        createdAt: now,
        updatedAt: now,
      };
      await savePushTokenRecord(record);
      setSavedDevicePushRecord(userId, record);
      return { ok: true, permission: 'granted', record };
    } catch (err) {
      return {
        ok: false,
        permission: 'default',
        error: err instanceof Error ? err.message : 'Android FCM registration failed.',
      };
    }
  }

  // 2. Web Browser Notification API + optional Firebase Web Push (VAPID)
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

  let resolvedToken = `web-browser-alerts:${userId}`;
  const vapidKey = readEnvVapidKey();
  const firebaseApp = getFirebaseMessagingApp();

  if (vapidKey && firebaseApp) {
    try {
      const { getMessaging, getToken, isSupported } = await import('firebase/messaging');
      if (await isSupported()) {
        const messaging = getMessaging(firebaseApp);
        const fcmWebToken = await getToken(messaging, { vapidKey });
        if (fcmWebToken) {
          resolvedToken = fcmWebToken;
        }
      }
    } catch {
      // Keep browser foreground-alert registration if service-worker push is unavailable in preview
    }
  }

  const record: PushDeviceTokenRecord = {
    id: `web_${userId}`,
    userId,
    role,
    platform: 'web',
    token: resolvedToken,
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

  await savePushTokenRecord(record);
  setSavedDevicePushRecord(userId, record);
  return { ok: true, permission: 'granted', record };
}

export async function unregisterPushDevice(userId: string): Promise<void> {
  const saved = getSavedDevicePushRecord(userId);
  if (saved) {
    await removePushTokenRecord(userId, saved.id);
    setSavedDevicePushRecord(userId, null);
    return;
  }
  const tokens = await getUserPushTokens(userId);
  await Promise.all(tokens.map((t) => removePushTokenRecord(userId, t.id)));
}

export function triggerForegroundBrowserAlert(notification: AppNotification): void {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') return;
  if (Notification.permission !== 'granted') return;
  if (document.visibilityState === 'visible') {
    // Only show OS toast when tab is backgrounded OR if browser explicitly allows active foreground alert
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
