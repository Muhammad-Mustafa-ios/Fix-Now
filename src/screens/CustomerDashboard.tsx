import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  Database,
  Droplets,
  Hammer,
  Home,
  LocateFixed,
  LogOut,
  MapPin,
  Plus,
  Search,
  ShieldCheck,
  Snowflake,
  Star,
  User,
  X,
  Zap,
} from 'lucide-react';
import { BrandMark, FIXNOW_TAGLINE } from '../components/BrandMark';
import { CategoryIllustration } from '../components/CategoryIllustration';
import { CreateRequestModal } from '../components/CreateRequestModal';
import { HeroBannerVisual } from '../components/HeroBannerVisual';
import { PasswordUpdateCard } from '../components/PasswordUpdateCard';
import { ProfilePictureUploader } from '../components/ProfilePictureUploader';
import { RequestTrackerModal } from '../components/RequestTrackerModal';
import { ReviewListItem, StarRatingDisplay } from '../components/TechnicianReviewCard';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { formatPKR, HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { useGeolocation } from '../hooks/useGeolocation';
import { reverseGeocodeAddress } from '../services/mapsGroundingClient';
import { AllServicesScreen } from './AllServicesScreen';
import { BookingConfirmationScreen } from './BookingConfirmationScreen';
import { BookingRequestScreen } from './BookingRequestScreen';
import { BookingRequestSubmittedScreen } from './BookingRequestSubmittedScreen';
import { CustomerNotificationsScreen } from './CustomerNotificationsScreen';
import { OfferAcceptanceScreen } from './OfferAcceptanceScreen';
import { QuotationDetailsScreen } from './QuotationDetailsScreen';
import { ServiceDetailsScreen } from './ServiceDetailsScreen';
import {
  SelectedQuotationTarget,
  TechnicianQuotationsScreen,
} from './TechnicianQuotationsScreen';
import { TrackTechnicianScreen } from './TrackTechnicianScreen';
import {
  AppNotification,
  Customer,
  CustomerTab,
  RequestStatus,
  ServiceCategoryId,
  Technician,
} from '../types/fixnow';
import { calculateHaversineKm, formatDistanceKm } from '../utils/geo';

const CATEGORY_SHORT_LABELS: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Work',
  plumbing: 'Plumbing',
  appliance: 'Home Appliances',
  carpentry: 'Carpentry',
};

const CATEGORY_CARD_TAGS: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical',
  plumbing: 'Plumbing',
  appliance: 'Appliances',
  carpentry: 'Carpentry',
};

const LIFECYCLE_LABELS: Record<RequestStatus, string> = {
  submitted: 'Request Submitted',
  searching: 'Awaiting Rate Offers',
  assigned: 'Technician Assigned',
  travelling: 'Technician Travelling',
  arrived: 'Technician Arrived',
  estimate_submitted: 'Estimate Submitted',
  estimate_approved: 'Estimate Approved',
  in_progress: 'Work In Progress',
  completed: 'Service Completed',
  cancelled: 'Cancelled',
};

const PRIMARY_HOME_CATEGORIES: {
  id: ServiceCategoryId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'electrical', label: 'Electrical Work', icon: Zap },
  { id: 'plumbing', label: 'Plumbing', icon: Droplets },
  { id: 'carpentry', label: 'Carpentry', icon: Hammer },
  { id: 'appliance', label: 'Home Appliances', icon: Snowflake },
];

const SUBMITTED_BOOKING_STORAGE_KEY = 'fixnow_submitted_booking_v1';
const QUOTATIONS_BOOKING_STORAGE_KEY = 'fixnow_quotations_booking_v1';
const QUOTATION_DETAILS_STORAGE_KEY = 'fixnow_quotation_details_v1';
const BOOKING_CONFIRMATION_STORAGE_KEY = 'fixnow_booking_confirmation_v1';
const TRACK_BOOKING_STORAGE_KEY = 'fixnow_track_booking_v1';

function readInitialFlowState(customerId: string): {
  tab: CustomerTab;
  submittedRequestId: string | null;
  confirmedRequestId: string | null;
  confirmedQuotationId: string | null;
  trackBookingId: string | null;
  quotationsBookingId: string | null;
  selectedQuotationTarget: SelectedQuotationTarget | null;
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const trackParam = params.get('trackBooking')?.trim();
    if (trackParam) {
      return {
        tab: 'track_technician',
        submittedRequestId: null,
        confirmedRequestId: null,
        confirmedQuotationId: null,
        trackBookingId: trackParam,
        quotationsBookingId: null,
        selectedQuotationTarget: null,
      };
    }
    const confirmedParam = params.get('confirmedRequest')?.trim();
    const quotationIdParam = params.get('quotationId')?.trim();
    if (confirmedParam) {
      return {
        tab: 'booking_confirmation',
        submittedRequestId: null,
        confirmedRequestId: confirmedParam,
        confirmedQuotationId: quotationIdParam || null,
        trackBookingId: null,
        quotationsBookingId: null,
        selectedQuotationTarget: null,
      };
    }
    const quoteParam = params.get('quotationsRequest')?.trim();
    const techIdParam = params.get('technicianId')?.trim();
    const flowParam = params.get('flow')?.trim();
    if (quoteParam && quotationIdParam) {
      return {
        tab: flowParam === 'accept' ? 'offer_acceptance' : 'quotation_details',
        submittedRequestId: null,
        confirmedRequestId: null,
        confirmedQuotationId: null,
        trackBookingId: null,
        quotationsBookingId: quoteParam,
        selectedQuotationTarget: {
          bookingId: quoteParam,
          quotationId: quotationIdParam,
          technicianId: techIdParam || '',
        },
      };
    }
    if (quoteParam) {
      return {
        tab: 'technician_quotations',
        submittedRequestId: null,
        confirmedRequestId: null,
        confirmedQuotationId: null,
        trackBookingId: null,
        quotationsBookingId: quoteParam,
        selectedQuotationTarget: null,
      };
    }
    const subParam = params.get('submittedRequest')?.trim();
    if (subParam) {
      return {
        tab: 'booking_submitted',
        submittedRequestId: subParam,
        confirmedRequestId: null,
        confirmedQuotationId: null,
        trackBookingId: null,
        quotationsBookingId: null,
        selectedQuotationTarget: null,
      };
    }
    const rawConfirmed = window.sessionStorage.getItem(BOOKING_CONFIRMATION_STORAGE_KEY);
    if (rawConfirmed) {
      const parsed = JSON.parse(rawConfirmed) as {
        customerId?: string;
        requestId?: string;
        quotationId?: string | null;
      };
      if (parsed.customerId === customerId && parsed.requestId) {
        return {
          tab: 'booking_confirmation',
          submittedRequestId: null,
          confirmedRequestId: parsed.requestId,
          confirmedQuotationId: parsed.quotationId ?? null,
          trackBookingId: null,
          quotationsBookingId: null,
          selectedQuotationTarget: null,
        };
      }
    }
    const rawDetail = window.sessionStorage.getItem(QUOTATION_DETAILS_STORAGE_KEY);
    if (rawDetail) {
      const parsed = JSON.parse(rawDetail) as {
        customerId?: string;
        bookingId?: string;
        quotationId?: string;
        technicianId?: string;
        flow?: string;
      };
      if (parsed.customerId === customerId && parsed.bookingId && parsed.quotationId) {
        return {
          tab: parsed.flow === 'accept' ? 'offer_acceptance' : 'quotation_details',
          submittedRequestId: null,
          confirmedRequestId: null,
          confirmedQuotationId: null,
          trackBookingId: null,
          quotationsBookingId: parsed.bookingId,
          selectedQuotationTarget: {
            bookingId: parsed.bookingId,
            quotationId: parsed.quotationId,
            technicianId: parsed.technicianId || '',
          },
        };
      }
    }
    const rawQuote = window.sessionStorage.getItem(QUOTATIONS_BOOKING_STORAGE_KEY);
    if (rawQuote) {
      const parsed = JSON.parse(rawQuote) as { customerId?: string; requestId?: string };
      if (parsed.customerId === customerId && parsed.requestId) {
        return {
          tab: 'technician_quotations',
          submittedRequestId: null,
          confirmedRequestId: null,
          confirmedQuotationId: null,
          trackBookingId: null,
          quotationsBookingId: parsed.requestId,
          selectedQuotationTarget: null,
        };
      }
    }
    const rawSub = window.sessionStorage.getItem(SUBMITTED_BOOKING_STORAGE_KEY);
    if (rawSub) {
      const parsed = JSON.parse(rawSub) as { customerId?: string; requestId?: string };
      if (parsed.customerId === customerId && parsed.requestId) {
        return {
          tab: 'booking_submitted',
          submittedRequestId: parsed.requestId,
          confirmedRequestId: null,
          confirmedQuotationId: null,
          trackBookingId: null,
          quotationsBookingId: null,
          selectedQuotationTarget: null,
        };
      }
    }
  } catch {
    // Ignore storage / URL parsing failures
  }
  return {
    tab: 'home',
    submittedRequestId: null,
    confirmedRequestId: null,
    confirmedQuotationId: null,
    trackBookingId: null,
    quotationsBookingId: null,
    selectedQuotationTarget: null,
  };
}

export const CustomerDashboard: React.FC = () => {
  const {
    currentUser,
    dbState,
    userNotifications,
    unreadCount,
    notificationLoading,
    notificationError,
    clearNotificationError,
    migrationInspection,
    setMigrationOpen,
    logout,
    updateProfile,
    updateProfilePicture,
    updateLocation,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  } = useAuth();
  const customer = currentUser as Customer;

  const geo = useGeolocation({
    onLocationUpdate: (loc) => {
      void updateLocation(loc);
    },
  });

  const initialFlow = useMemo(
    () => readInitialFlowState(customer.id),
    [customer.id]
  );

  const [activeTab, setActiveTabState] = useState<CustomerTab>(initialFlow.tab);
  const [submittedRequestId, setSubmittedRequestId] = useState<string | null>(
    initialFlow.submittedRequestId
  );
  const [confirmedRequestId, setConfirmedRequestId] = useState<string | null>(
    initialFlow.confirmedRequestId
  );
  const [confirmedQuotationId, setConfirmedQuotationId] = useState<string | null>(
    initialFlow.confirmedQuotationId
  );
  const [trackBookingId, setTrackBookingId] = useState<string | null>(
    initialFlow.trackBookingId
  );
  const [trackReturnTab, setTrackReturnTab] = useState<'requests' | 'booking_confirmation' | 'home'>('requests');
  const [quotationsBookingId, setQuotationsBookingId] = useState<string | null>(
    initialFlow.quotationsBookingId
  );
  const [quotationsReturnTab, setQuotationsReturnTab] = useState<
    'home' | 'requests' | 'booking_submitted'
  >('requests');
  const [selectedQuotationTarget, setSelectedQuotationTarget] =
    useState<SelectedQuotationTarget | null>(initialFlow.selectedQuotationTarget);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | ServiceCategoryId>('all');
  const [requestViewFilter, setRequestViewFilter] = useState<'active' | 'history'>('active');
  const [bannerImgFailed, setBannerImgFailed] = useState(false);

  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(null);
  const [detailsReturnTab, setDetailsReturnTab] = useState<'home' | 'services'>('services');
  const [bookingReturnTab, setBookingReturnTab] = useState<
    'home' | 'services' | 'service_details' | 'requests'
  >('service_details');
  const [selectedTechnician, setSelectedTechnician] = useState<Technician | null>(null);

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [createPresetCategory, setCreatePresetCategory] = useState<ServiceCategoryId>('electrical');
  const [createPresetProblemId, setCreatePresetProblemId] = useState<string | undefined>(undefined);
  const [createPresetPreferredTechId, setCreatePresetPreferredTechId] = useState<string | undefined>(
    undefined
  );
  const [trackedRequestId, setTrackedRequestId] = useState<string | null>(null);

  const clearPersistedSubmission = () => {
    try {
      window.sessionStorage.removeItem(SUBMITTED_BOOKING_STORAGE_KEY);
      const url = new URL(window.location.href);
      if (url.searchParams.has('submittedRequest')) {
        url.searchParams.delete('submittedRequest');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore
    }
  };

  const clearPersistedConfirmation = () => {
    try {
      window.sessionStorage.removeItem(BOOKING_CONFIRMATION_STORAGE_KEY);
      const url = new URL(window.location.href);
      if (url.searchParams.has('confirmedRequest')) {
        url.searchParams.delete('confirmedRequest');
        if (!url.searchParams.has('quotationsRequest')) {
          url.searchParams.delete('quotationId');
        }
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore
    }
  };

  const clearPersistedQuotations = () => {
    try {
      window.sessionStorage.removeItem(QUOTATIONS_BOOKING_STORAGE_KEY);
      window.sessionStorage.removeItem(QUOTATION_DETAILS_STORAGE_KEY);
      const url = new URL(window.location.href);
      let changed = false;
      if (url.searchParams.has('quotationsRequest')) {
        url.searchParams.delete('quotationsRequest');
        changed = true;
      }
      if (url.searchParams.has('quotationId') && !url.searchParams.has('confirmedRequest')) {
        url.searchParams.delete('quotationId');
        changed = true;
      }
      if (url.searchParams.has('technicianId')) {
        url.searchParams.delete('technicianId');
        changed = true;
      }
      if (url.searchParams.has('flow')) {
        url.searchParams.delete('flow');
        changed = true;
      }
      if (changed) {
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore
    }
  };

  const clearPersistedTrack = () => {
    try {
      window.sessionStorage.removeItem(TRACK_BOOKING_STORAGE_KEY);
      const url = new URL(window.location.href);
      if (url.searchParams.has('trackBooking')) {
        url.searchParams.delete('trackBooking');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      }
    } catch {
      // Ignore
    }
  };

  const setActiveTab = (nextTab: CustomerTab) => {
    if (nextTab !== 'booking_submitted') {
      clearPersistedSubmission();
    }
    if (nextTab !== 'booking_confirmation') {
      clearPersistedConfirmation();
    }
    if (nextTab !== 'track_technician') {
      clearPersistedTrack();
    }
    if (
      nextTab !== 'technician_quotations' &&
      nextTab !== 'quotation_details' &&
      nextTab !== 'offer_acceptance'
    ) {
      clearPersistedQuotations();
    }
    setActiveTabState(nextTab);
  };

  const openTrackTechnicianScreen = (
    requestId: string,
    returnTo: 'requests' | 'booking_confirmation' | 'home' = 'requests'
  ) => {
    clearPersistedSubmission();
    clearPersistedConfirmation();
    clearPersistedQuotations();
    setTrackBookingId(requestId);
    setTrackReturnTab(returnTo);
    try {
      window.sessionStorage.setItem(
        TRACK_BOOKING_STORAGE_KEY,
        JSON.stringify({ customerId: customer.id, requestId })
      );
      const url = new URL(window.location.href);
      url.searchParams.set('trackBooking', requestId);
      url.searchParams.delete('confirmedRequest');
      url.searchParams.delete('quotationsRequest');
      url.searchParams.delete('quotationId');
      url.searchParams.delete('technicianId');
      url.searchParams.delete('flow');
      url.searchParams.delete('submittedRequest');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore
    }
    setActiveTabState('track_technician');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openBookingSubmittedScreen = (requestId: string) => {
    clearPersistedQuotations();
    clearPersistedConfirmation();
    setSubmittedRequestId(requestId);
    try {
      window.sessionStorage.setItem(
        SUBMITTED_BOOKING_STORAGE_KEY,
        JSON.stringify({ customerId: customer.id, requestId })
      );
      const url = new URL(window.location.href);
      url.searchParams.set('submittedRequest', requestId);
      url.searchParams.delete('confirmedRequest');
      url.searchParams.delete('quotationsRequest');
      url.searchParams.delete('quotationId');
      url.searchParams.delete('technicianId');
      url.searchParams.delete('flow');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore
    }
    setActiveTabState('booking_submitted');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openTechnicianQuotationsScreen = (
    requestId: string,
    returnTo: 'home' | 'requests' | 'booking_submitted' = 'requests'
  ) => {
    clearPersistedSubmission();
    clearPersistedConfirmation();
    setQuotationsBookingId(requestId);
    setQuotationsReturnTab(returnTo);
    try {
      window.sessionStorage.removeItem(QUOTATION_DETAILS_STORAGE_KEY);
      window.sessionStorage.setItem(
        QUOTATIONS_BOOKING_STORAGE_KEY,
        JSON.stringify({ customerId: customer.id, requestId })
      );
      const url = new URL(window.location.href);
      url.searchParams.set('quotationsRequest', requestId);
      url.searchParams.delete('quotationId');
      url.searchParams.delete('technicianId');
      url.searchParams.delete('flow');
      url.searchParams.delete('submittedRequest');
      url.searchParams.delete('confirmedRequest');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore
    }
    setActiveTabState('technician_quotations');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openQuotationDetailsScreen = (target: SelectedQuotationTarget) => {
    clearPersistedSubmission();
    clearPersistedConfirmation();
    setSelectedQuotationTarget(target);
    try {
      window.sessionStorage.setItem(
        QUOTATION_DETAILS_STORAGE_KEY,
        JSON.stringify({ customerId: customer.id, ...target, flow: 'details' })
      );
      const url = new URL(window.location.href);
      url.searchParams.set('quotationsRequest', target.bookingId);
      url.searchParams.set('quotationId', target.quotationId);
      if (target.technicianId) {
        url.searchParams.set('technicianId', target.technicianId);
      }
      url.searchParams.delete('flow');
      url.searchParams.delete('submittedRequest');
      url.searchParams.delete('confirmedRequest');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore
    }
    setActiveTabState('quotation_details');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openOfferAcceptanceScreen = (target: SelectedQuotationTarget) => {
    clearPersistedSubmission();
    clearPersistedConfirmation();
    setSelectedQuotationTarget(target);
    try {
      window.sessionStorage.setItem(
        QUOTATION_DETAILS_STORAGE_KEY,
        JSON.stringify({ customerId: customer.id, ...target, flow: 'accept' })
      );
      const url = new URL(window.location.href);
      url.searchParams.set('quotationsRequest', target.bookingId);
      url.searchParams.set('quotationId', target.quotationId);
      if (target.technicianId) {
        url.searchParams.set('technicianId', target.technicianId);
      }
      url.searchParams.set('flow', 'accept');
      url.searchParams.delete('submittedRequest');
      url.searchParams.delete('confirmedRequest');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore
    }
    setActiveTabState('offer_acceptance');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openBookingConfirmationScreen = (
    requestId: string,
    quotationId?: string | null
  ) => {
    clearPersistedSubmission();
    setConfirmedRequestId(requestId);
    setConfirmedQuotationId(quotationId ?? null);
    try {
      window.sessionStorage.removeItem(QUOTATIONS_BOOKING_STORAGE_KEY);
      window.sessionStorage.removeItem(QUOTATION_DETAILS_STORAGE_KEY);
      window.sessionStorage.setItem(
        BOOKING_CONFIRMATION_STORAGE_KEY,
        JSON.stringify({
          customerId: customer.id,
          requestId,
          quotationId: quotationId ?? null,
        })
      );
      const url = new URL(window.location.href);
      url.searchParams.set('confirmedRequest', requestId);
      if (quotationId) {
        url.searchParams.set('quotationId', quotationId);
      } else {
        url.searchParams.delete('quotationId');
      }
      url.searchParams.delete('quotationsRequest');
      url.searchParams.delete('technicianId');
      url.searchParams.delete('flow');
      url.searchParams.delete('submittedRequest');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore
    }
    setActiveTabState('booking_confirmation');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Location picker modal state
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [locationAreaInput, setLocationAreaInput] = useState(customer.area || '');
  const [locationAddressInput, setLocationAddressInput] = useState(customer.addressLine || '');
  const [locationDetecting, setLocationDetecting] = useState(false);
  const [savingLocation, setSavingLocation] = useState(false);
  const [locationFeedback, setLocationFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Profile form state
  const [profileName, setProfileName] = useState(customer.fullName);
  const [profilePhone, setProfilePhone] = useState(customer.phone);
  const [profileArea, setProfileArea] = useState(customer.area);
  const [profileAddress, setProfileAddress] = useState(customer.addressLine || '');
  const [trackingAddress, setTrackingAddress] = useState(false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const firstName = customer.fullName?.trim().split(/\s+/)[0] || '';

  const customerRequests = useMemo(
    () => dbState.requests.filter((r) => r.customerId === customer.id),
    [dbState.requests, customer.id]
  );

  const activeRequests = customerRequests.filter(
    (r) => r.status !== 'completed' && r.status !== 'cancelled'
  );
  const completedRequests = customerRequests.filter((r) => r.status === 'completed');

  const unreviewedCompletedRequests = useMemo(
    () =>
      completedRequests.filter(
        (r) =>
          Boolean(r.assignedTechnicianId) &&
          !r.review &&
          !dbState.reviews.some((rev) => rev.requestId === r.id)
      ),
    [completedRequests, dbState.reviews]
  );

  const selectedTechnicianReviews = useMemo(
    () =>
      selectedTechnician
        ? dbState.reviews.filter((r) => r.technicianId === selectedTechnician.id)
        : [],
    [dbState.reviews, selectedTechnician]
  );

  const customerHistory = useMemo(
    () => dbState.history.filter((h) => h.customerId === customer.id),
    [dbState.history, customer.id]
  );

  const trackedRequest = useMemo(
    () => customerRequests.find((r) => r.id === trackedRequestId) ?? null,
    [customerRequests, trackedRequestId]
  );

  const verifiedTechniciansWithDistance = useMemo(() => {
    const list = dbState.users
      .filter(
        (u): u is Technician =>
          u.role === 'technician' && u.verificationStatus === 'verified'
      )
      .map((tech) => ({
        tech,
        distanceKm:
          customer.location && tech.location
            ? calculateHaversineKm(customer.location, tech.location)
            : undefined,
      }));

    list.sort((a, b) => {
      if (a.distanceKm !== undefined && b.distanceKm !== undefined) {
        if (a.distanceKm !== b.distanceKm) return a.distanceKm - b.distanceKm;
      } else if (a.distanceKm !== undefined) {
        return -1;
      } else if (b.distanceKm !== undefined) {
        return 1;
      }
      const availScore = (t: Technician) =>
        t.availability === 'online' ? 0 : t.availability === 'busy' ? 1 : 2;
      const diff = availScore(a.tech) - availScore(b.tech);
      if (diff !== 0) return diff;
      return b.tech.rating - a.tech.rating;
    });

    return list;
  }, [customer.location, dbState.users]);

  const allProblems = useMemo(
    () => HOME_SERVICE_CATEGORIES.flatMap((c) => c.problems),
    []
  );

  const homeSearchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return allProblems.filter((p) => {
      const catLabel = CATEGORY_SHORT_LABELS[p.categoryId].toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        p.shortDescription.toLowerCase().includes(q) ||
        p.categoryId.toLowerCase().includes(q) ||
        catLabel.includes(q)
      );
    });
  }, [allProblems, searchQuery]);

  const popularProblems = useMemo(() => {
    if (searchQuery.trim()) return homeSearchResults;
    return allProblems.slice(0, 8);
  }, [allProblems, homeSearchResults, searchQuery]);

  const jumpToCategory = (catId: 'all' | ServiceCategoryId) => {
    setCategoryFilter(catId);
    setActiveTab('services');
  };

  const openServiceDetails = (serviceId: string, returnTo: 'home' | 'services') => {
    setSelectedServiceId(serviceId);
    setDetailsReturnTab(returnTo);
    setActiveTab('service_details');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openCreateRequest = (
    catId?: ServiceCategoryId,
    probId?: string,
    preferredTechId?: string
  ) => {
    const resolvedProbId =
      probId ||
      HOME_SERVICE_CATEGORIES.find((c) => c.id === (catId || 'electrical'))?.problems[0]?.id ||
      selectedServiceId ||
      HOME_SERVICE_CATEGORIES[0].problems[0].id;
    setSelectedServiceId(resolvedProbId);
    setCreatePresetCategory(catId || 'electrical');
    setCreatePresetProblemId(resolvedProbId);
    setCreatePresetPreferredTechId(preferredTechId);
    setBookingReturnTab(
      activeTab === 'service_details'
        ? 'service_details'
        : activeTab === 'requests'
          ? 'requests'
          : activeTab === 'services'
            ? 'services'
            : 'home'
    );
    setActiveTab('booking_request');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const openLocationModal = () => {
    setLocationAreaInput(customer.area || '');
    setLocationAddressInput(customer.addressLine || '');
    setLocationFeedback(null);
    setLocationModalOpen(true);
  };

  const handleUseCurrentGpsForLocation = async () => {
    setLocationFeedback(null);
    setLocationDetecting(true);
    try {
      const detected = await geo.detectOnce();
      if (!detected) return;
      void updateLocation(detected);
      const resolved = await reverseGeocodeAddress(detected.lat, detected.lng);
      if (resolved.error) {
        setLocationFeedback({ ok: false, text: resolved.error });
        return;
      }
      if (resolved.area) {
        setLocationAreaInput(resolved.area);
        setProfileArea(resolved.area);
      }
      if (resolved.addressLine) {
        setLocationAddressInput(resolved.addressLine);
        setProfileAddress(resolved.addressLine);
      } else if (resolved.formattedAddress) {
        setLocationAddressInput(resolved.formattedAddress);
        setProfileAddress(resolved.formattedAddress);
      }
      setLocationFeedback({
        ok: true,
        text: 'Current location detected. Tap Save Location to apply it.',
      });
    } finally {
      setLocationDetecting(false);
    }
  };

  const handleSaveLocationModal = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingLocation) return;
    setSavingLocation(true);
    try {
      const res = await updateProfile({
        fullName: customer.fullName,
        phone: customer.phone,
        area: locationAreaInput,
        addressLine: locationAddressInput,
      });
      if (res.error) {
        setLocationFeedback({ ok: false, text: res.error });
        return;
      }
      setProfileArea(locationAreaInput);
      setProfileAddress(locationAddressInput);
      setLocationModalOpen(false);
    } finally {
      setSavingLocation(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingProfile) return;
    setSavingProfile(true);
    try {
      const res = await updateProfile({
        fullName: profileName,
        phone: profilePhone,
        area: profileArea,
        addressLine: profileAddress,
      });
      if (res.error) {
        setProfileFeedback({ ok: false, text: res.error });
      } else {
        setProfileFeedback({ ok: true, text: 'Customer profile updated and saved.' });
      }
    } finally {
      setSavingProfile(false);
    }
  };

  const handleTrackProfileAddress = async () => {
    setProfileFeedback(null);
    setTrackingAddress(true);
    try {
      const detected = await geo.detectOnce();
      if (!detected) return;
      void updateLocation(detected);
      const resolved = await reverseGeocodeAddress(detected.lat, detected.lng);
      if (resolved.error) {
        setProfileFeedback({ ok: false, text: resolved.error });
        return;
      }
      if (resolved.area) {
        setProfileArea(resolved.area);
      }
      if (resolved.addressLine) {
        setProfileAddress(resolved.addressLine);
      } else if (resolved.formattedAddress) {
        setProfileAddress(resolved.formattedAddress);
      }
      setProfileFeedback({
        ok: true,
        text: `Address tracked: ${resolved.area || resolved.addressLine || 'Location detected'}. Tap Save Changes to keep this address.`,
      });
    } finally {
      setTrackingAddress(false);
    }
  };

  const handleOpenCustomerNotification = (item: AppNotification) => {
    void markNotificationRead(item.id);
    if (!item.requestId) return;

    const targetReq = customerRequests.find((r) => r.id === item.requestId);
    if (
      item.actionRoute === 'track_technician' ||
      item.eventType === 'technician_travelling' ||
      item.eventType === 'technician_approaching'
    ) {
      openTrackTechnicianScreen(item.requestId, 'requests');
      return;
    }
    if (
      item.actionRoute === 'technician_quotations' ||
      item.eventType === 'quotation_received' ||
      item.eventType === 'technician_counter_offer'
    ) {
      if (!targetReq || targetReq.status === 'searching' || targetReq.status === 'submitted') {
        openTechnicianQuotationsScreen(item.requestId, 'requests');
        return;
      }
    }
    if (
      item.actionRoute === 'booking_confirmation' ||
      item.eventType === 'booking_confirmed' ||
      item.eventType === 'technician_accepted'
    ) {
      if (targetReq && (targetReq.status === 'assigned' || targetReq.status === 'travelling')) {
        openBookingConfirmationScreen(item.requestId, item.assignmentId ?? null);
        return;
      }
    }

    setActiveTab('requests');
    setRequestViewFilter(
      targetReq?.status === 'completed' || targetReq?.status === 'cancelled' ? 'history' : 'active'
    );
    setTrackedRequestId(item.requestId);
  };

  return (
    <div className="min-h-dvh w-full overflow-x-hidden flex flex-col bg-transparent text-[#143321]">
      {activeTab === 'services' ? (
        <AllServicesScreen
          categories={HOME_SERVICE_CATEGORIES}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          categoryFilter={categoryFilter}
          onCategoryFilterChange={setCategoryFilter}
          unreadCount={unreadCount}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => setActiveTab('home')}
          onSelectService={(serviceId) => openServiceDetails(serviceId, 'services')}
        />
      ) : activeTab === 'service_details' ? (
        <ServiceDetailsScreen
          serviceId={selectedServiceId}
          categories={HOME_SERVICE_CATEGORIES}
          users={dbState.users}
          reviews={dbState.reviews}
          customerId={customer.id}
          customerLocation={customer.location}
          isAuthenticatedCustomer={currentUser?.role === 'customer'}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => setActiveTab(detailsReturnTab)}
          onBrowseAllServices={() => {
            setCategoryFilter('all');
            setActiveTab('services');
          }}
          onViewTechnicianProfile={(tech) => setSelectedTechnician(tech)}
          onBookService={(catId, probId, preferredTechId) =>
            openCreateRequest(catId, probId, preferredTechId)
          }
          onRequireAuth={() => {
            void logout();
          }}
        />
      ) : activeTab === 'booking_request' ? (
        <BookingRequestScreen
          serviceId={selectedServiceId}
          preferredTechnicianId={createPresetPreferredTechId}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => setActiveTab(bookingReturnTab)}
          onBrowseAllServices={() => {
            setCategoryFilter('all');
            setActiveTab('services');
          }}
          onSelectServiceId={(nextServiceId) => setSelectedServiceId(nextServiceId)}
          onBookingSubmitted={(req) => {
            openBookingSubmittedScreen(req.id);
          }}
          onCreatedAndTrack={(req) => {
            setActiveTab('requests');
            setRequestViewFilter('active');
            setTrackedRequestId(req.id);
          }}
          onViewBookings={() => {
            setActiveTab('requests');
            setRequestViewFilter('active');
          }}
        />
      ) : activeTab === 'booking_submitted' ? (
        <BookingRequestSubmittedScreen
          requestId={submittedRequestId}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => setActiveTab('home')}
          onTrackRequest={(reqId) => {
            const target = customerRequests.find((r) => r.id === reqId);
            if (!target || target.status === 'searching' || target.status === 'submitted') {
              openTechnicianQuotationsScreen(reqId, 'booking_submitted');
            } else {
              setActiveTab('requests');
              setRequestViewFilter('active');
              setTrackedRequestId(reqId);
            }
          }}
          onViewBookings={() => {
            setActiveTab('requests');
            setRequestViewFilter('active');
          }}
          onGoHome={() => setActiveTab('home')}
        />
      ) : activeTab === 'technician_quotations' ? (
        <TechnicianQuotationsScreen
          bookingId={quotationsBookingId}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => {
            if (quotationsReturnTab === 'booking_submitted' && quotationsBookingId) {
              openBookingSubmittedScreen(quotationsBookingId);
            } else {
              setActiveTab(quotationsReturnTab);
            }
          }}
          onViewQuotationDetails={(target) => {
            openQuotationDetailsScreen(target);
          }}
          onOpenLiveTracker={(reqId) => {
            setActiveTab('requests');
            setRequestViewFilter('active');
            setTrackedRequestId(reqId);
          }}
          onViewBookings={() => {
            setActiveTab('requests');
            setRequestViewFilter('active');
          }}
          onGoHome={() => setActiveTab('home')}
        />
      ) : activeTab === 'quotation_details' ? (
        <QuotationDetailsScreen
          bookingId={selectedQuotationTarget?.bookingId ?? quotationsBookingId}
          technicianId={selectedQuotationTarget?.technicianId ?? null}
          quotationId={selectedQuotationTarget?.quotationId ?? null}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => {
            const targetBookingId =
              selectedQuotationTarget?.bookingId ?? quotationsBookingId;
            if (targetBookingId) {
              openTechnicianQuotationsScreen(targetBookingId, quotationsReturnTab);
            } else {
              setActiveTab('requests');
            }
          }}
          onAcceptedOffer={(reqId) => {
            openBookingConfirmationScreen(
              reqId,
              selectedQuotationTarget?.quotationId ?? null
            );
          }}
          onViewBookings={() => {
            setActiveTab('requests');
            setRequestViewFilter('active');
          }}
          onViewTechnicianProfile={(tech) => setSelectedTechnician(tech)}
          onProceedToAcceptOffer={() => {
            const targetBookingId =
              selectedQuotationTarget?.bookingId ?? quotationsBookingId;
            const targetQuotationId = selectedQuotationTarget?.quotationId;
            if (targetBookingId && targetQuotationId) {
              openOfferAcceptanceScreen({
                bookingId: targetBookingId,
                quotationId: targetQuotationId,
                technicianId: selectedQuotationTarget?.technicianId ?? '',
              });
            }
          }}
        />
      ) : activeTab === 'offer_acceptance' ? (
        <OfferAcceptanceScreen
          bookingId={selectedQuotationTarget?.bookingId ?? quotationsBookingId}
          technicianId={selectedQuotationTarget?.technicianId ?? null}
          quotationId={selectedQuotationTarget?.quotationId ?? null}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => {
            if (selectedQuotationTarget) {
              openQuotationDetailsScreen(selectedQuotationTarget);
            } else if (quotationsBookingId) {
              openTechnicianQuotationsScreen(quotationsBookingId, quotationsReturnTab);
            } else {
              setActiveTab('requests');
            }
          }}
          onBackToQuotations={(reqId) =>
            openTechnicianQuotationsScreen(reqId, quotationsReturnTab)
          }
          onAcceptedOffer={(reqId) => {
            openBookingConfirmationScreen(
              reqId,
              selectedQuotationTarget?.quotationId ?? null
            );
          }}
          onViewBookings={() => {
            setActiveTab('requests');
            setRequestViewFilter('active');
          }}
        />
      ) : activeTab === 'booking_confirmation' ? (
        <BookingConfirmationScreen
          bookingId={confirmedRequestId}
          quotationId={confirmedQuotationId}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => {
            setActiveTab('requests');
            setRequestViewFilter('active');
          }}
          onTrackBooking={(reqId) => {
            openTrackTechnicianScreen(reqId, 'booking_confirmation');
          }}
          onViewBookingDetails={() => {
            setActiveTab('requests');
            setRequestViewFilter('active');
          }}
          onGoHome={() => setActiveTab('home')}
        />
      ) : activeTab === 'track_technician' ? (
        <TrackTechnicianScreen
          bookingId={trackBookingId}
          activeTab={activeTab}
          onNavigateTab={setActiveTab}
          onBack={() => {
            if (trackReturnTab === 'booking_confirmation' && trackBookingId) {
              openBookingConfirmationScreen(trackBookingId, confirmedQuotationId);
            } else {
              setActiveTab(trackReturnTab === 'home' ? 'home' : 'requests');
            }
          }}
          onOpenDetailedTracker={(reqId) => {
            setActiveTab('requests');
            setRequestViewFilter('active');
            setTrackedRequestId(reqId);
          }}
        />
      ) : (
        <>
          {/* Page 02 Customer Header */}
          <header className="sticky top-0 z-30 fixnow-glass-bar border-b">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: FixNow Brand + Location Selector */}
          <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              aria-label="Go to FixNow Home"
              className="shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#16803C]"
            >
              <BrandMark size="sm" showTagline taglineClassName="hidden sm:block" />
            </button>

            <button
              type="button"
              onClick={openLocationModal}
              aria-label="Change current location"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white/65 hover:bg-[#DCFCE7]/75 border border-white/75 text-xs font-semibold text-[#143321] transition-colors min-w-0 max-w-[96px] min-[360px]:max-w-[126px] min-[390px]:max-w-[154px] sm:max-w-[230px]"
            >
              <MapPin className="w-3.5 h-3.5 text-[#16803C] shrink-0" />
              <span className="truncate">{customer.area || 'Select location'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            </button>
          </div>

          {/* Desktop Center Navigation */}
          <nav
            aria-label="Customer desktop navigation"
            className="hidden lg:flex items-center gap-6 text-sm font-medium"
          >
            {(
              [
                { id: 'home', label: 'Home' },
                { id: 'services', label: 'Services' },
                { id: 'requests', label: 'Bookings' },
                { id: 'notifications', label: 'Notifications' },
                { id: 'profile', label: 'Profile' },
              ] as { id: CustomerTab; label: string }[]
            ).map((navItem) => {
              const active = activeTab === navItem.id;
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => setActiveTab(navItem.id)}
                  className={`py-2 whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'border-[#16803C] text-[#16803C] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-[#143321]'
                  }`}
                >
                  {navItem.label}
                </button>
              );
            })}
          </nav>

          {/* Right: Notification Bell + Customer Avatar */}
          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('notifications')}
              aria-label="Notifications"
              className={`relative w-10 h-10 rounded-xl border flex items-center justify-center transition-colors ${
                activeTab === 'notifications'
                  ? 'bg-[#DCFCE7]/80 border-[#16803C]/40 text-[#16803C]'
                  : 'bg-white/65 border-white/75 text-[#143321] hover:bg-[#DCFCE7]/75'
              }`}
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#16803C] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              aria-label="Open customer profile"
              className={`rounded-full p-0.5 border-2 transition-colors ${
                activeTab === 'profile' ? 'border-[#16803C]' : 'border-transparent hover:border-[#22B14C]/50'
              }`}
            >
              <UserAvatar
                name={customer.fullName}
                imageUrl={customer.profilePicture}
                size="sm"
              />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 pt-5 pb-[calc(5.75rem+env(safe-area-inset-bottom))] lg:py-8 lg:pb-12">
        {activeTab === 'home' && (
          <div className="space-y-6 sm:space-y-7">
            {/* 2. Greeting Section */}
            <section className="flex items-end justify-between gap-4">
              <div className="min-w-0">
                <h1 className="font-display text-[22px] sm:text-3xl font-bold text-[#143321] tracking-tight leading-tight">
                  Good evening{firstName ? `, ${firstName}` : ''}!
                </h1>
                <p className="text-sm sm:text-[15px] text-slate-600 font-normal mt-1">
                  What needs fixing today?
                </p>
              </div>
              <button
                type="button"
                onClick={() => openCreateRequest()}
                className="hidden sm:inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-[#16803C] hover:bg-[#11662F] text-white text-sm font-semibold min-h-[44px] shadow-xs transition-colors shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Request a Repair</span>
              </button>
            </section>

            {/* 3. Search Bar */}
            <section aria-label="Search home services" className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#16803C] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
                <label htmlFor="home-service-search" className="sr-only">
                  Search for a service
                </label>
                <input
                  id="home-service-search"
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchQuery.trim()) {
                      setCategoryFilter('all');
                      setActiveTab('services');
                    }
                  }}
                  placeholder="Search for a service..."
                  className="w-full h-12 pl-11 pr-20 rounded-2xl fixnow-glass-input text-sm text-[#143321] placeholder:text-slate-500 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                />
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#16803C] hover:bg-[#ECFDF3]"
                  >
                    Clear
                  </button>
                )}
              </div>

              {searchQuery.trim() && (
                <div className="fixnow-glass-card rounded-2xl p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#143321] tabular-nums">
                      {homeSearchResults.length} matching service{homeSearchResults.length === 1 ? '' : 's'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryFilter('all');
                        setActiveTab('services');
                      }}
                      className="text-xs font-semibold text-[#16803C] hover:underline"
                    >
                      Open full catalog
                    </button>
                  </div>

                  {homeSearchResults.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">
                      No matching services found for &ldquo;{searchQuery.trim()}&rdquo;. Try searching electrician, water leakage, AC, or door lock.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {homeSearchResults.slice(0, 4).map((problem) => (
                        <button
                          key={problem.id}
                          type="button"
                          onClick={() => openServiceDetails(problem.id, 'home')}
                          className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#ECFDF3]/50 rounded-xl px-2 -mx-2 transition-colors min-h-[44px]"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <CategoryIllustration categoryId={problem.categoryId} className="w-9 h-9" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#143321] truncate">
                                {problem.name}
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                {CATEGORY_SHORT_LABELS[problem.categoryId]} · {problem.typicalDuration}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-[#16803C] shrink-0">
                            View Details
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 4. Light-Mint Promotional Banner */}
            <section
              aria-label="FixNow Home Services Promo"
              className="rounded-3xl fixnow-mint-glass p-4 sm:p-7 overflow-hidden"
            >
              <div className="flex flex-col-reverse sm:grid sm:grid-cols-12 items-center gap-4 sm:gap-6">
                <div className="w-full sm:col-span-6 lg:col-span-7 space-y-2 sm:space-y-2.5 min-w-0 text-center sm:text-left">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-[#16803C]">
                    {FIXNOW_TAGLINE}
                  </p>
                  <h2 className="font-display text-lg sm:text-2xl font-bold text-[#143321] leading-tight text-balance">
                    Your Home, in Good Hands.
                  </h2>
                  <p className="text-xs sm:text-sm text-[#143321]/80 font-normal leading-relaxed max-w-sm mx-auto sm:mx-0">
                    Find trusted professionals for all your everyday home needs.
                  </p>
                  <div className="pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryFilter('all');
                        setActiveTab('services');
                      }}
                      className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-full bg-[#16803C] hover:bg-[#11662F] text-white text-xs sm:text-sm font-semibold min-h-[42px] shadow-xs transition-colors whitespace-nowrap"
                    >
                      <span>Explore Services</span>
                      <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>
                </div>

                <div className="w-full sm:col-span-6 lg:col-span-5 flex items-center justify-center sm:justify-end">
                  {bannerImgFailed ? (
                    <HeroBannerVisual className="w-full max-w-[240px] sm:max-w-[280px] h-auto" />
                  ) : (
                    <img
                      src="/assets/aistudio/Modern_Home_Services_Hero_Banner__1__89cb5c4d.png"
                      alt="FixNow modern home services illustration with tools, location pin, and repair icons"
                      onError={() => setBannerImgFailed(true)}
                      className="block w-full max-w-[280px] min-[420px]:max-w-[320px] sm:max-w-full max-h-[190px] sm:max-h-[220px] lg:max-h-[240px] h-auto object-contain select-none border-0 outline-none shadow-none bg-transparent"
                    />
                  )}
                </div>
              </div>
            </section>

            {/* 5. Service Categories */}
            <section
              aria-label="Service Categories"
              className="fixnow-transparent-card rounded-2xl p-4 space-y-3"
            >
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#0D3B20]">
                  Service Categories
                </h2>
                <button
                  type="button"
                  onClick={() => jumpToCategory('all')}
                  className="text-xs font-semibold text-[#16803C] hover:text-[#11662F] inline-flex items-center gap-0.5 min-h-[40px] whitespace-nowrap shrink-0"
                >
                  <span>All Categories</span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>

              <div className="grid grid-cols-4 gap-2 sm:gap-4 items-start">
                {PRIMARY_HOME_CATEGORIES.map((cat) => {
                  const Icon = cat.icon;
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => jumpToCategory(cat.id)}
                      className="group flex flex-col items-center justify-start text-center gap-2 py-1.5 px-0.5 sm:p-2 rounded-2xl hover:bg-white/35 transition-colors min-h-[44px]"
                    >
                      <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl fixnow-mint-glass group-hover:bg-[#DCFCE7]/85 text-[#16803C] flex items-center justify-center transition-colors shrink-0">
                        <Icon className="w-6 h-6 sm:w-7 sm:h-7" />
                      </span>
                      <span className="min-h-[2.25rem] flex items-start justify-center text-[11px] sm:text-xs font-semibold text-[#143321] leading-[1.25] text-balance">
                        {cat.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* 6. Popular Services (Horizontally Swipeable, Hidden Scrollbar) */}
            <section aria-label="Popular Services" className="space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#143321]">
                  Popular Services
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setActiveTab('services');
                  }}
                  className="text-xs font-semibold text-[#16803C] hover:text-[#11662F] inline-flex items-center gap-0.5 min-h-[40px] whitespace-nowrap shrink-0"
                >
                  <span>View All</span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>

              {popularProblems.length === 0 ? (
                <div className="fixnow-glass-card rounded-2xl p-6 text-center">
                  <p className="text-sm font-semibold text-[#143321]">No services match your filter</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Clear your search keyword to browse all available home services.
                  </p>
                </div>
              ) : (
                <div className="-mx-4 px-4 sm:mx-0 sm:px-0">
                  <div className="flex items-stretch gap-3 sm:gap-4 overflow-x-auto no-scrollbar snap-x snap-mandatory scroll-pl-4 sm:scroll-pl-0 touch-pan-x pb-1">
                    {popularProblems.map((problem) => (
                      <div
                        key={problem.id}
                        className="w-[232px] sm:w-[252px] shrink-0 snap-start fixnow-glass-card rounded-2xl p-4 flex flex-col justify-between gap-3.5"
                      >
                        <div className="flex flex-col gap-2.5 min-w-0">
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <CategoryIllustration categoryId={problem.categoryId} className="w-10 h-10 shrink-0" />
                            <span className="text-[11px] font-medium text-[#16803C] whitespace-nowrap shrink-0">
                              {CATEGORY_CARD_TAGS[problem.categoryId]}
                            </span>
                          </div>

                          <div className="min-w-0 space-y-1">
                            <h3 className="font-display text-[15px] font-semibold text-[#143321] leading-snug line-clamp-2 min-h-[2.45rem]">
                              {problem.name}
                            </h3>
                            <p className="text-xs text-slate-600 font-normal leading-relaxed line-clamp-2 min-h-[2.45rem]">
                              {problem.shortDescription}
                            </p>
                          </div>

                          <p className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap truncate">
                            {problem.typicalDuration} · Quote on request
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => openServiceDetails(problem.id, 'home')}
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#ECFDF3] hover:bg-[#D7EFE3] text-[#16803C] text-xs font-semibold inline-flex items-center justify-center text-center whitespace-nowrap transition-colors"
                        >
                          View Details
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </section>

            {/* 7. Recommended Professionals */}
            <section aria-label="Recommended Professionals" className="space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#143321]">
                  Recommended Professionals
                </h2>
                {verifiedTechniciansWithDistance.length > 0 && (
                  <span className="text-xs text-slate-500 tabular-nums">
                    {verifiedTechniciansWithDistance.length} verified
                  </span>
                )}
              </div>

              {verifiedTechniciansWithDistance.length === 0 ? (
                <div className="fixnow-glass-card rounded-2xl px-6 py-7 text-center flex flex-col items-center">
                  <div className="w-11 h-11 rounded-2xl fixnow-mint-glass text-[#16803C] flex items-center justify-center mb-3">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-[#143321]">
                    No professionals available right now.
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    Please check back soon.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {verifiedTechniciansWithDistance.map(({ tech, distanceKm }) => (
                    <div
                      key={tech.id}
                      className="fixnow-glass-card rounded-2xl p-4 flex flex-col justify-between gap-3.5"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <UserAvatar
                          name={tech.fullName}
                          imageUrl={tech.profilePicture}
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-bold text-[#143321] truncate">
                              {tech.fullName}
                            </p>
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#16803C]">
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              Verified
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 mt-0.5 truncate">
                            {tech.categories.map((c) => CATEGORY_SHORT_LABELS[c]).join(' · ')}
                          </p>
                          <p className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-1.5 tabular-nums">
                            <span>
                              {tech.reviewCount > 0
                                ? `${tech.rating.toFixed(1)} ★ (${tech.reviewCount})`
                                : 'New specialist'}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span className="capitalize font-medium text-[#143321]">
                              {tech.availability}
                            </span>
                            {typeof distanceKm === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#16803C] font-semibold">
                                  {formatDistanceKm(distanceKm)}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => setSelectedTechnician(tech)}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#16803C]/20 hover:bg-[#ECFDF3]/60 text-xs font-semibold text-[#143321] inline-flex items-center justify-center text-center whitespace-nowrap transition-colors"
                      >
                        View Profile
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Rate Completed Service Prompt (when applicable) */}
            {unreviewedCompletedRequests.length > 0 && (
              <section className="rounded-2xl border border-amber-300 bg-amber-50/90 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <Star className="w-5 h-5 text-amber-500 fill-amber-500 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="font-display text-sm font-semibold text-[#143321]">
                      Rate Your Completed Repair
                    </h2>
                    <p className="text-xs text-slate-700 mt-0.5">
                      {unreviewedCompletedRequests[0].problemName} with{' '}
                      {unreviewedCompletedRequests[0].assignedTechnicianName || 'your technician'} is complete.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTrackedRequestId(unreviewedCompletedRequests[0].id)}
                  className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold min-h-[42px] inline-flex items-center justify-center text-center whitespace-nowrap shrink-0"
                >
                  Rate &amp; Review
                </button>
              </section>
            )}

            {/* 8. Recent Bookings (hidden gracefully when customer has 0 bookings) */}
            {customerRequests.length > 0 && (
              <section aria-label="Recent Bookings" className="space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-base sm:text-lg font-semibold text-[#143321]">
                    Recent Bookings
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('requests')}
                    className="text-xs font-semibold text-[#16803C] hover:text-[#11662F] inline-flex items-center gap-0.5 min-h-[40px] whitespace-nowrap shrink-0"
                  >
                    <span>All Bookings</span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>

                <div className="space-y-3">
                  {customerRequests.slice(0, 3).map((req) => {
                    const openOffersCount = dbState.assignments.filter(
                      (a) => a.requestId === req.id && a.status === 'rate_offered'
                    ).length;
                    return (
                      <div
                        key={req.id}
                        className="fixnow-glass-card rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[#16803C]">
                              {LIFECYCLE_LABELS[req.status]}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="font-mono text-slate-500">{req.id}</span>
                          </div>
                          <h3 className="font-display text-base font-semibold text-[#143321]">
                            {req.problemName}
                          </h3>
                          <p className="text-xs text-slate-500">
                            {req.area}
                            {req.assignedTechnicianName ? ` · ${req.assignedTechnicianName}` : ''}
                            {req.status === 'searching' && openOffersCount > 0
                              ? ` · ${openOffersCount} rate offer${openOffersCount > 1 ? 's' : ''} waiting`
                              : ''}
                            {req.agreedRate ? ` · Agreed: ${formatPKR(req.agreedRate)}` : ''}
                          </p>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 shrink-0 w-full sm:w-auto">
                          {req.assignedTechnicianId &&
                            req.status !== 'completed' &&
                            req.status !== 'cancelled' && (
                              <button
                                type="button"
                                onClick={() => openTrackTechnicianScreen(req.id, 'home')}
                                className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-xl bg-[#ECFDF3] hover:bg-[#D7EFE3] border border-[#16803C]/20 text-[#16803C] text-xs font-semibold inline-flex items-center justify-center text-center whitespace-nowrap transition-colors"
                              >
                                Track Live
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => {
                              if (req.status === 'searching' || req.status === 'submitted') {
                                openTechnicianQuotationsScreen(req.id, 'home');
                              } else {
                                setTrackedRequestId(req.id);
                              }
                            }}
                            className="flex-1 sm:flex-initial min-h-[42px] px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold inline-flex items-center justify-center text-center whitespace-nowrap transition-colors"
                          >
                            {req.status === 'searching' || req.status === 'submitted'
                              ? openOffersCount > 0
                                ? `View Offers (${openOffersCount})`
                                : 'View Quotations'
                              : 'View Details'}
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}
          </div>
        )}

        {activeTab === 'requests' && (
          <div className="space-y-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 px-1">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0D3B20]">
                  My Bookings &amp; History
                </h1>
                <p className="text-xs sm:text-sm text-[#143321]/80 font-normal mt-1">
                  Compare technician rate offers, track live arrival, or rate completed repairs.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
                <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-[#DCFCE7]/60 border border-white/65 backdrop-blur-sm rounded-xl">
                  <button
                    type="button"
                    onClick={() => setRequestViewFilter('active')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center text-center min-h-[40px] ${
                      requestViewFilter === 'active'
                        ? 'bg-[#16803C] text-white shadow-xs'
                        : 'text-[#143321]/80 hover:text-[#143321]'
                    }`}
                  >
                    Active ({activeRequests.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRequestViewFilter('history')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center text-center min-h-[40px] ${
                      requestViewFilter === 'history'
                        ? 'bg-[#16803C] text-white shadow-xs'
                        : 'text-[#143321]/80 hover:text-[#143321]'
                    }`}
                  >
                    History ({completedRequests.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => openCreateRequest()}
                  className="px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center whitespace-nowrap shrink-0"
                >
                  + New Booking
                </button>
              </div>
            </div>

            {requestViewFilter === 'active' ? (
              activeRequests.length === 0 ? (
                <div className="fixnow-glass-card rounded-2xl p-10 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#143321]">No active repair bookings</p>
                  <p className="text-xs text-slate-600">
                    Need an electrician, plumber, AC service, or carpenter? Submit a request in under a minute.
                  </p>
                  <button
                    type="button"
                    onClick={() => openCreateRequest()}
                    className="px-5 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold"
                  >
                    Create Service Request
                  </button>
                </div>
              ) : (
                <div className="space-y-4">
                  {activeRequests.map((req) => {
                    const openOffersCount = dbState.assignments.filter(
                      (a) => a.requestId === req.id && a.status === 'rate_offered'
                    ).length;
                    return (
                      <div
                        key={req.id}
                        className="fixnow-glass-card rounded-2xl p-6 space-y-4"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-xs text-slate-500 font-mono">
                              {req.id} · <span className="font-sans">{CATEGORY_SHORT_LABELS[req.categoryId]}</span> ·{' '}
                              <span className="font-sans capitalize">{req.urgency} priority</span>
                            </p>
                            <h2 className="font-display text-lg font-semibold text-[#143321] mt-1">
                              {req.problemName}
                            </h2>
                          </div>
                          <span className="text-xs font-semibold text-[#16803C]">
                            {LIFECYCLE_LABELS[req.status]}
                          </span>
                        </div>

                        <p className="text-sm text-slate-600">{req.description}</p>

                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#16803C]" />
                            {req.area}
                          </span>
                          {req.assignedTechnicianName && (
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#16803C]" />
                              Technician: {req.assignedTechnicianName}
                            </span>
                          )}
                          {req.agreedRate && (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#16803C] tabular-nums">
                              Agreed Rate: {formatPKR(req.agreedRate)}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1.5 tabular-nums">
                            <Clock className="w-3.5 h-3.5" />
                            Updated {new Date(req.updatedAt).toLocaleString()}
                          </span>
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
                          {req.estimate && req.status === 'estimate_submitted' ? (
                            <span className="text-xs font-semibold text-amber-700 tabular-nums">
                              Estimate awaiting your approval: {formatPKR(req.estimate.totalCost)}
                            </span>
                          ) : req.status === 'searching' && openOffersCount > 0 ? (
                            <span className="text-xs font-semibold text-[#16803C] tabular-nums">
                              {openOffersCount} technician rate offer{openOffersCount > 1 ? 's' : ''} ready to review &amp; negotiate
                            </span>
                          ) : (
                            <span className="text-xs text-slate-500">
                              Stage {req.statusHistory.length} recorded updates
                            </span>
                          )}

                          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                            {req.assignedTechnicianId &&
                              req.status !== 'completed' &&
                              req.status !== 'cancelled' && (
                                <button
                                  type="button"
                                  onClick={() => openTrackTechnicianScreen(req.id, 'requests')}
                                  className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-[#ECFDF3] hover:bg-[#D7EFE3] border border-[#16803C]/20 text-[#16803C] text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center whitespace-nowrap"
                                >
                                  Track Live Map
                                </button>
                              )}
                            <button
                              type="button"
                              onClick={() => {
                                if (req.status === 'searching' || req.status === 'submitted') {
                                  openTechnicianQuotationsScreen(req.id, 'requests');
                                } else {
                                  setTrackedRequestId(req.id);
                                }
                              }}
                              className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center"
                            >
                              {req.status === 'estimate_submitted'
                                ? 'Review Estimate & Track'
                                : req.status === 'searching' && openOffersCount > 0
                                  ? `Check & Select Offers (${openOffersCount})`
                                  : req.status === 'searching' || req.status === 'submitted'
                                    ? 'View Quotations'
                                    : 'View Details'}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : completedRequests.length === 0 && customerHistory.length === 0 ? (
              <div className="fixnow-glass-card rounded-2xl p-10 text-center">
                <p className="text-sm font-semibold text-[#143321]">No completed services yet</p>
                <p className="text-xs text-slate-600 mt-1">
                  Completed repairs and final PKR receipts will appear here.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {completedRequests.map((req) => {
                  const reqReview =
                    req.review ?? dbState.reviews.find((r) => r.requestId === req.id);
                  return (
                    <div
                      key={req.id}
                      className="fixnow-glass-card rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <p className="font-mono text-xs text-slate-500">
                          {req.id} · <span className="font-sans">{CATEGORY_SHORT_LABELS[req.categoryId]}</span> ·{' '}
                          <span className="font-sans">{new Date(req.updatedAt).toLocaleDateString()}</span>
                        </p>
                        <h2 className="font-display text-lg font-semibold text-[#143321]">
                          {req.problemName}
                        </h2>
                        <p className="text-xs sm:text-[13px] text-slate-600 font-normal">
                          Technician: {req.assignedTechnicianName || 'Assigned Specialist'} · {req.area}
                        </p>
                        {reqReview ? (
                          <div className="flex items-center gap-2 pt-1">
                            <StarRatingDisplay rating={reqReview.rating} />
                            <span className="text-xs font-medium text-[#16803C]">
                              Rated {reqReview.rating}/5
                            </span>
                          </div>
                        ) : (
                          req.assignedTechnicianId && (
                            <p className="text-xs font-medium text-amber-700 pt-0.5">
                              Awaiting your rating &amp; review
                            </p>
                          )
                        )}
                      </div>

                      <div className="flex flex-col items-stretch sm:items-end justify-between gap-2.5 shrink-0 w-full sm:w-auto">
                        <div className="flex sm:block items-center justify-between sm:text-right">
                          <p className="text-[11px] text-slate-500">Final Cost</p>
                          <p className="font-display text-lg font-bold text-[#16803C] tabular-nums">
                            {formatPKR(req.estimate?.totalCost ?? req.agreedRate ?? 0)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTrackedRequestId(req.id)}
                          className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center ${
                            !reqReview && req.assignedTechnicianId
                              ? 'bg-[#16803C] hover:bg-[#11662F] text-white'
                              : 'border border-[#16803C]/25 hover:bg-[#ECFDF3]/60 text-[#143321]'
                          }`}
                        >
                          {!reqReview && req.assignedTechnicianId
                            ? 'Rate Technician'
                            : 'View Receipt & Review'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {activeTab === 'notifications' && (
          <CustomerNotificationsScreen
            embedded
            notifications={userNotifications}
            unreadCount={unreadCount}
            loading={notificationLoading}
            error={notificationError}
            onDismissError={clearNotificationError}
            onMarkRead={markNotificationRead}
            onMarkAllRead={markAllNotificationsRead}
            onDelete={deleteNotification}
            onOpenNotification={handleOpenCustomerNotification}
            onNavigateTab={(tab) => setActiveTab(tab)}
          />
        )}

        {activeTab === 'profile' && (
          <div className="max-w-2xl mx-auto space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#143321]">
                  Customer Profile
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 font-normal mt-1">
                  Manage your profile picture, mobile number, and residential service area.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-white/75 bg-white/75 hover:bg-white text-xs font-semibold text-[#143321] min-h-[42px]"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign Out</span>
              </button>
            </div>

            <ProfilePictureUploader
              name={customer.fullName}
              imageUrl={customer.profilePicture}
              subtitle="Visible to technicians and support administrators when your service request is active."
              onChange={async (nextUrl) => {
                const res = await updateProfilePicture(nextUrl);
                if (res.error) {
                  setProfileFeedback({ ok: false, text: res.error });
                } else {
                  setProfileFeedback({
                    ok: true,
                    text: nextUrl ? 'Profile picture updated and saved.' : 'Profile picture removed.',
                  });
                }
              }}
            />

            <form
              onSubmit={(e) => void handleSaveProfile(e)}
              className="fixnow-glass-card rounded-2xl p-6 space-y-4"
            >
              {profileFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium ${
                    profileFeedback.ok
                      ? 'bg-[#ECFDF3] text-[#143321] border border-[#16803C]/20'
                      : 'bg-red-50 text-red-800 border border-red-200'
                  }`}
                >
                  {profileFeedback.text}
                </div>
              )}

              <div>
                <label htmlFor="cust-name" className="block text-xs font-semibold text-[#143321] mb-1.5">
                  Full Name
                </label>
                <input
                  id="cust-name"
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                />
              </div>

              <div className="p-4 rounded-2xl fixnow-mint-glass space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-[#143321] inline-flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-[#16803C] shrink-0" />
                      <span>Auto-Fill Address from Current Location</span>
                    </p>
                    <p className="text-xs text-slate-600 font-normal mt-0.5">
                      Tap Track Address to automatically detect and fill your City, Area, and Street Address.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={trackingAddress || geo.status === 'locating'}
                    onClick={() => void handleTrackProfileAddress()}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 min-h-[44px] shrink-0 text-center"
                  >
                    <LocateFixed className="w-4 h-4 shrink-0" />
                    <span>
                      {trackingAddress || geo.status === 'locating'
                        ? 'Tracking Address...'
                        : 'Track Address'}
                    </span>
                  </button>
                </div>

                {geo.error && (
                  <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                    {geo.error}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="cust-phone" className="block text-xs font-semibold text-[#143321] mb-1.5">
                    Mobile Number
                  </label>
                  <input
                    id="cust-phone"
                    type="tel"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                  />
                </div>
                <div>
                  <label htmlFor="cust-area" className="block text-xs font-semibold text-[#143321] mb-1.5">
                    City &amp; Area
                  </label>
                  <input
                    id="cust-area"
                    type="text"
                    required
                    value={profileArea}
                    onChange={(e) => setProfileArea(e.target.value)}
                    placeholder="Enter your area and city or tap Track Address"
                    className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cust-address" className="block text-xs font-semibold text-[#143321] mb-1.5">
                  Home Street Address
                </label>
                <input
                  id="cust-address"
                  type="text"
                  value={profileAddress}
                  onChange={(e) => setProfileAddress(e.target.value)}
                  placeholder="Street, block, or house number"
                  className="w-full h-11 px-3.5 rounded-xl bg-white/75 border border-[#16803C]/25 text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs text-slate-600 text-center sm:text-left">{customer.email}</span>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center"
                >
                  {savingProfile ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>

            <div className="fixnow-glass-card rounded-2xl p-6">
              <PasswordUpdateCard />
            </div>

            {migrationInspection?.hasLegacyData && (
              <div className="fixnow-mint-glass rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-white/80 text-[#16803C] flex items-center justify-center shrink-0">
                    <Database className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="font-display text-sm font-bold text-[#0D3B20]">
                      Saved Browser Data Detected
                    </h2>
                    <p className="text-xs text-slate-600 mt-0.5">
                      Sync eligible legacy bookings, addresses, and notifications for {customer.email} into Appwrite Cloud.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMigrationOpen(true)}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold min-h-[42px] shrink-0"
                >
                  Review &amp; Sync Data
                </button>
              </div>
            )}
          </div>
        )}
      </main>
        </>
      )}

      {/* 9. Fixed Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Customer bottom navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[64px] fixnow-glass-bar border-t grid grid-cols-4 items-center px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      >
        {(
          [
            { id: 'home', label: 'Home', icon: Home },
            { id: 'requests', label: 'Bookings', icon: ClipboardList },
            { id: 'notifications', label: 'Notifications', icon: Bell },
            { id: 'profile', label: 'Profile', icon: User },
          ] as { id: CustomerTab; label: string; icon: React.ComponentType<{ className?: string }> }[]
        ).map((item) => {
          const Icon = item.icon;
          const active =
            activeTab === item.id ||
            (item.id === 'requests' &&
              (activeTab === 'technician_quotations' ||
                activeTab === 'quotation_details' ||
                activeTab === 'offer_acceptance' ||
                activeTab === 'booking_confirmation' ||
                activeTab === 'track_technician'));
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center text-center min-h-[48px] px-0.5 rounded-xl transition-colors ${
                active ? 'text-[#16803C]' : 'text-slate-500 hover:text-[#143321]'
              }`}
            >
              <span className="relative inline-flex">
                <Icon className={`w-5 h-5 shrink-0 ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#16803C] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </span>
              <span className={`text-[11px] leading-none mt-1.5 whitespace-nowrap ${active ? 'font-semibold' : 'font-medium'}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Location Selector Modal */}
      {locationModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Update Service Location"
        >
          <form
            onSubmit={(e) => void handleSaveLocationModal(e)}
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#143321]">
                  Service Location
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enter your city/area or use GPS to find nearby professionals.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLocationModalOpen(false)}
                aria-label="Close location selector"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {locationFeedback && (
              <div
                className={`p-3 rounded-xl text-xs font-medium ${
                  locationFeedback.ok
                    ? 'bg-[#ECFDF3] text-[#143321] border border-[#16803C]/20'
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}
              >
                {locationFeedback.text}
              </div>
            )}

            {geo.error && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {geo.error}
              </div>
            )}

            <button
              type="button"
              disabled={locationDetecting || geo.status === 'locating'}
              onClick={() => void handleUseCurrentGpsForLocation()}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#ECFDF3] hover:bg-[#D7EFE3] border border-[#16803C]/20 text-[#16803C] text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              <LocateFixed className="w-4 h-4 shrink-0" />
              <span>
                {locationDetecting || geo.status === 'locating'
                  ? 'Detecting Location...'
                  : 'Use Current GPS Location'}
              </span>
            </button>

            <div>
              <label htmlFor="loc-area" className="block text-xs font-semibold text-[#143321] mb-1.5">
                City &amp; Area
              </label>
              <input
                id="loc-area"
                type="text"
                required
                value={locationAreaInput}
                onChange={(e) => setLocationAreaInput(e.target.value)}
                placeholder="e.g., DHA Phase 5, Lahore"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]"
              />
            </div>

            <div>
              <label htmlFor="loc-address" className="block text-xs font-semibold text-[#143321] mb-1.5">
                Street / House Address (Optional)
              </label>
              <input
                id="loc-address"
                type="text"
                value={locationAddressInput}
                onChange={(e) => setLocationAddressInput(e.target.value)}
                placeholder="House, street, or sector"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setLocationModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border-[1.5px] border-[#16803C] bg-white text-xs font-semibold text-[#0D3B20] hover:bg-[#DCFCE7]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingLocation}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-semibold"
              >
                {savingLocation ? 'Saving...' : 'Save Location'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Technician Profile Modal */}
      {selectedTechnician && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedTechnician.fullName}
        >
          <div className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-start justify-between gap-4">
              <div className="flex items-center gap-3.5 min-w-0">
                <UserAvatar
                  name={selectedTechnician.fullName}
                  imageUrl={selectedTechnician.profilePicture}
                  size="lg"
                />
                <div className="min-w-0">
                  <h2 className="font-display text-xl font-semibold text-[#143321]">
                    {selectedTechnician.fullName}
                  </h2>
                  <p className="text-xs sm:text-[13px] text-slate-500 font-normal mt-0.5">
                    {selectedTechnician.area} · {selectedTechnician.experienceYears} yrs experience
                  </p>
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#16803C] mt-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    CNIC Verified Specialist
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTechnician(null)}
                aria-label="Close technician profile"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-[#ECFDF3]/60 border border-[#16803C]/15 text-center">
              <div>
                <p className="text-xs text-slate-500">Experience</p>
                <p className="font-display text-base font-bold text-[#143321] tabular-nums mt-0.5">
                  {selectedTechnician.experienceYears} yrs
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Rating</p>
                <p className="font-display text-base font-bold text-[#143321] tabular-nums mt-0.5 inline-flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  {selectedTechnician.reviewCount > 0
                    ? `${selectedTechnician.rating.toFixed(1)} (${selectedTechnician.reviewCount})`
                    : 'New'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Completed</p>
                <p className="font-display text-base font-bold text-[#143321] tabular-nums mt-0.5">
                  {selectedTechnician.completedJobsCount}
                </p>
              </div>
            </div>

            <div>
              <h3 className="font-display text-xs sm:text-sm font-semibold text-[#143321] mb-1.5">
                About Technician
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed">
                {selectedTechnician.bio}
              </p>
            </div>

            <div>
              <h3 className="font-display text-xs sm:text-sm font-semibold text-[#143321] mb-1.5">
                Specialties
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal">
                {selectedTechnician.skills.join(' · ')}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#143321]">
                  Customer Reviews ({selectedTechnicianReviews.length})
                </h3>
                {selectedTechnician.reviewCount > 0 && (
                  <StarRatingDisplay rating={selectedTechnician.rating} />
                )}
              </div>

              {selectedTechnicianReviews.length === 0 ? (
                <p className="text-xs sm:text-sm text-slate-500 font-normal py-2">
                  No written customer reviews yet. Reviews appear after completed services.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {selectedTechnicianReviews.slice(0, 4).map((review) => (
                    <ReviewListItem key={review.id} review={review} />
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setSelectedTechnician(null)}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center text-center"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Create Service Request & Matching Modal */}
      <CreateRequestModal
        open={createOpen}
        initialCategoryId={createPresetCategory}
        initialProblemId={createPresetProblemId}
        initialPreferredTechnicianId={createPresetPreferredTechId}
        onClose={() => setCreateOpen(false)}
        onCreatedAndTrack={(req) => {
          setCreateOpen(false);
          setActiveTab('requests');
          setRequestViewFilter('active');
          setTrackedRequestId(req.id);
        }}
      />

      {/* 9-Step Request Tracker, Rate Offer & Estimate Approval Modal */}
      <RequestTrackerModal
        request={trackedRequest}
        onClose={() => setTrackedRequestId(null)}
      />
    </div>
  );
};
