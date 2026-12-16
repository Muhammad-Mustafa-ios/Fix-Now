import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { matchTechniciansViaCppEngine } from '../services/dsaClient';
import { subscribeUserNotifications } from '../services/firebaseRealtime';
import {
  detectPushEnvironment,
  getSavedDevicePushRecord,
  PushEnvironmentInfo,
  requestAndRegisterPushDevice,
  unregisterPushDevice,
} from '../services/pushNotifications';
import {
  CreateServiceRequestInput,
  FixNowDatabaseState,
  REALTIME_CHANNEL_NAME,
  RegisterAdminInput,
  RegisterCustomerInput,
  RegisterTechnicianInput,
  STORAGE_KEY,
  SubmitEstimateInput,
  SubmitReviewInput,
  storageRepository,
} from '../services/storageRepository';
import {
  AdminActionRecord,
  AppNotification,
  AppUser,
  AvailabilityStatus,
  Customer,
  CustomerAddress,
  GeoLocation,
  JobAssignment,
  PushDeviceTokenRecord,
  ServiceRequest,
  ServiceReview,
  Technician,
  UserRole,
} from '../types/fixnow';

interface AuthContextValue {
  dbState: FixNowDatabaseState;
  currentUser: AppUser | null;
  hasAdminAccount: boolean;
  userNotifications: AppNotification[];
  unreadCount: number;
  refreshState: () => void;
  login: (email: string, password: string, expectedRole?: UserRole) => { user?: AppUser; error?: string };
  logout: () => void;
  registerCustomer: (input: RegisterCustomerInput) => { user?: AppUser; error?: string };
  registerTechnician: (input: RegisterTechnicianInput) => { user?: AppUser; error?: string };
  registerAdmin: (input: RegisterAdminInput) => { user?: AppUser; error?: string };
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
  }) => { user?: AppUser; error?: string };
  updateProfilePicture: (profilePicture: string | null) => { user?: AppUser; error?: string };
  saveCustomerAddress: (payload: {
    id?: string;
    label: string;
    houseOrApartment: string;
    streetAndArea: string;
    city: string;
    instructions?: string;
    location?: GeoLocation;
    makePrimary?: boolean;
  }) => { customer?: Customer; address?: CustomerAddress; error?: string };
  submitVerificationRequest: (payload: {
    cnicNumber: string;
    cnicImage?: string | null;
    note?: string;
  }) => { technician?: Technician; error?: string };
  setTechnicianAvailability: (availability: AvailabilityStatus) => { technician?: Technician; error?: string };
  updateLocation: (location: GeoLocation) => { user?: AppUser; error?: string };
  createServiceRequest: (
    input: Omit<CreateServiceRequestInput, 'customerId'>
  ) => Promise<{ request?: ServiceRequest; error?: string }>;
  respondToEstimate: (
    requestId: string,
    decision: 'approved' | 'rejected',
    note?: string
  ) => { request?: ServiceRequest; error?: string };
  cancelServiceRequest: (requestId: string) => { request?: ServiceRequest; error?: string };
  submitServiceReview: (
    input: Omit<SubmitReviewInput, 'customerId'>
  ) => { review?: ServiceReview; request?: ServiceRequest; technician?: Technician; error?: string };
  submitTechnicianRateOffer: (
    assignmentId: string,
    offeredRate: number,
    note?: string
  ) => { assignment?: JobAssignment; request?: ServiceRequest; error?: string };
  counterOfferTechnicianRate: (
    requestId: string,
    assignmentId: string,
    counterRate: number,
    note?: string
  ) => { assignment?: JobAssignment; request?: ServiceRequest; error?: string };
  selectTechnicianOffer: (
    requestId: string,
    assignmentId: string
  ) => { assignment?: JobAssignment; request?: ServiceRequest; error?: string };
  respondToJobOffer: (
    assignmentId: string,
    decision: 'accepted' | 'rejected',
    rejectionReason?: string
  ) => { assignment?: JobAssignment; request?: ServiceRequest; error?: string };
  submitJobEstimate: (
    input: Omit<SubmitEstimateInput, 'technicianId'>
  ) => { request?: ServiceRequest; error?: string };
  updateJobProgress: (
    requestId: string,
    nextStatus: 'travelling' | 'arrived' | 'in_progress' | 'completed'
  ) => { request?: ServiceRequest; error?: string };
  performAdminTechnicianAction: (
    technicianId: string,
    actionType: 'verify_technician' | 'reject_technician' | 'suspend_technician' | 'reactivate_technician',
    reason?: string
  ) => { technician?: Technician; action?: AdminActionRecord; error?: string };
  undoLastAdminAction: () => {
    undoneAction?: AdminActionRecord;
    technician?: Technician;
    error?: string;
  };
  markNotificationRead: (id: string) => void;
  markAllNotificationsRead: () => void;
  deleteNotification: (id: string) => void;
  emitApproachingAlert: (requestId: string, distanceMeters: number) => void;
  checkAppointmentReminders: () => void;
  reportBookingProblem: (requestId: string, reason: string) => { ok?: boolean; error?: string };
  pushEnv: PushEnvironmentInfo;
  pushTokenRecord: PushDeviceTokenRecord | null;
  pushPermissionBusy: boolean;
  enablePushNotifications: () => Promise<{ ok: boolean; error?: string }>;
  disablePushNotifications: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [dbState, setDbState] = useState<FixNowDatabaseState>(() => storageRepository.getSnapshot());
  const [pushEnv, setPushEnv] = useState<PushEnvironmentInfo>(() => detectPushEnvironment());
  const [pushTokenRecord, setPushTokenRecord] = useState<PushDeviceTokenRecord | null>(null);
  const [pushPermissionBusy, setPushPermissionBusy] = useState(false);

  const refreshState = useCallback(() => {
    setDbState(storageRepository.getSnapshot());
  }, []);

  // Real-time synchronization across browser tabs/windows
  useEffect(() => {
    const handleStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY || event.key === null) {
        refreshState();
      }
    };

    window.addEventListener('storage', handleStorage);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(REALTIME_CHANNEL_NAME);
        channel.onmessage = () => {
          refreshState();
        };
      }
    } catch {
      // Ignore if BroadcastChannel is unavailable
    }

    return () => {
      window.removeEventListener('storage', handleStorage);
      if (channel) {
        channel.close();
      }
    };
  }, [refreshState]);

  const currentUser = dbState.activeUserId
    ? dbState.users.find((u) => u.id === dbState.activeUserId) ?? null
    : null;

  const hasAdminAccount = dbState.users.some((u) => u.role === 'admin');

  // Strict role- and user-isolated notification filtering
  const userNotifications = currentUser
    ? dbState.notifications.filter(
        (n) =>
          n.userId === currentUser.id &&
          (!n.targetRole || n.targetRole === currentUser.role)
      )
    : [];

  const unreadCount = userNotifications.filter((n) => !n.read).length;

  // Real-time RTDB / server notification subscription + push token hydration + technician reminders
  useEffect(() => {
    if (!currentUser) {
      setPushTokenRecord(null);
      setPushEnv(detectPushEnvironment());
      return;
    }

    setPushEnv(detectPushEnvironment());
    setPushTokenRecord(getSavedDevicePushRecord(currentUser.id));

    if (currentUser.role === 'technician') {
      const reminders = storageRepository.checkAndEmitAppointmentReminders(currentUser.id);
      if (reminders.length > 0) {
        refreshState();
      }
    }

    const unsubscribe = subscribeUserNotifications({
      userId: currentUser.id,
      onUpdate: (items) => {
        const merged = storageRepository.mergeExternalNotifications(currentUser.id, items);
        if (merged) {
          refreshState();
        }
      },
    });

    return () => {
      unsubscribe();
    };
  }, [currentUser?.id, currentUser?.role, refreshState]);

  const login = useCallback(
    (email: string, password: string, expectedRole?: UserRole) => {
      const result = storageRepository.login(email, password, expectedRole);
      if (result.user) {
        refreshState();
      }
      return result;
    },
    [refreshState]
  );

  const logout = useCallback(() => {
    storageRepository.logout();
    refreshState();
  }, [refreshState]);

  const registerCustomer = useCallback(
    (input: RegisterCustomerInput) => {
      const result = storageRepository.registerCustomer(input);
      if (result.user) refreshState();
      return result;
    },
    [refreshState]
  );

  const registerTechnician = useCallback(
    (input: RegisterTechnicianInput) => {
      const result = storageRepository.registerTechnician(input);
      if (result.user) refreshState();
      return result;
    },
    [refreshState]
  );

  const registerAdmin = useCallback(
    (input: RegisterAdminInput) => {
      const result = storageRepository.registerAdmin(input);
      if (result.user) refreshState();
      return result;
    },
    [refreshState]
  );

  const updateProfile = useCallback(
    (updates: {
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
      const res = storageRepository.updateUserProfile(currentUser.id, updates);
      if (res.user) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const updateProfilePicture = useCallback(
    (profilePicture: string | null) => {
      if (!currentUser) return { error: 'No active session.' };
      const res = storageRepository.updateUserProfilePicture(currentUser.id, profilePicture);
      if (res.user) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const saveCustomerAddress = useCallback(
    (payload: {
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
      const res = storageRepository.saveCustomerAddress(currentUser.id, payload);
      if (res.customer) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const submitVerificationRequest = useCallback(
    (payload: { cnicNumber: string; cnicImage?: string | null; note?: string }) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician account required.' };
      }
      const res = storageRepository.submitTechnicianVerificationRequest(currentUser.id, payload);
      if (res.technician) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const setTechnicianAvailability = useCallback(
    (availability: AvailabilityStatus) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician account required.' };
      }
      const res = storageRepository.updateTechnicianAvailability(currentUser.id, availability);
      if (res.technician) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const updateLocation = useCallback(
    (location: GeoLocation) => {
      if (!currentUser) {
        return { error: 'No active session.' };
      }
      const res = storageRepository.updateUserLocation(currentUser.id, location);
      if (res.user) refreshState();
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

      const res = storageRepository.createServiceRequest({
        ...input,
        customerId: currentUser.id,
        precomputedCandidates,
        matchedBy,
      });
      if (res.request) refreshState();
      return res;
    },
    [currentUser, dbState.users, refreshState]
  );

  const respondToEstimate = useCallback(
    (requestId: string, decision: 'approved' | 'rejected', note?: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const res = storageRepository.respondToEstimate(requestId, currentUser.id, decision, note);
      if (res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const cancelServiceRequest = useCallback(
    (requestId: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const res = storageRepository.cancelServiceRequest(requestId, currentUser.id);
      if (res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const submitServiceReview = useCallback(
    (input: Omit<SubmitReviewInput, 'customerId'>) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const res = storageRepository.submitServiceReview({
        ...input,
        customerId: currentUser.id,
      });
      if (res.review || res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const submitTechnicianRateOffer = useCallback(
    (assignmentId: string, offeredRate: number, note?: string) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician session required.' };
      }
      const res = storageRepository.submitTechnicianRateOffer(
        assignmentId,
        currentUser.id,
        offeredRate,
        note
      );
      if (res.assignment || res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const counterOfferTechnicianRate = useCallback(
    (requestId: string, assignmentId: string, counterRate: number, note?: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const res = storageRepository.counterOfferTechnicianRate(
        requestId,
        currentUser.id,
        assignmentId,
        counterRate,
        note
      );
      if (res.assignment || res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const selectTechnicianOffer = useCallback(
    (requestId: string, assignmentId: string) => {
      if (!currentUser || currentUser.role !== 'customer') {
        return { error: 'Customer session required.' };
      }
      const res = storageRepository.selectTechnicianOffer(
        requestId,
        currentUser.id,
        assignmentId
      );
      if (res.assignment || res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const respondToJobOffer = useCallback(
    (assignmentId: string, decision: 'accepted' | 'rejected', rejectionReason?: string) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician session required.' };
      }
      const res = storageRepository.respondToJobOffer(
        assignmentId,
        currentUser.id,
        decision,
        rejectionReason
      );
      if (res.assignment || res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const submitJobEstimate = useCallback(
    (input: Omit<SubmitEstimateInput, 'technicianId'>) => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician session required.' };
      }
      const res = storageRepository.submitJobEstimate({
        ...input,
        technicianId: currentUser.id,
      });
      if (res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const updateJobProgress = useCallback(
    (requestId: string, nextStatus: 'travelling' | 'arrived' | 'in_progress' | 'completed') => {
      if (!currentUser || currentUser.role !== 'technician') {
        return { error: 'Technician session required.' };
      }
      const res = storageRepository.updateJobProgress(requestId, currentUser.id, nextStatus);
      if (res.request) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const performAdminTechnicianAction = useCallback(
    (
      technicianId: string,
      actionType: 'verify_technician' | 'reject_technician' | 'suspend_technician' | 'reactivate_technician',
      reason?: string
    ) => {
      if (!currentUser || currentUser.role !== 'admin') {
        return { error: 'Administrator session required.' };
      }
      const res = storageRepository.performAdminTechnicianAction(
        currentUser.id,
        technicianId,
        actionType,
        reason
      );
      if (res.technician || res.action) refreshState();
      return res;
    },
    [currentUser, refreshState]
  );

  const undoLastAdminAction = useCallback(() => {
    if (!currentUser || currentUser.role !== 'admin') {
      return { error: 'Administrator session required.' };
    }
    const res = storageRepository.undoLastAdminAction(currentUser.id);
    if (res.undoneAction) refreshState();
    return res;
  }, [currentUser, refreshState]);

  const markNotificationRead = useCallback(
    (id: string) => {
      storageRepository.markNotificationRead(id, currentUser?.id);
      refreshState();
    },
    [currentUser?.id, refreshState]
  );

  const markAllNotificationsRead = useCallback(() => {
    if (!currentUser) return;
    storageRepository.markAllNotificationsRead(currentUser.id);
    refreshState();
  }, [currentUser, refreshState]);

  const deleteNotification = useCallback(
    (id: string) => {
      if (!currentUser) return;
      storageRepository.deleteNotification(id, currentUser.id);
      refreshState();
    },
    [currentUser, refreshState]
  );

  const emitApproachingAlert = useCallback(
    (requestId: string, distanceMeters: number) => {
      const emitted = storageRepository.emitTechnicianApproachingNotification(
        requestId,
        distanceMeters
      );
      if (emitted) refreshState();
    },
    [refreshState]
  );

  const checkAppointmentReminders = useCallback(() => {
    if (!currentUser || currentUser.role !== 'technician') return;
    const emitted = storageRepository.checkAndEmitAppointmentReminders(currentUser.id);
    if (emitted.length > 0) refreshState();
  }, [currentUser, refreshState]);

  const reportBookingProblem = useCallback(
    (requestId: string, reason: string) => {
      if (!currentUser) return { error: 'No active session.' };
      const res = storageRepository.reportBookingProblem(requestId, currentUser.id, reason);
      if (res.ok) refreshState();
      return res;
    },
    [currentUser, refreshState]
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
        refreshState,
        login,
        logout,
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
        checkAppointmentReminders,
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
