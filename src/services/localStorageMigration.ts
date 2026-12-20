import { Query } from 'appwrite';
import {
  APPWRITE_IDS,
  getTablesDB,
  isAppwriteConfigured,
} from '../lib/appwrite';
import {
  AppNotification,
  AppUser,
  Customer,
  CustomerAddress,
  ServiceHistoryRecord,
  ServiceRequest,
  ServiceReview,
} from '../types/fixnow';
import { callOperationsFunction, toSafeErrorMessage } from './appwriteRepository';
import { ensureUploadedImageUrl } from './appwriteStorage';

export const LEGACY_STORE_KEY = 'fixnow_pk_live_store_v1';
const LEGACY_FAVORITES_PREFIX = 'fixnow_favorite_services_';
const LEGACY_PUSH_PREFIX = 'fixnow_push_device_token_v1:';

interface LegacyLocalStore {
  users?: (AppUser & { password?: string })[];
  requests?: ServiceRequest[];
  history?: ServiceHistoryRecord[];
  reviews?: ServiceReview[];
  notifications?: AppNotification[];
}

export interface LocalStorageMigrationInspection {
  hasLegacyData: boolean;
  alreadyMigratedForAccount: boolean;
  matchedLegacyUser: {
    id: string;
    email: string;
    fullName: string;
    role: string;
  } | null;
  eligibleCounts: {
    addresses: number;
    requests: number;
    reviews: number;
    history: number;
    notifications: number;
    favorites: number;
    hasProfileUpdates: boolean;
  };
  otherAccountEmails: string[];
  unownedRequestCount: number;
  favoriteServiceIds: string[];
}

export interface LocalStorageMigrationResult {
  ok: boolean;
  verified: boolean;
  migratedCounts: {
    addresses: number;
    requests: number;
    reviews: number;
    history: number;
    notifications: number;
    favorites: number;
    profileUpdated: boolean;
  };
  error?: string;
}

function readRawLegacyStore(): LegacyLocalStore | null {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(LEGACY_STORE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as LegacyLocalStore;
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

function readLegacyFavoritesForKeys(userIds: string[]): string[] {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return [];
  const collected = new Set<string>();
  const keysToCheck = userIds.map((id) => `${LEGACY_FAVORITES_PREFIX}${id}`);
  keysToCheck.forEach((k) => {
    try {
      const raw = localStorage.getItem(k);
      if (!raw) return;
      const arr = JSON.parse(raw);
      if (Array.isArray(arr)) {
        arr.forEach((item) => {
          if (typeof item === 'string' && item.trim()) collected.add(item.trim());
        });
      }
    } catch {
      // Ignore malformed favorite entries
    }
  });
  return Array.from(collected);
}

/**
 * Safely scans browser localStorage WITHOUT deleting or mutating any original data.
 * Matches records strictly to the signed-in user's email address and flags any
 * records belonging to other accounts or lacking ownership.
 */
export async function inspectLegacyLocalStorageForUser(
  currentUser: AppUser
): Promise<LocalStorageMigrationInspection> {
  const emptyResult: LocalStorageMigrationInspection = {
    hasLegacyData: false,
    alreadyMigratedForAccount: false,
    matchedLegacyUser: null,
    eligibleCounts: {
      addresses: 0,
      requests: 0,
      reviews: 0,
      history: 0,
      notifications: 0,
      favorites: 0,
      hasProfileUpdates: false,
    },
    otherAccountEmails: [],
    unownedRequestCount: 0,
    favoriteServiceIds: [],
  };

  const store = readRawLegacyStore();
  const favByAuthId = readLegacyFavoritesForKeys([currentUser.id]);

  if (!store && favByAuthId.length === 0) {
    return emptyResult;
  }

  const normalizedEmail = currentUser.email.trim().toLowerCase();
  const legacyUsers = Array.isArray(store?.users) ? store!.users : [];
  const matchedUser = legacyUsers.find(
    (u) => typeof u.email === 'string' && u.email.trim().toLowerCase() === normalizedEmail
  );

  const otherAccountEmails = Array.from(
    new Set(
      legacyUsers
        .filter(
          (u) =>
            typeof u.email === 'string' &&
            u.email.trim().toLowerCase() !== normalizedEmail &&
            u.email.trim().length > 0
        )
        .map((u) => u.email.trim().toLowerCase())
    )
  );

  const allRequests = Array.isArray(store?.requests) ? store!.requests : [];
  const legacyUserIdSet = new Set(legacyUsers.map((u) => u.id));
  const unownedRequestCount = allRequests.filter(
    (r) => !r.customerId || !legacyUserIdSet.has(r.customerId)
  ).length;

  const favoriteIds = readLegacyFavoritesForKeys(
    matchedUser ? [currentUser.id, matchedUser.id] : [currentUser.id]
  );

  if (!matchedUser && favoriteIds.length === 0) {
    return {
      ...emptyResult,
      hasLegacyData: legacyUsers.length > 0 || allRequests.length > 0,
      otherAccountEmails,
      unownedRequestCount,
    };
  }

  let alreadyMigrated = false;
  if (isAppwriteConfigured && matchedUser) {
    try {
      const tablesDB = getTablesDB();
      const res = await tablesDB.listRows({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.localMigrationRecords,
        queries: [
          Query.equal('userId', currentUser.id),
          Query.equal('legacyUserId', matchedUser.id),
          Query.limit(1),
        ],
      });
      alreadyMigrated = res.total > 0;
    } catch {
      alreadyMigrated = false;
    }
  }

  const legacyAddresses: CustomerAddress[] =
    matchedUser && matchedUser.role === 'customer' && Array.isArray((matchedUser as Customer).savedAddresses)
      ? (matchedUser as Customer).savedAddresses!
      : [];

  const eligibleRequests = matchedUser
    ? allRequests.filter((r) => r.customerId === matchedUser.id)
    : [];

  const eligibleReviews =
    matchedUser && Array.isArray(store?.reviews)
      ? store!.reviews.filter((rev) => rev.customerId === matchedUser.id)
      : [];

  const eligibleHistory =
    matchedUser && Array.isArray(store?.history)
      ? store!.history.filter((h) => h.customerId === matchedUser.id)
      : [];

  const eligibleNotifications =
    matchedUser && Array.isArray(store?.notifications)
      ? store!.notifications.filter((n) => n.userId === matchedUser.id)
      : [];

  const hasProfileUpdates = Boolean(
    matchedUser &&
      ((!currentUser.phone && matchedUser.phone) ||
        (!currentUser.area && matchedUser.area) ||
        (!currentUser.profilePicture && matchedUser.profilePicture) ||
        (!currentUser.location && matchedUser.location))
  );

  const totalEligible =
    legacyAddresses.length +
    eligibleRequests.length +
    eligibleReviews.length +
    eligibleHistory.length +
    eligibleNotifications.length +
    favoriteIds.length +
    (hasProfileUpdates ? 1 : 0);

  return {
    hasLegacyData: totalEligible > 0 || otherAccountEmails.length > 0 || unownedRequestCount > 0,
    alreadyMigratedForAccount: alreadyMigrated,
    matchedLegacyUser: matchedUser
      ? {
          id: matchedUser.id,
          email: matchedUser.email,
          fullName: matchedUser.fullName,
          role: matchedUser.role,
        }
      : null,
    eligibleCounts: {
      addresses: legacyAddresses.length,
      requests: eligibleRequests.length,
      reviews: eligibleReviews.length,
      history: eligibleHistory.length,
      notifications: eligibleNotifications.length,
      favorites: favoriteIds.length,
      hasProfileUpdates,
    },
    otherAccountEmails,
    unownedRequestCount,
    favoriteServiceIds: favoriteIds,
  };
}

/**
 * Transfers strictly owned localStorage data into Appwrite TablesDB without overwriting
 * existing cloud records and without transferring any other account's or unowned records.
 * Keeps original localStorage intact until the caller explicitly confirms after verified migration.
 */
export async function migrateLegacyLocalStorageToAppwrite(
  currentUser: AppUser
): Promise<LocalStorageMigrationResult> {
  const emptyCounts = {
    addresses: 0,
    requests: 0,
    reviews: 0,
    history: 0,
    notifications: 0,
    favorites: 0,
    profileUpdated: false,
  };

  if (!isAppwriteConfigured) {
    return {
      ok: false,
      verified: false,
      migratedCounts: emptyCounts,
      error: 'Appwrite is not configured yet.',
    };
  }

  try {
    const inspection = await inspectLegacyLocalStorageForUser(currentUser);
    const store = readRawLegacyStore();

    if (!inspection.matchedLegacyUser && inspection.favoriteServiceIds.length === 0) {
      return {
        ok: false,
        verified: false,
        migratedCounts: emptyCounts,
        error: 'No local browser records matched your signed-in email address.',
      };
    }

    const legacyUsers = Array.isArray(store?.users) ? store!.users : [];
    const matchedUser = inspection.matchedLegacyUser
      ? legacyUsers.find((u) => u.id === inspection.matchedLegacyUser!.id)
      : undefined;

    const profile: Record<string, unknown> = {};
    if (matchedUser) {
      if (!currentUser.phone && matchedUser.phone) profile.phone = matchedUser.phone;
      if (!currentUser.area && matchedUser.area) profile.area = matchedUser.area;
      if (!currentUser.profilePicture && matchedUser.profilePicture) {
        const avatarUrl = await ensureUploadedImageUrl(
          matchedUser.profilePicture,
          'avatar',
          currentUser.id
        );
        if (avatarUrl) profile.profilePicture = avatarUrl;
      }
      if (!currentUser.location && matchedUser.location) {
        profile.location = matchedUser.location;
      }
      if (
        currentUser.role === 'customer' &&
        !currentUser.addressLine &&
        (matchedUser as Customer).addressLine
      ) {
        profile.addressLine = (matchedUser as Customer).addressLine;
      }
    }

    const addresses =
      matchedUser?.role === 'customer' && Array.isArray((matchedUser as Customer).savedAddresses)
        ? (matchedUser as Customer).savedAddresses!.map((address) => ({
            id: address.id,
            label: address.label,
            houseOrApartment: address.houseOrApartment,
            streetAndArea: address.streetAndArea,
            city: address.city,
            instructions: address.instructions,
            location: address.location,
            isDefault: address.isDefault,
          }))
        : [];
    const requests =
      matchedUser && Array.isArray(store?.requests)
        ? store!.requests
            .filter((request) => request.customerId === matchedUser.id)
            .map((request) => ({
              id: request.id,
              categoryId: request.categoryId,
              problemId: request.problemId,
              problemName: request.problemName,
              description: request.description,
              area: request.area,
              addressLine: request.addressLine,
              addressLabel: request.addressLabel,
              locationInstructions: request.locationInstructions,
              location: request.location,
              urgency: request.urgency,
            }))
        : [];
    const notifications =
      matchedUser && Array.isArray(store?.notifications)
        ? store!.notifications
            .filter((notification) => notification.userId === matchedUser.id)
            .slice(0, 100)
            .map((notification) => ({
              id: notification.id,
              title: notification.title,
              message: notification.message,
              read: notification.read,
            }))
        : [];

    const response = await callOperationsFunction<LocalStorageMigrationResult>(
      'migrate_legacy_data',
      {
        profile,
        addresses,
        requests,
        notifications,
        favoriteServiceIds: inspection.favoriteServiceIds,
        legacyUserId: matchedUser?.id || `favorites-${currentUser.id}`,
      }
    );
    if (!response.ok || !response.migratedCounts) {
      return {
        ok: false,
        verified: false,
        migratedCounts: emptyCounts,
        error: response.error || 'The server could not verify the migration.',
      };
    }
    return response;
  } catch (err) {
    return {
      ok: false,
      verified: false,
      migratedCounts: emptyCounts,
      error: toSafeErrorMessage(
        err,
        'Local storage migration failed. Your local backup was preserved safely.'
      ),
    };
  }
}

/**
 * Only invoked explicitly by the user AFTER verified cloud migration.
 */
export function clearVerifiedLegacyLocalStorage(): void {
  if (typeof window === 'undefined' || typeof localStorage === 'undefined') return;
  try {
    localStorage.removeItem(LEGACY_STORE_KEY);

    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i += 1) {
      const k = localStorage.key(i);
      if (k && (k.startsWith(LEGACY_FAVORITES_PREFIX) || k.startsWith(LEGACY_PUSH_PREFIX))) {
        keysToDelete.push(k);
      }
    }
    keysToDelete.forEach((k) => localStorage.removeItem(k));
  } catch {
    // Ignore storage removal errors
  }
}
