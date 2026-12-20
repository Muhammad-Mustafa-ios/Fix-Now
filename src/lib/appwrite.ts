import { Account, Client, Functions, ID, Realtime, Storage, TablesDB } from 'appwrite';

const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env ?? {};

const endpoint = (env.VITE_APPWRITE_ENDPOINT || '').trim();
const projectId = (env.VITE_APPWRITE_PROJECT_ID || '').trim();
const databaseId = (env.VITE_APPWRITE_DATABASE_ID || '6b2434c00038e0f9e6f6').trim();
const avatarsBucketId = (env.VITE_APPWRITE_AVATARS_BUCKET_ID || 'fixnow_avatars').trim();
const attachmentsBucketId = (env.VITE_APPWRITE_ATTACHMENTS_BUCKET_ID || 'fixnow_attachments').trim();
const verificationDocumentsBucketId = (
  env.VITE_APPWRITE_VERIFICATION_DOCUMENTS_BUCKET_ID || 'fixnow_verification_documents'
).trim();
const operationsFunctionId = (env.VITE_APPWRITE_FUNCTION_ID || 'fixnow-operations').trim();

export const isAppwriteConfigured = Boolean(endpoint && projectId && databaseId);

export const appwriteConfigStatus = {
  configured: isAppwriteConfigured,
  missingVars: [
    ...(!endpoint ? ['VITE_APPWRITE_ENDPOINT'] : []),
    ...(!projectId ? ['VITE_APPWRITE_PROJECT_ID'] : []),
    ...(!databaseId ? ['VITE_APPWRITE_DATABASE_ID'] : []),
  ],
};

export const APPWRITE_IDS = {
  databaseId,
  buckets: {
    avatars: avatarsBucketId,
    attachments: attachmentsBucketId,
    verificationDocuments: verificationDocumentsBucketId,
  },
  functions: {
    operations: operationsFunctionId,
  },
  tables: {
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
  },
} as const;

export const client: Client | null = isAppwriteConfigured
  ? new Client().setEndpoint(endpoint).setProject(projectId)
  : null;

export const account: Account | null = client ? new Account(client) : null;
export const tablesDB: TablesDB | null = client ? new TablesDB(client) : null;
export const storage: Storage | null = client ? new Storage(client) : null;
export const functions: Functions | null = client ? new Functions(client) : null;
export const realtime: Realtime | null = client ? new Realtime(client) : null;

export function getAppwriteClient(): Client {
  if (!client) {
    throw new Error(
      'Appwrite is not configured. Set VITE_APPWRITE_ENDPOINT, VITE_APPWRITE_PROJECT_ID, and VITE_APPWRITE_DATABASE_ID in your environment.'
    );
  }
  return client;
}

export function getAccount(): Account {
  if (!account) {
    getAppwriteClient();
  }
  return account!;
}

export function getTablesDB(): TablesDB {
  if (!tablesDB) {
    getAppwriteClient();
  }
  return tablesDB!;
}

export function getStorage(): Storage {
  if (!storage) {
    getAppwriteClient();
  }
  return storage!;
}

export function getFunctions(): Functions {
  if (!functions) {
    getAppwriteClient();
  }
  return functions!;
}

export function getRealtime(): Realtime {
  if (!realtime) {
    getAppwriteClient();
  }
  return realtime!;
}

/**
 * Generates an Appwrite-safe row/file ID (max 36 chars, alphanumeric/period/hyphen/underscore, starts with alphanumeric).
 */
export function makeAppwriteId(prefix = 'fn', seed?: string): string {
  const cleanPrefix = prefix.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'fn';
  if (!seed) {
    const raw = `${cleanPrefix}_${ID.unique()}`;
    return raw.slice(0, 36);
  }
  // Deterministic compact hash for deduplicated IDs <= 36 chars
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i += 1) {
    const ch = seed.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(36);
  const part2 = (h2 >>> 0).toString(36);
  const tail = seed.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 14);
  return `${cleanPrefix}_${part1}${part2}_${tail}`.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 36);
}
