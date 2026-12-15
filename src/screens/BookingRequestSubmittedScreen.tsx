import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  Clock,
  Copy,
  Droplets,
  Hammer,
  Hash,
  MapPin,
  Snowflake,
  Zap,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  Customer,
  CustomerTab,
  RequestStatus,
  ServiceCategoryId,
  ServiceRequest,
} from '../types/fixnow';

interface BookingRequestSubmittedScreenProps {
  requestId: string | null;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onTrackRequest: (requestId: string) => void;
  onViewBookings: () => void;
  onGoHome: () => void;
}

const CATEGORY_DISPLAY_NAMES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Work',
  plumbing: 'Plumbing',
  appliance: 'Home Appliances',
  carpentry: 'Carpentry',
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

function getDisplayRequestStatus(request: ServiceRequest): string {
  const statusMap: Record<RequestStatus, string> = {
    submitted:
      request.matchingMode === 'preferred'
        ? 'Request Sent to Selected Technician'
        : 'Finding Nearby Technicians',
    searching:
      request.matchingMode === 'preferred'
        ? 'Request Sent to Selected Technician'
        : 'Finding Nearby Technicians',
    assigned: request.assignedTechnicianName
      ? `Technician Assigned (${request.assignedTechnicianName})`
      : 'Technician Assigned',
    travelling: 'Technician Travelling',
    arrived: 'Technician Arrived',
    estimate_submitted: 'Estimate Submitted',
    estimate_approved: 'Estimate Approved',
    in_progress: 'Work In Progress',
    completed: 'Service Completed',
    cancelled: 'Cancelled',
  };
  return statusMap[request.status];
}

const BookingSubmittedIllustration: React.FC = () => (
  <div className="flex justify-center" aria-hidden="true">
    <svg
      viewBox="0 0 220 180"
      className="w-44 h-36 sm:w-48 sm:h-40 select-none"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Light mint circular backdrop */}
      <circle cx="110" cy="88" r="72" fill="#DCF2E7" />

      {/* Ground shadow */}
      <ellipse cx="110" cy="152" rx="68" ry="6" fill="#C4E6D5" />

      {/* Subtle home silhouette behind clipboard */}
      <path
        d="M118 91L142 72L166 91V128C166 130.209 164.209 132 162 132H122C119.791 132 118 130.209 118 128V91Z"
        fill="#BEE3D0"
      />
      <rect x="137" y="109" width="12" height="23" rx="2.5" fill="#DCF2E7" />

      {/* Celebration dashes top-right */}
      <path
        d="M162 56L171 45"
        stroke="#087F5B"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M170 67H182"
        stroke="#087F5B"
        strokeWidth="2.8"
        strokeLinecap="round"
      />
      <path
        d="M168 79L178 84"
        stroke="#087F5B"
        strokeWidth="2.8"
        strokeLinecap="round"
      />

      {/* Clipboard body */}
      <g transform="rotate(-5 98 92)">
        <rect
          x="60"
          y="42"
          width="74"
          height="98"
          rx="12"
          fill="#FFFFFF"
          stroke="#087F5B"
          strokeWidth="4.5"
        />
        {/* Clipboard top clip */}
        <rect x="81" y="34" width="32" height="14" rx="5" fill="#087F5B" />
        <circle cx="97" cy="36" r="4.5" fill="#087F5B" />

        {/* Checkmark inside clipboard */}
        <path
          d="M81 92L92 103L114 78"
          stroke="#087F5B"
          strokeWidth="5.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>

      {/* Secondary green circular checkmark badge */}
      <circle
        cx="132"
        cy="128"
        r="20"
        fill="#10A878"
        stroke="#F8F7F2"
        strokeWidth="3.5"
      />
      <path
        d="M123.5 128.5L129.5 134.5L141 122"
        stroke="#FFFFFF"
        strokeWidth="3.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  </div>
);

export const BookingRequestSubmittedScreen: React.FC<
  BookingRequestSubmittedScreenProps
> = ({
  requestId,
  activeTab,
  onNavigateTab,
  onBack,
  onTrackRequest,
  onViewBookings,
  onGoHome,
}) => {
  const { currentUser, dbState } = useAuth();
  const customer = currentUser as Customer | null;

  const [copiedId, setCopiedId] = useState(false);

  // Retrieve the newly created booking record dynamically for the authenticated customer
  const bookingRecord = useMemo(() => {
    if (!requestId || !customer || customer.role !== 'customer') return null;
    return (
      dbState.requests.find(
        (req) => req.id === requestId && req.customerId === customer.id
      ) ?? null
    );
  }, [customer, dbState.requests, requestId]);

  const resolvedAddress = useMemo(() => {
    if (!bookingRecord) {
      return { label: '', fullText: '' };
    }

    const matchedSavedAddress = customer?.savedAddresses?.find(
      (addr) =>
        (bookingRecord.addressLine &&
          addr.houseOrApartment.toLowerCase() ===
            bookingRecord.addressLine.toLowerCase()) ||
        (bookingRecord.addressLine &&
          addr.fullAddressLine.toLowerCase() ===
            bookingRecord.addressLine.toLowerCase())
    );

    const label =
      bookingRecord.addressLabel?.trim() ||
      matchedSavedAddress?.label ||
      'Saved Address';

    const streetOrHouse = bookingRecord.addressLine?.trim() || '';
    const areaOrCity = bookingRecord.area?.trim() || '';

    let combinedAddress = '';
    if (streetOrHouse && areaOrCity) {
      combinedAddress = streetOrHouse.toLowerCase().includes(areaOrCity.toLowerCase())
        ? streetOrHouse
        : `${streetOrHouse}, ${areaOrCity}`;
    } else {
      combinedAddress = streetOrHouse || areaOrCity || 'Service address saved';
    }

    return {
      label,
      fullText: `${label} · ${combinedAddress}`,
    };
  }, [bookingRecord, customer?.savedAddresses]);

  const handleCopyRequestId = async () => {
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

  const CategoryIcon = bookingRecord
    ? CATEGORY_ICONS[bookingRecord.categoryId]
    : Zap;

  return (
    <>
      {/* 1. Simple Sticky Header */}
      <header className="sticky top-0 z-30 bg-[#F8F7F2]/95 backdrop-blur-md border-b border-[#087F5B]/10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-10 h-10 rounded-xl bg-white hover:bg-[#EAF6F0]/70 border border-[#087F5B]/15 text-[#17352B] flex items-center justify-center transition-colors shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base sm:text-xl font-bold text-[#17352B] leading-tight truncate">
              Booking Request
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
                (activeTab === 'booking_submitted' && navItem.id === 'services');
              return (
                <button
                  key={navItem.id}
                  type="button"
                  onClick={() => onNavigateTab(navItem.id)}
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
        </div>
      </header>

      {/* Main Confirmation Body */}
      <main className="flex-1 max-w-2xl w-full mx-auto px-4 sm:px-6 pt-5 sm:pt-8 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:pb-12 overflow-x-hidden">
        {!bookingRecord ? (
          /* Error & Recovery View when booking record cannot be retrieved */
          <section
            role="alert"
            className="bg-white rounded-3xl border border-red-200 p-6 sm:p-8 shadow-2xs text-center space-y-5 mt-4"
          >
            <div className="w-14 h-14 rounded-full bg-red-50 border border-red-100 text-red-600 flex items-center justify-center mx-auto">
              <AlertCircle className="w-7 h-7" />
            </div>

            <div className="space-y-2 max-w-md mx-auto">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-[#17352B] text-balance">
                Booking Record Not Found
              </h2>
              <p className="text-sm text-slate-600 leading-relaxed">
                We could not retrieve this booking request for your account. Please check your bookings list or return home to submit a new request.
              </p>
            </div>

            <div className="flex flex-col sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={onViewBookings}
                className="w-full sm:flex-1 min-h-[48px] px-5 py-3 rounded-full bg-[#087F5B] hover:bg-[#066749] text-white text-sm font-semibold inline-flex items-center justify-center transition-colors"
              >
                View My Bookings
              </button>
              <button
                type="button"
                onClick={onGoHome}
                className="w-full sm:flex-1 min-h-[48px] px-5 py-3 rounded-full border border-[#087F5B]/20 bg-white hover:bg-[#EAF6F0]/60 text-[#17352B] text-sm font-semibold inline-flex items-center justify-center transition-colors"
              >
                Return Home
              </button>
            </div>
          </section>
        ) : (
          <div className="space-y-5 sm:space-y-6">
            {/* 2. Success Illustration */}
            <BookingSubmittedIllustration />

            {/* 3. Success Message */}
            <section
              aria-label="Booking Confirmation Message"
              className="text-center space-y-2 px-1"
            >
              <h2 className="font-display text-[22px] min-[390px]:text-2xl sm:text-[26px] font-bold text-[#17352B] leading-tight text-balance">
                Booking Request Submitted!
              </h2>
              <p className="text-[13px] sm:text-sm text-slate-600 leading-relaxed max-w-md mx-auto">
                Your service request has been successfully submitted. Nearby verified technicians will review your request and send you quotations.
              </p>
            </section>

            {/* 4. Request Details Light-Mint Rounded Card */}
            <section
              aria-label="Request Details"
              className="rounded-3xl bg-[#EAF6F0]/90 border border-[#087F5B]/12 p-4 sm:p-6 shadow-2xs space-y-4"
            >
              <h3 className="font-display text-sm sm:text-base font-bold text-[#087F5B]">
                Request Details
              </h3>

              <div className="divide-y divide-[#087F5B]/12">
                {/* A. Selected Service */}
                <div className="pb-3.5 flex items-center gap-3.5">
                  <span className="w-11 h-11 rounded-xl bg-[#D4EDE0] text-[#087F5B] flex items-center justify-center shrink-0">
                    <CategoryIcon className="w-5 h-5" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="font-display text-sm sm:text-base font-bold text-[#17352B] leading-snug break-words">
                      {CATEGORY_DISPLAY_NAMES[bookingRecord.categoryId]}
                    </p>
                    <p className="text-xs sm:text-sm text-slate-600 leading-snug break-words">
                      {bookingRecord.problemName}
                    </p>
                  </div>
                </div>

                {/* B. Service Location */}
                <div className="py-3.5 flex items-start gap-3">
                  <span className="w-8 h-8 rounded-lg flex items-center justify-center text-[#087F5B] shrink-0 mt-0.5">
                    <MapPin className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs sm:text-[13px] font-bold text-[#17352B]">
                      Service Location
                    </p>
                    <p className="text-xs sm:text-sm text-slate-600 leading-snug break-words">
                      {resolvedAddress.fullText}
                    </p>
                  </div>
                </div>

                {/* 5. Initial / Live Request Status */}
                <div className="py-3.5 flex items-start gap-3">
                  <span className="w-8 h-8 rounded-lg flex items-center justify-center text-[#087F5B] shrink-0 mt-0.5">
                    <Clock className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <p className="text-xs sm:text-[13px] font-bold text-[#17352B]">
                      Request Status
                    </p>
                    <p className="text-xs sm:text-sm font-medium text-[#087F5B] leading-snug break-words">
                      {getDisplayRequestStatus(bookingRecord)}
                    </p>
                  </div>
                </div>

                {/* C. Request ID with Copy Action */}
                <div className="pt-3.5 flex items-center justify-between gap-2">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-8 h-8 rounded-lg flex items-center justify-center text-[#087F5B] shrink-0 mt-0.5">
                      <Hash className="w-4 h-4 sm:w-[18px] sm:h-[18px]" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs sm:text-[13px] font-bold text-[#17352B]">
                        Request ID
                      </p>
                      <p className="font-mono text-xs sm:text-sm font-semibold text-slate-700 tabular-nums break-all">
                        {bookingRecord.id}
                      </p>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => void handleCopyRequestId()}
                    aria-label="Copy Request ID"
                    className="min-h-[44px] px-3 py-2 rounded-xl hover:bg-[#D4EDE0]/75 text-[#087F5B] text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    {copiedId ? (
                      <>
                        <Check className="w-4 h-4 shrink-0" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4 shrink-0" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </section>

            {/* 6. Track Your Request Button */}
            <div className="pt-1 pb-2">
              <button
                type="button"
                onClick={() => onTrackRequest(bookingRecord.id)}
                className="w-full min-h-[54px] px-6 py-3.5 rounded-full bg-[#087F5B] hover:bg-[#066749] active:scale-[0.995] text-white text-sm sm:text-[15px] font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-all"
              >
                <span>Track Your Request</span>
                <ArrowRight className="w-4 h-4 sm:w-5 sm:h-5 shrink-0" />
              </button>
            </div>
          </div>
        )}
      </main>
    </>
  );
};
