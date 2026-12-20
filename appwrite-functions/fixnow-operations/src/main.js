import { Client, ID, Permission, Query, Role, TablesDB, Users } from 'node-appwrite';
import {
  canNotifyAppointmentReminder,
  canNotifyTechnicianApproaching,
  canAccessBookingConversation,
  canAccessTechnicianSupportConversation,
  deriveConversationSender,
  isAuthorizedTrackingParticipant,
  isAuthorizedProfile,
  isOwnedByCaller,
  isConversationMessageUnread,
  isReversibleAdminActionForActor,
  isTechnicianEligibleForAssignment,
  isTechnicianEligibleForAdminReassignment,
  parseAdminBookingPagination,
  parseConversationPagination,
  publicTechnicianDirectoryProfile,
  publicTechnicianProfile,
  roleFromLabels,
  resolveAdminBookingTransition,
  resolveAdminTechnicianTransition,
  redactSensitiveIdentifiers,
  sanitizeFavoriteServiceIds,
  validateConversationMessageBody,
  validateAdminBookingReason,
} from './security.js';

const TABLES = {
  profiles: 'profiles',
  technicianProfiles: 'technician_profiles',
  customerAddresses: 'customer_addresses',
  userPreferences: 'user_preferences',
  serviceRequests: 'service_requests',
  jobAssignments: 'job_assignments',
  serviceReviews: 'service_reviews',
  serviceHistory: 'service_history',
  notifications: 'notifications',
  adminActions: 'admin_actions',
  conversations: 'conversations',
  conversationParticipants: 'conversation_participants',
  conversationMessages: 'conversation_messages',
  liveTrackingLocations: 'live_tracking_locations',
  routeSessions: 'route_sessions',
  pushDeviceTokens: 'push_device_tokens',
  localMigrationRecords: 'local_migration_records',
};

function makeCompactId(prefix, seed) {
  const cleanPrefix = String(prefix || 'fn').replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'fn';
  if (!seed) {
    return `${cleanPrefix}_${ID.unique()}`.slice(0, 36);
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const tail = String(seed).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14);
  return `${cleanPrefix}_${(h1 >>> 0).toString(36)}${(h2 >>> 0).toString(36)}_${tail}`.slice(0, 36);
}

function safeJsonParse(raw, fallback) {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function formatCnic(raw) {
  const digits = String(raw || '').replace(/\D/g, '').slice(0, 13);
  if (digits.length <= 5) return digits;
  if (digits.length <= 12) return `${digits.slice(0, 5)}-${digits.slice(5)}`;
  return `${digits.slice(0, 5)}-${digits.slice(5, 12)}-${digits.slice(12)}`;
}

function isValidCnic(raw) {
  return /^\d{5}-\d{7}-\d$/.test(formatCnic(raw));
}

function stripSensitiveTechFields(row) {
  return row ? publicTechnicianProfile(row) : row;
}

function buildRequestPermissions(customerId, techIds = []) {
  const perms = new Set([Permission.read(Role.user(customerId)), Permission.read(Role.label('admin'))]);
  for (const tid of techIds) {
    if (tid) {
      perms.add(Permission.read(Role.user(tid)));
    }
  }
  return Array.from(perms);
}

function buildAssignmentPermissions(customerId, technicianId) {
  return [
    Permission.read(Role.user(customerId)),
    Permission.read(Role.user(technicianId)),
    Permission.read(Role.label('admin')),
  ];
}

function buildNotificationPermissions(userId) {
  return [
    Permission.read(Role.user(userId)),
    Permission.read(Role.label('admin')),
  ];
}

function buildPrivateNotificationPermissions(userId) {
  return [Permission.read(Role.user(userId))];
}

function buildPersonalPermissions(userId, includeAdminRead = false) {
  const permissions = [Permission.read(Role.user(userId))];
  if (includeAdminRead) permissions.push(Permission.read(Role.label('admin')));
  return permissions;
}

function buildTrackingPermissions(request) {
  const permissions = new Set([
    Permission.read(Role.user(request.customerId)),
    Permission.read(Role.label('admin')),
  ]);
  if (request.technicianId) permissions.add(Permission.read(Role.user(request.technicianId)));
  return Array.from(permissions);
}

async function getRowOrNull(tablesDB, databaseId, tableId, rowId) {
  try {
    return await tablesDB.getRow({ databaseId, tableId, rowId });
  } catch (err) {
    if (err?.code === 404) return null;
    throw err;
  }
}

function boundedText(value, maxLength, fallback = '') {
  return String(value ?? fallback).trim().slice(0, maxLength);
}

function validCoordinatePair(latitude, longitude) {
  return (
    Number.isFinite(latitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    Number.isFinite(longitude) &&
    longitude >= -180 &&
    longitude <= 180
  );
}

async function saveCustomerAddressForCaller(tablesDB, databaseId, callerId, payload) {
  const legacyId = boundedText(payload.legacyId, 120);
  const requestedId = boundedText(payload.addressId, 36);
  const rowId = legacyId
    ? makeCompactId('adr', `${callerId}_${legacyId}`)
    : requestedId || makeCompactId('adr');
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,35}$/.test(rowId)) {
    return { error: 'Invalid address identifier.' };
  }

  const existing = await getRowOrNull(tablesDB, databaseId, TABLES.customerAddresses, rowId);
  if (existing && !isOwnedByCaller(existing, callerId)) {
    return { error: 'You may only update your own saved addresses.', status: 403 };
  }

  const house = boundedText(payload.houseOrApartment, 200);
  const address = boundedText(payload.address, 255);
  const city = boundedText(payload.city, 100);
  if (!house || !address || !city) {
    return { error: 'House, street, and city are required.' };
  }

  let latitude = null;
  let longitude = null;
  if (payload.location !== undefined && payload.location !== null) {
    latitude = Number(payload.location.lat);
    longitude = Number(payload.location.lng);
    if (!validCoordinatePair(latitude, longitude)) {
      return { error: 'A valid address location is required.' };
    }
  }

  const now = new Date().toISOString();
  const isDefault = Boolean(payload.isDefault);
  const areaValue = address.toLowerCase().includes(city.toLowerCase())
    ? address
    : `${address}, ${city}`;
  const data = {
    userId: callerId,
    title: boundedText(payload.title, 64, 'Other') || 'Other',
    houseOrApartment: house,
    address,
    city,
    instructions: boundedText(payload.instructions, 500) || null,
    fullAddressLine: [house, areaValue].filter(Boolean).join(', ').slice(0, 500),
    latitude,
    longitude,
    isDefault,
    createdAt: existing?.createdAt || now,
  };
  const operations = [];

  if (isDefault) {
    const defaults = await tablesDB.listRows({
      databaseId,
      tableId: TABLES.customerAddresses,
      queries: [Query.equal('userId', callerId), Query.equal('isDefault', true), Query.limit(100)],
    });
    for (const row of defaults.rows) {
      if (row.$id !== rowId) {
        operations.push({
          action: 'update',
          databaseId,
          tableId: TABLES.customerAddresses,
          rowId: row.$id,
          data: { isDefault: false },
        });
      }
    }
  }

  operations.push({
    action: existing ? 'update' : 'create',
    databaseId,
    tableId: TABLES.customerAddresses,
    rowId,
    data,
    ...(!existing ? { permissions: buildPersonalPermissions(callerId, true) } : {}),
  });

  if (isDefault) {
    operations.push({
      action: 'update',
      databaseId,
      tableId: TABLES.profiles,
      rowId: makeCompactId('prf', callerId),
      data: {
        area: areaValue,
        addressLine: house,
        ...(latitude !== null && longitude !== null
          ? {
              locationJson: JSON.stringify({
                lat: latitude,
                lng: longitude,
                updatedAt: now,
              }),
            }
          : {}),
        updatedAt: now,
      },
    });
  }

  await runTransaction(tablesDB, operations);
  return { address: { $id: rowId, ...data } };
}

async function saveFavoriteServiceIdsForCaller(tablesDB, databaseId, callerId, values, merge) {
  const incoming = sanitizeFavoriteServiceIds(values);
  if (!incoming) return { error: 'Favorite service IDs are invalid.' };

  const rows = await tablesDB.listRows({
    databaseId,
    tableId: TABLES.userPreferences,
    queries: [Query.equal('userId', callerId), Query.limit(2)],
  });
  const existing = rows.rows[0] || null;
  if (existing && !isOwnedByCaller(existing, callerId)) {
    return { error: 'You may only update your own preferences.', status: 403 };
  }
  const current = Array.isArray(existing?.favoriteServiceIds)
    ? sanitizeFavoriteServiceIds(existing.favoriteServiceIds) || []
    : [];
  const favoriteServiceIds = merge ? [...new Set([...current, ...incoming])] : incoming;
  const rowId = existing?.$id || makeCompactId('prf', callerId);
  const data = { userId: callerId, favoriteServiceIds, updatedAt: new Date().toISOString() };

  await runTransaction(tablesDB, [{
    action: existing ? 'update' : 'create',
    databaseId,
    tableId: TABLES.userPreferences,
    rowId,
    data,
    ...(!existing ? { permissions: buildPersonalPermissions(callerId) } : {}),
  }]);
  return { favoriteServiceIds };
}

async function runTransaction(tablesDB, operations) {
  const tx = await tablesDB.createTransaction({ ttl: 60 });
  try {
    await tablesDB.createOperations({ transactionId: tx.$id, operations });
    await tablesDB.updateTransaction({ transactionId: tx.$id, commit: true });
    return true;
  } catch (err) {
    try {
      await tablesDB.updateTransaction({ transactionId: tx.$id, rollback: true });
    } catch {
      // Ignore rollback cleanup failure
    }
    throw err;
  }
}

async function dispatchNotification(tablesDB, databaseId, payload) {
  if (!payload?.userId || !payload?.title || !payload?.message) return null;

  if (payload.dedupeKey) {
    const existing = await tablesDB.listRows({
      databaseId,
      tableId: TABLES.notifications,
      queries: [
        Query.equal('userId', payload.userId),
        Query.equal('dedupeKey', payload.dedupeKey),
        Query.limit(1),
      ],
    });
    if (existing.total > 0) {
      return existing.rows[0];
    }
  }

  const rowId = payload.id
    ? makeCompactId('ntf', payload.id)
    : makeCompactId('ntf');

  return tablesDB.createRow({
    databaseId,
    tableId: TABLES.notifications,
    rowId,
    data: {
      userId: payload.userId,
      targetRole: payload.targetRole || 'customer',
      title: payload.title,
      message: payload.message,
      notificationType: payload.type || 'info',
      level: payload.type || 'info',
      category: payload.category || null,
      eventType: payload.eventType || null,
      relatedRequestId: payload.requestId || null,
      conversationId: payload.conversationId || null,
      assignmentId: payload.assignmentId || null,
      actionRoute: payload.actionRoute || null,
      isRead: false,
      dedupeKey: payload.dedupeKey || null,
      createdAt: new Date().toISOString(),
    },
    permissions: buildNotificationPermissions(payload.userId),
  });
}

async function notifyAllAdmins(tablesDB, users, databaseId, payloadBuilder) {
  const admins = await tablesDB.listRows({
    databaseId,
    tableId: TABLES.profiles,
    queries: [Query.equal('role', 'admin'), Query.limit(25)],
  });
  await Promise.all(
    admins.rows.map(async (adm) => {
      const authUser = await users.get({ userId: adm.userId });
      if (roleFromLabels(authUser.labels) !== 'admin') return null;
      return dispatchNotification(tablesDB, databaseId, {
        ...payloadBuilder(adm),
        userId: adm.userId,
        targetRole: 'admin',
      });
    })
  );
}

async function getCallerProfile(tablesDB, databaseId, callerId) {
  const rows = await tablesDB.listRows({
    databaseId,
    tableId: TABLES.profiles,
    queries: [Query.equal('userId', callerId), Query.limit(1)],
  });
  return rows.rows[0] || null;
}

function conversationParticipantRowId(conversationId, userId) {
  return makeCompactId('cpt', `${conversationId}:${userId}`);
}

async function getConversationParticipant(tablesDB, databaseId, conversationId, userId) {
  return getRowOrNull(
    tablesDB,
    databaseId,
    TABLES.conversationParticipants,
    conversationParticipantRowId(conversationId, userId)
  );
}

async function ensureConversationParticipant(
  tablesDB,
  databaseId,
  conversationId,
  userId,
  role,
  now = new Date().toISOString()
) {
  const rowId = conversationParticipantRowId(conversationId, userId);
  const existing = await getRowOrNull(
    tablesDB,
    databaseId,
    TABLES.conversationParticipants,
    rowId
  );
  if (existing) {
    if (existing.removedAt || existing.role !== role) {
      return tablesDB.updateRow({
        databaseId,
        tableId: TABLES.conversationParticipants,
        rowId,
        data: { role, removedAt: null, joinedAt: now },
      });
    }
    return existing;
  }

  try {
    return await tablesDB.createRow({
      databaseId,
      tableId: TABLES.conversationParticipants,
      rowId,
      data: {
        conversationId,
        userId,
        role,
        lastReadAt: null,
        joinedAt: now,
        removedAt: null,
      },
    });
  } catch (err) {
    if (err?.code !== 409) throw err;
    return getRowOrNull(tablesDB, databaseId, TABLES.conversationParticipants, rowId);
  }
}

async function reconcileBookingConversation(tablesDB, databaseId, conversation, request) {
  if (
    !conversation ||
    !request ||
    conversation.type !== 'booking' ||
    conversation.requestId !== request.$id ||
    conversation.customerId !== request.customerId
  ) {
    return null;
  }

  const now = new Date().toISOString();
  const activeUsers = new Map([[request.customerId, 'customer']]);
  if (request.technicianId) activeUsers.set(request.technicianId, 'technician');

  let offset = 0;
  let page;
  do {
    page = await tablesDB.listRows({
      databaseId,
      tableId: TABLES.conversationParticipants,
      queries: [
        Query.equal('conversationId', conversation.$id),
        Query.limit(100),
        Query.offset(offset),
      ],
    });
    for (const participant of page.rows) {
      if (!participant.removedAt && !activeUsers.has(participant.userId)) {
        await tablesDB.updateRow({
          databaseId,
          tableId: TABLES.conversationParticipants,
          rowId: participant.$id,
          data: { removedAt: now },
        });
      }
    }
    offset += page.rows.length;
  } while (page.rows.length === 100 && offset < page.total);

  for (const [userId, role] of activeUsers) {
    await ensureConversationParticipant(tablesDB, databaseId, conversation.$id, userId, role, now);
  }

  if (request.technicianId && conversation.technicianId !== request.technicianId) {
    return tablesDB.updateRow({
      databaseId,
      tableId: TABLES.conversations,
      rowId: conversation.$id,
      data: { technicianId: request.technicianId, updatedAt: now },
    });
  }
  return conversation;
}

async function authorizeConversation(
  tablesDB,
  databaseId,
  conversationId,
  callerId,
  callerRole
) {
  const conversation = await getRowOrNull(
    tablesDB,
    databaseId,
    TABLES.conversations,
    conversationId
  );
  if (!conversation) return { error: 'Conversation not found.', status: 404 };

  if (conversation.type === 'booking') {
    const request = await getRowOrNull(
      tablesDB,
      databaseId,
      TABLES.serviceRequests,
      conversation.requestId
    );
    if (!request) return { error: 'Booking not found.', status: 404 };
    const currentConversation = await reconcileBookingConversation(
      tablesDB,
      databaseId,
      conversation,
      request
    );
    if (!currentConversation) {
      return { error: 'Booking conversation is invalid.', status: 403 };
    }
    const participant = await getConversationParticipant(
      tablesDB,
      databaseId,
      conversationId,
      callerId
    );
    if (
      !canAccessBookingConversation(currentConversation, request, callerId, callerRole) ||
      !participant ||
      participant.removedAt
    ) {
      return { error: 'You are not a current participant in this booking conversation.', status: 403 };
    }
    return { conversation: currentConversation, request, participant };
  }

  if (
    !canAccessTechnicianSupportConversation(conversation, callerId, callerRole)
  ) {
    return { error: 'You are not authorized to access this support conversation.', status: 403 };
  }
  const participant = await getConversationParticipant(
    tablesDB,
    databaseId,
    conversationId,
    callerId
  );
  if (callerRole === 'technician' && (!participant || participant.removedAt)) {
    return { error: 'You are not a participant in this support conversation.', status: 403 };
  }
  return { conversation, participant };
}

async function createBookingConversation(tablesDB, databaseId, request) {
  const conversationId = makeCompactId('cnv', `booking:${request.$id}`);
  const existing = await getRowOrNull(
    tablesDB,
    databaseId,
    TABLES.conversations,
    conversationId
  );
  if (existing) return existing;

  const now = new Date().toISOString();
  const technicianId = request.technicianId;
  const operations = [
    {
      action: 'create',
      databaseId,
      tableId: TABLES.conversations,
      rowId: conversationId,
      data: {
        type: 'booking',
        requestId: request.$id,
        customerId: request.customerId,
        technicianId,
        supportStatus: null,
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      },
    },
    ...[
      [request.customerId, 'customer'],
      [technicianId, 'technician'],
    ].map(([userId, role]) => ({
      action: 'create',
      databaseId,
      tableId: TABLES.conversationParticipants,
      rowId: conversationParticipantRowId(conversationId, userId),
      data: {
        conversationId,
        userId,
        role,
        lastReadAt: null,
        joinedAt: now,
        removedAt: null,
      },
    })),
  ];

  try {
    await runTransaction(tablesDB, operations);
  } catch (err) {
    if (err?.code !== 409) throw err;
  }
  return getRowOrNull(tablesDB, databaseId, TABLES.conversations, conversationId);
}

async function createSupportConversation(
  tablesDB,
  databaseId,
  technicianId,
  requestId,
  creatorId,
  creatorRole
) {
  const now = new Date().toISOString();
  const conversationId = makeCompactId('cnv');
  const participants = new Map([[technicianId, 'technician']]);
  if (creatorRole === 'admin') participants.set(creatorId, 'admin');
  const operations = [
    {
      action: 'create',
      databaseId,
      tableId: TABLES.conversations,
      rowId: conversationId,
      data: {
        type: 'technician_support',
        requestId: requestId || null,
        customerId: null,
        technicianId,
        supportStatus: 'open',
        lastMessageAt: now,
        createdAt: now,
        updatedAt: now,
      },
    },
    ...Array.from(participants.entries()).map(([userId, role]) => ({
      action: 'create',
      databaseId,
      tableId: TABLES.conversationParticipants,
      rowId: conversationParticipantRowId(conversationId, userId),
      data: {
        conversationId,
        userId,
        role,
        lastReadAt: null,
        joinedAt: now,
        removedAt: null,
      },
    })),
  ];
  await runTransaction(tablesDB, operations);
  return getRowOrNull(tablesDB, databaseId, TABLES.conversations, conversationId);
}

async function getConversationUnreadCount(
  tablesDB,
  databaseId,
  conversationId,
  userId,
  lastReadAt
) {
  const queries = [
    Query.equal('conversationId', conversationId),
    Query.notEqual('senderId', userId),
    Query.limit(1),
  ];
  if (lastReadAt) queries.push(Query.greaterThan('createdAt', lastReadAt));
  const result = await tablesDB.listRows({
    databaseId,
    tableId: TABLES.conversationMessages,
    queries,
  });
  return result.total;
}

function serializeConversation(conversation, participant, unreadCount) {
  return {
    id: conversation.$id,
    type: conversation.type,
    requestId: conversation.requestId || undefined,
    customerId: conversation.customerId || undefined,
    technicianId: conversation.technicianId,
    supportStatus: conversation.supportStatus || undefined,
    lastMessageAt: conversation.lastMessageAt || undefined,
    createdAt: conversation.createdAt,
    updatedAt: conversation.updatedAt,
    lastReadAt: participant?.lastReadAt || undefined,
    unreadCount,
  };
}

function serializeConversationMessage(message, userId, participant) {
  return {
    id: message.$id,
    conversationId: message.conversationId,
    senderId: message.senderId,
    senderRole: message.senderRole,
    body: message.body,
    attachmentIds: Array.isArray(message.attachmentIds) ? message.attachmentIds : [],
    createdAt: message.createdAt,
    unreadForCaller: isConversationMessageUnread(message, userId, participant?.lastReadAt),
  };
}

async function buildConversationNotificationOperation(
  tablesDB,
  databaseId,
  { channel, conversationId, recipientId, recipientRole, now }
) {
  const notificationId = makeCompactId(
    'ntf',
    `${channel}:${conversationId}:${recipientId}`
  );
  const existing = await getRowOrNull(
    tablesDB,
    databaseId,
    TABLES.notifications,
    notificationId
  );
  const isBooking = channel === 'booking-chat';
  const notificationData = {
    userId: recipientId,
    targetRole: recipientRole,
    title: isBooking
      ? 'New FixNow message'
      : recipientRole === 'admin'
        ? 'New technician support message'
        : 'New FixNow support message',
    message: isBooking
      ? 'You have a new message. Open FixNow to view this conversation.'
      : recipientRole === 'admin'
        ? 'A technician sent a message to FixNow support.'
        : 'FixNow support sent you a message.',
    notificationType: 'info',
    level: 'info',
    category: 'system',
    eventType: 'conversation_message',
    relatedRequestId: null,
    conversationId,
    assignmentId: null,
    actionRoute: null,
    isRead: false,
    dedupeKey: `${channel}:${conversationId}:${recipientId}`,
    createdAt: now,
  };
  if (existing) {
    return {
      action: 'update',
      databaseId,
      tableId: TABLES.notifications,
      rowId: notificationId,
      data: notificationData,
    };
  }
  return {
    action: 'create',
    databaseId,
    tableId: TABLES.notifications,
    rowId: notificationId,
    data: notificationData,
    permissions: isBooking
      ? buildPrivateNotificationPermissions(recipientId)
      : buildNotificationPermissions(recipientId),
  };
}

async function listAuthorizedAdminIds(tablesDB, users, databaseId) {
  const authorizedIds = new Set();
  let offset = 0;
  let total = 0;
  do {
    const result = await tablesDB.listRows({
      databaseId,
      tableId: TABLES.profiles,
      queries: [
        Query.equal('role', 'admin'),
        Query.limit(100),
        Query.offset(offset),
      ],
    });
    total = result.total;
    const validIds = await Promise.all(
      result.rows.map(async (profile) => {
        const authUser = await users.get({ userId: profile.userId });
        return isAuthorizedProfile(profile, authUser.labels) && authUser.status !== false
          ? profile.userId
          : null;
      })
    );
    for (const userId of validIds) {
      if (userId) authorizedIds.add(userId);
    }
    if (result.rows.length === 0) break;
    offset += result.rows.length;
  } while (offset < total && offset > 0);
  return Array.from(authorizedIds);
}

async function listVerifiedTechnicianRows(tablesDB, users, databaseId) {
  const rows = await tablesDB.listRows({
    databaseId,
    tableId: TABLES.technicianProfiles,
    queries: [Query.equal('verificationStatus', 'verified'), Query.limit(200)],
  });
  const verified = [];
  for (let offset = 0; offset < rows.rows.length; offset += 20) {
    const techBatch = rows.rows.slice(offset, offset + 20);
    const profilesRes = await tablesDB.listRows({
      databaseId,
      tableId: TABLES.profiles,
      queries: [
        Query.equal('userId', techBatch.map((row) => row.userId)),
        Query.limit(techBatch.length),
      ],
    });
    const profilesByUserId = new Map(
      profilesRes.rows.map((profile) => [profile.userId, profile])
    );
    const batch = await Promise.all(
      techBatch.map(async (row) => {
        try {
          const authUser = await users.get({ userId: row.userId });
          const profile = profilesByUserId.get(row.userId);
          return authUser.status !== false &&
            isTechnicianEligibleForAssignment(row, profile, authUser.labels)
            ? row
            : null;
        } catch (err) {
          if (err?.code === 404) return null;
          throw err;
        }
      })
    );
    for (const row of batch) {
      if (row) verified.push(row);
    }
  }
  return verified;
}

async function setTechnicianVerifiedLabel(users, userId, verified) {
  const user = await users.get({ userId });
  const labels = (user.labels || []).filter((label) => label !== 'technician_verified');
  if (verified) labels.push('technician_verified');
  await users.updateLabels({ userId, labels });
}

export default async ({ req, res, error }) => {
  const endpoint =
    process.env.APPWRITE_FUNCTION_API_ENDPOINT ||
    process.env.APPWRITE_ENDPOINT ||
    'https://nyc.cloud.appwrite.io/v1';
  const projectId =
    process.env.APPWRITE_FUNCTION_PROJECT_ID || process.env.APPWRITE_PROJECT_ID || '';
  const apiKey = process.env.APPWRITE_API_KEY || '';
  const databaseId = process.env.APPWRITE_DATABASE_ID || '6b2434c00038e0f9e6f6';

  if (!projectId || !apiKey) {
    return res.json(
      { ok: false, error: 'Appwrite Function environment is missing project or API key.' },
      500
    );
  }

  const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  const tablesDB = new TablesDB(client);
  const users = new Users(client);

  let body = {};
  try {
    body = req.bodyJson && typeof req.bodyJson === 'object' ? req.bodyJson : JSON.parse(req.bodyText || '{}');
  } catch {
    body = {};
  }

  const action = String(body.action || '').trim();
  const payload = body.payload || {};
  const callerId = String(req.headers['x-appwrite-user-id'] || '').trim();

  try {
    // Public bootstrap check: does an admin already exist?
    if (action === 'has_admin_account') {
      const admins = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.profiles,
        queries: [Query.equal('role', 'admin'), Query.limit(100)],
      });
      let hasAdminAccount = false;
      for (const profile of admins.rows) {
        const authUser = await users.get({ userId: profile.userId });
        if (isAuthorizedProfile(profile, authUser.labels)) {
          hasAdminAccount = true;
          break;
        }
      }
      return res.json({ ok: true, hasAdminAccount });
    }

    if (!callerId) {
      return res.json({ ok: false, error: 'Authentication required for this operation.' }, 401);
    }

    let callerAuthUser;
    try {
      callerAuthUser = await users.get({ userId: callerId });
    } catch {
      return res.json({ ok: false, error: 'Authenticated Appwrite user could not be verified.' }, 401);
    }
    if (callerAuthUser.status === false) {
      return res.json({ ok: false, error: 'This account is disabled.' }, 403);
    }
    const callerRole = roleFromLabels(callerAuthUser.labels);

    // 1. Register user profile + optional technician profile (atomic + RBAC label)
    if (action === 'register_profile') {
      const role = payload.role;
      if (!['customer', 'technician', 'admin'].includes(role)) {
        return res.json({ ok: false, error: 'Invalid account role.' }, 400);
      }

      const existingProfile = await getCallerProfile(tablesDB, databaseId, callerId);
      if (existingProfile) {
        if (!isAuthorizedProfile(existingProfile, callerAuthUser.labels)) {
          return res.json({ ok: false, error: 'Account role does not match its server-managed authorization.' }, 403);
        }
        return res.json({ ok: true, profile: existingProfile });
      }

      const authUser = callerAuthUser;
      const now = new Date().toISOString();
      const email = String(authUser.email || payload.email || '').trim().toLowerCase();
      const fullName = String(payload.fullName || authUser.name || 'FixNow User').trim();
      const phone = String(payload.phone || '').trim();
      const area = String(payload.area || '').trim();

      if (role === 'admin' && callerRole !== 'admin') {
        return res.json(
          { ok: false, error: 'Administrator accounts must be provisioned by an authorized administrator.' },
          403
        );
      }
      if (role !== 'admin' && callerRole && callerRole !== role) {
        return res.json({ ok: false, error: 'The requested role does not match this account.' }, 403);
      }

      if (role === 'technician') {
        const cnic = formatCnic(payload.cnicNumber);
        if (!isValidCnic(cnic)) {
          return res.json({ ok: false, error: 'Valid 13-digit Pakistani CNIC is required.' }, 400);
        }
        const dupCnic = await tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('cnic', cnic), Query.limit(1)],
        });
        if (dupCnic.total > 0) {
          return res.json(
            { ok: false, error: 'A technician account with this CNIC number is already registered.' },
            409
          );
        }
      }

      const profileRowId = makeCompactId('prf', callerId);
      const profileData = {
        userId: callerId,
        fullName,
        email,
        phone,
        avatarUrl: payload.avatarUrl || null,
        role,
        accountStatus: 'active',
        area,
        addressLine: String(payload.addressLine || '').trim(),
        locationJson: payload.location ? JSON.stringify(payload.location) : null,
        department: role === 'admin' ? String(payload.department || 'Operations & Quality') : '',
        createdAt: now,
        updatedAt: now,
      };

      const ops = [
        {
          action: 'create',
          databaseId,
          tableId: TABLES.profiles,
          rowId: profileRowId,
          data: profileData,
          permissions: [
            Permission.read(Role.user(callerId)),
            Permission.read(Role.label('admin')),
          ],
        },
      ];

      let techData = null;
      if (role === 'technician') {
        const cnic = formatCnic(payload.cnicNumber);
        techData = {
          userId: callerId,
          fullName,
          phone,
          cnic,
          cnicImageUrl: payload.cnicImageUrl || null,
          verificationSubmittedAt: now,
          skills: Array.isArray(payload.skills) ? payload.skills : [],
          serviceCategories: Array.isArray(payload.categories) ? payload.categories : ['electrical'],
          serviceAreas: area ? [area] : [],
          hourlyRate: Math.max(500, Math.round(Number(payload.hourlyRate) || 1200)),
          experienceYears: Math.max(0, Math.round(Number(payload.experienceYears) || 0)),
          availability: 'offline',
          verificationStatus: 'pending',
          rating: 0,
          reviewCount: 0,
          completedJobsCount: 0,
          reliabilityScore: 85,
          bio: String(payload.bio || 'Residential repair technician registered on FixNow Pakistan.').trim(),
          createdAt: now,
          updatedAt: now,
        };
        ops.push({
          action: 'create',
          databaseId,
          tableId: TABLES.technicianProfiles,
          rowId: makeCompactId('tch', callerId),
          data: techData,
          permissions: [
            Permission.read(Role.user(callerId)),
            Permission.read(Role.label('admin')),
          ],
        });
      }

      await runTransaction(tablesDB, ops);
      await users.updateLabels({ userId: callerId, labels: [role] });

      await dispatchNotification(tablesDB, databaseId, {
        userId: callerId,
        targetRole: role,
        title:
          role === 'technician'
            ? 'Welcome to FixNow — CNIC Under Review'
            : role === 'admin'
              ? 'Administrator Console Ready'
              : 'Welcome to FixNow Pakistan',
        message:
          role === 'technician'
            ? 'Your profile and CNIC have been submitted for Administrator review.'
            : role === 'admin'
              ? 'Your FixNow Administrator workspace is active.'
              : 'Your customer account is verified and ready for home service bookings.',
        type: 'success',
        category: 'registration',
        eventType: role === 'technician' ? 'verification_status_updated' : 'admin_system_event',
        actionRoute: role === 'technician' ? 'tech_profile' : undefined,
        dedupeKey: `welcome:${callerId}`,
      });

      if (role === 'technician') {
        await notifyAllAdmins(tablesDB, users, databaseId, () => ({
          title: 'New Technician Verification Pending',
          message: `${fullName} (${area}) registered for CNIC verification.`,
          type: 'info',
          category: 'registration',
          eventType: 'admin_new_technician',
          actionRoute: 'admin_technicians',
          dedupeKey: `adm-new-tech:${callerId}`,
        }));
      }

      return res.json({ ok: true, profile: { $id: profileRowId, ...profileData }, techProfile: techData });
    }

    const callerProfile = await getCallerProfile(tablesDB, databaseId, callerId);
    if (!callerProfile) {
      return res.json({ ok: false, error: 'Account profile not initialized.' }, 403);
    }
    if (!isAuthorizedProfile(callerProfile, callerAuthUser.labels)) {
      return res.json({ ok: false, error: 'Account role does not match its server-managed authorization.' }, 403);
    }

    if (action === 'get_or_create_booking_conversation') {
      const requestId = boundedText(payload.requestId, 36);
      if (!requestId) {
        return res.json({ ok: false, error: 'Booking ID is required.' }, 400);
      }
      if (!['customer', 'technician'].includes(callerProfile.role)) {
        return res.json({ ok: false, error: 'Administrators cannot access booking conversations.' }, 403);
      }

      const request = await getRowOrNull(
        tablesDB,
        databaseId,
        TABLES.serviceRequests,
        requestId
      );
      if (!request) return res.json({ ok: false, error: 'Booking not found.' }, 404);
      const isOwner = callerProfile.role === 'customer' && request.customerId === callerId;
      const isAssignedTechnician =
        callerProfile.role === 'technician' && request.technicianId === callerId;
      if (!isOwner && !isAssignedTechnician) {
        return res.json({ ok: false, error: 'Only the booking owner or assigned technician can access this conversation.' }, 403);
      }
      if (!request.technicianId) {
        return res.json({ ok: false, error: 'A conversation is available only after a technician is assigned.' }, 409);
      }

      let conversation = await createBookingConversation(tablesDB, databaseId, request);
      if (!conversation) {
        return res.json({ ok: false, error: 'Could not create the booking conversation.' }, 500);
      }
      conversation = await reconcileBookingConversation(
        tablesDB,
        databaseId,
        conversation,
        request
      );
      const participant = await getConversationParticipant(
        tablesDB,
        databaseId,
        conversation.$id,
        callerId
      );
      const unreadCount = await getConversationUnreadCount(
        tablesDB,
        databaseId,
        conversation.$id,
        callerId,
        participant?.lastReadAt
      );
      return res.json({
        ok: true,
        conversation: serializeConversation(conversation, participant, unreadCount),
      });
    }

    if (action === 'create_technician_support_conversation') {
      if (!['technician', 'admin'].includes(callerProfile.role)) {
        return res.json({ ok: false, error: 'Technician or administrator account required.' }, 403);
      }

      const technicianId =
        callerProfile.role === 'technician'
          ? callerId
          : boundedText(payload.technicianId, 64);
      if (!technicianId) {
        return res.json({ ok: false, error: 'Technician ID is required.' }, 400);
      }
      if (callerProfile.role === 'admin') {
        let technicianAuth;
        try {
          technicianAuth = await users.get({ userId: technicianId });
        } catch {
          return res.json({ ok: false, error: 'Technician account not found.' }, 404);
        }
        const technicianProfile = await getCallerProfile(tablesDB, databaseId, technicianId);
        if (
          technicianAuth.status === false ||
          !technicianProfile ||
          technicianProfile.accountStatus === 'disabled' ||
          !isAuthorizedProfile(technicianProfile, technicianAuth.labels) ||
          roleFromLabels(technicianAuth.labels) !== 'technician'
        ) {
          return res.json({ ok: false, error: 'Target account is not an authorized technician.' }, 403);
        }
      }

      const requestId = boundedText(payload.requestId, 36);
      if (requestId) {
        const request = await getRowOrNull(
          tablesDB,
          databaseId,
          TABLES.serviceRequests,
          requestId
        );
        if (!request || request.technicianId !== technicianId) {
          return res.json({ ok: false, error: 'The booking is not currently assigned to this technician.' }, 403);
        }
      }

      const conversation = await createSupportConversation(
        tablesDB,
        databaseId,
        technicianId,
        requestId,
        callerId,
        callerProfile.role
      );
      if (!conversation) {
        return res.json({ ok: false, error: 'Could not create the support conversation.' }, 500);
      }
      const participant = await getConversationParticipant(
        tablesDB,
        databaseId,
        conversation.$id,
        callerId
      );
      return res.json({
        ok: true,
        conversation: serializeConversation(conversation, participant, 0),
      });
    }

    if (action === 'list_conversations') {
      if (!['customer', 'technician'].includes(callerProfile.role)) {
        return res.json({ ok: false, error: 'Use the administrator support conversation action.' }, 403);
      }
      const page = parseConversationPagination(payload);
      if (!page) {
        return res.json({ ok: false, error: 'Invalid conversation pagination.' }, 400);
      }
      const participantRows = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.conversationParticipants,
        queries: [
          Query.equal('userId', callerId),
          Query.isNull('removedAt'),
          Query.orderDesc('joinedAt'),
          Query.limit(page.limit),
          Query.offset(page.offset),
        ],
      });
      const conversations = [];
      for (const participant of participantRows.rows) {
        let conversation = await getRowOrNull(
          tablesDB,
          databaseId,
          TABLES.conversations,
          participant.conversationId
        );
        if (!conversation) continue;

        if (conversation.type === 'booking') {
          const request = await getRowOrNull(
            tablesDB,
            databaseId,
            TABLES.serviceRequests,
            conversation.requestId
          );
          if (!request) continue;
          conversation = await reconcileBookingConversation(
            tablesDB,
            databaseId,
            conversation,
            request
          );
          if (!conversation) {
            return res.json({ ok: false, error: 'Booking conversation is invalid.' }, 403);
          }
          if (!canAccessBookingConversation(conversation, request, callerId, callerProfile.role)) {
            continue;
          }
        } else if (
          conversation.type !== 'technician_support' ||
          !canAccessTechnicianSupportConversation(
            conversation,
            callerId,
            callerProfile.role
          )
        ) {
          continue;
        }

        const currentParticipant = await getConversationParticipant(
          tablesDB,
          databaseId,
          conversation.$id,
          callerId
        );
        if (!currentParticipant || currentParticipant.removedAt) continue;
        const unreadCount = await getConversationUnreadCount(
          tablesDB,
          databaseId,
          conversation.$id,
          callerId,
          currentParticipant.lastReadAt
        );
        conversations.push(serializeConversation(conversation, currentParticipant, unreadCount));
      }
      return res.json({
        ok: true,
        conversations,
        total: participantRows.total,
        hasMore: page.offset + participantRows.rows.length < participantRows.total,
      });
    }

    if (action === 'admin_list_support_conversations') {
      if (callerProfile.role !== 'admin') {
        return res.json({ ok: false, error: 'Administrator account required.' }, 403);
      }
      const page = parseConversationPagination(payload);
      if (!page) {
        return res.json({ ok: false, error: 'Invalid conversation pagination.' }, 400);
      }
      const result = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.conversations,
        queries: [
          Query.equal('type', 'technician_support'),
          Query.orderDesc('updatedAt'),
          Query.limit(page.limit),
          Query.offset(page.offset),
        ],
      });
      const conversations = await Promise.all(
        result.rows.map(async (conversation) => {
          const participant = await getConversationParticipant(
            tablesDB,
            databaseId,
            conversation.$id,
            callerId
          );
          const unreadCount = await getConversationUnreadCount(
            tablesDB,
            databaseId,
            conversation.$id,
            callerId,
            participant?.lastReadAt
          );
          return serializeConversation(conversation, participant, unreadCount);
        })
      );
      return res.json({
        ok: true,
        conversations,
        total: result.total,
        hasMore: page.offset + result.rows.length < result.total,
      });
    }

    if (action === 'list_conversation_messages') {
      const conversationId = boundedText(payload.conversationId, 36);
      if (!conversationId) {
        return res.json({ ok: false, error: 'Conversation ID is required.' }, 400);
      }
      const page = parseConversationPagination(payload);
      if (!page) {
        return res.json({ ok: false, error: 'Invalid message pagination.' }, 400);
      }
      const access = await authorizeConversation(
        tablesDB,
        databaseId,
        conversationId,
        callerId,
        callerProfile.role
      );
      if (access.error) return res.json({ ok: false, error: access.error }, access.status);
      const result = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.conversationMessages,
        queries: [
          Query.equal('conversationId', conversationId),
          Query.orderAsc('createdAt'),
          Query.limit(page.limit),
          Query.offset(page.offset),
        ],
      });
      return res.json({
        ok: true,
        messages: result.rows.map((message) =>
          serializeConversationMessage(message, callerId, access.participant)
        ),
        total: result.total,
        hasMore: page.offset + result.rows.length < result.total,
      });
    }

    if (action === 'send_conversation_message') {
      const conversationId = boundedText(payload.conversationId, 36);
      if (!conversationId) {
        return res.json({ ok: false, error: 'Conversation ID is required.' }, 400);
      }
      if (
        (payload.attachmentIds !== undefined &&
          (!Array.isArray(payload.attachmentIds) || payload.attachmentIds.length > 0)) ||
        payload.attachments !== undefined
      ) {
        return res.json({ ok: false, error: 'File attachments are not available yet.' }, 400);
      }
      const validatedBody = validateConversationMessageBody(payload.body);
      if (validatedBody.error) {
        return res.json({ ok: false, error: validatedBody.error }, 400);
      }
      const access = await authorizeConversation(
        tablesDB,
        databaseId,
        conversationId,
        callerId,
        callerProfile.role
      );
      if (access.error) return res.json({ ok: false, error: access.error }, access.status);
      const sender = deriveConversationSender(callerId, callerProfile.role);
      if (!sender) {
        return res.json({ ok: false, error: 'Authenticated sender identity is invalid.' }, 403);
      }

      const now = new Date().toISOString();
      const messageId = makeCompactId('msg');
      const message = {
        conversationId,
        ...sender,
        body: validatedBody.body,
        attachmentIds: [],
        createdAt: now,
      };
      const operations = [
        {
          action: 'create',
          databaseId,
          tableId: TABLES.conversationMessages,
          rowId: messageId,
          data: message,
        },
        {
          action: 'update',
          databaseId,
          tableId: TABLES.conversations,
          rowId: conversationId,
          data: { lastMessageAt: now, updatedAt: now },
        },
      ];

      let channel = 'support-chat';
      let recipients;
      if (access.conversation.type === 'booking') {
        channel = 'booking-chat';
        recipients = [
          {
            userId:
              sender.senderId === access.request.customerId
                ? access.request.technicianId
                : access.request.customerId,
            role:
              sender.senderId === access.request.customerId
                ? 'technician'
                : 'customer',
          },
        ];
      } else if (sender.senderRole === 'technician') {
        recipients = (await listAuthorizedAdminIds(tablesDB, users, databaseId)).map(
          (userId) => ({ userId, role: 'admin' })
        );
      } else {
        recipients = [{ userId: access.conversation.technicianId, role: 'technician' }];
      }
      const notificationOperations = await Promise.all(
        recipients.map(({ userId, role }) =>
          buildConversationNotificationOperation(tablesDB, databaseId, {
            channel,
            conversationId,
            recipientId: userId,
            recipientRole: role,
            now,
          })
        )
      );
      operations.push(...notificationOperations);

      await runTransaction(tablesDB, operations);
      return res.json({
        ok: true,
        message: { id: messageId, ...message, unreadForCaller: false },
      });
    }

    if (action === 'mark_conversation_read') {
      const conversationId = boundedText(payload.conversationId, 36);
      if (!conversationId) {
        return res.json({ ok: false, error: 'Conversation ID is required.' }, 400);
      }
      const access = await authorizeConversation(
        tablesDB,
        databaseId,
        conversationId,
        callerId,
        callerProfile.role
      );
      if (access.error) return res.json({ ok: false, error: access.error }, access.status);

      const now = new Date().toISOString();
      const participant = await ensureConversationParticipant(
        tablesDB,
        databaseId,
        conversationId,
        callerId,
        callerProfile.role,
        now
      );
      await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.conversationParticipants,
        rowId: participant.$id,
        data: { lastReadAt: now, removedAt: null },
      });
      const notificationId = makeCompactId(
        'ntf',
        `${access.conversation.type === 'booking' ? 'booking-chat' : 'support-chat'}:${conversationId}:${callerId}`
      );
      const notification = await getRowOrNull(
        tablesDB,
        databaseId,
        TABLES.notifications,
        notificationId
      );
      if (notification && notification.userId === callerId && !notification.isRead) {
        await tablesDB.updateRow({
          databaseId,
          tableId: TABLES.notifications,
          rowId: notificationId,
          data: { isRead: true },
        });
      }
      return res.json({ ok: true, lastReadAt: now });
    }

    if (action === 'save_customer_address') {
      if (callerProfile.role !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }
      const result = await saveCustomerAddressForCaller(tablesDB, databaseId, callerId, payload);
      if (result.error) {
        return res.json({ ok: false, error: result.error }, result.status || 400);
      }
      return res.json({ ok: true, address: result.address });
    }

    if (action === 'delete_customer_address') {
      if (callerProfile.role !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }
      const addressId = boundedText(payload.addressId, 36);
      if (!addressId) {
        return res.json({ ok: false, error: 'Address ID is required.' }, 400);
      }

      const address = await getRowOrNull(
        tablesDB,
        databaseId,
        TABLES.customerAddresses,
        addressId
      );
      if (!address) return res.json({ ok: false, error: 'Address not found.' }, 404);
      if (!isOwnedByCaller(address, callerId)) {
        return res.json({ ok: false, error: 'You may only delete your own saved addresses.' }, 403);
      }

      const remaining = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.customerAddresses,
        queries: [
          Query.equal('userId', callerId),
          Query.orderDesc('createdAt'),
          Query.limit(100),
        ],
      });
      const remainingAddresses = remaining.rows.filter((row) => row.$id !== addressId);
      const operations = [{
        action: 'delete',
        databaseId,
        tableId: TABLES.customerAddresses,
        rowId: addressId,
      }];

      if (address.isDefault) {
        const nextDefault =
          remainingAddresses.find((row) => row.isDefault) || remainingAddresses[0] || null;
        for (const row of remainingAddresses) {
          const shouldBeDefault = row.$id === nextDefault?.$id;
          if (Boolean(row.isDefault) !== shouldBeDefault) {
            operations.push({
              action: 'update',
              databaseId,
              tableId: TABLES.customerAddresses,
              rowId: row.$id,
              data: { isDefault: shouldBeDefault },
            });
          }
        }

        const nextAddress = String(nextDefault?.address || '').trim();
        const nextCity = String(nextDefault?.city || '').trim();
        const nextArea = nextAddress.toLowerCase().includes(nextCity.toLowerCase())
          ? nextAddress
          : [nextAddress, nextCity].filter(Boolean).join(', ');
        const hasNextLocation =
          nextDefault?.latitude !== null &&
          nextDefault?.latitude !== undefined &&
          nextDefault?.longitude !== null &&
          nextDefault?.longitude !== undefined &&
          Number.isFinite(Number(nextDefault.latitude)) &&
          Number.isFinite(Number(nextDefault.longitude));
        const profileData = nextDefault
          ? {
              area: nextArea,
              addressLine: nextDefault.houseOrApartment || '',
              ...(hasNextLocation
                ? {
                    locationJson: JSON.stringify({
                      lat: Number(nextDefault.latitude),
                      lng: Number(nextDefault.longitude),
                      updatedAt: new Date().toISOString(),
                    }),
                  }
                : {}),
              updatedAt: new Date().toISOString(),
            }
          : { addressLine: '', updatedAt: new Date().toISOString() };
        operations.push({
          action: 'update',
          databaseId,
          tableId: TABLES.profiles,
          rowId: makeCompactId('prf', callerId),
          data: profileData,
        });
      }

      await runTransaction(tablesDB, operations);
      return res.json({ ok: true, deletedAddressId: addressId });
    }

    if (action === 'save_favorite_service_ids') {
      const result = await saveFavoriteServiceIdsForCaller(
        tablesDB,
        databaseId,
        callerId,
        payload.serviceIds,
        Boolean(payload.merge)
      );
      if (result.error) {
        return res.json({ ok: false, error: result.error }, result.status || 400);
      }
      return res.json({ ok: true, favoriteServiceIds: result.favoriteServiceIds });
    }

    if (action === 'mark_notification_read') {
      const notificationId = boundedText(payload.notificationId, 36);
      if (!notificationId) return res.json({ ok: false, error: 'Notification ID is required.' }, 400);
      const notification = await getRowOrNull(
        tablesDB,
        databaseId,
        TABLES.notifications,
        notificationId
      );
      if (!notification) return res.json({ ok: false, error: 'Notification not found.' }, 404);
      if (!isOwnedByCaller(notification, callerId)) {
        return res.json({ ok: false, error: 'You may only update your own notifications.' }, 403);
      }
      await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.notifications,
        rowId: notificationId,
        data: { isRead: true },
      });
      return res.json({ ok: true });
    }

    if (action === 'mark_all_notifications_read') {
      const unread = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.notifications,
        queries: [Query.equal('userId', callerId), Query.equal('isRead', false), Query.limit(100)],
      });
      await Promise.all(
        unread.rows.map((row) =>
          tablesDB.updateRow({
            databaseId,
            tableId: TABLES.notifications,
            rowId: row.$id,
            data: { isRead: true },
          })
        )
      );
      return res.json({ ok: true, updated: unread.rows.length });
    }

    if (action === 'delete_notification') {
      const notificationId = boundedText(payload.notificationId, 36);
      if (!notificationId) return res.json({ ok: false, error: 'Notification ID is required.' }, 400);
      const notification = await getRowOrNull(
        tablesDB,
        databaseId,
        TABLES.notifications,
        notificationId
      );
      if (!notification) return res.json({ ok: false, error: 'Notification not found.' }, 404);
      if (!isOwnedByCaller(notification, callerId)) {
        return res.json({ ok: false, error: 'You may only delete your own notifications.' }, 403);
      }
      await tablesDB.deleteRow({
        databaseId,
        tableId: TABLES.notifications,
        rowId: notificationId,
      });
      return res.json({ ok: true });
    }

    if (action === 'migrate_legacy_data') {
      const profileInput = payload.profile && typeof payload.profile === 'object'
        ? payload.profile
        : {};
      const profileData = {};
      if (profileInput.phone !== undefined) {
        const phone = boundedText(profileInput.phone, 40);
        if (phone.length < 7) return res.json({ ok: false, error: 'A valid phone number is required.' }, 400);
        profileData.phone = phone;
      }
      if (profileInput.area !== undefined) {
        const area = boundedText(profileInput.area, 160);
        if (!area) return res.json({ ok: false, error: 'A valid service area is required.' }, 400);
        profileData.area = area;
      }
      if (profileInput.profilePicture !== undefined) {
        const avatarUrl = profileInput.profilePicture === null
          ? null
          : boundedText(profileInput.profilePicture, 1000);
        profileData.avatarUrl = avatarUrl;
      }
      if (profileInput.addressLine !== undefined) {
        if (callerProfile.role !== 'customer') {
          return res.json({ ok: false, error: 'Only customers may update a service address.' }, 403);
        }
        profileData.addressLine = boundedText(profileInput.addressLine, 300);
      }
      if (profileInput.location !== undefined) {
        if (callerProfile.role !== 'customer') {
          return res.json({ ok: false, error: 'Only customers may update a saved address location.' }, 403);
        }
        const latitude = Number(profileInput.location?.lat);
        const longitude = Number(profileInput.location?.lng);
        if (!validCoordinatePair(latitude, longitude)) {
          return res.json({ ok: false, error: 'A valid profile location is required.' }, 400);
        }
        profileData.locationJson = JSON.stringify({
          lat: latitude,
          lng: longitude,
          updatedAt: new Date().toISOString(),
        });
      }
      const addresses = Array.isArray(payload.addresses) ? payload.addresses : [];
      const requests = Array.isArray(payload.requests) ? payload.requests : [];
      const notifications = Array.isArray(payload.notifications) ? payload.notifications : [];
      const favoriteServiceIds = sanitizeFavoriteServiceIds(payload.favoriteServiceIds || []);
      const legacyUserId = boundedText(payload.legacyUserId, 80);
      if (!legacyUserId) {
        return res.json({ ok: false, error: 'A matched legacy account is required.' }, 400);
      }
      if (!favoriteServiceIds) {
        return res.json({ ok: false, error: 'Favorite service IDs are invalid.' }, 400);
      }
      if (addresses.length > 50 || requests.length > 50 || notifications.length > 100) {
        return res.json({ ok: false, error: 'Migration batch exceeds the allowed size.' }, 400);
      }
      if ((addresses.length || requests.length) && callerProfile.role !== 'customer') {
        return res.json({ ok: false, error: 'Only customers may migrate addresses or service requests.' }, 403);
      }
      if (Object.keys(profileData).length > 0) {
        profileData.updatedAt = new Date().toISOString();
        await tablesDB.updateRow({
          databaseId,
          tableId: TABLES.profiles,
          rowId: makeCompactId('prf', callerId),
          data: profileData,
        });
      }

      let addressesCount = 0;
      const defaultAddressIndex = addresses.findIndex((address) => Boolean(address?.isDefault));
      for (let index = 0; index < addresses.length; index += 1) {
        const address = addresses[index] || {};
        const result = await saveCustomerAddressForCaller(tablesDB, databaseId, callerId, {
          legacyId: boundedText(address.id, 120) || `address-${index}`,
          title: address.label,
          houseOrApartment: address.houseOrApartment,
          address: address.streetAndArea,
          city: address.city,
          instructions: address.instructions,
          location: address.location
            ? { lat: address.location.lat, lng: address.location.lng }
            : null,
          isDefault: index === defaultAddressIndex,
        });
        if (result.error) return res.json({ ok: false, error: result.error }, result.status || 400);
        addressesCount += 1;
      }

      const favoriteResult = await saveFavoriteServiceIdsForCaller(
        tablesDB,
        databaseId,
        callerId,
        favoriteServiceIds,
        true
      );
      if (favoriteResult.error) {
        return res.json({ ok: false, error: favoriteResult.error }, favoriteResult.status || 400);
      }

      let requestsCount = 0;
      for (const request of requests) {
        const legacyId = boundedText(request?.id, 120);
        if (!legacyId) return res.json({ ok: false, error: 'A legacy request ID is required.' }, 400);
        const rowId = makeCompactId('REQ', `${callerId}_${legacyId}`);
        const existing = await getRowOrNull(tablesDB, databaseId, TABLES.serviceRequests, rowId);
        if (existing) {
          if (existing.customerId !== callerId) {
            return res.json({ ok: false, error: 'Legacy request ownership could not be verified.' }, 403);
          }
          continue;
        }

        const requestLocation = request.location && typeof request.location === 'object'
          ? {
              lat: Number(request.location.lat),
              lng: Number(request.location.lng),
            }
          : null;
        if (
          requestLocation &&
          !validCoordinatePair(requestLocation.lat, requestLocation.lng)
        ) {
          return res.json({ ok: false, error: 'A legacy request has an invalid location.' }, 400);
        }
        const now = new Date().toISOString();
        const data = {
          customerId: callerId,
          customerName: callerProfile.fullName,
          technicianId: null,
          assignedTechnicianName: null,
          serviceCategory: boundedText(request.categoryId, 64) || 'general',
          problemId: boundedText(request.problemId, 64) || `legacy-${legacyId}`.slice(0, 64),
          problemName: boundedText(request.problemName, 128) || 'Imported service request',
          description: boundedText(request.description, 4000),
          area: boundedText(request.area, 160) || 'Unknown',
          serviceAddress: boundedText(request.addressLine, 400) || null,
          addressLabel: boundedText(request.addressLabel, 64) || null,
          locationInstructions: boundedText(request.locationInstructions, 500) || null,
          latitude: requestLocation?.lat ?? null,
          longitude: requestLocation?.lng ?? null,
          locationJson: requestLocation ? JSON.stringify(requestLocation) : null,
          mapsGroundingJson: null,
          urgency: request.urgency === 'urgent' ? 'urgent' : 'normal',
          preferredDate: null,
          preferredTime: null,
          preferredScheduleJson: null,
          images: [],
          matchingMode: 'broadcast',
          preferredTechnicianId: null,
          customerProposedRate: null,
          estimatedPrice: null,
          finalPrice: null,
          estimateJson: null,
          offeredTechnicianIds: [],
          rejectedTechnicianIds: [],
          matchingCandidatesJson: '[]',
          matchedBy: 'legacy_import',
          status: 'cancelled',
          statusHistory: JSON.stringify([{
            status: 'cancelled',
            timestamp: now,
            note: 'Imported from browser storage; not an active booking.',
          }]),
          legacyLocalId: legacyId.slice(0, 80),
          createdAt: now,
          updatedAt: now,
        };
        await tablesDB.createRow({
          databaseId,
          tableId: TABLES.serviceRequests,
          rowId,
          data,
          permissions: buildRequestPermissions(callerId),
        });
        requestsCount += 1;
      }

      let notificationsCount = 0;
      for (const notification of notifications) {
        const legacyId = boundedText(notification?.id, 120);
        const title = boundedText(notification?.title, 140);
        const message = boundedText(notification?.message, 1000);
        if (!legacyId || !title || !message) {
          return res.json({ ok: false, error: 'A legacy notification is incomplete.' }, 400);
        }
        const rowId = makeCompactId('ntf', `${callerId}_${legacyId}`);
        const existing = await getRowOrNull(tablesDB, databaseId, TABLES.notifications, rowId);
        if (existing) {
          if (!isOwnedByCaller(existing, callerId)) {
            return res.json({ ok: false, error: 'Legacy notification ownership could not be verified.' }, 403);
          }
          continue;
        }
        const now = new Date().toISOString();
        await tablesDB.createRow({
          databaseId,
          tableId: TABLES.notifications,
          rowId,
          data: {
            userId: callerId,
            targetRole: callerProfile.role,
            title: `Imported: ${title}`.slice(0, 160),
            message,
            notificationType: 'info',
            level: 'info',
            category: 'legacy_import',
            eventType: null,
            relatedRequestId: null,
            assignmentId: null,
            actionRoute: null,
            isRead: Boolean(notification.read),
            dedupeKey: `legacy:${callerId}:${legacyId}`,
            createdAt: now,
          },
          permissions: buildNotificationPermissions(callerId),
        });
        notificationsCount += 1;
      }

      const favoriteCount = favoriteServiceIds.length;
      const totalCount =
        addressesCount + requestsCount + notificationsCount + favoriteCount +
        (Object.keys(profileData).length > 0 ? 1 : 0);
      const migrationRowId = makeCompactId('mig', `${callerId}_${legacyUserId}`);
      const migrationRow = await getRowOrNull(
        tablesDB,
        databaseId,
        TABLES.localMigrationRecords,
        migrationRowId
      );
      if (migrationRow && !isOwnedByCaller(migrationRow, callerId)) {
        return res.json({ ok: false, error: 'Migration record ownership could not be verified.' }, 403);
      }
      const summaryCounts = {
        addresses: addressesCount,
        requests: requestsCount,
        reviews: 0,
        history: 0,
        notifications: notificationsCount,
        favorites: favoriteCount,
        profileUpdated: Object.keys(profileData).length > 0,
      };
      const migrationData = {
        userId: callerId,
        legacyUserId,
        legacyEmail: callerAuthUser.email,
        migrationVersion: 'v2',
        migratedRecordCount: totalCount,
        migratedCountsJson: JSON.stringify(summaryCounts),
        migrationStatus: 'completed',
        completedAt: new Date().toISOString(),
      };
      if (migrationRow) {
        await tablesDB.updateRow({
          databaseId,
          tableId: TABLES.localMigrationRecords,
          rowId: migrationRowId,
          data: migrationData,
        });
      } else {
        await tablesDB.createRow({
          databaseId,
          tableId: TABLES.localMigrationRecords,
          rowId: migrationRowId,
          data: migrationData,
          permissions: buildPersonalPermissions(callerId, true),
        });
      }

      return res.json({
        ok: true,
        verified: true,
        migratedCounts: summaryCounts,
      });
    }

    if (action === 'update_profile') {
      if (payload.cnicNumber !== undefined || payload.cnicImage !== undefined) {
        return res.json({ ok: false, error: 'Submit identity changes through technician verification.' }, 400);
      }

      const profileData = { updatedAt: new Date().toISOString() };
      if (payload.fullName !== undefined) {
        const fullName = String(payload.fullName).trim();
        if (fullName.length < 2 || fullName.length > 128) {
          return res.json({ ok: false, error: 'Full name must be between 2 and 128 characters.' }, 400);
        }
        profileData.fullName = fullName;
      }
      if (payload.phone !== undefined) {
        const phone = String(payload.phone).trim();
        if (phone.length < 7 || phone.length > 40) {
          return res.json({ ok: false, error: 'A valid phone number is required.' }, 400);
        }
        profileData.phone = phone;
      }
      if (payload.area !== undefined) {
        const area = String(payload.area).trim();
        if (!area || area.length > 160) {
          return res.json({ ok: false, error: 'A valid service area is required.' }, 400);
        }
        profileData.area = area;
      }
      if (payload.addressLine !== undefined) {
        if (callerRole !== 'customer') {
          return res.json({ ok: false, error: 'Only customers may update a service address.' }, 403);
        }
        const addressLine = String(payload.addressLine).trim();
        if (addressLine.length > 300) {
          return res.json({ ok: false, error: 'Address is too long.' }, 400);
        }
        profileData.addressLine = addressLine;
      }
      if (payload.location !== undefined) {
        if (callerRole !== 'customer') {
          return res.json({ ok: false, error: 'Only customers may update a saved service address location.' }, 403);
        }
        const lat = Number(payload.location?.lat);
        const lng = Number(payload.location?.lng);
        if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
          return res.json({ ok: false, error: 'A valid address location is required.' }, 400);
        }
        profileData.locationJson = JSON.stringify({
          lat,
          lng,
          updatedAt: new Date().toISOString(),
          ...(payload.location?.source ? { source: String(payload.location.source).slice(0, 40) } : {}),
        });
      }
      if (payload.profilePicture !== undefined) {
        const avatarUrl = payload.profilePicture === null ? null : String(payload.profilePicture);
        if (avatarUrl && avatarUrl.length > 1000) {
          return res.json({ ok: false, error: 'Profile image reference is too long.' }, 400);
        }
        profileData.avatarUrl = avatarUrl;
      }

      const operations = [{
        action: 'update',
        databaseId,
        tableId: TABLES.profiles,
        rowId: makeCompactId('prf', callerId),
        data: profileData,
      }];

      if (payload.bio !== undefined || payload.hourlyRate !== undefined || payload.fullName !== undefined || payload.phone !== undefined) {
        if (callerRole === 'technician') {
          const techRes = await tablesDB.listRows({
            databaseId,
            tableId: TABLES.technicianProfiles,
            queries: [Query.equal('userId', callerId), Query.limit(1)],
          });
          const techRow = techRes.rows[0];
          if (!techRow) return res.json({ ok: false, error: 'Technician profile not found.' }, 404);
          const techData = { updatedAt: profileData.updatedAt };
          if (profileData.fullName !== undefined) techData.fullName = profileData.fullName;
          if (profileData.phone !== undefined) techData.phone = profileData.phone;
          if (payload.bio !== undefined) {
            const bio = String(payload.bio).trim();
            if (bio.length > 2000) return res.json({ ok: false, error: 'Biography is too long.' }, 400);
            techData.bio = bio;
          }
          if (payload.hourlyRate !== undefined) {
            const hourlyRate = Number(payload.hourlyRate);
            if (!Number.isInteger(hourlyRate) || hourlyRate < 500 || hourlyRate > 100000) {
              return res.json({ ok: false, error: 'Hourly rate must be a whole amount between 500 and 100000.' }, 400);
            }
            techData.hourlyRate = hourlyRate;
          }
          operations.push({
            action: 'update',
            databaseId,
            tableId: TABLES.technicianProfiles,
            rowId: techRow.$id,
            data: techData,
          });
        } else if (payload.bio !== undefined || payload.hourlyRate !== undefined) {
          return res.json({ ok: false, error: 'Technician-only profile fields are not allowed.' }, 403);
        }
      }
      await runTransaction(tablesDB, operations);
      return res.json({ ok: true });
    }

    if (action === 'update_technician_availability') {
      if (callerRole !== 'technician') {
        return res.json({ ok: false, error: 'Technician account required.' }, 403);
      }
      const availability = String(payload.availability || '');
      if (!['online', 'busy', 'offline'].includes(availability)) {
        return res.json({ ok: false, error: 'Unsupported availability status.' }, 400);
      }
      const [techRes, accountRes] = await Promise.all([
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        }),
      ]);
      const techRow = techRes.rows[0];
      const accountProfile = accountRes.rows[0];
      if (!techRow) return res.json({ ok: false, error: 'Technician profile not found.' }, 404);
      if (
        availability !== 'offline' &&
        !isTechnicianEligibleForAssignment(techRow, accountProfile, callerAuthUser.labels)
      ) {
        return res.json({ ok: false, error: 'Only active, verified technicians can be available for assignments.' }, 403);
      }
      await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.technicianProfiles,
        rowId: techRow.$id,
        data: { availability, updatedAt: new Date().toISOString() },
      });
      return res.json({ ok: true });
    }

    if (action === 'update_user_location') {
      const lat = Number(payload.location?.lat);
      const lng = Number(payload.location?.lng);
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -90 ||
        lat > 90 ||
        lng < -180 ||
        lng > 180
      ) {
        return res.json({ ok: false, error: 'Valid latitude and longitude coordinates are required.' }, 400);
      }
      const location = {
        lat,
        lng,
        updatedAt: new Date().toISOString(),
        ...(payload.location?.source ? { source: String(payload.location.source).slice(0, 40) } : {}),
        ...(Number.isFinite(Number(payload.location?.accuracyMeters))
          ? { accuracyMeters: Math.max(0, Math.min(100000, Number(payload.location.accuracyMeters))) }
          : {}),
      };
      await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.profiles,
        rowId: makeCompactId('prf', callerId),
        data: { locationJson: JSON.stringify(location), updatedAt: location.updatedAt },
      });
      return res.json({ ok: true });
    }

    if (action === 'publish_live_location') {
      const requestId = boundedText(payload.requestId, 36);
      if (!requestId) return res.json({ ok: false, error: 'Booking ID is required.' }, 400);
      const request = await tablesDB.getRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
      });
      if (
        !isAuthorizedTrackingParticipant(
          callerId,
          callerRole,
          callerAuthUser.labels,
          request
        ) ||
        !['searching', 'assigned', 'travelling', 'arrived', 'in_progress'].includes(request.status)
      ) {
        return res.json({ ok: false, error: 'Not authorized to publish tracking for this booking.' }, 403);
      }

      const latitude = Number(payload.location?.lat);
      const longitude = Number(payload.location?.lng);
      const accuracy = Number(payload.location?.accuracy);
      const speed = payload.location?.speed == null ? null : Number(payload.location.speed);
      const heading = payload.location?.heading == null ? null : Number(payload.location.heading);
      if (
        !validCoordinatePair(latitude, longitude) ||
        !Number.isFinite(accuracy) ||
        accuracy < 0 ||
        accuracy > 10000 ||
        (speed !== null && (!Number.isFinite(speed) || speed < 0 || speed > 300)) ||
        (heading !== null && (!Number.isFinite(heading) || heading < 0 || heading > 360))
      ) {
        return res.json({ ok: false, error: 'Invalid tracking location.' }, 400);
      }
      const now = new Date().toISOString();
      const rowId = makeCompactId('loc', `${requestId}_${callerRole}`);
      const data = {
        requestId,
        role: callerRole,
        technicianId: callerRole === 'technician' ? callerId : request.technicianId || null,
        customerId: request.customerId,
        latitude,
        longitude,
        speed,
        heading,
        accuracy,
        sharingActive: payload.location?.sharingActive !== false,
        recordedAt: now,
      };
      await tablesDB.upsertRow({
        databaseId,
        tableId: TABLES.liveTrackingLocations,
        rowId,
        data,
        permissions: buildTrackingPermissions(request),
      });
      return res.json({ ok: true });
    }

    if (action === 'publish_route_session') {
      const requestId = boundedText(payload.requestId, 36);
      if (!requestId) return res.json({ ok: false, error: 'Booking ID is required.' }, 400);
      const request = await tablesDB.getRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
      });
      if (
        callerRole !== 'technician' ||
        !isAuthorizedTrackingParticipant(
          callerId,
          callerRole,
          callerAuthUser.labels,
          request
        ) ||
        !['assigned', 'travelling', 'arrived', 'in_progress'].includes(request.status)
      ) {
        return res.json({ ok: false, error: 'Not authorized to publish a route for this booking.' }, 403);
      }
      const session = payload.session && typeof payload.session === 'object' ? payload.session : {};
      const distanceRemaining = Number(session.distanceRemaining);
      const estimatedMinutes = Number(session.estimatedMinutes);
      const routeVersion = Number(session.routeVersion);
      const trackingStatus = String(session.trackingStatus || '');
      const trackingStatuses = ['idle', 'travelling', 'arrived', 'in_progress', 'paused', 'completed', 'cancelled'];
      const polylineCoords = Array.isArray(session.polylineCoords) ? session.polylineCoords : [];
      if (
        !Number.isFinite(distanceRemaining) ||
        distanceRemaining < 0 ||
        distanceRemaining > 1000000 ||
        !Number.isFinite(estimatedMinutes) ||
        estimatedMinutes < 0 ||
        estimatedMinutes > 10000 ||
        !Number.isInteger(routeVersion) ||
        routeVersion < 1 ||
        routeVersion > 1000000 ||
        !trackingStatuses.includes(trackingStatus) ||
        polylineCoords.length > 2000 ||
        polylineCoords.some((point) =>
          !point ||
          !validCoordinatePair(Number(point.lat), Number(point.lng))
        )
      ) {
        return res.json({ ok: false, error: 'Invalid route session.' }, 400);
      }
      const algorithm = ['astar', 'dijkstra'].includes(session.algorithm)
        ? session.algorithm
        : 'astar';
      const graphStatus = ['ready', 'awaiting_osm_import', 'no_valid_route', 'error'].includes(session.graphStatus)
        ? session.graphStatus
        : null;
      const now = new Date().toISOString();
      const data = {
        requestId,
        distance: Math.round(distanceRemaining),
        estimatedDuration: Math.round(estimatedMinutes),
        estimatedArrival: boundedText(session.estimatedArrival, 64),
        routePolyline: polylineCoords.length ? JSON.stringify(polylineCoords) : null,
        trackingStatus,
        routeVersion,
        algorithm,
        graphStatus,
        note: boundedText(session.note, 500) || null,
        startedAt: now,
        updatedAt: now,
      };
      await tablesDB.upsertRow({
        databaseId,
        tableId: TABLES.routeSessions,
        rowId: makeCompactId('rte', requestId),
        data,
        permissions: buildTrackingPermissions(request),
      });
      return res.json({ ok: true });
    }

    if (action === 'stop_live_location_sharing') {
      const requestId = boundedText(payload.requestId, 36);
      const finalStatus = String(payload.finalStatus || '');
      if (!requestId || !['paused', 'completed', 'cancelled'].includes(finalStatus)) {
        return res.json({ ok: false, error: 'Invalid tracking stop request.' }, 400);
      }
      const request = await tablesDB.getRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
      });
      if (
        callerRole !== 'technician' ||
        !isAuthorizedTrackingParticipant(
          callerId,
          callerRole,
          callerAuthUser.labels,
          request,
          true
        )
      ) {
        return res.json({ ok: false, error: 'Not authorized to stop tracking for this booking.' }, 403);
      }
      const role = callerRole;
      const locationId = makeCompactId('loc', `${requestId}_${role}`);
      const routeId = makeCompactId('rte', requestId);
      const [locationRow, routeRow] = await Promise.all([
        getRowOrNull(tablesDB, databaseId, TABLES.liveTrackingLocations, locationId),
        getRowOrNull(tablesDB, databaseId, TABLES.routeSessions, routeId),
      ]);
      const now = new Date().toISOString();
      const updates = [];
      if (locationRow) {
        updates.push(tablesDB.updateRow({
          databaseId,
          tableId: TABLES.liveTrackingLocations,
          rowId: locationId,
          data: { sharingActive: false, recordedAt: now },
        }));
      }
      if (routeRow) {
        updates.push(tablesDB.updateRow({
          databaseId,
          tableId: TABLES.routeSessions,
          rowId: routeId,
          data: { trackingStatus: finalStatus, updatedAt: now },
        }));
      }
      await Promise.all(updates);
      return res.json({ ok: true });
    }

    if (action === 'save_push_token') {
      const deviceId = boundedText(payload.deviceId, 120);
      const deviceToken = boundedText(payload.deviceToken, 512);
      const platform = String(payload.platform || '');
      if (!deviceId || !deviceToken || !['web', 'mobile_web'].includes(platform)) {
        return res.json({ ok: false, error: 'Invalid push token record.' }, 400);
      }
      const rowId = makeCompactId('psh', `${callerId}_${deviceId}`);
      const existing = await getRowOrNull(tablesDB, databaseId, TABLES.pushDeviceTokens, rowId);
      if (existing && !isOwnedByCaller(existing, callerId)) {
        return res.json({ ok: false, error: 'Push token ownership could not be verified.' }, 403);
      }
      const now = new Date().toISOString();
      const data = {
        userId: callerId,
        role: callerProfile.role,
        platform,
        deviceToken,
        deviceLabel: boundedText(payload.deviceLabel, 120, 'Web Browser'),
        enabled: payload.enabled !== false,
        createdAt: existing?.createdAt || now,
        updatedAt: now,
      };
      await tablesDB.upsertRow({
        databaseId,
        tableId: TABLES.pushDeviceTokens,
        rowId,
        data,
        permissions: buildPersonalPermissions(callerId),
      });
      return res.json({ ok: true, tokenId: rowId });
    }

    if (action === 'remove_push_token') {
      const tokenId = boundedText(payload.tokenId, 36);
      if (!tokenId) return res.json({ ok: false, error: 'Push token ID is required.' }, 400);
      const token = await getRowOrNull(tablesDB, databaseId, TABLES.pushDeviceTokens, tokenId);
      if (!token) return res.json({ ok: true });
      if (!isOwnedByCaller(token, callerId)) {
        return res.json({ ok: false, error: 'You may only remove your own push tokens.' }, 403);
      }
      await tablesDB.deleteRow({
        databaseId,
        tableId: TABLES.pushDeviceTokens,
        rowId: tokenId,
      });
      return res.json({ ok: true });
    }

    // 2. List sanitized verified technicians (strips sensitive CNIC & phone when needed)
    if (action === 'list_verified_technicians') {
      const [techRows, profileRes] = await Promise.all([
        listVerifiedTechnicianRows(tablesDB, users, databaseId),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('role', 'technician'), Query.limit(200)],
        }),
      ]);
      const profByUserId = new Map(profileRes.rows.map((p) => [p.userId, p]));
      const technicians = techRows.map((t) => {
        const p = profByUserId.get(t.userId);
        return {
          ...stripSensitiveTechFields(t),
          avatarUrl: p?.avatarUrl || null,
          area: p?.area || (Array.isArray(t.serviceAreas) && t.serviceAreas[0]) || '',
        };
      });
      return res.json({ ok: true, technicians });
    }

    if (action === 'admin_list_bookings') {
      if (callerProfile.role !== 'admin') {
        return res.json({ ok: false, error: 'Administrator privileges required.' }, 403);
      }

      const pagination = parseAdminBookingPagination(payload);
      const statusFilter = boundedText(payload.status || 'all', 32);
      const categoryFilter = boundedText(payload.categoryId || 'all', 80);
      const technicianFilter = boundedText(payload.technicianId || 'all', 36);
      const search = boundedText(payload.search, 36);
      const validStatusFilters = [
        'all',
        'active',
        'urgent',
        'submitted',
        'searching',
        'assigned',
        'travelling',
        'arrived',
        'estimate_submitted',
        'estimate_approved',
        'in_progress',
        'completed',
        'cancelled',
      ];
      if (
        !pagination ||
        !validStatusFilters.includes(statusFilter) ||
        (payload.categoryId && String(payload.categoryId).trim() !== categoryFilter) ||
        (payload.technicianId && String(payload.technicianId).trim() !== technicianFilter) ||
        (payload.search && String(payload.search).trim() !== search) ||
        (search && pagination.cursor)
      ) {
        return res.json({ ok: false, error: 'Invalid booking filters or pagination.' }, 400);
      }

      const matchesFilters = (row) => {
        if (
          statusFilter === 'active' &&
          ['completed', 'cancelled'].includes(row.status)
        ) return false;
        if (statusFilter === 'urgent' && row.urgency !== 'urgent') return false;
        if (
          !['all', 'active', 'urgent'].includes(statusFilter) &&
          row.status !== statusFilter
        ) return false;
        if (categoryFilter !== 'all' && row.serviceCategory !== categoryFilter) return false;
        if (technicianFilter !== 'all' && row.technicianId !== technicianFilter) return false;
        return true;
      };
      const summarizeBooking = (row) => ({
        id: row.$id,
        categoryId: row.serviceCategory,
        problemName: row.problemName,
        area: row.area,
        urgency: row.urgency === 'urgent' ? 'urgent' : 'normal',
        status: row.status,
        assignedTechnicianId: row.technicianId || undefined,
        assignedTechnicianName: row.assignedTechnicianName || undefined,
        agreedRate:
          row.finalPrice !== null &&
          row.finalPrice !== undefined &&
          Number.isFinite(Number(row.finalPrice))
            ? Number(row.finalPrice)
            : undefined,
        createdAt: row.createdAt || row.$createdAt || new Date().toISOString(),
        updatedAt: row.updatedAt || row.$updatedAt || new Date().toISOString(),
      });

      if (search) {
        let row;
        try {
          row = await tablesDB.getRow({
            databaseId,
            tableId: TABLES.serviceRequests,
            rowId: search,
          });
        } catch (error) {
          if (
            Number(error?.code) === 404 ||
            ['row_not_found', 'document_not_found'].includes(error?.type)
          ) {
            return res.json({ ok: true, bookings: [], hasMore: false });
          }
          throw error;
        }
        return res.json({
          ok: true,
          bookings: matchesFilters(row) ? [summarizeBooking(row)] : [],
          hasMore: false,
        });
      }

      const bookings = [];
      let scanned = 0;
      let scanCursor = pagination.cursor;
      let nextCursor = pagination.cursor;
      let hasMore = false;
      let exhausted = false;
      while (!exhausted && scanned < 500) {
        const batchLimit = Math.min(100, 500 - scanned);
        const queries = [Query.orderDesc('createdAt'), Query.limit(batchLimit)];
        if (scanCursor) queries.push(Query.cursorAfter(scanCursor));
        const page = await tablesDB.listRows({
          databaseId,
          tableId: TABLES.serviceRequests,
          queries,
        });
        if (page.rows.length === 0) {
          exhausted = true;
          break;
        }

        for (const row of page.rows) {
          const cursorBeforeRow = scanCursor;
          scanCursor = row.$id;
          scanned += 1;
          if (!matchesFilters(row)) continue;
          if (bookings.length >= pagination.limit) {
            hasMore = true;
            nextCursor = cursorBeforeRow;
            exhausted = true;
            break;
          }
          bookings.push(summarizeBooking(row));
        }

        if (exhausted) break;
        if (page.rows.length < batchLimit) {
          exhausted = true;
          break;
        }
      }
      const limited = scanned >= 500 && !exhausted;
      if (limited) {
        hasMore = true;
        nextCursor = scanCursor;
      }
      return res.json({
        ok: true,
        bookings,
        hasMore,
        nextCursor: hasMore ? nextCursor : null,
        limited,
      });
    }

    if (action === 'admin_get_booking_details') {
      if (callerProfile.role !== 'admin') {
        return res.json({ ok: false, error: 'Administrator privileges required.' }, 403);
      }
      const requestId = boundedText(payload.requestId, 36);
      if (
        !requestId ||
        typeof payload.requestId !== 'string' ||
        payload.requestId.trim() !== requestId
      ) {
        return res.json({ ok: false, error: 'Booking reference is required.' }, 400);
      }
      const [row, assignmentsPage, reviewPage] = await Promise.all([
        tablesDB.getRow({
          databaseId,
          tableId: TABLES.serviceRequests,
          rowId: requestId,
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.jobAssignments,
          queries: [
            Query.equal('requestId', requestId),
            Query.orderDesc('createdAt'),
            Query.limit(100),
          ],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.serviceReviews,
          queries: [Query.equal('requestId', requestId), Query.limit(1)],
        }),
      ]);
      const reviewRow = reviewPage.rows[0];
      const statusHistory = safeJsonParse(row.statusHistory, []);
      const assignments = assignmentsPage.rows.map((assignment) => ({
        id: assignment.$id,
        requestId: assignment.requestId,
        technicianId: assignment.technicianId,
        technicianName: assignment.technicianName || 'Technician',
        matchingScore: Number(assignment.matchingScore) || 0,
        status: assignment.offerStatus,
        offeredRate: assignment.proposedPrice ?? undefined,
        offerNote: assignment.offerNote ?? undefined,
        customerCounterRate: assignment.counterOffer ?? undefined,
        negotiationStatus: assignment.responseStatus ?? undefined,
        assignedAt: assignment.createdAt || assignment.$createdAt || new Date().toISOString(),
        respondedAt: assignment.updatedAt || undefined,
        rejectionReason: assignment.rejectionReason || undefined,
      }));
      return res.json({
        ok: true,
        booking: {
          id: row.$id,
          customerName: row.customerName || 'Customer',
          categoryId: row.serviceCategory,
          problemName: row.problemName,
          description: row.description,
          area: row.area,
          urgency: row.urgency === 'urgent' ? 'urgent' : 'normal',
          status: row.status,
          assignedTechnicianId: row.technicianId || undefined,
          assignedTechnicianName: row.assignedTechnicianName || undefined,
          customerProposedRate:
            row.customerProposedRate !== null &&
            row.customerProposedRate !== undefined &&
            Number.isFinite(Number(row.customerProposedRate))
            ? Number(row.customerProposedRate)
            : undefined,
          agreedRate:
            row.finalPrice !== null &&
            row.finalPrice !== undefined &&
            Number.isFinite(Number(row.finalPrice))
            ? Number(row.finalPrice)
            : undefined,
          estimate: safeJsonParse(row.estimateJson, undefined),
          statusHistory: Array.isArray(statusHistory)
            ? statusHistory.map((item) => ({
                status: item.status,
                timestamp: item.timestamp,
                note: item.note
                  ? redactSensitiveIdentifiers(String(item.note))
                  : undefined,
              }))
            : [],
          assignments,
          matchingCandidates: safeJsonParse(row.matchingCandidatesJson, undefined),
          review: reviewRow
            ? {
                id: reviewRow.$id,
                requestId: reviewRow.requestId,
                customerId: reviewRow.customerId,
                customerName: reviewRow.customerName,
                technicianId: reviewRow.technicianId,
                technicianName: reviewRow.technicianName,
                categoryId: reviewRow.serviceCategory,
                problemName: reviewRow.problemName,
                rating: reviewRow.rating,
                comment: reviewRow.review || '',
                tags: reviewRow.tags || undefined,
                createdAt:
                  reviewRow.createdAt || reviewRow.$createdAt || new Date().toISOString(),
              }
            : undefined,
          createdAt: row.createdAt || row.$createdAt || new Date().toISOString(),
          updatedAt: row.updatedAt || row.$updatedAt || new Date().toISOString(),
          assignmentsLimited: assignmentsPage.total > assignmentsPage.rows.length,
        },
      });
    }

    if (action === 'admin_cancel_booking' || action === 'admin_reassign_booking') {
      if (callerProfile.role !== 'admin') {
        return res.json({ ok: false, error: 'Administrator privileges required.' }, 403);
      }
      const requestId = boundedText(payload.requestId, 36);
      const reason = validateAdminBookingReason(payload.reason);
      if (
        !requestId ||
        typeof payload.requestId !== 'string' ||
        payload.requestId.trim() !== requestId
      ) {
        return res.json({ ok: false, error: 'Booking reference is required.' }, 400);
      }
      if (!reason) {
        return res.json({
          ok: false,
          error: 'Enter an administrative reason of 5 to 240 characters.',
        }, 400);
      }

      const requestRow = await tablesDB.getRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
      });
      const actionType =
        action === 'admin_cancel_booking' ? 'cancel_booking' : 'reassign_booking';
      const nextStatus = resolveAdminBookingTransition(actionType, requestRow.status);
      if (!nextStatus) {
        return res.json({
          ok: false,
          error:
            actionType === 'cancel_booking'
              ? `Cannot cancel a booking that is already ${requestRow.status}.`
              : 'Only searching or assigned bookings can be offered to another technician.',
        }, 409);
      }

      const allAssignments = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.jobAssignments,
        queries: [Query.equal('requestId', requestId), Query.limit(100)],
      });
      if (allAssignments.total > allAssignments.rows.length) {
        return res.json({
          ok: false,
          error: 'The booking has too many assignment records to update safely.',
        }, 409);
      }

      const now = new Date().toISOString();
      const statusHistory = safeJsonParse(requestRow.statusHistory, []);
      const actionId = makeCompactId('ACT');
      const actionOperation = {
        action: 'create',
        databaseId,
        tableId: TABLES.adminActions,
        rowId: actionId,
        data: {
          adminId: callerId,
          actionType,
          targetName: `Booking ${requestId}`,
          targetRecordId: requestId,
          summary:
            actionType === 'cancel_booking'
              ? `Cancelled booking ${requestId}; reason recorded`
              : `Reopened booking ${requestId} for a new technician offer; reason recorded`,
          reversible: false,
          actionData: JSON.stringify({
            reason,
            previousStatus: requestRow.status,
            nextStatus,
            ...(actionType === 'reassign_booking'
              ? { requestedTechnicianId: boundedText(payload.technicianId, 36) }
              : {}),
          }),
          undone: false,
          undoneAt: null,
          createdAt: now,
        },
        permissions: [
          Permission.read(Role.label('admin')),
          Permission.update(Role.label('admin')),
        ],
      };

      if (actionType === 'cancel_booking') {
        const technicianIds = new Set(
          [
            requestRow.technicianId,
            ...allAssignments.rows
              .filter((assignment) =>
                ['offered', 'rate_offered', 'accepted'].includes(assignment.offerStatus)
              )
              .map((assignment) => assignment.technicianId),
          ].filter(Boolean)
        );
        statusHistory.push({
          status: 'cancelled',
          timestamp: now,
          note: 'Cancelled by an administrator before work started',
        });
        const operations = [
          {
            action: 'update',
            databaseId,
            tableId: TABLES.serviceRequests,
            rowId: requestId,
            data: {
              status: 'cancelled',
              statusHistory: JSON.stringify(statusHistory),
              updatedAt: now,
            },
          },
          actionOperation,
        ];
        for (const assignment of allAssignments.rows) {
          if (!['offered', 'rate_offered', 'accepted'].includes(assignment.offerStatus)) {
            continue;
          }
          operations.push({
            action: 'update',
            databaseId,
            tableId: TABLES.jobAssignments,
            rowId: assignment.$id,
            data: {
              offerStatus: 'rejected',
              rejectionReason: 'Booking cancelled by an administrator',
              updatedAt: now,
            },
          });
        }
        await runTransaction(tablesDB, operations);
        await Promise.all([
          dispatchNotification(tablesDB, databaseId, {
            userId: requestRow.customerId,
            targetRole: 'customer',
            title: 'Booking Cancelled',
            message: `An administrator cancelled booking ${requestId}.`,
            type: 'warning',
            category: 'booking',
            eventType: 'booking_cancelled',
            requestId,
            actionRoute: 'booking_details',
          }),
          ...Array.from(technicianIds).map((technicianId) =>
            dispatchNotification(tablesDB, databaseId, {
              userId: technicianId,
              targetRole: 'technician',
              title: 'Booking Cancelled',
              message: `Booking ${requestId} was cancelled by an administrator.`,
              type: 'warning',
              category: 'booking',
              eventType: 'booking_cancelled',
              requestId,
              actionRoute: 'tech_offers',
            })
          ),
        ]);
        return res.json({ ok: true, status: 'cancelled' });
      }

      const technicianId = boundedText(payload.technicianId, 36);
      if (
        !technicianId ||
        typeof payload.technicianId !== 'string' ||
        payload.technicianId.trim() !== technicianId ||
        technicianId === requestRow.technicianId
      ) {
        return res.json({ ok: false, error: 'Choose a different technician.' }, 400);
      }
      const [technicianPage, profilePage] = await Promise.all([
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', technicianId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('userId', technicianId), Query.limit(1)],
        }),
      ]);
      const technician = technicianPage.rows[0];
      const technicianProfile = profilePage.rows[0];
      if (!technician || !technicianProfile) {
        return res.json({ ok: false, error: 'Technician profile not found.' }, 404);
      }
      const technicianAuth = await users.get({ userId: technicianId });
      if (
        !isTechnicianEligibleForAdminReassignment(
          technician,
          technicianProfile,
          technicianAuth.labels
        )
      ) {
        return res.json({
          ok: false,
          error: 'Only active, verified and online technicians can receive a new offer.',
        }, 409);
      }

      const assignmentId = makeCompactId('ASN');
      const activeTechnicianIds = new Set(
        allAssignments.rows
          .filter(
            (assignment) =>
              assignment.technicianId !== technicianId &&
              ['offered', 'rate_offered', 'accepted'].includes(assignment.offerStatus)
          )
          .map((assignment) => assignment.technicianId)
      );
      statusHistory.push({
        status: 'searching',
        timestamp: now,
        note: 'An administrator requested a new technician offer; customer approval remains required',
      });
      const offeredTechnicianIds = [
        ...new Set([...(requestRow.offeredTechnicianIds || []), technicianId]),
      ];
      const rejectedTechnicianIds = (requestRow.rejectedTechnicianIds || []).filter(
        (id) => id !== technicianId
      );
      const operations = [
        {
          action: 'update',
          databaseId,
          tableId: TABLES.serviceRequests,
          rowId: requestId,
          data: {
            status: nextStatus,
            technicianId: null,
            assignedTechnicianName: null,
            finalPrice: null,
            estimatedPrice: null,
            estimateJson: null,
            offeredTechnicianIds,
            rejectedTechnicianIds,
            statusHistory: JSON.stringify(statusHistory),
            updatedAt: now,
          },
          permissions: buildRequestPermissions(requestRow.customerId, [technicianId]),
        },
        actionOperation,
      ];
      for (const assignment of allAssignments.rows) {
        if (['offered', 'rate_offered', 'accepted'].includes(assignment.offerStatus)) {
          operations.push({
            action: 'update',
            databaseId,
            tableId: TABLES.jobAssignments,
            rowId: assignment.$id,
            data: {
              offerStatus: 'rejected',
              rejectionReason:
                assignment.technicianId === technicianId
                  ? 'Previous offer closed before creating a new administrator offer'
                  : 'Offer withdrawn during administrator reassignment',
              updatedAt: now,
            },
            permissions: [
              Permission.read(Role.user(requestRow.customerId)),
              Permission.read(Role.label('admin')),
            ],
          });
        }
      }
      operations.push({
        action: 'create',
        databaseId,
        tableId: TABLES.jobAssignments,
        rowId: assignmentId,
        data: {
          requestId,
          technicianId,
          technicianName: technicianProfile.fullName,
          matchingScore: 0,
          offerStatus: 'offered',
          proposedPrice: null,
          offerNote: null,
          counterOffer: null,
          customerCounterNote: null,
          responseStatus: null,
          negotiationHistoryJson: '[]',
          rejectionReason: null,
          createdAt: now,
          updatedAt: now,
        },
        permissions: buildAssignmentPermissions(requestRow.customerId, technicianId),
      });
      await runTransaction(tablesDB, operations);
      await Promise.all([
        dispatchNotification(tablesDB, databaseId, {
          userId: requestRow.customerId,
          targetRole: 'customer',
          title: 'Technician Offer Updated',
          message: `A new technician offer is available for booking ${requestId}. Your approval is still required.`,
          type: 'info',
          category: 'booking',
          eventType: 'technician_offer_updated',
          requestId,
          actionRoute: 'booking_details',
        }),
        dispatchNotification(tablesDB, databaseId, {
          userId: technicianId,
          targetRole: 'technician',
          title: 'New Service Offer',
          message: `Booking ${requestId} is available for your quotation.`,
          type: 'info',
          category: 'booking',
          eventType: 'new_job_offer',
          requestId,
          assignmentId,
          actionRoute: 'tech_offers',
        }),
        ...Array.from(activeTechnicianIds).map((previousTechnicianId) =>
          dispatchNotification(tablesDB, databaseId, {
            userId: previousTechnicianId,
            targetRole: 'technician',
            title: 'Service Offer Withdrawn',
            message: `Your offer for booking ${requestId} was withdrawn by an administrator.`,
            type: 'warning',
            category: 'booking',
            eventType: 'job_offer_withdrawn',
            requestId,
            actionRoute: 'tech_offers',
          })
        ),
      ]);
      return res.json({
        ok: true,
        status: 'searching',
        assignmentId,
        customerApprovalRequired: true,
      });
    }

    if (action === 'admin_list_technicians') {
      if (callerProfile.role !== 'admin') {
        return res.json({ ok: false, error: 'Administrator privileges required.' }, 403);
      }

      const requestedLimit = Number(payload.limit ?? 25);
      const verificationFilter = String(payload.verificationStatus || 'all');
      const accountFilter = String(payload.accountStatus || 'all');
      const search = boundedText(payload.query, 100).toLowerCase();
      const cursor =
        payload.cursor === undefined || payload.cursor === null
          ? null
          : boundedText(payload.cursor, 36);
      if (
        !Number.isSafeInteger(requestedLimit) ||
        requestedLimit < 1 ||
        requestedLimit > 50 ||
        !['all', 'pending', 'verified', 'rejected'].includes(verificationFilter) ||
        !['all', 'active', 'suspended'].includes(accountFilter) ||
        (payload.cursor !== undefined &&
          payload.cursor !== null &&
          (!cursor || String(payload.cursor).trim() !== cursor))
      ) {
        return res.json({ ok: false, error: 'Invalid technician list filters or pagination.' }, 400);
      }

      const technicians = [];
      let scanned = 0;
      let scanCursor = cursor;
      let nextCursor = cursor;
      let hasMore = false;
      let exhausted = false;

      while (!exhausted && scanned < 500) {
        const batchLimit = Math.min(100, 500 - scanned);
        const queries = [
          Query.orderDesc('$createdAt'),
          Query.limit(batchLimit),
        ];
        if (scanCursor) queries.push(Query.cursorAfter(scanCursor));

        const techPage = await tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries,
        });
        if (techPage.rows.length === 0) {
          exhausted = true;
          break;
        }

        const profilesRes = await tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [
            Query.equal('userId', techPage.rows.map((row) => row.userId)),
            Query.limit(techPage.rows.length),
          ],
        });
        const profilesByUserId = new Map(
          profilesRes.rows.map((profile) => [profile.userId, profile])
        );

        for (const techRow of techPage.rows) {
          const cursorBeforeRow = scanCursor;
          scanCursor = techRow.$id;
          scanned += 1;
          const profile = profilesByUserId.get(techRow.userId);
          if (!profile || profile.role !== 'technician') continue;

          const legacySuspended = techRow.verificationStatus === 'suspended';
          const verificationStatus = legacySuspended
            ? 'verified'
            : ['pending', 'verified', 'rejected'].includes(techRow.verificationStatus)
              ? techRow.verificationStatus
              : 'pending';
          const accountStatus =
            profile.accountStatus === 'suspended' || legacySuspended
              ? 'suspended'
              : 'active';
          if (
            (verificationFilter !== 'all' && verificationStatus !== verificationFilter) ||
            (accountFilter !== 'all' && accountStatus !== accountFilter)
          ) {
            continue;
          }

          const searchableValues = [
            profile.userId,
            profile.fullName,
            profile.email,
            profile.phone,
            profile.area,
            techRow.cnic,
            ...(Array.isArray(techRow.skills) ? techRow.skills : []),
            ...(Array.isArray(techRow.serviceCategories) ? techRow.serviceCategories : []),
          ];
          if (
            search &&
            !searchableValues.some((value) =>
              String(value || '').toLowerCase().includes(search)
            )
          ) {
            continue;
          }

          if (technicians.length >= requestedLimit) {
            hasMore = true;
            nextCursor = cursorBeforeRow;
            exhausted = true;
            break;
          }

          technicians.push({
            id: profile.userId,
            role: 'technician',
            fullName: profile.fullName || techRow.fullName || '',
            email: profile.email || '',
            phone: profile.phone || techRow.phone || '',
            area: profile.area || techRow.serviceAreas?.[0] || '',
            profilePicture: profile.avatarUrl || undefined,
            createdAt: profile.createdAt || profile.$createdAt || techRow.createdAt || '',
            accountStatus,
            cnicNumber: techRow.cnic || '',
            cnicImage: techRow.cnicImageUrl || undefined,
            verificationSubmittedAt: techRow.verificationSubmittedAt || undefined,
            categories: Array.isArray(techRow.serviceCategories)
              ? techRow.serviceCategories
              : ['electrical'],
            skills: Array.isArray(techRow.skills) ? techRow.skills : [],
            experienceYears: Number(techRow.experienceYears) || 0,
            hourlyRate: Number(techRow.hourlyRate) || 1200,
            availability: techRow.availability || 'offline',
            verificationStatus,
            reliabilityScore: Number(techRow.reliabilityScore) || 85,
            completedJobsCount: Number(techRow.completedJobsCount) || 0,
            rating: Number(techRow.rating) || 0,
            reviewCount: Number(techRow.reviewCount) || 0,
            bio: techRow.bio || '',
          });
          nextCursor = scanCursor;
        }

        if (exhausted) break;
        if (techPage.rows.length < batchLimit) {
          exhausted = true;
        } else if (scanned >= 500) {
          hasMore = true;
          nextCursor = scanCursor;
        }
      }

      return res.json({
        ok: true,
        technicians,
        hasMore,
        nextCursor: hasMore ? nextCursor : null,
        scanned,
      });
    }

    // 3. Workspace snapshot helper for authenticated users (respects strict RBAC)
    if (action === 'get_workspace_directory') {
      const isAdmin = callerProfile.role === 'admin';
      if (isAdmin) {
        const [profilesRes, techRes] = await Promise.all([
          tablesDB.listRows({ databaseId, tableId: TABLES.profiles, queries: [Query.limit(500)] }),
          tablesDB.listRows({ databaseId, tableId: TABLES.technicianProfiles, queries: [Query.limit(500)] }),
        ]);
        return res.json({
          ok: true,
          profiles: profilesRes.rows,
          technicianProfiles: techRes.rows,
        });
      }

      // Non-admins receive: self profile + sanitized verified technicians + counterparty names/avatars on their requests
      const [verifiedTechs, techProfiles, reqAsCust, reqAsTech] = await Promise.all([
        listVerifiedTechnicianRows(tablesDB, users, databaseId),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('role', 'technician'), Query.limit(200)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.serviceRequests,
          queries: [Query.equal('customerId', callerId), Query.limit(200)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.serviceRequests,
          queries: [Query.equal('technicianId', callerId), Query.limit(200)],
        }),
      ]);

      const neededUserIds = new Set([callerId]);
      const assignedStatuses = new Set([
        'assigned',
        'travelling',
        'arrived',
        'estimate_submitted',
        'estimate_approved',
        'in_progress',
        'completed',
      ]);
      const contactUserIds = new Set();
      for (const r of [...reqAsCust.rows, ...reqAsTech.rows]) {
        if (r.customerId) neededUserIds.add(r.customerId);
        if (r.technicianId) neededUserIds.add(r.technicianId);
        if (assignedStatuses.has(r.status)) {
          if (r.customerId === callerId && r.technicianId) contactUserIds.add(r.technicianId);
          if (r.technicianId === callerId && r.customerId) contactUserIds.add(r.customerId);
        }
      }

      const techProfMap = new Map(techProfiles.rows.map((p) => [p.userId, p]));
      const profilesOut = new Map([[callerProfile.userId, callerProfile]]);

      for (const t of verifiedTechs) {
        const p = techProfMap.get(t.userId);
        if (p) {
          profilesOut.set(
            p.userId,
            publicTechnicianDirectoryProfile(
              p,
              t,
              contactUserIds.has(p.userId),
              t.availability === 'online'
            )
          );
        }
      }

      for (const uid of neededUserIds) {
        if (profilesOut.has(uid)) continue;
        const p = await getCallerProfile(tablesDB, databaseId, uid);
        if (p) {
          profilesOut.set(p.userId, {
            $id: p.$id,
            userId: p.userId,
            fullName: p.fullName,
            email: contactUserIds.has(uid) ? p.email : '',
            phone: contactUserIds.has(uid) ? p.phone : '',
            avatarUrl: p.avatarUrl,
            role: p.role,
            area: p.area,
            createdAt: p.createdAt,
          });
        }
      }

      let ownTechProfile = null;
      if (callerProfile.role === 'technician') {
        const ownTechRes = await tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        });
        ownTechProfile = ownTechRes.rows[0] || null;
      }

      const sanitizedTechs = verifiedTechs.map((t) =>
        t.userId === callerId ? t : stripSensitiveTechFields(t)
      );
      if (ownTechProfile && !sanitizedTechs.some((t) => t.userId === callerId)) {
        sanitizedTechs.push(ownTechProfile);
      }

      return res.json({
        ok: true,
        profiles: Array.from(profilesOut.values()),
        technicianProfiles: sanitizedTechs,
      });
    }

    // 4. Create Service Request + Dispatched Job Assignments in a single TablesDB Transaction
    if (action === 'create_service_request') {
      if (callerProfile.role !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }

      const openCheck = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.serviceRequests,
        queries: [
          Query.equal('customerId', callerId),
          Query.equal('problemId', String(payload.problemId || '')),
          Query.limit(20),
        ],
      });
      const dup = openCheck.rows.find((r) => r.status !== 'completed' && r.status !== 'cancelled');
      if (dup) {
        return res.json(
          {
            ok: false,
            error: `You already have an active ${dup.problemName} request (${dup.$id}). Open it in Requests to track progress.`,
          },
          409
        );
      }

      const requestId = makeCompactId('REQ');
      const requestedTechIds = Array.isArray(payload.offeredTechnicianIds)
        ? [...new Set(payload.offeredTechnicianIds.map((id) => String(id)).filter(Boolean))].slice(0, 5)
        : [];
      const requestedTechProfilesRes = requestedTechIds.length
        ? await tablesDB.listRows({
            databaseId,
            tableId: TABLES.technicianProfiles,
            queries: [Query.equal('userId', requestedTechIds), Query.limit(requestedTechIds.length)],
          })
        : { rows: [] };
      const requestedProfilesRes = requestedTechIds.length
        ? await tablesDB.listRows({
            databaseId,
            tableId: TABLES.profiles,
            queries: [Query.equal('userId', requestedTechIds), Query.limit(requestedTechIds.length)],
          })
        : { rows: [] };
      const profileById = new Map(
        requestedProfilesRes.rows.map((profile) => [profile.userId, profile])
      );
      const verifiedTechById = new Map(
        requestedTechProfilesRes.rows.map((row) => [row.userId, row])
      );
      const offeredTechIds = [];
      for (const technicianId of requestedTechIds) {
        const technicianRow = verifiedTechById.get(technicianId);
        if (!technicianRow || technicianRow.verificationStatus !== 'verified') continue;
        const technicianUser = await users.get({ userId: technicianId });
        if (
          technicianUser.status !== false &&
          isTechnicianEligibleForAssignment(
            technicianRow,
            profileById.get(technicianId),
            technicianUser.labels
          )
        ) {
          offeredTechIds.push(technicianId);
        }
      }
      const reqPermissions = buildRequestPermissions(callerId, offeredTechIds);
      const now = new Date().toISOString();

      const requestData = {
        customerId: callerId,
        customerName: callerProfile.fullName,
        technicianId: null,
        assignedTechnicianName: null,
        serviceCategory: payload.categoryId,
        problemId: payload.problemId,
        problemName: payload.problemName,
        description: String(payload.description || '').trim(),
        images: Array.isArray(payload.problemPhotos) ? payload.problemPhotos.slice(0, 4) : [],
        serviceAddress: String(payload.addressLine || callerProfile.addressLine || ''),
        area: String(payload.area || callerProfile.area || '').trim(),
        addressLabel: payload.addressLabel || null,
        locationInstructions: payload.locationInstructions || null,
        latitude: payload.location?.lat ?? null,
        longitude: payload.location?.lng ?? null,
        locationJson: payload.location ? JSON.stringify(payload.location) : null,
        mapsGroundingJson: payload.mapsGrounding ? JSON.stringify(payload.mapsGrounding) : null,
        urgency: payload.urgency || 'normal',
        preferredDate: payload.preferredSchedule?.date || null,
        preferredTime: payload.preferredSchedule?.timeSlot || null,
        preferredScheduleJson: payload.preferredSchedule ? JSON.stringify(payload.preferredSchedule) : null,
        matchingMode: payload.matchingMode || (payload.preferredTechnicianId ? 'preferred' : 'broadcast'),
        preferredTechnicianId: payload.preferredTechnicianId || null,
        customerProposedRate: payload.customerProposedRate ?? null,
        estimatedPrice: null,
        finalPrice: null,
        estimateJson: null,
        offeredTechnicianIds: offeredTechIds,
        rejectedTechnicianIds: [],
        matchingCandidatesJson: JSON.stringify(payload.matchingCandidates || []),
        matchedBy: payload.matchedBy || 'local_fallback',
        status: 'searching',
        statusHistory: JSON.stringify(payload.statusHistory || []),
        createdAt: now,
        updatedAt: now,
      };

      const ops = [
        {
          action: 'create',
          databaseId,
          tableId: TABLES.serviceRequests,
          rowId: requestId,
          data: requestData,
          permissions: reqPermissions,
        },
      ];

      const offers = Array.isArray(payload.offersToDispatch)
        ? payload.offersToDispatch
            .filter((candidate) => offeredTechIds.includes(String(candidate.technicianId)))
            .slice(0, 5)
            .map((candidate) => {
              const technicianId = String(candidate.technicianId);
              const technician = verifiedTechById.get(technicianId);
              return {
                ...candidate,
                technicianId,
                technicianName: technician.fullName,
                totalScore: Math.max(0, Math.min(100, Math.round(Number(candidate.totalScore) || 0))),
                distanceKm: Number.isFinite(Number(candidate.distanceKm))
                  ? Math.max(0, Number(candidate.distanceKm))
                  : null,
              };
            })
        : [];
      const createdAssignments = [];
      for (let i = 0; i < offers.length; i += 1) {
        const cand = offers[i];
        const asnId = makeCompactId('ASN');
        const asnData = {
          requestId,
          technicianId: cand.technicianId,
          technicianName: cand.technicianName,
          matchingScore: Math.round(Number(cand.totalScore) || 0),
          offerStatus: 'offered',
          proposedPrice: null,
          offerNote: null,
          counterOffer: null,
          customerCounterNote: null,
          responseStatus: null,
          negotiationHistoryJson: '[]',
          rejectionReason: null,
          createdAt: now,
          updatedAt: now,
        };
        createdAssignments.push({ $id: asnId, ...asnData, distanceKm: cand.distanceKm });
        ops.push({
          action: 'create',
          databaseId,
          tableId: TABLES.jobAssignments,
          rowId: asnId,
          data: asnData,
          permissions: buildAssignmentPermissions(callerId, cand.technicianId),
        });
      }

      await runTransaction(tablesDB, ops);

      await Promise.all([
        dispatchNotification(tablesDB, databaseId, {
          userId: callerId,
          targetRole: 'customer',
          title: 'Booking Request Submitted',
          message:
            offers.length > 0
              ? `Your ${payload.problemName} booking (${requestId}) was sent to ${offers.length} nearby verified specialist${offers.length > 1 ? 's' : ''}.`
              : `Your ${payload.problemName} booking (${requestId}) is queued and awaiting an available verified technician.`,
          type: 'success',
          category: 'booking',
          eventType: 'booking_submitted',
          requestId,
          actionRoute: 'technician_quotations',
          dedupeKey: `booking-submitted:${requestId}`,
        }),
        ...createdAssignments.map((asn) => {
          const isPreferred = payload.preferredTechnicianId === asn.technicianId;
          return dispatchNotification(tablesDB, databaseId, {
            userId: asn.technicianId,
            targetRole: 'technician',
            title: isPreferred
              ? 'New Booking Assignment Request'
              : payload.urgency === 'urgent'
                ? 'Urgent Nearby Service Request'
                : 'New Nearby Service Request',
            message: `${payload.problemName} in ${requestData.area} (${requestId}) — ${asn.matchingScore}% compatibility match.`,
            type: 'info',
            category: 'booking',
            eventType: isPreferred ? 'new_booking_assignment' : 'nearby_service_request',
            requestId,
            assignmentId: asn.$id,
            actionRoute: 'tech_offers',
            dedupeKey: `tech-offer:${requestId}:${asn.technicianId}`,
          });
        }),
        notifyAllAdmins(tablesDB, users, databaseId, () => ({
          title: `New Booking (${requestId})`,
          message: `${callerProfile.fullName} requested ${payload.problemName} in ${requestData.area}.`,
          type: 'info',
          category: 'booking',
          eventType: 'admin_new_booking',
          requestId,
          actionRoute: 'admin_requests',
          dedupeKey: `adm-booking:${requestId}`,
        })),
      ]);

      return res.json({ ok: true, request: { $id: requestId, ...requestData } });
    }

    // 5. Technician submits or updates PKR rate offer
    if (action === 'submit_rate_offer') {
      if (callerProfile.role !== 'technician') {
        return res.json({ ok: false, error: 'Technician account required.' }, 403);
      }
      const { assignmentId, offeredRate, note } = payload;
      const roundedRate = Math.round(Number(offeredRate));
      if (!Number.isFinite(roundedRate) || roundedRate < 500) {
        return res.json({ ok: false, error: 'Please enter a valid rate offer of at least Rs. 500.' }, 400);
      }

      const [asnRow, techRes, accountRes] = await Promise.all([
        tablesDB.getRow({ databaseId, tableId: TABLES.jobAssignments, rowId: assignmentId }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        }),
      ]);
      const techRow = techRes.rows[0];
      const accountProfile = accountRes.rows[0];
      if (
        !techRow ||
        !isTechnicianEligibleForAssignment(techRow, accountProfile, callerAuthUser.labels)
      ) {
        return res.json({ ok: false, error: 'Only active, verified technicians can send rate offers.' }, 403);
      }
      if (asnRow.technicianId !== callerId) {
        return res.json({ ok: false, error: 'You do not own this assignment.' }, 403);
      }
      const reqRow = await tablesDB.getRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: asnRow.requestId,
      });
      if (reqRow.status !== 'searching' || reqRow.technicianId) {
        return res.json({ ok: false, error: 'This service request has already been assigned or closed.' }, 409);
      }
      if (!['offered', 'rate_offered'].includes(asnRow.offerStatus)) {
        return res.json({ ok: false, error: 'This quotation is no longer open.' }, 409);
      }

      const now = new Date().toISOString();
      const isRevision = asnRow.offerStatus === 'rate_offered';
      const history = safeJsonParse(asnRow.negotiationHistoryJson, []);
      history.push({ sender: 'technician', rate: roundedRate, note: note?.trim() || undefined, timestamp: now });
      const reqHistory = safeJsonParse(reqRow.statusHistory, []);
      reqHistory.push({
        status: 'searching',
        timestamp: now,
        note: `${callerProfile.fullName} ${isRevision ? 'updated' : 'submitted'} a rate offer of Rs. ${roundedRate.toLocaleString('en-PK')}`,
      });

      const updatedAsn = await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.jobAssignments,
        rowId: assignmentId,
        data: {
          offerStatus: 'rate_offered',
          proposedPrice: roundedRate,
          offerNote: note?.trim() || asnRow.offerNote || null,
          responseStatus: 'pending_customer',
          negotiationHistoryJson: JSON.stringify(history),
          updatedAt: now,
        },
      });
      await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: reqRow.$id,
        data: { statusHistory: JSON.stringify(reqHistory), updatedAt: now },
      });

      const isTechCounter = asnRow.responseStatus === 'customer_countered' || isRevision;
      await dispatchNotification(tablesDB, databaseId, {
        userId: reqRow.customerId,
        targetRole: 'customer',
        title: isTechCounter ? 'Technician Submitted a Counter-Offer' : 'Technician Sent a Quotation',
        message: `${callerProfile.fullName} ${isTechCounter ? 'counter-offered' : 'quoted'} Rs. ${roundedRate.toLocaleString('en-PK')} for ${reqRow.problemName} (${reqRow.$id}).`,
        type: 'info',
        category: 'quotation',
        eventType: isTechCounter ? 'technician_counter_offer' : 'quotation_received',
        requestId: reqRow.$id,
        assignmentId,
        actionRoute: 'technician_quotations',
      });

      return res.json({ ok: true, assignment: updatedAsn });
    }

    // 6. Customer counter-offers rate
    if (action === 'counter_offer_rate') {
      if (callerRole !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }
      const { requestId, assignmentId, counterRate, note } = payload;
      const roundedRate = Math.round(Number(counterRate));
      if (!Number.isFinite(roundedRate) || roundedRate <= 0) {
        return res.json({ ok: false, error: 'Counter-offer amount must be greater than Rs. 0.' }, 400);
      }
      const [reqRow, asnRow] = await Promise.all([
        tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId }),
        tablesDB.getRow({ databaseId, tableId: TABLES.jobAssignments, rowId: assignmentId }),
      ]);
      if (reqRow.customerId !== callerId || asnRow.requestId !== requestId) {
        return res.json({ ok: false, error: 'Service request or quotation not found.' }, 403);
      }
      if (reqRow.status !== 'searching' || reqRow.technicianId) {
        return res.json({ ok: false, error: 'Negotiation is only available before confirmation.' }, 409);
      }
      if (!['offered', 'rate_offered'].includes(asnRow.offerStatus)) {
        return res.json({ ok: false, error: 'This quotation is no longer open.' }, 409);
      }

      const now = new Date().toISOString();
      const history = safeJsonParse(asnRow.negotiationHistoryJson, []);
      history.push({ sender: 'customer', rate: roundedRate, note: note?.trim() || undefined, timestamp: now });
      const reqHistory = safeJsonParse(reqRow.statusHistory, []);
      reqHistory.push({
        status: 'searching',
        timestamp: now,
        note: `${reqRow.customerName} proposed Rs. ${roundedRate.toLocaleString('en-PK')} to ${asnRow.technicianName}`,
      });

      const updatedAsn = await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.jobAssignments,
        rowId: assignmentId,
        data: {
          counterOffer: roundedRate,
          customerCounterNote: note?.trim() || null,
          responseStatus: 'customer_countered',
          negotiationHistoryJson: JSON.stringify(history),
          updatedAt: now,
        },
      });
      await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
        data: { statusHistory: JSON.stringify(reqHistory), updatedAt: now },
      });

      await dispatchNotification(tablesDB, databaseId, {
        userId: asnRow.technicianId,
        targetRole: 'technician',
        title: 'Customer Submitted a Counter-Offer',
        message: `${reqRow.customerName} proposed Rs. ${roundedRate.toLocaleString('en-PK')} for ${reqRow.problemName} (${reqRow.$id}).`,
        type: 'info',
        category: 'quotation',
        eventType: 'customer_counter_offer',
        requestId,
        assignmentId,
        actionRoute: 'tech_offers',
      });

      return res.json({ ok: true, assignment: updatedAsn });
    }

    // 7. Customer selects winning technician offer (atomic transaction)
    if (action === 'select_technician_offer') {
      if (callerRole !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }
      const { requestId, assignmentId } = payload;
      const [reqRow, chosenAsn, allAsns] = await Promise.all([
        tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId }),
        tablesDB.getRow({ databaseId, tableId: TABLES.jobAssignments, rowId: assignmentId }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.jobAssignments,
          queries: [Query.equal('requestId', requestId), Query.limit(50)],
        }),
      ]);

      if (reqRow.customerId !== callerId || chosenAsn.requestId !== requestId) {
        return res.json({ ok: false, error: 'Unauthorized or mismatched quotation.' }, 403);
      }
      if (reqRow.status !== 'searching' || reqRow.technicianId) {
        return res.json({ ok: false, error: 'This request already has an assigned technician.' }, 409);
      }
      if (!['offered', 'rate_offered'].includes(chosenAsn.offerStatus)) {
        return res.json({ ok: false, error: 'This quotation is no longer open.' }, 409);
      }
      const chosenTech = await users.get({ userId: chosenAsn.technicianId });
      const [chosenTechProfileRes, chosenAccountProfileRes] = await Promise.all([
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', chosenAsn.technicianId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('userId', chosenAsn.technicianId), Query.limit(1)],
        }),
      ]);
      if (
        chosenTech.status === false ||
        !isTechnicianEligibleForAssignment(
          chosenTechProfileRes.rows[0],
          chosenAccountProfileRes.rows[0],
          chosenTech.labels
        )
      ) {
        return res.json({ ok: false, error: 'This technician is not currently active and verified for assignments.' }, 403);
      }

      const now = new Date().toISOString();
      const agreedRate = chosenAsn.proposedPrice || chosenAsn.counterOffer || reqRow.customerProposedRate || 1200;
      const reqHistory = safeJsonParse(reqRow.statusHistory, []);
      reqHistory.push({
        status: 'assigned',
        timestamp: now,
        note: `Customer confirmed ${chosenAsn.technicianName} at Rs. ${Number(agreedRate).toLocaleString('en-PK')}`,
      });

      const ops = [
        {
          action: 'update',
          databaseId,
          tableId: TABLES.serviceRequests,
          rowId: requestId,
          data: {
            status: 'assigned',
            technicianId: chosenAsn.technicianId,
            assignedTechnicianName: chosenAsn.technicianName,
            finalPrice: agreedRate,
            statusHistory: JSON.stringify(reqHistory),
            updatedAt: now,
          },
          permissions: buildRequestPermissions(reqRow.customerId, [chosenAsn.technicianId]),
        },
        {
          action: 'update',
          databaseId,
          tableId: TABLES.jobAssignments,
          rowId: assignmentId,
          data: {
            offerStatus: 'accepted',
            responseStatus: 'agreed',
            updatedAt: now,
          },
        },
      ];

      const otherTechIds = [];
      for (const a of allAsns.rows) {
        if (a.$id === assignmentId) continue;
        if (a.offerStatus === 'offered' || a.offerStatus === 'rate_offered') {
          otherTechIds.push(a.technicianId);
          ops.push({
            action: 'update',
            databaseId,
            tableId: TABLES.jobAssignments,
            rowId: a.$id,
            data: {
              offerStatus: 'rejected',
              rejectionReason: 'Customer selected another specialist offer',
              updatedAt: now,
            },
          });
        }
      }

      await runTransaction(tablesDB, ops);

      await Promise.all([
        dispatchNotification(tablesDB, databaseId, {
          userId: chosenAsn.technicianId,
          targetRole: 'technician',
          title: 'Customer Accepted Your Quotation',
          message: `${reqRow.customerName} confirmed your Rs. ${Number(agreedRate).toLocaleString('en-PK')} offer for ${reqRow.problemName} (${requestId}).`,
          type: 'success',
          category: 'booking',
          eventType: 'customer_accepted_quotation',
          requestId,
          assignmentId,
          actionRoute: 'tech_active_job',
          dedupeKey: `offer-won:${requestId}:${chosenAsn.technicianId}`,
        }),
        dispatchNotification(tablesDB, databaseId, {
          userId: reqRow.customerId,
          targetRole: 'customer',
          title: 'Technician Booking Confirmed',
          message: `${chosenAsn.technicianName} is assigned for ${reqRow.problemName} (${requestId}) at Rs. ${Number(agreedRate).toLocaleString('en-PK')}.`,
          type: 'success',
          category: 'booking',
          eventType: 'booking_confirmed',
          requestId,
          assignmentId,
          actionRoute: 'booking_confirmation',
          dedupeKey: `cust-confirmed:${requestId}`,
        }),
        ...otherTechIds.map((tid) =>
          dispatchNotification(tablesDB, databaseId, {
            userId: tid,
            targetRole: 'technician',
            title: 'Booking Filled',
            message: `${reqRow.problemName} (${requestId}) was assigned to another technician.`,
            type: 'info',
            category: 'booking',
            eventType: 'booking_status_changed',
            requestId,
            actionRoute: 'tech_offers',
            dedupeKey: `offer-closed:${requestId}:${tid}`,
          })
        ),
      ]);

      return res.json({ ok: true });
    }

    // 8. Technician accepts/rejects job offer
    if (action === 'respond_to_job_offer') {
      if (callerProfile.role !== 'technician') {
        return res.json({ ok: false, error: 'Technician account required.' }, 403);
      }
      const { assignmentId, decision, rejectionReason } = payload;
      const asnRow = await tablesDB.getRow({
        databaseId,
        tableId: TABLES.jobAssignments,
        rowId: assignmentId,
      });
      if (asnRow.technicianId !== callerId) {
        return res.json({ ok: false, error: 'You are not authorized for this offer.' }, 403);
      }
      const [reqRow, techRes, accountRes, allAsns] = await Promise.all([
        tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: asnRow.requestId }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.jobAssignments,
          queries: [Query.equal('requestId', asnRow.requestId), Query.limit(50)],
        }),
      ]);
      const techRow = techRes.rows[0];
      const accountProfile = accountRes.rows[0];
      if (
        !techRow ||
        !isTechnicianEligibleForAssignment(techRow, accountProfile, callerAuthUser.labels)
      ) {
        return res.json({ ok: false, error: 'Only active, verified technicians can accept jobs.' }, 403);
      }
      if (!['accepted', 'rejected'].includes(decision)) {
        return res.json({ ok: false, error: 'Unsupported offer decision.' }, 400);
      }
      if (!['offered', 'rate_offered'].includes(asnRow.offerStatus)) {
        return res.json({ ok: false, error: 'This service offer is no longer open.' }, 409);
      }

      const now = new Date().toISOString();
      const reqHistory = safeJsonParse(reqRow.statusHistory, []);

      if (decision === 'accepted') {
        if (reqRow.status !== 'searching' || reqRow.technicianId) {
          return res.json({ ok: false, error: 'This service request has already been assigned.' }, 409);
        }
        const agreedRate = asnRow.counterOffer || asnRow.proposedPrice || techRow.hourlyRate || 1200;
        reqHistory.push({
          status: 'assigned',
          timestamp: now,
          note: `${callerProfile.fullName} accepted the booking at Rs. ${Number(agreedRate).toLocaleString('en-PK')}`,
        });

        const ops = [
          {
            action: 'update',
            databaseId,
            tableId: TABLES.serviceRequests,
            rowId: reqRow.$id,
            data: {
              status: 'assigned',
              technicianId: callerId,
              assignedTechnicianName: callerProfile.fullName,
              finalPrice: agreedRate,
              statusHistory: JSON.stringify(reqHistory),
              updatedAt: now,
            },
            permissions: buildRequestPermissions(reqRow.customerId, [callerId]),
          },
          {
            action: 'update',
            databaseId,
            tableId: TABLES.jobAssignments,
            rowId: assignmentId,
            data: { offerStatus: 'accepted', responseStatus: 'agreed', updatedAt: now },
          },
        ];

        for (const a of allAsns.rows) {
          if (a.$id !== assignmentId && (a.offerStatus === 'offered' || a.offerStatus === 'rate_offered')) {
            ops.push({
              action: 'update',
              databaseId,
              tableId: TABLES.jobAssignments,
              rowId: a.$id,
              data: {
                offerStatus: 'rejected',
                rejectionReason: 'Accepted by another technician',
                updatedAt: now,
              },
            });
          }
        }

        await runTransaction(tablesDB, ops);
        await dispatchNotification(tablesDB, databaseId, {
          userId: reqRow.customerId,
          targetRole: 'customer',
          title: 'Technician Accepted Your Booking',
          message: `${callerProfile.fullName} accepted your ${reqRow.problemName} request (${reqRow.$id}).`,
          type: 'success',
          category: 'booking',
          eventType: 'technician_accepted',
          requestId: reqRow.$id,
          assignmentId,
          actionRoute: 'booking_confirmation',
        });
        return res.json({ ok: true });
      }

      // Rejected
      const rejectedIds = Array.from(new Set([...(reqRow.rejectedTechnicianIds || []), callerId]));
      reqHistory.push({
        status: reqRow.status,
        timestamp: now,
        note: `${callerProfile.fullName} declined offer${rejectionReason ? `: ${rejectionReason}` : ''}`,
      });
      await runTransaction(tablesDB, [
        {
          action: 'update',
          databaseId,
          tableId: TABLES.jobAssignments,
          rowId: assignmentId,
          data: {
            offerStatus: 'rejected',
            rejectionReason: rejectionReason || 'Unavailable',
            updatedAt: now,
          },
        },
        {
          action: 'update',
          databaseId,
          tableId: TABLES.serviceRequests,
          rowId: reqRow.$id,
          data: {
            rejectedTechnicianIds: rejectedIds,
            statusHistory: JSON.stringify(reqHistory),
            updatedAt: now,
          },
        },
      ]);
      return res.json({ ok: true });
    }

    // 9. Submit post-inspection itemized estimate
    if (action === 'submit_job_estimate') {
      if (callerRole !== 'technician' || !callerAuthUser.labels?.includes('technician_verified')) {
        return res.json({ ok: false, error: 'Verified technician account required.' }, 403);
      }
      const { requestId, labourCost, partsCost, additionalCharges, notes } = payload;
      const costs = [labourCost, partsCost, additionalCharges].map(Number);
      if (costs.some((amount) => !Number.isFinite(amount) || amount < 0 || amount > 10000000)) {
        return res.json({ ok: false, error: 'Estimate costs must be valid non-negative amounts.' }, 400);
      }
      const totalCost = Math.round(costs[0] + costs[1] + costs[2]);
      if (totalCost <= 0 || !String(notes || '').trim() || String(notes).length > 2000) {
        return res.json({ ok: false, error: 'Valid costs and inspection notes are required.' }, 400);
      }
      const reqRow = await tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId });
      const techProfileRes = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.technicianProfiles,
        queries: [Query.equal('userId', callerId), Query.limit(1)],
      });
      if (techProfileRes.rows[0]?.verificationStatus !== 'verified') {
        return res.json({ ok: false, error: 'Your account must be verified to submit an estimate.' }, 403);
      }
      if (reqRow.technicianId !== callerId || reqRow.status !== 'arrived') {
        return res.json({ ok: false, error: 'Estimate can only be submitted by assigned technician after Arrived.' }, 403);
      }
      const now = new Date().toISOString();
      const estimate = {
        id: `EST-${Math.floor(820 + Math.random() * 900)}`,
        requestId,
        technicianId: callerId,
        labourCost: Math.round(Number(labourCost)),
        partsCost: Math.round(Number(partsCost)),
        additionalCharges: Math.round(Number(additionalCharges)),
        totalCost,
        notes: String(notes).trim(),
        status: 'pending',
        submittedAt: now,
      };
      const reqHistory = safeJsonParse(reqRow.statusHistory, []);
      reqHistory.push({
        status: 'estimate_submitted',
        timestamp: now,
        note: `Estimate ${estimate.id} submitted for Rs. ${totalCost.toLocaleString('en-PK')}`,
      });

      const updated = await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
        data: {
          status: 'estimate_submitted',
          estimatedPrice: totalCost,
          estimateJson: JSON.stringify(estimate),
          statusHistory: JSON.stringify(reqHistory),
          updatedAt: now,
        },
      });

      await dispatchNotification(tablesDB, databaseId, {
        userId: reqRow.customerId,
        targetRole: 'customer',
        title: 'Service Charges & Estimate Updated',
        message: `${reqRow.assignedTechnicianName || 'Your technician'} submitted an itemized Rs. ${totalCost.toLocaleString('en-PK')} estimate for ${reqRow.problemName} (${requestId}).`,
        type: 'info',
        category: 'payment',
        eventType: 'payment_charges_updated',
        requestId,
        actionRoute: 'booking_details',
      });

      return res.json({ ok: true, request: updated });
    }

    // 10. Customer responds to estimate
    if (action === 'respond_to_estimate') {
      if (callerRole !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }
      const { requestId, decision, note } = payload;
      if (!['approved', 'rejected'].includes(decision)) {
        return res.json({ ok: false, error: 'Unsupported estimate decision.' }, 400);
      }
      const reqRow = await tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId });
      if (reqRow.customerId !== callerId || reqRow.status !== 'estimate_submitted') {
        return res.json({ ok: false, error: 'No pending estimate awaiting approval.' }, 403);
      }
      const currentEstimate = safeJsonParse(reqRow.estimateJson, null);
      if (!currentEstimate) {
        return res.json({ ok: false, error: 'Estimate payload is missing.' }, 400);
      }
      const now = new Date().toISOString();
      const updatedEstimate = { ...currentEstimate, status: decision };
      const nextStatus = decision === 'approved' ? 'estimate_approved' : 'arrived';
      const reqHistory = safeJsonParse(reqRow.statusHistory, []);
      reqHistory.push({
        status: nextStatus,
        timestamp: now,
        note:
          decision === 'approved'
            ? `Customer approved estimate (${updatedEstimate.id}) totaling Rs. ${Number(updatedEstimate.totalCost).toLocaleString('en-PK')}`
            : `Customer rejected estimate${note ? `: ${note}` : ' — awaiting revised quote'}`,
      });

      const updated = await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
        data: {
          status: nextStatus,
          ...(decision === 'approved' ? { finalPrice: updatedEstimate.totalCost } : {}),
          estimateJson: JSON.stringify(updatedEstimate),
          statusHistory: JSON.stringify(reqHistory),
          updatedAt: now,
        },
      });

      if (reqRow.technicianId) {
        await dispatchNotification(tablesDB, databaseId, {
          userId: reqRow.technicianId,
          targetRole: 'technician',
          title: decision === 'approved' ? 'Customer Approved Charges' : 'Estimate Rejected by Customer',
          message:
            decision === 'approved'
              ? `${reqRow.customerName} approved your Rs. ${Number(updatedEstimate.totalCost).toLocaleString('en-PK')} estimate for ${requestId}.`
              : `${reqRow.customerName} requested a revised estimate for ${requestId}${note ? `: "${note}"` : '.'}`,
          type: decision === 'approved' ? 'success' : 'warning',
          category: 'payment',
          eventType: 'booking_status_changed',
          requestId,
          actionRoute: 'tech_active_job',
        });
      }
      await dispatchNotification(tablesDB, databaseId, {
        userId: reqRow.customerId,
        targetRole: 'customer',
        title: decision === 'approved' ? 'Service Charges Approved' : 'Revised Estimate Requested',
        message:
          decision === 'approved'
            ? `Approved final service estimate of Rs. ${Number(updatedEstimate.totalCost).toLocaleString('en-PK')} for ${reqRow.problemName} (${requestId}).`
            : `You requested a revised estimate from ${reqRow.assignedTechnicianName || 'your technician'} for ${requestId}.`,
        type: decision === 'approved' ? 'success' : 'info',
        category: 'payment',
        eventType: 'payment_charges_updated',
        requestId,
        actionRoute: 'booking_details',
      });

      return res.json({ ok: true, request: updated });
    }

    // 11. Update job progress + atomic completion transaction
    if (action === 'update_job_progress') {
      if (callerRole !== 'technician' || !callerAuthUser.labels?.includes('technician_verified')) {
        return res.json({ ok: false, error: 'Verified technician account required.' }, 403);
      }
      const { requestId, nextStatus } = payload;
      const reqRow = await tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId });
      const techProfileRes = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.technicianProfiles,
        queries: [Query.equal('userId', callerId), Query.limit(1)],
      });
      if (techProfileRes.rows[0]?.verificationStatus !== 'verified') {
        return res.json({ ok: false, error: 'Your account must be verified to update job progress.' }, 403);
      }
      if (reqRow.technicianId !== callerId) {
        return res.json({ ok: false, error: 'Assigned job not found.' }, 403);
      }
      const allowedFrom = {
        travelling: 'assigned',
        arrived: 'travelling',
        in_progress: 'estimate_approved',
        completed: 'in_progress',
      };
      if (reqRow.status !== allowedFrom[nextStatus]) {
        return res.json({ ok: false, error: `Invalid transition from ${reqRow.status} to ${nextStatus}.` }, 409);
      }

      const now = new Date().toISOString();
      const noteMap = {
        travelling: `${callerProfile.fullName} is travelling to ${reqRow.area}`,
        arrived: `${callerProfile.fullName} arrived at customer doorstep`,
        in_progress: `${callerProfile.fullName} started repair work`,
        completed: `Service completed and verified by ${callerProfile.fullName}`,
      };
      const reqHistory = safeJsonParse(reqRow.statusHistory, []);
      reqHistory.push({ status: nextStatus, timestamp: now, note: noteMap[nextStatus] });

      if (nextStatus === 'completed') {
        const estimate = safeJsonParse(reqRow.estimateJson, null);
        const finalPrice = Number(estimate?.totalCost || reqRow.finalPrice || reqRow.estimatedPrice || 1200);
        const [techRes, asnsRes] = await Promise.all([
          tablesDB.listRows({
            databaseId,
            tableId: TABLES.technicianProfiles,
            queries: [Query.equal('userId', callerId), Query.limit(1)],
          }),
          tablesDB.listRows({
            databaseId,
            tableId: TABLES.jobAssignments,
            queries: [Query.equal('requestId', requestId), Query.equal('technicianId', callerId)],
          }),
        ]);
        const techRow = techRes.rows[0];
        const histId = makeCompactId('HST', requestId);
        const ops = [
          {
            action: 'update',
            databaseId,
            tableId: TABLES.serviceRequests,
            rowId: requestId,
            data: {
              status: 'completed',
              finalPrice,
              statusHistory: JSON.stringify(reqHistory),
              updatedAt: now,
            },
          },
          {
            action: 'create',
            databaseId,
            tableId: TABLES.serviceHistory,
            rowId: histId,
            data: {
              requestId,
              customerId: reqRow.customerId,
              technicianId: callerId,
              technicianName: callerProfile.fullName,
              serviceCategory: reqRow.serviceCategory,
              problemName: reqRow.problemName,
              area: reqRow.area,
              finalPrice,
              completedAt: now,
            },
            permissions: [
              Permission.read(Role.user(reqRow.customerId)),
              Permission.read(Role.user(callerId)),
              Permission.read(Role.label('admin')),
            ],
          },
        ];

        for (const a of asnsRes.rows) {
          ops.push({
            action: 'update',
            databaseId,
            tableId: TABLES.jobAssignments,
            rowId: a.$id,
            data: { offerStatus: 'completed', updatedAt: now },
          });
        }
        if (techRow) {
          ops.push({
            action: 'update',
            databaseId,
            tableId: TABLES.technicianProfiles,
            rowId: techRow.$id,
            data: {
              completedJobsCount: (techRow.completedJobsCount || 0) + 1,
              availability: 'online',
              updatedAt: now,
            },
          });
        }
        await runTransaction(tablesDB, ops);
      } else {
        await tablesDB.updateRow({
          databaseId,
          tableId: TABLES.serviceRequests,
          rowId: requestId,
          data: {
            status: nextStatus,
            statusHistory: JSON.stringify(reqHistory),
            updatedAt: now,
          },
        });
      }

      const titleMap = {
        travelling: 'Technician Started Travelling',
        arrived: 'Technician Arrived',
        in_progress: 'Service Started',
        completed: 'Service Completed',
      };
      const eventMap = {
        travelling: 'technician_travelling',
        arrived: 'technician_arrived',
        in_progress: 'service_started',
        completed: 'service_completed',
      };
      const routeMap = {
        travelling: 'track_technician',
        arrived: 'booking_details',
        in_progress: 'booking_details',
        completed: 'booking_details',
      };

      await Promise.all([
        dispatchNotification(tablesDB, databaseId, {
          userId: reqRow.customerId,
          targetRole: 'customer',
          title: titleMap[nextStatus],
          message: `${reqRow.problemName} (${requestId}): ${noteMap[nextStatus]}`,
          type: nextStatus === 'completed' || nextStatus === 'arrived' ? 'success' : 'info',
          category: nextStatus === 'travelling' || nextStatus === 'arrived' ? 'tracking' : 'booking',
          eventType: eventMap[nextStatus],
          requestId,
          actionRoute: routeMap[nextStatus],
          dedupeKey: `prog-cust:${requestId}:${nextStatus}`,
        }),
        dispatchNotification(tablesDB, databaseId, {
          userId: callerId,
          targetRole: 'technician',
          title: `Job Updated: ${titleMap[nextStatus]}`,
          message: `Booking ${requestId} (${reqRow.problemName}) marked as "${nextStatus.replace('_', ' ')}".`,
          type: nextStatus === 'completed' ? 'success' : 'info',
          category: 'booking',
          eventType: 'booking_status_changed',
          requestId,
          actionRoute: nextStatus === 'travelling' ? 'tech_navigate' : 'tech_active_job',
          dedupeKey: `prog-tech:${requestId}:${nextStatus}`,
        }),
      ]);

      return res.json({ ok: true });
    }

    // 12. Cancel booking request transaction
    if (action === 'cancel_service_request') {
      if (callerRole !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }
      const { requestId } = payload;
      const [reqRow, allAsns] = await Promise.all([
        tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.jobAssignments,
          queries: [Query.equal('requestId', requestId), Query.limit(50)],
        }),
      ]);
      if (reqRow.customerId !== callerId) {
        return res.json({ ok: false, error: 'Service request not found.' }, 403);
      }
      if (['in_progress', 'completed', 'cancelled'].includes(reqRow.status)) {
        return res.json({ ok: false, error: `Cannot cancel a request that is already ${reqRow.status}.` }, 409);
      }

      const now = new Date().toISOString();
      const openTechIds = new Set();
      if (reqRow.technicianId) openTechIds.add(reqRow.technicianId);
      const reqHistory = safeJsonParse(reqRow.statusHistory, []);
      reqHistory.push({
        status: 'cancelled',
        timestamp: now,
        note: 'Cancelled by customer prior to work starting',
      });

      const ops = [
        {
          action: 'update',
          databaseId,
          tableId: TABLES.serviceRequests,
          rowId: requestId,
          data: {
            status: 'cancelled',
            statusHistory: JSON.stringify(reqHistory),
            updatedAt: now,
          },
        },
      ];
      for (const a of allAsns.rows) {
        if (['offered', 'rate_offered', 'accepted'].includes(a.offerStatus)) {
          openTechIds.add(a.technicianId);
          ops.push({
            action: 'update',
            databaseId,
            tableId: TABLES.jobAssignments,
            rowId: a.$id,
            data: {
              offerStatus: 'rejected',
              rejectionReason: 'Booking cancelled by customer',
              updatedAt: now,
            },
          });
        }
      }

      await runTransaction(tablesDB, ops);
      const updatedReq = await tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId });

      await Promise.all([
        dispatchNotification(tablesDB, databaseId, {
          userId: reqRow.customerId,
          targetRole: 'customer',
          title: 'Booking Cancelled',
          message: `Your ${reqRow.problemName} booking (${requestId}) has been cancelled.`,
          type: 'warning',
          category: 'booking',
          eventType: 'booking_cancelled',
          requestId,
          actionRoute: 'booking_details',
          dedupeKey: `cust-cancelled:${requestId}`,
        }),
        ...Array.from(openTechIds).map((tid) =>
          dispatchNotification(tablesDB, databaseId, {
            userId: tid,
            targetRole: 'technician',
            title: 'Customer Cancelled Booking',
            message: `${reqRow.customerName} cancelled ${reqRow.problemName} (${requestId}) in ${reqRow.area}.`,
            type: 'warning',
            category: 'booking',
            eventType: 'customer_cancelled_booking',
            requestId,
            actionRoute: 'tech_offers',
            dedupeKey: `tech-cancelled:${requestId}:${tid}`,
          })
        ),
        notifyAllAdmins(tablesDB, users, databaseId, () => ({
          title: `Booking Cancelled (${requestId})`,
          message: `${reqRow.customerName} cancelled ${reqRow.problemName} in ${reqRow.area}.`,
          type: 'warning',
          category: 'booking',
          eventType: 'admin_booking_cancelled',
          requestId,
          actionRoute: 'admin_requests',
          dedupeKey: `adm-cancelled:${requestId}`,
        })),
      ]);

      return res.json({ ok: true, request: updatedReq });
    }

    // 13. Submit service review + update technician rating transactionally
    if (action === 'submit_service_review') {
      if (callerRole !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }
      const { requestId, rating, comment, tags } = payload;
      const numericRating = Math.round(Number(rating));
      if (!Number.isFinite(numericRating) || numericRating < 1 || numericRating > 5) {
        return res.json({ ok: false, error: 'Rating must be between 1 and 5 stars.' }, 400);
      }
      const reqRow = await tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId });
      if (reqRow.customerId !== callerId || reqRow.status !== 'completed' || !reqRow.technicianId) {
        return res.json({ ok: false, error: 'Only completed bookings can be reviewed by the customer.' }, 403);
      }

      const existingReviews = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.serviceReviews,
        queries: [Query.equal('requestId', requestId), Query.limit(1)],
      });
      if (existingReviews.total > 0) {
        return res.json({ ok: false, error: 'A review has already been submitted for this booking.' }, 409);
      }

      const [techReviews, techRes] = await Promise.all([
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.serviceReviews,
          queries: [Query.equal('technicianId', reqRow.technicianId), Query.limit(200)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', reqRow.technicianId), Query.limit(1)],
        }),
      ]);
      const techRow = techRes.rows[0];
      const totalRatingSum = techReviews.rows.reduce((sum, r) => sum + Number(r.rating || 0), 0) + numericRating;
      const nextCount = techReviews.rows.length + 1;
      const nextAvg = Number((totalRatingSum / nextCount).toFixed(1));
      const now = new Date().toISOString();
      const reviewId = makeCompactId('REV', requestId);

      const ops = [
        {
          action: 'create',
          databaseId,
          tableId: TABLES.serviceReviews,
          rowId: reviewId,
          data: {
            requestId,
            customerId: callerId,
            customerName: callerProfile.fullName,
            customerAvatarUrl: callerProfile.avatarUrl || null,
            technicianId: reqRow.technicianId,
            technicianName: reqRow.assignedTechnicianName || 'Technician',
            serviceCategory: reqRow.serviceCategory,
            problemName: reqRow.problemName,
            rating: numericRating,
            review: String(comment || '').trim(),
            tags: Array.isArray(tags) ? tags.slice(0, 5) : [],
            createdAt: now,
          },
          permissions: [
            Permission.read(Role.users()),
            Permission.read(Role.label('admin')),
          ],
        },
      ];
      if (techRow) {
        ops.push({
          action: 'update',
          databaseId,
          tableId: TABLES.technicianProfiles,
          rowId: techRow.$id,
          data: {
            rating: nextAvg,
            reviewCount: nextCount,
            updatedAt: now,
          },
        });
      }
      await runTransaction(tablesDB, ops);

      await dispatchNotification(tablesDB, databaseId, {
        userId: reqRow.technicianId,
        targetRole: 'technician',
        title: `New ${numericRating}★ Customer Review`,
        message: `${callerProfile.fullName} rated your ${reqRow.problemName} service ${numericRating}/5.`,
        type: 'success',
        category: 'booking',
        eventType: 'review_received',
        requestId,
        actionRoute: 'tech_profile',
      });

      return res.json({ ok: true });
    }

    // 14. Admin technician verification/suspension action
    if (action === 'admin_technician_action') {
      if (callerProfile.role !== 'admin') {
        return res.json({ ok: false, error: 'Administrator privileges required.' }, 403);
      }
      const technicianId = boundedText(payload.technicianId, 36);
      const { actionType, reason } = payload;
      if (!technicianId) {
        return res.json({ ok: false, error: 'Technician ID is required.' }, 400);
      }
      if (!['verify_technician', 'reject_technician', 'suspend_technician', 'reactivate_technician'].includes(actionType)) {
        return res.json({ ok: false, error: 'Unsupported admin action.' }, 400);
      }
      const safeReason = redactSensitiveIdentifiers(boundedText(reason, 240));
      if (['reject_technician', 'suspend_technician'].includes(actionType) && !safeReason) {
        return res.json({ ok: false, error: 'A reason is required for rejection or suspension.' }, 400);
      }
      const [techRes, accountRes] = await Promise.all([
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', technicianId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('userId', technicianId), Query.limit(1)],
        }),
      ]);
      const techRow = techRes.rows[0];
      const accountProfile = accountRes.rows[0];
      if (!techRow || !accountProfile || accountProfile.role !== 'technician') {
        return res.json({ ok: false, error: 'Technician profile not found.' }, 404);
      }

      const previousVerificationStatus =
        techRow.verificationStatus === 'suspended'
          ? 'verified'
          : techRow.verificationStatus || 'pending';
      const previousAccountStatus =
        accountProfile.accountStatus === 'suspended' ||
        techRow.verificationStatus === 'suspended'
          ? 'suspended'
          : 'active';
      const transition = resolveAdminTechnicianTransition(
        actionType,
        techRow.verificationStatus || 'pending',
        accountProfile.accountStatus
      );
      if (!transition) {
        return res.json({ ok: false, error: 'This technician status transition is not allowed.' }, 409);
      }
      const now = new Date().toISOString();
      const actionId = makeCompactId('ACT');
      const summaryMap = {
        verify_technician: `Verified technician ${techRow.fullName}`,
        reject_technician: `Rejected technician ${techRow.fullName}${safeReason ? `: ${safeReason}` : ''}`,
        suspend_technician: `Suspended technician ${techRow.fullName}${safeReason ? `: ${safeReason}` : ''}`,
        reactivate_technician: `Reactivated technician ${techRow.fullName}`,
      };

      await setTechnicianVerifiedLabel(
        users,
        technicianId,
        transition.verificationStatus === 'verified'
      );
      await runTransaction(tablesDB, [
        {
          action: 'update',
          databaseId,
          tableId: TABLES.technicianProfiles,
          rowId: techRow.$id,
          data: {
            verificationStatus: transition.verificationStatus,
            availability: 'offline',
            updatedAt: now,
          },
        },
        {
          action: 'update',
          databaseId,
          tableId: TABLES.profiles,
          rowId: accountProfile.$id,
          data: {
            accountStatus: transition.accountStatus,
            updatedAt: now,
          },
        },
        {
          action: 'create',
          databaseId,
          tableId: TABLES.adminActions,
          rowId: actionId,
          data: {
            adminId: callerId,
            actionType,
            targetUserId: technicianId,
            targetName: techRow.fullName,
            targetRecordId: techRow.$id,
            summary: summaryMap[actionType],
            reversible: true,
            actionData: JSON.stringify({
              previousVerificationStatus,
              previousAccountStatus,
              nextVerificationStatus: transition.verificationStatus,
              nextAccountStatus: transition.accountStatus,
            }),
            previousData: previousVerificationStatus,
            previousAvailability: techRow.availability,
            undone: false,
            undoneAt: null,
            createdAt: now,
          },
          permissions: [
            Permission.read(Role.label('admin')),
            Permission.update(Role.label('admin')),
          ],
        },
      ]);

      await dispatchNotification(tablesDB, databaseId, {
        userId: technicianId,
        targetRole: 'technician',
        title:
          actionType === 'suspend_technician'
            ? 'Technician Account Suspended'
            : actionType === 'reactivate_technician'
              ? 'Technician Account Reactivated'
              : `Verification Status: ${transition.verificationStatus.toUpperCase()}`,
        message: summaryMap[actionType],
        type:
          transition.verificationStatus === 'verified' &&
          transition.accountStatus === 'active'
            ? 'success'
            : 'warning',
        category: 'registration',
        eventType: 'verification_status_updated',
        actionRoute: 'tech_profile',
      });

      return res.json({ ok: true });
    }

    // 15. Undo last reversible admin action
    if (action === 'undo_last_admin_action') {
      if (callerProfile.role !== 'admin') {
        return res.json({ ok: false, error: 'Administrator privileges required.' }, 403);
      }
      let last = null;
      let cursor;
      while (!last) {
        const queries = [Query.orderDesc('createdAt'), Query.limit(100)];
        if (cursor) queries.push(Query.cursorAfter(cursor));
        const actionsRes = await tablesDB.listRows({
          databaseId,
          tableId: TABLES.adminActions,
          queries,
        });
        last = actionsRes.rows.find(
          (action) =>
            isReversibleAdminActionForActor(action, callerId) &&
            Boolean(action.previousData)
        );
        if (last || actionsRes.rows.length < 100) break;
        cursor = actionsRes.rows[actionsRes.rows.length - 1].$id;
      }
      if (!last) {
        return res.json({ ok: false, error: 'No reversible action by this administrator is available to undo.' }, 404);
      }

      const [techRes, accountRes] = await Promise.all([
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', last.targetUserId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('userId', last.targetUserId), Query.limit(1)],
        }),
      ]);
      const techRow = techRes.rows[0];
      const accountProfile = accountRes.rows[0];
      if (!techRow || !accountProfile) {
        return res.json({ ok: false, error: 'The technician record for this action no longer exists.' }, 404);
      }
      const now = new Date().toISOString();
      const previousState = last.previousData || 'pending';
      const restoredState =
        previousState === 'suspended'
          ? 'verified'
          : ['pending', 'verified', 'rejected'].includes(previousState)
            ? previousState
            : 'pending';
      const actionSnapshot = safeJsonParse(last.actionData, {});
      const restoredAccountStatus =
        actionSnapshot.previousAccountStatus === 'suspended' ||
        previousState === 'suspended'
          ? 'suspended'
          : 'active';
      const restoredAvailability =
        restoredState === 'verified' && restoredAccountStatus === 'active'
          ? last.previousAvailability || 'offline'
          : 'offline';

      await setTechnicianVerifiedLabel(users, last.targetUserId, restoredState === 'verified');
      const ops = [
        {
          action: 'update',
          databaseId,
          tableId: TABLES.adminActions,
          rowId: last.$id,
          data: { undone: true, undoneAt: now },
        },
        {
          action: 'update',
          databaseId,
          tableId: TABLES.technicianProfiles,
          rowId: techRow.$id,
          data: {
            verificationStatus: restoredState,
            availability: restoredAvailability,
            updatedAt: now,
          },
        },
        {
          action: 'update',
          databaseId,
          tableId: TABLES.profiles,
          rowId: accountProfile.$id,
          data: {
            accountStatus: restoredAccountStatus,
            updatedAt: now,
          },
        },
      ];
      await runTransaction(tablesDB, ops);
      return res.json({
        ok: true,
        targetName: last.targetName,
        restoredState,
      });
    }

    // 16. Technician submits CNIC verification update
    if (action === 'submit_cnic_verification') {
      if (callerProfile.role !== 'technician') {
        return res.json({ ok: false, error: 'Technician account required.' }, 403);
      }
      const cnic = formatCnic(payload.cnicNumber);
      if (!isValidCnic(cnic)) {
        return res.json({ ok: false, error: 'Please enter a valid 13-digit Pakistani CNIC number.' }, 400);
      }
      const techRes = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.technicianProfiles,
        queries: [Query.equal('userId', callerId), Query.limit(1)],
      });
      const techRow = techRes.rows[0];
      if (!techRow) {
        return res.json({ ok: false, error: 'Technician profile not found.' }, 404);
      }
      await setTechnicianVerifiedLabel(users, callerId, false);
      const now = new Date().toISOString();
      const nextCnicImageUrl =
        payload.cnicImage === null
          ? null
          : payload.cnicImage !== undefined
            ? payload.cnicImage
            : techRow.cnicImageUrl || null;
      const verificationNote = String(payload.note || '').trim().slice(0, 500);

      await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.technicianProfiles,
        rowId: techRow.$id,
        data: {
          cnic,
          cnicImageUrl: nextCnicImageUrl,
          verificationStatus: 'pending',
          availability: 'offline',
          verificationSubmittedAt: now,
          updatedAt: now,
        },
      });

      await Promise.all([
        dispatchNotification(tablesDB, databaseId, {
          userId: callerId,
          targetRole: 'technician',
          title: 'Verification Request Sent',
          message: 'Your verification request has been sent to the Administrator Dashboard.',
          type: 'info',
          category: 'registration',
          eventType: 'verification_status_updated',
          actionRoute: 'tech_profile',
        }),
        notifyAllAdmins(tablesDB, users, databaseId, () => ({
          title: 'CNIC Verification Resubmitted',
          message: `${callerProfile.fullName} resubmitted verification for review.${verificationNote ? ` Note: ${verificationNote}` : ''}`,
          type: 'info',
          category: 'registration',
          eventType: 'admin_new_technician',
          actionRoute: 'admin_technicians',
        })),
      ]);

      return res.json({ ok: true });
    }

    // Notification recipients and content are derived from the caller's booking.
    if (action === 'notify_technician_approaching') {
      if (callerProfile.role !== 'customer') {
        return res.json({ ok: false, error: 'Customer account required.' }, 403);
      }
      const requestId = String(payload.requestId || '');
      const distanceMeters = Number(payload.distanceMeters);
      if (!Number.isFinite(distanceMeters) || distanceMeters < 0 || distanceMeters > 100000) {
        return res.json({ ok: false, error: 'A valid technician distance is required.' }, 400);
      }
      const reqRow = await tablesDB.getRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
      });
      if (
        !canNotifyTechnicianApproaching(callerId, callerRole, reqRow)
      ) {
        return res.json({ ok: false, error: 'Not authorized for this tracking notification.' }, 403);
      }
      const distanceText =
        distanceMeters < 1000
          ? `${Math.max(25, Math.round(distanceMeters))} m`
          : `${(distanceMeters / 1000).toFixed(1)} km`;
      const notification = await dispatchNotification(tablesDB, databaseId, {
        userId: callerId,
        targetRole: 'customer',
        title: 'Technician Approaching Your Location',
        message: `Your technician is about ${distanceText} away for ${reqRow.problemName} (${requestId}).`,
        type: 'info',
        category: 'tracking',
        eventType: 'technician_approaching',
        requestId,
        actionRoute: 'track_technician',
        dedupeKey: `approaching:${requestId}`,
      });
      return res.json({ ok: true, notification });
    }

    if (action === 'notify_appointment_reminder') {
      if (callerProfile.role !== 'technician') {
        return res.json({ ok: false, error: 'Technician account required.' }, 403);
      }
      const requestId = String(payload.requestId || '');
      const reqRow = await tablesDB.getRow({
        databaseId,
        tableId: TABLES.serviceRequests,
        rowId: requestId,
      });
      if (!canNotifyAppointmentReminder(callerId, callerRole, reqRow)) {
        return res.json({ ok: false, error: 'Not authorized for this appointment reminder.' }, 403);
      }

      const now = new Date();
      const today = now.toISOString().slice(0, 10);
      const schedule = safeJsonParse(reqRow.preferredScheduleJson, {});
      const scheduleDate = schedule.date || reqRow.preferredDate;
      const ageMinutes = (now.getTime() - Date.parse(reqRow.updatedAt || reqRow.$updatedAt)) / 60000;
      const shouldRemind =
        reqRow.status === 'assigned' &&
        (scheduleDate === today || reqRow.urgency === 'urgent' || ageMinutes >= 15);
      if (!shouldRemind) return res.json({ ok: true, skipped: true });

      const timeSlot = schedule.timeSlot || reqRow.preferredTime;
      const notification = await dispatchNotification(tablesDB, databaseId, {
        userId: callerId,
        targetRole: 'technician',
        title: 'Upcoming Appointment Reminder',
        message: `${reqRow.problemName} for ${reqRow.customerName} in ${reqRow.area}${timeSlot ? ` (${timeSlot})` : ''} (${requestId}) is waiting for departure.`,
        type: 'warning',
        category: 'reminder',
        eventType: 'appointment_reminder',
        requestId,
        actionRoute: 'tech_active_job',
        dedupeKey: `appt-reminder:${requestId}:${today}`,
      });
      return res.json({ ok: true, notification });
    }

    // 18. Report booking problem -> alerts admins
    if (action === 'report_booking_problem') {
      const { requestId, reason } = payload;
      const trimmed = String(reason || '').trim();
      if (trimmed.length < 5) {
        return res.json({ ok: false, error: 'Please describe the problem in at least 5 characters.' }, 400);
      }
      const reqRow = await tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId });
      const allowed =
        reqRow.customerId === callerId ||
        reqRow.technicianId === callerId ||
        callerProfile.role === 'admin';
      if (!allowed) {
        return res.json({ ok: false, error: 'Not authorized to report an issue on this booking.' }, 403);
      }

      await notifyAllAdmins(tablesDB, users, databaseId, () => ({
        title: `Reported Booking Issue (${requestId})`,
        message: `${callerProfile.fullName} (${callerProfile.role}) reported an issue on ${reqRow.problemName}: "${trimmed}"`,
        type: 'warning',
        category: 'report',
        eventType: 'admin_reported_problem',
        requestId,
        actionRoute: 'admin_requests',
      }));
      return res.json({ ok: true });
    }

    return res.json({ ok: false, error: `Unknown action: ${action}` }, 400);
  } catch (err) {
    error(err?.message || String(err));
    return res.json(
      { ok: false, error: err?.message || 'Internal Appwrite Function error.' },
      err?.code >= 400 && err?.code < 600 ? err.code : 500
    );
  }
};
