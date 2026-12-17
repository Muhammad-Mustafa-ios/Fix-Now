import { Client, ID, Permission, Query, Role, TablesDB, Users } from 'node-appwrite';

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
  if (!row) return row;
  const copy = { ...row };
  delete copy.cnic;
  delete copy.cnicImageUrl;
  return copy;
}

function buildRequestPermissions(customerId, techIds = []) {
  const perms = new Set([
    Permission.read(Role.user(customerId)),
    Permission.update(Role.user(customerId)),
    Permission.read(Role.label('admin')),
    Permission.update(Role.label('admin')),
  ]);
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
    Permission.update(Role.user(userId)),
    Permission.delete(Role.user(userId)),
    Permission.read(Role.label('admin')),
  ];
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
      assignmentId: payload.assignmentId || null,
      actionRoute: payload.actionRoute || null,
      isRead: false,
      dedupeKey: payload.dedupeKey || null,
      createdAt: new Date().toISOString(),
    },
    permissions: buildNotificationPermissions(payload.userId),
  });
}

async function notifyAllAdmins(tablesDB, databaseId, payloadBuilder) {
  const admins = await tablesDB.listRows({
    databaseId,
    tableId: TABLES.profiles,
    queries: [Query.equal('role', 'admin'), Query.limit(25)],
  });
  await Promise.all(
    admins.rows.map((adm) =>
      dispatchNotification(tablesDB, databaseId, {
        ...payloadBuilder(adm),
        userId: adm.userId,
        targetRole: 'admin',
      })
    )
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

export default async ({ req, res, error }) => {
  const endpoint =
    process.env.APPWRITE_FUNCTION_API_ENDPOINT ||
    process.env.APPWRITE_ENDPOINT ||
    'https://cloud.appwrite.io/v1';
  const projectId =
    process.env.APPWRITE_FUNCTION_PROJECT_ID || process.env.APPWRITE_PROJECT_ID || '';
  const apiKey = process.env.APPWRITE_API_KEY || req.headers['x-appwrite-key'] || '';
  const databaseId = process.env.APPWRITE_DATABASE_ID || 'fixnow_database';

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
        queries: [Query.equal('role', 'admin'), Query.limit(1)],
      });
      return res.json({ ok: true, hasAdminAccount: admins.total > 0 });
    }

    if (!callerId) {
      return res.json({ ok: false, error: 'Authentication required for this operation.' }, 401);
    }

    // 1. Register user profile + optional technician profile (atomic + RBAC label)
    if (action === 'register_profile') {
      const role = payload.role;
      if (!['customer', 'technician', 'admin'].includes(role)) {
        return res.json({ ok: false, error: 'Invalid account role.' }, 400);
      }

      const existingProfile = await getCallerProfile(tablesDB, databaseId, callerId);
      if (existingProfile) {
        return res.json({ ok: true, profile: existingProfile });
      }

      const authUser = await users.get({ userId: callerId });
      const now = new Date().toISOString();
      const email = String(authUser.email || payload.email || '').trim().toLowerCase();
      const fullName = String(payload.fullName || authUser.name || 'FixNow User').trim();
      const phone = String(payload.phone || '').trim();
      const area = String(payload.area || '').trim();

      if (role === 'admin') {
        const admins = await tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('role', 'admin'), Query.limit(1)],
        });
        if (admins.total > 0) {
          return res.json(
            { ok: false, error: 'An administrator account already exists. Please sign in instead.' },
            403
          );
        }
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
            Permission.update(Role.user(callerId)),
            Permission.read(Role.label('admin')),
            Permission.update(Role.label('admin')),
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
            Permission.update(Role.user(callerId)),
            Permission.read(Role.label('admin')),
            Permission.update(Role.label('admin')),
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
        await notifyAllAdmins(tablesDB, databaseId, () => ({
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

    // 2. List sanitized verified technicians (strips sensitive CNIC & phone when needed)
    if (action === 'list_verified_technicians') {
      const [techRes, profileRes] = await Promise.all([
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('verificationStatus', 'verified'), Query.limit(200)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.profiles,
          queries: [Query.equal('role', 'technician'), Query.limit(200)],
        }),
      ]);
      const profByUserId = new Map(profileRes.rows.map((p) => [p.userId, p]));
      const technicians = techRes.rows.map((t) => {
        const p = profByUserId.get(t.userId);
        return {
          ...stripSensitiveTechFields(t),
          avatarUrl: p?.avatarUrl || null,
          area: p?.area || (Array.isArray(t.serviceAreas) && t.serviceAreas[0]) || '',
          locationJson: p?.locationJson || null,
          email: p?.email || '',
        };
      });
      return res.json({ ok: true, technicians });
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
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('verificationStatus', 'verified'), Query.limit(200)],
        }),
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
      for (const r of [...reqAsCust.rows, ...reqAsTech.rows]) {
        if (r.customerId) neededUserIds.add(r.customerId);
        if (r.technicianId) neededUserIds.add(r.technicianId);
      }

      const techProfMap = new Map(techProfiles.rows.map((p) => [p.userId, p]));
      const profilesOut = new Map([[callerProfile.userId, callerProfile]]);

      for (const t of verifiedTechs.rows) {
        const p = techProfMap.get(t.userId);
        if (p) {
          profilesOut.set(p.userId, {
            $id: p.$id,
            userId: p.userId,
            fullName: p.fullName,
            email: p.email,
            phone: p.phone,
            avatarUrl: p.avatarUrl,
            role: p.role,
            area: p.area,
            locationJson: p.locationJson,
            createdAt: p.createdAt,
          });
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
            email: '',
            phone: p.phone,
            avatarUrl: p.avatarUrl,
            role: p.role,
            area: p.area,
            locationJson: p.locationJson,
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

      const sanitizedTechs = verifiedTechs.rows.map((t) =>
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
      const offeredTechIds = Array.isArray(payload.offeredTechnicianIds)
        ? payload.offeredTechnicianIds.slice(0, 5)
        : [];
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

      const offers = Array.isArray(payload.offersToDispatch) ? payload.offersToDispatch.slice(0, 5) : [];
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
        notifyAllAdmins(tablesDB, databaseId, () => ({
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

      const [asnRow, techRes] = await Promise.all([
        tablesDB.getRow({ databaseId, tableId: TABLES.jobAssignments, rowId: assignmentId }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        }),
      ]);
      const techRow = techRes.rows[0];
      if (!techRow || techRow.verificationStatus !== 'verified') {
        return res.json({ ok: false, error: 'Your account must be verified to send rate offers.' }, 403);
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
      const [reqRow, techRes, allAsns] = await Promise.all([
        tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: asnRow.requestId }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.technicianProfiles,
          queries: [Query.equal('userId', callerId), Query.limit(1)],
        }),
        tablesDB.listRows({
          databaseId,
          tableId: TABLES.jobAssignments,
          queries: [Query.equal('requestId', asnRow.requestId), Query.limit(50)],
        }),
      ]);
      const techRow = techRes.rows[0];
      if (!techRow || techRow.verificationStatus !== 'verified') {
        return res.json({ ok: false, error: 'Your account must be verified before accepting jobs.' }, 403);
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
      const { requestId, labourCost, partsCost, additionalCharges, notes } = payload;
      const totalCost = Math.round(Number(labourCost) + Number(partsCost) + Number(additionalCharges));
      if (totalCost <= 0 || !String(notes || '').trim()) {
        return res.json({ ok: false, error: 'Valid costs and inspection notes are required.' }, 400);
      }
      const reqRow = await tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId });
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
      const { requestId, decision, note } = payload;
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
      const { requestId, nextStatus } = payload;
      const reqRow = await tablesDB.getRow({ databaseId, tableId: TABLES.serviceRequests, rowId: requestId });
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
        notifyAllAdmins(tablesDB, databaseId, () => ({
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
      const { technicianId, actionType, reason } = payload;
      const techRes = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.technicianProfiles,
        queries: [Query.equal('userId', technicianId), Query.limit(1)],
      });
      const techRow = techRes.rows[0];
      if (!techRow) {
        return res.json({ ok: false, error: 'Technician profile not found.' }, 404);
      }

      const nextStatusMap = {
        verify_technician: 'verified',
        reject_technician: 'rejected',
        suspend_technician: 'suspended',
        reactivate_technician: 'verified',
      };
      const nextStatus = nextStatusMap[actionType];
      if (!nextStatus) {
        return res.json({ ok: false, error: 'Unsupported admin action.' }, 400);
      }
      const nextAvailability = nextStatus === 'verified' ? 'online' : 'offline';
      const now = new Date().toISOString();
      const actionId = makeCompactId('ACT');
      const summaryMap = {
        verify_technician: `Verified technician ${techRow.fullName} (${techRow.cnic})`,
        reject_technician: `Rejected technician ${techRow.fullName}${reason ? `: ${reason}` : ''}`,
        suspend_technician: `Suspended technician ${techRow.fullName}${reason ? `: ${reason}` : ''}`,
        reactivate_technician: `Reactivated technician ${techRow.fullName}`,
      };

      await runTransaction(tablesDB, [
        {
          action: 'update',
          databaseId,
          tableId: TABLES.technicianProfiles,
          rowId: techRow.$id,
          data: {
            verificationStatus: nextStatus,
            availability: nextAvailability,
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
            actionData: nextStatus,
            previousData: techRow.verificationStatus,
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
        title: `Verification Status: ${nextStatus.toUpperCase()}`,
        message: summaryMap[actionType],
        type: nextStatus === 'verified' ? 'success' : 'warning',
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
      const actionsRes = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.adminActions,
        queries: [
          Query.equal('reversible', true),
          Query.equal('undone', false),
          Query.orderDesc('createdAt'),
          Query.limit(1),
        ],
      });
      const last = actionsRes.rows[0];
      if (!last) {
        return res.json({ ok: false, error: 'No reversible admin action is available to undo.' }, 404);
      }

      const techRes = await tablesDB.listRows({
        databaseId,
        tableId: TABLES.technicianProfiles,
        queries: [Query.equal('userId', last.targetUserId), Query.limit(1)],
      });
      const techRow = techRes.rows[0];
      const now = new Date().toISOString();
      const restoredState = last.previousData || 'pending';
      const restoredAvailability = last.previousAvailability || 'offline';

      const ops = [
        {
          action: 'update',
          databaseId,
          tableId: TABLES.adminActions,
          rowId: last.$id,
          data: { undone: true, undoneAt: now },
        },
      ];
      if (techRow) {
        ops.push({
          action: 'update',
          databaseId,
          tableId: TABLES.technicianProfiles,
          rowId: techRow.$id,
          data: {
            verificationStatus: restoredState,
            availability: restoredAvailability,
            updatedAt: now,
          },
        });
      }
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
      const now = new Date().toISOString();
      const nextCnicImageUrl =
        payload.cnicImage === null
          ? null
          : payload.cnicImage !== undefined
            ? payload.cnicImage
            : techRow.cnicImageUrl || null;

      await tablesDB.updateRow({
        databaseId,
        tableId: TABLES.technicianProfiles,
        rowId: techRow.$id,
        data: {
          cnic,
          cnicImageUrl: nextCnicImageUrl,
          bio: payload.note?.trim() ? payload.note.trim() : techRow.bio,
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
          message: `Your CNIC (${cnic}) verification request has been sent to the Admin Dashboard.`,
          type: 'info',
          category: 'registration',
          eventType: 'verification_status_updated',
          actionRoute: 'tech_profile',
        }),
        notifyAllAdmins(tablesDB, databaseId, () => ({
          title: 'CNIC Verification Resubmitted',
          message: `${callerProfile.fullName} updated CNIC (${cnic}) for verification review.`,
          type: 'info',
          category: 'registration',
          eventType: 'admin_new_technician',
          actionRoute: 'admin_technicians',
        })),
      ]);

      return res.json({ ok: true });
    }

    // 17. Dispatch notification (e.g. approaching alert, appointment reminder)
    if (action === 'dispatch_notification') {
      const notif = await dispatchNotification(tablesDB, databaseId, payload);
      return res.json({ ok: true, notification: notif });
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

      await notifyAllAdmins(tablesDB, databaseId, () => ({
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
