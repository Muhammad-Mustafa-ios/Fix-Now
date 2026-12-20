import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Channel, type RealtimeSubscription } from 'appwrite';
import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { APPWRITE_IDS, getAccount, getRealtime, isAppwriteConfigured } from '../lib/appwrite';
import { matchTechniciansViaCppEngine } from '../services/dsaClient';
import { subscribeUserNotifications } from '../services/appwriteRealtime';
import {
  inspectLegacyLocalStorageForUser,
  LocalStorageMigrationInspection,
} from '../services/localStorageMigration';
import {
  detectPushEnvironment,
  fetchSavedDevicePushRecord,
  PushEnvironmentInfo,
  requestAndRegisterPushDevice,
  unregisterPushDevice,
} from '../services/pushNotifications';
import {
  appwriteRepository,
  AdminDashboardPageKey,
  CreateServiceRequestInput,
  fetchNextAdminDashboardPage,
  fetchPublicHasAdminAccount,
  fetchWorkspaceSnapshot,
  FixNowDatabaseState,
  getEmptyDatabaseState,
  RegisterAdminInput,
  RegisterCustomerInput,
  RegisterTechnicianInput,
  SubmitEstimateInput,
  SubmitReviewInput,
  toSafeErrorMessage,
} from '../services/appwriteRepository';
import {
  AdminUser,
  AppNotification,
  AppUser,
  AvailabilityStatus,
  Customer,
  CustomerAddress,
  GeoLocation,
  JobAssignment,
  PushDeviceTokenRecord,
  ServiceRequest,
  Technician,
  UserRole,
} from '../types/fixnow';

interface AuthContextValue {
  dbState: FixNowDatabaseState;
  currentUser: AppUser | null;
  hasAdminAccount: boolean;
  userNotifications: AppNotification[];
  unreadCount: number;
  authLoading: boolean;
  workspaceLoading: boolean;
  workspaceError: string | null;
  notificationLoading: boolean;
  notificationError: string | null;
  clearNotificationError: () => void;
  appwriteConfigured: boolean;
  passwordRecoveryMode: boolean;
  clearPasswordRecoveryMode: () => void;
  emailVerificationNotice: { ok: boolean; text: string } | null;
  dismissEmailVerificationNotice: () => void;
  migrationInspection: LocalStorageMigrationInspection | null;
  migrationOpen: boolean;
  setMigrationOpen: (open: boolean) => void;
  refreshMigrationInspection: () => Promise<void>;
  refreshState: () => Promise<void>;
  loadMoreAdminDashboardData: (
    collection: AdminDashboardPageKey
  ) => Promise<{ error?: string }>;
  deleteCustomerAddress: (addressId: string) => Promise<{ error?: string }>;
  login: (
    email: string,
    password: string,
    expectedRole?: UserRole
  ) => Promise<{ user?: AppUser; error?: string; needsEmailVerification?: boolean }>;
  logout: () => Promise<void>;
  resendVerificationEmail: (email: string) => Promise<{ ok?: boolean; error?: string }>;
  sendPasswordReset: (email: string) => Promise<{ ok?: boolean; error?: string }>;
  updatePassword: (
    newPassword: string,
    oldPassword?: string
  ) => Promise<{ ok?: boolean; error?: string }>;
  registerCustomer: (
    input: RegisterCustomerInput
  ) => Promise<{ user?: Customer; needsEmailVerification?: boolean; error?: string }>;
  registerTechnician: (
    input: RegisterTechnicianInput
  ) => Promise<{ user?: Technician; needsEmailVerification?: boolean; error?: string }>;
  registerAdmin: (
    input: RegisterAdminInput
  ) => Promise<{ user?: AdminUser; needsEmailVerification?: boolean; error?: string }>;
  updateProfile: (updates: {
    fullName: string;
    phone: string;
    area: string;
    addressLine?: string;
    bio?: string;
    hourlyRate?: number;
    cnicNumber?: string;
    cnicImage?: string | null;
    profilePicture?: string | null;
  }) => Promise<{ user?: AppUser; error?: string }>;
  updateProfilePicture: (profilePicture: string | null) => Promise<{ user?: AppUser; error?: string }>;
  saveCustomerAddress: (payload: {
    id?: string;
    label: string;
    houseOrApartment: string;
    streetAndArea: string;
    city: string;
    instructions?: string;
    location?: GeoLocation;
    makePrimary?: boolean;
  }) => Promise<{ customer?: Customer; address?: CustomerAddress; error?: string }>;
  submitVerificationRequest: (payload: {
    cnicNumber: string;
    cnicImage?: string | null;
    note?: string;
  }) => Promise<{ technician?: Technician; error?: string }>;
  setTechnicianAvailability: (
    availability: AvailabilityStatus
  ) => Promise<{ technician?: Technician; error?: string }>;
  updateLocation: (location: GeoLocation) => Promise<{ user?: AppUser; error?: string }>;
  createServiceRequest: (
    input: Omit<CreateServiceRequestInput, 'customerId'>
  ) => Promise<{ request?: ServiceRequest; error?: string }>;
  respondToEstimate: (
    requestId: string,
    decision: 'approved' | 'rejected',
    note?: string
  ) => Promise<{ request?: ServiceRequest; error?: string }>;
  cancelServiceRequest: (requestId: string) => Promise<{ request?: ServiceRequest; error?: string }>;
  submitServiceReview: (
    input: Omit<SubmitReviewInput, 'customerId'>
  ) => Promise<{ ok?: boolean; error?: string }>;
  submitTechnicianRateOffer: (
    assignmentId: string,
    offeredRate: number,
    note?: string
  ) => Promise<{ assignment?: JobAssignment; error?: string }>;
  counterOfferTechnicianRate: (
    requestId: string,
    assignmentId: string,
    counterRate: number,
    note?: string
  ) => Promise<{ assignment?: JobAssignment; error?: string }>;
  selectTechnicianOffer: (
    requestId: string,
    assignmentId: string
  ) => Promise<{ ok?: boolean; error?: string }>;
  respondToJobOffer: (
    assignmentId: string,
    decision: 'accepted' | 'rejected',
    rejectionReason?: string
  ) => Promise<{ ok?: boolean; error?: string }>;
  submitJobEstimate: (
    input: Omit<SubmitEstimateInput, 'technicianId'>
  ) => Promise<{ request?: ServiceRequest; error?: string }>;
  updateJobProgress: (
    requestId: string,
    nextStatus: 'travelling' | 'arrived' | 'in_progress' | 'completed'
  ) => Promise<{ ok?: boolean; error?: string }>;
  performAdminTechnicianAction: (
    technicianId: string,
    actionType: 'verify_technician' | 'reject_technician' | 'suspend_technician' | 'reactivate_technician',
    reason?: string
  ) => Promise<{ ok?: boolean; error?: string }>;
  undoLastAdminAction: () => Promise<{
    targetName?: string;
    restoredState?: string;
    error?: string;
  }>;
  markNotificationRead: (id: string) => Promise<void>;
  markAllNotificationsRead: () => Promise<void>;
  deleteNotification: (id: string) => Promise<void>;
  emitApproachingAlert: (requestId: string, distanceMeters: number) => Promise<void>;
  reportBookingProblem: (requestId: string, reason: string) => Promise<{ ok?: boolean; error?: string }>;
  pushEnv: PushEnvironmentInfo;
  pushTokenRecord: PushDeviceTokenRecord | null;
  pushPermissionBusy: boolean;
  enablePushNotifications: () => Promise<{ ok: boolean; error?: string }>;
  disablePushNotifications: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [dbState, setDbState] = useState<FixNowDatabaseState>(() => getEmptyDatabaseState());
  const [authUserId, setAuthUserId] = useState<string | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isAppwriteConfigured);
  const [workspaceLoading, setWorkspaceLoading] = useState(false);
  const [workspaceError, setWorkspaceError] = useState<string | null>(null);
  const [notificationLoading, setNotificationLoading] = useState(false);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const [hasAdminAccount, setHasAdminAccount] = useState<boolean>(false);
  const [passwordRecoveryMode, setPasswordRecoveryMode] = useState<boolean>(false);
  const [passwordRecoveryParams, setPasswordRecoveryParams] = useState<{
    userId: string;
    secret: string;
  } | null>(null);
  const [emailVerificationNotice, setEmailVerificationNotice] = useState<{
    ok: boolean;
    text: string;
  } | null>(null);
  const [migrationInspection, setMigrationInspection] =
    useState<LocalStorageMigrationInspection | null>(null);
  const [migrationOpen, setMigrationOpen] = useState<boolean>(false);
  const [pushEnv, setPushEnv] = useState<PushEnvironmentInfo>(() => detectPushEnvironment());
  const [pushTokenRecord, setPushTokenRecord] = useState<PushDeviceTokenRecord | null>(null);
  const [pushPermissionBusy, setPushPermissionBusy] = useState(false);

  const authUserIdRef = useRef<string | null>(null);
  authUserIdRef.current = authUserId;
  const migrationPromptedUserRef = useRef<string | null>(null);
  const reminderCheckedUserRef = useRef<string | null>(null);
  const refreshTimerRef = useRef<number | null>(null);

  const loadWorkspaceForUser = useCallback(async (userId: string | null) => {
    if (!isAppwriteConfigured) {
      setDbState(getEmptyDatabaseState());
      setWorkspaceError(null);
      setWorkspaceLoading(false);
      return;
    }

    if (!userId) {
      setDbState(getEmptyDatabaseState());
      setWorkspaceError(null);
      setWorkspaceLoading(false);
      const adminFlag = await fetchPublicHasAdminAccount();
      setHasAdminAccount(adminFlag);
      return;
    }

    setWorkspaceLoading(true);
    setDbState((previous) =>
      previous.activeUserId && previous.activeUserId !== userId
        ? getEmptyDatabaseState()
        : previous
    );
    try {
      const snapshot = await fetchWorkspaceSnapshot(userId);
      if (!snapshot.users.some((user) => user.id === userId)) {
        throw new Error('Your FixNow profile could not be found in the workspace.');
      }
      setDbState(snapshot);
      setWorkspaceError(null);
      const hasAdmin =
        snapshot.users.some((u) => u.role === 'admin') || (await fetchPublicHasAdminAccount());
      setHasAdminAccount(hasAdmin);
    } catch (err) {
      setWorkspaceError(
        toSafeErrorMessage(err, 'Could not load FixNow data. Check your connection and retry.')
      );
    } finally {
      setWorkspaceLoading(false);
    }
  }, []);

  const refreshState = useCallback(async () => {
    await loadWorkspaceForUser(authUserIdRef.current);
  }, [loadWorkspaceForUser]);

  const scheduleDebouncedRefresh = useCallback(() => {
    if (refreshTimerRef.current !== null) {
      window.clearTimeout(refreshTimerRef.current);
    }
    refreshTimerRef.current = window.setTimeout(() => {
      refreshTimerRef.current = null;
      void loadWorkspaceForUser(authUserIdRef.current);
    }, 220);
  }, [loadWorkspaceForUser]);

  // Restore Appwrite Cloud session + handle email verification & password recovery callbacks
  useEffect(() => {
    if (!isAppwriteConfigured) {
      setAuthLoading(false);
      return;
    }

    let active = true;

    const bootstrapSession = async () => {
      try {
        if (typeof window !== 'undefined' && window.location.search) {
          const params = new URLSearchParams(window.location.search);
          const flow = params.get('authFlow');
          const urlUserId = params.get('userId');
          const urlSecret = params.get('secret');

          if (flow === 'verify' && urlUserId && urlSecret) {
            const verifyRes = await appwriteRepository.completeEmailVerification(
              urlUserId,
              urlSecret
            );
            if (active) {
              setEmailVerificationNotice(
                verifyRes.ok
                  ? { ok: true, text: 'Your email address has been verified. Welcome to FixNow.' }
                  : {
                      ok: false,
                      text: verifyRes.error || 'Could not verify email link. Please request a new one.',
                    }
              );
            }
            window.history.replaceState({}, document.title, window.location.pathname);
          } else if (flow === 'recovery' && urlUserId && urlSecret) {
            if (active) {
              setPasswordRecoveryParams({ userId: urlUserId, secret: urlSecret });
              setPasswordRecoveryMode(true);
            }
            window.history.replaceState({}, document.title, window.location.pathname);
          }
        }

        const account = getAccount();
        const [authUser, adminFlag] = await Promise.all([
          account.get().catch(() => null),
          fetchPublicHasAdminAccount(),
        ]);
        if (!active) return;
        setHasAdminAccount(adminFlag);
        const uid = authUser?.$id ?? null;
        setAuthUserId(uid);
        authUserIdRef.current = uid;
        if (uid) {
          await loadWorkspaceForUser(uid);
        }
      } finally {
        if (active) setAuthLoading(false);
      }
    };

    void bootstrapSession();

    return () => {
      active = false;
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
    };
  }, [loadWorkspaceForUser]);

  const currentUser = dbState.activeUserId
    ? dbState.users.find((u) => u.id === dbState.activeUserId) ?? null
    : null;

  const loadMoreAdminDashboardData = useCallback(
    async (collection: AdminDashboardPageKey): Promise<{ error?: string }> => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { error: 'Administrator session required.' };
      }
      const pageInfo = dbState.dashboardPages[collection];
      if (!pageInfo.hasMore || !pageInfo.cursor) return {};
      try {
        const page = await fetchNextAdminDashboardPage(
          collection,
          pageInfo.cursor,
          pageInfo.loaded
        );
        setDbState((previous) => {
          if (page.collection === 'requests') {
            return {
              ...previous,
              requests: [...previous.requests, ...page.items],
              dashboardPages: {
                ...previous.dashboardPages,
                requests: page.pageInfo,
              },
            };
          }
          if (page.collection === 'history') {
            return {
              ...previous,
              history: [...previous.history, ...page.items],
              dashboardPages: {
                ...previous.dashboardPages,
                history: page.pageInfo,
              },
            };
          }
          return {
            ...previous,
            adminActions: [...previous.adminActions, ...page.items],
            dashboardPages: {
              ...previous.dashboardPages,
              adminActions: page.pageInfo,
            },
          };
        });
        return {};
      } catch (err) {
        return {
          error: toSafeErrorMessage(err, 'Could not load additional administrator records.'),
        };
      }
    },
    [currentUser, dbState.dashboardPages]
  );

  // Inspect legacy localStorage for matched user once signed in
  const refreshMigrationInspection = useCallback(async () => {
    if (!currentUser) {
      setMigrationInspection(null);
      return;
    }
    const inspection = await inspectLegacyLocalStorageForUser(currentUser);
    setMigrationInspection(inspection);
    const hasEligible =
      inspection.eligibleCounts.addresses +
        inspection.eligibleCounts.requests +
        inspection.eligibleCounts.notifications +
        inspection.eligibleCounts.favorites +
        (inspection.eligibleCounts.hasProfileUpdates ? 1 : 0) >
      0;

    if (
      hasEligible &&
      !inspection.alreadyMigratedForAccount &&
      migrationPromptedUserRef.current !== currentUser.id
    ) {
      migrationPromptedUserRef.current = currentUser.id;
      setMigrationOpen(true);
    }
  }, [currentUser]);

  useEffect(() => {
    if (!currentUser) return;
    void refreshMigrationInspection();
  }, [currentUser?.id, refreshMigrationInspection]);

  // Strict role- and user-isolated notification filtering
  const userNotifications = currentUser
    ? dbState.notifications.filter(
        (n) =>
          n.userId === currentUser.id &&
          (!n.targetRole || n.targetRole === currentUser.role)
      )
    : [];

  const unreadCount = userNotifications.filter((n) => !n.read).length;

  // Real-time Appwrite subscriptions (notifications + TablesDB workspace tables + push token hydration)
  useEffect(() => {
    if (!currentUser || !isAppwriteConfigured) {
      setPushTokenRecord(null);
      setPushEnv(detectPushEnvironment());
      setNotificationLoading(false);
      setNotificationError(null);
      return;
    }

    setPushEnv(detectPushEnvironment());
    void fetchSavedDevicePushRecord(currentUser.id).then((rec) => {
      setPushTokenRecord(rec);
    });

    if (
      currentUser.role === 'technician' &&
      reminderCheckedUserRef.current !== currentUser.id
    ) {
      reminderCheckedUserRef.current = currentUser.id;
      void appwriteRepository
        .checkAndEmitAppointmentReminders(currentUser.id, dbState.requests)
        .then(() => scheduleDebouncedRefresh());
    }

    setNotificationLoading(true);
    setNotificationError(null);
    const unsubNotifs = subscribeUserNotifications({
      userId: currentUser.id,
      onUpdate: (items) => {
        setNotificationLoading(false);
        setNotificationError(null);
        setDbState((prev) => {
          const others = prev.notifications.filter((n) => n.userId !== currentUser.id);
          return {
            ...prev,
            notifications: [...items, ...others],
          };
        });
      },
      onError: (message) => {
        setNotificationLoading(false);
        setNotificationError(message);
      },
    });

    let workspaceSub: RealtimeSubscription | null = null;
    let disposed = false;

    try {
      const realtime = getRealtime();
      const dbId = APPWRITE_IDS.databaseId;
      const watchedTables = [
        APPWRITE_IDS.tables.serviceRequests,
        APPWRITE_IDS.tables.jobAssignments,
        APPWRITE_IDS.tables.technicianProfiles,
        APPWRITE_IDS.tables.serviceReviews,
        APPWRITE_IDS.tables.adminActions,
      ];
      const channels = watchedTables.map((tableId) =>
        Channel.tablesdb(dbId).table(tableId).row()
      );
      void realtime
        .subscribe(channels, () => {
          scheduleDebouncedRefresh();
        })
        .then((sub) => {
          if (disposed) {
            void sub.unsubscribe();
          } else {
            workspaceSub = sub;
          }
        })
        .catch(() => undefined);
    } catch {
      // Realtime unavailable in offline/node context
    }

    return () => {
      disposed = true;
      unsubNotifs();
      if (workspaceSub) {
        void workspaceSub.unsubscribe().catch(() => undefined);
      }
    };
  }, [currentUser?.id, currentUser?.role, scheduleDebouncedRefresh]);

  const clearPasswordRecoveryMode = useCallback(() => {
    setPasswordRecoveryMode(false);
    setPasswordRecoveryParams(null);
  }, []);

  const dismissEmailVerificationNotice = useCallback(() => {
    setEmailVerificationNotice(null);
  }, []);

  const login = useCallback(
    async (email: string, password: string, expectedRole?: UserRole) => {
      const result = await appwriteRepository.login(email, password, expectedRole);
      if (result.user) {
        setAuthUserId(result.user.id);
        authUserIdRef.current = result.user.id;
        await loadWorkspaceForUser(result.user.id);
      }
      return result;
    },
    [loadWorkspaceForUser]
  );

  const logout = useCallback(async () => {
    await appwriteRepository.logout();
    migrationPromptedUserRef.current = null;
    reminderCheckedUserRef.current = null;
    setMigrationInspection(null);
    setMigrationOpen(false);
    setAuthUserId(null);
    authUserIdRef.current = null;
    setPasswordRecoveryMode(false);
    setPasswordRecoveryParams(null);
    setDbState(getEmptyDatabaseState());
    setWorkspaceError(null);
    setNotificationError(null);
    setNotificationLoading(false);
    const adminFlag = await fetchPublicHasAdminAccount();
    setHasAdminAccount(adminFlag);
  }, []);

  const resendVerificationEmail = useCallback(async (email: string) => {
    return appwriteRepository.resendVerificationEmail(email);
  }, []);

  const sendPasswordReset = useCallback(async (email: string) => {
    return appwriteRepository.sendPasswordReset(email);
  }, []);

  const updatePassword = useCallback(
    async (newPassword: string, oldPassword?: string) => {
      const res = passwordRecoveryParams
        ? await appwriteRepository.completePasswordRecovery(
            passwordRecoveryParams.userId,
            passwordRecoveryParams.secret,
            newPassword
          )
        : await appwriteRepository.updatePassword(newPassword, oldPassword);

      if (res.ok) {
        setPasswordRecoveryMode(false);
        setPasswordRecoveryParams(null);
      }
      return res;
    },
    [passwordRecoveryParams]
  );

  const registerCustomer = useCallback(
    async (input: RegisterCustomerInput) => {
      const result = await appwriteRepository.registerCustomer(input);
      if (result.user) {
        setAuthUserId(result.user.id);
        authUserIdRef.current = result.user.id;
        await loadWorkspaceForUser(result.user.id);
      }
      return result;
    },
    [loadWorkspaceForUser]
  );

  const registerTechnician = useCallback(
    async (input: RegisterTechnicianInput) => {
      const result = await appwriteRepository.registerTechnician(input);
      if (result.user) {
        setAuthUserId(result.user.id);
        authUserIdRef.current = result.user.id;
        await loadWorkspaceForUser(result.user.id);
      }
      return result;
    },
    [loadWorkspaceForUser]
  );

  const registerAdmin = useCallback(
    async (input: RegisterAdminInput) => {
      const result = await appwriteRepository.registerAdmin(input);
      if (result.user) {
        setAuthUserId(result.user.id);
        authUserIdRef.current = result.user.id;
        await loadWorkspaceForUser(result.user.id);
      }
      return result;
    },
    [loadWorkspaceForUser]
  );

  const updateProfile = useCallback(
    async (updates: {
      fullName: string;
      phone: string;
      area: string;
      addressLine?: string;
      bio?: string;
      hourlyRate?: number;
      cnicNumber?: string;
      cnicImage?: string | null;
      profilePicture?: string | null;
    }) => {
      if (!currentUser) return { error: 'No active session.' };
      const res = await appwriteRepository.updateUserProfile(currentUser.id, currentUser, updates);
      if (res.user) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const updateProfilePicture = useCallback(
    async (profilePicture: string | null) => {
      if (!currentUser) return { error: 'No active session.' };
      const res = await appwriteRepository.updateUserProfilePicture(currentUser.id, profilePicture);
      if (res.user) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const saveCustomerAddress = useCallback(
    async (payload: {
      id?: string;
      label: string;
      houseOrApartment: string;
      streetAndArea: string;
      city: string;
      instructions?: string;
      location?: GeoLocation;
      makePrimary?: boolean;
    }) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const res = await appwriteRepository.saveCustomerAddress(currentUser, payload);
      if (res.address) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const deleteCustomerAddress = useCallback(
    async (addressId: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const result = await appwriteRepository.deleteCustomerAddress(currentUser.id, addressId);
      if (!result.error) await refreshState();
      return result;
    },
    [currentUser, refreshState]
  );

  const submitVerificationRequest = useCallback(
    async (payload: { cnicNumber: string; cnicImage?: string | null; note?: string }) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician account required.' };
      }
      const res = await appwriteRepository.submitTechnicianVerificationRequest(currentUser, payload);
      if (res.technician) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const setTechnicianAvailability = useCallback(
    async (availability: AvailabilityStatus) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician account required.' };
      }
      const res = await appwriteRepository.updateTechnicianAvailability(currentUser, availability);
      if (res.technician) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const updateLocation = useCallback(
    async (location: GeoLocation) => {
      if (!currentUser) {
        return { error: 'No active session.' };
      }
      const res = await appwriteRepository.updateUserLocation(currentUser.id, location);
      if (res.user) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const createServiceRequest = useCallback(
    async (input: Omit<CreateServiceRequestInput, 'customerId'>) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }

      const category = HOME_SERVICE_CATEGORIES.find((c) => c.id === input.categoryId);
      const problem = category?.problems.find((p) => p.id === input.problemId);
      const technicians = dbState.users.filter((u): u is Technician => u.role === 'technician');

      let precomputedCandidates = undefined;
      let matchedBy: 'cpp_dsa_engine' | 'local_fallback' = 'local_fallback';

      if (problem && input.description.trim().length >= 10 && input.area.trim()) {
        const cppRes = await matchTechniciansViaCppEngine({
          categoryId: input.categoryId,
          problemName: problem.name,
          area: input.area.trim(),
          baseVisitFee: problem.baseVisitFee,
          technicians,
        });
        if (cppRes.engineSource === 'cpp_dsa_engine' && cppRes.candidates) {
          precomputedCandidates = cppRes.candidates;
          matchedBy = 'cpp_dsa_engine';
        }
      }

      const res = await appwriteRepository.createServiceRequest(
        {
          ...input,
          customerId: currentUser.id,
          precomputedCandidates,
          matchedBy,
        },
        dbState.users,
        dbState.requests
      );
      if (res.request) await refreshState();
      return res;
    },
    [currentUser, dbState.requests, dbState.users, refreshState]
  );

  const respondToEstimate = useCallback(
    async (requestId: string, decision: 'approved' | 'rejected', note?: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const req = dbState.requests.find((r) => r.id === requestId);
      if (!req) return { error: 'Service request not found.' };
      const res = await appwriteRepository.respondToEstimate(req, currentUser.id, decision, note);
      if (res.request) await refreshState();
      return res;
    },
    [currentUser, dbState.requests, refreshState]
  );

  const cancelServiceRequest = useCallback(
    async (requestId: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const req = dbState.requests.find((r) => r.id === requestId);
      if (!req) return { error: 'Service request not found.' };
      const res = await appwriteRepository.cancelServiceRequest(req, currentUser.id);
      if (res.request) await refreshState();
      return res;
    },
    [currentUser, dbState.requests, refreshState]
  );

  const submitServiceReview = useCallback(
    async (input: Omit<SubmitReviewInput, 'customerId'>) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const res = await appwriteRepository.submitServiceReview({
        ...input,
        customerId: currentUser.id,
      });
      if (res.ok) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const submitTechnicianRateOffer = useCallback(
    async (assignmentId: string, offeredRate: number, note?: string) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician session required.' };
      }
      const asn = dbState.assignments.find(
        (a) => a.id === assignmentId && a.technicianId === currentUser.id
      );
      if (!asn) return { error: 'Job offer record not found.' };
      const req = dbState.requests.find((r) => r.id === asn.requestId);
      if (!req) return { error: 'Associated service request not found.' };
      const res = await appwriteRepository.submitTechnicianRateOffer(
        asn,
        req,
        currentUser,
        offeredRate,
        note
      );
      if (res.assignment) await refreshState();
      return res;
    },
    [currentUser, dbState.assignments, dbState.requests, refreshState]
  );

  const counterOfferTechnicianRate = useCallback(
    async (requestId: string, assignmentId: string, counterRate: number, note?: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const req = dbState.requests.find((r) => r.id === requestId);
      const asn = dbState.assignments.find(
        (a) => a.id === assignmentId && a.requestId === requestId
      );
      if (!req || !asn) return { error: 'Service request or quotation not found.' };
      const res = await appwriteRepository.counterOfferTechnicianRate(
        req,
        asn,
        currentUser.id,
        counterRate,
        note
      );
      if (res.assignment) await refreshState();
      return res;
    },
    [currentUser, dbState.assignments, dbState.requests, refreshState]
  );

  const selectTechnicianOffer = useCallback(
    async (requestId: string, assignmentId: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const res = await appwriteRepository.selectTechnicianOffer(requestId, assignmentId);
      if (res.ok) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const respondToJobOffer = useCallback(
    async (assignmentId: string, decision: 'accepted' | 'rejected', rejectionReason?: string) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician session required.' };
      }
      const res = await appwriteRepository.respondToJobOffer(
        assignmentId,
        decision,
        rejectionReason
      );
      if (res.ok) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const submitJobEstimate = useCallback(
    async (input: Omit<SubmitEstimateInput, 'technicianId'>) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician session required.' };
      }
      const req = dbState.requests.find((r) => r.id === input.requestId);
      if (!req) return { error: 'Assigned job not found.' };
      const res = await appwriteRepository.submitJobEstimate(
        {
          ...input,
          technicianId: currentUser.id,
        },
        req
      );
      if (res.request) await refreshState();
      return res;
    },
    [currentUser, dbState.requests, refreshState]
  );

  const updateJobProgress = useCallback(
    async (requestId: string, nextStatus: 'travelling' | 'arrived' | 'in_progress' | 'completed') => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician session required.' };
      }
      const req = dbState.requests.find((r) => r.id === requestId);
      if (!req) return { error: 'Assigned job not found.' };
      const res = await appwriteRepository.updateJobProgress(req, currentUser, nextStatus);
      if (res.ok) await refreshState();
      return res;
    },
    [currentUser, dbState.requests, refreshState]
  );

  const performAdminTechnicianAction = useCallback(
    async (
      technicianId: string,
      actionType: 'verify_technician' | 'reject_technician' | 'suspend_technician' | 'reactivate_technician',
      reason?: string
    ) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { error: 'Administrator session required.' };
      }
      const res = await appwriteRepository.performAdminTechnicianAction(
        technicianId,
        actionType,
        reason
      );
      if (res.ok) await refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const undoLastAdminAction = useCallback(async () => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { error: 'Administrator session required.' };
    }
    const res = await appwriteRepository.undoLastAdminAction();
    if (res.targetName) await refreshState();
    return res;
  }, [currentUser, refreshState]);

  const markNotificationRead = useCallback(
    async (id: string) => {
      if (!currentUser) return;
      const result = await appwriteRepository.markNotificationRead(id, currentUser.id);
      if (result.error) {
        setNotificationError(result.error);
        return;
      }
      setNotificationError(null);
      await refreshState();
    },
    [currentUser, refreshState]
  );

  const markAllNotificationsRead = useCallback(async () => {
    if (!currentUser) return;
    const result = await appwriteRepository.markAllNotificationsRead(currentUser.id);
    if (result.error) {
      setNotificationError(result.error);
      return;
    }
    setNotificationError(null);
    await refreshState();
  }, [currentUser, refreshState]);

  const deleteNotification = useCallback(
    async (id: string) => {
      if (!currentUser) return;
      const result = await appwriteRepository.deleteNotification(id, currentUser.id);
      if (result.error) {
        setNotificationError(result.error);
        return;
      }
      setNotificationError(null);
      await refreshState();
    },
    [currentUser, refreshState]
  );

  const clearNotificationError = useCallback(() => setNotificationError(null), []);

  const emitApproachingAlert = useCallback(
    async (requestId: string, distanceMeters: number) => {
      const req = dbState.requests.find((r) => r.id === requestId);
      if (!req) return;
      await appwriteRepository.emitTechnicianApproachingNotification(req, distanceMeters);
    },
    [dbState.requests]
  );

  const reportBookingProblem = useCallback(
    async (requestId: string, reason: string) => {
      if (!currentUser) return { error: 'No active session.' };
      const req = dbState.requests.find((r) => r.id === requestId);
      if (!req) return { error: 'Service request not found.' };
      return appwriteRepository.reportBookingProblem(req, currentUser, reason);
    },
    [currentUser, dbState.requests]
  );

  const enablePushNotifications = useCallback(async () => {
    if (!currentUser) {
      return { ok: false, error: 'Please sign in first.' };
    }
    setPushPermissionBusy(true);
    try {
      const result = await requestAndRegisterPushDevice({
        userId: currentUser.id,
        role: currentUser.role,
      });
      setPushEnv(detectPushEnvironment());
      if (result.record) {
        setPushTokenRecord(result.record);
      }
      return { ok: result.ok, error: result.error };
    } finally {
      setPushPermissionBusy(false);
    }
  }, [currentUser]);

  const disablePushNotifications = useCallback(async () => {
    if (!currentUser) return;
    setPushPermissionBusy(true);
    try {
      await unregisterPushDevice(currentUser.id);
      setPushTokenRecord(null);
      setPushEnv(detectPushEnvironment());
    } finally {
      setPushPermissionBusy(false);
    }
  }, [currentUser]);

  return (
    <AuthContext.Provider
      value={{
        dbState,
        currentUser,
        hasAdminAccount,
        userNotifications,
        unreadCount,
        authLoading,
        workspaceLoading,
        workspaceError,
        notificationLoading,
        notificationError,
        clearNotificationError,
        appwriteConfigured: isAppwriteConfigured,
        passwordRecoveryMode,
        clearPasswordRecoveryMode,
        emailVerificationNotice,
        dismissEmailVerificationNotice,
        migrationInspection,
        migrationOpen,
        setMigrationOpen,
        refreshMigrationInspection,
        refreshState,
        loadMoreAdminDashboardData,
        deleteCustomerAddress,
        login,
        logout,
        resendVerificationEmail,
        sendPasswordReset,
        updatePassword,
        registerCustomer,
        registerTechnician,
        registerAdmin,
        updateProfile,
        updateProfilePicture,
        saveCustomerAddress,
        submitVerificationRequest,
        setTechnicianAvailability,
        updateLocation,
        createServiceRequest,
        respondToEstimate,
        cancelServiceRequest,
        submitServiceReview,
        submitTechnicianRateOffer,
        counterOfferTechnicianRate,
        selectTechnicianOffer,
        respondToJobOffer,
        submitJobEstimate,
        updateJobProgress,
        performAdminTechnicianAction,
        undoLastAdminAction,
        markNotificationRead,
        markAllNotificationsRead,
        deleteNotification,
        emitApproachingAlert,
        reportBookingProblem,
        pushEnv,
        pushTokenRecord,
        pushPermissionBusy,
        enablePushNotifications,
        disablePushNotifications,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
