import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import {
  isTechnicianEligibleForAssignment,
  resolveAdminTechnicianTransition,
} from '../appwrite-functions/fixnow-operations/src/security.js';

const mainSource = await readFile(
  new URL('../appwrite-functions/fixnow-operations/src/main.js', import.meta.url),
  'utf8'
);
const dashboardSource = await readFile(
  new URL('../src/screens/AdminDashboard.tsx', import.meta.url),
  'utf8'
);
const setupSource = await readFile(
  new URL('../scripts/setup-appwrite.mjs', import.meta.url),
  'utf8'
);
const createRequestAction = mainSource.slice(
  mainSource.indexOf("if (action === 'create_service_request')"),
  mainSource.indexOf('// 5. Technician submits or updates PKR rate offer')
);

assert.deepEqual(
  resolveAdminTechnicianTransition('verify_technician', 'pending', 'active'),
  { verificationStatus: 'verified', accountStatus: 'active' }
);
assert.deepEqual(
  resolveAdminTechnicianTransition('reject_technician', 'pending', 'active'),
  { verificationStatus: 'rejected', accountStatus: 'active' }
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
  { verificationStatus: 'verified', accountStatus: 'active' },
  'legacy suspended verification values remain recoverable'
);
assert.equal(resolveAdminTechnicianTransition('verify_technician', 'verified', 'active'), null);
assert.equal(resolveAdminTechnicianTransition('suspend_technician', 'pending', 'active'), null);
assert.equal(resolveAdminTechnicianTransition('reactivate_technician', 'rejected', 'active'), null);

const verifiedTechnician = { verificationStatus: 'verified' };
const activeTechnicianProfile = { role: 'technician', accountStatus: 'active' };
const verifiedLabels = ['technician', 'technician_verified'];
assert.equal(
  isTechnicianEligibleForAssignment(
    verifiedTechnician,
    activeTechnicianProfile,
    verifiedLabels
  ),
  true
);
assert.equal(
  isTechnicianEligibleForAssignment(
    verifiedTechnician,
    { ...activeTechnicianProfile, accountStatus: 'suspended' },
    verifiedLabels
  ),
  false
);
assert.equal(
  isTechnicianEligibleForAssignment(
    { verificationStatus: 'pending' },
    activeTechnicianProfile,
    ['technician']
  ),
  false
);
assert.equal(
  isTechnicianEligibleForAssignment(
    verifiedTechnician,
    activeTechnicianProfile,
    ['technician']
  ),
  false
);

assert.match(mainSource, /if \(action === 'admin_list_technicians'\)[\s\S]*?callerProfile\.role !== 'admin'/);
assert.match(mainSource, /if \(action === 'admin_technician_action'\)[\s\S]*?callerProfile\.role !== 'admin'/);
assert.match(mainSource, /A reason is required for rejection or suspension/);
assert.match(mainSource, /resolveAdminTechnicianTransition\(/);
assert.match(mainSource, /isTechnicianEligibleForAssignment\(/);
assert.match(createRequestAction, /isTechnicianEligibleForAssignment\(/);
assert.match(mainSource, /Query\.cursorAfter\(scanCursor\)/);
assert.match(mainSource, /tableId: TABLES\.adminActions/);
assert.match(dashboardSource, /verificationStatus: techFilter/);
assert.match(dashboardSource, /accountStatus: techAccountFilter/);
assert.match(dashboardSource, /Page \{techCursorHistory\.length \+ 1\}/);
assert.match(setupSource, /tableId: 'profiles'[\s\S]*?key: 'accountStatus'/);
assert.match(setupSource, /tableId: 'admin_actions'/);
assert.doesNotMatch(setupSource, /tableId: 'technician_account_statuses'/);

console.log('Admin technician management authorization and transition checks passed.');
