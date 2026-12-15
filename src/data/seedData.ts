import {
  AdminActionRecord,
  AppNotification,
  AppUser,
  Customer,
  JobAssignment,
  ServiceHistoryRecord,
  ServiceRequest,
  Technician,
  AdminUser,
} from '../types/fixnow';

/**
 * FixNow runs exclusively on real user-created records persisted locally in the browser.
 * No pre-populated demo accounts or fake service requests are seeded.
 */
export const SEED_CUSTOMERS: Customer[] = [];
export const SEED_TECHNICIANS: Technician[] = [];
export const SEED_ADMINS: AdminUser[] = [];
export const SEED_USERS: AppUser[] = [];
export const SEED_REQUESTS: ServiceRequest[] = [];
export const SEED_ASSIGNMENTS: JobAssignment[] = [];
export const SEED_HISTORY: ServiceHistoryRecord[] = [];
export const SEED_NOTIFICATIONS: AppNotification[] = [];
export const SEED_ADMIN_ACTIONS: AdminActionRecord[] = [];
