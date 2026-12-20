import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
    get length() {
      return map.size;
    },
    key: (i) => Array.from(map.keys())[i] ?? null,
  };
}

globalThis.localStorage = createMemoryStorage();
globalThis.sessionStorage = createMemoryStorage();
globalThis.window = {
  location: { origin: 'http://localhost:3000', search: '', pathname: '/', hash: '' },
};

const { parseNotificationDeepLink, detectPushEnvironment } = await import(
  '../src/services/pushNotifications.ts'
);
const { getNotificationVisualStyle, isBookingRelatedNotification } = await import(
  '../src/components/notificationVisuals.ts'
);
const { inspectLegacyLocalStorageForUser, LEGACY_STORE_KEY } = await import(
  '../src/services/localStorageMigration.ts'
);

async function run() {
  console.log('=== FixNow Cloud Notification, Migration & Security Verification ===');

  // 1. Visual classification & deep-link parsing for notification events
  const sampleNotifs = [
    {
      id: 'NTF-1',
      userId: 'usr-1',
      targetRole: 'customer',
      title: 'Technician Travelling',
      message: 'Your technician is on the way.',
      type: 'info',
      category: 'tracking',
      eventType: 'technician_travelling',
      requestId: 'REQ-1001',
      actionRoute: 'track_technician',
      read: false,
      createdAt: new Date().toISOString(),
    },
    {
      id: 'NTF-2',
      userId: 'usr-1',
      targetRole: 'customer',
      title: 'Quotation Received',
      message: 'Rs. 1,500 quotation submitted.',
      type: 'success',
      category: 'quotation',
      eventType: 'quotation_received',
      requestId: 'REQ-1001',
      actionRoute: 'technician_quotations',
      read: true,
      createdAt: new Date().toISOString(),
    },
  ];

  for (const notif of sampleNotifs) {
    const visual = getNotificationVisualStyle(notif);
    assert.ok(visual.categoryLabel.length > 0, `Category label missing for ${notif.id}`);
    assert.equal(
      isBookingRelatedNotification(notif),
      true,
      `Notification ${notif.id} should be booking-related`
    );
  }

  const parsedLink = parseNotificationDeepLink({
    actionRoute: 'track_technician',
    requestId: 'REQ-1001',
  });
  assert.equal(parsedLink.requestId, 'REQ-1001');
  assert.equal(parsedLink.actionRoute, 'track_technician');

  const pushInfo = detectPushEnvironment();
  assert.equal(pushInfo.platform, 'web');
  console.log('1. Notification visuals, deep links, and push environment helpers: OK');

  // 2. Email-matched localStorage migration inspection & cross-account isolation
  const legacyPayload = {
    users: [
      {
        id: 'CUST-LEGACY-1',
        role: 'customer',
        fullName: 'Sara Tariq',
        email: 'sara@example.com',
        phone: '03011234567',
        area: 'F-7, Islamabad',
        addressLine: 'House 12, Street 4',
        savedAddresses: [
          {
            id: 'ADDR-1',
            label: 'Home',
            houseOrApartment: 'House 12',
            streetAndArea: 'Street 4, F-7',
            city: 'Islamabad',
            fullAddressLine: 'House 12, Street 4, F-7, Islamabad',
          },
        ],
        createdAt: new Date().toISOString(),
      },
      {
        id: 'CUST-LEGACY-2',
        role: 'customer',
        fullName: 'Ali Raza',
        email: 'ali@example.com',
        phone: '03009876543',
        area: 'DHA Phase 5, Lahore',
        createdAt: new Date().toISOString(),
      },
    ],
    requests: [
      {
        id: 'REQ-OLD-1',
        customerId: 'CUST-LEGACY-1',
        customerName: 'Sara Tariq',
        categoryId: 'electrical',
        problemId: 'elec-electrician',
        problemName: 'Breaker Repair',
        description: 'Main breaker tripping repeatedly',
        area: 'F-7, Islamabad',
        urgency: 'normal',
        status: 'completed',
        statusHistory: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'REQ-OLD-ALI',
        customerId: 'CUST-LEGACY-2',
        customerName: 'Ali Raza',
        categoryId: 'plumbing',
        problemId: 'plumb-leak',
        problemName: 'Pipe Leak',
        description: 'Kitchen sink pipe leaking',
        area: 'DHA Phase 5, Lahore',
        urgency: 'normal',
        status: 'completed',
        statusHistory: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'REQ-ORPHAN',
        customerId: 'UNKNOWN-USER',
        customerName: 'Orphan',
        categoryId: 'plumbing',
        problemId: 'plumb-leak',
        problemName: 'Orphan Pipe',
        description: 'Unowned record',
        area: 'Lahore',
        urgency: 'normal',
        status: 'completed',
        statusHistory: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    notifications: [
      {
        id: 'NTF-OLD-1',
        userId: 'CUST-LEGACY-1',
        title: 'Old Booking Confirmed',
        message: 'Legacy confirmed alert',
        type: 'success',
        read: false,
        createdAt: new Date().toISOString(),
      },
      {
        id: 'NTF-OLD-ALI',
        userId: 'CUST-LEGACY-2',
        title: 'Ali Alert',
        message: 'Must not leak to Sara',
        type: 'info',
        read: false,
        createdAt: new Date().toISOString(),
      },
    ],
  };

  globalThis.localStorage.setItem(LEGACY_STORE_KEY, JSON.stringify(legacyPayload));
  globalThis.localStorage.setItem(
    'fixnow_favorite_services_CUST-LEGACY-1',
    JSON.stringify(['elec-electrician', 'plumb-leak'])
  );

  const inspection = await inspectLegacyLocalStorageForUser({
    id: 'uuid-sara-cloud',
    role: 'customer',
    fullName: 'Sara Tariq',
    email: 'SARA@example.com',
    phone: '',
    area: '',
    createdAt: new Date().toISOString(),
  });

  assert.equal(inspection.hasLegacyData, true);
  assert.equal(inspection.matchedLegacyUser?.id, 'CUST-LEGACY-1');
  assert.equal(inspection.eligibleCounts.requests, 1, 'Only Sara requests eligible');
  assert.equal(inspection.eligibleCounts.addresses, 1, 'Only Sara addresses eligible');
  assert.equal(inspection.eligibleCounts.notifications, 1, 'Only Sara notifications eligible');
  assert.equal(inspection.eligibleCounts.favorites, 2, 'Only Sara favorites eligible');
  assert.deepEqual(inspection.otherAccountEmails, ['ali@example.com']);
  assert.equal(inspection.unownedRequestCount, 1);
  assert.ok(
    globalThis.localStorage.getItem(LEGACY_STORE_KEY),
    'Inspection must never mutate or delete original localStorage backup'
  );
  console.log('2. Email-matched localStorage migration inspection & isolation: OK');

  // 3. Verify Appwrite TablesDB schema (17 tables), server functions, .env.example, and zero secret/Supabase exposure in src/
  const setupScriptPath = path.join(process.cwd(), 'scripts/setup-appwrite.mjs');
  const setupScript = fs.readFileSync(setupScriptPath, 'utf8');
  const expectedTables = [
    'profiles',
    'technician_profiles',
    'customer_addresses',
    'user_preferences',
    'service_requests',
    'job_assignments',
    'service_reviews',
    'service_history',
    'notifications',
    'admin_actions',
    'conversations',
    'conversation_participants',
    'conversation_messages',
    'live_tracking_locations',
    'route_sessions',
    'push_device_tokens',
    'local_migration_records',
  ];
  for (const tbl of expectedTables) {
    assert.ok(
      setupScript.includes(`tableId: '${tbl}'`),
      `Appwrite schema missing table definition: ${tbl}`
    );
  }
  assert.equal(expectedTables.length, 17);
  const definitionFor = (tableId) => {
    const start = setupScript.indexOf(`tableId: '${tableId}'`);
    const end = setupScript.indexOf('\n  {', start + 1);
    return setupScript.slice(start, end === -1 ? undefined : end);
  };
  for (const tableId of [
    'conversations',
    'conversation_participants',
    'conversation_messages',
  ]) {
    assert.ok(
      definitionFor(tableId).includes('permissions: [],'),
      `${tableId} must remain accessible through authorized Function actions only`
    );
  }
  for (const column of [
    "key: 'type'",
    "key: 'requestId'",
    "key: 'customerId'",
    "key: 'technicianId'",
    "key: 'supportStatus'",
    "key: 'lastMessageAt'",
    "key: 'createdAt'",
    "key: 'updatedAt'",
    "key: 'conversationId'",
    "key: 'userId'",
    "key: 'role'",
    "key: 'lastReadAt'",
    "key: 'joinedAt'",
    "key: 'removedAt'",
    "key: 'senderId'",
    "key: 'senderRole'",
    "key: 'body'",
    "key: 'attachmentIds'",
  ]) {
    assert.ok(setupScript.includes(column), `Appwrite messaging schema missing ${column}`);
  }
  assert.ok(
    /key: 'idx_convp_conversation_user',\s*type: TablesDBIndexType.Unique/.test(setupScript),
    'Conversation participant membership must be unique'
  );
  assert.ok(
    setupScript.includes("key: 'idx_convm_conversation_createdAt'"),
    'Conversation messages need a chronological lookup index'
  );
  assert.ok(
    setupScript.includes("{ kind: 'string', key: 'conversationId', size: 64, required: false }"),
    'Notifications must support private conversation references'
  );
  assert.ok(
    setupScript.includes('rowSecurity: true'),
    'Appwrite TablesDB tables must enable rowSecurity: true'
  );

  const fnPath = path.join(process.cwd(), 'appwrite-functions/fixnow-operations/src/main.js');
  const fnSource = fs.readFileSync(fnPath, 'utf8');
  assert.ok(fnSource.includes('has_admin_account'), 'Single-admin bootstrap action missing in Appwrite Function');
  assert.ok(fnSource.includes('admin_technician_action'), 'Admin RBAC verification action missing in Appwrite Function');
  assert.ok(fnSource.includes('x-appwrite-user-id'), 'Appwrite Function must verify authenticated caller header');
  for (const action of [
    'get_or_create_booking_conversation',
    'create_technician_support_conversation',
    'list_conversations',
    'list_conversation_messages',
    'send_conversation_message',
    'mark_conversation_read',
    'admin_list_support_conversations',
  ]) {
    assert.ok(fnSource.includes(action), `Messaging Function action missing: ${action}`);
  }

  const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');
  assert.ok(
    envExample.includes('VITE_APPWRITE_ENDPOINT='),
    '.env.example must define VITE_APPWRITE_ENDPOINT'
  );
  assert.ok(
    envExample.includes('VITE_APPWRITE_PROJECT_ID='),
    '.env.example must define VITE_APPWRITE_PROJECT_ID'
  );
  assert.ok(
    envExample.includes('VITE_APPWRITE_DATABASE_ID='),
    '.env.example must define VITE_APPWRITE_DATABASE_ID'
  );
  assert.ok(!envExample.includes('VITE_SUPABASE'), '.env.example must not reference VITE_SUPABASE');
  assert.ok(!envExample.includes('VITE_FIREBASE'), '.env.example must not reference VITE_FIREBASE');

  const pkgJson = fs.readFileSync(path.join(process.cwd(), 'package.json'), 'utf8');
  assert.ok(!/firebase|supabase/i.test(pkgJson), 'package.json must not include firebase or supabase');

  const netlifyConfig = fs.readFileSync(path.join(process.cwd(), 'netlify.toml'), 'utf8');
  assert.ok(!/firebase|supabase/i.test(netlifyConfig), 'netlify.toml must not reference firebase or supabase');

  const srcDir = path.join(process.cwd(), 'src');
  const walkFiles = (dir) => {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.flatMap((entry) => {
      const fullPath = path.join(dir, entry.name);
      return entry.isDirectory() ? walkFiles(fullPath) : [fullPath];
    });
  };
  for (const filePath of walkFiles(srcDir)) {
    if (!/\.(ts|tsx|js|jsx)$/.test(filePath)) continue;
    const content = fs.readFileSync(filePath, 'utf8');
    assert.ok(
      !content.includes('APPWRITE_API_KEY') && !content.includes('service_role'),
      `Frontend file must never reference server secrets: ${filePath}`
    );
    assert.ok(
      !/supabase/i.test(content) && !/firebase/i.test(content),
      `Frontend file must not contain legacy Supabase or Firebase references: ${filePath}`
    );
  }
  console.log('3. Appwrite TablesDB schema (17 tables), Appwrite Functions RBAC, .env.example, and frontend key safety: OK');
  console.log('ALL CLOUD NOTIFICATION, MIGRATION & SECURITY CHECKS PASSED');
}

run().catch((err) => {
  console.error('Verification suite failed:', err);
  process.exit(1);
});
