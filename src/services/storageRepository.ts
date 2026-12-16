import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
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
} from '../types/fixnow';
import { formatCnicInput, isValidCnic } from '../utils/cnic';
import {
  calculateHaversineKm,
  formatDistanceKm,
  NEARBY_OFFER_RADIUS_KM,
  scoreFromDistanceKm,
} from '../utils/geo';
import { rankTechniciansWithMinHeap } from '../routing/technicianMatcher';
import {
  deleteRtdbNotification,
  markAllRtdbNotificationsRead,
  markRtdbNotificationRead,
  publishNotificationRecord,
} from './firebaseRealtime';
import { triggerForegroundBrowserAlert } from './pushNotifications';

export const STORAGE_KEY = 'fixnow_pk_live_store_v1';
export const SESSION_USER_KEY = 'fixnow_tab_active_user_id';
export const REALTIME_CHANNEL_NAME = 'fixnow_pk_realtime_sync';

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

function getInitialState(): FixNowDatabaseState {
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

function getTabActiveUserId(): string | null {
  try {
    return sessionStorage.getItem(SESSION_USER_KEY);
  } catch {
    return null;
  }
}

function setTabActiveUserId(userId: string | null): void {
  try {
    if (userId) {
      sessionStorage.setItem(SESSION_USER_KEY, userId);
    } else {
      sessionStorage.removeItem(SESSION_USER_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted frames
  }
}

function broadcastRealtimeUpdate(): void {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(REALTIME_CHANNEL_NAME);
      channel.postMessage({ type: 'state_updated', updatedAt: Date.now() });
      channel.close();
    }
  } catch {
    // BroadcastChannel optional fallback uses native storage event
  }
}

/**
 * LocalStorage persistence repository structured for future database migration,
 * with per-tab session isolation and real-time cross-tab synchronization.
 */
class FixNowStorageRepository {
  private loadState(): FixNowDatabaseState {
    const tabUserId = getTabActiveUserId();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) {
        const initial = getInitialState();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(initial));
        return { ...initial, activeUserId: tabUserId };
      }
      const parsed = JSON.parse(raw) as Partial<FixNowDatabaseState>;
      if (!parsed || !Array.isArray(parsed.users) || !Array.isArray(parsed.requests)) {
        const fallback = getInitialState();
        localStorage.setItem(STORAGE_KEY, JSON.stringify(fallback));
        return { ...fallback, activeUserId: tabUserId };
      }
      return {
        users: parsed.users,
        requests: parsed.requests,
        assignments: Array.isArray(parsed.assignments) ? parsed.assignments : [],
        history: Array.isArray(parsed.history) ? parsed.history : [],
        reviews: Array.isArray(parsed.reviews) ? parsed.reviews : [],
        notifications: Array.isArray(parsed.notifications) ? parsed.notifications : [],
        adminActions: Array.isArray(parsed.adminActions) ? parsed.adminActions : [],
        activeUserId: tabUserId,
      };
    } catch {
      const fallback = getInitialState();
      return { ...fallback, activeUserId: tabUserId };
    }
  }

  private saveState(state: FixNowDatabaseState): void {
    const persistedPayload: FixNowDatabaseState = {
      users: state.users,
      requests: state.requests,
      assignments: state.assignments,
      history: state.history,
      reviews: state.reviews,
      notifications: state.notifications,
      adminActions: state.adminActions,
      activeUserId: null,
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persistedPayload));
    broadcastRealtimeUpdate();
  }

  private pushNotification(
    state: FixNowDatabaseState,
    payload: {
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
      createdAt?: string;
    }
  ): AppNotification | null {
    const nowIso = payload.createdAt || new Date().toISOString();
    const nowMs = Date.parse(nowIso) || Date.now();

    if (
      payload.dedupeKey &&
      state.notifications.some(
        (n) => n.userId === payload.userId && n.dedupeKey === payload.dedupeKey
      )
    ) {
      return null;
    }

    const recentNearDuplicate = state.notifications.find(
      (n) =>
        n.userId === payload.userId &&
        n.eventType === payload.eventType &&
        n.requestId === payload.requestId &&
        n.title === payload.title &&
        Math.abs(nowMs - (Date.parse(n.createdAt) || 0)) < 4000
    );
    if (recentNearDuplicate) {
      return null;
    }

    const created: AppNotification = {
      id: `NOTIF-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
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
      createdAt: nowIso,
    };

    state.notifications.unshift(created);
    if (state.notifications.length > 500) {
      state.notifications = state.notifications.slice(0, 500);
    }

    if (typeof window !== 'undefined') {
      void publishNotificationRecord(created);
      triggerForegroundBrowserAlert(created);
    }

    return created;
  }

  public getSnapshot(): FixNowDatabaseState {
    return this.loadState();
  }

  public hasAdminAccount(): boolean {
    const state = this.loadState();
    return state.users.some((u) => u.role === 'admin');
  }

  public getActiveUser(): AppUser | null {
    const state = this.loadState();
    if (!state.activeUserId) return null;
    return state.users.find((u) => u.id === state.activeUserId) ?? null;
  }

  public login(email: string, password: string, expectedRole?: UserRole): { user?: AppUser; error?: string } {
    const trimmedEmail = email.trim().toLowerCase();
    if (!validateEmail(trimmedEmail)) {
      return { error: 'Please enter a valid email address.' };
    }
    if (!password || password.length < 6) {
      return { error: 'Password must be at least 6 characters.' };
    }

    const state = this.loadState();
    const matched = state.users.find((u) => u.email.toLowerCase() === trimmedEmail);
    if (!matched) {
      return { error: 'No account found with this email address.' };
    }
    if (matched.password !== password) {
      return { error: 'Incorrect password. Please try again.' };
    }
    if (expectedRole && matched.role !== expectedRole) {
      return {
        error: `This account is registered as a ${matched.role}. Please switch to the ${matched.role} role to sign in.`,
      };
    }

    setTabActiveUserId(matched.id);
    return { user: matched };
  }

  public logout(): void {
    setTabActiveUserId(null);
  }

  public registerCustomer(input: RegisterCustomerInput): { user?: Customer; error?: string } {
    if (!input.fullName.trim() || input.fullName.trim().length < 2) {
      return { error: 'Full name must be at least 2 characters.' };
    }
    if (!validateEmail(input.email)) {
      return { error: 'Please enter a valid email address.' };
    }
    if (!input.phone.trim() || input.phone.trim().length < 7) {
      return { error: 'Please enter a valid phone number.' };
    }
    if (!input.password || input.password.length < 6) {
      return { error: 'Password must be at least 6 characters.' };
    }
    if (!input.area.trim()) {
      return { error: 'Please select your residential service area.' };
    }

    const state = this.loadState();
    const duplicate = state.users.some((u) => u.email.toLowerCase() === input.email.trim().toLowerCase());
    if (duplicate) {
      return { error: 'An account with this email already exists.' };
    }

    const newCustomer: Customer = {
      id: `cust-${Date.now()}`,
      role: 'customer',
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      password: input.password,
      area: input.area.trim(),
      addressLine: input.addressLine?.trim() || '',
      profilePicture: input.profilePicture,
      location: input.location,
      createdAt: new Date().toISOString(),
    };

    state.users.push(newCustomer);
    state.notifications.unshift({
      id: `NOTIF-${Date.now()}`,
      userId: newCustomer.id,
      title: 'Welcome to FixNow',
      message: 'Your customer account is active. Browse Electrical, Plumbing, Appliance, and Carpentry services anytime.',
      type: 'success',
      read: false,
      createdAt: new Date().toISOString(),
    });
    setTabActiveUserId(newCustomer.id);
    this.saveState(state);

    return { user: newCustomer };
  }

  public registerTechnician(input: RegisterTechnicianInput): { user?: Technician; error?: string } {
    if (!input.fullName.trim() || input.fullName.trim().length < 2) {
      return { error: 'Full name must be at least 2 characters.' };
    }
    if (!validateEmail(input.email)) {
      return { error: 'Please enter a valid email address.' };
    }
    if (!input.phone.trim() || input.phone.trim().length < 7) {
      return { error: 'Please enter a valid phone number.' };
    }
    if (!input.password || input.password.length < 6) {
      return { error: 'Password must be at least 6 characters.' };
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

    const state = this.loadState();
    const duplicate = state.users.some((u) => u.email.toLowerCase() === input.email.trim().toLowerCase());
    if (duplicate) {
      return { error: 'An account with this email already exists.' };
    }
    const duplicateCnic = state.users.some(
      (u): u is Technician => u.role === 'technician' && formatCnicInput(u.cnicNumber || '') === formattedCnic
    );
    if (duplicateCnic) {
      return { error: 'A technician account with this CNIC number is already registered.' };
    }

    const now = new Date().toISOString();
    const newTech: Technician = {
      id: `tech-${Date.now()}`,
      role: 'technician',
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      password: input.password,
      area: input.area.trim(),
      profilePicture: input.profilePicture,
      cnicNumber: formattedCnic,
      cnicImage: input.cnicImage,
      verificationSubmittedAt: now,
      categories: input.categories,
      skills: input.skills,
      experienceYears: Math.max(0, input.experienceYears),
      hourlyRate: input.hourlyRate,
      availability: 'offline',
      verificationStatus: 'pending',
      reliabilityScore: 85,
      completedJobsCount: 0,
      rating: 0,
      reviewCount: 0,
      bio: input.bio.trim() || 'Residential repair technician registered on FixNow Pakistan.',
      location: input.location,
      createdAt: now,
    };

    state.users.push(newTech);
    this.pushNotification(state, {
      userId: newTech.id,
      targetRole: 'technician',
      title: 'CNIC & Profile Verification Pending',
      message: `Your CNIC (${formattedCnic}) and profile are queued for Administrator review before receiving job offers.`,
      type: 'warning',
      category: 'registration',
      eventType: 'verification_status_updated',
      actionRoute: 'tech_profile',
      dedupeKey: `tech-reg-pending:${newTech.id}`,
      createdAt: now,
    });

    const admins = state.users.filter((u) => u.role === 'admin');
    admins.forEach((adm) => {
      this.pushNotification(state, {
        userId: adm.id,
        targetRole: 'admin',
        title: 'New Technician Registration',
        message: `${newTech.fullName} (CNIC ${formattedCnic}) registered for ${newTech.categories.join(' & ')} in ${newTech.area}.`,
        type: 'info',
        category: 'registration',
        eventType: 'admin_new_technician',
        actionRoute: 'admin_technicians',
        dedupeKey: `admin-new-tech:${newTech.id}:${adm.id}`,
        createdAt: now,
      });
    });

    setTabActiveUserId(newTech.id);
    this.saveState(state);

    return { user: newTech };
  }

  public registerAdmin(input: RegisterAdminInput): { user?: AdminUser; error?: string } {
    if (!input.fullName.trim() || input.fullName.trim().length < 2) {
      return { error: 'Full name must be at least 2 characters.' };
    }
    if (!validateEmail(input.email)) {
      return { error: 'Please enter a valid email address.' };
    }
    if (!input.phone.trim() || input.phone.trim().length < 7) {
      return { error: 'Please enter a valid phone number.' };
    }
    if (!input.password || input.password.length < 6) {
      return { error: 'Password must be at least 6 characters.' };
    }
    if (!input.area.trim()) {
      return { error: 'Please select your operational service area.' };
    }

    const state = this.loadState();
    if (state.users.some((u) => u.role === 'admin')) {
      return { error: 'An administrator account already exists. Please sign in instead.' };
    }
    const duplicate = state.users.some((u) => u.email.toLowerCase() === input.email.trim().toLowerCase());
    if (duplicate) {
      return { error: 'An account with this email already exists.' };
    }

    const now = new Date().toISOString();
    const newAdmin: AdminUser = {
      id: `admin-${Date.now()}`,
      role: 'admin',
      fullName: input.fullName.trim(),
      email: input.email.trim().toLowerCase(),
      phone: input.phone.trim(),
      password: input.password,
      area: input.area.trim(),
      department: input.department.trim() || 'Operations & Quality',
      location: input.location,
      createdAt: now,
    };

    state.users.push(newAdmin);

    // Notify admin of any technicians already awaiting verification
    const pendingTechs = state.users.filter(
      (u): u is Technician => u.role === 'technician' && u.verificationStatus === 'pending'
    );
    pendingTechs.forEach((tech) => {
      this.pushNotification(state, {
        userId: newAdmin.id,
        targetRole: 'admin',
        title: 'Technician Awaiting Review',
        message: `${tech.fullName} (${tech.area}) is waiting for CNIC and skill verification.`,
        type: 'warning',
        category: 'registration',
        eventType: 'admin_new_technician',
        actionRoute: 'admin_technicians',
        dedupeKey: `admin-pend-tech:${tech.id}:${newAdmin.id}`,
        createdAt: now,
      });
    });

    this.pushNotification(state, {
      userId: newAdmin.id,
      targetRole: 'admin',
      title: 'Administrator Workspace Active',
      message: 'You can now verify technicians, inspect active requests, and monitor system alerts.',
      type: 'success',
      category: 'system',
      eventType: 'admin_system_event',
      actionRoute: 'admin_actions',
      dedupeKey: `admin-init:${newAdmin.id}`,
      createdAt: now,
    });

    setTabActiveUserId(newAdmin.id);
    this.saveState(state);

    return { user: newAdmin };
  }

  public updateUserProfile(
    userId: string,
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
  ): { user?: AppUser; error?: string } {
    if (!updates.fullName.trim() || updates.fullName.trim().length < 2) {
      return { error: 'Full name must be at least 2 characters.' };
    }
    if (!updates.phone.trim() || updates.phone.trim().length < 7) {
      return { error: 'Please enter a valid phone number.' };
    }
    if (!updates.area.trim()) {
      return { error: 'Please enter your city and service area.' };
    }
    const state = this.loadState();
    const index = state.users.findIndex((u) => u.id === userId);
    if (index === -1) {
      return { error: 'User record not found.' };
    }
    const trimmedArea = updates.area.trim();
    const current = state.users[index];
    const nextPicture =
      updates.profilePicture === null
        ? undefined
        : updates.profilePicture !== undefined
          ? updates.profilePicture
          : current.profilePicture;

    if (current.role === 'customer') {
      state.users[index] = {
        ...current,
        fullName: updates.fullName.trim(),
        phone: updates.phone.trim(),
        area: trimmedArea,
        addressLine: updates.addressLine ?? current.addressLine,
        profilePicture: nextPicture,
      };
    } else if (current.role === 'technician') {
      const nextCnic =
        updates.cnicNumber !== undefined
          ? formatCnicInput(updates.cnicNumber)
          : formatCnicInput(current.cnicNumber || '');

      if (!isValidCnic(nextCnic)) {
        return { error: 'Please enter a valid 13-digit Pakistani CNIC number (XXXXX-XXXXXXX-X).' };
      }

      const duplicateCnic = state.users.some(
        (u): u is Technician =>
          u.role === 'technician' &&
          u.id !== current.id &&
          formatCnicInput(u.cnicNumber || '') === nextCnic
      );
      if (duplicateCnic) {
        return { error: 'Another technician account is already registered with this CNIC number.' };
      }

      const nextCnicImage =
        updates.cnicImage === null
          ? undefined
          : updates.cnicImage !== undefined
            ? updates.cnicImage
            : current.cnicImage;

      const cnicChanged =
        nextCnic !== formatCnicInput(current.cnicNumber || '') ||
        nextCnicImage !== current.cnicImage;

      const now = new Date().toISOString();
      const updatedTech: Technician = {
        ...current,
        fullName: updates.fullName.trim(),
        phone: updates.phone.trim(),
        area: trimmedArea,
        bio: updates.bio ?? current.bio,
        hourlyRate: updates.hourlyRate ?? current.hourlyRate,
        profilePicture: nextPicture,
        cnicNumber: nextCnic,
        cnicImage: nextCnicImage,
        ...(cnicChanged
          ? {
              verificationStatus: 'pending',
              availability: 'offline',
              verificationSubmittedAt: now,
            }
          : {}),
      };
      state.users[index] = updatedTech;

      if (cnicChanged) {
        state.users
          .filter((u) => u.role === 'admin')
          .forEach((adm) => {
            this.pushNotification(state, {
              userId: adm.id,
              targetRole: 'admin',
              title: 'Technician CNIC Updated — Review Required',
              message: `${updatedTech.fullName} updated CNIC details (${nextCnic}) and requires verification.`,
              type: 'warning',
              category: 'registration',
              eventType: 'admin_new_technician',
              actionRoute: 'admin_technicians',
              createdAt: now,
            });
          });
      }
    } else {
      state.users[index] = {
        ...current,
        fullName: updates.fullName.trim(),
        phone: updates.phone.trim(),
        area: trimmedArea,
        profilePicture: nextPicture,
      };
    }
    this.saveState(state);
    return { user: state.users[index] };
  }

  public updateUserProfilePicture(
    userId: string,
    profilePicture: string | null
  ): { user?: AppUser; error?: string } {
    const state = this.loadState();
    const index = state.users.findIndex((u) => u.id === userId);
    if (index === -1) {
      return { error: 'User record not found.' };
    }
    const updatedUser: AppUser = {
      ...state.users[index],
      profilePicture: profilePicture ?? undefined,
    };
    state.users[index] = updatedUser;
    this.saveState(state);
    return { user: updatedUser };
  }

  public saveCustomerAddress(
    customerId: string,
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
  ): { customer?: Customer; address?: CustomerAddress; error?: string } {
    const house = payload.houseOrApartment.trim();
    const street = payload.streetAndArea.trim();
    const city = payload.city.trim();
    if (!house) {
      return { error: 'Please enter a house or apartment number.' };
    }
    if (!street) {
      return { error: 'Please enter your street and area.' };
    }
    if (!city) {
      return { error: 'Please select or enter your city.' };
    }

    const state = this.loadState();
    const idx = state.users.findIndex((u) => u.id === customerId && u.role === 'customer');
    if (idx === -1) {
      return { error: 'Customer record not found.' };
    }

    const current = state.users[idx] as Customer;
    const existingList = Array.isArray(current.savedAddresses) ? [...current.savedAddresses] : [];

    // Seed existing primary profile address into savedAddresses if migrating for the first time
    if (existingList.length === 0 && (current.area.trim() || current.addressLine?.trim())) {
      const legacyParts = current.area.split(',').map((s) => s.trim()).filter(Boolean);
      const legacyCity = legacyParts.length > 1 ? legacyParts[legacyParts.length - 1] : current.area.trim();
      const legacyStreet = legacyParts.length > 1 ? legacyParts.slice(0, -1).join(', ') : current.area.trim();
      existingList.push({
        id: `addr-home-${current.id}`,
        label: 'Home',
        houseOrApartment: current.addressLine?.trim() || '',
        streetAndArea: legacyStreet,
        city: legacyCity,
        fullAddressLine: [current.addressLine?.trim(), current.area.trim()].filter(Boolean).join(', '),
        location: current.location,
        isDefault: true,
        createdAt: current.createdAt,
      });
    }

    const areaValue = street.toLowerCase().includes(city.toLowerCase())
      ? street
      : `${street}, ${city}`;
    const fullAddressLine = [house, areaValue].filter(Boolean).join(', ');
    const now = new Date().toISOString();

    const savedAddress: CustomerAddress = {
      id: payload.id || `addr-${Date.now()}`,
      label: payload.label.trim() || 'Other',
      houseOrApartment: house,
      streetAndArea: street,
      city,
      instructions: payload.instructions?.trim() || undefined,
      fullAddressLine,
      location: payload.location,
      isDefault: Boolean(payload.makePrimary) || existingList.length === 0,
      createdAt: now,
    };

    const existingIndex = existingList.findIndex((a) => a.id === savedAddress.id);
    if (existingIndex >= 0) {
      existingList[existingIndex] = savedAddress;
    } else {
      existingList.push(savedAddress);
    }

    if (savedAddress.isDefault) {
      existingList.forEach((item, i) => {
        existingList[i] = { ...item, isDefault: item.id === savedAddress.id };
      });
    }

    const updatedCustomer: Customer = {
      ...current,
      savedAddresses: existingList,
      ...(savedAddress.isDefault
        ? {
            area: areaValue,
            addressLine: house,
            location: payload.location ?? current.location,
          }
        : {}),
    };

    state.users[idx] = updatedCustomer;
    this.saveState(state);
    return { customer: updatedCustomer, address: savedAddress };
  }

  public submitTechnicianVerificationRequest(
    technicianId: string,
    payload: { cnicNumber: string; cnicImage?: string | null; note?: string }
  ): { technician?: Technician; error?: string } {
    const formattedCnic = formatCnicInput(payload.cnicNumber || '');
    if (!isValidCnic(formattedCnic)) {
      return { error: 'Please enter a valid 13-digit Pakistani CNIC number (XXXXX-XXXXXXX-X).' };
    }

    const state = this.loadState();
    const idx = state.users.findIndex((u) => u.id === technicianId && u.role === 'technician');
    if (idx === -1) return { error: 'Technician record not found.' };

    const duplicateCnic = state.users.some(
      (u): u is Technician =>
        u.role === 'technician' &&
        u.id !== technicianId &&
        formatCnicInput(u.cnicNumber || '') === formattedCnic
    );
    if (duplicateCnic) {
      return { error: 'Another technician account is already registered with this CNIC number.' };
    }

    const current = state.users[idx] as Technician;
    const now = new Date().toISOString();
    const nextCnicImage =
      payload.cnicImage === null
        ? undefined
        : payload.cnicImage !== undefined
          ? payload.cnicImage
          : current.cnicImage;

    const updatedTech: Technician = {
      ...current,
      cnicNumber: formattedCnic,
      cnicImage: nextCnicImage,
      bio: payload.note?.trim() ? payload.note.trim() : current.bio,
      verificationStatus: 'pending',
      availability: 'offline',
      verificationSubmittedAt: now,
    };
    state.users[idx] = updatedTech;

    state.users
      .filter((u) => u.role === 'admin')
      .forEach((adm) => {
        this.pushNotification(state, {
          userId: adm.id,
          targetRole: 'admin',
          title: 'Technician CNIC Verification Request',
          message: `${updatedTech.fullName} submitted CNIC ${formattedCnic} (${updatedTech.area}) for admin approval.`,
          type: 'warning',
          category: 'registration',
          eventType: 'admin_new_technician',
          actionRoute: 'admin_technicians',
          createdAt: now,
        });
      });

    this.pushNotification(state, {
      userId: updatedTech.id,
      targetRole: 'technician',
      title: 'Verification Request Sent',
      message: `Your CNIC (${formattedCnic}) verification request has been sent to the Admin Dashboard.`,
      type: 'info',
      category: 'registration',
      eventType: 'verification_status_updated',
      actionRoute: 'tech_profile',
      createdAt: now,
    });

    this.saveState(state);
    return { technician: updatedTech };
  }

  public updateTechnicianAvailability(
    technicianId: string,
    availability: AvailabilityStatus
  ): { technician?: Technician; error?: string } {
    const state = this.loadState();
    const idx = state.users.findIndex((u) => u.id === technicianId && u.role === 'technician');
    if (idx === -1) return { error: 'Technician record not found.' };
    const tech = state.users[idx] as Technician;
    if (tech.verificationStatus !== 'verified' && availability === 'online') {
      return { error: 'Account must be verified by an administrator before going Online.' };
    }
    const updated: Technician = { ...tech, availability };
    state.users[idx] = updated;
    this.saveState(state);
    return { technician: updated };
  }

  public updateUserLocation(
    userId: string,
    location: GeoLocation
  ): { user?: AppUser; error?: string } {
    if (!Number.isFinite(location.lat) || !Number.isFinite(location.lng)) {
      return { error: 'Valid latitude and longitude coordinates are required.' };
    }
    const state = this.loadState();
    const idx = state.users.findIndex((u) => u.id === userId);
    if (idx === -1) {
      return { error: 'User record not found.' };
    }
    const updatedUser: AppUser = {
      ...state.users[idx],
      location: {
        ...location,
        updatedAt: location.updatedAt || new Date().toISOString(),
      },
    };
    state.users[idx] = updatedUser;
    this.saveState(state);
    return { user: updatedUser };
  }

  public markNotificationRead(notificationId: string, userId?: string): void {
    const state = this.loadState();
    let matchedUserId = userId;
    state.notifications = state.notifications.map((n) => {
      if (n.id === notificationId && (!userId || n.userId === userId)) {
        matchedUserId = n.userId;
        return { ...n, read: true };
      }
      return n;
    });
    this.saveState(state);
    if (matchedUserId && typeof window !== 'undefined') {
      void markRtdbNotificationRead(matchedUserId, notificationId);
    }
  }

  public markAllNotificationsRead(userId: string): void {
    const state = this.loadState();
    const targetIds: string[] = [];
    state.notifications = state.notifications.map((n) => {
      if (n.userId === userId && !n.read) {
        targetIds.push(n.id);
        return { ...n, read: true };
      }
      return n;
    });
    this.saveState(state);
    if (typeof window !== 'undefined') {
      void markAllRtdbNotificationsRead(userId, targetIds);
    }
  }

  public deleteNotification(notificationId: string, userId: string): void {
    const state = this.loadState();
    const before = state.notifications.length;
    state.notifications = state.notifications.filter(
      (n) => !(n.id === notificationId && n.userId === userId)
    );
    if (state.notifications.length !== before) {
      this.saveState(state);
      if (typeof window !== 'undefined') {
        void deleteRtdbNotification(userId, notificationId);
      }
    }
  }

  public mergeExternalNotifications(userId: string, externalItems: AppNotification[]): boolean {
    if (!userId || !Array.isArray(externalItems) || externalItems.length === 0) {
      return false;
    }
    const state = this.loadState();
    let changed = false;
    const existingIds = new Set(state.notifications.map((n) => n.id));
    const existingDedupes = new Set(
      state.notifications
        .filter((n) => n.userId === userId && n.dedupeKey)
        .map((n) => n.dedupeKey as string)
    );

    externalItems.forEach((item) => {
      if (item.userId !== userId) return;
      if (existingIds.has(item.id)) return;
      if (item.dedupeKey && existingDedupes.has(item.dedupeKey)) return;
      state.notifications.push(item);
      existingIds.add(item.id);
      if (item.dedupeKey) existingDedupes.add(item.dedupeKey);
      changed = true;
    });

    if (changed) {
      state.notifications.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
      this.saveState(state);
    }
    return changed;
  }

  public emitTechnicianApproachingNotification(
    requestId: string,
    distanceMeters: number
  ): AppNotification | null {
    const state = this.loadState();
    const req = state.requests.find((r) => r.id === requestId);
    if (!req || req.status !== 'travelling' || !req.assignedTechnicianId) {
      return null;
    }
    const formattedDist =
      distanceMeters < 1000
        ? `${Math.max(25, Math.round(distanceMeters))} m`
        : formatDistanceKm(distanceMeters / 1000);

    const emitted = this.pushNotification(state, {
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

    if (emitted) {
      this.saveState(state);
    }
    return emitted;
  }

  public checkAndEmitAppointmentReminders(technicianId: string): AppNotification[] {
    const state = this.loadState();
    const tech = state.users.find(
      (u): u is Technician => u.id === technicianId && u.role === 'technician'
    );
    if (!tech) return [];

    const now = new Date();
    const todayIso = now.toISOString().slice(0, 10);
    const createdReminders: AppNotification[] = [];

    const activeTechJobs = state.requests.filter(
      (r) =>
        r.assignedTechnicianId === technicianId &&
        (r.status === 'assigned' || r.status === 'travelling')
    );

    activeTechJobs.forEach((job) => {
      const scheduledToday = job.preferredSchedule?.date === todayIso;
      const ageMinutes = (now.getTime() - Date.parse(job.updatedAt)) / 60000;
      const shouldRemind =
        job.status === 'assigned' &&
        (scheduledToday || job.urgency === 'urgent' || ageMinutes >= 15);

      if (!shouldRemind) return;

      const slotText = job.preferredSchedule?.timeSlot
        ? ` (${job.preferredSchedule.timeSlot})`
        : '';
      const notif = this.pushNotification(state, {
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
      if (notif) createdReminders.push(notif);
    });

    if (createdReminders.length > 0) {
      this.saveState(state);
    }
    return createdReminders;
  }

  public reportBookingProblem(
    requestId: string,
    reporterId: string,
    reason: string
  ): { ok?: boolean; error?: string } {
    const trimmed = reason.trim();
    if (trimmed.length < 5) {
      return { error: 'Please describe the problem in at least 5 characters.' };
    }
    const state = this.loadState();
    const req = state.requests.find((r) => r.id === requestId);
    if (!req) return { error: 'Booking not found.' };
    const reporter = state.users.find((u) => u.id === reporterId);
    if (!reporter) return { error: 'User session required.' };

    const isAllowed =
      req.customerId === reporterId ||
      req.assignedTechnicianId === reporterId ||
      reporter.role === 'admin';
    if (!isAllowed) {
      return { error: 'You are not authorized to report an issue on this booking.' };
    }

    const now = new Date().toISOString();
    state.users
      .filter((u) => u.role === 'admin')
      .forEach((adm) => {
        this.pushNotification(state, {
          userId: adm.id,
          targetRole: 'admin',
          title: `Reported Booking Issue (${req.id})`,
          message: `${reporter.fullName} (${reporter.role}) reported an issue on ${req.problemName}: "${trimmed}"`,
          type: 'warning',
          category: 'report',
          eventType: 'admin_reported_problem',
          requestId: req.id,
          actionRoute: 'admin_requests',
          createdAt: now,
        });
      });

    this.saveState(state);
    return { ok: true };
  }

  public createServiceRequest(
    input: CreateServiceRequestInput
  ): { request?: ServiceRequest; error?: string } {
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

    let cleanProposedRate: number | undefined = undefined;
    if (input.customerProposedRate !== undefined && !Number.isNaN(input.customerProposedRate)) {
      const parsedBudget = Math.round(Number(input.customerProposedRate));
      if (parsedBudget < 500) {
        return { error: 'Proposed target budget must be at least Rs. 500 (or leave blank for technician offers).' };
      }
      cleanProposedRate = parsedBudget;
    }

    const state = this.loadState();
    const customer = state.users.find((u) => u.id === input.customerId && u.role === 'customer') as
      | Customer
      | undefined;
    if (!customer) {
      return { error: 'Customer account not found.' };
    }

    // Duplicate-request protection for identical open problems
    const duplicateOpen = state.requests.find(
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
      const technicians = state.users.filter((u): u is Technician => u.role === 'technician');
      candidates = rankTechniciansWithMinHeap({
        categoryId: category.id,
        problemName: problem.name,
        area: input.area,
        baseVisitFee: problem.baseVisitFee,
        requestLocation,
        technicians,
      });
    }

    // Always enrich candidates with live GPS Haversine distance & GPS proximity score when coordinates are available
    if (requestLocation) {
      candidates = candidates
        .map((cand) => {
          const techRecord = state.users.find(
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
            return {
              ...cand,
              areaScore: gpsAreaScore,
              distanceKm,
              totalScore,
            };
          }
          return cand;
        })
        .sort((a, b) => b.totalScore - a.totalScore);
    }

    const now = new Date();
    const t1 = now.toISOString();
    const t2 = new Date(now.getTime() + 1000).toISOString();
    const t3 = new Date(now.getTime() + 2000).toISOString();
    const requestId = `REQ-${Math.floor(4100 + Math.random() * 5800)}`;

    const engineLabel = requestLocation ? 'Real-Time GPS Dispatch' : 'Smart Dispatch';

    // Offer to nearby registered verified online technicians (within NEARBY_OFFER_RADIUS_KM when GPS exists, up to 5)
    const nearbyCandidates = requestLocation
      ? candidates.filter(
          (c) => typeof c.distanceKm !== 'number' || c.distanceKm <= NEARBY_OFFER_RADIUS_KM
        )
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

    const finalStatus: RequestStatus = 'searching';
    if (offersToDispatch.length > 0) {
      offersToDispatch.forEach((cand, idx) => {
        const assignment: JobAssignment = {
          id: `ASN-${Date.now()}-${idx}`,
          requestId,
          technicianId: cand.technicianId,
          technicianName: cand.technicianName,
          matchingScore: cand.totalScore,
          status: 'offered',
          assignedAt: t3,
        };
        state.assignments.unshift(assignment);

        const distText =
          typeof cand.distanceKm === 'number' ? ` · ${formatDistanceKm(cand.distanceKm)} away` : '';

        const isPreferredTarget = input.preferredTechnicianId === cand.technicianId;
        this.pushNotification(state, {
          userId: cand.technicianId,
          targetRole: 'technician',
          title: isPreferredTarget
            ? 'New Booking Assignment Request'
            : input.urgency === 'urgent'
              ? 'Urgent Nearby Service Request'
              : 'New Nearby Service Request',
          message: `${problem.name} in ${input.area}${distText} (${requestId}) — ${cand.totalScore}% compatibility match.`,
          type: 'info',
          category: 'booking',
          eventType: isPreferredTarget ? 'new_booking_assignment' : 'nearby_service_request',
          requestId,
          assignmentId: assignment.id,
          actionRoute: 'tech_offers',
          dedupeKey: `tech-offer:${requestId}:${cand.technicianId}`,
          createdAt: t3,
        });
      });

      statusHistory.push({
        status: 'searching',
        timestamp: t3,
        note:
          offersToDispatch.length === 1
            ? `Job offer dispatched to nearby technician ${topMatch.technicianName} (${topMatch.totalScore}% match)`
            : `Job offer broadcast to ${offersToDispatch.length} nearby registered technicians (top match: ${topMatch.technicianName})`,
      });
    }

    const sanitizedPhotos = Array.isArray(input.problemPhotos)
      ? input.problemPhotos
          .filter((p) => typeof p === 'string' && p.startsWith('data:image/'))
          .slice(0, 4)
      : undefined;

    const newRequest: ServiceRequest = {
      id: requestId,
      customerId: customer.id,
      customerName: customer.fullName,
      categoryId: category.id,
      problemId: problem.id,
      problemName: problem.name,
      description: trimmedDesc,
      area: input.area.trim(),
      addressLine: input.addressLine?.trim() || customer.addressLine || '',
      addressLabel: input.addressLabel?.trim() || undefined,
      locationInstructions: input.locationInstructions?.trim() || undefined,
      location: requestLocation,
      mapsGrounding: input.mapsGrounding,
      urgency: input.urgency,
      preferredSchedule: input.preferredSchedule,
      problemPhotos: sanitizedPhotos && sanitizedPhotos.length > 0 ? sanitizedPhotos : undefined,
      matchingMode: input.matchingMode ?? (input.preferredTechnicianId ? 'preferred' : 'broadcast'),
      preferredTechnicianId: input.preferredTechnicianId || undefined,
      status: finalStatus,
      customerProposedRate: cleanProposedRate,
      offeredTechnicianIds,
      rejectedTechnicianIds: [],
      matchingCandidates: candidates,
      matchedBy,
      statusHistory,
      createdAt: t1,
      updatedAt: topMatch ? t3 : t2,
    };

    state.requests.unshift(newRequest);

    this.pushNotification(state, {
      userId: customer.id,
      targetRole: 'customer',
      title: 'Booking Successfully Submitted',
      message: topMatch
        ? offersToDispatch.length === 1
          ? `Your ${problem.name} booking (${requestId}) was submitted and sent to nearby specialist ${topMatch.technicianName}.`
          : `Your ${problem.name} booking (${requestId}) was submitted and sent to ${offersToDispatch.length} nearby verified technicians (top: ${topMatch.technicianName}).`
        : `Your ${problem.name} booking (${requestId}) was submitted and is queued for the next available verified technician.`,
      type: topMatch ? 'success' : 'info',
      category: 'booking',
      eventType: 'booking_submitted',
      requestId,
      actionRoute: 'technician_quotations',
      dedupeKey: `booking-submitted:${requestId}`,
      createdAt: t3,
    });

    // Connect incoming customer service requests directly to the Admin Dashboard in real time
    state.users
      .filter((u) => u.role === 'admin')
      .forEach((adm) => {
        this.pushNotification(state, {
          userId: adm.id,
          targetRole: 'admin',
          title: input.urgency === 'urgent' ? 'Urgent Booking Submitted' : 'New Booking Submitted',
          message: `${requestId}: ${problem.name} requested by ${customer.fullName} in ${input.area.trim()}${
            offersToDispatch.length > 0
              ? ` (${offersToDispatch.length} nearby tech offer${offersToDispatch.length > 1 ? 's' : ''} sent)`
              : ' (awaiting online technician)'
          }.`,
          type: input.urgency === 'urgent' ? 'warning' : 'info',
          category: 'booking',
          eventType: 'admin_new_booking',
          requestId,
          actionRoute: 'admin_requests',
          dedupeKey: `admin-new-req:${requestId}:${adm.id}`,
          createdAt: t3,
        });
      });

    this.saveState(state);
    return { request: newRequest };
  }

  public respondToEstimate(
    requestId: string,
    customerId: string,
    decision: 'approved' | 'rejected',
    note?: string
  ): { request?: ServiceRequest; error?: string } {
    const state = this.loadState();
    const idx = state.requests.findIndex((r) => r.id === requestId && r.customerId === customerId);
    if (idx === -1) return { error: 'Service request not found.' };

    const req = state.requests[idx];
    if (req.status !== 'estimate_submitted' || !req.estimate) {
      return { error: 'No pending estimate is awaiting approval for this request.' };
    }

    const now = new Date().toISOString();
    const updatedEstimate: ServiceEstimate = {
      ...req.estimate,
      status: decision,
    };

    const nextStatus: RequestStatus =
      decision === 'approved' ? 'estimate_approved' : 'arrived';

    const updatedRequest: ServiceRequest = {
      ...req,
      status: nextStatus,
      estimate: updatedEstimate,
      updatedAt: now,
      statusHistory: [
        ...req.statusHistory,
        {
          status: decision === 'approved' ? 'estimate_approved' : 'arrived',
          timestamp: now,
          note:
            decision === 'approved'
              ? `Customer approved estimate (${updatedEstimate.id}) totaling Rs. ${updatedEstimate.totalCost.toLocaleString('en-PK')}`
              : `Customer rejected estimate${note ? `: ${note}` : ' — awaiting revised quote'}`,
        },
      ],
    };

    state.requests[idx] = updatedRequest;

    if (req.assignedTechnicianId) {
      this.pushNotification(state, {
        userId: req.assignedTechnicianId,
        targetRole: 'technician',
        title: decision === 'approved' ? 'Customer Approved Charges' : 'Estimate Rejected by Customer',
        message:
          decision === 'approved'
            ? `${req.customerName} approved your Rs. ${updatedEstimate.totalCost.toLocaleString('en-PK')} estimate for ${req.id}.`
            : `${req.customerName} requested a revised estimate for ${req.id}${note?.trim() ? `: "${note.trim()}"` : '.'}`,
        type: decision === 'approved' ? 'success' : 'warning',
        category: 'payment',
        eventType: 'booking_status_changed',
        requestId: req.id,
        actionRoute: 'tech_active_job',
        createdAt: now,
      });
    }

    this.pushNotification(state, {
      userId: req.customerId,
      targetRole: 'customer',
      title: decision === 'approved' ? 'Service Charges Approved' : 'Revised Estimate Requested',
      message:
        decision === 'approved'
          ? `Approved final service estimate of Rs. ${updatedEstimate.totalCost.toLocaleString('en-PK')} for ${req.problemName} (${req.id}).`
          : `You requested a revised estimate from ${req.assignedTechnicianName || 'your technician'} for ${req.id}.`,
      type: decision === 'approved' ? 'success' : 'info',
      category: 'payment',
      eventType: 'payment_charges_updated',
      requestId: req.id,
      actionRoute: 'booking_details',
      createdAt: now,
    });

    if (decision === 'rejected') {
      state.users
        .filter((u) => u.role === 'admin')
        .forEach((adm) => {
          this.pushNotification(state, {
            userId: adm.id,
            targetRole: 'admin',
            title: `Estimate Disputed (${req.id})`,
            message: `${req.customerName} rejected Rs. ${updatedEstimate.totalCost.toLocaleString('en-PK')} estimate${note?.trim() ? `: "${note.trim()}"` : '.'}`,
            type: 'warning',
            category: 'report',
            eventType: 'admin_reported_problem',
            requestId: req.id,
            actionRoute: 'admin_requests',
            createdAt: now,
          });
        });
    }

    this.saveState(state);
    return { request: updatedRequest };
  }

  public cancelServiceRequest(
    requestId: string,
    customerId: string
  ): { request?: ServiceRequest; error?: string } {
    const state = this.loadState();
    const idx = state.requests.findIndex((r) => r.id === requestId && r.customerId === customerId);
    if (idx === -1) return { error: 'Service request not found.' };

    const req = state.requests[idx];
    if (req.status === 'in_progress' || req.status === 'completed' || req.status === 'cancelled') {
      return { error: `Cannot cancel a request that is already ${req.status.replace('_', ' ')}.` };
    }

    const now = new Date().toISOString();
    const openCandidateTechIds = new Set<string>();
    if (req.assignedTechnicianId) {
      openCandidateTechIds.add(req.assignedTechnicianId);
    }

    state.assignments = state.assignments.map((a) => {
      if (
        a.requestId === req.id &&
        (a.status === 'offered' || a.status === 'rate_offered' || a.status === 'accepted')
      ) {
        openCandidateTechIds.add(a.technicianId);
        return {
          ...a,
          status: 'rejected',
          respondedAt: now,
          rejectionReason: 'Booking cancelled by customer',
        };
      }
      return a;
    });

    const updated: ServiceRequest = {
      ...req,
      status: 'cancelled',
      updatedAt: now,
      statusHistory: [
        ...req.statusHistory,
        {
          status: 'cancelled',
          timestamp: now,
          note: 'Cancelled by customer prior to work starting',
        },
      ],
    };

    state.requests[idx] = updated;

    this.pushNotification(state, {
      userId: req.customerId,
      targetRole: 'customer',
      title: 'Booking Cancelled',
      message: `Your ${req.problemName} booking (${req.id}) has been cancelled.`,
      type: 'warning',
      category: 'booking',
      eventType: 'booking_cancelled',
      requestId: req.id,
      actionRoute: 'booking_details',
      dedupeKey: `cust-cancelled:${req.id}`,
      createdAt: now,
    });

    openCandidateTechIds.forEach((techId) => {
      this.pushNotification(state, {
        userId: techId,
        targetRole: 'technician',
        title: 'Customer Cancelled Booking',
        message: `${req.customerName} cancelled ${req.problemName} (${req.id}) in ${req.area}.`,
        type: 'warning',
        category: 'booking',
        eventType: 'customer_cancelled_booking',
        requestId: req.id,
        actionRoute: 'tech_offers',
        dedupeKey: `tech-cancelled:${req.id}:${techId}`,
        createdAt: now,
      });
    });

    state.users
      .filter((u) => u.role === 'admin')
      .forEach((adm) => {
        this.pushNotification(state, {
          userId: adm.id,
          targetRole: 'admin',
          title: `Booking Cancelled (${req.id})`,
          message: `${req.customerName} cancelled ${req.problemName} in ${req.area}${req.assignedTechnicianName ? ` (assigned: ${req.assignedTechnicianName})` : ''}.`,
          type: 'warning',
          category: 'booking',
          eventType: 'admin_booking_cancelled',
          requestId: req.id,
          actionRoute: 'admin_requests',
          dedupeKey: `adm-cancelled:${req.id}:${adm.id}`,
          createdAt: now,
        });
      });

    this.saveState(state);
    return { request: updated };
  }

  public submitServiceReview(
    input: SubmitReviewInput
  ): { review?: ServiceReview; request?: ServiceRequest; technician?: Technician; error?: string } {
    const numericRating = Math.round(Number(input.rating));
    if (Number.isNaN(numericRating) || numericRating < 1 || numericRating > 5) {
      return { error: 'Please select a star rating between 1 and 5.' };
    }
    const trimmedComment = input.comment.trim();
    if (trimmedComment.length < 5) {
      return { error: 'Please share a brief comment (at least 5 characters) about the service.' };
    }

    const state = this.loadState();
    const reqIdx = state.requests.findIndex(
      (r) => r.id === input.requestId && r.customerId === input.customerId
    );
    if (reqIdx === -1) {
      return { error: 'Service request not found.' };
    }

    const req = state.requests[reqIdx];
    if (req.status !== 'completed') {
      return { error: 'You can submit a review once the service is marked completed.' };
    }
    if (!req.assignedTechnicianId) {
      return { error: 'No assigned technician found for this service.' };
    }
    if (req.review || state.reviews.some((rev) => rev.requestId === req.id)) {
      return { error: 'You have already submitted a review for this completed service.' };
    }

    const customer = state.users.find(
      (u) => u.id === input.customerId && u.role === 'customer'
    ) as Customer | undefined;

    const techIdx = state.users.findIndex(
      (u) => u.id === req.assignedTechnicianId && u.role === 'technician'
    );
    const tech = techIdx !== -1 ? (state.users[techIdx] as Technician) : undefined;
    if (!tech || techIdx === -1) {
      return { error: 'Technician profile not found.' };
    }

    const now = new Date().toISOString();
    const cleanTags = Array.isArray(input.tags)
      ? input.tags.map((t) => t.trim()).filter(Boolean).slice(0, 5)
      : [];

    const review: ServiceReview = {
      id: `REV-${Date.now()}`,
      requestId: req.id,
      customerId: req.customerId,
      customerName: customer?.fullName || req.customerName,
      customerProfilePicture: customer?.profilePicture,
      technicianId: tech.id,
      technicianName: tech.fullName,
      categoryId: req.categoryId,
      problemName: req.problemName,
      rating: numericRating,
      comment: trimmedComment,
      tags: cleanTags.length > 0 ? cleanTags : undefined,
      createdAt: now,
    };

    state.reviews.unshift(review);

    const techReviews = state.reviews.filter((r) => r.technicianId === tech.id);
    const totalStars = techReviews.reduce((sum, r) => sum + r.rating, 0);
    const nextReviewCount = techReviews.length;
    const nextAvgRating = Number((totalStars / Math.max(1, nextReviewCount)).toFixed(1));
    const reliabilityDelta = numericRating >= 4 ? (numericRating === 5 ? 2 : 1) : numericRating <= 2 ? -2 : 0;
    const nextReliability = Math.max(60, Math.min(100, tech.reliabilityScore + reliabilityDelta));

    const updatedTech: Technician = {
      ...tech,
      rating: nextAvgRating,
      reviewCount: nextReviewCount,
      reliabilityScore: nextReliability,
    };
    state.users[techIdx] = updatedTech;

    const updatedRequest: ServiceRequest = {
      ...req,
      review,
      updatedAt: now,
    };
    state.requests[reqIdx] = updatedRequest;

    this.pushNotification(state, {
      userId: tech.id,
      targetRole: 'technician',
      title: `New ${numericRating}-Star Review Received`,
      message: `${review.customerName} rated your ${req.problemName} service (${req.id}) ${numericRating}/5 stars.`,
      type: numericRating >= 4 ? 'success' : 'info',
      category: 'booking',
      eventType: 'review_received',
      requestId: req.id,
      actionRoute: 'tech_active_job',
      dedupeKey: `tech-review:${req.id}`,
      createdAt: now,
    });

    if (numericRating <= 2) {
      state.users
        .filter((u) => u.role === 'admin')
        .forEach((adm) => {
          this.pushNotification(state, {
            userId: adm.id,
            targetRole: 'admin',
            title: `Reported Low Rating (${numericRating}★) on ${req.id}`,
            message: `${review.customerName} rated ${tech.fullName} ${numericRating}/5: "${trimmedComment}"`,
            type: 'warning',
            category: 'report',
            eventType: 'admin_reported_problem',
            requestId: req.id,
            actionRoute: 'admin_requests',
            dedupeKey: `adm-low-rev:${req.id}:${adm.id}`,
            createdAt: now,
          });
        });
    }

    this.saveState(state);
    return { review, request: updatedRequest, technician: updatedTech };
  }

  // ==================== RATE NEGOTIATION & OFFER SELECTION ====================

  public submitTechnicianRateOffer(
    assignmentId: string,
    technicianId: string,
    offeredRate: number,
    note?: string
  ): { assignment?: JobAssignment; request?: ServiceRequest; error?: string } {
    const roundedRate = Math.round(Number(offeredRate));
    if (Number.isNaN(roundedRate) || roundedRate < 500) {
      return { error: 'Please enter a valid rate offer of at least Rs. 500.' };
    }

    const state = this.loadState();
    const tech = state.users.find(
      (u): u is Technician => u.id === technicianId && u.role === 'technician'
    );
    if (!tech) return { error: 'Technician account not found.' };
    if (tech.verificationStatus !== 'verified') {
      return { error: 'Your account must be verified by an administrator to send rate offers.' };
    }

    const asnIdx = state.assignments.findIndex(
      (a) => a.id === assignmentId && a.technicianId === technicianId
    );
    if (asnIdx === -1) return { error: 'Job offer record not found.' };

    const asn = state.assignments[asnIdx];
    if (asn.status !== 'offered' && asn.status !== 'rate_offered') {
      return { error: `Cannot send rate offer because this job is already ${asn.status}.` };
    }

    const reqIdx = state.requests.findIndex((r) => r.id === asn.requestId);
    if (reqIdx === -1) return { error: 'Associated service request not found.' };
    const req = state.requests[reqIdx];

    if (req.status !== 'searching' || req.assignedTechnicianId) {
      return { error: 'This service request has already been assigned or closed.' };
    }

    const now = new Date().toISOString();
    const cleanNote = note?.trim() || undefined;
    const isRevision = asn.status === 'rate_offered';

    const updatedAsn: JobAssignment = {
      ...asn,
      status: 'rate_offered',
      offeredRate: roundedRate,
      offerNote: cleanNote ?? asn.offerNote,
      negotiationStatus: 'pending_customer',
      negotiationHistory: [
        ...(asn.negotiationHistory || []),
        {
          sender: 'technician',
          rate: roundedRate,
          note: cleanNote,
          timestamp: now,
        },
      ],
      respondedAt: now,
    };
    state.assignments[asnIdx] = updatedAsn;

    const updatedReq: ServiceRequest = {
      ...req,
      updatedAt: now,
      statusHistory: [
        ...req.statusHistory,
        {
          status: 'searching',
          timestamp: now,
          note: `${tech.fullName} ${isRevision ? 'updated' : 'submitted'} a rate offer of Rs. ${roundedRate.toLocaleString('en-PK')}`,
        },
      ],
    };
    state.requests[reqIdx] = updatedReq;

    const isTechCounter =
      asn.negotiationStatus === 'customer_countered' || isRevision;

    this.pushNotification(state, {
      userId: req.customerId,
      targetRole: 'customer',
      title: isTechCounter ? 'Technician Submitted a Counter-Offer' : 'Technician Sent a Quotation',
      message: `${tech.fullName} ${isTechCounter ? 'counter-offered' : 'quoted'} Rs. ${roundedRate.toLocaleString('en-PK')} for ${req.problemName} (${req.id}). Tap to review or accept.`,
      type: 'info',
      category: 'quotation',
      eventType: isTechCounter ? 'technician_counter_offer' : 'quotation_received',
      requestId: req.id,
      assignmentId: updatedAsn.id,
      actionRoute: 'technician_quotations',
      createdAt: now,
    });

    this.saveState(state);
    return { assignment: updatedAsn, request: updatedReq };
  }

  public counterOfferTechnicianRate(
    requestId: string,
    customerId: string,
    assignmentId: string,
    counterRate: number,
    note?: string
  ): { assignment?: JobAssignment; request?: ServiceRequest; error?: string } {
    const roundedRate = Math.round(Number(counterRate));
    if (!Number.isFinite(roundedRate) || roundedRate <= 0) {
      return { error: 'Counter-offer amount must be greater than Rs. 0.' };
    }

    const state = this.loadState();
    const reqIdx = state.requests.findIndex(
      (r) => r.id === requestId && r.customerId === customerId
    );
    if (reqIdx === -1) return { error: 'Service request not found.' };
    const req = state.requests[reqIdx];

    if (req.status !== 'searching' || req.assignedTechnicianId) {
      return { error: 'Negotiation is only available before a technician is confirmed.' };
    }

    const asnIdx = state.assignments.findIndex(
      (a) => a.id === assignmentId && a.requestId === requestId
    );
    if (asnIdx === -1) return { error: 'Technician offer not found.' };
    const asn = state.assignments[asnIdx];

    if (asn.status !== 'rate_offered') {
      return { error: 'Wait for the technician to submit a rate offer before negotiating.' };
    }

    const now = new Date().toISOString();
    const cleanNote = note?.trim() || undefined;

    const updatedAsn: JobAssignment = {
      ...asn,
      customerCounterRate: roundedRate,
      customerCounterNote: cleanNote,
      negotiationStatus: 'customer_countered',
      negotiationHistory: [
        ...(asn.negotiationHistory || []),
        {
          sender: 'customer',
          rate: roundedRate,
          note: cleanNote,
          timestamp: now,
        },
      ],
    };
    state.assignments[asnIdx] = updatedAsn;

    const updatedReq: ServiceRequest = {
      ...req,
      updatedAt: now,
      statusHistory: [
        ...req.statusHistory,
        {
          status: 'searching',
          timestamp: now,
          note: `${req.customerName} proposed Rs. ${roundedRate.toLocaleString('en-PK')} to ${asn.technicianName}`,
        },
      ],
    };
    state.requests[reqIdx] = updatedReq;

    this.pushNotification(state, {
      userId: asn.technicianId,
      targetRole: 'technician',
      title: 'Customer Submitted a Counter-Offer',
      message: `${req.customerName} proposed Rs. ${roundedRate.toLocaleString('en-PK')} for ${req.problemName} (${req.id}). Accept or send a revised offer.`,
      type: 'info',
      category: 'quotation',
      eventType: 'customer_counter_offer',
      requestId: req.id,
      assignmentId: updatedAsn.id,
      actionRoute: 'tech_offers',
      createdAt: now,
    });

    this.saveState(state);
    return { assignment: updatedAsn, request: updatedReq };
  }

  public selectTechnicianOffer(
    requestId: string,
    customerId: string,
    assignmentId: string
  ): { assignment?: JobAssignment; request?: ServiceRequest; error?: string } {
    const state = this.loadState();
    const reqIdx = state.requests.findIndex(
      (r) => r.id === requestId && r.customerId === customerId
    );
    if (reqIdx === -1) return { error: 'Service request not found.' };
    const req = state.requests[reqIdx];

    if (req.status !== 'searching' || req.assignedTechnicianId) {
      return { error: 'A technician has already been selected for this request.' };
    }

    const asnIdx = state.assignments.findIndex(
      (a) => a.id === assignmentId && a.requestId === requestId
    );
    if (asnIdx === -1) return { error: 'Technician offer not found.' };
    const asn = state.assignments[asnIdx];

    if (asn.status !== 'rate_offered' || !asn.offeredRate) {
      return { error: 'Only submitted technician rate offers can be selected.' };
    }

    const now = new Date().toISOString();
    const agreedRate = asn.offeredRate;

    const updatedAsn: JobAssignment = {
      ...asn,
      status: 'accepted',
      negotiationStatus: 'agreed',
      respondedAt: now,
    };
    state.assignments[asnIdx] = updatedAsn;

    state.assignments = state.assignments.map((a) =>
      a.requestId === req.id &&
      a.id !== asn.id &&
      (a.status === 'offered' || a.status === 'rate_offered')
        ? {
            ...a,
            status: 'rejected',
            respondedAt: now,
            rejectionReason: `Customer selected ${asn.technicianName}`,
          }
        : a
    );

    const updatedReq: ServiceRequest = {
      ...req,
      status: 'assigned',
      assignedTechnicianId: asn.technicianId,
      assignedTechnicianName: asn.technicianName,
      agreedRate,
      updatedAt: now,
      statusHistory: [
        ...req.statusHistory,
        {
          status: 'assigned',
          timestamp: now,
          note: `Customer selected ${asn.technicianName} at Rs. ${agreedRate.toLocaleString('en-PK')}`,
        },
      ],
    };
    state.requests[reqIdx] = updatedReq;

    this.pushNotification(state, {
      userId: asn.technicianId,
      targetRole: 'technician',
      title: 'Customer Accepted Your Quotation',
      message: `${req.customerName} accepted Rs. ${agreedRate.toLocaleString('en-PK')} and confirmed booking ${req.id} (${req.problemName}). You can start travelling now.`,
      type: 'success',
      category: 'quotation',
      eventType: 'customer_accepted_quotation',
      requestId: req.id,
      assignmentId: updatedAsn.id,
      actionRoute: 'tech_active_job',
      dedupeKey: `tech-quote-acc:${req.id}:${asn.technicianId}`,
      createdAt: now,
    });

    this.pushNotification(state, {
      userId: req.customerId,
      targetRole: 'customer',
      title: 'Booking Confirmed',
      message: `Your ${req.problemName} booking (${req.id}) is confirmed with ${asn.technicianName} at Rs. ${agreedRate.toLocaleString('en-PK')}.`,
      type: 'success',
      category: 'booking',
      eventType: 'booking_confirmed',
      requestId: req.id,
      assignmentId: updatedAsn.id,
      actionRoute: 'booking_confirmation',
      dedupeKey: `cust-confirmed:${req.id}`,
      createdAt: now,
    });

    if (req.customerProposedRate && agreedRate !== req.customerProposedRate) {
      this.pushNotification(state, {
        userId: req.customerId,
        targetRole: 'customer',
        title: 'Agreed Service Charges Updated',
        message: `Final agreed charges set to Rs. ${agreedRate.toLocaleString('en-PK')} for ${req.problemName} (${req.id}).`,
        type: 'info',
        category: 'payment',
        eventType: 'payment_charges_updated',
        requestId: req.id,
        actionRoute: 'booking_details',
        dedupeKey: `charges-sel:${req.id}:${agreedRate}`,
        createdAt: now,
      });
    }

    this.saveState(state);
    return { assignment: updatedAsn, request: updatedReq };
  }

  // ==================== TECHNICIAN WORKFLOWS ====================

  public respondToJobOffer(
    assignmentId: string,
    technicianId: string,
    decision: 'accepted' | 'rejected',
    rejectionReason?: string
  ): { assignment?: JobAssignment; request?: ServiceRequest; error?: string } {
    const state = this.loadState();
    const tech = state.users.find(
      (u): u is Technician => u.id === technicianId && u.role === 'technician'
    );
    if (!tech) return { error: 'Technician account not found.' };
    if (tech.verificationStatus !== 'verified') {
      return { error: 'Your account must be verified by an administrator to respond to job offers.' };
    }

    const asnIdx = state.assignments.findIndex(
      (a) => a.id === assignmentId && a.technicianId === technicianId
    );
    if (asnIdx === -1) return { error: 'Job offer record not found.' };

    const asn = state.assignments[asnIdx];
    if (asn.status !== 'offered' && asn.status !== 'rate_offered') {
      return { error: `This offer has already been ${asn.status}.` };
    }

    const reqIdx = state.requests.findIndex((r) => r.id === asn.requestId);
    if (reqIdx === -1) return { error: 'Associated service request not found.' };
    const req = state.requests[reqIdx];

    if (req.status === 'cancelled' || req.status === 'completed') {
      return { error: `This request was already ${req.status}.` };
    }

    const now = new Date().toISOString();

    if (decision === 'accepted') {
      // Duplicate-assignment protection: prevent two technicians accepting the same active request
      const alreadyClaimed = state.assignments.some(
        (a) =>
          a.requestId === req.id &&
          a.id !== asn.id &&
          (a.status === 'accepted' || a.status === 'completed')
      );
      if (alreadyClaimed || req.assignedTechnicianId) {
        return { error: 'Another technician has already been assigned to this request.' };
      }

      const agreedRate =
        asn.negotiationStatus === 'customer_countered' && asn.customerCounterRate
          ? asn.customerCounterRate
          : asn.offeredRate ?? req.customerProposedRate ?? tech.hourlyRate;

      const updatedAsn: JobAssignment = {
        ...asn,
        status: 'accepted',
        offeredRate: agreedRate,
        negotiationStatus: 'agreed',
        respondedAt: now,
      };
      state.assignments[asnIdx] = updatedAsn;

      // Close any competing open offers for the same request so other technicians don't see stale offers
      state.assignments = state.assignments.map((a) =>
        a.requestId === req.id &&
        a.id !== asn.id &&
        (a.status === 'offered' || a.status === 'rate_offered')
          ? {
              ...a,
              status: 'rejected',
              respondedAt: now,
              rejectionReason: `Accepted by ${tech.fullName}`,
            }
          : a
      );

      const updatedReq: ServiceRequest = {
        ...req,
        status: 'assigned',
        assignedTechnicianId: tech.id,
        assignedTechnicianName: tech.fullName,
        agreedRate,
        updatedAt: now,
        statusHistory: [
          ...req.statusHistory,
          {
            status: 'assigned',
            timestamp: now,
            note: `Agreed rate Rs. ${agreedRate.toLocaleString('en-PK')} confirmed with ${tech.fullName}`,
          },
        ],
      };
      state.requests[reqIdx] = updatedReq;

      this.pushNotification(state, {
        userId: req.customerId,
        targetRole: 'customer',
        title: 'Technician Accepted Booking',
        message: `${tech.fullName} accepted your ${req.problemName} booking (${req.id}) at Rs. ${agreedRate.toLocaleString('en-PK')}.`,
        type: 'success',
        category: 'booking',
        eventType: 'technician_accepted',
        requestId: req.id,
        assignmentId: updatedAsn.id,
        actionRoute: 'booking_confirmation',
        dedupeKey: `tech-accepted:${req.id}:${tech.id}`,
        createdAt: now,
      });

      this.pushNotification(state, {
        userId: req.customerId,
        targetRole: 'customer',
        title: 'Booking Confirmed',
        message: `Booking ${req.id} is confirmed with ${tech.fullName} for Rs. ${agreedRate.toLocaleString('en-PK')}. Live GPS tracking is ready once travel starts.`,
        type: 'success',
        category: 'booking',
        eventType: 'booking_confirmed',
        requestId: req.id,
        assignmentId: updatedAsn.id,
        actionRoute: 'booking_confirmation',
        dedupeKey: `cust-confirmed:${req.id}`,
        createdAt: now,
      });

      this.pushNotification(state, {
        userId: tech.id,
        targetRole: 'technician',
        title: 'Booking Confirmed & Assigned',
        message: `${req.problemName} (${req.id}) for ${req.customerName} in ${req.area} is confirmed at Rs. ${agreedRate.toLocaleString('en-PK')}.`,
        type: 'success',
        category: 'booking',
        eventType: 'booking_confirmed',
        requestId: req.id,
        assignmentId: updatedAsn.id,
        actionRoute: 'tech_active_job',
        dedupeKey: `tech-confirmed:${req.id}:${tech.id}`,
        createdAt: now,
      });

      this.saveState(state);
      return { assignment: updatedAsn, request: updatedReq };
    }

    // Rejection & Automatic Reassignment to Next Eligible Technician
    const updatedRejectedAsn: JobAssignment = {
      ...asn,
      status: 'rejected',
      respondedAt: now,
      rejectionReason: rejectionReason?.trim() || 'Unavailable at requested time',
    };
    state.assignments[asnIdx] = updatedRejectedAsn;

    const rejectedIds = Array.from(new Set([...(req.rejectedTechnicianIds || []), tech.id]));

    const stillOfferedToOther = state.assignments.some(
      (a) =>
        a.requestId === req.id &&
        a.id !== asn.id &&
        (a.status === 'offered' || a.status === 'rate_offered')
    );

    let nextCandidate = stillOfferedToOther
      ? undefined
      : (req.matchingCandidates || []).find((c) => {
          if (rejectedIds.includes(c.technicianId)) return false;
          const alreadyOffered = state.assignments.some(
            (a) => a.requestId === req.id && a.technicianId === c.technicianId
          );
          if (alreadyOffered) return false;
          const candTech = state.users.find(
            (u): u is Technician => u.id === c.technicianId && u.role === 'technician'
          );
          return Boolean(candTech && candTech.verificationStatus === 'verified' && candTech.availability === 'online');
        });

    if (!nextCandidate && !stillOfferedToOther) {
      const fallbackTech = state.users.find((u): u is Technician => {
        if (u.role !== 'technician') return false;
        if (rejectedIds.includes(u.id)) return false;
        if (u.verificationStatus !== 'verified' || u.availability !== 'online') return false;
        return u.skills.includes(req.problemName) || u.categories.includes(req.categoryId);
      });
      if (fallbackTech) {
        const distKm =
          req.location && fallbackTech.location
            ? calculateHaversineKm(req.location, fallbackTech.location)
            : undefined;
        const areaScore =
          typeof distKm === 'number'
            ? scoreFromDistanceKm(distKm)
            : fallbackTech.area === req.area
              ? 100
              : 75;
        const skillScore = fallbackTech.skills.includes(req.problemName) ? 100 : 72;
        nextCandidate = {
          technicianId: fallbackTech.id,
          technicianName: fallbackTech.fullName,
          area: fallbackTech.area,
          hourlyRate: fallbackTech.hourlyRate,
          rating: fallbackTech.rating,
          skillScore,
          areaScore,
          reliabilityScore: fallbackTech.reliabilityScore,
          priceScore: 88,
          distanceKm: distKm,
          totalScore: Math.round(
            0.4 * skillScore + 0.3 * areaScore + 0.2 * fallbackTech.reliabilityScore + 0.1 * 88
          ),
        };
      }
    }

    const updatedHistory = [...req.statusHistory];
    if (nextCandidate) {
      const nextAssignment: JobAssignment = {
        id: `ASN-${Date.now()}`,
        requestId: req.id,
        technicianId: nextCandidate.technicianId,
        technicianName: nextCandidate.technicianName,
        matchingScore: nextCandidate.totalScore,
        status: 'offered',
        assignedAt: now,
      };
      state.assignments.unshift(nextAssignment);
      updatedHistory.push({
        status: 'searching',
        timestamp: now,
        note: `Offer declined by ${tech.fullName} — reassigned to ${nextCandidate.technicianName} (${nextCandidate.totalScore}% match)`,
      });

      this.pushNotification(state, {
        userId: nextCandidate.technicianId,
        targetRole: 'technician',
        title: req.urgency === 'urgent' ? 'Reassigned Urgent Request' : 'New Nearby Service Request',
        message: `${req.problemName} in ${req.area} (${req.id}) is now offered to you.`,
        type: 'info',
        category: 'booking',
        eventType: 'nearby_service_request',
        requestId: req.id,
        assignmentId: nextAssignment.id,
        actionRoute: 'tech_offers',
        dedupeKey: `tech-reassign:${req.id}:${nextCandidate.technicianId}`,
        createdAt: now,
      });

      this.pushNotification(state, {
        userId: req.customerId,
        targetRole: 'customer',
        title: 'Reassigning Technician',
        message: `Your ${req.problemName} request (${req.id}) has been offered to ${nextCandidate.technicianName}.`,
        type: 'info',
        category: 'booking',
        eventType: 'booking_status_changed',
        requestId: req.id,
        actionRoute: 'technician_quotations',
        createdAt: now,
      });
    } else {
      updatedHistory.push({
        status: 'searching',
        timestamp: now,
        note: `Offer declined by ${tech.fullName} — awaiting next available technician`,
      });
      this.pushNotification(state, {
        userId: req.customerId,
        targetRole: 'customer',
        title: 'Searching Next Technician',
        message: `${req.problemName} (${req.id}) is back in queue for the next available specialist.`,
        type: 'warning',
        category: 'booking',
        eventType: 'booking_status_changed',
        requestId: req.id,
        actionRoute: 'technician_quotations',
        createdAt: now,
      });
    }

    const updatedReq: ServiceRequest = {
      ...req,
      status: 'searching',
      assignedTechnicianId: undefined,
      assignedTechnicianName: undefined,
      rejectedTechnicianIds: rejectedIds,
      updatedAt: now,
      statusHistory: updatedHistory,
    };
    state.requests[reqIdx] = updatedReq;

    this.saveState(state);
    return { assignment: updatedRejectedAsn, request: updatedReq };
  }

  public submitJobEstimate(
    input: SubmitEstimateInput
  ): { request?: ServiceRequest; error?: string } {
    if (input.labourCost < 0 || input.partsCost < 0 || input.additionalCharges < 0) {
      return { error: 'Cost values cannot be negative.' };
    }
    const totalCost = Math.round(input.labourCost + input.partsCost + input.additionalCharges);
    if (totalCost <= 0) {
      return { error: 'Total estimated cost must be greater than Rs. 0.' };
    }
    if (!input.notes.trim() || input.notes.trim().length < 5) {
      return { error: 'Please include brief inspection or parts notes (at least 5 characters).' };
    }

    const state = this.loadState();
    const reqIdx = state.requests.findIndex(
      (r) => r.id === input.requestId && r.assignedTechnicianId === input.technicianId
    );
    if (reqIdx === -1) return { error: 'Assigned job not found.' };

    const req = state.requests[reqIdx];
    if (req.status !== 'arrived') {
      return { error: 'Estimate can only be submitted after marking status as Arrived.' };
    }

    const now = new Date().toISOString();
    const estimate: ServiceEstimate = {
      id: `EST-${Math.floor(820 + Math.random() * 900)}`,
      requestId: req.id,
      technicianId: input.technicianId,
      labourCost: Math.round(input.labourCost),
      partsCost: Math.round(input.partsCost),
      additionalCharges: Math.round(input.additionalCharges),
      totalCost,
      notes: input.notes.trim(),
      status: 'pending',
      submittedAt: now,
    };

    const updatedReq: ServiceRequest = {
      ...req,
      status: 'estimate_submitted',
      estimate,
      updatedAt: now,
      statusHistory: [
        ...req.statusHistory,
        {
          status: 'estimate_submitted',
          timestamp: now,
          note: `Estimate ${estimate.id} submitted for Rs. ${totalCost.toLocaleString('en-PK')}`,
        },
      ],
    };
    state.requests[reqIdx] = updatedReq;

    this.pushNotification(state, {
      userId: req.customerId,
      targetRole: 'customer',
      title: 'Service Charges & Estimate Updated',
      message: `${req.assignedTechnicianName || 'Your technician'} submitted an itemized Rs. ${totalCost.toLocaleString('en-PK')} estimate for ${req.problemName} (${req.id}). Tap to review and approve.`,
      type: 'info',
      category: 'payment',
      eventType: 'payment_charges_updated',
      requestId: req.id,
      actionRoute: 'booking_details',
      createdAt: now,
    });

    this.saveState(state);
    return { request: updatedReq };
  }

  public updateJobProgress(
    requestId: string,
    technicianId: string,
    nextStatus: 'travelling' | 'arrived' | 'in_progress' | 'completed'
  ): { request?: ServiceRequest; error?: string } {
    const state = this.loadState();
    const reqIdx = state.requests.findIndex(
      (r) => r.id === requestId && r.assignedTechnicianId === technicianId
    );
    if (reqIdx === -1) return { error: 'Assigned job not found.' };

    const req = state.requests[reqIdx];
    const allowedFrom: Record<typeof nextStatus, RequestStatus> = {
      travelling: 'assigned',
      arrived: 'travelling',
      in_progress: 'estimate_approved',
      completed: 'in_progress',
    };

    if (req.status !== allowedFrom[nextStatus]) {
      return {
        error: `Invalid state transition: cannot move from "${req.status.replace('_', ' ')}" to "${nextStatus.replace('_', ' ')}".`,
      };
    }

    const now = new Date().toISOString();
    const techIdx = state.users.findIndex((u) => u.id === technicianId && u.role === 'technician');
    const tech = techIdx !== -1 ? (state.users[techIdx] as Technician) : undefined;

    const noteMap: Record<typeof nextStatus, string> = {
      travelling: `${tech?.fullName || 'Technician'} is travelling to ${req.area}`,
      arrived: `${tech?.fullName || 'Technician'} arrived at customer doorstep`,
      in_progress: `${tech?.fullName || 'Technician'} started repair work`,
      completed: `Service completed and verified by ${tech?.fullName || 'technician'}`,
    };

    if (nextStatus === 'completed') {
      const asnIdx = state.assignments.findIndex(
        (a) => a.requestId === req.id && a.technicianId === technicianId && a.status === 'accepted'
      );
      if (asnIdx !== -1) {
        state.assignments[asnIdx] = {
          ...state.assignments[asnIdx],
          status: 'completed',
          respondedAt: now,
        };
      }
      if (tech && techIdx !== -1) {
        state.users[techIdx] = {
          ...tech,
          completedJobsCount: tech.completedJobsCount + 1,
        };
      }
      const finalCost = req.estimate?.totalCost ?? 0;
      state.history.unshift({
        id: `HIST-${Date.now()}`,
        requestId: req.id,
        customerId: req.customerId,
        technicianId,
        technicianName: tech?.fullName || req.assignedTechnicianName || 'Technician',
        categoryId: req.categoryId,
        problemName: req.problemName,
        area: req.area,
        finalCost,
        completedAt: now,
      });
    }

    const updatedReq: ServiceRequest = {
      ...req,
      status: nextStatus,
      updatedAt: now,
      statusHistory: [
        ...req.statusHistory,
        { status: nextStatus, timestamp: now, note: noteMap[nextStatus] },
      ],
    };
    state.requests[reqIdx] = updatedReq;

    const titleMap: Record<typeof nextStatus, string> = {
      travelling: 'Technician Started Travelling',
      arrived: 'Technician Arrived',
      in_progress: 'Service Started',
      completed: 'Service Completed',
    };
    const eventMap: Record<typeof nextStatus, NotificationEventType> = {
      travelling: 'technician_travelling',
      arrived: 'technician_arrived',
      in_progress: 'service_started',
      completed: 'service_completed',
    };
    const categoryMap: Record<typeof nextStatus, NotificationCategory> = {
      travelling: 'tracking',
      arrived: 'tracking',
      in_progress: 'booking',
      completed: 'booking',
    };
    const routeMap: Record<typeof nextStatus, NotificationActionRoute> = {
      travelling: 'track_technician',
      arrived: 'booking_details',
      in_progress: 'booking_details',
      completed: 'booking_details',
    };

    this.pushNotification(state, {
      userId: req.customerId,
      targetRole: 'customer',
      title: titleMap[nextStatus],
      message: `${req.problemName} (${req.id}): ${noteMap[nextStatus]}`,
      type: nextStatus === 'completed' || nextStatus === 'arrived' ? 'success' : 'info',
      category: categoryMap[nextStatus],
      eventType: eventMap[nextStatus],
      requestId: req.id,
      actionRoute: routeMap[nextStatus],
      dedupeKey: `prog-cust:${req.id}:${nextStatus}`,
      createdAt: now,
    });

    this.pushNotification(state, {
      userId: technicianId,
      targetRole: 'technician',
      title: `Job Updated: ${titleMap[nextStatus]}`,
      message: `Booking ${req.id} (${req.problemName}) marked as "${nextStatus.replace('_', ' ')}".`,
      type: nextStatus === 'completed' ? 'success' : 'info',
      category: 'booking',
      eventType: 'booking_status_changed',
      requestId: req.id,
      actionRoute: nextStatus === 'travelling' ? 'tech_navigate' : 'tech_active_job',
      dedupeKey: `prog-tech:${req.id}:${nextStatus}`,
      createdAt: now,
    });

    if (nextStatus === 'completed') {
      state.users
        .filter((u) => u.role === 'admin')
        .forEach((adm) => {
          this.pushNotification(state, {
            userId: adm.id,
            targetRole: 'admin',
            title: `Service Completed (${req.id})`,
            message: `${tech?.fullName || 'Technician'} completed ${req.problemName} for ${req.customerName} in ${req.area}.`,
            type: 'success',
            category: 'system',
            eventType: 'admin_system_event',
            requestId: req.id,
            actionRoute: 'admin_requests',
            dedupeKey: `adm-comp:${req.id}:${adm.id}`,
            createdAt: now,
          });
        });
    }

    this.saveState(state);
    return { request: updatedReq };
  }

  // ==================== ADMINISTRATOR WORKFLOWS ====================

  public performAdminTechnicianAction(
    adminId: string,
    technicianId: string,
    actionType: 'verify_technician' | 'reject_technician' | 'suspend_technician' | 'reactivate_technician',
    reason?: string
  ): { technician?: Technician; action?: AdminActionRecord; error?: string } {
    const state = this.loadState();
    const admin = state.users.find((u) => u.id === adminId && u.role === 'admin');
    if (!admin) return { error: 'Administrator session required.' };

    const techIdx = state.users.findIndex(
      (u) => u.id === technicianId && u.role === 'technician'
    );
    if (techIdx === -1) return { error: 'Technician record not found.' };

    const tech = state.users[techIdx] as Technician;
    const prevStatus = tech.verificationStatus;
    const prevAvailability = tech.availability;

    let nextStatus = prevStatus;
    let nextAvailability = prevAvailability;
    let summary = '';
    let notifTitle = '';
    let notifMessage = '';
    let notifType: 'info' | 'success' | 'warning' = 'info';

    if (actionType === 'verify_technician') {
      if (prevStatus === 'verified') {
        return { error: `${tech.fullName} is already verified.` };
      }
      nextStatus = 'verified';
      summary = `Verified CNIC and trade skills for ${tech.area}${reason?.trim() ? ` (${reason.trim()})` : ''}.`;
      notifTitle = 'Technician Profile Verified';
      notifMessage = 'Your CNIC and credentials have been verified. You can now switch your status to Online to receive job offers.';
      notifType = 'success';
    } else if (actionType === 'reject_technician') {
      if (prevStatus === 'rejected') {
        return { error: `${tech.fullName} is already marked rejected.` };
      }
      nextStatus = 'rejected';
      nextAvailability = 'offline';
      summary = `Rejected technician verification${reason?.trim() ? `: ${reason.trim()}` : '.'}`;
      notifTitle = 'Verification Declined';
      notifMessage = reason?.trim()
        ? `Your technician application was declined: ${reason.trim()}.`
        : 'Your technician application did not pass verification review.';
      notifType = 'warning';
    } else if (actionType === 'suspend_technician') {
      if (prevStatus === 'suspended') {
        return { error: `${tech.fullName} is already suspended.` };
      }
      nextStatus = 'suspended';
      nextAvailability = 'offline';
      summary = `Suspended technician account${reason?.trim() ? `: ${reason.trim()}` : '.'}`;
      notifTitle = 'Account Suspended';
      notifMessage = reason?.trim()
        ? `Your technician account has been suspended by administration: ${reason.trim()}.`
        : 'Your technician account has been temporarily suspended by administration.';
      notifType = 'warning';
    } else if (actionType === 'reactivate_technician') {
      if (prevStatus === 'verified') {
        return { error: `${tech.fullName} is already active and verified.` };
      }
      nextStatus = 'verified';
      summary = `Reactivated verified technician status${reason?.trim() ? ` (${reason.trim()})` : '.'}`;
      notifTitle = 'Account Reactivated';
      notifMessage = 'Your technician account has been reactivated. You may return Online anytime.';
      notifType = 'success';
    }

    const now = new Date().toISOString();
    const updatedTech: Technician = {
      ...tech,
      verificationStatus: nextStatus,
      availability: nextAvailability,
    };
    state.users[techIdx] = updatedTech;

    const actionRecord: AdminActionRecord = {
      id: `ACT-${Date.now()}`,
      adminId,
      actionType,
      targetId: tech.id,
      targetName: tech.fullName,
      summary,
      reversible: true,
      previousState: prevStatus,
      previousAvailability: prevAvailability,
      undone: false,
      createdAt: now,
    };

    // LIFO stack: push newest admin action at index 0
    state.adminActions.unshift(actionRecord);

    this.pushNotification(state, {
      userId: tech.id,
      targetRole: 'technician',
      title: notifTitle,
      message: notifMessage,
      type: notifType,
      category: 'registration',
      eventType: 'verification_status_updated',
      actionRoute: 'tech_profile',
      createdAt: now,
    });

    this.pushNotification(state, {
      userId: adminId,
      targetRole: 'admin',
      title: `System Audit: ${actionType.replace('_', ' ')}`,
      message: `${tech.fullName} — ${summary}`,
      type: actionType === 'verify_technician' || actionType === 'reactivate_technician' ? 'success' : 'warning',
      category: 'system',
      eventType: 'admin_system_event',
      actionRoute: 'admin_actions',
      createdAt: now,
    });

    this.saveState(state);
    return { technician: updatedTech, action: actionRecord };
  }

  public undoLastAdminAction(adminId: string): {
    undoneAction?: AdminActionRecord;
    technician?: Technician;
    error?: string;
  } {
    const state = this.loadState();
    const admin = state.users.find((u) => u.id === adminId && u.role === 'admin');
    if (!admin) return { error: 'Administrator session required.' };

    // Pop top reversible non-undone entry from LIFO action stack
    const topIdx = state.adminActions.findIndex((a) => a.reversible && !a.undone && a.previousState);
    if (topIdx === -1) {
      return { error: 'No reversible administrative actions remain on the undo stack.' };
    }

    const topAction = state.adminActions[topIdx];
    const techIdx = state.users.findIndex(
      (u) => u.id === topAction.targetId && u.role === 'technician'
    );
    if (techIdx === -1) {
      return { error: `Target technician (${topAction.targetName}) could not be found.` };
    }

    const tech = state.users[techIdx] as Technician;
    const restoredStatus = topAction.previousState!;
    const restoredAvailability: AvailabilityStatus =
      restoredStatus === 'verified'
        ? topAction.previousAvailability ?? 'offline'
        : 'offline';

    const updatedTech: Technician = {
      ...tech,
      verificationStatus: restoredStatus,
      availability: restoredAvailability,
    };
    state.users[techIdx] = updatedTech;

    const now = new Date().toISOString();
    const markedUndone: AdminActionRecord = {
      ...topAction,
      undone: true,
      undoneAt: now,
    };
    state.adminActions[topIdx] = markedUndone;

    this.pushNotification(state, {
      userId: tech.id,
      targetRole: 'technician',
      title: 'Verification Status Reverted',
      message: `An administrator reverted your status back to "${restoredStatus}".`,
      type: 'info',
      category: 'registration',
      eventType: 'verification_status_updated',
      actionRoute: 'tech_profile',
      createdAt: now,
    });

    this.pushNotification(state, {
      userId: adminId,
      targetRole: 'admin',
      title: 'System Audit: Admin Action Reverted',
      message: `Reverted ${topAction.actionType.replace('_', ' ')} for ${tech.fullName} back to "${restoredStatus}".`,
      type: 'info',
      category: 'system',
      eventType: 'admin_system_event',
      actionRoute: 'admin_actions',
      createdAt: now,
    });

    this.saveState(state);
    return { undoneAction: markedUndone, technician: updatedTech };
  }
}

export const storageRepository = new FixNowStorageRepository();
