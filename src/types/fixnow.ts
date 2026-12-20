export type UserRole = 'customer' | 'technician' | 'admin';

/**
 * Current version supports ONLY residential home repair and maintenance services.
 * Vehicle-related services are strictly excluded.
 */
export type ServiceCategoryId = 'electrical' | 'plumbing' | 'appliance' | 'carpentry';

export type AvailabilityStatus = 'online' | 'busy' | 'offline';

export type AccountStatus = 'active' | 'suspended';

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
  speedKmh?: number;
  headingDeg?: number;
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
  area: string;
  profilePicture?: string;
  location?: GeoLocation;
  createdAt: string;
  accountStatus?: AccountStatus;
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

export interface AdminBookingSummary {
  id: string;
  categoryId: ServiceCategoryId;
  problemName: string;
  area: string;
  urgency: UrgencyLevel;
  status: RequestStatus;
  assignedTechnicianId?: string;
  assignedTechnicianName?: string;
  agreedRate?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AdminBookingDetails extends AdminBookingSummary {
  customerName: string;
  description: string;
  customerProposedRate?: number;
  estimate?: ServiceEstimate;
  statusHistory: StatusTimestamp[];
  assignments: JobAssignment[];
  matchingCandidates?: MatchingCandidate[];
  review?: ServiceReview;
  assignmentsLimited?: boolean;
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

export type NotificationCategory =
  | 'booking'
  | 'quotation'
  | 'tracking'
  | 'payment'
  | 'registration'
  | 'report'
  | 'reminder'
  | 'system';

export type NotificationEventType =
  | 'booking_submitted'
  | 'technician_accepted'
  | 'quotation_received'
  | 'technician_counter_offer'
  | 'booking_confirmed'
  | 'technician_travelling'
  | 'technician_approaching'
  | 'technician_arrived'
  | 'service_started'
  | 'service_completed'
  | 'booking_cancelled'
  | 'payment_charges_updated'
  | 'nearby_service_request'
  | 'new_booking_assignment'
  | 'customer_accepted_quotation'
  | 'customer_counter_offer'
  | 'customer_cancelled_booking'
  | 'appointment_reminder'
  | 'booking_status_changed'
  | 'verification_status_updated'
  | 'review_received'
  | 'admin_new_booking'
  | 'admin_new_technician'
  | 'admin_booking_cancelled'
  | 'admin_reported_problem'
  | 'conversation_message'
  | 'admin_system_event';

export type NotificationActionRoute =
  | 'booking_details'
  | 'track_technician'
  | 'technician_quotations'
  | 'offer_acceptance'
  | 'booking_confirmation'
  | 'tech_offers'
  | 'tech_active_job'
  | 'tech_navigate'
  | 'tech_profile'
  | 'admin_requests'
  | 'admin_technicians'
  | 'admin_actions';

export interface AppNotification {
  id: string;
  userId: string;
  targetRole?: UserRole;
  title: string;
  message: string;
  type: 'info' | 'success' | 'warning';
  category?: NotificationCategory;
  eventType?: NotificationEventType;
  requestId?: string;
  conversationId?: string;
  assignmentId?: string;
  actionRoute?: NotificationActionRoute;
  dedupeKey?: string;
  read: boolean;
  createdAt: string;
}

export type PushPlatform = 'web' | 'mobile_web';
export type PushPermissionStatus = 'default' | 'granted' | 'denied' | 'unsupported';

export interface PushDeviceTokenRecord {
  id: string;
  userId: string;
  role: UserRole;
  platform: PushPlatform;
  token: string;
  deviceLabel: string;
  enabled: boolean;
  updatedAt: string;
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
  actionType:
    | 'verify_technician'
    | 'reject_technician'
    | 'suspend_technician'
    | 'reactivate_technician'
    | 'cancel_booking'
    | 'reassign_booking';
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

export type TrackingStatus =
  | 'idle'
  | 'travelling'
  | 'arrived'
  | 'in_progress'
  | 'paused'
  | 'completed'
  | 'cancelled';

export interface LiveLocationNode {
  lat: number;
  lng: number;
  accuracy: number;
  speed: number | null;
  heading: number | null;
  updatedAt: number;
  userId?: string;
  role?: 'customer' | 'technician';
  sharingActive?: boolean;
}

export interface LiveLocationsBookingRecord {
  customer?: LiveLocationNode;
  technician?: LiveLocationNode;
}

export interface RouteSessionRecord {
  distanceRemaining: number;
  estimatedArrival: string;
  estimatedMinutes: number;
  routeUpdatedAt: number;
  trackingStatus: TrackingStatus;
  routeVersion: number;
  algorithm?: 'astar' | 'dijkstra';
  polylineCoords?: Array<{ lat: number; lng: number }>;
  graphStatus?: 'ready' | 'awaiting_osm_import' | 'no_valid_route' | 'error';
  note?: string;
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
  | 'offer_acceptance'
  | 'booking_confirmation'
  | 'track_technician'
  | 'requests'
  | 'notifications'
  | 'profile';
export type TechnicianTab =
  | 'dashboard'
  | 'offers'
  | 'active'
  | 'messages'
  | 'navigate'
  | 'notifications'
  | 'profile';
export type AdminTab = 'overview' | 'technicians' | 'requests' | 'notifications' | 'actions';

