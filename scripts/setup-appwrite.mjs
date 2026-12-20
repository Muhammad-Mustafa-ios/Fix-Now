import 'dotenv/config';
import {
  Client,
  Functions,
  Permission,
  Role,
  Storage,
  TablesDB,
  TablesDBIndexType,
} from 'node-appwrite';

const endpoint = (process.env.APPWRITE_ENDPOINT || process.env.VITE_APPWRITE_ENDPOINT || '').trim();
const projectId = (process.env.APPWRITE_PROJECT_ID || process.env.VITE_APPWRITE_PROJECT_ID || '').trim();
const apiKey = (process.env.APPWRITE_API_KEY || '').trim();
const databaseId = (process.env.APPWRITE_DATABASE_ID || process.env.VITE_APPWRITE_DATABASE_ID || '6b2434c00038e0f9e6f6').trim();
const avatarsBucketId = (process.env.VITE_APPWRITE_AVATARS_BUCKET_ID || 'fixnow_avatars').trim();
const attachmentsBucketId = (process.env.VITE_APPWRITE_ATTACHMENTS_BUCKET_ID || 'fixnow_attachments').trim();
const functionId = (process.env.VITE_APPWRITE_FUNCTION_ID || 'fixnow-operations').trim();

function isAlreadyExistsError(err) {
  const code = err?.code;
  const type = String(err?.type || '');
  return code === 409 || type.includes('already_exists');
}

async function ignoreExisting(fn, label) {
  try {
    return await fn();
  } catch (err) {
    if (isAlreadyExistsError(err)) {
      console.log(`  [exists] ${label}`);
      return null;
    }
    throw err;
  }
}

async function waitForColumnsReady(tablesDB, tableId, expectedKeys) {
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const res = await tablesDB.listColumns({ databaseId, tableId });
    const cols = res.columns || [];
    const byKey = new Map(cols.map((c) => [c.key, c.status]));
    const allReady = expectedKeys.every((k) => byKey.get(k) === 'available');
    if (allReady) return;
    await new Promise((r) => setTimeout(r, 800));
  }
}

const TABLE_DEFINITIONS = [
  {
    tableId: 'profiles',
    name: 'User Profiles',
    permissions: [],
    columns: [
      { kind: 'string', key: 'userId', size: 64, required: true },
      { kind: 'string', key: 'fullName', size: 128, required: true },
      { kind: 'string', key: 'email', size: 255, required: true },
      { kind: 'string', key: 'phone', size: 40, required: false, xdefault: '' },
      { kind: 'string', key: 'avatarUrl', size: 1000, required: false },
      { kind: 'string', key: 'role', size: 32, required: true },
      { kind: 'string', key: 'accountStatus', size: 32, required: false, xdefault: 'active' },
      { kind: 'string', key: 'area', size: 160, required: false, xdefault: '' },
      { kind: 'string', key: 'addressLine', size: 300, required: false, xdefault: '' },
      { kind: 'text', key: 'locationJson', required: false },
      { kind: 'string', key: 'department', size: 120, required: false, xdefault: '' },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
      { kind: 'string', key: 'updatedAt', size: 40, required: false },
    ],
    indexes: [
      { key: 'idx_profiles_email', type: TablesDBIndexType.Unique, columns: ['email'] },
      { key: 'idx_profiles_userId', type: TablesDBIndexType.Unique, columns: ['userId'] },
      { key: 'idx_profiles_role', type: TablesDBIndexType.Key, columns: ['role'] },
    ],
  },
  {
    tableId: 'technician_profiles',
    name: 'Technician Profiles',
    permissions: [],
    columns: [
      { kind: 'string', key: 'userId', size: 64, required: true },
      { kind: 'string', key: 'fullName', size: 128, required: true },
      { kind: 'string', key: 'phone', size: 40, required: false, xdefault: '' },
      { kind: 'string', key: 'cnic', size: 32, required: true },
      { kind: 'string', key: 'cnicImageUrl', size: 1000, required: false },
      { kind: 'string', key: 'verificationSubmittedAt', size: 40, required: false },
      { kind: 'string', key: 'skills', size: 128, required: false, array: true },
      { kind: 'string', key: 'serviceCategories', size: 64, required: false, array: true },
      { kind: 'string', key: 'serviceAreas', size: 128, required: false, array: true },
      { kind: 'integer', key: 'hourlyRate', required: false, xdefault: 1200 },
      { kind: 'integer', key: 'experienceYears', required: false, xdefault: 0 },
      { kind: 'string', key: 'availability', size: 32, required: false, xdefault: 'offline' },
      { kind: 'string', key: 'verificationStatus', size: 32, required: false, xdefault: 'pending' },
      { kind: 'float', key: 'rating', required: false, xdefault: 0 },
      { kind: 'integer', key: 'reviewCount', required: false, xdefault: 0 },
      { kind: 'integer', key: 'completedJobsCount', required: false, xdefault: 0 },
      { kind: 'integer', key: 'reliabilityScore', required: false, xdefault: 85 },
      { kind: 'text', key: 'bio', required: false },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
      { kind: 'string', key: 'updatedAt', size: 40, required: false },
    ],
    indexes: [
      { key: 'idx_tech_userId', type: TablesDBIndexType.Unique, columns: ['userId'] },
      { key: 'idx_tech_cnic', type: TablesDBIndexType.Unique, columns: ['cnic'] },
      { key: 'idx_tech_verification', type: TablesDBIndexType.Key, columns: ['verificationStatus'] },
      { key: 'idx_tech_availability', type: TablesDBIndexType.Key, columns: ['availability'] },
    ],
  },
  {
    tableId: 'customer_addresses',
    name: 'Customer Saved Addresses',
    permissions: [Permission.create(Role.users())],
    columns: [
      { kind: 'string', key: 'userId', size: 64, required: true },
      { kind: 'string', key: 'title', size: 64, required: true },
      { kind: 'string', key: 'houseOrApartment', size: 200, required: false, xdefault: '' },
      { kind: 'string', key: 'address', size: 255, required: true },
      { kind: 'string', key: 'city', size: 100, required: true },
      { kind: 'string', key: 'instructions', size: 500, required: false },
      { kind: 'string', key: 'fullAddressLine', size: 500, required: false, xdefault: '' },
      { kind: 'float', key: 'latitude', required: false },
      { kind: 'float', key: 'longitude', required: false },
      { kind: 'boolean', key: 'isDefault', required: false, xdefault: false },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
    ],
    indexes: [{ key: 'idx_addr_userId', type: TablesDBIndexType.Key, columns: ['userId'] }],
  },
  {
    tableId: 'user_preferences',
    name: 'User Preferences',
    permissions: [Permission.create(Role.users())],
    columns: [
      { kind: 'string', key: 'userId', size: 64, required: true },
      { kind: 'string', key: 'favoriteServiceIds', size: 80, required: false, array: true },
      { kind: 'text', key: 'notificationPreferences', required: false },
      { kind: 'string', key: 'language', size: 16, required: false, xdefault: 'en' },
      { kind: 'string', key: 'theme', size: 32, required: false, xdefault: 'light' },
      { kind: 'string', key: 'updatedAt', size: 40, required: false },
    ],
    indexes: [{ key: 'idx_pref_userId', type: TablesDBIndexType.Unique, columns: ['userId'] }],
  },
  {
    tableId: 'service_requests',
    name: 'Service Requests',
    permissions: [],
    columns: [
      { kind: 'string', key: 'customerId', size: 64, required: true },
      { kind: 'string', key: 'customerName', size: 128, required: true },
      { kind: 'string', key: 'technicianId', size: 64, required: false },
      { kind: 'string', key: 'assignedTechnicianName', size: 128, required: false },
      { kind: 'string', key: 'serviceCategory', size: 64, required: true },
      { kind: 'string', key: 'problemId', size: 64, required: true },
      { kind: 'string', key: 'problemName', size: 128, required: true },
      { kind: 'text', key: 'description', required: true },
      { kind: 'string', key: 'images', size: 1000, required: false, array: true },
      { kind: 'string', key: 'serviceAddress', size: 400, required: false },
      { kind: 'string', key: 'area', size: 160, required: true },
      { kind: 'string', key: 'addressLabel', size: 64, required: false },
      { kind: 'string', key: 'locationInstructions', size: 500, required: false },
      { kind: 'float', key: 'latitude', required: false },
      { kind: 'float', key: 'longitude', required: false },
      { kind: 'text', key: 'locationJson', required: false },
      { kind: 'text', key: 'mapsGroundingJson', required: false },
      { kind: 'string', key: 'urgency', size: 32, required: false, xdefault: 'normal' },
      { kind: 'string', key: 'preferredDate', size: 40, required: false },
      { kind: 'string', key: 'preferredTime', size: 64, required: false },
      { kind: 'text', key: 'preferredScheduleJson', required: false },
      { kind: 'string', key: 'matchingMode', size: 32, required: false, xdefault: 'broadcast' },
      { kind: 'string', key: 'preferredTechnicianId', size: 64, required: false },
      { kind: 'integer', key: 'customerProposedRate', required: false },
      { kind: 'integer', key: 'estimatedPrice', required: false },
      { kind: 'integer', key: 'finalPrice', required: false },
      { kind: 'text', key: 'estimateJson', required: false },
      { kind: 'string', key: 'offeredTechnicianIds', size: 64, required: false, array: true },
      { kind: 'string', key: 'rejectedTechnicianIds', size: 64, required: false, array: true },
      { kind: 'mediumtext', key: 'matchingCandidatesJson', required: false },
      { kind: 'string', key: 'matchedBy', size: 32, required: false, xdefault: 'local_fallback' },
      { kind: 'string', key: 'status', size: 40, required: true },
      { kind: 'mediumtext', key: 'statusHistory', required: false },
      { kind: 'string', key: 'legacyLocalId', size: 80, required: false },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
      { kind: 'string', key: 'updatedAt', size: 40, required: false },
    ],
    indexes: [
      { key: 'idx_req_customerId', type: TablesDBIndexType.Key, columns: ['customerId'] },
      { key: 'idx_req_technicianId', type: TablesDBIndexType.Key, columns: ['technicianId'] },
      { key: 'idx_req_status', type: TablesDBIndexType.Key, columns: ['status'] },
      { key: 'idx_req_createdAt', type: TablesDBIndexType.Key, columns: ['createdAt'] },
      { key: 'idx_req_legacyLocalId', type: TablesDBIndexType.Key, columns: ['legacyLocalId'] },
    ],
  },
  {
    tableId: 'job_assignments',
    name: 'Job Assignments & Quotations',
    permissions: [],
    columns: [
      { kind: 'string', key: 'requestId', size: 64, required: true },
      { kind: 'string', key: 'technicianId', size: 64, required: true },
      { kind: 'string', key: 'technicianName', size: 128, required: false },
      { kind: 'integer', key: 'matchingScore', required: false, xdefault: 0 },
      { kind: 'string', key: 'offerStatus', size: 32, required: true },
      { kind: 'integer', key: 'proposedPrice', required: false },
      { kind: 'string', key: 'offerNote', size: 500, required: false },
      { kind: 'integer', key: 'counterOffer', required: false },
      { kind: 'string', key: 'customerCounterNote', size: 500, required: false },
      { kind: 'string', key: 'responseStatus', size: 40, required: false },
      { kind: 'text', key: 'negotiationHistoryJson', required: false },
      { kind: 'string', key: 'rejectionReason', size: 500, required: false },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
      { kind: 'string', key: 'updatedAt', size: 40, required: false },
    ],
    indexes: [
      { key: 'idx_asn_requestId', type: TablesDBIndexType.Key, columns: ['requestId'] },
      { key: 'idx_asn_technicianId', type: TablesDBIndexType.Key, columns: ['technicianId'] },
    ],
  },
  {
    tableId: 'service_reviews',
    name: 'Service Reviews',
    permissions: [],
    columns: [
      { kind: 'string', key: 'requestId', size: 64, required: true },
      { kind: 'string', key: 'customerId', size: 64, required: true },
      { kind: 'string', key: 'customerName', size: 128, required: true },
      { kind: 'string', key: 'customerAvatarUrl', size: 1000, required: false },
      { kind: 'string', key: 'technicianId', size: 64, required: true },
      { kind: 'string', key: 'technicianName', size: 128, required: true },
      { kind: 'string', key: 'serviceCategory', size: 64, required: true },
      { kind: 'string', key: 'problemName', size: 128, required: true },
      { kind: 'integer', key: 'rating', required: true, min: 1, max: 5 },
      { kind: 'text', key: 'review', required: false },
      { kind: 'string', key: 'tags', size: 64, required: false, array: true },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
    ],
    indexes: [
      { key: 'idx_rev_requestId', type: TablesDBIndexType.Unique, columns: ['requestId'] },
      { key: 'idx_rev_technicianId', type: TablesDBIndexType.Key, columns: ['technicianId'] },
    ],
  },
  {
    tableId: 'service_history',
    name: 'Completed Service History',
    permissions: [],
    columns: [
      { kind: 'string', key: 'requestId', size: 64, required: true },
      { kind: 'string', key: 'customerId', size: 64, required: true },
      { kind: 'string', key: 'technicianId', size: 64, required: true },
      { kind: 'string', key: 'technicianName', size: 128, required: true },
      { kind: 'string', key: 'serviceCategory', size: 64, required: true },
      { kind: 'string', key: 'problemName', size: 128, required: true },
      { kind: 'string', key: 'area', size: 160, required: false, xdefault: '' },
      { kind: 'integer', key: 'finalPrice', required: true },
      { kind: 'string', key: 'completedAt', size: 40, required: false },
    ],
    indexes: [
      { key: 'idx_hist_requestId', type: TablesDBIndexType.Unique, columns: ['requestId'] },
      { key: 'idx_hist_customerId', type: TablesDBIndexType.Key, columns: ['customerId'] },
      { key: 'idx_hist_technicianId', type: TablesDBIndexType.Key, columns: ['technicianId'] },
    ],
  },
  {
    tableId: 'notifications',
    name: 'User Notifications',
    permissions: [],
    columns: [
      { kind: 'string', key: 'userId', size: 64, required: true },
      { kind: 'string', key: 'targetRole', size: 32, required: false },
      { kind: 'string', key: 'title', size: 160, required: true },
      { kind: 'text', key: 'message', required: true },
      { kind: 'string', key: 'notificationType', size: 32, required: false, xdefault: 'info' },
      { kind: 'string', key: 'level', size: 32, required: false, xdefault: 'info' },
      { kind: 'string', key: 'category', size: 32, required: false },
      { kind: 'string', key: 'eventType', size: 64, required: false },
      { kind: 'string', key: 'relatedRequestId', size: 64, required: false },
      { kind: 'string', key: 'conversationId', size: 64, required: false },
      { kind: 'string', key: 'assignmentId', size: 64, required: false },
      { kind: 'string', key: 'actionRoute', size: 64, required: false },
      { kind: 'boolean', key: 'isRead', required: false, xdefault: false },
      { kind: 'string', key: 'dedupeKey', size: 160, required: false },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
    ],
    indexes: [
      { key: 'idx_notif_userId', type: TablesDBIndexType.Key, columns: ['userId'] },
      { key: 'idx_notif_dedupeKey', type: TablesDBIndexType.Key, columns: ['dedupeKey'] },
      { key: 'idx_notif_createdAt', type: TablesDBIndexType.Key, columns: ['createdAt'] },
    ],
  },
  {
    tableId: 'admin_actions',
    name: 'Admin Audit Actions',
    permissions: [],
    columns: [
      { kind: 'string', key: 'adminId', size: 64, required: true },
      { kind: 'string', key: 'actionType', size: 64, required: true },
      { kind: 'string', key: 'targetUserId', size: 64, required: false },
      { kind: 'string', key: 'targetName', size: 128, required: false },
      { kind: 'string', key: 'targetRecordId', size: 64, required: false },
      { kind: 'text', key: 'summary', required: false },
      { kind: 'boolean', key: 'reversible', required: false, xdefault: true },
      { kind: 'text', key: 'actionData', required: false },
      { kind: 'text', key: 'previousData', required: false },
      { kind: 'string', key: 'previousAvailability', size: 32, required: false },
      { kind: 'boolean', key: 'undone', required: false, xdefault: false },
      { kind: 'string', key: 'undoneAt', size: 40, required: false },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
    ],
    indexes: [{ key: 'idx_admin_createdAt', type: TablesDBIndexType.Key, columns: ['createdAt'] }],
  },
  {
    tableId: 'conversations',
    name: 'FixNow Conversations',
    permissions: [],
    columns: [
      { kind: 'string', key: 'type', size: 32, required: true },
      { kind: 'string', key: 'requestId', size: 64, required: false },
      { kind: 'string', key: 'customerId', size: 64, required: false },
      { kind: 'string', key: 'technicianId', size: 64, required: true },
      { kind: 'string', key: 'supportStatus', size: 32, required: false },
      { kind: 'string', key: 'lastMessageAt', size: 40, required: true },
      { kind: 'string', key: 'createdAt', size: 40, required: true },
      { kind: 'string', key: 'updatedAt', size: 40, required: true },
    ],
    indexes: [
      { key: 'idx_conv_type', type: TablesDBIndexType.Key, columns: ['type'] },
      { key: 'idx_conv_requestId', type: TablesDBIndexType.Key, columns: ['requestId'] },
      { key: 'idx_conv_technicianId', type: TablesDBIndexType.Key, columns: ['technicianId'] },
    ],
  },
  {
    tableId: 'conversation_participants',
    name: 'FixNow Conversation Participants',
    permissions: [],
    columns: [
      { kind: 'string', key: 'conversationId', size: 64, required: true },
      { kind: 'string', key: 'userId', size: 64, required: true },
      { kind: 'string', key: 'role', size: 32, required: true },
      { kind: 'string', key: 'lastReadAt', size: 40, required: false },
      { kind: 'string', key: 'joinedAt', size: 40, required: true },
      { kind: 'string', key: 'removedAt', size: 40, required: false },
    ],
    indexes: [
      {
        key: 'idx_convp_conversation_user',
        type: TablesDBIndexType.Unique,
        columns: ['conversationId', 'userId'],
      },
      { key: 'idx_convp_userId', type: TablesDBIndexType.Key, columns: ['userId'] },
    ],
  },
  {
    tableId: 'conversation_messages',
    name: 'FixNow Conversation Messages',
    permissions: [],
    columns: [
      { kind: 'string', key: 'conversationId', size: 64, required: true },
      { kind: 'string', key: 'senderId', size: 64, required: true },
      { kind: 'string', key: 'senderRole', size: 32, required: true },
      { kind: 'text', key: 'body', required: true },
      { kind: 'string', key: 'attachmentIds', size: 64, required: true, array: true },
      { kind: 'string', key: 'createdAt', size: 40, required: true },
    ],
    indexes: [
      {
        key: 'idx_convm_conversation_createdAt',
        type: TablesDBIndexType.Key,
        columns: ['conversationId', 'createdAt'],
      },
    ],
  },
  {
    tableId: 'live_tracking_locations',
    name: 'Live GPS Tracking Locations',
    permissions: [Permission.create(Role.users())],
    columns: [
      { kind: 'string', key: 'requestId', size: 64, required: true },
      { kind: 'string', key: 'role', size: 32, required: true },
      { kind: 'string', key: 'technicianId', size: 64, required: false },
      { kind: 'string', key: 'customerId', size: 64, required: false },
      { kind: 'float', key: 'latitude', required: true },
      { kind: 'float', key: 'longitude', required: true },
      { kind: 'float', key: 'speed', required: false },
      { kind: 'float', key: 'heading', required: false },
      { kind: 'float', key: 'accuracy', required: false, xdefault: 0 },
      { kind: 'boolean', key: 'sharingActive', required: false, xdefault: true },
      { kind: 'string', key: 'recordedAt', size: 40, required: false },
    ],
    indexes: [
      { key: 'idx_loc_requestId', type: TablesDBIndexType.Key, columns: ['requestId'] },
      { key: 'idx_loc_role', type: TablesDBIndexType.Key, columns: ['requestId', 'role'] },
    ],
  },
  {
    tableId: 'route_sessions',
    name: 'Active Route Sessions',
    permissions: [Permission.create(Role.users())],
    columns: [
      { kind: 'string', key: 'requestId', size: 64, required: true },
      { kind: 'integer', key: 'distance', required: false, xdefault: 0 },
      { kind: 'integer', key: 'estimatedDuration', required: false, xdefault: 0 },
      { kind: 'string', key: 'estimatedArrival', size: 64, required: false },
      { kind: 'mediumtext', key: 'routePolyline', required: false },
      { kind: 'string', key: 'trackingStatus', size: 32, required: false, xdefault: 'idle' },
      { kind: 'integer', key: 'routeVersion', required: false, xdefault: 1 },
      { kind: 'string', key: 'algorithm', size: 32, required: false, xdefault: 'astar' },
      { kind: 'string', key: 'graphStatus', size: 40, required: false },
      { kind: 'string', key: 'note', size: 500, required: false },
      { kind: 'string', key: 'startedAt', size: 40, required: false },
      { kind: 'string', key: 'updatedAt', size: 40, required: false },
    ],
    indexes: [{ key: 'idx_route_requestId', type: TablesDBIndexType.Unique, columns: ['requestId'] }],
  },
  {
    tableId: 'push_device_tokens',
    name: 'Push Device Tokens',
    permissions: [Permission.create(Role.users())],
    columns: [
      { kind: 'string', key: 'userId', size: 64, required: true },
      { kind: 'string', key: 'role', size: 32, required: true },
      { kind: 'string', key: 'deviceToken', size: 512, required: true },
      { kind: 'string', key: 'platform', size: 32, required: true },
      { kind: 'string', key: 'deviceLabel', size: 128, required: false },
      { kind: 'boolean', key: 'enabled', required: false, xdefault: true },
      { kind: 'string', key: 'createdAt', size: 40, required: false },
      { kind: 'string', key: 'updatedAt', size: 40, required: false },
    ],
    indexes: [{ key: 'idx_push_userId', type: TablesDBIndexType.Key, columns: ['userId'] }],
  },
  {
    tableId: 'local_migration_records',
    name: 'Local Storage Migration Records',
    permissions: [Permission.create(Role.users())],
    columns: [
      { kind: 'string', key: 'userId', size: 64, required: true },
      { kind: 'string', key: 'legacyUserId', size: 80, required: true },
      { kind: 'string', key: 'legacyEmail', size: 255, required: true },
      { kind: 'string', key: 'migrationVersion', size: 32, required: false, xdefault: 'v1' },
      { kind: 'integer', key: 'migratedRecordCount', required: false, xdefault: 0 },
      { kind: 'text', key: 'migratedCountsJson', required: false },
      { kind: 'string', key: 'migrationStatus', size: 32, required: false, xdefault: 'completed' },
      { kind: 'string', key: 'completedAt', size: 40, required: false },
    ],
    indexes: [
      {
        key: 'idx_mig_user_legacy',
        type: TablesDBIndexType.Unique,
        columns: ['userId', 'legacyUserId'],
      },
    ],
  },
];

async function createColumn(tablesDB, tableId, col) {
  const base = {
    databaseId,
    tableId,
    key: col.key,
    required: Boolean(col.required),
    ...(col.array ? { array: true } : {}),
  };
  if (!col.required && col.xdefault !== undefined) {
    base.xdefault = col.xdefault;
  }

  switch (col.kind) {
    case 'string':
      return tablesDB.createStringColumn({ ...base, size: col.size });
    case 'text':
      return tablesDB.createTextColumn(base);
    case 'mediumtext':
      return tablesDB.createMediumtextColumn(base);
    case 'integer':
      return tablesDB.createIntegerColumn({
        ...base,
        ...(col.min !== undefined ? { min: col.min } : {}),
        ...(col.max !== undefined ? { max: col.max } : {}),
      });
    case 'float':
      return tablesDB.createFloatColumn(base);
    case 'boolean':
      return tablesDB.createBooleanColumn(base);
    default:
      throw new Error(`Unsupported column kind: ${col.kind}`);
  }
}

async function provision() {
  if (!endpoint || !projectId || !apiKey) {
    console.error(
      'Missing required server environment variables: APPWRITE_ENDPOINT (or VITE_APPWRITE_ENDPOINT), APPWRITE_PROJECT_ID (or VITE_APPWRITE_PROJECT_ID), and APPWRITE_API_KEY.'
    );
    process.exit(1);
  }

  const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
  const tablesDB = new TablesDB(client);
  const storage = new Storage(client);
  const functions = new Functions(client);

  console.log(`Provisioning Appwrite database "${databaseId}" at ${endpoint}...`);
  await ignoreExisting(
    () => tablesDB.create({ databaseId, name: 'FixNow Cloud Database', enabled: true }),
    `database:${databaseId}`
  );

  for (const tbl of TABLE_DEFINITIONS) {
    console.log(`Creating table "${tbl.tableId}"...`);
    await ignoreExisting(
      () =>
        tablesDB.createTable({
          databaseId,
          tableId: tbl.tableId,
          name: tbl.name,
          permissions: tbl.permissions,
          rowSecurity: true,
          enabled: true,
        }),
      `table:${tbl.tableId}`
    );

    for (const col of tbl.columns) {
      await ignoreExisting(
        () => createColumn(tablesDB, tbl.tableId, col),
        `column:${tbl.tableId}.${col.key}`
      );
    }

    await waitForColumnsReady(
      tablesDB,
      tbl.tableId,
      tbl.columns.map((c) => c.key)
    );

    for (const idx of tbl.indexes) {
      await ignoreExisting(
        () =>
          tablesDB.createIndex({
            databaseId,
            tableId: tbl.tableId,
            key: idx.key,
            type: idx.type,
            columns: idx.columns,
          }),
        `index:${tbl.tableId}.${idx.key}`
      );
    }
  }

  console.log('Provisioning Appwrite Storage buckets...');
  await ignoreExisting(
    () =>
      storage.createBucket({
        bucketId: avatarsBucketId,
        name: 'FixNow Profile Avatars',
        permissions: [Permission.read(Role.users()), Permission.create(Role.users())],
        fileSecurity: true,
        enabled: true,
        maximumFileSize: 5 * 1024 * 1024,
        allowedFileExtensions: ['jpg', 'jpeg', 'png', 'webp'],
      }),
    `bucket:${avatarsBucketId}`
  );

  await ignoreExisting(
    () =>
      storage.createBucket({
        bucketId: attachmentsBucketId,
        name: 'FixNow CNIC & Service Attachments',
        permissions: [Permission.create(Role.users())],
        fileSecurity: true,
        enabled: true,
        maximumFileSize: 5 * 1024 * 1024,
        allowedFileExtensions: ['jpg', 'jpeg', 'png', 'webp'],
      }),
    `bucket:${attachmentsBucketId}`
  );

  console.log(`Registering Appwrite Function "${functionId}"...`);
  await ignoreExisting(
    () =>
      functions.create({
        functionId,
        name: 'FixNow Privileged Operations',
        runtime: 'node-22',
        execute: [Role.any()],
        timeout: 30,
        enabled: true,
        logging: true,
        entrypoint: 'src/main.js',
        commands: 'npm install',
      }),
    `function:${functionId}`
  );

  console.log('\nProvisioning complete!');
  console.log('Existing tables and row permissions are not migrated by this provisioning script.');
  console.log('Next step: deploy appwrite-functions/fixnow-operations and set function variables:');
  console.log('  APPWRITE_FUNCTION_API_ENDPOINT, APPWRITE_FUNCTION_PROJECT_ID, APPWRITE_API_KEY, APPWRITE_DATABASE_ID');
  console.log('Bootstrap an administrator out of band: assign the server-managed "admin" label, then sign in.');
}

provision().catch((err) => {
  console.error('Appwrite provisioning failed:', err);
  process.exit(1);
});
