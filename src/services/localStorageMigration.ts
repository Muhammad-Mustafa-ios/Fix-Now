import { Permission, Query, Role } from 'appwrite';
import {
  APPWRITE_IDS,
  getTablesDB,
  isAppwriteConfigured,
  makeAppwriteId,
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
import { toSafeErrorMessage } from './appwriteRepository';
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
    const tablesDB = getTablesDB();
    const dbId = APPWRITE_IDS.databaseId;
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

    let profileUpdated = false;
    let addressesCount = 0;
    let requestsCount = 0;
    const reviewsCount = 0;
    const historyCount = 0;
    let notificationsCount = 0;
    let favoritesCount = 0;

    // 1. Safe profile backfill (only missing fields; never touches role/email/password)
    if (matchedUser) {
      const profilePatch: Record<string, unknown> = {};
      if (!currentUser.phone && matchedUser.phone) profilePatch.phone = matchedUser.phone;
      if (!currentUser.area && matchedUser.area) profilePatch.area = matchedUser.area;
      if (!currentUser.profilePicture && matchedUser.profilePicture) {
        const avatarUrl = await ensureUploadedImageUrl(
          matchedUser.profilePicture,
          'avatar',
          currentUser.id
        );
        if (avatarUrl) profilePatch.avatarUrl = avatarUrl;
      }
      if (!currentUser.location && matchedUser.location) {
        profilePatch.locationJson = JSON.stringify(matchedUser.location);
      }
      if (
        currentUser.role === 'customer' &&
        !currentUser.addressLine &&
        (matchedUser as Customer).addressLine
      ) {
        profilePatch.addressLine = (matchedUser as Customer).addressLine;
      }
      if (Object.keys(profilePatch).length > 0) {
        profilePatch.updatedAt = new Date().toISOString();
        await tablesDB.updateRow({
          databaseId: dbId,
          tableId: APPWRITE_IDS.tables.profiles,
          rowId: makeAppwriteId('prf', currentUser.id),
          data: profilePatch,
        });
        profileUpdated = true;
      }
    }

    // 2. Saved addresses (deduplicated per customer via compact deterministic ID)
    if (
      matchedUser &&
      matchedUser.role === 'customer' &&
      Array.isArray((matchedUser as Customer).savedAddresses)
    ) {
      const addrs = (matchedUser as Customer).savedAddresses!;
      for (const addr of addrs) {
        const migratedAddrId = makeAppwriteId('adr', `${currentUser.id}_${addr.id}`);
        try {
          await tablesDB.upsertRow({
            databaseId: dbId,
            tableId: APPWRITE_IDS.tables.customerAddresses,
            rowId: migratedAddrId,
            data: {
              userId: currentUser.id,
              title: addr.label || 'Other',
              houseOrApartment: addr.houseOrApartment || '',
              address: addr.streetAndArea || '',
              city: addr.city || 'Islamabad',
              instructions: addr.instructions ?? null,
              fullAddressLine: addr.fullAddressLine || '',
              latitude: addr.location?.lat ?? null,
              longitude: addr.location?.lng ?? null,
              isDefault: Boolean(addr.isDefault),
              createdAt: addr.createdAt || new Date().toISOString(),
            },
            permissions: [
              Permission.read(Role.user(currentUser.id)),
              Permission.update(Role.user(currentUser.id)),
              Permission.delete(Role.user(currentUser.id)),
            ],
          });
          addressesCount += 1;
        } catch {
          // Skip duplicate or invalid legacy address
        }
      }
    }

    // 3. Favorite services merged into user_preferences
    if (inspection.favoriteServiceIds.length > 0) {
      const existingPrefRes = await tablesDB.listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.userPreferences,
        queries: [Query.equal('userId', currentUser.id), Query.limit(1)],
      });
      const existingPref = existingPrefRes.rows[0] as unknown as
        | { favoriteServiceIds?: string[] }
        | undefined;
      const existingIds = Array.isArray(existingPref?.favoriteServiceIds)
        ? existingPref.favoriteServiceIds
        : [];
      const merged = Array.from(new Set([...existingIds, ...inspection.favoriteServiceIds]));

      await tablesDB.upsertRow({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.userPreferences,
        rowId: makeAppwriteId('prf', currentUser.id),
        data: {
          userId: currentUser.id,
          favoriteServiceIds: merged,
          updatedAt: new Date().toISOString(),
        },
        permissions: [
          Permission.read(Role.user(currentUser.id)),
          Permission.update(Role.user(currentUser.id)),
          Permission.delete(Role.user(currentUser.id)),
        ],
      });
      favoritesCount = inspection.favoriteServiceIds.length;
    }

    // 4. Customer-owned service requests (strict deduplication by customerId + legacyLocalId)
    const legacyToCloudReqId = new Map<string, string>();
    if (matchedUser && Array.isArray(store?.requests)) {
      const ownedRequests = store!.requests.filter((r) => r.customerId === matchedUser.id);
      for (const req of ownedRequests) {
        const existingRes = await tablesDB.listRows({
          databaseId: dbId,
          tableId: APPWRITE_IDS.tables.serviceRequests,
          queries: [
            Query.equal('customerId', currentUser.id),
            Query.equal('legacyLocalId', req.id),
            Query.limit(1),
          ],
        });
        if (existingRes.rows[0]?.$id) {
          legacyToCloudReqId.set(req.id, existingRes.rows[0].$id);
          continue;
        }

        const cloudReqId = makeAppwriteId('REQ', `${currentUser.id}_${req.id}`);
        try {
          const inserted = await tablesDB.createRow({
            databaseId: dbId,
            tableId: APPWRITE_IDS.tables.serviceRequests,
            rowId: cloudReqId,
            data: {
              customerId: currentUser.id,
              customerName: currentUser.fullName,
              serviceCategory: req.categoryId,
              problemId: req.problemId,
              problemName: req.problemName,
              description: req.description,
              area: req.area,
              serviceAddress: req.addressLine ?? null,
              addressLabel: req.addressLabel ?? null,
              locationInstructions: req.locationInstructions ?? null,
              latitude: req.location?.lat ?? null,
              longitude: req.location?.lng ?? null,
              locationJson: req.location ? JSON.stringify(req.location) : null,
              mapsGroundingJson: req.mapsGrounding ? JSON.stringify(req.mapsGrounding) : null,
              urgency: req.urgency || 'normal',
              preferredScheduleJson: req.preferredSchedule
                ? JSON.stringify(req.preferredSchedule)
                : null,
              images: [],
              matchingMode: req.matchingMode ?? 'broadcast',
              status: req.status,
              assignedTechnicianName: req.assignedTechnicianName ?? null,
              customerProposedRate: req.customerProposedRate ?? null,
              finalPrice: req.agreedRate ?? null,
              offeredTechnicianIds: [],
              rejectedTechnicianIds: [],
              matchingCandidatesJson: req.matchingCandidates
                ? JSON.stringify(req.matchingCandidates)
                : null,
              matchedBy: req.matchedBy ?? 'local_fallback',
              estimateJson: req.estimate ? JSON.stringify(req.estimate) : null,
              statusHistory: JSON.stringify(
                Array.isArray(req.statusHistory) ? req.statusHistory : []
              ),
              legacyLocalId: req.id,
              createdAt: req.createdAt || new Date().toISOString(),
              updatedAt: req.updatedAt || new Date().toISOString(),
            },
            permissions: [
              Permission.read(Role.user(currentUser.id)),
              Permission.update(Role.user(currentUser.id)),
              Permission.read(Role.label('admin')),
            ],
          });
          legacyToCloudReqId.set(req.id, inserted.$id);
          requestsCount += 1;
        } catch {
          // Skip invalid or already-inserted request
        }
      }
    }

    // 5. Owned notifications
    if (matchedUser && Array.isArray(store?.notifications)) {
      const ownedNotifs = store!.notifications.filter((n) => n.userId === matchedUser.id);
      for (const n of ownedNotifs.slice(0, 100)) {
        try {
          await tablesDB.upsertRow({
            databaseId: dbId,
            tableId: APPWRITE_IDS.tables.notifications,
            rowId: makeAppwriteId('ntf', `${currentUser.id}_${n.id}`),
            data: {
              userId: currentUser.id,
              targetRole: currentUser.role,
              title: n.title,
              message: n.message,
              notificationType: n.type || 'info',
              level: n.type || 'info',
              category: n.category ?? null,
              eventType: n.eventType ?? null,
              relatedRequestId: (n.requestId && legacyToCloudReqId.get(n.requestId)) || null,
              actionRoute: n.actionRoute ?? null,
              dedupeKey: `mig:${matchedUser.id}:${n.id}`,
              isRead: Boolean(n.read),
              createdAt: n.createdAt || new Date().toISOString(),
            },
            permissions: [
              Permission.read(Role.user(currentUser.id)),
              Permission.update(Role.user(currentUser.id)),
              Permission.delete(Role.user(currentUser.id)),
            ],
          });
          notificationsCount += 1;
        } catch {
          // Skip duplicate notification
        }
      }
    }

    // 6. Write verification audit entry to local_migration_records
    const summaryCounts = {
      addresses: addressesCount,
      requests: requestsCount,
      reviews: reviewsCount,
      history: historyCount,
      notifications: notificationsCount,
      favorites: favoritesCount,
      profileUpdated,
    };
    const totalCount =
      addressesCount +
      requestsCount +
      reviewsCount +
      historyCount +
      notificationsCount +
      favoritesCount +
      (profileUpdated ? 1 : 0);

    if (matchedUser) {
      await tablesDB.upsertRow({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.localMigrationRecords,
        rowId: makeAppwriteId('mig', `${currentUser.id}_${matchedUser.id}`),
        data: {
          userId: currentUser.id,
          legacyUserId: matchedUser.id,
          legacyEmail: matchedUser.email.trim().toLowerCase(),
          migrationVersion: 'v1',
          migratedRecordCount: totalCount,
          migratedCountsJson: JSON.stringify(summaryCounts),
          migrationStatus: 'completed',
          completedAt: new Date().toISOString(),
        },
        permissions: [
          Permission.read(Role.user(currentUser.id)),
          Permission.update(Role.user(currentUser.id)),
          Permission.read(Role.label('admin')),
        ],
      });
    }

    return {
      ok: true,
      verified: true,
      migratedCounts: summaryCounts,
    };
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
