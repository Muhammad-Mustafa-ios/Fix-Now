import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  isTechnicianEligibleForAdminReassignment,
  parseAdminBookingPagination,
  resolveAdminBookingTransition,
  validateAdminBookingReason,
} from '../appwrite-functions/fixnow-operations/src/security.js';

const mainSource = await readFile(
  new URL('../appwrite-functions/fixnow-operations/src/main.js', import.meta.url),
  'utf8'
);
const dashboardSource = await readFile(
  new URL('../src/screens/AdminDashboard.tsx', import.meta.url),
  'utf8'
);
const modalSource = await readFile(
  new URL('../src/components/AdminRequestModal.tsx', import.meta.url),
  'utf8'
);
const listAction = mainSource.slice(
  mainSource.indexOf("if (action === 'admin_list_bookings')"),
  mainSource.indexOf("if (action === 'admin_get_booking_details')")
);
const detailsAction = mainSource.slice(
  mainSource.indexOf("if (action === 'admin_get_booking_details')"),
  mainSource.indexOf("if (action === 'admin_cancel_booking' || action === 'admin_reassign_booking')")
);
const bookingActions = mainSource.slice(
  mainSource.indexOf("if (action === 'admin_cancel_booking' || action === 'admin_reassign_booking')"),
  mainSource.indexOf("if (action === 'admin_list_technicians')")
);

for (const status of ['submitted', 'searching', 'assigned', 'travelling', 'arrived', 'estimate_submitted', 'estimate_approved']) {
  assert.equal(resolveAdminBookingTransition('cancel_booking', status), 'cancelled');
}
for (const status of ['in_progress', 'completed', 'cancelled']) {
  assert.equal(resolveAdminBookingTransition('cancel_booking', status), null);
}
assert.equal(resolveAdminBookingTransition('reassign_booking', 'searching'), 'searching');
assert.equal(resolveAdminBookingTransition('reassign_booking', 'assigned'), 'searching');
assert.equal(resolveAdminBookingTransition('cancel_booking', 'invalid'), null);
assert.equal(resolveAdminBookingTransition('reassign_booking', 'invalid'), null);
for (const status of ['travelling', 'arrived', 'in_progress', 'completed', 'cancelled']) {
  assert.equal(resolveAdminBookingTransition('reassign_booking', status), null);
}

assert.equal(validateAdminBookingReason('   '), null);
assert.equal(validateAdminBookingReason('short'), 'short');
assert.equal(validateAdminBookingReason('x'.repeat(241)), null);
assert.deepEqual(parseAdminBookingPagination({}), { limit: 25, cursor: null });
assert.deepEqual(parseAdminBookingPagination({ limit: 50, cursor: 'cursor-id' }), {
  limit: 50,
  cursor: 'cursor-id',
});
assert.equal(parseAdminBookingPagination({ limit: 51 }), null);
assert.equal(parseAdminBookingPagination({ limit: true }), null);
assert.equal(parseAdminBookingPagination({ cursor: 'x'.repeat(37) }), null);

const eligibleTech = {
  availability: 'online',
  verificationStatus: 'verified',
};
const activeProfile = { role: 'technician', accountStatus: 'active' };
const verifiedLabels = ['technician', 'technician_verified'];
assert.equal(
  isTechnicianEligibleForAdminReassignment(eligibleTech, activeProfile, verifiedLabels),
  true
);
assert.equal(
  isTechnicianEligibleForAdminReassignment(
    { ...eligibleTech, availability: 'busy' },
    activeProfile,
    verifiedLabels
  ),
  false
);
assert.equal(
  isTechnicianEligibleForAdminReassignment(
    { ...eligibleTech, verificationStatus: 'pending' },
    activeProfile,
    ['technician']
  ),
  false
);
assert.equal(
  isTechnicianEligibleForAdminReassignment(
    eligibleTech,
    { ...activeProfile, accountStatus: 'suspended' },
    verifiedLabels
  ),
  false
);
assert.equal(
  isTechnicianEligibleForAdminReassignment(
    eligibleTech,
    { role: 'technician' },
    verifiedLabels
  ),
  false
);

assert.match(listAction, /callerProfile\.role !== 'admin'/);
assert.match(listAction, /Query\.cursorAfter\(scanCursor\)/);
assert.match(listAction, /statusFilter/);
assert.match(listAction, /categoryFilter/);
assert.match(listAction, /technicianFilter/);
assert.doesNotMatch(listAction, /customerName|customerId|serviceAddress|locationInstructions|latitude|longitude/);

assert.match(detailsAction, /callerProfile\.role !== 'admin'/);
assert.match(detailsAction, /TABLES\.jobAssignments/);
assert.match(detailsAction, /statusHistory/);
assert.doesNotMatch(detailsAction, /serviceAddress|locationInstructions|latitude|longitude|TABLES\.conversationMessages/);

assert.match(bookingActions, /callerProfile\.role !== 'admin'/);
assert.match(bookingActions, /validateAdminBookingReason\(payload\.reason\)/);
assert.match(bookingActions, /resolveAdminBookingTransition\(actionType, requestRow\.status\)/);
assert.match(bookingActions, /tableId: TABLES\.adminActions/);
assert.match(bookingActions, /reversible: false/);
assert.match(bookingActions, /isTechnicianEligibleForAdminReassignment\(/);
assert.match(bookingActions, /customerApprovalRequired: true/);
assert.match(bookingActions, /buildRequestPermissions\(requestRow\.customerId, \[technicianId\]\)/);
assert.match(bookingActions, /const assignmentId = makeCompactId\('ASN'\)/);
assert.doesNotMatch(bookingActions, /rowId: assignment\.\$id,[\s\S]{0,240}proposedPrice: null/);
assert.doesNotMatch(bookingActions, /requestRow\.customerName|requestRow\.serviceAddress|requestRow\.latitude/);
assert.match(dashboardSource, /listAdminBookings\(/);
assert.match(dashboardSource, /categoryId: requestCategoryFilter/);
assert.match(dashboardSource, /technicianId: requestTechnicianFilter/);
assert.match(dashboardSource, /getAdminBookingDetails\(selectedRequestId\)/);
assert.match(modalSource, /customer must still approve the new quotation/);
assert.doesNotMatch(modalSource, /request\.phone|request\.addressLine|request\.location|cnicNumber|conversationMessages/);

console.log('Admin booking pagination, authorization, transitions, privacy and audit checks passed.');
