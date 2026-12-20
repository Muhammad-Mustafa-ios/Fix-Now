import assert from 'node:assert/strict';
import {
  canAccessBookingConversation,
  canAccessTechnicianSupportConversation,
  deriveConversationSender,
  isConversationMessageUnread,
  parseConversationPagination,
  validateConversationMessageBody,
} from '../appwrite-functions/fixnow-operations/src/security.js';

const request = {
  $id: 'request-1',
  customerId: 'customer-1',
  technicianId: 'technician-1',
};
const bookingConversation = {
  $id: 'conversation-1',
  type: 'booking',
  requestId: request.$id,
  customerId: request.customerId,
  technicianId: request.technicianId,
};

assert.equal(
  canAccessBookingConversation(bookingConversation, request, 'customer-1', 'customer'),
  true,
  'booking owner can access the booking conversation'
);
assert.equal(
  canAccessBookingConversation(bookingConversation, request, 'technician-1', 'technician'),
  true,
  'currently assigned technician can access the booking conversation'
);
assert.equal(
  canAccessBookingConversation(bookingConversation, request, 'admin-1', 'admin'),
  false,
  'administrators cannot access booking conversations'
);
assert.equal(
  canAccessBookingConversation(bookingConversation, request, 'customer-2', 'customer'),
  false,
  'another customer cannot access the booking conversation'
);
assert.equal(
  canAccessBookingConversation(
    bookingConversation,
    { ...request, technicianId: 'technician-2' },
    'technician-1',
    'technician'
  ),
  false,
  'a formerly assigned technician loses access after reassignment'
);

const supportConversation = {
  type: 'technician_support',
  technicianId: 'technician-1',
};
assert.equal(
  canAccessTechnicianSupportConversation(supportConversation, 'technician-1', 'technician'),
  true
);
assert.equal(
  canAccessTechnicianSupportConversation(supportConversation, 'technician-2', 'technician'),
  false,
  'a technician cannot access another technician’s support conversation'
);
assert.equal(
  canAccessTechnicianSupportConversation(supportConversation, 'admin-1', 'admin'),
  true
);

assert.deepEqual(deriveConversationSender('customer-1', 'customer'), {
  senderId: 'customer-1',
  senderRole: 'customer',
});
const spoofedSender = { senderId: 'admin-1', senderRole: 'admin' };
const authenticatedSender = deriveConversationSender('customer-1', 'customer');
assert.deepEqual(authenticatedSender, {
  senderId: 'customer-1',
  senderRole: 'customer',
});
assert.notEqual(authenticatedSender.senderId, spoofedSender.senderId);
assert.notEqual(authenticatedSender.senderRole, spoofedSender.senderRole);
assert.equal(deriveConversationSender('', 'customer'), null);
assert.equal(deriveConversationSender('customer-1', 'unknown'), null);

assert.deepEqual(parseConversationPagination(), { limit: 30, offset: 0 });
assert.deepEqual(parseConversationPagination({ limit: 50, offset: 100 }), {
  limit: 50,
  offset: 100,
});
assert.equal(parseConversationPagination({ limit: 51 }), null);
assert.equal(parseConversationPagination({ offset: -1 }), null);
assert.equal(parseConversationPagination({ offset: 10001 }), null);
assert.equal(parseConversationPagination({ offset: 5001 }), null);
assert.equal(parseConversationPagination({ limit: 1.5 }), null);

assert.deepEqual(validateConversationMessageBody('  Hello FixNow  '), { body: 'Hello FixNow' });
assert.ok(validateConversationMessageBody('  ').error);
assert.ok(validateConversationMessageBody('x'.repeat(2001)).error);

const message = { senderId: 'technician-1', createdAt: '2026-01-02T00:00:00.000Z' };
assert.equal(isConversationMessageUnread(message, 'customer-1', null), true);
assert.equal(
  isConversationMessageUnread(message, 'customer-1', '2026-01-01T23:59:59.000Z'),
  true
);
assert.equal(
  isConversationMessageUnread(message, 'customer-1', '2026-01-02T00:00:00.000Z'),
  false
);
assert.equal(isConversationMessageUnread(message, 'technician-1', null), false);

console.log('Appwrite messaging authorization and pagination checks passed.');
