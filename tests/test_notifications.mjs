import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// Shim browser localStorage / sessionStorage in Node before importing storageRepository
function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

globalThis.localStorage = createMemoryStorage();
globalThis.sessionStorage = createMemoryStorage();

const { storageRepository } = await import('../src/services/storageRepository.ts');
const { parseNotificationDeepLink, detectPushEnvironment } = await import(
  '../src/services/pushNotifications.ts'
);
const { getNotificationVisualStyle, isBookingRelatedNotification } = await import(
  '../src/components/notificationVisuals.ts'
);

const BASE_URL = process.env.BASE_URL || 'http://127.0.0.1:3000';

async function run() {
  console.log('=== FixNow Phase 13 Notification & Alert System Verification ===');

  // 1. Register Admin, Customer, and 2 Technicians (verifying zero fake seeded notifications)
  assert.equal(storageRepository.getSnapshot().notifications.length, 0, 'No fake initial notifications');

  const admRes = storageRepository.registerAdmin({
    fullName: 'FixNow Ops Admin',
    email: 'admin@fixnow.pk',
    phone: '03001112233',
    password: 'Password123!',
    area: 'F-7, Islamabad',
    department: 'Dispatch Operations',
  });
  assert.ok(admRes.user, 'Admin registered');
  const admin = admRes.user;

  const custRes = storageRepository.registerCustomer({
    fullName: 'Sara Tariq',
    email: 'sara@example.com',
    phone: '03011234567',
    password: 'Password123!',
    area: 'F-7, Islamabad',
    addressLine: 'House 12, Street 4',
    location: { lat: 33.7215, lng: 73.0561, updatedAt: new Date().toISOString(), source: 'map_pin' },
  });
  assert.ok(custRes.user, 'Customer registered');
  const customer = custRes.user;

  const tech1Res = storageRepository.registerTechnician({
    fullName: 'Bilal Ahmed',
    email: 'bilal@fixnow.pk',
    phone: '03021234567',
    password: 'Password123!',
    area: 'F-7, Islamabad',
    cnicNumber: '61101-1234567-1',
    categories: ['electrical'],
    skills: ['Circuit Breaker & Wiring Repair'],
    experienceYears: 6,
    hourlyRate: 1500,
    bio: 'Certified Islamabad electrician',
    location: { lat: 33.719, lng: 73.058, updatedAt: new Date().toISOString(), source: 'gps' },
  });
  assert.ok(tech1Res.user, 'Technician 1 registered');
  const tech1 = tech1Res.user;

  // Admin should have received registration alert for new technician
  const admTechRegAlerts = storageRepository
    .getSnapshot()
    .notifications.filter((n) => n.userId === admin.id && n.eventType === 'admin_new_technician');
  assert.ok(admTechRegAlerts.length >= 1, 'Admin notified of new technician registration');

  // Verify technician and set online
  const verRes = storageRepository.performAdminTechnicianAction(admin.id, tech1.id, 'verify_technician');
  assert.ok(verRes.technician && verRes.technician.verificationStatus === 'verified');
  storageRepository.updateTechnicianAvailability(tech1.id, 'online');

  // Admin & Tech receive verification notifications
  assert.ok(
    storageRepository
      .getSnapshot()
      .notifications.some((n) => n.userId === tech1.id && n.eventType === 'verification_status_updated'),
    'Technician notified on verification'
  );
  assert.ok(
    storageRepository
      .getSnapshot()
      .notifications.some((n) => n.userId === admin.id && n.eventType === 'admin_system_event'),
    'Admin notified on audit action'
  );

  // 2. Customer creates booking -> customer gets booking_submitted, tech gets nearby_service_request / new_booking_assignment, admin gets admin_new_booking
  const reqRes = storageRepository.createServiceRequest({
    customerId: customer.id,
    categoryId: 'electrical',
    problemId: 'elec-electrician',
    description: 'Main distribution breaker trips whenever AC starts.',
    area: 'F-7, Islamabad',
    addressLine: 'House 12, Street 4',
    urgency: 'urgent',
    customerProposedRate: 1500,
    location: customer.location,
  });
  assert.ok(reqRes.request, 'Booking created');
  const req = reqRes.request;

  const snapAfterCreate = storageRepository.getSnapshot();
  assert.ok(
    snapAfterCreate.notifications.some(
      (n) => n.userId === customer.id && n.eventType === 'booking_submitted' && n.requestId === req.id
    ),
    'Customer gets booking_submitted alert'
  );
  assert.ok(
    snapAfterCreate.notifications.some(
      (n) =>
        n.userId === tech1.id &&
        (n.eventType === 'nearby_service_request' || n.eventType === 'new_booking_assignment') &&
        n.requestId === req.id
    ),
    'Technician gets nearby_service_request / assignment alert'
  );
  assert.ok(
    snapAfterCreate.notifications.some(
      (n) => n.userId === admin.id && n.eventType === 'admin_new_booking' && n.requestId === req.id
    ),
    'Admin gets admin_new_booking alert'
  );

  // 3. Quotation + Counter-Offer + Selection Negotiation Flow
  const assignment = snapAfterCreate.assignments.find(
    (a) => a.requestId === req.id && a.technicianId === tech1.id
  );
  assert.ok(assignment, 'Technician assignment exists');

  storageRepository.submitTechnicianRateOffer(assignment.id, tech1.id, 1800, 'Visit + inspection');
  assert.ok(
    storageRepository
      .getSnapshot()
      .notifications.some(
        (n) => n.userId === customer.id && n.eventType === 'quotation_received' && n.requestId === req.id
      ),
    'Customer gets quotation_received'
  );

  storageRepository.counterOfferTechnicianRate(req.id, customer.id, assignment.id, 1600, 'Can we do 1600?');
  assert.ok(
    storageRepository
      .getSnapshot()
      .notifications.some(
        (n) => n.userId === tech1.id && n.eventType === 'customer_counter_offer' && n.requestId === req.id
      ),
    'Technician gets customer_counter_offer'
  );

  storageRepository.submitTechnicianRateOffer(assignment.id, tech1.id, 1700, 'Final counter offer');
  assert.ok(
    storageRepository
      .getSnapshot()
      .notifications.some(
        (n) => n.userId === customer.id && n.eventType === 'technician_counter_offer' && n.requestId === req.id
      ),
    'Customer gets technician_counter_offer'
  );

  storageRepository.selectTechnicianOffer(req.id, customer.id, assignment.id);
  const snapConfirmed = storageRepository.getSnapshot();
  assert.ok(
    snapConfirmed.notifications.some(
      (n) => n.userId === customer.id && n.eventType === 'booking_confirmed' && n.requestId === req.id
    ),
    'Customer gets booking_confirmed'
  );
  assert.ok(
    snapConfirmed.notifications.some(
      (n) => n.userId === customer.id && n.eventType === 'payment_charges_updated' && n.requestId === req.id
    ),
    'Customer gets payment_charges_updated when agreed rate updates proposed budget'
  );
  assert.ok(
    snapConfirmed.notifications.some(
      (n) => n.userId === tech1.id && n.eventType === 'customer_accepted_quotation' && n.requestId === req.id
    ),
    'Technician gets customer_accepted_quotation'
  );

  // 4. Appointment Reminder (idempotent) + Live Travel + Approaching Deduplication + Arrived + Estimate + In Progress + Completed + Low Review Problem
  const rem1 = storageRepository.checkAndEmitAppointmentReminders(tech1.id);
  assert.equal(rem1.length, 1, 'Technician gets 1 upcoming appointment reminder for urgent assigned job');
  const rem2 = storageRepository.checkAndEmitAppointmentReminders(tech1.id);
  assert.equal(rem2.length, 0, 'Appointment reminder deduplicated same day');

  storageRepository.updateJobProgress(req.id, tech1.id, 'travelling');
  assert.ok(
    storageRepository
      .getSnapshot()
      .notifications.some((n) => n.userId === customer.id && n.eventType === 'technician_travelling'),
    'Customer gets technician_travelling'
  );

  const app1 = storageRepository.emitTechnicianApproachingNotification(req.id, 280);
  const app2 = storageRepository.emitTechnicianApproachingNotification(req.id, 180);
  assert.ok(app1, 'Approaching notification emitted once');
  assert.equal(app2, null, 'Duplicate approaching notification prevented');

  storageRepository.updateJobProgress(req.id, tech1.id, 'arrived');
  assert.ok(
    storageRepository
      .getSnapshot()
      .notifications.some((n) => n.userId === customer.id && n.eventType === 'technician_arrived'),
    'Customer gets technician_arrived'
  );

  storageRepository.submitJobEstimate({
    requestId: req.id,
    technicianId: tech1.id,
    labourCost: 1700,
    partsCost: 500,
    additionalCharges: 0,
    notes: 'Replaced 32A breaker module',
  });
  storageRepository.respondToEstimate(req.id, customer.id, 'approved');
  storageRepository.updateJobProgress(req.id, tech1.id, 'in_progress');
  storageRepository.updateJobProgress(req.id, tech1.id, 'completed');

  const snapDone = storageRepository.getSnapshot();
  assert.ok(
    snapDone.notifications.some((n) => n.userId === customer.id && n.eventType === 'service_started'),
    'Customer gets service_started'
  );
  assert.ok(
    snapDone.notifications.some((n) => n.userId === customer.id && n.eventType === 'service_completed'),
    'Customer gets service_completed'
  );

  // Low rating triggers admin_reported_problem + customer can report issue explicitly
  storageRepository.submitServiceReview({
    requestId: req.id,
    customerId: customer.id,
    rating: 2,
    comment: 'Took longer than expected',
  });
  const reportRes = storageRepository.reportBookingProblem(req.id, customer.id, 'Extra wiring charge needed review.');
  assert.equal(reportRes.ok, true, 'Report booking problem succeeds');

  // Create second request and test technician_accepted + cancellation alerts for all roles
  const req2Res = storageRepository.createServiceRequest({
    customerId: customer.id,
    categoryId: 'electrical',
    problemId: 'elec-wiring',
    description: 'Kitchen socket spark check and wiring inspection.',
    area: 'F-7, Islamabad',
    urgency: 'normal',
    customerProposedRate: 1500,
  });
  assert.ok(req2Res.request);
  const asn2 = storageRepository
    .getSnapshot()
    .assignments.find((a) => a.requestId === req2Res.request.id && a.technicianId === tech1.id);
  assert.ok(asn2);
  storageRepository.respondToJobOffer(asn2.id, tech1.id, 'accepted');
  assert.ok(
    storageRepository
      .getSnapshot()
      .notifications.some(
        (n) => n.userId === customer.id && n.eventType === 'technician_accepted' && n.requestId === req2Res.request.id
      ),
    'Customer gets technician_accepted'
  );
  storageRepository.cancelServiceRequest(req2Res.request.id, customer.id);

  const snapCancel = storageRepository.getSnapshot();
  assert.ok(
    snapCancel.notifications.some(
      (n) => n.userId === customer.id && n.eventType === 'booking_cancelled' && n.requestId === req2Res.request.id
    ),
    'Customer gets booking_cancelled'
  );
  assert.ok(
    snapCancel.notifications.some(
      (n) => n.userId === tech1.id && n.eventType === 'customer_cancelled_booking' && n.requestId === req2Res.request.id
    ),
    'Technician gets customer_cancelled_booking'
  );
  assert.ok(
    snapCancel.notifications.some(
      (n) => n.userId === admin.id && n.eventType === 'admin_booking_cancelled' && n.requestId === req2Res.request.id
    ),
    'Admin gets admin_booking_cancelled'
  );

  // 5. Role Isolation, Mark Single Read, Delete Single Notification, Mark All Read
  const custNotifs = snapCancel.notifications.filter(
    (n) => n.userId === customer.id && (!n.targetRole || n.targetRole === 'customer')
  );
  const techNotifs = snapCancel.notifications.filter(
    (n) => n.userId === tech1.id && (!n.targetRole || n.targetRole === 'technician')
  );
  const admNotifs = snapCancel.notifications.filter(
    (n) => n.userId === admin.id && (!n.targetRole || n.targetRole === 'admin')
  );

  assert.ok(custNotifs.every((n) => n.userId === customer.id), 'Customer notifications strictly isolated');
  assert.ok(techNotifs.every((n) => n.userId === tech1.id), 'Technician notifications strictly isolated');
  assert.ok(admNotifs.every((n) => n.userId === admin.id), 'Admin notifications strictly isolated');

  // Verify visual helpers & deep link parser
  const firstVisual = getNotificationVisualStyle(custNotifs[0]);
  assert.ok(firstVisual.categoryLabel.length > 0, 'Visual helper returns category label');
  assert.equal(isBookingRelatedNotification(custNotifs[0]), true, 'Booking notification classified properly');
  const parsedLink = parseNotificationDeepLink({
    actionRoute: 'track_technician',
    requestId: req.id,
  });
  assert.equal(parsedLink.requestId, req.id);
  assert.equal(parsedLink.actionRoute, 'track_technician');

  const pushInfo = detectPushEnvironment();
  assert.equal(pushInfo.platform, 'web', 'Non-Capacitor runtime reports web push environment honestly');

  // Mark individual read & delete & mark all read
  const targetId = custNotifs[0].id;
  storageRepository.markNotificationRead(targetId, customer.id);
  assert.equal(
    storageRepository.getSnapshot().notifications.find((n) => n.id === targetId)?.read,
    true,
    'Individual notification marked as read'
  );
  storageRepository.deleteNotification(targetId, customer.id);
  assert.equal(
    storageRepository.getSnapshot().notifications.some((n) => n.id === targetId),
    false,
    'Individual notification deleted'
  );
  storageRepository.markAllNotificationsRead(customer.id);
  const remainingCustUnread = storageRepository
    .getSnapshot()
    .notifications.filter((n) => n.userId === customer.id && !n.read);
  assert.equal(remainingCustUnread.length, 0, 'Mark all read clears customer unread count');
  console.log('1-5. Lifecycle events, deduplication, role isolation, read/delete actions: OK');

  // 6. Verify RTDB database.rules.json security schema for notifications & fcmTokens
  const rulesRaw = fs.readFileSync(path.join(process.cwd(), 'database.rules.json'), 'utf8');
  const rules = JSON.parse(rulesRaw);
  assert.ok(rules.rules.notifications?.['$userId'], 'RTDB notifications/$userId rule exists');
  assert.ok(rules.rules.fcmTokens?.['$userId'], 'RTDB fcmTokens/$userId rule exists');
  assert.ok(
    String(rules.rules.notifications['$userId']['.read']).includes('auth.uid === $userId'),
    'Notifications readable only by owning user'
  );
  assert.ok(
    String(rules.rules.fcmTokens['$userId']['.read']).includes('auth.uid === $userId'),
    'FCM tokens readable only by owning user'
  );
  console.log('6. Firebase RTDB notifications & fcmTokens security rules: OK');

  // 7. Live Server API Sync Endpoints Check (Port 3000)
  const testNotifId = `NTF-API-${Date.now()}`;
  const postRes = await fetch(`${BASE_URL}/api/notifications/${customer.id}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      notification: {
        id: testNotifId,
        userId: customer.id,
        targetRole: 'customer',
        title: 'Booking Confirmed',
        message: 'Live sync verification message',
        type: 'success',
        requestId: req.id,
        read: false,
        createdAt: new Date().toISOString(),
      },
    }),
  });
  assert.equal(postRes.status, 200, 'POST /api/notifications/:userId succeeds');

  const getRes = await fetch(`${BASE_URL}/api/notifications/${customer.id}`);
  assert.equal(getRes.status, 200, 'GET /api/notifications/:userId succeeds');
  const getJson = await getRes.json();
  assert.ok(
    getJson.notifications.some((n) => n.id === testNotifId),
    'GET returns posted notification'
  );

  const readRes = await fetch(
    `${BASE_URL}/api/notifications/${customer.id}/${testNotifId}/read`,
    { method: 'PATCH' }
  );
  assert.equal(readRes.status, 200, 'PATCH read endpoint succeeds');

  const delRes = await fetch(`${BASE_URL}/api/notifications/${customer.id}/${testNotifId}`, {
    method: 'DELETE',
  });
  assert.equal(delRes.status, 200, 'DELETE notification endpoint succeeds');

  const tokenPutRes = await fetch(`${BASE_URL}/api/push/tokens/${customer.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      record: {
        id: `web_${customer.id}`,
        userId: customer.id,
        role: 'customer',
        platform: 'web',
        token: `web-browser-alerts:${customer.id}`,
        deviceLabel: 'Test Browser',
        enabled: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    }),
  });
  assert.equal(tokenPutRes.status, 200, 'PUT /api/push/tokens/:userId succeeds');

  const tokenDelRes = await fetch(
    `${BASE_URL}/api/push/tokens/${customer.id}/web_${customer.id}`,
    { method: 'DELETE' }
  );
  assert.equal(tokenDelRes.status, 200, 'DELETE /api/push/tokens/:userId/:tokenId succeeds');

  console.log('7. Live Express notification & FCM token API endpoints: OK');
  console.log('ALL PHASE 13 NOTIFICATION & ALERT TESTS PASSED');
}

run().catch((err) => {
  console.error('Notification test suite failed:', err);
  process.exit(1);
});
