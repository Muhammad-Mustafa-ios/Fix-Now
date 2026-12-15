import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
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
import welcomeTeamIllustration from '../assets/images/fixnow_welcome_team_1797350718310.jpg';
import { BrandMark } from '../components/BrandMark';
import { CategoryIllustration } from '../components/CategoryIllustration';
import { CreateRequestModal } from '../components/CreateRequestModal';
import { HeroBannerVisual } from '../components/HeroBannerVisual';
import { ProfilePictureUploader } from '../components/ProfilePictureUploader';
import { RequestTrackerModal } from '../components/RequestTrackerModal';
import { ReviewListItem, StarRatingDisplay } from '../components/TechnicianReviewCard';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { formatPKR, HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { useGeolocation } from '../hooks/useGeolocation';
import { reverseGeocodeAddress } from '../services/mapsGroundingClient';
import { AllServicesScreen } from './AllServicesScreen';
import { BookingRequestScreen } from './BookingRequestScreen';
import { BookingRequestSubmittedScreen } from './BookingRequestSubmittedScreen';
import { QuotationDetailsScreen } from './QuotationDetailsScreen';
import { ServiceDetailsScreen } from './ServiceDetailsScreen';
import {
  SelectedQuotationTarget,
  TechnicianQuotationsScreen,
} from './TechnicianQuotationsScreen';
import {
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

function readInitialFlowState(customerId: string): {
  tab: CustomerTab;
  submittedRequestId: string | null;
  quotationsBookingId: string | null;
} {
  try {
    const params = new URLSearchParams(window.location.search);
    const quoteParam = params.get('quotationsRequest')?.trim();
    if (quoteParam) {
      return { tab: 'technician_quotations', submittedRequestId: null, quotationsBookingId: quoteParam };
    }
    const subParam = params.get('submittedRequest')?.trim();
    if (subParam) {
      return { tab: 'booking_submitted', submittedRequestId: subParam, quotationsBookingId: null };
    }
    const rawQuote = window.sessionStorage.getItem(QUOTATIONS_BOOKING_STORAGE_KEY);
    if (rawQuote) {
      const parsed = JSON.parse(rawQuote) as { customerId?: string; requestId?: string };
      if (parsed.customerId === customerId && parsed.requestId) {
        return {
          tab: 'technician_quotations',
          submittedRequestId: null,
          quotationsBookingId: parsed.requestId,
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
          quotationsBookingId: null,
        };
      }
    }
  } catch {
    // Ignore storage / URL parsing failures
  }
  return { tab: 'home', submittedRequestId: null, quotationsBookingId: null };
}

export const CustomerDashboard: React.FC = () => {
  const {
    currentUser,
    dbState,
    userNotifications,
    unreadCount,
    logout,
    updateProfile,
    updateProfilePicture,
    updateLocation,
    markNotificationRead,
    markAllNotificationsRead,
  } = useAuth();
  const customer = currentUser as Customer;

  const geo = useGeolocation({
    onLocationUpdate: (loc) => {
      updateLocation(loc);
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
  const [quotationsBookingId, setQuotationsBookingId] = useState<string | null>(
    initialFlow.quotationsBookingId
  );
  const [quotationsReturnTab, setQuotationsReturnTab] = useState<
    'home' | 'requests' | 'booking_submitted'
  >('requests');
  const [selectedQuotationTarget, setSelectedQuotationTarget] =
    useState<SelectedQuotationTarget | null>(null);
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

  const clearPersistedQuotations = () => {
    try {
      window.sessionStorage.removeItem(QUOTATIONS_BOOKING_STORAGE_KEY);
      const url = new URL(window.location.href);
      if (url.searchParams.has('quotationsRequest')) {
        url.searchParams.delete('quotationsRequest');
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
    if (nextTab !== 'technician_quotations' && nextTab !== 'quotation_details') {
      clearPersistedQuotations();
    }
    setActiveTabState(nextTab);
  };

  const openBookingSubmittedScreen = (requestId: string) => {
    clearPersistedQuotations();
    setSubmittedRequestId(requestId);
    try {
      window.sessionStorage.setItem(
        SUBMITTED_BOOKING_STORAGE_KEY,
        JSON.stringify({ customerId: customer.id, requestId })
      );
      const url = new URL(window.location.href);
      url.searchParams.set('submittedRequest', requestId);
      url.searchParams.delete('quotationsRequest');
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
    setQuotationsBookingId(requestId);
    setQuotationsReturnTab(returnTo);
    try {
      window.sessionStorage.setItem(
        QUOTATIONS_BOOKING_STORAGE_KEY,
        JSON.stringify({ customerId: customer.id, requestId })
      );
      const url = new URL(window.location.href);
      url.searchParams.set('quotationsRequest', requestId);
      url.searchParams.delete('submittedRequest');
      window.history.replaceState({}, '', url.pathname + url.search + url.hash);
    } catch {
      // Ignore
    }
    setActiveTabState('technician_quotations');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Location picker modal state
  const [locationModalOpen, setLocationModalOpen] = useState(false);
  const [locationAreaInput, setLocationAreaInput] = useState(customer.area || '');
  const [locationAddressInput, setLocationAddressInput] = useState(customer.addressLine || '');
  const [locationDetecting, setLocationDetecting] = useState(false);
  const [locationFeedback, setLocationFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  // Profile form state
  const [profileName, setProfileName] = useState(customer.fullName);
  const [profilePhone, setProfilePhone] = useState(customer.phone);
  const [profileArea, setProfileArea] = useState(customer.area);
  const [profileAddress, setProfileAddress] = useState(customer.addressLine || '');
  const [trackingAddress, setTrackingAddress] = useState(false);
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
      updateLocation(detected);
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

  const handleSaveLocationModal = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateProfile({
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
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    const res = updateProfile({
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
  };

  const handleTrackProfileAddress = async () => {
    setProfileFeedback(null);
    setTrackingAddress(true);
    try {
      const detected = await geo.detectOnce();
      if (!detected) return;
      updateLocation(detected);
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

  const formatNotifTime = (iso: string) => {
    const date = new Date(iso);
    return (
      date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) +
      ' · ' +
      date.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' })
    );
  };

  return (
    <div className="min-h-dvh w-full overflow-x-hidden flex flex-col bg-[#F8F7F2] text-[#17352B]">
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
          onRequireAuth={logout}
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
            setSelectedQuotationTarget(target);
            setActiveTabState('quotation_details');
            window.scrollTo({ top: 0, behavior: 'smooth' });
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
            setActiveTab('requests');
            setRequestViewFilter('active');
            setTrackedRequestId(reqId);
          }}
          onViewBookings={() => {
            setActiveTab('requests');
            setRequestViewFilter('active');
          }}
        />
      ) : (
        <>
          {/* Page 02 Customer Header */}
          <header className="sticky top-0 z-30 bg-[#F8F7F2]/95 backdrop-blur-md border-b border-[#087F5B]/10">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          {/* Left: FixNow Brand + Location Selector */}
          <div className="flex items-center gap-2 sm:gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveTab('home')}
              aria-label="Go to FixNow Home"
              className="shrink-0 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#087F5B]"
            >
              <BrandMark size="sm" />
            </button>

            <button
              type="button"
              onClick={openLocationModal}
              aria-label="Change current location"
              className="inline-flex items-center gap-1.5 min-h-[40px] px-2.5 py-1.5 rounded-xl bg-white hover:bg-[#EAF6F0]/60 border border-[#087F5B]/15 text-xs font-semibold text-[#17352B] transition-colors min-w-0 max-w-[126px] min-[390px]:max-w-[154px] sm:max-w-[230px]"
            >
              <MapPin className="w-3.5 h-3.5 text-[#087F5B] shrink-0" />
              <span className="truncate">{customer.area || 'Select location'}</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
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
                      ? 'border-[#087F5B] text-[#087F5B] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-[#17352B]'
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
                  ? 'bg-[#EAF6F0] border-[#087F5B]/40 text-[#087F5B]'
                  : 'bg-white border-[#087F5B]/15 text-[#17352B] hover:bg-[#EAF6F0]/60'
              }`}
            >
              <Bell className="w-[18px] h-[18px]" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#087F5B] text-white text-[10px] font-bold flex items-center justify-center tabular-nums">
                  {unreadCount}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('profile')}
              aria-label="Open customer profile"
              className={`rounded-full p-0.5 border-2 transition-colors ${
                activeTab === 'profile' ? 'border-[#087F5B]' : 'border-transparent hover:border-[#10A878]/50'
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
                <h1 className="font-display text-[22px] sm:text-3xl font-bold text-[#17352B] tracking-tight leading-tight">
                  Good evening{firstName ? `, ${firstName}` : ''}!
                </h1>
                <p className="text-sm sm:text-[15px] text-slate-600 font-normal mt-1">
                  What needs fixing today?
                </p>
              </div>
              <button
                type="button"
                onClick={() => openCreateRequest()}
                className="hidden sm:inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-[#087F5B] hover:bg-[#066749] text-white text-sm font-semibold min-h-[44px] shadow-xs transition-colors shrink-0 whitespace-nowrap"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Request a Repair</span>
              </button>
            </section>

            {/* 3. Search Bar */}
            <section aria-label="Search home services" className="space-y-3">
              <div className="relative">
                <Search className="w-4 h-4 text-[#087F5B] absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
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
                  className="w-full h-12 pl-11 pr-20 rounded-2xl bg-white border border-[#087F5B]/15 text-sm text-[#17352B] placeholder:text-slate-400 shadow-2xs focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                />
                {searchQuery.trim() && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="Clear search"
                    className="absolute right-2 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-[#087F5B] hover:bg-[#EAF6F0]"
                  >
                    Clear
                  </button>
                )}
              </div>

              {searchQuery.trim() && (
                <div className="bg-white rounded-2xl border border-[#087F5B]/15 p-4 shadow-xs space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-[#17352B] tabular-nums">
                      {homeSearchResults.length} matching service{homeSearchResults.length === 1 ? '' : 's'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setCategoryFilter('all');
                        setActiveTab('services');
                      }}
                      className="text-xs font-semibold text-[#087F5B] hover:underline"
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
                          className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#EAF6F0]/50 rounded-xl px-2 -mx-2 transition-colors min-h-[44px]"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <CategoryIllustration categoryId={problem.categoryId} className="w-9 h-9" />
                            <div className="min-w-0">
                              <p className="text-sm font-semibold text-[#17352B] truncate">
                                {problem.name}
                              </p>
                              <p className="text-xs text-slate-500 truncate">
                                {CATEGORY_SHORT_LABELS[problem.categoryId]} · {problem.typicalDuration}
                              </p>
                            </div>
                          </div>
                          <span className="text-xs font-semibold text-[#087F5B] shrink-0">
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
              className="rounded-3xl bg-gradient-to-br from-[#EAF6F0] via-[#E1F3EA] to-[#D4EDE0] border border-[#087F5B]/12 p-4 sm:p-7 overflow-hidden shadow-xs"
            >
              <div className="grid grid-cols-12 items-center gap-2.5 sm:gap-6">
                <div className="col-span-7 space-y-2.5 sm:space-y-3 min-w-0">
                  <h2 className="font-display text-[17px] min-[390px]:text-lg sm:text-2xl font-bold text-[#17352B] leading-tight text-balance">
                    Your Home, in Good Hands.
                  </h2>
                  <p className="text-xs sm:text-sm text-[#17352B]/80 font-normal leading-relaxed max-w-sm">
                    Find trusted professionals for all your everyday home needs.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setCategoryFilter('all');
                      setActiveTab('services');
                    }}
                    className="inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 py-2.5 rounded-full bg-[#087F5B] hover:bg-[#066749] text-white text-xs sm:text-sm font-semibold min-h-[42px] shadow-xs transition-colors whitespace-nowrap"
                  >
                    <span>Explore Services</span>
                    <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                  </button>
                </div>

                <div className="col-span-5 flex items-center justify-end">
                  {bannerImgFailed ? (
                    <HeroBannerVisual className="w-full max-w-[165px] sm:max-w-[240px] h-auto" />
                  ) : (
                    <img
                      src={welcomeTeamIllustration}
                      alt="Verified FixNow home repair team"
                      referrerPolicy="no-referrer"
                      onError={() => setBannerImgFailed(true)}
                      className="w-full max-w-[165px] sm:max-w-[250px] h-auto object-contain select-none mix-blend-multiply [mask-image:radial-gradient(ellipse_90%_88%_at_50%_50%,black_66%,transparent_100%)]"
                    />
                  )}
                </div>
              </div>
            </section>

            {/* 5. Service Categories */}
            <section aria-label="Service Categories" className="space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#17352B]">
                  Service Categories
                </h2>
                <button
                  type="button"
                  onClick={() => jumpToCategory('all')}
                  className="text-xs font-semibold text-[#087F5B] hover:text-[#066749] inline-flex items-center gap-0.5 min-h-[40px] whitespace-nowrap shrink-0"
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
                      className="group flex flex-col items-center justify-start text-center gap-2 py-1.5 px-0.5 sm:p-2 rounded-2xl hover:bg-white/80 transition-colors min-h-[44px]"
                    >
                      <span className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#EAF6F0] group-hover:bg-[#D9EFE4] border border-[#087F5B]/12 text-[#087F5B] flex items-center justify-center shadow-2xs transition-colors shrink-0">
                        <Icon className="w-6 h-6 sm:w-7 sm:h-7" />
                      </span>
                      <span className="min-h-[2.25rem] flex items-start justify-center text-[11px] sm:text-xs font-semibold text-[#17352B] leading-[1.25] text-balance">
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
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#17352B]">
                  Popular Services
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setCategoryFilter('all');
                    setActiveTab('services');
                  }}
                  className="text-xs font-semibold text-[#087F5B] hover:text-[#066749] inline-flex items-center gap-0.5 min-h-[40px] whitespace-nowrap shrink-0"
                >
                  <span>View All</span>
                  <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                </button>
              </div>

              {popularProblems.length === 0 ? (
                <div className="bg-white rounded-2xl border border-[#087F5B]/12 p-6 text-center">
                  <p className="text-sm font-semibold text-[#17352B]">No services match your filter</p>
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
                        className="w-[232px] sm:w-[252px] shrink-0 snap-start bg-white rounded-2xl border border-[#087F5B]/10 p-4 shadow-2xs flex flex-col justify-between gap-3.5"
                      >
                        <div className="flex flex-col gap-2.5 min-w-0">
                          <div className="flex items-center justify-between gap-2 min-w-0">
                            <CategoryIllustration categoryId={problem.categoryId} className="w-10 h-10 shrink-0" />
                            <span className="text-[11px] font-medium text-[#087F5B] whitespace-nowrap shrink-0">
                              {CATEGORY_CARD_TAGS[problem.categoryId]}
                            </span>
                          </div>

                          <div className="min-w-0 space-y-1">
                            <h3 className="font-display text-[15px] font-semibold text-[#17352B] leading-snug line-clamp-2 min-h-[2.45rem]">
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
                          className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#EAF6F0] hover:bg-[#D7EFE3] text-[#087F5B] text-xs font-semibold inline-flex items-center justify-center text-center whitespace-nowrap transition-colors"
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
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#17352B]">
                  Recommended Professionals
                </h2>
                {verifiedTechniciansWithDistance.length > 0 && (
                  <span className="text-xs text-slate-500 tabular-nums">
                    {verifiedTechniciansWithDistance.length} verified
                  </span>
                )}
              </div>

              {verifiedTechniciansWithDistance.length === 0 ? (
                <div className="bg-white rounded-2xl border border-[#087F5B]/10 px-6 py-7 text-center shadow-2xs flex flex-col items-center">
                  <div className="w-11 h-11 rounded-2xl bg-[#EAF6F0] text-[#087F5B] flex items-center justify-center mb-3">
                    <ShieldCheck className="w-5 h-5" />
                  </div>
                  <p className="text-sm font-semibold text-[#17352B]">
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
                      className="bg-white rounded-2xl border border-[#087F5B]/10 p-4 shadow-2xs flex flex-col justify-between gap-3.5"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <UserAvatar
                          name={tech.fullName}
                          imageUrl={tech.profilePicture}
                          size="md"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <p className="text-sm font-bold text-[#17352B] truncate">
                              {tech.fullName}
                            </p>
                            <span className="inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#087F5B]">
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
                            <span className="capitalize font-medium text-[#17352B]">
                              {tech.availability}
                            </span>
                            {typeof distanceKm === 'number' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-[#087F5B] font-semibold">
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
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl border border-[#087F5B]/20 hover:bg-[#EAF6F0]/60 text-xs font-semibold text-[#17352B] inline-flex items-center justify-center text-center whitespace-nowrap transition-colors"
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
                    <h2 className="font-display text-sm font-semibold text-[#17352B]">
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
                  className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs font-semibold min-h-[42px] inline-flex items-center justify-center text-center whitespace-nowrap shrink-0"
                >
                  Rate &amp; Review
                </button>
              </section>
            )}

            {/* 8. Recent Bookings (hidden gracefully when customer has 0 bookings) */}
            {customerRequests.length > 0 && (
              <section aria-label="Recent Bookings" className="space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-display text-base sm:text-lg font-semibold text-[#17352B]">
                    Recent Bookings
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('requests')}
                    className="text-xs font-semibold text-[#087F5B] hover:text-[#066749] inline-flex items-center gap-0.5 min-h-[40px] whitespace-nowrap shrink-0"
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
                        className="bg-white rounded-2xl border border-[#087F5B]/10 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[#087F5B]">
                              {LIFECYCLE_LABELS[req.status]}
                            </span>
                            <span aria-hidden="true" className="text-slate-300">·</span>
                            <span className="font-mono text-slate-500">{req.id}</span>
                          </div>
                          <h3 className="font-display text-base font-semibold text-[#17352B]">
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

                        <button
                          type="button"
                          onClick={() => {
                            if (req.status === 'searching' || req.status === 'submitted') {
                              openTechnicianQuotationsScreen(req.id, 'home');
                            } else {
                              setTrackedRequestId(req.id);
                            }
                          }}
                          className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs font-semibold inline-flex items-center justify-center text-center whitespace-nowrap shrink-0 transition-colors"
                        >
                          {req.status === 'searching' || req.status === 'submitted'
                            ? openOffersCount > 0
                              ? `View Offers (${openOffersCount})`
                              : 'View Quotations'
                            : 'View Details'}
                        </button>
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
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#17352B]">
                  My Bookings &amp; History
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 font-normal mt-1">
                  Compare technician rate offers, track live arrival, or rate completed repairs.
                </p>
              </div>

              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
                <div className="grid grid-cols-2 sm:inline-flex items-center gap-1 p-1 bg-[#EAF6F0] rounded-xl">
                  <button
                    type="button"
                    onClick={() => setRequestViewFilter('active')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center text-center min-h-[40px] ${
                      requestViewFilter === 'active'
                        ? 'bg-white text-[#087F5B] shadow-xs'
                        : 'text-[#17352B]/75 hover:text-[#17352B]'
                    }`}
                  >
                    Active ({activeRequests.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setRequestViewFilter('history')}
                    className={`px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors inline-flex items-center justify-center text-center min-h-[40px] ${
                      requestViewFilter === 'history'
                        ? 'bg-white text-[#087F5B] shadow-xs'
                        : 'text-[#17352B]/75 hover:text-[#17352B]'
                    }`}
                  >
                    History ({completedRequests.length})
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => openCreateRequest()}
                  className="px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center whitespace-nowrap shrink-0"
                >
                  + New Booking
                </button>
              </div>
            </div>

            {requestViewFilter === 'active' ? (
              activeRequests.length === 0 ? (
                <div className="bg-white rounded-2xl border border-[#087F5B]/12 p-10 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#17352B]">No active repair bookings</p>
                  <p className="text-xs text-slate-500">
                    Need an electrician, plumber, AC service, or carpenter? Submit a request in under a minute.
                  </p>
                  <button
                    type="button"
                    onClick={() => openCreateRequest()}
                    className="px-5 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs font-semibold"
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
                        className="bg-white rounded-2xl border border-[#087F5B]/10 p-6 space-y-4 shadow-2xs"
                      >
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <p className="text-xs text-slate-500 font-mono">
                              {req.id} · <span className="font-sans">{CATEGORY_SHORT_LABELS[req.categoryId]}</span> ·{' '}
                              <span className="font-sans capitalize">{req.urgency} priority</span>
                            </p>
                            <h2 className="font-display text-lg font-semibold text-[#17352B] mt-1">
                              {req.problemName}
                            </h2>
                          </div>
                          <span className="text-xs font-semibold text-[#087F5B]">
                            {LIFECYCLE_LABELS[req.status]}
                          </span>
                        </div>

                        <p className="text-sm text-slate-600">{req.description}</p>

                        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
                          <span className="inline-flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-[#087F5B]" />
                            {req.area}
                          </span>
                          {req.assignedTechnicianName && (
                            <span className="inline-flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5 text-[#087F5B]" />
                              Technician: {req.assignedTechnicianName}
                            </span>
                          )}
                          {req.agreedRate && (
                            <span className="inline-flex items-center gap-1.5 font-semibold text-[#087F5B] tabular-nums">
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
                            <span className="text-xs font-semibold text-[#087F5B] tabular-nums">
                              {openOffersCount} technician rate offer{openOffersCount > 1 ? 's' : ''} ready to review &amp; negotiate
                            </span>
                          ) : (
                            <span className="text-xs text-slate-500">
                              Stage {req.statusHistory.length} recorded updates
                            </span>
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
                            className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center"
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
                    );
                  })}
                </div>
              )
            ) : completedRequests.length === 0 && customerHistory.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#087F5B]/12 p-10 text-center">
                <p className="text-sm font-semibold text-[#17352B]">No completed services yet</p>
                <p className="text-xs text-slate-500 mt-1">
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
                      className="bg-white rounded-2xl border border-[#087F5B]/10 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-2xs"
                    >
                      <div className="space-y-1.5">
                        <p className="font-mono text-xs text-slate-500">
                          {req.id} · <span className="font-sans">{CATEGORY_SHORT_LABELS[req.categoryId]}</span> ·{' '}
                          <span className="font-sans">{new Date(req.updatedAt).toLocaleDateString()}</span>
                        </p>
                        <h2 className="font-display text-lg font-semibold text-[#17352B]">
                          {req.problemName}
                        </h2>
                        <p className="text-xs sm:text-[13px] text-slate-600 font-normal">
                          Technician: {req.assignedTechnicianName || 'Assigned Specialist'} · {req.area}
                        </p>
                        {reqReview ? (
                          <div className="flex items-center gap-2 pt-1">
                            <StarRatingDisplay rating={reqReview.rating} />
                            <span className="text-xs font-medium text-[#087F5B]">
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
                          <p className="font-display text-lg font-bold text-[#087F5B] tabular-nums">
                            {formatPKR(req.estimate?.totalCost ?? req.agreedRate ?? 0)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setTrackedRequestId(req.id)}
                          className={`w-full sm:w-auto px-4 py-2.5 rounded-xl text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center ${
                            !reqReview && req.assignedTechnicianId
                              ? 'bg-[#087F5B] hover:bg-[#066749] text-white'
                              : 'border border-[#087F5B]/25 hover:bg-[#EAF6F0]/60 text-[#17352B]'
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
          <div className="max-w-2xl mx-auto space-y-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#17352B]">
                  Notifications
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 mt-1">
                  Updates on technician rate offers, booking status, and estimates.
                </p>
              </div>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={markAllNotificationsRead}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#EAF6F0] hover:bg-[#D7EFE3] text-[#087F5B] text-xs font-semibold min-h-[40px] shrink-0"
                >
                  <CheckCheck className="w-4 h-4 shrink-0" />
                  <span>Mark all read</span>
                </button>
              )}
            </div>

            {userNotifications.length === 0 ? (
              <div className="bg-white rounded-2xl border border-[#087F5B]/12 p-10 text-center">
                <p className="text-sm font-semibold text-[#17352B]">No notifications yet</p>
                <p className="text-xs text-slate-500 mt-1">
                  Updates about your service requests, rate offers, and technicians will appear here.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-[#087F5B]/10 divide-y divide-slate-100 overflow-hidden shadow-2xs">
                {userNotifications.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => markNotificationRead(item.id)}
                    className={`w-full text-left px-5 py-4 transition-colors hover:bg-slate-50 ${
                      item.read ? 'bg-white' : 'bg-[#EAF6F0]/60'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <p
                        className={`text-sm ${
                          item.read ? 'font-medium text-slate-800' : 'font-semibold text-[#17352B]'
                        }`}
                      >
                        {item.title}
                      </p>
                      <span
                        className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                          item.read ? 'text-slate-400' : 'text-[#087F5B]'
                        }`}
                      >
                        {item.read ? 'Read' : 'New'}
                      </span>
                    </div>
                    <p className="text-xs sm:text-[13px] text-slate-600 font-normal mt-1 leading-relaxed">
                      {item.message}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-2 tabular-nums">
                      {formatNotifTime(item.createdAt)}
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {activeTab === 'profile' && (
          <div className="max-w-2xl mx-auto space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#17352B]">
                  Customer Profile
                </h1>
                <p className="text-xs sm:text-sm text-slate-600 font-normal mt-1">
                  Manage your profile picture, mobile number, and residential service area.
                </p>
              </div>
              <button
                type="button"
                onClick={logout}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 min-h-[42px]"
              >
                <LogOut className="w-4 h-4 shrink-0" />
                <span>Sign Out</span>
              </button>
            </div>

            <ProfilePictureUploader
              name={customer.fullName}
              imageUrl={customer.profilePicture}
              subtitle="Visible to technicians and support administrators when your service request is active."
              onChange={(nextUrl) => {
                const res = updateProfilePicture(nextUrl);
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
              onSubmit={handleSaveProfile}
              className="bg-white rounded-2xl border border-[#087F5B]/12 p-6 space-y-4 shadow-2xs"
            >
              {profileFeedback && (
                <div
                  className={`p-3 rounded-xl text-xs font-medium ${
                    profileFeedback.ok
                      ? 'bg-[#EAF6F0] text-[#17352B] border border-[#087F5B]/20'
                      : 'bg-red-50 text-red-800 border border-red-200'
                  }`}
                >
                  {profileFeedback.text}
                </div>
              )}

              <div>
                <label htmlFor="cust-name" className="block text-xs font-semibold text-[#17352B] mb-1.5">
                  Full Name
                </label>
                <input
                  id="cust-name"
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                />
              </div>

              <div className="p-4 rounded-2xl bg-[#EAF6F0]/60 border border-[#087F5B]/15 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold text-[#17352B] inline-flex items-center gap-1.5">
                      <MapPin className="w-4 h-4 text-[#087F5B] shrink-0" />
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
                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#066749] disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 min-h-[44px] shrink-0 text-center"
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
                  <label htmlFor="cust-phone" className="block text-xs font-semibold text-[#17352B] mb-1.5">
                    Mobile Number
                  </label>
                  <input
                    id="cust-phone"
                    type="tel"
                    value={profilePhone}
                    onChange={(e) => setProfilePhone(e.target.value)}
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                  />
                </div>
                <div>
                  <label htmlFor="cust-area" className="block text-xs font-semibold text-[#17352B] mb-1.5">
                    City &amp; Area
                  </label>
                  <input
                    id="cust-area"
                    type="text"
                    required
                    value={profileArea}
                    onChange={(e) => setProfileArea(e.target.value)}
                    placeholder="Enter your area and city or tap Track Address"
                    className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="cust-address" className="block text-xs font-semibold text-[#17352B] mb-1.5">
                  Home Street Address
                </label>
                <input
                  id="cust-address"
                  type="text"
                  value={profileAddress}
                  onChange={(e) => setProfileAddress(e.target.value)}
                  placeholder="Street, block, or house number"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
                />
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
                <span className="text-xs text-slate-500 text-center sm:text-left">{customer.email}</span>
                <button
                  type="submit"
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs sm:text-sm font-semibold min-h-[44px] inline-flex items-center justify-center text-center"
                >
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        )}
      </main>
        </>
      )}

      {/* 9. Fixed Mobile Bottom Navigation Bar */}
      <nav
        aria-label="Customer bottom navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 min-h-[64px] bg-white/95 backdrop-blur-md border-t border-[#087F5B]/10 grid grid-cols-4 items-center px-1 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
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
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              className={`relative flex flex-col items-center justify-center text-center min-h-[48px] px-0.5 rounded-xl transition-colors ${
                active ? 'text-[#087F5B]' : 'text-slate-500 hover:text-[#17352B]'
              }`}
            >
              <span className="relative inline-flex">
                <Icon className={`w-5 h-5 shrink-0 ${active ? 'stroke-[2.4]' : 'stroke-[1.8]'}`} />
                {item.id === 'notifications' && unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1.5 min-w-[14px] h-[14px] px-0.5 rounded-full bg-[#087F5B] text-white text-[9px] font-bold flex items-center justify-center tabular-nums">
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
            onSubmit={handleSaveLocationModal}
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-[#17352B]">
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
                    ? 'bg-[#EAF6F0] text-[#17352B] border border-[#087F5B]/20'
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
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#EAF6F0] hover:bg-[#D7EFE3] border border-[#087F5B]/20 text-[#087F5B] text-xs font-semibold inline-flex items-center justify-center gap-2"
            >
              <LocateFixed className="w-4 h-4 shrink-0" />
              <span>
                {locationDetecting || geo.status === 'locating'
                  ? 'Detecting Location...'
                  : 'Use Current GPS Location'}
              </span>
            </button>

            <div>
              <label htmlFor="loc-area" className="block text-xs font-semibold text-[#17352B] mb-1.5">
                City &amp; Area
              </label>
              <input
                id="loc-area"
                type="text"
                required
                value={locationAreaInput}
                onChange={(e) => setLocationAreaInput(e.target.value)}
                placeholder="e.g., DHA Phase 5, Lahore"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
              />
            </div>

            <div>
              <label htmlFor="loc-address" className="block text-xs font-semibold text-[#17352B] mb-1.5">
                Street / House Address (Optional)
              </label>
              <input
                id="loc-address"
                type="text"
                value={locationAddressInput}
                onChange={(e) => setLocationAddressInput(e.target.value)}
                placeholder="House, street, or sector"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#087F5B]"
              />
            </div>

            <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setLocationModalOpen(false)}
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs font-semibold"
              >
                Save Location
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
                  <h2 className="font-display text-xl font-semibold text-[#17352B]">
                    {selectedTechnician.fullName}
                  </h2>
                  <p className="text-xs sm:text-[13px] text-slate-500 font-normal mt-0.5">
                    {selectedTechnician.area} · {selectedTechnician.experienceYears} yrs experience
                  </p>
                  <p className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#087F5B] mt-1">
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

            <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-[#EAF6F0]/60 border border-[#087F5B]/15 text-center">
              <div>
                <p className="text-xs text-slate-500">Experience</p>
                <p className="font-display text-base font-bold text-[#17352B] tabular-nums mt-0.5">
                  {selectedTechnician.experienceYears} yrs
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Rating</p>
                <p className="font-display text-base font-bold text-[#17352B] tabular-nums mt-0.5 inline-flex items-center gap-1">
                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
                  {selectedTechnician.reviewCount > 0
                    ? `${selectedTechnician.rating.toFixed(1)} (${selectedTechnician.reviewCount})`
                    : 'New'}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Completed</p>
                <p className="font-display text-base font-bold text-[#17352B] tabular-nums mt-0.5">
                  {selectedTechnician.completedJobsCount}
                </p>
              </div>
            </div>

            <div>
              <h3 className="font-display text-xs sm:text-sm font-semibold text-[#17352B] mb-1.5">
                About Technician
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed">
                {selectedTechnician.bio}
              </p>
            </div>

            <div>
              <h3 className="font-display text-xs sm:text-sm font-semibold text-[#17352B] mb-1.5">
                Specialties
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 font-normal">
                {selectedTechnician.skills.join(' · ')}
              </p>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-semibold text-[#17352B]">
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
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#087F5B] hover:bg-[#066749] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center text-center"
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
