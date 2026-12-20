const APP_ROLES = new Set(['customer', 'technician', 'admin']);

export function roleFromLabels(labels) {
  const roles = Array.isArray(labels) ? labels.filter((label) => APP_ROLES.has(label)) : [];
  return roles.length === 1 ? roles[0] : null;
}

export function isAuthorizedProfile(profile, labels) {
  return Boolean(profile && roleFromLabels(labels) === profile.role);
}

export function isReversibleAdminActionForActor(action, adminId) {
  return Boolean(
    action &&
      adminId &&
      action.adminId === adminId &&
      action.reversible === true &&
      action.undone !== true
  );
}

export function resolveAdminTechnicianTransition(
  actionType,
  verificationStatus,
  accountStatus
) {
  const legacySuspended = verificationStatus === 'suspended';
  const currentVerificationStatus = legacySuspended ? 'verified' : verificationStatus;
  const currentAccountStatus =
    accountStatus === 'suspended' || legacySuspended ? 'suspended' : 'active';

  if (actionType === 'verify_technician' && currentVerificationStatus === 'pending') {
    return { verificationStatus: 'verified', accountStatus: currentAccountStatus };
  }
  if (actionType === 'reject_technician' && currentVerificationStatus === 'pending') {
    return { verificationStatus: 'rejected', accountStatus: currentAccountStatus };
  }
  if (
    actionType === 'suspend_technician' &&
    currentVerificationStatus === 'verified' &&
    currentAccountStatus === 'active'
  ) {
    return { verificationStatus: 'verified', accountStatus: 'suspended' };
  }
  if (
    actionType === 'reactivate_technician' &&
    currentVerificationStatus === 'verified' &&
    currentAccountStatus === 'suspended'
  ) {
    return { verificationStatus: 'verified', accountStatus: 'active' };
  }
  return null;
}

export function resolveAdminBookingTransition(actionType, status) {
  const cancellableStatuses = [
    'submitted',
    'searching',
    'assigned',
    'travelling',
    'arrived',
    'estimate_submitted',
    'estimate_approved',
  ];
  if (
    actionType === 'cancel_booking' &&
    cancellableStatuses.includes(status)
  ) {
    return 'cancelled';
  }
  if (actionType === 'reassign_booking' && ['searching', 'assigned'].includes(status)) {
    return 'searching';
  }
  return null;
}

export function validateAdminBookingReason(value) {
  if (typeof value !== 'string') return null;
  const reason = value.trim();
  if (reason.length < 5 || reason.length > 240) return null;
  return redactSensitiveIdentifiers(reason);
}

export function isTechnicianEligibleForAdminReassignment(technician, profile, labels) {
  return Boolean(
    isTechnicianEligibleForAssignment(technician, profile, labels) &&
      profile.accountStatus === 'active' &&
      technician.availability === 'online'
  );
}

export function parseAdminBookingPagination(payload = {}) {
  const rawLimit = payload.limit ?? 25;
  const rawCursor = payload.cursor;
  if (
    (typeof rawLimit !== 'number' && typeof rawLimit !== 'string') ||
    (typeof rawLimit === 'string' && !/^\d+$/.test(rawLimit.trim())) ||
    (rawCursor !== undefined &&
      rawCursor !== null &&
      rawCursor !== '' &&
      typeof rawCursor !== 'string')
  ) {
    return null;
  }
  const limit = Number(rawLimit);
  const cursor = rawCursor === undefined || rawCursor === null || rawCursor === ''
    ? null
    : rawCursor.trim();
  if (
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 50 ||
    (cursor !== null && (!cursor || cursor.length > 36))
  ) {
    return null;
  }
  return { limit, cursor };
}

export function isTechnicianEligibleForAssignment(technician, profile, labels) {
  return Boolean(
    technician &&
      profile &&
      profile.role === 'technician' &&
      technician.verificationStatus === 'verified' &&
      profile.accountStatus !== 'suspended' &&
      roleFromLabels(labels) === 'technician' &&
      Array.isArray(labels) &&
      labels.includes('technician_verified')
  );
}

export function redactSensitiveIdentifiers(value) {
  return String(value ?? '').replace(/\b\d{5}(?:[-\s]?\d{7})[-\s]?\d\b/g, '[redacted identifier]');
}

export function isAuthorizedTrackingParticipant(callerId, callerRole, labels, request, allowInactive = false) {
  if (!callerId || !request || roleFromLabels(labels) !== callerRole) return false;
  if (!['customer', 'technician'].includes(callerRole)) return false;
  if (
    !allowInactive &&
    !['searching', 'assigned', 'travelling', 'arrived', 'in_progress'].includes(request.status)
  ) {
    return false;
  }
  if (callerRole === 'customer') return request.customerId === callerId;
  return request.technicianId === callerId && labels.includes('technician_verified');
}

export function isOwnedByCaller(row, callerId) {
  return Boolean(row && callerId && row.userId === callerId);
}

export function canAccessBookingConversation(conversation, request, callerId, callerRole) {
  if (
    !conversation ||
    conversation.type !== 'booking' ||
    !request ||
    conversation.requestId !== request.$id ||
    conversation.customerId !== request.customerId ||
    !callerId
  ) {
    return false;
  }

  if (callerRole === 'customer') {
    return request.customerId === callerId;
  }
  return (
    callerRole === 'technician' &&
    request.technicianId === callerId &&
    conversation.technicianId === callerId
  );
}

export function canAccessTechnicianSupportConversation(conversation, callerId, callerRole) {
  if (!conversation || conversation.type !== 'technician_support' || !callerId) return false;
  if (callerRole === 'admin') return true;
  return callerRole === 'technician' && conversation.technicianId === callerId;
}

export function validateConversationMessageBody(value, maxLength = 2000) {
  if (typeof value !== 'string') return { error: 'Message text is required.' };
  const body = value.trim();
  if (!body) return { error: 'Message text cannot be empty.' };
  if (body.length > maxLength) {
    return { error: `Messages must be ${maxLength} characters or fewer.` };
  }
  return { body };
}

export function parseConversationPagination(payload = {}) {
  const parseValue = (value, fallback, min, max) => {
    if (value === undefined || value === null || value === '') return fallback;
    const parsed = Number(value);
    return Number.isSafeInteger(parsed) && parsed >= min && parsed <= max ? parsed : null;
  };
  const limit = parseValue(payload.limit, 30, 1, 50);
  const offset = parseValue(payload.offset, 0, 0, 5000);
  if (limit === null || offset === null) return null;
  return { limit, offset };
}

export function deriveConversationSender(callerId, callerRole) {
  if (!callerId || !['customer', 'technician', 'admin'].includes(callerRole)) return null;
  return { senderId: callerId, senderRole: callerRole };
}

export function isConversationMessageUnread(message, userId, lastReadAt) {
  if (!message || !userId || message.senderId === userId) return false;
  if (!lastReadAt) return true;
  const messageTime = Date.parse(message.createdAt);
  const readTime = Date.parse(lastReadAt);
  return Number.isFinite(messageTime) && Number.isFinite(readTime) && messageTime > readTime;
}

export function sanitizeFavoriteServiceIds(values) {
  if (!Array.isArray(values) || values.length > 100) return null;
  const ids = [];
  for (const value of values) {
    if (typeof value !== 'string') return null;
    const id = value.trim();
    if (!id || id.length > 80 || !/^[a-zA-Z0-9._-]+$/.test(id)) return null;
    ids.push(id);
  }
  return [...new Set(ids)];
}

export function canNotifyTechnicianApproaching(callerId, callerRole, request) {
  return Boolean(
    callerRole === 'customer' &&
      request?.customerId === callerId &&
      request?.status === 'travelling' &&
      request?.technicianId
  );
}

export function canNotifyAppointmentReminder(callerId, callerRole, request) {
  return Boolean(
    callerRole === 'technician' &&
      request?.technicianId === callerId &&
      ['assigned', 'travelling'].includes(request?.status)
  );
}

export function publicTechnicianProfile(row) {
  return {
    userId: row.userId,
    fullName: row.fullName,
    skills: Array.isArray(row.skills) ? row.skills : [],
    serviceCategories: Array.isArray(row.serviceCategories) ? row.serviceCategories : [],
    serviceAreas: Array.isArray(row.serviceAreas) ? row.serviceAreas : [],
    hourlyRate: row.hourlyRate,
    experienceYears: row.experienceYears,
    availability: row.availability,
    verificationStatus: row.verificationStatus,
    reliabilityScore: row.reliabilityScore,
    completedJobsCount: row.completedJobsCount,
    rating: row.rating,
    reviewCount: row.reviewCount,
    bio: row.bio,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

function approximateLocationJson(raw) {
  if (typeof raw !== 'string') return undefined;
  try {
    const location = JSON.parse(raw);
    const lat = Number(location.lat);
    const lng = Number(location.lng);
    if (!Number.isFinite(lat) || lat < -90 || lat > 90 || !Number.isFinite(lng) || lng < -180 || lng > 180) {
      return undefined;
    }
    return JSON.stringify({
      lat: Number(lat.toFixed(2)),
      lng: Number(lng.toFixed(2)),
      accuracyMeters: Math.max(1500, Number(location.accuracyMeters) || 0),
      source: 'approximate',
    });
  } catch {
    return undefined;
  }
}

export function publicTechnicianDirectoryProfile(
  profile,
  techProfile,
  includeContact = false,
  includeApproximateLocation = false
) {
  return {
    $id: profile.$id,
    userId: profile.userId,
    fullName: profile.fullName,
    email: includeContact ? profile.email : '',
    phone: includeContact ? profile.phone : '',
    avatarUrl: profile.avatarUrl,
    role: 'technician',
    area: profile.area || techProfile.serviceAreas?.[0] || '',
    ...(includeApproximateLocation
      ? { locationJson: approximateLocationJson(profile.locationJson) }
      : {}),
    createdAt: profile.createdAt,
  };
}
