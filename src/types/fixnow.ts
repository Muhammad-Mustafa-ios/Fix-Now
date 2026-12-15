export type UserRole = 'customer' | 'technician' | 'admin';

/**
 * Current version supports ONLY residential home repair and maintenance services.
 * Vehicle-related services are strictly excluded.
 */
export type ServiceCategoryId = 'electrical' | 'plumbing' | 'appliance' | 'carpentry';

export type AvailabilityStatus = 'online' | 'busy' | 'offline';

export type VerificationStatus = 'pending' | 'verified' | 'rejected' | 'suspended';

export type UrgencyLevel = 'normal' | 'urgent';

export type RequestStatus =
  | 'submitted'
  | 'searching'
  | 'assigned'
  | 'travelling'
  | 'arrived'
  | 'estimate_submitted'
  | 'estimate_approved'
  | 'in_progress'
  | 'completed'
  | 'cancelled';

export interface GeoLocation {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  updatedAt: string;
  source: 'gps' | 'map_pin';
  label?: string;
}

export interface MapsGroundingLink {
  title: string;
  uri: string;
}

export interface MapsGroundingInsight {
  summary: string;
  links: MapsGroundingLink[];
  resolvedArea?: string;
  updatedAt: string;
}

export interface User {
  id: string;
  role: UserRole;
  fullName: string;
  email: string;
  phone: string;
  password: string; // Stored locally in browser storage
  area: string;
  profilePicture?: string;
  location?: GeoLocation;
  createdAt: string;
}

export interface CustomerAddress {
  id: string;
  label: string;
  houseOrApartment: string;
  streetAndArea: string;
  city: string;
  instructions?: string;
  fullAddressLine: string;
  location?: GeoLocation;
  isDefault?: boolean;
  createdAt: string;
}

export interface Customer extends User {
  role: 'customer';
  addressLine?: string;
  savedAddresses?: CustomerAddress[];
}

export interface Technician extends User {
  role: 'technician';
  cnicNumber: string;
  cnicImage?: string;
  verificationSubmittedAt?: string;
  categories: ServiceCategoryId[];
  skills: string[];
  experienceYears: number;
  hourlyRate: number;
  availability: AvailabilityStatus;
  verificationStatus: VerificationStatus;
  reliabilityScore: number; // 0 to 100
  completedJobsCount: number;
  rating: number;
  reviewCount: number;
  bio: string;
}

export interface AdminUser extends User {
  role: 'admin';
  department: string;
}

export type AppUser = Customer | Technician | AdminUser;

export interface ServiceProblem {
  id: string;
  categoryId: ServiceCategoryId;
  name: string;
  shortDescription: string;
  typicalDuration: string;
  baseVisitFee: number;
  safetyNote: string;
  includedChecks: string[];
}

export interface ServiceCategory {
  id: ServiceCategoryId;
  name: string;
  tagline: string;
  description: string;
  problems: ServiceProblem[];
}

export interface StatusTimestamp {
  status: RequestStatus;
  timestamp: string;
  note?: string;
}

export interface ServiceEstimate {
  id: string;
  requestId: string;
  technicianId: string;
  labourCost: number;
  partsCost: number;
  additionalCharges: number;
  totalCost: number;
  notes: string;
  status: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
}

export interface RateNegotiationEntry {
  sender: 'technician' | 'customer';
  rate: number;
  note?: string;
  timestamp: string;
}

export interface JobAssignment {
  id: string;
  requestId: string;
  technicianId: string;
  technicianName: string;
  matchingScore: number;
  status: 'offered' | 'rate_offered' | 'accepted' | 'rejected' | 'completed';
  offeredRate?: number;
  offerNote?: string;
  customerCounterRate?: number;
  customerCounterNote?: string;
  negotiationStatus?: 'pending_customer' | 'customer_countered' | 'agreed';
  negotiationHistory?: RateNegotiationEntry[];
  assignedAt: string;
  respondedAt?: string;
  rejectionReason?: string;
}

export interface MatchingCandidate {
  technicianId: string;
  technicianName: string;
  area: string;
  hourlyRate: number;
  rating: number;
  skillScore: number;
  areaScore: number;
  reliabilityScore: number;
  priceScore: number;
  totalScore: number;
  distanceKm?: number;
}

export interface PreferredSchedule {
  mode: 'flexible' | 'scheduled' | 'urgent';
  date?: string;
  timeSlot?: string;
}

export interface ServiceRequest {
  id: string;
  customerId: string;
  customerName: string;
  categoryId: ServiceCategoryId;
  problemId: string;
  problemName: string;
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
  preferredTechnicianId?: string;
  status: RequestStatus;
  assignedTechnicianId?: string;
  assignedTechnicianName?: string;
  customerProposedRate?: number;
  agreedRate?: number;
  offeredTechnicianIds?: string[];
  rejectedTechnicianIds?: string[];
  matchingCandidates?: MatchingCandidate[];
  matchedBy?: 'cpp_dsa_engine' | 'local_fallback';
  estimate?: ServiceEstimate;
  review?: ServiceReview;
  statusHistory: StatusTimestamp[];
  createdAt: string;
  updatedAt: string;
}

export interface ServiceReview {
  id: string;
  requestId: string;
  customerId: string;
  customerName: string;
  customerProfilePicture?: string;
  technicianId: string;
  technicianName: string;
  categoryId: ServiceCategoryId;
  problemName: string;
  rating: number;
  comment: string;
  tags?: string[];
  createdAt: string;
}

export interface AppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning';
  read: boolean;
  createdAt: string;
}

export interface ServiceHistoryRecord {
  id: string;
  requestId: string;
  customerId: string;
  technicianId: string;
  technicianName: string;
  categoryId: ServiceCategoryId;
  problemName: string;
  area: string;
  finalCost: number;
  completedAt: string;
}

export interface AdminActionRecord {
  id: string;
  adminId: string;
  actionType: 'verify_technician' | 'reject_technician' | 'suspend_technician' | 'reactivate_technician';
  targetId: string;
  targetName: string;
  summary: string;
  reversible: boolean;
  previousState?: VerificationStatus;
  previousAvailability?: AvailabilityStatus;
  undone?: boolean;
  undoneAt?: string;
  createdAt: string;
}

export type OnboardingScreen = 'splash' | 'welcome' | 'role_select' | 'login' | 'register';

export type CustomerTab =
  | 'home'
  | 'services'
  | 'service_details'
  | 'booking_request'
  | 'booking_submitted'
  | 'technician_quotations'
  | 'quotation_details'
  | 'requests'
  | 'notifications'
  | 'profile';
export type TechnicianTab = 'dashboard' | 'offers' | 'active' | 'profile';
export type AdminTab = 'overview' | 'technicians' | 'requests' | 'actions';
