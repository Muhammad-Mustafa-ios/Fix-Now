import { ExecutionMethod, ID, Permission, Query, Role } from 'appwrite';
import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import {
  APPWRITE_IDS,
  getAccount,
  getFunctions,
  getTablesDB,
  isAppwriteConfigured,
  makeAppwriteId,
} from '../lib/appwrite';
import { rankTechniciansWithMinHeap } from '../routing/technicianMatcher';
import {
  AdminActionRecord,
  AdminUser,
  AppNotification,
  AppUser,
  AvailabilityStatus,
  Customer,
  CustomerAddress,
  GeoLocation,
  JobAssignment,
  MapsGroundingInsight,
  MatchingCandidate,
  NotificationActionRoute,
  NotificationCategory,
  NotificationEventType,
  PreferredSchedule,
  RequestStatus,
  ServiceCategoryId,
  ServiceEstimate,
  ServiceHistoryRecord,
  ServiceRequest,
  ServiceReview,
  Technician,
  UrgencyLevel,
  UserRole,
  VerificationStatus,
} from '../types/fixnow';
import { formatCnicInput, isValidCnic } from '../utils/cnic';
import {
  calculateHaversineKm,
  formatDistanceKm,
  NEARBY_OFFER_RADIUS_KM,
  scoreFromDistanceKm,
} from '../utils/geo';
import { ensureUploadedImageUrl } from './appwriteStorage';
import { triggerForegroundBrowserAlert } from './pushNotifications';

export interface FixNowDatabaseState {
  users: AppUser[];
  requests: ServiceRequest[];
  assignments: JobAssignment[];
  history: ServiceHistoryRecord[];
  reviews: ServiceReview[];
  notifications: AppNotification[];
  adminActions: AdminActionRecord[];
  activeUserId: string | null;
}

export interface SubmitReviewInput {
  requestId: string;
  customerId: string;
  rating: number;
  comment: string;
  tags?: string[];
}

export interface SubmitEstimateInput {
  requestId: string;
  technicianId: string;
  labourCost: number;
  partsCost: number;
  additionalCharges: number;
  notes: string;
}

export interface RegisterCustomerInput {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  area: string;
  addressLine?: string;
  profilePicture?: string;
  location?: GeoLocation;
}

export interface RegisterTechnicianInput {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  area: string;
  cnicNumber: string;
  cnicImage?: string;
  profilePicture?: string;
  categories: ServiceCategoryId[];
  skills: string[];
  experienceYears: number;
  hourlyRate: number;
  bio: string;
  location?: GeoLocation;
}

export interface RegisterAdminInput {
  fullName: string;
  email: string;
  phone: string;
  password: string;
  area: string;
  department: string;
  location?: GeoLocation;
}

export interface CreateServiceRequestInput {
  customerId: string;
  categoryId: ServiceCategoryId;
  problemId: string;
  description: string;
  area: string;
  addressLine?: string;
  addressLabel?: string;
  locationInstructions?: string;
  location?: GeoLocation;
  mapsGrounding?: MapsGroundingInsight;
  urgency: UrgencyLevel;
  preferredSchedule?: PreferredSchedule;
  problemPhotos?: string[];
  matchingMode?: 'broadcast' | 'preferred';
  customerProposedRate?: number;
  preferredTechnicianId?: string;
  precomputedCandidates?: MatchingCandidate[];
  matchedBy?: 'cpp_dsa_engine' | 'local_fallback';
}

export function getEmptyDatabaseState(): FixNowDatabaseState {
  return {
    users: [],
    requests: [],
    assignments: [],
    history: [],
    reviews: [],
    notifications: [],
    adminActions: [],
    activeUserId: null,
  };
}

function validateEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (!raw) return fallback;
  if (typeof raw !== 'string') return raw as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

/**
 * Sanitizes Appwrite errors into clean user-facing messages without exposing
 * internal stack traces, project IDs, or database structure.
 */
export function toSafeErrorMessage(err: unknown, fallback: string): string {
  const msg =
    err instanceof Error
      ? err.message
      : typeof err === 'object' && err !== null && 'message' in err
        ? String((err as { message?: unknown }).message || '')
        : String(err || '');

  const lower = msg.toLowerCase();
  if (lower.includes('invalid credentials') || lower.includes('invalid `password`')) {
    return 'Incorrect email or password. Please check your credentials and try again.';
  }
  if (lower.includes('already exists') || lower.includes('user_already_exists')) {
    if (lower.includes('cnic')) {
      return 'A technician account with this CNIC number is already registered.';
    }
    return 'An account with this email address already exists. Try signing in instead.';
  }
  if (lower.includes('password must be between') || lower.includes('at least 8')) {
    return 'Password must be between 8 and 256 characters long.';
  }
  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return 'Too many attempts right now. Please wait a minute and try again.';
  }
  if (lower.includes('network') || lower.includes('failed to fetch')) {
    return 'Network error communicating with Appwrite Cloud. Please check your connection and retry.';
  }
  if (lower.includes('unauthorized') || lower.includes('missing scope')) {
    return 'You do not have permission to perform this action.';
  }
  if (msg && msg.length < 180 && !lower.includes('appwrite') && !lower.includes('collection')) {
    return msg;
  }
  return fallback;
}

interface AppwriteProfileRow {
  $id: string;
  userId: string;
  fullName: string;
  email: string;
  phone: string;
  avatarUrl?: string | null;
  role: UserRole;
  area?: string;
  addressLine?: string;
  locationJson?: string | null;
  department?: string;
  createdAt?: string;
  $createdAt?: string;
}

interface AppwriteTechnicianRow {
  $id: string;
  userId: string;
  fullName: string;
  phone?: string;
  cnic?: string;
  cnicImageUrl?: string | null;
  verificationSubmittedAt?: string | null;
  serviceCategories?: ServiceCategoryId[];
  skills?: string[];
  experienceYears?: number;
  hourlyRate?: number;
  availability?: AvailabilityStatus;
  verificationStatus?: VerificationStatus;
  reliabilityScore?: number;
  completedJobsCount?: number;
  rating?: number;
  reviewCount?: number;
  bio?: string;
}

interface AppwriteAddressRow {
  $id: string;
  userId: string;
  title: string;
  houseOrApartment?: string;
  address: string;
  city: string;
  instructions?: string | null;
  fullAddressLine?: string;
  latitude?: number | null;
  longitude?: number | null;
  isDefault?: boolean;
  createdAt?: string;
  $createdAt?: string;
}

interface AppwriteRequestRow {
  $id: string;
  customerId: string;
  customerName: string;
  technicianId?: string | null;
  assignedTechnicianName?: string | null;
  serviceCategory: ServiceCategoryId;
  problemId: string;
  problemName: string;
  description: string;
  images?: string[] | null;
  serviceAddress?: string | null;
  area: string;
  addressLabel?: string | null;
  locationInstructions?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  locationJson?: string | null;
  mapsGroundingJson?: string | null;
  urgency?: UrgencyLevel;
  preferredScheduleJson?: string | null;
  matchingMode?: 'broadcast' | 'preferred' | null;
  preferredTechnicianId?: string | null;
  customerProposedRate?: number | null;
  estimatedPrice?: number | null;
  finalPrice?: number | null;
  estimateJson?: string | null;
  offeredTechnicianIds?: string[] | null;
  rejectedTechnicianIds?: string[] | null;
  matchingCandidatesJson?: string | null;
  matchedBy?: 'cpp_dsa_engine' | 'local_fallback' | null;
  status: RequestStatus;
  statusHistory?: string | null;
  createdAt?: string;
  updatedAt?: string;
  $createdAt?: string;
  $updatedAt?: string;
}

interface AppwriteAssignmentRow {
  $id: string;
  requestId: string;
  technicianId: string;
  technicianName?: string;
  matchingScore?: number;
  offerStatus: JobAssignment['status'];
  proposedPrice?: number | null;
  offerNote?: string | null;
  counterOffer?: number | null;
  customerCounterNote?: string | null;
  responseStatus?: JobAssignment['negotiationStatus'] | null;
  negotiationHistoryJson?: string | null;
  rejectionReason?: string | null;
  createdAt?: string;
  updatedAt?: string;
  $createdAt?: string;
}

interface AppwriteReviewRow {
  $id: string;
  requestId: string;
  customerId: string;
  customerName: string;
  customerAvatarUrl?: string | null;
  technicianId: string;
  technicianName: string;
  serviceCategory: ServiceCategoryId;
  problemName: string;
  rating: number;
  review?: string;
  tags?: string[] | null;
  createdAt?: string;
  $createdAt?: string;
}

interface AppwriteHistoryRow {
  $id: string;
  requestId: string;
  customerId: string;
  technicianId: string;
  technicianName: string;
  serviceCategory: ServiceCategoryId;
  problemName: string;
  area?: string;
  finalPrice: number;
  completedAt?: string;
  $createdAt?: string;
}

export interface AppwriteNotificationRow {
  $id: string;
  userId: string;
  targetRole?: UserRole | null;
  title: string;
  message: string;
  notificationType?: 'info' | 'success' | 'warning';
  level?: 'info' | 'success' | 'warning';
  category?: NotificationCategory | null;
  eventType?: NotificationEventType | null;
  relatedRequestId?: string | null;
  assignmentId?: string | null;
  actionRoute?: NotificationActionRoute | null;
  dedupeKey?: string | null;
  isRead?: boolean;
  createdAt?: string;
  $createdAt?: string;
}

interface AppwriteAdminActionRow {
  $id: string;
  adminId: string;
  actionType: AdminActionRecord['actionType'];
  targetUserId?: string | null;
  targetName?: string;
  summary?: string;
  reversible?: boolean;
  previousData?: VerificationStatus | null;
  previousAvailability?: AvailabilityStatus | null;
  undone?: boolean;
  undoneAt?: string | null;
  createdAt?: string;
  $createdAt?: string;
}

function mapAddressRow(row: AppwriteAddressRow): CustomerAddress {
  const location: GeoLocation | undefined =
    typeof row.latitude === 'number' && typeof row.longitude === 'number'
      ? {
          lat: row.latitude,
          lng: row.longitude,
          updatedAt: row.createdAt || row.$createdAt || new Date().toISOString(),
          source: 'map_pin',
        }
      : undefined;

  return {
    id: row.$id,
    label: row.title,
    houseOrApartment: row.houseOrApartment || '',
    streetAndArea: row.address,
    city: row.city,
    instructions: row.instructions ?? undefined,
    fullAddressLine:
      row.fullAddressLine || [row.houseOrApartment, row.address, row.city].filter(Boolean).join(', '),
    location,
    isDefault: Boolean(row.isDefault),
    createdAt: row.createdAt || row.$createdAt || new Date().toISOString(),
  };
}

function mapUserRow(
  p: AppwriteProfileRow,
  techRow?: AppwriteTechnicianRow,
  addresses?: CustomerAddress[]
): AppUser {
  const location = safeJsonParse<GeoLocation | undefined>(p.locationJson, undefined);
  const base = {
    id: p.userId,
    fullName: p.fullName,
    email: p.email,
    phone: p.phone || '',
    area: p.area || '',
    profilePicture: p.avatarUrl ?? undefined,
    location,
    createdAt: p.createdAt || p.$createdAt || new Date().toISOString(),
  };

  if (p.role === 'technician') {
    const tech: Technician = {
      ...base,
      role: 'technician',
      cnicNumber: techRow?.cnic ?? '',
      cnicImage: techRow?.cnicImageUrl ?? undefined,
      verificationSubmittedAt: techRow?.verificationSubmittedAt ?? undefined,
      categories: techRow?.serviceCategories ?? ['electrical'],
      skills: techRow?.skills ?? [],
      experienceYears: techRow?.experienceYears ?? 0,
      hourlyRate: techRow?.hourlyRate ?? 1200,
      availability: techRow?.availability ?? 'offline',
      verificationStatus: techRow?.verificationStatus ?? 'pending',
      reliabilityScore: techRow?.reliabilityScore ?? 85,
      completedJobsCount: techRow?.completedJobsCount ?? 0,
      rating: Number(techRow?.rating ?? 0),
      reviewCount: techRow?.reviewCount ?? 0,
      bio: techRow?.bio ?? '',
    };
    return tech;
  }

  if (p.role === 'admin') {
    const adm: AdminUser = {
      ...base,
      role: 'admin',
      department: p.department || 'Operations & Quality',
    };
    return adm;
  }

  const cust: Customer = {
    ...base,
    role: 'customer',
    addressLine: p.addressLine || '',
    savedAddresses: addresses && addresses.length > 0 ? addresses : undefined,
  };
  return cust;
}

function mapReviewRow(row: AppwriteReviewRow): ServiceReview {
  return {
    id: row.$id,
    requestId: row.requestId,
    customerId: row.customerId,
    customerName: row.customerName,
    customerProfilePicture: row.customerAvatarUrl ?? undefined,
    technicianId: row.technicianId,
    technicianName: row.technicianName,
    categoryId: row.serviceCategory,
    problemName: row.problemName,
    rating: row.rating,
    comment: row.review || '',
    tags: row.tags ?? undefined,
    createdAt: row.createdAt || row.$createdAt || new Date().toISOString(),
  };
}

function mapRequestRow(row: AppwriteRequestRow, review?: ServiceReview): ServiceRequest {
  const locationFromCols: GeoLocation | undefined =
    typeof row.latitude === 'number' && typeof row.longitude === 'number'
      ? {
          lat: row.latitude,
          lng: row.longitude,
          updatedAt: row.updatedAt || row.$updatedAt || new Date().toISOString(),
          source: 'gps',
        }
      : undefined;

  return {
    id: row.$id,
    customerId: row.customerId,
    customerName: row.customerName,
    categoryId: row.serviceCategory,
    problemId: row.problemId,
    problemName: row.problemName,
    description: row.description,
    area: row.area,
    addressLine: row.serviceAddress ?? undefined,
    addressLabel: row.addressLabel ?? undefined,
    locationInstructions: row.locationInstructions ?? undefined,
    location: safeJsonParse<GeoLocation | undefined>(row.locationJson, locationFromCols),
    mapsGrounding: safeJsonParse<MapsGroundingInsight | undefined>(row.mapsGroundingJson, undefined),
    urgency: row.urgency || 'normal',
    preferredSchedule: safeJsonParse<PreferredSchedule | undefined>(row.preferredScheduleJson, undefined),
    problemPhotos: row.images && row.images.length > 0 ? row.images : undefined,
    matchingMode: row.matchingMode ?? undefined,
    preferredTechnicianId: row.preferredTechnicianId ?? undefined,
    status: row.status,
    assignedTechnicianId: row.technicianId ?? undefined,
    assignedTechnicianName: row.assignedTechnicianName ?? undefined,
    customerProposedRate: row.customerProposedRate ?? undefined,
    agreedRate: row.finalPrice ?? undefined,
    offeredTechnicianIds: row.offeredTechnicianIds ?? undefined,
    rejectedTechnicianIds: row.rejectedTechnicianIds ?? undefined,
    matchingCandidates: safeJsonParse<MatchingCandidate[] | undefined>(
      row.matchingCandidatesJson,
      undefined
    ),
    matchedBy: row.matchedBy ?? undefined,
    estimate: safeJsonParse<ServiceEstimate | undefined>(row.estimateJson, undefined),
    review,
    statusHistory: safeJsonParse<ServiceRequest['statusHistory']>(row.statusHistory, []),
    createdAt: row.createdAt || row.$createdAt || new Date().toISOString(),
    updatedAt: row.updatedAt || row.$updatedAt || new Date().toISOString(),
  };
}

function mapAssignmentRow(row: AppwriteAssignmentRow): JobAssignment {
  return {
    id: row.$id,
    requestId: row.requestId,
    technicianId: row.technicianId,
    technicianName: row.technicianName || 'Technician',
    matchingScore: row.matchingScore ?? 0,
    status: row.offerStatus,
    offeredRate: row.proposedPrice ?? undefined,
    offerNote: row.offerNote ?? undefined,
    customerCounterRate: row.counterOffer ?? undefined,
    customerCounterNote: row.customerCounterNote ?? undefined,
    negotiationStatus: row.responseStatus ?? undefined,
    negotiationHistory: safeJsonParse<JobAssignment['negotiationHistory']>(
      row.negotiationHistoryJson,
      undefined
    ),
    assignedAt: row.createdAt || row.$createdAt || new Date().toISOString(),
    respondedAt: row.updatedAt ?? undefined,
    rejectionReason: row.rejectionReason ?? undefined,
  };
}

function mapHistoryRow(row: AppwriteHistoryRow): ServiceHistoryRecord {
  return {
    id: row.$id,
    requestId: row.requestId,
    customerId: row.customerId,
    technicianId: row.technicianId,
    technicianName: row.technicianName,
    categoryId: row.serviceCategory,
    problemName: row.problemName,
    area: row.area || '',
    finalCost: row.finalPrice,
    completedAt: row.completedAt || row.$createdAt || new Date().toISOString(),
  };
}

export function mapNotificationRow(row: AppwriteNotificationRow): AppNotification {
  return {
    id: row.$id,
    userId: row.userId,
    targetRole: row.targetRole ?? undefined,
    title: row.title,
    message: row.message,
    type: row.notificationType || row.level || 'info',
    category: row.category ?? undefined,
    eventType: row.eventType ?? undefined,
    requestId: row.relatedRequestId ?? undefined,
    assignmentId: row.assignmentId ?? undefined,
    actionRoute: row.actionRoute ?? undefined,
    dedupeKey: row.dedupeKey ?? undefined,
    read: Boolean(row.isRead),
    createdAt: row.createdAt || row.$createdAt || new Date().toISOString(),
  };
}

function mapAdminActionRow(row: AppwriteAdminActionRow): AdminActionRecord {
  return {
    id: row.$id,
    adminId: row.adminId,
    actionType: row.actionType,
    targetId: row.targetUserId ?? '',
    targetName: row.targetName || '',
    summary: row.summary || '',
    reversible: Boolean(row.reversible),
    previousState: row.previousData ?? undefined,
    previousAvailability: row.previousAvailability ?? undefined,
    undone: Boolean(row.undone),
    undoneAt: row.undoneAt ?? undefined,
    createdAt: row.createdAt || row.$createdAt || new Date().toISOString(),
  };
}

async function callOperationsFunction<T = Record<string, unknown>>(
  action: string,
  payload: Record<string, unknown> = {}
): Promise<T & { ok?: boolean; error?: string }> {
  const functions = getFunctions();
  const execution = await functions.createExecution({
    functionId: APPWRITE_IDS.functions.operations,
    body: JSON.stringify({ action, payload }),
    async: false,
    method: ExecutionMethod.POST,
  });

  if (!execution.responseBody) {
    if (execution.errors) {
      throw new Error(execution.errors);
    }
    throw new Error('Empty response from Appwrite Function.');
  }
  const parsed = JSON.parse(execution.responseBody) as T & { ok?: boolean; error?: string };
  return parsed;
}

async function dispatchCloudNotification(payload: {
  id?: string;
  userId: string;
  targetRole: UserRole;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning';
  category: NotificationCategory;
  eventType: NotificationEventType;
  requestId?: string;
  assignmentId?: string;
  actionRoute?: NotificationActionRoute;
  dedupeKey?: string;
}): Promise<void> {
  if (!isAppwriteConfigured) return;
  try {
    const res = await callOperationsFunction('dispatch_notification', payload);
    if (res.ok && typeof window !== 'undefined') {
      const account = getAccount();
      const me = await account.get().catch(() => null);
      if (me?.$id === payload.userId) {
        triggerForegroundBrowserAlert({
          id: payload.id || `ntf_${Date.now()}`,
          userId: payload.userId,
          targetRole: payload.targetRole,
          title: payload.title,
          message: payload.message,
          type: payload.type,
          category: payload.category,
          eventType: payload.eventType,
          requestId: payload.requestId,
          assignmentId: payload.assignmentId,
          actionRoute: payload.actionRoute,
          dedupeKey: payload.dedupeKey,
          read: false,
          createdAt: new Date().toISOString(),
        });
      }
    }
  } catch {
    // Non-blocking notification failure
  }
}

export async function fetchPublicHasAdminAccount(): Promise<boolean> {
  if (!isAppwriteConfigured) return false;
  try {
    const res = await callOperationsFunction<{ hasAdminAccount?: boolean }>('has_admin_account', {});
    return Boolean(res.hasAdminAccount);
  } catch {
    return false;
  }
}

export async function fetchUserProfileById(userId: string): Promise<AppUser | null> {
  if (!isAppwriteConfigured) return null;
  const tablesDB = getTablesDB();
  const profileRes = await tablesDB.listRows({
    databaseId: APPWRITE_IDS.databaseId,
    tableId: APPWRITE_IDS.tables.profiles,
    queries: [Query.equal('userId', userId), Query.limit(1)],
  });

  const p = profileRes.rows[0] as unknown as AppwriteProfileRow | undefined;
  if (!p) return null;

  let techRow: AppwriteTechnicianRow | undefined;
  let addresses: CustomerAddress[] | undefined;

  if (p.role === 'technician') {
    const techRes = await tablesDB.listRows({
      databaseId: APPWRITE_IDS.databaseId,
      tableId: APPWRITE_IDS.tables.technicianProfiles,
      queries: [Query.equal('userId', userId), Query.limit(1)],
    });
    techRow = techRes.rows[0] as unknown as AppwriteTechnicianRow | undefined;
  } else if (p.role === 'customer') {
    const addrRes = await tablesDB.listRows({
      databaseId: APPWRITE_IDS.databaseId,
      tableId: APPWRITE_IDS.tables.customerAddresses,
      queries: [Query.equal('userId', userId), Query.orderDesc('isDefault'), Query.limit(50)],
    });
    addresses = (addrRes.rows as unknown as AppwriteAddressRow[]).map(mapAddressRow);
  }

  return mapUserRow(p, techRow, addresses);
}

export async function fetchWorkspaceSnapshot(activeUserId: string): Promise<FixNowDatabaseState> {
  if (!isAppwriteConfigured) return getEmptyDatabaseState();

  const tablesDB = getTablesDB();
  const dbId = APPWRITE_IDS.databaseId;

  const [
    directoryRes,
    addressesRes,
    requestsRes,
    assignmentsRes,
    reviewsRes,
    historyRes,
    notificationsRes,
    adminActionsRes,
  ] = await Promise.all([
    callOperationsFunction<{
      profiles?: AppwriteProfileRow[];
      technicianProfiles?: AppwriteTechnicianRow[];
    }>('get_workspace_directory', {}).catch(() => ({
      profiles: [] as AppwriteProfileRow[],
      technicianProfiles: [] as AppwriteTechnicianRow[],
    })),
    tablesDB
      .listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.customerAddresses,
        queries: [Query.equal('userId', activeUserId), Query.orderDesc('isDefault'), Query.limit(50)],
      })
      .catch(() => ({ rows: [] })),
    tablesDB
      .listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.serviceRequests,
        queries: [Query.orderDesc('createdAt'), Query.limit(200)],
      })
      .catch(() => ({ rows: [] })),
    tablesDB
      .listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.jobAssignments,
        queries: [Query.orderDesc('createdAt'), Query.limit(300)],
      })
      .catch(() => ({ rows: [] })),
    tablesDB
      .listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.serviceReviews,
        queries: [Query.orderDesc('createdAt'), Query.limit(200)],
      })
      .catch(() => ({ rows: [] })),
    tablesDB
      .listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.serviceHistory,
        queries: [Query.orderDesc('completedAt'), Query.limit(200)],
      })
      .catch(() => ({ rows: [] })),
    tablesDB
      .listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.notifications,
        queries: [
          Query.equal('userId', activeUserId),
          Query.orderDesc('createdAt'),
          Query.limit(200),
        ],
      })
      .catch(() => ({ rows: [] })),
    tablesDB
      .listRows({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.adminActions,
        queries: [Query.orderDesc('createdAt'), Query.limit(200)],
      })
      .catch(() => ({ rows: [] })),
  ]);

  const techMap = new Map<string, AppwriteTechnicianRow>();
  if (Array.isArray(directoryRes.technicianProfiles)) {
    directoryRes.technicianProfiles.forEach((row) => techMap.set(row.userId, row));
  }

  const addrByCustomer = new Map<string, CustomerAddress[]>();
  (addressesRes.rows as unknown as AppwriteAddressRow[]).forEach((row) => {
    const list = addrByCustomer.get(row.userId) ?? [];
    list.push(mapAddressRow(row));
    addrByCustomer.set(row.userId, list);
  });

  const users: AppUser[] = Array.isArray(directoryRes.profiles)
    ? directoryRes.profiles.map((p) =>
        mapUserRow(p, techMap.get(p.userId), addrByCustomer.get(p.userId))
      )
    : [];

  const reviews = (reviewsRes.rows as unknown as AppwriteReviewRow[]).map(mapReviewRow);
  const reviewByRequestId = new Map<string, ServiceReview>();
  reviews.forEach((rev) => reviewByRequestId.set(rev.requestId, rev));

  const requests = (requestsRes.rows as unknown as AppwriteRequestRow[]).map((row) =>
    mapRequestRow(row, reviewByRequestId.get(row.$id))
  );
  const assignments = (assignmentsRes.rows as unknown as AppwriteAssignmentRow[]).map(
    mapAssignmentRow
  );
  const history = (historyRes.rows as unknown as AppwriteHistoryRow[]).map(mapHistoryRow);
  const notifications = (notificationsRes.rows as unknown as AppwriteNotificationRow[]).map(
    mapNotificationRow
  );
  const adminActions = (adminActionsRes.rows as unknown as AppwriteAdminActionRow[]).map(
    mapAdminActionRow
  );

  return {
    users,
    requests,
    assignments,
    history,
    reviews,
    notifications,
    adminActions,
    activeUserId,
  };
}

function getAuthRedirectUrl(flow: 'verify' | 'recovery'): string {
  if (typeof window === 'undefined') return 'http://localhost:3000';
  return `${window.location.origin}/?authFlow=${flow}`;
}

export const appwriteRepository = {
  async login(
    email: string,
    password: string,
    expectedRole?: UserRole
  ): Promise<{ user?: AppUser; error?: string; needsEmailVerification?: boolean }> {
    const trimmedEmail = email.trim().toLowerCase();
    if (!validateEmail(trimmedEmail)) {
      return { error: 'Please enter a valid email address.' };
    }
    if (!password || password.length < 8) {
      return { error: 'Password must be at least 8 characters.' };
    }

    try {
      const account = getAccount();
      // Clear any stale existing session first so createEmailPasswordSession never throws user_session_already_exists
      await account.deleteSession({ sessionId: 'current' }).catch(() => undefined);
      await account.createEmailPasswordSession({ email: trimmedEmail, password });

      const authUser = await account.get();
      const profile = await fetchUserProfileById(authUser.$id);
      if (!profile) {
        await account.deleteSession({ sessionId: 'current' }).catch(() => undefined);
        return { error: 'Account profile was not found. Please register again or contact support.' };
      }

      if (expectedRole && profile.role !== expectedRole) {
        await account.deleteSession({ sessionId: 'current' }).catch(() => undefined);
        return {
          error: `This account is registered as a ${profile.role}. Please switch to the ${profile.role} role to sign in.`,
        };
      }

      return { user: profile };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Unable to sign in right now.') };
    }
  },

  async logout(): Promise<void> {
    if (!isAppwriteConfigured) return;
    try {
      const account = getAccount();
      await account.deleteSession({ sessionId: 'current' });
    } catch {
      // Already signed out
    }
  },

  async resendVerificationEmail(email: string): Promise<{ ok?: boolean; error?: string }> {
    const trimmed = email.trim().toLowerCase();
    if (!validateEmail(trimmed)) {
      return { error: 'Enter a valid email address to resend verification.' };
    }
    try {
      const account = getAccount();
      await account.createVerification({ url: getAuthRedirectUrl('verify') });
      return { ok: true };
    } catch (err) {
      return {
        error: toSafeErrorMessage(
          err,
          'Please sign in first or verify Appwrite email settings before resending verification.'
        ),
      };
    }
  },

  async completeEmailVerification(
    userId: string,
    secret: string
  ): Promise<{ ok?: boolean; error?: string }> {
    try {
      const account = getAccount();
      await account.updateVerification({ userId, secret });
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Verification link is invalid or expired.') };
    }
  },

  async sendPasswordReset(email: string): Promise<{ ok?: boolean; error?: string }> {
    const trimmed = email.trim().toLowerCase();
    if (!validateEmail(trimmed)) {
      return { error: 'Please enter a valid email address.' };
    }
    try {
      const account = getAccount();
      await account.createRecovery({
        email: trimmed,
        url: getAuthRedirectUrl('recovery'),
      });
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not send password reset email.') };
    }
  },

  async completePasswordRecovery(
    userId: string,
    secret: string,
    newPassword: string
  ): Promise<{ ok?: boolean; error?: string }> {
    if (!newPassword || newPassword.length < 8) {
      return { error: 'Password must be at least 8 characters.' };
    }
    try {
      const account = getAccount();
      await account.updateRecovery({ userId, secret, password: newPassword });
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Reset link is invalid or expired.') };
    }
  },

  async updatePassword(
    newPassword: string,
    oldPassword?: string
  ): Promise<{ ok?: boolean; error?: string }> {
    if (!newPassword || newPassword.length < 8) {
      return { error: 'Password must be at least 8 characters.' };
    }
    try {
      const account = getAccount();
      await account.updatePassword({
        password: newPassword,
        ...(oldPassword ? { oldPassword } : {}),
      });
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Failed to update password.') };
    }
  },

  async registerCustomer(input: RegisterCustomerInput): Promise<{
    user?: Customer;
    needsEmailVerification?: boolean;
    error?: string;
  }> {
    if (!input.fullName.trim() || input.fullName.trim().length < 2) {
      return { error: 'Full name must be at least 2 characters.' };
    }
    if (!validateEmail(input.email)) {
      return { error: 'Please enter a valid email address.' };
    }
    if (!input.phone.trim() || input.phone.trim().length < 7) {
      return { error: 'Please enter a valid phone number.' };
    }
    if (!input.password || input.password.length < 8) {
      return { error: 'Password must be at least 8 characters.' };
    }
    if (!input.area.trim()) {
      return { error: 'Please select your residential service area.' };
    }

    try {
      const account = getAccount();
      const trimmedEmail = input.email.trim().toLowerCase();
      await account.deleteSession({ sessionId: 'current' }).catch(() => undefined);

      const authUser = await account.create({
        userId: ID.unique(),
        email: trimmedEmail,
        password: input.password,
        name: input.fullName.trim(),
      });
      await account.createEmailPasswordSession({ email: trimmedEmail, password: input.password });

      const uploadedAvatar = await ensureUploadedImageUrl(
        input.profilePicture,
        'avatar',
        authUser.$id
      );

      const regRes = await callOperationsFunction('register_profile', {
        role: 'customer',
        fullName: input.fullName.trim(),
        email: trimmedEmail,
        phone: input.phone.trim(),
        area: input.area.trim(),
        addressLine: input.addressLine?.trim() || '',
        avatarUrl: uploadedAvatar,
        location: input.location || null,
      });

      if (!regRes.ok) {
        return { error: regRes.error || 'Could not initialize customer profile.' };
      }

      await account.createVerification({ url: getAuthRedirectUrl('verify') }).catch(() => undefined);
      const profile = await fetchUserProfileById(authUser.$id);
      return { user: (profile as Customer | null) ?? undefined };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not create customer account.') };
    }
  },

  async registerTechnician(input: RegisterTechnicianInput): Promise<{
    user?: Technician;
    needsEmailVerification?: boolean;
    error?: string;
  }> {
    if (!input.fullName.trim() || input.fullName.trim().length < 2) {
      return { error: 'Full name must be at least 2 characters.' };
    }
    if (!validateEmail(input.email)) {
      return { error: 'Please enter a valid email address.' };
    }
    if (!input.phone.trim() || input.phone.trim().length < 7) {
      return { error: 'Please enter a valid phone number.' };
    }
    if (!input.password || input.password.length < 8) {
      return { error: 'Password must be at least 8 characters.' };
    }
    if (!input.area.trim()) {
      return { error: 'Please select your primary service area.' };
    }
    const formattedCnic = formatCnicInput(input.cnicNumber || '');
    if (!isValidCnic(formattedCnic)) {
      return { error: 'Please enter a valid 13-digit Pakistani CNIC number (XXXXX-XXXXXXX-X).' };
    }
    if (input.categories.length === 0 || input.skills.length === 0) {
      return { error: 'Select at least one home repair category and skill.' };
    }
    if (input.hourlyRate < 500) {
      return { error: 'Standard visit/hourly rate must be at least Rs. 500.' };
    }

    try {
      const account = getAccount();
      const trimmedEmail = input.email.trim().toLowerCase();
      await account.deleteSession({ sessionId: 'current' }).catch(() => undefined);

      const authUser = await account.create({
        userId: ID.unique(),
        email: trimmedEmail,
        password: input.password,
        name: input.fullName.trim(),
      });
      await account.createEmailPasswordSession({ email: trimmedEmail, password: input.password });

      const [uploadedAvatar, uploadedCnic] = await Promise.all([
        ensureUploadedImageUrl(input.profilePicture, 'avatar', authUser.$id),
        ensureUploadedImageUrl(input.cnicImage, 'cnic', authUser.$id),
      ]);

      const regRes = await callOperationsFunction('register_profile', {
        role: 'technician',
        fullName: input.fullName.trim(),
        email: trimmedEmail,
        phone: input.phone.trim(),
        area: input.area.trim(),
        avatarUrl: uploadedAvatar,
        location: input.location || null,
        cnicNumber: formattedCnic,
        cnicImageUrl: uploadedCnic,
        categories: input.categories,
        skills: input.skills,
        experienceYears: Math.max(0, input.experienceYears),
        hourlyRate: Math.round(input.hourlyRate),
        bio: input.bio.trim() || 'Residential repair technician registered on FixNow Pakistan.',
      });

      if (!regRes.ok) {
        return { error: regRes.error || 'Could not initialize technician profile.' };
      }

      await account.createVerification({ url: getAuthRedirectUrl('verify') }).catch(() => undefined);
      const profile = await fetchUserProfileById(authUser.$id);
      return { user: (profile as Technician | null) ?? undefined };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not register technician account.') };
    }
  },

  async registerAdmin(input: RegisterAdminInput): Promise<{
    user?: AdminUser;
    needsEmailVerification?: boolean;
    error?: string;
  }> {
    if (!input.fullName.trim() || input.fullName.trim().length < 2) {
      return { error: 'Full name must be at least 2 characters.' };
    }
    if (!validateEmail(input.email)) {
      return { error: 'Please enter a valid email address.' };
    }
    if (!input.phone.trim() || input.phone.trim().length < 7) {
      return { error: 'Please enter a valid phone number.' };
    }
    if (!input.password || input.password.length < 8) {
      return { error: 'Password must be at least 8 characters.' };
    }
    if (!input.area.trim()) {
      return { error: 'Please select your operational service area.' };
    }

    try {
      const adminExists = await fetchPublicHasAdminAccount();
      if (adminExists) {
        return { error: 'An administrator account already exists. Please sign in instead.' };
      }

      const account = getAccount();
      const trimmedEmail = input.email.trim().toLowerCase();
      await account.deleteSession({ sessionId: 'current' }).catch(() => undefined);

      const authUser = await account.create({
        userId: ID.unique(),
        email: trimmedEmail,
        password: input.password,
        name: input.fullName.trim(),
      });
      await account.createEmailPasswordSession({ email: trimmedEmail, password: input.password });

      const regRes = await callOperationsFunction('register_profile', {
        role: 'admin',
        fullName: input.fullName.trim(),
        email: trimmedEmail,
        phone: input.phone.trim(),
        area: input.area.trim(),
        department: input.department.trim() || 'Operations & Quality',
        location: input.location || null,
      });

      if (!regRes.ok) {
        return { error: regRes.error || 'Could not initialize administrator account.' };
      }

      await account.createVerification({ url: getAuthRedirectUrl('verify') }).catch(() => undefined);
      const profile = await fetchUserProfileById(authUser.$id);
      return { user: (profile as AdminUser | null) ?? undefined };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not create administrator account.') };
    }
  },

  async updateUserProfile(
    userId: string,
    currentUser: AppUser,
    updates: {
      fullName: string;
      phone: string;
      area: string;
      addressLine?: string;
      bio?: string;
      hourlyRate?: number;
      cnicNumber?: string;
      cnicImage?: string | null;
      profilePicture?: string | null;
    }
  ): Promise<{ user?: AppUser; error?: string }> {
    if (!updates.fullName.trim() || updates.fullName.trim().length < 2) {
      return { error: 'Full name must be at least 2 characters.' };
    }
    if (!updates.phone.trim() || updates.phone.trim().length < 7) {
      return { error: 'Please enter a valid phone number.' };
    }
    if (!updates.area.trim()) {
      return { error: 'Please enter your city and service area.' };
    }

    try {
      const tablesDB = getTablesDB();
      const dbId = APPWRITE_IDS.databaseId;
      const now = new Date().toISOString();

      let nextPicture: string | null = currentUser.profilePicture ?? null;
      if (updates.profilePicture === null) {
        nextPicture = null;
      } else if (updates.profilePicture !== undefined) {
        nextPicture = await ensureUploadedImageUrl(updates.profilePicture, 'avatar', userId);
      }

      const profileRowId = makeAppwriteId('prf', userId);
      await tablesDB.updateRow({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.profiles,
        rowId: profileRowId,
        data: {
          fullName: updates.fullName.trim(),
          phone: updates.phone.trim(),
          area: updates.area.trim(),
          ...(currentUser.role === 'customer'
            ? { addressLine: updates.addressLine ?? currentUser.addressLine ?? '' }
            : {}),
          avatarUrl: nextPicture,
          updatedAt: now,
        },
      });

      if (currentUser.role === 'technician') {
        const nextCnic =
          updates.cnicNumber !== undefined
            ? formatCnicInput(updates.cnicNumber)
            : formatCnicInput(currentUser.cnicNumber || '');

        if (!isValidCnic(nextCnic)) {
          return { error: 'Please enter a valid 13-digit Pakistani CNIC number (XXXXX-XXXXXXX-X).' };
        }

        let nextCnicImage: string | null = currentUser.cnicImage ?? null;
        if (updates.cnicImage === null) {
          nextCnicImage = null;
        } else if (updates.cnicImage !== undefined) {
          nextCnicImage = await ensureUploadedImageUrl(updates.cnicImage, 'cnic', userId);
        }

        const techRowId = makeAppwriteId('tch', userId);
        await tablesDB.updateRow({
          databaseId: dbId,
          tableId: APPWRITE_IDS.tables.technicianProfiles,
          rowId: techRowId,
          data: {
            fullName: updates.fullName.trim(),
            phone: updates.phone.trim(),
            bio: updates.bio ?? currentUser.bio,
            hourlyRate: Math.max(500, Math.round(updates.hourlyRate ?? currentUser.hourlyRate)),
            cnic: nextCnic,
            cnicImageUrl: nextCnicImage,
            updatedAt: now,
          },
        });
      }

      const updated = await fetchUserProfileById(userId);
      return { user: updated ?? undefined };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not update profile.') };
    }
  },

  async updateUserProfilePicture(
    userId: string,
    profilePicture: string | null
  ): Promise<{ user?: AppUser; error?: string }> {
    try {
      const tablesDB = getTablesDB();
      const uploadedUrl =
        profilePicture === null
          ? null
          : await ensureUploadedImageUrl(profilePicture, 'avatar', userId);

      await tablesDB.updateRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.profiles,
        rowId: makeAppwriteId('prf', userId),
        data: {
          avatarUrl: uploadedUrl,
          updatedAt: new Date().toISOString(),
        },
      });
      const updated = await fetchUserProfileById(userId);
      return { user: updated ?? undefined };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not update profile photo.') };
    }
  },

  async saveCustomerAddress(
    customer: Customer,
    payload: {
      id?: string;
      label: string;
      houseOrApartment: string;
      streetAndArea: string;
      city: string;
      instructions?: string;
      location?: GeoLocation;
      makePrimary?: boolean;
    }
  ): Promise<{ customer?: Customer; address?: CustomerAddress; error?: string }> {
    const house = payload.houseOrApartment.trim();
    const street = payload.streetAndArea.trim();
    const city = payload.city.trim();
    if (!house) return { error: 'Please enter a house or apartment number.' };
    if (!street) return { error: 'Please enter your street and area.' };
    if (!city) return { error: 'Please select or enter your city.' };

    try {
      const tablesDB = getTablesDB();
      const dbId = APPWRITE_IDS.databaseId;
      const areaValue = street.toLowerCase().includes(city.toLowerCase())
        ? street
        : `${street}, ${city}`;
      const fullAddressLine = [house, areaValue].filter(Boolean).join(', ');
      const existingCount = customer.savedAddresses?.length ?? 0;
      const isDefault = Boolean(payload.makePrimary) || existingCount === 0;
      const rowId = payload.id ? payload.id.slice(0, 36) : makeAppwriteId('adr');
      const now = new Date().toISOString();

      if (isDefault) {
        const existingAddrs = await tablesDB.listRows({
          databaseId: dbId,
          tableId: APPWRITE_IDS.tables.customerAddresses,
          queries: [Query.equal('userId', customer.id), Query.equal('isDefault', true)],
        });
        await Promise.all(
          existingAddrs.rows.map((r) =>
            tablesDB.updateRow({
              databaseId: dbId,
              tableId: APPWRITE_IDS.tables.customerAddresses,
              rowId: r.$id,
              data: { isDefault: false },
            })
          )
        );
      }

      const savedRow = await tablesDB.upsertRow({
        databaseId: dbId,
        tableId: APPWRITE_IDS.tables.customerAddresses,
        rowId,
        data: {
          userId: customer.id,
          title: payload.label.trim() || 'Other',
          houseOrApartment: house,
          address: street,
          city,
          instructions: payload.instructions?.trim() || null,
          fullAddressLine,
          latitude: payload.location?.lat ?? null,
          longitude: payload.location?.lng ?? null,
          isDefault,
          createdAt: now,
        },
        permissions: [
          Permission.read(Role.user(customer.id)),
          Permission.update(Role.user(customer.id)),
          Permission.delete(Role.user(customer.id)),
          Permission.read(Role.label('admin')),
        ],
      });

      if (isDefault) {
        await tablesDB.updateRow({
          databaseId: dbId,
          tableId: APPWRITE_IDS.tables.profiles,
          rowId: makeAppwriteId('prf', customer.id),
          data: {
            area: areaValue,
            addressLine: house,
            ...(payload.location ? { locationJson: JSON.stringify(payload.location) } : {}),
            updatedAt: now,
          },
        });
      }

      const updatedCustomer = (await fetchUserProfileById(customer.id)) as Customer | null;
      return {
        customer: updatedCustomer ?? undefined,
        address: mapAddressRow(savedRow as unknown as AppwriteAddressRow),
      };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not save address.') };
    }
  },

  async submitTechnicianVerificationRequest(
    technician: Technician,
    payload: { cnicNumber: string; cnicImage?: string | null; note?: string }
  ): Promise<{ technician?: Technician; error?: string }> {
    const formattedCnic = formatCnicInput(payload.cnicNumber || '');
    if (!isValidCnic(formattedCnic)) {
      return { error: 'Please enter a valid 13-digit Pakistani CNIC number (XXXXX-XXXXXXX-X).' };
    }

    try {
      let nextCnicImage: string | null = technician.cnicImage ?? null;
      if (payload.cnicImage === null) {
        nextCnicImage = null;
      } else if (payload.cnicImage !== undefined) {
        nextCnicImage = await ensureUploadedImageUrl(payload.cnicImage, 'cnic', technician.id);
      }

      const res = await callOperationsFunction('submit_cnic_verification', {
        cnicNumber: formattedCnic,
        cnicImage: nextCnicImage,
        note: payload.note,
      });

      if (!res.ok) {
        return { error: res.error || 'Could not submit verification request.' };
      }
      const updated = (await fetchUserProfileById(technician.id)) as Technician | null;
      return { technician: updated ?? undefined };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not submit verification request.') };
    }
  },

  async updateTechnicianAvailability(
    technician: Technician,
    availability: AvailabilityStatus
  ): Promise<{ technician?: Technician; error?: string }> {
    if (technician.verificationStatus !== 'verified' && availability === 'online') {
      return { error: 'Account must be verified by an administrator before going Online.' };
    }
    try {
      const tablesDB = getTablesDB();
      await tablesDB.updateRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.technicianProfiles,
        rowId: makeAppwriteId('tch', technician.id),
        data: { availability, updatedAt: new Date().toISOString() },
      });
      const updated = (await fetchUserProfileById(technician.id)) as Technician | null;
      return { technician: updated ?? undefined };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not update availability status.') };
    }
  },

  async updateUserLocation(
    userId: string,
    location: GeoLocation
  ): Promise<{ user?: AppUser; error?: string }> {
    if (!Number.isFinite(location.lat) || !Number.isFinite(location.lng)) {
      return { error: 'Valid latitude and longitude coordinates are required.' };
    }
    try {
      const tablesDB = getTablesDB();
      const nextLoc: GeoLocation = {
        ...location,
        updatedAt: location.updatedAt || new Date().toISOString(),
      };
      await tablesDB.updateRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.profiles,
        rowId: makeAppwriteId('prf', userId),
        data: {
          locationJson: JSON.stringify(nextLoc),
          updatedAt: new Date().toISOString(),
        },
      });
      const updated = await fetchUserProfileById(userId);
      return { user: updated ?? undefined };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not save location.') };
    }
  },

  async createServiceRequest(
    input: CreateServiceRequestInput,
    currentUsers: AppUser[],
    existingRequests: ServiceRequest[]
  ): Promise<{ request?: ServiceRequest; error?: string }> {
    const trimmedDesc = input.description.trim();
    if (!trimmedDesc || trimmedDesc.length < 10) {
      return { error: 'Please describe the issue in at least 10 characters so the technician can prepare.' };
    }
    if (!input.area.trim()) {
      return { error: 'Please select your residential service area.' };
    }

    const category = HOME_SERVICE_CATEGORIES.find((c) => c.id === input.categoryId);
    const problem = category?.problems.find((p) => p.id === input.problemId);
    if (!category || !problem) {
      return { error: 'Please select a valid home repair category and problem.' };
    }

    let cleanProposedRate: number | undefined;
    if (input.customerProposedRate !== undefined && !Number.isNaN(input.customerProposedRate)) {
      const parsedBudget = Math.round(Number(input.customerProposedRate));
      if (parsedBudget < 500) {
        return { error: 'Proposed target budget must be at least Rs. 500 (or leave blank for technician offers).' };
      }
      cleanProposedRate = parsedBudget;
    }

    const customer = currentUsers.find(
      (u): u is Customer => u.id === input.customerId && u.role === 'customer'
    );
    if (!customer) {
      return { error: 'Customer account not found.' };
    }

    const duplicateOpen = existingRequests.find(
      (r) =>
        r.customerId === customer.id &&
        r.problemId === problem.id &&
        r.status !== 'completed' &&
        r.status !== 'cancelled'
    );
    if (duplicateOpen) {
      return {
        error: `You already have an active ${problem.name} request (${duplicateOpen.id}). Open it in Requests to track progress.`,
      };
    }

    const requestLocation = input.location ?? customer.location;
    let candidates: MatchingCandidate[] = [];
    const matchedBy: 'cpp_dsa_engine' | 'local_fallback' =
      input.matchedBy === 'cpp_dsa_engine' && Array.isArray(input.precomputedCandidates)
        ? 'cpp_dsa_engine'
        : 'local_fallback';

    if (matchedBy === 'cpp_dsa_engine' && input.precomputedCandidates) {
      candidates = input.precomputedCandidates;
    } else {
      const technicians = currentUsers.filter((u): u is Technician => u.role === 'technician');
      candidates = rankTechniciansWithMinHeap({
        categoryId: category.id,
        problemName: problem.name,
        area: input.area,
        baseVisitFee: problem.baseVisitFee,
        requestLocation,
        technicians,
      });
    }

    if (requestLocation) {
      candidates = candidates
        .map((cand) => {
          const techRecord = currentUsers.find(
            (u): u is Technician => u.id === cand.technicianId && u.role === 'technician'
          );
          if (techRecord?.location) {
            const distanceKm = calculateHaversineKm(requestLocation, techRecord.location);
            const gpsAreaScore = scoreFromDistanceKm(distanceKm);
            const totalScore = Math.round(
              0.4 * cand.skillScore +
                0.3 * gpsAreaScore +
                0.2 * cand.reliabilityScore +
                0.1 * cand.priceScore
            );
            return { ...cand, areaScore: gpsAreaScore, distanceKm, totalScore };
          }
          return cand;
        })
        .sort((a, b) => b.totalScore - a.totalScore);
    }

    const now = new Date();
    const t1 = now.toISOString();
    const t2 = new Date(now.getTime() + 1000).toISOString();
    const t3 = new Date(now.getTime() + 2000).toISOString();
    const engineLabel = requestLocation ? 'Real-Time GPS Dispatch' : 'Smart Dispatch';

    const nearbyCandidates = requestLocation
      ? candidates.filter((c) => typeof c.distanceKm !== 'number' || c.distanceKm <= NEARBY_OFFER_RADIUS_KM)
      : candidates;

    const baseOffers = (nearbyCandidates.length > 0 ? nearbyCandidates : candidates).slice(0, 5);
    let offersToDispatch = baseOffers;
    if (input.preferredTechnicianId) {
      const preferredCandidate = candidates.find(
        (c) => c.technicianId === input.preferredTechnicianId
      );
      if (preferredCandidate) {
        offersToDispatch = [
          preferredCandidate,
          ...baseOffers.filter((c) => c.technicianId !== input.preferredTechnicianId),
        ].slice(0, 5);
      }
    }
    const offeredTechnicianIds = offersToDispatch.map((c) => c.technicianId);
    const topMatch = offersToDispatch[0];

    const statusHistory: ServiceRequest['statusHistory'] = [
      {
        status: 'submitted',
        timestamp: t1,
        note: `Submitted by ${customer.fullName} (${input.urgency} priority)${requestLocation ? ' with live GPS pin' : ''}`,
      },
      {
        status: 'searching',
        timestamp: t2,
        note:
          input.urgency === 'urgent'
            ? `Placed in Urgent Priority Queue via ${engineLabel}`
            : `Placed in Standard Queue via ${engineLabel}`,
      },
    ];

    if (offersToDispatch.length > 0 && topMatch) {
      statusHistory.push({
        status: 'searching',
        timestamp: t3,
        note:
          offersToDispatch.length === 1
            ? `Job offer dispatched to nearby technician ${topMatch.technicianName} (${topMatch.totalScore}% match)`
            : `Job offer broadcast to ${offersToDispatch.length} nearby registered technicians (top match: ${topMatch.technicianName})`,
      });
    }

    try {
      let uploadedPhotos: string[] | undefined;
      if (Array.isArray(input.problemPhotos) && input.problemPhotos.length > 0) {
        const uploaded = await Promise.all(
          input.problemPhotos.slice(0, 4).map((p) => ensureUploadedImageUrl(p, 'attachment', customer.id))
        );
        uploadedPhotos = uploaded.filter((u): u is string => Boolean(u));
      }

      const res = await callOperationsFunction<{ request?: AppwriteRequestRow }>('create_service_request', {
        categoryId: category.id,
        problemId: problem.id,
        problemName: problem.name,
        description: trimmedDesc,
        area: input.area.trim(),
        addressLine: input.addressLine?.trim() || customer.addressLine || '',
        addressLabel: input.addressLabel?.trim() || null,
        locationInstructions: input.locationInstructions?.trim() || null,
        location: requestLocation ?? null,
        mapsGrounding: input.mapsGrounding ?? null,
        urgency: input.urgency,
        preferredSchedule: input.preferredSchedule ?? null,
        problemPhotos: uploadedPhotos,
        matchingMode: input.matchingMode ?? (input.preferredTechnicianId ? 'preferred' : 'broadcast'),
        preferredTechnicianId: input.preferredTechnicianId ?? null,
        customerProposedRate: cleanProposedRate ?? null,
        offeredTechnicianIds,
        matchingCandidates: candidates,
        matchedBy,
        statusHistory,
        offersToDispatch,
      });

      if (!res.ok || !res.request) {
        return { error: res.error || 'Could not submit service request.' };
      }

      return { request: mapRequestRow(res.request) };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not submit service request.') };
    }
  },

  async respondToEstimate(
    req: ServiceRequest,
    customerId: string,
    decision: 'approved' | 'rejected',
    note?: string
  ): Promise<{ request?: ServiceRequest; error?: string }> {
    if (req.customerId !== customerId) return { error: 'Service request not found.' };
    try {
      const res = await callOperationsFunction<{ request?: AppwriteRequestRow }>('respond_to_estimate', {
        requestId: req.id,
        decision,
        note,
      });
      if (!res.ok || !res.request) {
        return { error: res.error || 'Could not update estimate decision.' };
      }
      return { request: mapRequestRow(res.request, req.review) };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not update estimate decision.') };
    }
  },

  async cancelServiceRequest(
    req: ServiceRequest,
    customerId: string
  ): Promise<{ request?: ServiceRequest; error?: string }> {
    if (req.customerId !== customerId) return { error: 'Service request not found.' };
    try {
      const res = await callOperationsFunction<{ request?: AppwriteRequestRow }>(
        'cancel_service_request',
        { requestId: req.id }
      );
      if (!res.ok || !res.request) {
        return { error: res.error || 'Could not cancel booking.' };
      }
      return { request: mapRequestRow(res.request) };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not cancel booking.') };
    }
  },

  async submitServiceReview(
    input: SubmitReviewInput
  ): Promise<{ ok?: boolean; error?: string }> {
    try {
      const res = await callOperationsFunction('submit_service_review', {
        requestId: input.requestId,
        rating: Math.round(Number(input.rating)),
        comment: input.comment.trim(),
        tags: input.tags && input.tags.length > 0 ? input.tags.slice(0, 5) : [],
      });
      if (!res.ok) {
        return { error: res.error || 'Could not submit service review.' };
      }
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not submit service review.') };
    }
  },

  async submitTechnicianRateOffer(
    asn: JobAssignment,
    req: ServiceRequest,
    tech: Technician,
    offeredRate: number,
    note?: string
  ): Promise<{ assignment?: JobAssignment; error?: string }> {
    if (asn.technicianId !== tech.id || asn.requestId !== req.id) {
      return { error: 'Job offer record mismatch.' };
    }
    try {
      const res = await callOperationsFunction<{ assignment?: AppwriteAssignmentRow }>(
        'submit_rate_offer',
        {
          assignmentId: asn.id,
          offeredRate,
          note,
        }
      );
      if (!res.ok || !res.assignment) {
        return { error: res.error || 'Could not submit rate offer.' };
      }
      return { assignment: mapAssignmentRow(res.assignment) };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not submit rate offer.') };
    }
  },

  async counterOfferTechnicianRate(
    req: ServiceRequest,
    asn: JobAssignment,
    customerId: string,
    counterRate: number,
    note?: string
  ): Promise<{ assignment?: JobAssignment; error?: string }> {
    if (req.customerId !== customerId) return { error: 'Service request not found.' };
    try {
      const res = await callOperationsFunction<{ assignment?: AppwriteAssignmentRow }>(
        'counter_offer_rate',
        {
          requestId: req.id,
          assignmentId: asn.id,
          counterRate,
          note,
        }
      );
      if (!res.ok || !res.assignment) {
        return { error: res.error || 'Could not send counter-offer.' };
      }
      return { assignment: mapAssignmentRow(res.assignment) };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not send counter-offer.') };
    }
  },

  async selectTechnicianOffer(
    requestId: string,
    assignmentId: string
  ): Promise<{ ok?: boolean; error?: string }> {
    try {
      const res = await callOperationsFunction('select_technician_offer', {
        requestId,
        assignmentId,
      });
      if (!res.ok) return { error: res.error || 'Could not confirm technician offer.' };
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not confirm technician offer.') };
    }
  },

  async respondToJobOffer(
    assignmentId: string,
    decision: 'accepted' | 'rejected',
    rejectionReason?: string
  ): Promise<{ ok?: boolean; error?: string }> {
    try {
      const res = await callOperationsFunction('respond_to_job_offer', {
        assignmentId,
        decision,
        rejectionReason: rejectionReason?.trim() || undefined,
      });
      if (!res.ok) return { error: res.error || 'Could not respond to job offer.' };
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not respond to job offer.') };
    }
  },

  async submitJobEstimate(
    input: SubmitEstimateInput,
    req: ServiceRequest
  ): Promise<{ request?: ServiceRequest; error?: string }> {
    if (req.assignedTechnicianId !== input.technicianId) {
      return { error: 'Assigned job not found.' };
    }
    try {
      const res = await callOperationsFunction<{ request?: AppwriteRequestRow }>('submit_job_estimate', {
        requestId: input.requestId,
        labourCost: input.labourCost,
        partsCost: input.partsCost,
        additionalCharges: input.additionalCharges,
        notes: input.notes,
      });
      if (!res.ok || !res.request) {
        return { error: res.error || 'Could not submit service estimate.' };
      }
      return { request: mapRequestRow(res.request, req.review) };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not submit service estimate.') };
    }
  },

  async updateJobProgress(
    req: ServiceRequest,
    tech: Technician,
    nextStatus: 'travelling' | 'arrived' | 'in_progress' | 'completed'
  ): Promise<{ ok?: boolean; error?: string }> {
    if (req.assignedTechnicianId !== tech.id) {
      return { error: 'Assigned job not found.' };
    }
    try {
      const res = await callOperationsFunction('update_job_progress', {
        requestId: req.id,
        nextStatus,
      });
      if (!res.ok) return { error: res.error || 'Could not update job progress.' };
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not update job progress.') };
    }
  },

  async performAdminTechnicianAction(
    technicianId: string,
    actionType: 'verify_technician' | 'reject_technician' | 'suspend_technician' | 'reactivate_technician',
    reason?: string
  ): Promise<{ ok?: boolean; error?: string }> {
    try {
      const res = await callOperationsFunction('admin_technician_action', {
        technicianId,
        actionType,
        reason: reason?.trim() || undefined,
      });
      if (!res.ok) return { error: res.error || 'Could not perform admin action.' };
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not perform admin action.') };
    }
  },

  async undoLastAdminAction(): Promise<{
    targetName?: string;
    restoredState?: string;
    error?: string;
  }> {
    try {
      const res = await callOperationsFunction<{ targetName?: string; restoredState?: string }>(
        'undo_last_admin_action',
        {}
      );
      if (!res.ok) return { error: res.error || 'Could not undo last admin action.' };
      return {
        targetName: res.targetName,
        restoredState: res.restoredState,
      };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not undo last admin action.') };
    }
  },

  async markNotificationRead(notificationId: string, userId: string): Promise<void> {
    if (!isAppwriteConfigured || !userId) return;
    try {
      const tablesDB = getTablesDB();
      await tablesDB.updateRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.notifications,
        rowId: notificationId,
        data: { isRead: true },
      });
    } catch {
      // Ignore permission/missing errors
    }
  },

  async markAllNotificationsRead(userId: string): Promise<void> {
    if (!isAppwriteConfigured || !userId) return;
    try {
      const tablesDB = getTablesDB();
      const unread = await tablesDB.listRows({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.notifications,
        queries: [Query.equal('userId', userId), Query.equal('isRead', false), Query.limit(100)],
      });
      await Promise.all(
        unread.rows.map((row) =>
          tablesDB.updateRow({
            databaseId: APPWRITE_IDS.databaseId,
            tableId: APPWRITE_IDS.tables.notifications,
            rowId: row.$id,
            data: { isRead: true },
          })
        )
      );
    } catch {
      // Ignore
    }
  },

  async deleteNotification(notificationId: string, userId: string): Promise<void> {
    if (!isAppwriteConfigured || !userId) return;
    try {
      const tablesDB = getTablesDB();
      await tablesDB.deleteRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.notifications,
        rowId: notificationId,
      });
    } catch {
      // Ignore
    }
  },

  async emitTechnicianApproachingNotification(
    req: ServiceRequest,
    distanceMeters: number
  ): Promise<void> {
    if (req.status !== 'travelling' || !req.assignedTechnicianId) return;
    const formattedDist =
      distanceMeters < 1000
        ? `${Math.max(25, Math.round(distanceMeters))} m`
        : formatDistanceKm(distanceMeters / 1000);

    await dispatchCloudNotification({
      userId: req.customerId,
      targetRole: 'customer',
      title: 'Technician Approaching Your Location',
      message: `${req.assignedTechnicianName || 'Your technician'} is about ${formattedDist} away for ${req.problemName} (${req.id}).`,
      type: 'info',
      category: 'tracking',
      eventType: 'technician_approaching',
      requestId: req.id,
      actionRoute: 'track_technician',
      dedupeKey: `approaching:${req.id}`,
    });
  },

  async checkAndEmitAppointmentReminders(technicianId: string, requests: ServiceRequest[]): Promise<void> {
    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);

    const activeTechJobs = requests.filter(
      (r) =>
        r.assignedTechnicianId === technicianId &&
        (r.status === 'assigned' || r.status === 'travelling')
    );

    await Promise.all(
      activeTechJobs.map((job) => {
        const scheduledToday = job.preferredSchedule?.date === todayIso;
        const ageMinutes = (now.getTime() - Date.parse(job.updatedAt)) / 60000;
        const shouldRemind =
          job.status === 'assigned' &&
          (scheduledToday || job.urgency === 'urgent' || ageMinutes >= 15);

        if (!shouldRemind) return Promise.resolve();

        const slotText = job.preferredSchedule?.timeSlot
          ? ` (${job.preferredSchedule.timeSlot})`
          : '';
        return dispatchCloudNotification({
          userId: technicianId,
          targetRole: 'technician',
          title: 'Upcoming Appointment Reminder',
          message: `${job.problemName} for ${job.customerName} in ${job.area}${slotText} (${job.id}) is waiting for departure.`,
          type: 'warning',
          category: 'reminder',
          eventType: 'appointment_reminder',
          requestId: job.id,
          actionRoute: 'tech_active_job',
          dedupeKey: `appt-reminder:${job.id}:${todayIso}`,
        });
      })
    );
  },

  async reportBookingProblem(
    req: ServiceRequest,
    reporter: AppUser,
    reason: string
  ): Promise<{ ok?: boolean; error?: string }> {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      return { error: 'Please describe the problem in at least 5 characters.' };
    }
    const isAllowed =
      req.customerId === reporter.id ||
      req.assignedTechnicianId === reporter.id ||
      reporter.role === 'admin';
    if (!isAllowed) {
      return { error: 'You are not authorized to report an issue on this booking.' };
    }
    try {
      const res = await callOperationsFunction('report_booking_problem', {
        requestId: req.id,
        reason: trimmed,
      });
      if (!res.ok) return { error: res.error || 'Could not submit issue report.' };
      return { ok: true };
    } catch (err) {
      return { error: toSafeErrorMessage(err, 'Could not submit issue report.') };
    }
  },

  async getFavoriteServiceIds(userId: string): Promise<string[]> {
    if (!isAppwriteConfigured || !userId) return [];
    try {
      const tablesDB = getTablesDB();
      const res = await tablesDB.listRows({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.userPreferences,
        queries: [Query.equal('userId', userId), Query.limit(1)],
      });
      const row = res.rows[0] as { favoriteServiceIds?: string[] } | undefined;
      return Array.isArray(row?.favoriteServiceIds) ? row.favoriteServiceIds : [];
    } catch {
      return [];
    }
  },

  async saveFavoriteServiceIds(userId: string, serviceIds: string[]): Promise<void> {
    if (!isAppwriteConfigured || !userId) return;
    try {
      const tablesDB = getTablesDB();
      await tablesDB.upsertRow({
        databaseId: APPWRITE_IDS.databaseId,
        tableId: APPWRITE_IDS.tables.userPreferences,
        rowId: makeAppwriteId('prf', userId),
        data: {
          userId,
          favoriteServiceIds: serviceIds,
          updatedAt: new Date().toISOString(),
        },
        permissions: [
          Permission.read(Role.user(userId)),
          Permission.update(Role.user(userId)),
          Permission.delete(Role.user(userId)),
        ],
      });
    } catch {
      // Ignore
    }
  },
};
