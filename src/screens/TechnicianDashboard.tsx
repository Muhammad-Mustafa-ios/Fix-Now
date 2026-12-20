import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Bell,
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Database,
  IdCard,
  LayoutDashboard,
  LocateFixed,
  MapPin,
  MessageSquare,
  Navigation,
  ShieldCheck,
  Star,
  Trash2,
  Upload,
  User,
  XCircle,
} from 'lucide-react';
import { AppShell, NavDestination } from '../components/AppShell';
import { BookingConversationModal } from '../components/BookingConversationModal';
import { GpsMapMarkerItem, LiveGpsMap } from '../components/LiveGpsMap';
import { PasswordUpdateCard } from '../components/PasswordUpdateCard';
import { ProfilePictureUploader } from '../components/ProfilePictureUploader';
import { TechnicianJobModal } from '../components/TechnicianJobModal';
import { ReviewListItem, StarRatingDisplay } from '../components/TechnicianReviewCard';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { formatPKR } from '../data/servicesCatalog';
import { useGeolocation } from '../hooks/useGeolocation';
import { reverseGeocodeAddress } from '../services/mapsGroundingClient';
import { TechnicianNavigationScreen } from './TechnicianNavigationScreen';
import { TechnicianMessagesScreen } from './TechnicianMessagesScreen';
import { TechnicianNotificationsScreen } from './TechnicianNotificationsScreen';
import { AppNotification, AvailabilityStatus, JobAssignment, ServiceRequest, Technician, TechnicianTab } from '../types/fixnow';
import { formatCnicInput, maskCnic } from '../utils/cnic';
import { calculateHaversineKm, estimateTravelMinutes, formatCoordinates, formatDistanceKm } from '../utils/geo';
import { processImageUpload } from '../utils/imageUpload';

const TECHNICIAN_NAV: NavDestination[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'offers', label: 'Job Offers', icon: Briefcase },
  { id: 'active', label: 'My Jobs', icon: ClipboardCheck },
  { id: 'messages', label: 'Messages', mobileLabel: 'Chat', icon: MessageSquare },
  { id: 'notifications', label: 'Alerts', icon: Bell },
  { id: 'profile', label: 'Profile', icon: User },
];

export const TechnicianDashboard: React.FC = () => {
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
    setTechnicianAvailability,
    updateProfile,
    updateProfilePicture,
    submitVerificationRequest,
    updateLocation,
    submitTechnicianRateOffer,
    respondToJobOffer,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  } = useAuth();
  const technician = currentUser as Technician;

  const geo = useGeolocation({
    onLocationUpdate: (loc) => {
      void updateLocation(loc);
    },
  });

  const [activeTab, setActiveTab] = useState<TechnicianTab>('dashboard');
  const [jobsSegment, setJobsSegment] = useState<'active' | 'history'>('active');
  const [availabilityError, setAvailabilityError] = useState<string | null>(null);
  const [offerFeedback, setOfferFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [offerRates, setOfferRates] = useState<Record<string, string>>({});
  const [offerNotes, setOfferNotes] = useState<Record<string, string>>({});
  const [rejectingOfferId, setRejectingOfferId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const [navigatingJobId, setNavigatingJobId] = useState<string | null>(null);
  const [conversationBookingId, setConversationBookingId] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | undefined>();
  const [messagesRefreshVersion, setMessagesRefreshVersion] = useState(0);
  const [messageUnreadCount, setMessageUnreadCount] = useState(0);

  const [profileName, setProfileName] = useState(technician.fullName);
  const [profilePhone, setProfilePhone] = useState(technician.phone);
  const [profileArea, setProfileArea] = useState(technician.area);
  const [profileRate, setProfileRate] = useState(String(technician.hourlyRate));
  const [profileBio, setProfileBio] = useState(technician.bio);
  const [trackingAddress, setTrackingAddress] = useState(false);
  const [availabilityBusy, setAvailabilityBusy] = useState(false);
  const [offerActionBusyId, setOfferActionBusyId] = useState<string | null>(null);
  const [profileSaving, setProfileSaving] = useState(false);
  const [cnicSubmitting, setCnicSubmitting] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const cnicFileRef = useRef<HTMLInputElement | null>(null);
  const [cnicInput, setCnicInput] = useState(technician.cnicNumber || '');
  const [cnicImageData, setCnicImageData] = useState<string | undefined>(technician.cnicImage);
  const [cnicNote, setCnicNote] = useState('');
  const [cnicUploadBusy, setCnicUploadBusy] = useState(false);
  const [cnicFeedback, setCnicFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const pendingOffers = useMemo(() => {
    return dbState.assignments
      .filter(
        (a) =>
          a.technicianId === technician.id &&
          (a.status === 'offered' || a.status === 'rate_offered')
      )
      .map((asn) => ({
        assignment: asn,
        request: dbState.requests.find((r) => r.id === asn.requestId),
      }))
      .filter((item): item is { assignment: JobAssignment; request: ServiceRequest } =>
        Boolean(
          item.request &&
            item.request.status === 'searching' &&
            !item.request.assignedTechnicianId
        )
      );
  }, [dbState.assignments, dbState.requests, technician.id]);

  const rejectedOffers = useMemo(() => {
    return dbState.assignments
      .filter((a) => a.technicianId === technician.id && a.status === 'rejected')
      .map((asn) => ({
        assignment: asn,
        request: dbState.requests.find((r) => r.id === asn.requestId),
      }));
  }, [dbState.assignments, dbState.requests, technician.id]);

  const assignedJobs = useMemo(
    () => dbState.requests.filter((r) => r.assignedTechnicianId === technician.id),
    [dbState.requests, technician.id]
  );

  const activeJobs = assignedJobs.filter(
    (r) => r.status !== 'completed' && r.status !== 'cancelled'
  );
  const completedJobs = assignedJobs.filter((r) => r.status === 'completed');
  const conversationBooking = conversationBookingId
    ? assignedJobs.find((job) => job.id === conversationBookingId) ?? null
    : null;
  const technicianNavItems = useMemo(
    () =>
      TECHNICIAN_NAV.map((item) =>
        item.id === 'messages' ? { ...item, badgeCount: messageUnreadCount } : item
      ),
    [messageUnreadCount]
  );

  const technicianReviews = useMemo(
    () => dbState.reviews.filter((r) => r.technicianId === technician.id),
    [dbState.reviews, technician.id]
  );

  const recordedServiceValue = useMemo(() => {
    const techHistory = dbState.history.filter((h) => h.technicianId === technician.id);
    return techHistory.reduce((acc, item) => acc + item.finalCost, 0);
  }, [dbState.history, technician.id]);

  const selectedJob = selectedJobId
    ? dbState.requests.find((r) => r.id === selectedJobId) ?? null
    : null;

  const techMapMarkers: GpsMapMarkerItem[] = useMemo(() => {
    const markers: GpsMapMarkerItem[] = [];
    if (technician.location) {
      markers.push({
        id: `tech-self-${technician.id}`,
        kind:
          technician.availability === 'online'
            ? 'technician_online'
            : technician.availability === 'busy'
              ? 'technician_busy'
              : 'technician_offline',
        position: { lat: technician.location.lat, lng: technician.location.lng },
        title: `${technician.fullName} (Your GPS)`,
        subtitle: `${technician.area} · ${technician.availability}`,
        updatedAt: technician.location.updatedAt,
      });
    }

    pendingOffers.forEach(({ request }) => {
      if (!request.location) return;
      const distKm = technician.location
        ? calculateHaversineKm(technician.location, request.location)
        : undefined;
      markers.push({
        id: `offer-req-${request.id}`,
        kind: 'request',
        position: { lat: request.location.lat, lng: request.location.lng },
        title: `Offer: ${request.problemName}`,
        subtitle: `${request.customerName} · ${request.area}`,
        distanceKm: distKm,
        updatedAt: request.location.updatedAt,
        actionLabel: 'Review Offer',
        onAction: () => setActiveTab('offers'),
      });
    });

    activeJobs.forEach((job) => {
      if (!job.location) return;
      const distKm = technician.location
        ? calculateHaversineKm(technician.location, job.location)
        : undefined;
      markers.push({
        id: `active-job-${job.id}`,
        kind: 'customer',
        position: { lat: job.location.lat, lng: job.location.lng },
        title: `Active: ${job.problemName}`,
        subtitle: `${job.customerName} · ${job.area}`,
        distanceKm: distKm,
        updatedAt: job.location.updatedAt,
        actionLabel: 'Open Job',
        onAction: () => setSelectedJobId(job.id),
      });
    });

    return markers;
  }, [activeJobs, pendingOffers, technician.area, technician.availability, technician.fullName, technician.id, technician.location]);

  const handleAvailabilityChange = async (next: AvailabilityStatus) => {
    if (availabilityBusy) return;
    setAvailabilityError(null);
    if (
      next !== 'offline' &&
      (technician.accountStatus === 'suspended' ||
        technician.verificationStatus !== 'verified')
    ) {
      setAvailabilityError('Only active, verified technicians can be available for assignments.');
      return;
    }
    setAvailabilityBusy(true);
    try {
      const res = await setTechnicianAvailability(next);
      if (res.error) {
        setAvailabilityError(res.error);
      }
    } finally {
      setAvailabilityBusy(false);
    }
  };

  const handleSendRateOffer = async (
    assignmentId: string,
    requestId: string,
    defaultAmount: number
  ) => {
    if (offerActionBusyId) return;
    setOfferFeedback(null);
    const raw =
      offerRates[assignmentId] !== undefined ? offerRates[assignmentId] : String(defaultAmount);
    const numericRate = Number(raw);
    if (Number.isNaN(numericRate) || numericRate < 500) {
      setOfferFeedback({ ok: false, text: 'Please enter a valid rate offer of at least Rs. 500.' });
      return;
    }
    setOfferActionBusyId(assignmentId);
    try {
      const res = await submitTechnicianRateOffer(assignmentId, numericRate, offerNotes[assignmentId]);
      if (res.error) {
        setOfferFeedback({ ok: false, text: res.error });
        return;
      }
      setRejectingOfferId(null);
      setOfferFeedback({
        ok: true,
        text: `Rate offer of ${formatPKR(numericRate)} sent for ${requestId}. The customer can now compare, negotiate, or select your offer.`,
      });
    } finally {
      setOfferActionBusyId(null);
    }
  };

  const handleAcceptOffer = async (assignmentId: string, requestId: string) => {
    if (offerActionBusyId) return;
    setOfferFeedback(null);
    setOfferActionBusyId(assignmentId);
    try {
      const res = await respondToJobOffer(assignmentId, 'accepted');
      if (res.error) {
        setOfferFeedback({ ok: false, text: res.error });
        return;
      }
      setRejectingOfferId(null);
      setRejectReason('');
      setOfferFeedback({
        ok: true,
        text: `Job ${requestId} accepted and added to your active queue.`,
      });
      setActiveTab('active');
      setJobsSegment('active');
      setSelectedJobId(requestId);
    } finally {
      setOfferActionBusyId(null);
    }
  };

  const handleConfirmRejectOffer = async (assignmentId: string, requestId: string) => {
    if (offerActionBusyId) return;
    setOfferFeedback(null);
    setOfferActionBusyId(assignmentId);
    try {
      const res = await respondToJobOffer(assignmentId, 'rejected', rejectReason);
      if (res.error) {
        setOfferFeedback({ ok: false, text: res.error });
        return;
      }
      setRejectingOfferId(null);
      setRejectReason('');
      setOfferFeedback({
        ok: true,
        text: `Offer for ${requestId} declined and returned to the nearby technician matching queue.`,
      });
    } finally {
      setOfferActionBusyId(null);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (profileSaving) return;
    const rate = Number(profileRate);
    if (Number.isNaN(rate) || rate < 500) {
      setProfileFeedback({ ok: false, text: 'Visit/hourly rate must be at least Rs. 500.' });
      return;
    }
    setProfileSaving(true);
    try {
      const res = await updateProfile({
        fullName: profileName,
        phone: profilePhone,
        area: profileArea,
        hourlyRate: rate,
        bio: profileBio,
      });
      if (res.error) {
        setProfileFeedback({ ok: false, text: res.error });
      } else {
        setProfileFeedback({ ok: true, text: 'Technician profile updated.' });
      }
    } finally {
      setProfileSaving(false);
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
      const nextArea = resolved.area || resolved.addressLine || resolved.formattedAddress;
      if (nextArea) {
        setProfileArea(nextArea);
      }
      setProfileFeedback({
        ok: true,
        text: `Address tracked: ${nextArea || 'Location detected'}. Tap Save Profile to keep this address.`,
      });
    } finally {
      setTrackingAddress(false);
    }
  };

  const handleCnicImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setCnicFeedback(null);
    setCnicUploadBusy(true);
    const res = await processImageUpload(file, { maxDimension: 900, quality: 0.82 });
    setCnicUploadBusy(false);

    if (res.error) {
      setCnicFeedback({ ok: false, text: res.error });
      return;
    }
    if (res.dataUrl) {
      setCnicImageData(res.dataUrl);
    }
  };

  const handleSubmitCnicVerification = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cnicSubmitting) return;
    setCnicFeedback(null);
    setCnicSubmitting(true);
    try {
      const res = await submitVerificationRequest({
        cnicNumber: cnicInput,
        cnicImage: cnicImageData ?? null,
        note: cnicNote,
      });
      if (res.error) {
        setCnicFeedback({ ok: false, text: res.error });
        return;
      }
      setCnicNote('');
      setCnicFeedback({
        ok: true,
        text: 'CNIC verification request sent to the Administrator Console for review.',
      });
    } finally {
      setCnicSubmitting(false);
    }
  };

  const handleOpenTechnicianNotification = (item: AppNotification) => {
    void markNotificationRead(item.id);

    if (item.actionRoute === 'tech_profile' || item.eventType === 'verification_status_updated') {
      setActiveTab('profile');
      return;
    }

    if (
      item.actionRoute === 'tech_offers' ||
      item.eventType === 'nearby_service_request' ||
      item.eventType === 'new_booking_assignment' ||
      item.eventType === 'customer_counter_offer' ||
      item.eventType === 'customer_cancelled_booking'
    ) {
      setActiveTab('offers');
      return;
    }

    if (item.actionRoute === 'tech_navigate' && item.requestId) {
      setNavigatingJobId(item.requestId);
      setActiveTab('navigate');
      return;
    }

    if (item.requestId) {
      setActiveTab('active');
      const matchingJob = dbState.requests.find((r) => r.id === item.requestId);
      setJobsSegment(matchingJob?.status === 'completed' ? 'history' : 'active');
      if (matchingJob) {
        setSelectedJobId(matchingJob.id);
      }
    }
  };

  const primaryCtaLabel =
    pendingOffers.length > 0 ? `Job Offers (${pendingOffers.length})` : 'Job Offers';

  return (
    <AppShell
      roleLabel="Technician Portal"
      navItems={technicianNavItems}
      activeNavId={activeTab}
      onSelectNav={(id) => setActiveTab(id as TechnicianTab)}
      primaryActionLabel={primaryCtaLabel}
      onPrimaryAction={() => setActiveTab('offers')}
      onOpenNotificationsPage={() => setActiveTab('notifications')}
      onSelectNotification={handleOpenTechnicianNotification}
    >
      {activeTab === 'dashboard' && (
        <div className="space-y-6">
          {technician.accountStatus === 'suspended' && (
            <div
              className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-950"
              role="alert"
            >
              <p className="text-sm font-semibold">Technician account suspended</p>
              <p className="text-xs text-rose-800 mt-1">
                You cannot receive new assignments while the account is suspended. Contact FixNow administration if you need assistance.
              </p>
            </div>
          )}

          {technician.verificationStatus !== 'verified' &&
            technician.accountStatus !== 'suspended' && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-950">
              <div className="flex items-start gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-semibold">
                    CNIC & Credential Verification:{' '}
                    <span className="capitalize">{technician.verificationStatus}</span>
                    {technician.cnicNumber ? ` · ${maskCnic(technician.cnicNumber)}` : ''}
                  </p>
                  <p className="text-xs text-amber-800 mt-1">
                    An administrator must verify your CNIC and trade skills before you can go Online or receive matched customer job offers.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('profile')}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-amber-900 hover:bg-amber-950 text-white text-xs font-semibold min-h-[42px] inline-flex items-center justify-center text-center shrink-0 self-start sm:self-center"
              >
                Review CNIC & Resubmit
              </button>
            </div>
          )}

          {/* Header & Availability Control */}
          <section className="bg-gradient-to-br from-[#0C4A23]/95 via-[#16803C]/92 to-[#1D9646]/95 backdrop-blur-md text-white rounded-3xl p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 shadow-sm">
            <div className="flex items-start gap-4">
              <UserAvatar
                name={technician.fullName}
                imageUrl={technician.profilePicture}
                size="lg"
                variant="dark"
              />
              <div>
                <p className="text-xs font-medium text-emerald-300">
                  {technician.categories
                    .map((c) =>
                      c === 'electrical'
                        ? 'Electrical'
                        : c === 'plumbing'
                          ? 'Plumbing'
                          : c === 'appliance'
                            ? 'Appliance & Cooling'
                            : 'Carpentry'
                    )
                    .join(' & ')}{' '}
                  Specialist · {technician.area}
                </p>
                <h1 className="font-display text-2xl sm:text-3xl font-bold mt-1.5">
                  {technician.fullName}
                </h1>
                <p className="text-xs text-slate-300 mt-2">
                  CNIC ({technician.cnicNumber ? maskCnic(technician.cnicNumber) : 'Missing'}):{' '}
                  <span className="capitalize font-semibold text-white">
                    {technician.verificationStatus}
                  </span>
                  {' · '}
                  Reliability:{' '}
                  <span className="tabular-nums font-semibold text-white">
                    {technician.reliabilityScore}%
                  </span>
                  {' · '}
                  Rating:{' '}
                  <span className="tabular-nums font-semibold text-white">
                    {technician.reviewCount > 0 ? `${technician.rating.toFixed(1)} ★` : 'New'}
                  </span>
                </p>
              </div>
            </div>

            <div className="bg-white/10 border border-white/15 rounded-2xl p-3">
              <p className="text-[11px] font-medium text-slate-300 mb-2 px-1">
                Availability Status
              </p>
              <div className="grid grid-cols-3 gap-1.5">
                {(['online', 'busy', 'offline'] as AvailabilityStatus[]).map((status) => {
                  const active = technician.availability === status;
                  return (
                    <button
                      key={status}
                      type="button"
                      disabled={
                        availabilityBusy ||
                        (status !== 'offline' &&
                          (technician.accountStatus === 'suspended' ||
                            technician.verificationStatus !== 'verified'))
                      }
                      onClick={() => void handleAvailabilityChange(status)}
                      className={`px-3 py-2 rounded-xl text-xs font-semibold capitalize transition-colors min-h-[42px] inline-flex items-center justify-center text-center disabled:opacity-60 ${
                        active
                          ? 'bg-[#22B14C] text-white shadow-xs'
                          : 'bg-white/5 text-slate-200 hover:bg-white/15'
                      }`}
                    >
                      {status}
                    </button>
                  );
                })}
              </div>
              {availabilityError && (
                <p className="text-[11px] text-amber-300 mt-2 px-1">{availabilityError}</p>
              )}

              <div className="mt-2.5 pt-2.5 border-t border-white/10 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={geo.status === 'locating'}
                  onClick={() => void geo.detectOnce()}
                  className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[42px] text-center"
                >
                  <LocateFixed className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                  <span>{geo.status === 'locating' ? 'Locating...' : 'Update GPS'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => (geo.isWatching ? geo.stopWatching() : geo.startWatching())}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 min-h-[42px] text-center ${
                    geo.isWatching
                      ? 'bg-[#22B14C] text-white shadow-xs'
                      : 'bg-white/10 hover:bg-white/20 text-slate-100'
                  }`}
                >
                  <Navigation className="w-3.5 h-3.5 shrink-0" />
                  <span>{geo.isWatching ? 'Live GPS: On' : 'Share Live GPS'}</span>
                </button>
              </div>
            </div>
          </section>

          {/* 4-Column Technician KPI Strip */}
          <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <button
              type="button"
              onClick={() => setActiveTab('offers')}
              className="text-left fixnow-glass-card rounded-2xl hover:border-emerald-600/50 p-5 transition-colors"
            >
              <p className="text-xs font-medium text-slate-600">Pending Offers</p>
              <p className="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                {pendingOffers.length}
              </p>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('active');
                setJobsSegment('active');
              }}
              className="text-left fixnow-glass-card rounded-2xl hover:border-emerald-600/50 p-5 transition-colors"
            >
              <p className="text-xs font-medium text-slate-600">Active Jobs</p>
              <p className="font-display text-2xl font-bold text-[#0B1B36] mt-1 tabular-nums">
                {activeJobs.length}
              </p>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveTab('active');
                setJobsSegment('history');
              }}
              className="text-left fixnow-glass-card rounded-2xl hover:border-emerald-600/50 p-5 transition-colors"
            >
              <p className="text-xs font-medium text-slate-600">Completed Jobs</p>
              <p className="font-display text-2xl font-bold text-slate-900 mt-1 tabular-nums">
                {technician.completedJobsCount}
              </p>
            </button>
            <div className="fixnow-glass-card rounded-2xl p-5">
              <p className="text-xs font-medium text-slate-600">Recorded Service Value</p>
              <p className="font-display text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                {formatPKR(recordedServiceValue)}
              </p>
              <p className="text-[10px] leading-relaxed text-slate-500 mt-1">
                Sum of loaded completed-job records; payout and settlement are not tracked.
              </p>
            </div>
          </section>

          {/* Pending Offers Quick Alert */}
          {pendingOffers.length > 0 && (
            <section className="fixnow-mint-glass border-emerald-600/30 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold text-emerald-800">
                  {pendingOffers.length} Incoming Matched Offer{pendingOffers.length > 1 ? 's' : ''}
                </p>
                <p className="text-sm font-bold text-[#0B1B36] mt-0.5">
                  {pendingOffers[0].request.problemName} · {pendingOffers[0].request.area} (
                  {pendingOffers[0].assignment.matchingScore}% match)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('offers')}
                className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs sm:text-sm font-bold shadow-xs inline-flex items-center justify-center gap-1.5 min-h-[44px] text-center shrink-0 transition-colors"
              >
                <span>Review Job Offers</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </section>
          )}

          {/* Live GPS Coverage & Job Map */}
          <section className="fixnow-glass-card rounded-2xl p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                  Live GPS Coverage & Job Map
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
                  {technician.location
                    ? `Your live GPS: ${formatCoordinates(technician.location.lat, technician.location.lng)} · Customers see your proximity for nearby job offers.`
                    : 'Update your GPS or tap the map below so nearby customers can match with you.'}
                </p>
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {pendingOffers.filter((o) => Boolean(o.request.location)).length} offer pins ·{' '}
                {activeJobs.filter((j) => Boolean(j.location)).length} active job pins
              </span>
            </div>

            {geo.error && (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                {geo.error}
              </div>
            )}

            <LiveGpsMap
              markers={techMapMarkers}
              center={technician.location ? { lat: technician.location.lat, lng: technician.location.lng } : null}
              interactivePinMode
              onPickLocation={(coords) => {
                void updateLocation({
                  lat: coords.lat,
                  lng: coords.lng,
                  updatedAt: new Date().toISOString(),
                  source: 'map_pin',
                });
              }}
              heightClassName="h-[280px] sm:h-[330px]"
              focusKey={`tech-dash-${technician.id}`}
            />

            <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-700" /> Your Location (T)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-rose-700" /> Pending Offer (R)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#0B1B36]" /> Active Customer Job (C)
              </span>
            </div>
          </section>

          {/* Skills & Active Assignment Preview */}
          <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 fixnow-glass-card rounded-2xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                  Registered Trade Skills
                </h2>
                <ShieldCheck className="w-5 h-5 text-emerald-700" />
              </div>
              <p className="text-xs sm:text-sm text-slate-600 font-normal leading-relaxed">{technician.bio}</p>
              <div className="pt-3 border-t border-emerald-950/10 space-y-2 text-xs">
                <p className="text-slate-500">
                  Skills:{' '}
                  <span className="font-medium text-slate-900">
                    {technician.skills.join(' · ')}
                  </span>
                </p>
                <p className="text-slate-500 tabular-nums">
                  Standard Visit Rate:{' '}
                  <span className="font-medium text-slate-900">
                    {formatPKR(technician.hourlyRate)}
                  </span>
                </p>
                <p className="text-slate-500 tabular-nums">
                  Experience:{' '}
                  <span className="font-medium text-slate-900">
                    {technician.experienceYears} years
                  </span>
                </p>
              </div>
            </div>

            <div className="lg:col-span-7 fixnow-glass-card rounded-2xl p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                  Active Repair Jobs
                </h2>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('active');
                    setJobsSegment('active');
                  }}
                  className="text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  Open Job Queue
                </button>
              </div>

              {activeJobs.length === 0 ? (
                <div className="py-8 text-center">
                  <p className="text-sm font-medium text-slate-700">No active jobs assigned</p>
                  <p className="text-xs text-slate-500 mt-1">
                    Check Job Offers or stay Online while verified to accept incoming requests.
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {activeJobs.map((job) => {
                    const distKm =
                      technician.location && job.location
                        ? calculateHaversineKm(technician.location, job.location)
                        : null;
                    return (
                      <button
                        key={job.id}
                        type="button"
                        onClick={() => setSelectedJobId(job.id)}
                        className="w-full text-left p-4 rounded-xl fixnow-transparent-card hover:bg-[#DCFCE7]/55 hover:border-emerald-600/45 transition-colors"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-slate-700">
                            {job.id}
                          </span>
                          <span className="text-xs font-semibold text-emerald-700 capitalize">
                            {job.urgency} · {job.status.replace('_', ' ')}
                          </span>
                        </div>
                        <p className="text-sm font-semibold text-slate-900 mt-1.5">
                          {job.problemName} — {job.customerName}
                        </p>
                        <p className="text-xs text-slate-600 mt-1 line-clamp-2">{job.description}</p>
                        <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 pt-2 border-t border-slate-200/70">
                          <span className="text-xs text-slate-500 inline-flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5" />
                            {job.area}
                            {distKm !== null && (
                              <span className="font-semibold text-emerald-700 tabular-nums">
                                · {formatDistanceKm(distKm)}
                              </span>
                            )}
                          </span>
                          <span className="text-xs font-semibold text-[#0B1B36] inline-flex items-center gap-1">
                            Update Progress <ArrowRight className="w-3.5 h-3.5" />
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* Customer Reviews & Ratings */}
          <section className="fixnow-glass-card rounded-2xl p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base sm:text-lg font-semibold text-slate-900">
                  Customer Reviews & Ratings
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 font-normal mt-0.5">
                  Verified feedback submitted by customers after job completion.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {technician.reviewCount > 0 ? (
                  <>
                    <StarRatingDisplay rating={technician.rating} size="md" />
                    <span className="text-sm font-semibold text-[#0B1B36] tabular-nums">
                      {technician.rating.toFixed(1)} ({technician.reviewCount})
                    </span>
                  </>
                ) : (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500">
                    <Star className="w-3.5 h-3.5 text-slate-400" />
                    No reviews yet
                  </span>
                )}
              </div>
            </div>

            {technicianReviews.length === 0 ? (
              <div className="py-6 text-center rounded-xl fixnow-transparent-card">
                <p className="text-sm font-medium text-slate-700">No customer reviews received yet</p>
                <p className="text-xs text-slate-500 font-normal mt-1">
                  Customers can rate and review your workmanship as soon as a repair is marked completed.
                </p>
              </div>
            ) : (
              <div className="divide-y divide-emerald-950/10">
                {technicianReviews.slice(0, 5).map((review) => (
                  <ReviewListItem key={review.id} review={review} />
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {activeTab === 'offers' && (
        <div className="space-y-5">
          <div className="px-0.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0D3B20]">Job Offers</h1>
            <p className="text-xs sm:text-sm text-slate-600 font-normal mt-1">
              Send your PKR rate offer, respond to customer counter-offers, or decline to pass the request to other nearby specialists.
            </p>
          </div>

          {offerFeedback && (
            <div
              role="alert"
              className={`p-3.5 rounded-xl border text-xs font-medium flex items-start gap-2.5 ${
                offerFeedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {offerFeedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              )}
              <span>{offerFeedback.text}</span>
            </div>
          )}

          {(technician.verificationStatus !== 'verified' ||
            technician.accountStatus === 'suspended') && (
            <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                {technician.accountStatus === 'suspended'
                  ? 'Your account is suspended. You cannot send offers or accept new jobs.'
                  : <>Your verification is <strong className="capitalize">{technician.verificationStatus}</strong>. Only active, verified technicians can submit rate offers or accept jobs.</>}
              </span>
            </div>
          )}

          {pendingOffers.length === 0 ? (
            <div className="fixnow-glass-card rounded-2xl p-10 text-center space-y-2">
              <p className="text-sm font-semibold text-slate-800">No pending job offers</p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                Keep your availability set to Online in the dashboard header to receive matched residential repair requests in {technician.area}.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {pendingOffers.map(({ assignment, request }) => {
                const isRejecting = rejectingOfferId === assignment.id;
                const hasCounter =
                  assignment.negotiationStatus === 'customer_countered' &&
                  Boolean(assignment.customerCounterRate);
                const hasSentRate =
                  assignment.status === 'rate_offered' && Boolean(assignment.offeredRate);
                const suggestedDefault =
                  assignment.customerCounterRate ??
                  assignment.offeredRate ??
                  request.customerProposedRate ??
                  technician.hourlyRate ??
                  1200;
                const draftRate = offerRates[assignment.id] ?? String(suggestedDefault);
                const draftNote = offerNotes[assignment.id] ?? assignment.offerNote ?? '';

                return (
                  <div
                    key={assignment.id}
                    className="fixnow-glass-card rounded-2xl p-6 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="font-mono text-xs text-slate-500">
                          {request.id} · {assignment.id} ·{' '}
                          <span className="font-sans capitalize font-semibold text-slate-700">
                            {request.urgency} priority
                          </span>
                        </p>
                        <h2 className="font-display text-lg font-semibold text-[#0B1B36] mt-0.5">
                          {request.problemName}
                        </h2>
                      </div>
                      <span className="text-xs font-bold text-emerald-700 tabular-nums">
                        {assignment.matchingScore}% Compatibility Match
                      </span>
                    </div>

                    <p className="text-sm text-slate-700 leading-relaxed">{request.description}</p>

                    <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500">
                      <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                        <User className="w-3.5 h-3.5" />
                        Customer: {request.customerName}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <MapPin className="w-3.5 h-3.5" />
                        {request.addressLine
                          ? `${request.addressLine}, ${request.area}`
                          : request.area}
                      </span>
                      {technician.location && request.location && (() => {
                        const km = calculateHaversineKm(technician.location, request.location);
                        return (
                          <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 tabular-nums">
                            <Navigation className="w-3.5 h-3.5" />
                            {formatDistanceKm(km)} away (~{estimateTravelMinutes(km)} min)
                          </span>
                        );
                      })()}
                    </div>

                    {request.customerProposedRate && (
                      <div className="p-3 rounded-xl fixnow-transparent-card text-xs text-slate-700 flex flex-wrap items-center justify-between gap-2">
                        <span>Customer Target Budget</span>
                        <span className="font-display text-sm font-bold text-[#0B1B36] tabular-nums">
                          {formatPKR(request.customerProposedRate)}
                        </span>
                      </div>
                    )}

                    {hasSentRate && assignment.offeredRate && (
                      <div
                        className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                          hasCounter
                            ? 'bg-amber-50 border-amber-200 text-amber-950'
                            : 'bg-emerald-50/70 border-emerald-200 text-emerald-950'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold">
                            Your Offered Rate: {formatPKR(assignment.offeredRate)}
                          </span>
                          <span className="font-semibold">
                            {hasCounter ? 'Customer Countered' : 'Awaiting Customer Selection'}
                          </span>
                        </div>
                        {hasCounter && assignment.customerCounterRate && (
                          <p className="text-xs font-bold text-amber-900 tabular-nums pt-0.5">
                            Customer Counter-Offer: {formatPKR(assignment.customerCounterRate)}
                            {assignment.customerCounterNote
                              ? ` — "${assignment.customerCounterNote}"`
                              : ''}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Technician Rate Quote Input */}
                    <div className="p-4 rounded-xl fixnow-mint-glass space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor={`offer-rate-${assignment.id}`}
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            Your Rate Offer (PKR)
                          </label>
                          <input
                            id={`offer-rate-${assignment.id}`}
                            type="number"
                            min={500}
                            value={draftRate}
                            onChange={(e) =>
                              setOfferRates((prev) => ({
                                ...prev,
                                [assignment.id]: e.target.value,
                              }))
                            }
                            className="w-full h-10 px-3 rounded-xl fixnow-glass-input text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor={`offer-note-${assignment.id}`}
                            className="block text-xs font-semibold text-slate-700 mb-1"
                          >
                            Offer Note (Optional)
                          </label>
                          <input
                            id={`offer-note-${assignment.id}`}
                            type="text"
                            value={draftNote}
                            onChange={(e) =>
                              setOfferNotes((prev) => ({
                                ...prev,
                                [assignment.id]: e.target.value,
                              }))
                            }
                            placeholder="e.g., Covers visit & inspection"
                            className="w-full h-10 px-3 rounded-xl fixnow-glass-input text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                          />
                        </div>
                      </div>
                    </div>

                    {isRejecting && (
                      <div className="p-3.5 rounded-xl fixnow-transparent-card space-y-2">
                        <label
                          htmlFor={`reject-${assignment.id}`}
                          className="block text-xs font-semibold text-slate-700"
                        >
                          Rejection Reason (Optional — recorded in offer history)
                        </label>
                        <input
                          id={`reject-${assignment.id}`}
                          type="text"
                          value={rejectReason}
                          onChange={(e) => setRejectReason(e.target.value)}
                          placeholder="e.g., Currently on another site / outside immediate sector"
                          className="w-full h-10 px-3 rounded-xl fixnow-glass-input text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
                        />
                      </div>
                    )}

                    <div className="pt-2 flex flex-col-reverse sm:flex-row flex-wrap gap-2.5">
                      {!isRejecting ? (
                        <button
                          type="button"
                          onClick={() => {
                            setRejectingOfferId(assignment.id);
                            setRejectReason('');
                          }}
                          className="w-full sm:w-auto sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 text-center"
                        >
                          <XCircle className="w-4 h-4 shrink-0" />
                          <span>Decline Offer</span>
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => setRejectingOfferId(null)}
                            className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 rounded-xl border-[1.5px] border-[#16803C] bg-white text-[#0D3B20] hover:bg-[#DCFCE7] text-xs sm:text-sm font-semibold inline-flex items-center justify-center text-center"
                          >
                            Back
                          </button>
                          <button
                            type="button"
                            disabled={offerActionBusyId === assignment.id}
                            onClick={() => void handleConfirmRejectOffer(assignment.id, request.id)}
                            className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center text-center"
                          >
                            Confirm Decline &amp; Reassign
                          </button>
                        </>
                      )}

                      {hasCounter && assignment.customerCounterRate ? (
                        <>
                          <button
                            type="button"
                            disabled={offerActionBusyId === assignment.id}
                            onClick={() =>
                              void handleSendRateOffer(assignment.id, request.id, suggestedDefault)
                            }
                            className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#DCFCE7] disabled:opacity-60 border-[1.5px] border-[#16803C] text-[#0D3B20] text-xs sm:text-sm font-semibold inline-flex items-center justify-center text-center"
                          >
                            Send Revised Offer
                          </button>
                          <button
                            type="button"
                            disabled={offerActionBusyId === assignment.id}
                            onClick={() => void handleAcceptOffer(assignment.id, request.id)}
                            className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs inline-flex items-center justify-center gap-1.5 text-center"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>Accept Customer Rate ({formatPKR(assignment.customerCounterRate)})</span>
                          </button>
                        </>
                      ) : (
                        <>
                          {assignment.status === 'offered' && request.customerProposedRate && (
                            <button
                              type="button"
                              disabled={offerActionBusyId === assignment.id}
                              onClick={() => void handleAcceptOffer(assignment.id, request.id)}
                              className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-white hover:bg-[#DCFCE7] disabled:opacity-60 border-[1.5px] border-[#16803C] text-[#0D3B20] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 text-center"
                            >
                              <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16803C]" />
                              <span>Accept Budget ({formatPKR(request.customerProposedRate)})</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={offerActionBusyId === assignment.id}
                            onClick={() =>
                              void handleSendRateOffer(assignment.id, request.id, suggestedDefault)
                            }
                            className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs inline-flex items-center justify-center gap-1.5 text-center"
                          >
                            <CheckCircle2 className="w-4 h-4 shrink-0" />
                            <span>{hasSentRate ? 'Update Rate Offer' : 'Send Rate Offer'}</span>
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeTab === 'active' && (
        <div className="space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-0.5">
            <div>
              <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0D3B20]">
                My Jobs & History
              </h1>
              <p className="text-xs sm:text-sm text-slate-600 font-normal mt-1">
                Advance job stages, submit PKR cost estimates, and review completed or rejected offers.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:inline-flex rounded-xl fixnow-glass-card p-1 w-full sm:w-auto self-start">
              <button
                type="button"
                onClick={() => setJobsSegment('active')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold min-h-[40px] inline-flex items-center justify-center text-center ${
                  jobsSegment === 'active'
                    ? 'bg-[#16803C] text-white shadow-xs'
                    : 'text-[#143321] hover:bg-[#DCFCE7]/60'
                }`}
              >
                Active ({activeJobs.length})
              </button>
              <button
                type="button"
                onClick={() => setJobsSegment('history')}
                className={`px-3.5 py-2 rounded-lg text-xs font-semibold min-h-[40px] inline-flex items-center justify-center text-center ${
                  jobsSegment === 'history'
                    ? 'bg-[#16803C] text-white shadow-xs'
                    : 'text-[#143321] hover:bg-[#DCFCE7]/60'
                }`}
              >
                History ({completedJobs.length + rejectedOffers.length})
              </button>
            </div>
          </div>

          {offerFeedback && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>{offerFeedback.text}</span>
            </div>
          )}

          {jobsSegment === 'active' ? (
            activeJobs.length === 0 ? (
              <div className="fixnow-glass-card rounded-2xl p-10 text-center space-y-2">
                <p className="text-sm font-semibold text-slate-800">No active jobs in progress</p>
                <p className="text-xs text-slate-500">
                  Accept a matched offer from Job Offers to begin work.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                {activeJobs.map((job) => (
                  <div
                    key={job.id}
                    className="fixnow-glass-card rounded-2xl p-6 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <span className="font-mono text-xs text-slate-500">{job.id}</span>
                        <h2 className="font-display text-lg font-semibold text-[#0B1B36]">
                          {job.problemName}
                        </h2>
                      </div>
                      <span className="text-xs font-semibold text-emerald-700 capitalize">
                        {job.status.replace('_', ' ')}
                      </span>
                    </div>

                    <p className="text-sm text-slate-600">{job.description}</p>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
                      <p className="text-xs text-slate-500">
                        Customer: <span className="font-medium text-slate-800">{job.customerName}</span> ·{' '}
                        {job.area} · Priority: <span className="capitalize">{job.urgency}</span>
                        {job.agreedRate && (
                          <span className="font-semibold text-emerald-700 tabular-nums">
                            {' '}· Agreed: {formatPKR(job.agreedRate)}
                          </span>
                        )}
                      </p>

                      <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => {
                            setNavigatingJobId(job.id);
                            setActiveTab('navigate');
                          }}
                          className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs sm:text-sm font-bold shadow-xs inline-flex items-center justify-center gap-1.5 min-h-[44px] text-center"
                        >
                          <Navigation className="w-3.5 h-3.5 shrink-0" />
                          <span>Navigate</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setSelectedJobId(job.id)}
                          className="flex-1 sm:flex-initial px-4 py-2.5 rounded-xl bg-white hover:bg-[#DCFCE7] border-[1.5px] border-[#16803C] text-[#0D3B20] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 min-h-[44px] text-center"
                        >
                          <span>
                            {job.status === 'arrived'
                              ? 'Submit PKR Estimate'
                              : 'Manage Job & Progress'}
                          </span>
                          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="space-y-6">
              {/* Completed Jobs */}
              <div className="space-y-3">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Completed Repairs ({completedJobs.length})
                </h2>
                {completedJobs.length === 0 ? (
                  <div className="fixnow-glass-card rounded-2xl p-6 text-xs text-slate-600">
                    No jobs completed in this session yet (historical count: {technician.completedJobsCount}).
                  </div>
                ) : (
                  <div className="space-y-3">
                    {completedJobs.map((job) => {
                      const jobReview =
                        job.review ?? dbState.reviews.find((r) => r.requestId === job.id);
                      return (
                        <button
                          key={job.id}
                          type="button"
                          onClick={() => setSelectedJobId(job.id)}
                          className="w-full text-left fixnow-glass-card rounded-2xl hover:border-emerald-600/45 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors"
                        >
                          <div>
                            <p className="font-mono text-xs text-slate-500">
                              {job.id} · {job.area}
                            </p>
                            <p className="text-sm font-semibold text-slate-900 mt-0.5">
                              {job.problemName} — {job.customerName}
                            </p>
                            <div className="flex flex-wrap items-center gap-3 mt-1">
                              <p className="text-xs text-slate-500 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" />
                                Completed {new Date(job.updatedAt).toLocaleDateString()}
                              </p>
                              {jobReview && (
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                                  <StarRatingDisplay rating={jobReview.rating} />
                                  {jobReview.rating}/5
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="sm:text-right">
                            <p className="font-display text-base font-bold text-emerald-700 tabular-nums">
                              {formatPKR(job.estimate?.totalCost ?? technician.hourlyRate)}
                            </p>
                            <span className="text-xs font-medium text-slate-500">View Receipt & Review</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Rejected Offers */}
              <div className="space-y-3">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Declined / Rejected Offers ({rejectedOffers.length})
                </h2>
                {rejectedOffers.length === 0 ? (
                  <div className="fixnow-glass-card rounded-2xl p-6 text-xs text-slate-600">
                    You have not rejected any job offers.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {rejectedOffers.map(({ assignment, request }) => (
                      <div
                        key={assignment.id}
                        className="fixnow-glass-card rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-mono text-xs text-slate-500">
                            {assignment.requestId} · {assignment.id}
                          </p>
                          <p className="text-sm font-bold text-slate-900 mt-0.5">
                            {request?.problemName ?? 'Home Repair Request'} ·{' '}
                            {request?.area ?? 'Residential Area'}
                          </p>
                          <p className="text-xs text-rose-700 mt-1">
                            Reason: {assignment.rejectionReason || 'Unavailable'}
                          </p>
                        </div>
                        <span className="text-xs font-medium text-slate-500 tabular-nums">
                          {assignment.respondedAt
                            ? new Date(assignment.respondedAt).toLocaleString([], {
                                dateStyle: 'medium',
                                timeStyle: 'short',
                              })
                            : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'profile' && (
        <div className="max-w-2xl space-y-6">
          <div className="px-0.5">
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0D3B20]">
              Technician Profile & CNIC Security
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 font-normal mt-1">
              Manage your profile photo, CNIC verification credentials, service area, and PKR visit rate.
            </p>
          </div>

          <ProfilePictureUploader
            name={technician.fullName}
            imageUrl={technician.profilePicture}
            subtitle="Customers and administrators see your profile photo during verification and active dispatch."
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
                    ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}
              >
                {profileFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="tech-name" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Full Name
                </label>
                <input
                  id="tech-name"
                  type="text"
                  value={profileName}
                  onChange={(e) => setProfileName(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label htmlFor="tech-phone" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Mobile Number
                </label>
                <input
                  id="tech-phone"
                  type="tel"
                  value={profilePhone}
                  onChange={(e) => setProfilePhone(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="p-4 rounded-2xl fixnow-mint-glass space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-semibold text-[#0B1B36] inline-flex items-center gap-1.5">
                    <MapPin className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span>Auto-Fill Service Address</span>
                  </p>
                  <p className="text-xs text-slate-500 font-normal mt-0.5">
                    Tap Track Address to automatically detect and fill your primary city and area name.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={trackingAddress || geo.status === 'locating'}
                  onClick={() => void handleTrackProfileAddress()}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs inline-flex items-center justify-center gap-2 min-h-[44px] shrink-0 text-center transition-colors"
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
                <label htmlFor="tech-area" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Primary City & Area
                </label>
                <input
                  id="tech-area"
                  type="text"
                  required
                  value={profileArea}
                  onChange={(e) => setProfileArea(e.target.value)}
                  placeholder="Enter your area and city or tap Track Address"
                  className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label htmlFor="tech-rate" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Visit Rate (PKR)
                </label>
                <input
                  id="tech-rate"
                  type="number"
                  min={500}
                  value={profileRate}
                  onChange={(e) => setProfileRate(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div>
              <label htmlFor="tech-bio" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Technician Bio
              </label>
              <textarea
                id="tech-bio"
                rows={3}
                value={profileBio}
                onChange={(e) => setProfileBio(e.target.value)}
                className="w-full p-3 rounded-xl fixnow-glass-input text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="pt-2 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-3">
              <span className="text-xs text-slate-500 text-center sm:text-left">{technician.email}</span>
              <button
                type="submit"
                disabled={profileSaving}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs min-h-[44px] inline-flex items-center justify-center text-center"
              >
                {profileSaving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>

          {/* CNIC Identity Security & Admin Verification Request */}
          <form
            onSubmit={(e) => void handleSubmitCnicVerification(e)}
            className="fixnow-glass-card rounded-2xl p-6 space-y-4"
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="font-display text-base sm:text-lg font-semibold text-[#0B1B36] inline-flex items-center gap-2">
                  <IdCard className="w-4 h-4 text-emerald-700" />
                  <span>CNIC Security & Admin Verification</span>
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Your 13-digit CNIC is verified privately by FixNow administrators and never shown in full to customers.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                    technician.verificationStatus === 'verified'
                      ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                      : technician.verificationStatus === 'pending'
                        ? 'bg-amber-50 text-amber-800 border border-amber-200'
                        : 'bg-rose-50 text-rose-800 border border-rose-200'
                  }`}
                >
                  Verification: {technician.verificationStatus}
                </span>
                <span
                  className={`px-3 py-1 rounded-full text-xs font-semibold capitalize ${
                    technician.accountStatus === 'suspended'
                      ? 'bg-rose-50 text-rose-800 border border-rose-200'
                      : 'bg-slate-50 text-slate-700 border border-slate-200'
                  }`}
                >
                  Account: {technician.accountStatus || 'active'}
                </span>
              </div>
            </div>

            {cnicFeedback && (
              <div
                className={`p-3 rounded-xl text-xs font-medium ${
                  cnicFeedback.ok
                    ? 'bg-emerald-50 text-emerald-900 border border-emerald-200'
                    : 'bg-red-50 text-red-800 border border-red-200'
                }`}
              >
                {cnicFeedback.text}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="tech-cnic-profile" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  CNIC Number (13 digits)
                </label>
                <input
                  id="tech-cnic-profile"
                  type="text"
                  inputMode="numeric"
                  required
                  value={cnicInput}
                  onChange={(e) => setCnicInput(formatCnicInput(e.target.value))}
                  placeholder="35202-1234567-1"
                  maxLength={15}
                  className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label htmlFor="tech-cnic-note" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Verification Note for Admin (Optional)
                </label>
                <input
                  id="tech-cnic-note"
                  type="text"
                  value={cnicNote}
                  onChange={(e) => setCnicNote(e.target.value)}
                  placeholder="e.g., Updated clear CNIC photo"
                  className="w-full h-11 px-3.5 rounded-xl fixnow-glass-input text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl fixnow-transparent-card space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-slate-800">CNIC Front Card Photo (Optional)</p>
                  <p className="text-[11px] text-slate-500">
                    Upload a clear image of your CNIC card for faster administrator approval.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
                  <input
                    ref={cnicFileRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => void handleCnicImageUpload(e)}
                    className="sr-only"
                  />
                  <button
                    type="button"
                    disabled={cnicUploadBusy}
                    onClick={() => cnicFileRef.current?.click()}
                    className="flex-1 sm:flex-initial px-3.5 py-2 rounded-xl border border-white/75 bg-white/80 hover:bg-[#DCFCE7] text-xs font-semibold text-slate-700 inline-flex items-center justify-center gap-1.5 min-h-[40px] text-center"
                  >
                    <Upload className="w-3.5 h-3.5 shrink-0" />
                    <span>{cnicUploadBusy ? 'Processing...' : cnicImageData ? 'Replace Card' : 'Upload Card'}</span>
                  </button>
                  {cnicImageData && (
                    <button
                      type="button"
                      onClick={() => setCnicImageData(undefined)}
                      className="flex-1 sm:flex-initial px-3 py-2 rounded-xl border border-white/75 bg-white/80 hover:bg-rose-50 text-xs font-semibold text-rose-700 inline-flex items-center justify-center gap-1 min-h-[40px] text-center"
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Remove</span>
                    </button>
                  )}
                </div>
              </div>

              {cnicImageData && (
                <img
                  src={cnicImageData}
                  alt="Technician CNIC card preview"
                  className="w-full max-h-44 object-contain rounded-xl border border-white/70 bg-white/80 p-1"
                />
              )}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
              <p className="text-[11px] text-slate-500">
                Updating or submitting CNIC details sends a request to the Admin Console and sets verification to Pending review.
              </p>
              <button
                type="submit"
                disabled={cnicSubmitting}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs sm:text-sm font-bold shadow-xs min-h-[44px] inline-flex items-center justify-center text-center shrink-0 transition-colors"
              >
                {cnicSubmitting ? 'Submitting...' : 'Submit Verification Request to Admin'}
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
                    Sync eligible legacy records for {technician.email} into Appwrite Cloud.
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

      {activeTab === 'notifications' && (
        <TechnicianNotificationsScreen
          notifications={userNotifications}
          unreadCount={unreadCount}
          loading={notificationLoading}
          error={notificationError}
          onDismissError={clearNotificationError}
          onMarkRead={markNotificationRead}
          onMarkAllRead={markAllNotificationsRead}
          onDelete={deleteNotification}
          onOpenNotification={handleOpenTechnicianNotification}
        />
      )}

      {activeTab === 'messages' && (
        <TechnicianMessagesScreen
          technicianId={technician.id}
          assignedJobs={assignedJobs}
          refreshVersion={messagesRefreshVersion}
          onUnreadCountChange={setMessageUnreadCount}
          onOpenConversation={(booking, existingConversationId) => {
            setConversationBookingId(booking.id);
            setConversationId(existingConversationId);
          }}
        />
      )}

      {activeTab === 'navigate' && (
        <div className="-mx-4 -my-5 lg:-mx-8 lg:-my-8">
          <TechnicianNavigationScreen
            bookingId={navigatingJobId ?? activeJobs[0]?.id ?? null}
            onBack={() => {
              setNavigatingJobId(null);
              setActiveTab('active');
            }}
            onOpenJobDetails={(reqId) => {
              setNavigatingJobId(null);
              setActiveTab('active');
              setSelectedJobId(reqId);
            }}
          />
        </div>
      )}

      <TechnicianJobModal
        request={selectedJob}
        defaultRate={technician.hourlyRate}
        onClose={() => setSelectedJobId(null)}
        onOpenNavigation={(reqId) => {
          setNavigatingJobId(reqId);
          setActiveTab('navigate');
        }}
      />
      {conversationBooking && (
        <BookingConversationModal
          booking={conversationBooking}
          viewerRole="technician"
          expectedConversationId={conversationId}
          onClose={() => {
            setConversationBookingId(null);
            setConversationId(undefined);
            setMessagesRefreshVersion((version) => version + 1);
          }}
        />
      )}
    </AppShell>
  );
};
