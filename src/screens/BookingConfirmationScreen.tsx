import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BadgeCheck,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Droplets,
  Hammer,
  Hash,
  Home,
  MapPin,
  ReceiptText,
  ShieldCheck,
  Snowflake,
  Star,
  Wrench,
  Zap,
} from 'lucide-react';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import {
  Customer,
  CustomerTab,
  JobAssignment,
  RequestStatus,
  ServiceCategoryId,
  ServiceRequest,
  Technician,
} from '../types/fixnow';
import {
  calculateHaversineKm,
  estimateTravelMinutes,
  formatDistanceKm,
} from '../utils/geo';

interface BookingConfirmationScreenProps {
  bookingId: string | null;
  quotationId?: string | null;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onTrackBooking: (bookingId: string) => void;
  onViewBookingDetails: (bookingId: string) => void;
  onGoHome: () => void;
}

type OptionalQuotationMeta = JobAssignment & {
  estimatedDuration?: string;
  expectedArrival?: string;
  partsIncluded?: string;
};

const CATEGORY_DISPLAY_NAMES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Work',
  plumbing: 'Plumbing',
  appliance: 'Home Appliances',
  carpentry: 'Carpentry',
};

const CATEGORY_TECHNICIAN_TITLES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Technician',
  plumbing: 'Plumbing Technician',
  appliance: 'Appliance Technician',
  carpentry: 'Carpentry Technician',
};

const CATEGORY_ICONS: Record<
  ServiceCategoryId,
  React.ComponentType<{ className?: string }>
> = {
  electrical: Zap,
  plumbing: Droplets,
  appliance: Snowflake,
  carpentry: Hammer,
};

function getAssignmentStatusBadge(status: RequestStatus): string {
  const statusMap: Record<RequestStatus, string> = {
    submitted: 'Submitted',
    searching: 'Searching',
    assigned: 'Assigned',
    travelling: 'On the Way',
    arrived: 'Arrived',
    estimate_submitted: 'Estimate Submitted',
    estimate_approved: 'Estimate Approved',
    in_progress: 'In Progress',
    completed: 'Completed',
    cancelled: 'Cancelled',
  };
  return statusMap[status];
}

function formatAppointmentDateDisplay(
  scheduledDate?: string,
  fallbackIso?: string
): string {
  const raw = scheduledDate?.trim() || fallbackIso?.trim();
  if (!raw) return 'Not provided';
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    return scheduledDate?.trim() || 'Not provided';
  }
  return parsed.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

function resolveFinalAgreedPrice(
  booking: ServiceRequest,
  acceptedAssignment: OptionalQuotationMeta | null
): {
  amount: number | null;
  isCounterOfferAgreed: boolean;
} {
  const agreedCounter = Boolean(
    acceptedAssignment &&
      acceptedAssignment.negotiationStatus === 'agreed' &&
      typeof acceptedAssignment.customerCounterRate === 'number' &&
      acceptedAssignment.customerCounterRate > 0 &&
      (booking.agreedRate === acceptedAssignment.customerCounterRate ||
        acceptedAssignment.offeredRate === acceptedAssignment.customerCounterRate)
  );

  if (typeof booking.agreedRate === 'number' && Number.isFinite(booking.agreedRate) && booking.agreedRate > 0) {
    return {
      amount: booking.agreedRate,
      isCounterOfferAgreed: agreedCounter,
    };
  }

  if (acceptedAssignment && acceptedAssignment.status === 'accepted') {
    if (agreedCounter && acceptedAssignment.customerCounterRate) {
      return {
        amount: acceptedAssignment.customerCounterRate,
        isCounterOfferAgreed: true,
      };
    }
    if (
      typeof acceptedAssignment.offeredRate === 'number' &&
      Number.isFinite(acceptedAssignment.offeredRate) &&
      acceptedAssignment.offeredRate > 0
    ) {
      return {
        amount: acceptedAssignment.offeredRate,
        isCounterOfferAgreed: false,
      };
    }
  }

  return {
    amount: null,
    isCounterOfferAgreed: false,
  };
}

const BookingConfirmedIllustration: React.FC = () => (
  <div className="flex justify-center" aria-hidden="true">
    <svg
      viewBox="0 0 240 160"
      className="w-44 h-28 sm:w-52 sm:h-32 select-none"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Soft mint circular glow */}
      <circle cx="120" cy="82" r="64" fill="#D1FADF" />

      {/* Ground shadow */}
      <ellipse cx="120" cy="142" rx="72" ry="6" fill="#BCE3CF" />

      {/* Left mint leaves */}
      <path
        d="M52 132C42 117 34 108 26 105C36 116 40 126 44 138L52 132Z"
        fill="#A4DBBE"
      />
      <path
        d="M64 137C58 119 52 104 42 93C56 102 64 117 69 135L64 137Z"
        fill="#BEE8D2"
      />

      {/* Right mint leaves */}
      <path
        d="M188 132C198 117 206 108 214 105C204 116 200 126 196 138L188 132Z"
        fill="#A4DBBE"
      />
      <path
        d="M176 137C182 119 188 104 198 93C184 102 176 117 171 135L176 137Z"
        fill="#BEE8D2"
      />

      {/* Celebration lines top-right */}
      <path
        d="M178 44L189 33"
        stroke="#16803C"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M185 57L200 54"
        stroke="#16803C"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d="M182 70L195 75"
        stroke="#16803C"
        strokeWidth="3"
        strokeLinecap="round"
      />

      {/* Home body */}
      <path
        d="M72 78L120 40L168 78V128C168 131.314 165.314 134 162 134H78C74.6863 134 72 131.314 72 128V78Z"
        fill="#FFFFFF"
        stroke="#16803C"
        strokeWidth="5"
        strokeLinejoin="round"
      />
      {/* Roof accent */}
      <path
        d="M62 82L120 36L178 82"
        stroke="#16803C"
        strokeWidth="6.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Chimney */}
      <rect x="145" y="42" width="11" height="20" rx="2" fill="#16803C" />

      {/* Window */}
      <rect x="92" y="88" width="20" height="22" rx="4" fill="#16803C" />

      {/* Circular green confirmation badge */}
      <circle
        cx="144"
        cy="114"
        r="24"
        fill="#22B14C"
        stroke="#FFFFFF"
        strokeWidth="4.5"
      />
      <path
        d="M133.5 114.5L140.5 121.5L155 106.5"
        stroke="#FFFFFF"
        strokeWidth="4.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

export const BookingConfirmationScreen: React.FC<BookingConfirmationScreenProps> = ({
  bookingId,
  quotationId,
  activeTab,
  onNavigateTab,
  onBack,
  onTrackBooking,
  onViewBookingDetails,
  onGoHome,
}) => {
  const { currentUser, dbState } = useAuth();
  const customer = currentUser as Customer | null;

  const [isLoading, setIsLoading] = useState(true);
  const [copiedId, setCopiedId] = useState(false);

  useEffect(() => {
    setIsLoading(true);
    const timer = window.setTimeout(() => setIsLoading(false), 75);
    return () => window.clearTimeout(timer);
  }, [bookingId, quotationId]);

  // Retrieve authenticated customer's booking record
  const bookingRecord = useMemo(() => {
    if (!bookingId || !customer || customer.role !== 'customer') return null;
    return (
      dbState.requests.find(
        (req) => req.id === bookingId && req.customerId === customer.id
      ) ?? null
    );
  }, [bookingId, customer, dbState.requests]);

  // Retrieve accepted quotation assignment record
  const acceptedAssignment = useMemo<OptionalQuotationMeta | null>(() => {
    if (!bookingRecord) return null;
    const accepted = dbState.assignments.find(
      (asn) =>
        asn.requestId === bookingRecord.id &&
        (asn.status === 'accepted' || asn.status === 'completed') &&
        (!quotationId || asn.id === quotationId)
    );
    if (accepted) return accepted as OptionalQuotationMeta;
    const fallbackByRequest = dbState.assignments.find(
      (asn) =>
        asn.requestId === bookingRecord.id &&
        (asn.status === 'accepted' || asn.status === 'completed')
    );
    return (fallbackByRequest as OptionalQuotationMeta | undefined) ?? null;
  }, [bookingRecord, dbState.assignments, quotationId]);

  // Retrieve assigned technician profile
  const technician = useMemo(() => {
    const resolvedTechId =
      bookingRecord?.assignedTechnicianId || acceptedAssignment?.technicianId;
    if (!resolvedTechId) return null;
    return (
      dbState.users.find(
        (u): u is Technician => u.id === resolvedTechId && u.role === 'technician'
      ) ?? null
    );
  }, [acceptedAssignment?.technicianId, bookingRecord?.assignedTechnicianId, dbState.users]);

  const serviceProblem = useMemo(() => {
    if (!bookingRecord) return null;
    const category = HOME_SERVICE_CATEGORIES.find(
      (cat) => cat.id === bookingRecord.categoryId
    );
    return (
      category?.problems.find(
        (prob) =>
          prob.id === bookingRecord.problemId ||
          prob.name.toLowerCase() === bookingRecord.problemName.toLowerCase()
      ) ?? null
    );
  }, [bookingRecord]);

  const resolvedAddress = useMemo(() => {
    if (!bookingRecord) return 'Not provided';
    const streetOrHouse = bookingRecord.addressLine?.trim() || '';
    const areaCity = bookingRecord.area?.trim() || '';
    const label = bookingRecord.addressLabel?.trim() || '';
    let baseAddress = '';
    if (streetOrHouse && areaCity) {
      baseAddress = streetOrHouse.toLowerCase().includes(areaCity.toLowerCase())
        ? streetOrHouse
        : `${streetOrHouse}, ${areaCity}`;
    } else {
      baseAddress = streetOrHouse || areaCity;
    }
    if (!baseAddress) return 'Not provided';
    return label && !baseAddress.toLowerCase().startsWith(label.toLowerCase())
      ? `${label} · ${baseAddress}`
      : baseAddress;
  }, [bookingRecord]);

  const distanceInfo = useMemo(() => {
    if (!bookingRecord?.location || !technician?.location) return null;
    const km = calculateHaversineKm(bookingRecord.location, technician.location);
    const minutes = estimateTravelMinutes(km);
    return { km, minutes };
  }, [bookingRecord?.location, technician?.location]);

  // Verify booking confirmation was genuinely saved before showing success
  const isConfirmedBooking = Boolean(
    bookingRecord &&
      bookingRecord.assignedTechnicianId &&
      bookingRecord.status !== 'submitted' &&
      bookingRecord.status !== 'searching' &&
      bookingRecord.status !== 'cancelled' &&
      (acceptedAssignment?.status === 'accepted' ||
        acceptedAssignment?.status === 'completed' ||
        typeof bookingRecord.agreedRate === 'number')
  );

  const finalPrice = useMemo(() => {
    if (!bookingRecord) return { amount: null, isCounterOfferAgreed: false };
    return resolveFinalAgreedPrice(bookingRecord, acceptedAssignment);
  }, [acceptedAssignment, bookingRecord]);

  const handleCopyBookingId = async () => {
    if (!bookingRecord) return;
    const text = bookingRecord.id;
    let copied = false;

    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const helper = document.createElement('textarea');
        helper.value = text;
        helper.setAttribute('readonly', '');
        helper.style.position = 'fixed';
        helper.style.opacity = '0';
        document.body.appendChild(helper);
        helper.select();
        copied = document.execCommand('copy');
        document.body.removeChild(helper);
      } catch {
        copied = false;
      }
    }

    if (copied) {
      setCopiedId(true);
      window.setTimeout(() => setCopiedId(false), 2000);
    }
  };

  const technicianDisplayName =
    technician?.fullName ||
    bookingRecord?.assignedTechnicianName ||
    acceptedAssignment?.technicianName ||
    'Assigned Technician';

  const isVerified = technician?.verificationStatus === 'verified';

  const professionalCategory =
    technician && technician.categories.length > 0
      ? technician.categories
          .map((c) => CATEGORY_TECHNICIAN_TITLES[c])
          .join(' · ')
      : bookingRecord
        ? CATEGORY_TECHNICIAN_TITLES[bookingRecord.categoryId]
        : 'Home Repair Technician';

  const estimatedDuration =
    acceptedAssignment?.estimatedDuration?.trim() ||
    serviceProblem?.typicalDuration ||
    'Not provided';

  const includedWorkItems = useMemo(() => {
    const items: string[] = [];
    if (acceptedAssignment?.offerNote?.trim()) {
      items.push(acceptedAssignment.offerNote.trim());
    }
    if (acceptedAssignment?.partsIncluded?.trim()) {
      items.push(`Parts & materials: ${acceptedAssignment.partsIncluded.trim()}`);
    }
    if (serviceProblem?.includedChecks && serviceProblem.includedChecks.length > 0) {
      items.push(...serviceProblem.includedChecks);
    }
    return items;
  }, [acceptedAssignment?.offerNote, acceptedAssignment?.partsIncluded, serviceProblem?.includedChecks]);

  const appointmentDateDisplay = useMemo(() => {
    if (!bookingRecord) return 'Not provided';
    return formatAppointmentDateDisplay(
      bookingRecord.preferredSchedule?.mode === 'scheduled'
        ? bookingRecord.preferredSchedule.date
        : undefined,
      acceptedAssignment?.respondedAt ||
        bookingRecord.updatedAt ||
        bookingRecord.createdAt
    );
  }, [acceptedAssignment?.respondedAt, bookingRecord]);

  const appointmentTimeDisplay = useMemo(() => {
    if (!bookingRecord) return 'Not provided';
    if (
      bookingRecord.preferredSchedule?.mode === 'scheduled' &&
      bookingRecord.preferredSchedule.timeSlot?.trim()
    ) {
      return bookingRecord.preferredSchedule.timeSlot.trim();
    }
    if (acceptedAssignment?.expectedArrival?.trim()) {
      return acceptedAssignment.expectedArrival.trim();
    }
    if (distanceInfo) {
      return `Est. arrival ~${distanceInfo.minutes} min (${formatDistanceKm(distanceInfo.km)})`;
    }
    if (
      bookingRecord.preferredSchedule?.mode === 'urgent' ||
      bookingRecord.urgency === 'urgent'
    ) {
      return 'Urgent dispatch window';
    }
    if (bookingRecord.preferredSchedule?.mode === 'flexible') {
      return 'Flexible arrival window';
    }
    return 'Not provided';
  }, [acceptedAssignment?.expectedArrival, bookingRecord, distanceInfo]);

  const CategoryIcon = bookingRecord
    ? CATEGORY_ICONS[bookingRecord.categoryId]
    : Zap;

  return (
    <>
      {/* 1. HEADER */}
      <header className="sticky top-0 z-30 fixnow-glass-bar border-b">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-10 h-10 rounded-xl bg-white/75 hover:bg-[#DCFCE7] border border-white/70 text-[#143321] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="font-display text-lg sm:text-xl font-bold text-[#143321] leading-tight truncate">
              Booking Confirmation
            </h1>
          </div>

          {/* Desktop Navigation */}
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
              const active =
                activeTab === navItem.id ||
                (activeTab === 'booking_confirmation' && navItem.id === 'requests');
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => onNavigateTab(navItem.id)}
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
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-6 pb-[calc(6.75rem+env(safe-area-inset-bottom))] lg:pb-12 overflow-x-hidden">
        {isLoading ? (
          <div aria-label="Loading booking confirmation" className="space-y-4 animate-pulse">
            <div className="rounded-3xl fixnow-mint-glass h-52" />
            <div className="rounded-3xl fixnow-glass-card h-28" />
            <div className="rounded-3xl bg-[#16803C]/20 h-24" />
            <div className="rounded-3xl fixnow-glass-card h-52" />
          </div>
        ) : !customer || customer.role !== 'customer' ? (
          <section
            role="alert"
            className="fixnow-glass-card rounded-3xl border-red-200/80 p-6 sm:p-8 text-center space-y-4 mt-4"
          >
            <div className="w-12 h-12 rounded-full bg-red-50 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg font-bold text-[#143321]">
                Customer Sign-In Required
              </h2>
              <p className="text-sm text-slate-600">
                Please sign in with your customer account to view this booking confirmation.
              </p>
            </div>
          </section>
        ) : !bookingRecord || !isConfirmedBooking ? (
          <section
            role="alert"
            className="fixnow-glass-card rounded-3xl p-6 sm:p-8 text-center space-y-4 mt-4"
          >
            <div className="w-12 h-12 rounded-full bg-[#ECFDF3] text-[#16803C] flex items-center justify-center mx-auto">
              <AlertCircle className="w-6 h-6" />
            </div>
            <div className="space-y-1.5">
              <h2 className="font-display text-lg sm:text-xl font-bold text-[#143321]">
                Booking Confirmation Not Available
              </h2>
              <p className="text-sm text-slate-600">
                {bookingRecord
                  ? 'This booking has not been confirmed with a technician acceptance yet.'
                  : 'We could not retrieve a confirmed booking record for your account.'}
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={() => onViewBookingDetails(bookingId || '')}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full bg-[#16803C] hover:bg-[#11662F] text-white text-sm font-semibold transition-colors"
              >
                View Booking Details
              </button>
              <button
                type="button"
                onClick={onGoHome}
                className="w-full sm:flex-1 min-h-[46px] px-5 py-2.5 rounded-full border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-[#0D3B20] text-sm font-semibold transition-colors"
              >
                Back to Home
              </button>
            </div>
          </section>
        ) : (
          <div className="space-y-4 sm:space-y-5">
            {/* 2. SUCCESS SECTION */}
            <section
              aria-label="Booking Confirmation Success"
              className="rounded-3xl fixnow-mint-glass px-4 sm:px-6 py-5 sm:py-6 text-center space-y-2.5"
            >
              <BookingConfirmedIllustration />

              <div className="space-y-1.5">
                <h2 className="font-display text-2xl sm:text-[28px] font-bold text-[#143321] leading-tight text-balance">
                  Booking Confirmed!
                </h2>
                <p className="text-xs sm:text-sm text-slate-600 leading-relaxed max-w-md mx-auto">
                  Your service booking has been successfully confirmed.
                </p>
              </div>
            </section>

            {/* 3. TECHNICIAN DETAILS */}
            <section
              aria-label="Technician Details"
              className="fixnow-glass-card rounded-3xl p-4 sm:p-5"
            >
              <div className="flex items-start gap-3.5 min-w-0">
                <div className="relative shrink-0">
                  <UserAvatar
                    name={technicianDisplayName}
                    imageUrl={technician?.profilePicture}
                    size="lg"
                  />
                  {isVerified && (
                    <span
                      title="Verified Technician"
                      className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#22B14C] border-2 border-white text-white flex items-center justify-center shadow-2xs"
                    >
                      <Check className="w-3 h-3 stroke-[3]" />
                    </span>
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-display text-base sm:text-lg font-bold text-[#143321] leading-snug break-words">
                        {technicianDisplayName}
                      </h3>
                      <p className="text-xs sm:text-[13px] font-medium text-slate-600">
                        {professionalCategory}
                      </p>
                    </div>

                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[#ECFDF3] border border-[#16803C]/15 text-[#16803C] text-[11px] font-semibold whitespace-nowrap shrink-0">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{getAssignmentStatusBadge(bookingRecord.status)}</span>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-slate-600 tabular-nums pt-0.5">
                    {technician && technician.reviewCount > 0 ? (
                      <span className="inline-flex items-center gap-1 font-semibold text-[#143321]">
                        <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500 shrink-0" />
                        <span>{technician.rating.toFixed(1)}</span>
                        <span className="text-slate-500 font-normal">
                          ({technician.reviewCount} review
                          {technician.reviewCount === 1 ? '' : 's'})
                        </span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <Star className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span>No reviews yet</span>
                      </span>
                    )}

                    {isVerified && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">
                          |
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-[#16803C]">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>Verified Technician</span>
                        </span>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </section>

            {/* 4. CONFIRMED PRICE */}
            <section
              aria-label="Agreed Service Price"
              className="rounded-3xl bg-[#16803C] text-white p-4 sm:p-5 shadow-sm flex flex-col min-[380px]:flex-row min-[380px]:items-center justify-between gap-3"
            >
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-[#D1FADF]">
                  <ReceiptText className="w-4 h-4 shrink-0" />
                  <h3 className="font-display text-xs sm:text-sm font-semibold tracking-tight">
                    Agreed Service Price
                  </h3>
                </div>
                <p className="font-display text-2xl sm:text-[30px] font-bold text-white tabular-nums leading-tight">
                  {finalPrice.amount !== null
                    ? `PKR ${finalPrice.amount.toLocaleString('en-PK')}`
                    : 'Not provided'}
                </p>
              </div>

              <div className="min-[380px]:text-right space-y-0.5 shrink-0">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 text-white text-[11px] font-semibold whitespace-nowrap">
                  <BadgeCheck className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {finalPrice.isCounterOfferAgreed
                      ? 'Accepted Counter-Offer'
                      : 'Confirmed Quotation'}
                  </span>
                </span>
              </div>
            </section>

            {/* 5 & 6. SERVICE DETAILS + APPOINTMENT DETAILS */}
            <section aria-label="Booking Details" className="relative pt-1">
              {/* Green Booking Details Header Tab echoing reference */}
              <div className="inline-flex items-center gap-2 px-4 py-1.5 rounded-t-2xl bg-[#22B14C] text-white text-xs sm:text-sm font-semibold shadow-2xs ml-3">
                <Calendar className="w-4 h-4 shrink-0" />
                <span>Booking Details</span>
              </div>

              <div className="fixnow-glass-card rounded-3xl p-4 sm:p-5 divide-y divide-emerald-950/10">
                {/* 5. SERVICE DETAILS */}
                <div className="pb-3.5 space-y-2.5">
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-full bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0 mt-0.5">
                      <CategoryIcon className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-[11px] font-semibold text-[#16803C]">
                        Service
                      </p>
                      <p className="font-display text-sm font-bold text-[#143321] leading-snug break-words">
                        {CATEGORY_DISPLAY_NAMES[bookingRecord.categoryId]} –{' '}
                        {bookingRecord.problemName}
                      </p>
                      <p className="text-xs text-slate-600 tabular-nums">
                        Estimated duration: {estimatedDuration}
                      </p>
                    </div>
                  </div>

                  {includedWorkItems.length > 0 && (
                    <div className="pl-[52px] space-y-1">
                      <p className="text-[11px] font-semibold text-slate-500">
                        Included Work
                      </p>
                      <ul className="space-y-1">
                        {includedWorkItems.slice(0, 4).map((item, idx) => (
                          <li
                            key={idx}
                            className="flex items-start gap-1.5 text-xs text-slate-600 leading-snug"
                          >
                            <Check className="w-3.5 h-3.5 text-[#22B14C] shrink-0 mt-0.5" />
                            <span className="break-words">{item}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                {/* 6A. Confirmed Service Address */}
                <div className="py-3.5 flex items-start gap-3">
                  <span className="w-10 h-10 rounded-full bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0 mt-0.5">
                    <MapPin className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-bold text-[#143321]">
                      Service Address
                    </p>
                    <p className="text-xs sm:text-[13px] text-slate-600 leading-snug break-words">
                      {resolvedAddress}
                    </p>
                  </div>
                </div>

                {/* 6B. Appointment Date */}
                <div className="py-3.5 flex items-start gap-3">
                  <span className="w-10 h-10 rounded-full bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0 mt-0.5">
                    <Calendar className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-bold text-[#143321]">
                      Appointment Date
                    </p>
                    <p className="text-xs sm:text-[13px] text-slate-600 leading-snug tabular-nums">
                      {appointmentDateDisplay}
                    </p>
                  </div>
                </div>

                {/* 6C. Confirmed Arrival Time / Window */}
                <div className="py-3.5 flex items-start gap-3">
                  <span className="w-10 h-10 rounded-full bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0 mt-0.5">
                    <Clock className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs font-bold text-[#143321]">
                      Arrival Time
                    </p>
                    <p className="text-xs sm:text-[13px] text-slate-600 leading-snug tabular-nums">
                      {appointmentTimeDisplay}
                    </p>
                  </div>
                </div>

                {/* 6D & 9. Booking ID with Copy Icon */}
                <div className="pt-3.5 flex items-center justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-10 h-10 rounded-full bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0 mt-0.5">
                      <Hash className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-bold text-[#143321]">
                        Booking ID
                      </p>
                      <p className="font-mono text-xs sm:text-[13px] font-semibold text-slate-700 tabular-nums break-all">
                        {bookingRecord.id}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyBookingId()}
                    aria-label="Copy Booking ID"
                    className="min-h-[44px] px-3.5 py-2 rounded-full bg-[#ECFDF3] hover:bg-[#D1FADF] border border-[#16803C]/15 text-[#16803C] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {copiedId ? (
                      <>
                        <Check className="w-3.5 h-3.5 shrink-0" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 shrink-0" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>

            {/* 7. MAIN ACTION & 8. SECONDARY ACTIONS */}
            <section aria-label="Booking Confirmation Actions" className="space-y-3 pt-1">
              <button
                type="button"
                onClick={() => onTrackBooking(bookingRecord.id)}
                className="w-full min-h-[54px] px-6 py-3.5 rounded-full bg-[#16803C] hover:bg-[#11662F] active:scale-[0.995] text-white text-sm sm:text-[15px] font-semibold shadow-sm inline-flex items-center justify-center gap-2.5 transition-all"
              >
                <MapPin className="w-5 h-5 shrink-0" />
                <span>Track Your Booking</span>
                <ArrowRight className="w-5 h-5 shrink-0" />
              </button>

              <div className="grid grid-cols-1 min-[380px]:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => onViewBookingDetails(bookingRecord.id)}
                  className="w-full min-h-[46px] px-3 sm:px-4 py-2.5 rounded-full bg-white hover:bg-[#DCFCE7] border-[1.5px] border-[#16803C] text-[#0D3B20] text-xs sm:text-sm font-semibold inline-flex items-center justify-center transition-colors whitespace-nowrap"
                >
                  View Booking Details
                </button>
                <button
                  type="button"
                  onClick={onGoHome}
                  className="w-full min-h-[46px] px-3 sm:px-4 py-2.5 rounded-full bg-white hover:bg-[#DCFCE7] border-[1.5px] border-[#16803C] text-[#0D3B20] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                >
                  <Home className="w-4 h-4 text-[#16803C] shrink-0" />
                  <span>Back to Home</span>
                </button>
              </div>
            </section>
          </div>
        )}
      </main>
    </>
  );
};
