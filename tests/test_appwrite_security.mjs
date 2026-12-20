import assert from 'node:assert/strict';
import {
  canNotifyAppointmentReminder,
  canNotifyTechnicianApproaching,
  isAuthorizedTrackingParticipant,
  isAuthorizedProfile,
  isReversibleAdminActionForActor,
  isOwnedByCaller,
  isTechnicianEligibleForAssignment,
  publicTechnicianDirectoryProfile,
  publicTechnicianProfile,
  redactSensitiveIdentifiers,
  resolveAdminTechnicianTransition,
  roleFromLabels,
  sanitizeFavoriteServiceIds,
} from '../appwrite-functions/fixnow-operations/src/security.js';

assert.equal(roleFromLabels(['customer']), 'customer');
assert.equal(roleFromLabels(['technician', 'technician_verified']), 'technician');
assert.equal(roleFromLabels(['admin', 'customer']), null);
assert.equal(roleFromLabels(['unrecognized']), null);

assert.equal(isAuthorizedProfile({ role: 'admin' }, ['admin']), true);
assert.equal(isAuthorizedProfile({ role: 'admin' }, ['customer']), false);
assert.equal(isAuthorizedProfile({ role: 'technician' }, ['technician', 'admin']), false);
assert.equal(isAuthorizedProfile(null, ['admin']), false);
assert.equal(
  isReversibleAdminActionForActor(
    { adminId: 'admin-1', reversible: true, undone: false },
    'admin-1'
  ),
  true
);
assert.equal(
  isReversibleAdminActionForActor(
    { adminId: 'admin-2', reversible: true, undone: false },
    'admin-1'
  ),
  false
);
assert.deepEqual(
  resolveAdminTechnicianTransition('verify_technician', 'pending', 'active'),
  { verificationStatus: 'verified', accountStatus: 'active' }
);
assert.deepEqual(
  resolveAdminTechnicianTransition('suspend_technician', 'verified', 'active'),
  { verificationStatus: 'verified', accountStatus: 'suspended' }
);
assert.deepEqual(
  resolveAdminTechnicianTransition('reactivate_technician', 'verified', 'suspended'),
  { verificationStatus: 'verified', accountStatus: 'active' }
);
assert.deepEqual(
  resolveAdminTechnicianTransition('reactivate_technician', 'suspended', 'active'),
  { verificationStatus: 'verified', accountStatus: 'active' }
);
assert.equal(resolveAdminTechnicianTransition('suspend_technician', 'pending', 'active'), null);
assert.equal(resolveAdminTechnicianTransition('verify_technician', 'verified', 'active'), null);
assert.equal(
  isTechnicianEligibleForAssignment(
    { verificationStatus: 'verified' },
    { role: 'technician', accountStatus: 'active' },
    ['technician', 'technician_verified']
  ),
  true
);
assert.equal(
  isTechnicianEligibleForAssignment(
    { verificationStatus: 'verified' },
    { role: 'technician', accountStatus: 'suspended' },
    ['technician', 'technician_verified']
  ),
  false
);
assert.equal(
  isTechnicianEligibleForAssignment(
    { verificationStatus: 'pending' },
    { role: 'technician', accountStatus: 'active' },
    ['technician']
  ),
  false
);
assert.equal(
  redactSensitiveIdentifiers('Verification rejected: 12345-0000000-0'),
  'Verification rejected: [redacted identifier]'
);

const activeRequest = {
  customerId: 'customer-1',
  technicianId: 'technician-1',
  status: 'travelling',
};
assert.equal(
  isAuthorizedTrackingParticipant('customer-1', 'customer', ['customer'], activeRequest),
  true
);
assert.equal(
  isAuthorizedTrackingParticipant('customer-2', 'customer', ['customer'], activeRequest),
  false
);
assert.equal(
  isAuthorizedTrackingParticipant('technician-1', 'technician', ['technician'], activeRequest),
  false
);
assert.equal(
  isAuthorizedTrackingParticipant(
    'technician-1',
    'technician',
    ['technician', 'technician_verified'],
    activeRequest
  ),
  true
);
assert.equal(
  isAuthorizedTrackingParticipant('admin-1', 'admin', ['admin'], activeRequest),
  false
);
assert.equal(
  isAuthorizedTrackingParticipant(
    'customer-1',
    'customer',
    ['customer'],
    { ...activeRequest, status: 'completed' }
  ),
  false
);
assert.equal(
  isAuthorizedTrackingParticipant(
    'technician-1',
    'technician',
    ['technician', 'technician_verified'],
    { ...activeRequest, status: 'completed' },
    true
  ),
  true
);

assert.equal(isOwnedByCaller({ userId: 'customer-1' }, 'customer-1'), true);
assert.equal(isOwnedByCaller({ userId: 'customer-1' }, 'customer-2'), false);
assert.equal(isOwnedByCaller(null, 'customer-1'), false);
assert.deepEqual(sanitizeFavoriteServiceIds(['electrical', 'plumbing', 'electrical']), [
  'electrical',
  'plumbing',
]);
assert.equal(sanitizeFavoriteServiceIds(['valid', '../other']), null);
assert.equal(sanitizeFavoriteServiceIds(new Array(101).fill('service')), null);

const travellingRequest = {
  customerId: 'customer-1',
  technicianId: 'technician-1',
  status: 'travelling',
};
assert.equal(canNotifyTechnicianApproaching('customer-1', 'customer', travellingRequest), true);
assert.equal(canNotifyTechnicianApproaching('customer-2', 'customer', travellingRequest), false);
assert.equal(canNotifyTechnicianApproaching('technician-1', 'technician', travellingRequest), false);
assert.equal(canNotifyAppointmentReminder('technician-1', 'technician', travellingRequest), true);
assert.equal(canNotifyAppointmentReminder('customer-1', 'customer', travellingRequest), false);
assert.equal(
  canNotifyAppointmentReminder('technician-2', 'technician', travellingRequest),
  false
);

const profile = {
  $id: 'profile-1',
  userId: 'tech-1',
  fullName: 'Technician',
  email: 'private@example.test',
  phone: '03000000000',
  avatarUrl: 'https://example.test/avatar',
  role: 'technician',
  area: 'Central',
  locationJson: '{"lat":1.23456,"lng":2.34567,"accuracyMeters":20}',
  createdAt: '2025-01-01T00:00:00.000Z',
};
const technician = {
  userId: 'tech-1',
  fullName: 'Technician',
  cnic: '12345-1234567-1',
  cnicImageUrl: 'https://example.test/cnic',
  phone: '03000000000',
  serviceAreas: ['Central'],
  verificationStatus: 'verified',
};

const publicProfile = publicTechnicianDirectoryProfile(profile, technician);
assert.equal(publicProfile.email, '');
assert.equal(publicProfile.phone, '');
assert.equal('locationJson' in publicProfile, false);

const approximateProfile = publicTechnicianDirectoryProfile(profile, technician, false, true);
assert.deepEqual(JSON.parse(approximateProfile.locationJson), {
  lat: 1.23,
  lng: 2.35,
  accuracyMeters: 1500,
  source: 'approximate',
});

const publicTech = publicTechnicianProfile(technician);
assert.equal('cnic' in publicTech, false);
assert.equal('cnicImageUrl' in publicTech, false);
assert.equal('phone' in publicTech, false);

const assignedContact = publicTechnicianDirectoryProfile(profile, technician, true);
assert.equal(assignedContact.phone, profile.phone);
assert.equal(assignedContact.email, profile.email);

console.log('Appwrite server authorization and data-minimization checks passed.');
