import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Flag,
  MapPin,
  MessageSquare,
  Navigation,
  ShieldCheck,
  Star,
  X,
  XCircle,
} from 'lucide-react';
import { BookingConversationModal } from './BookingConversationModal';
import { GpsMapMarkerItem, LiveGpsMap } from './LiveGpsMap';
import { MapsGroundingPanel } from './MapsGroundingPanel';
import { TechnicianReviewCard } from './TechnicianReviewCard';
import { UserAvatar } from './UserAvatar';
import { useAuth } from '../context/AuthContext';
import { formatPKR } from '../data/servicesCatalog';
import { RequestStatus, ServiceRequest, Technician } from '../types/fixnow';
import { calculateHaversineKm, estimateTravelMinutes, formatDistanceKm } from '../utils/geo';

interface RequestTrackerModalProps {
  request: ServiceRequest | null;
  onClose: () => void;
}

const NINE_STAGE_TIMELINE: { status: RequestStatus; label: string }[] = [
  { status: 'submitted', label: '1. Request Submitted' },
  { status: 'searching', label: '2. Searching for Technician' },
  { status: 'assigned', label: '3. Technician Assigned' },
  { status: 'travelling', label: '4. Technician Travelling' },
  { status: 'arrived', label: '5. Technician Arrived' },
  { status: 'estimate_submitted', label: '6. Estimate Submitted' },
  { status: 'estimate_approved', label: '7. Estimate Approved' },
  { status: 'in_progress', label: '8. Work In Progress' },
  { status: 'completed', label: '9. Service Completed' },
];

const STAGE_ORDER: Record<RequestStatus, number> = {
  submitted: 0,
  searching: 1,
  assigned: 2,
  travelling: 3,
  arrived: 4,
  estimate_submitted: 5,
  estimate_approved: 6,
  in_progress: 7,
  completed: 8,
  cancelled: -1,
};

export const RequestTrackerModal: React.FC<RequestTrackerModalProps> = ({
  request,
  onClose,
}) => {
  const {
    currentUser,
    dbState,
    respondToEstimate,
    cancelServiceRequest,
    submitServiceReview,
    selectTechnicianOffer,
    counterOfferTechnicianRate,
    reportBookingProblem,
  } = useAuth();
  const [rejectNote, setRejectNote] = useState('');
  const [showRejectInput, setShowRejectInput] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [negotiatingOfferId, setNegotiatingOfferId] = useState<string | null>(null);
  const [counterRates, setCounterRates] = useState<Record<string, string>>({});
  const [counterNotes, setCounterNotes] = useState<Record<string, string>>({});
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [submittingAction, setSubmittingAction] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);

  const assignedTechnician = useMemo(() => {
    if (!request?.assignedTechnicianId) return null;
    return (
      dbState.users.find(
        (u): u is Technician => u.id === request.assignedTechnicianId && u.role === 'technician'
      ) ?? null
    );
  }, [dbState.users, request?.assignedTechnicianId]);

  const trackerMarkers: GpsMapMarkerItem[] = useMemo(() => {
    if (!request) return [];
    const items: GpsMapMarkerItem[] = [];
    if (request.location) {
      items.push({
        id: `req-${request.id}`,
        kind: 'customer',
        position: { lat: request.location.lat, lng: request.location.lng },
        title: `${request.customerName} (Service Location)`,
        subtitle: request.addressLine ? `${request.addressLine}, ${request.area}` : request.area,
        updatedAt: request.location.updatedAt,
      });
    }
    if (assignedTechnician?.location) {
      const distKm = request.location
        ? calculateHaversineKm(request.location, assignedTechnician.location)
        : undefined;
      items.push({
        id: `tech-${assignedTechnician.id}`,
        kind:
          assignedTechnician.availability === 'busy'
            ? 'technician_busy'
            : assignedTechnician.availability === 'online'
              ? 'technician_online'
              : 'technician_offline',
        position: { lat: assignedTechnician.location.lat, lng: assignedTechnician.location.lng },
        title: assignedTechnician.fullName,
        subtitle: `${request.status.replace('_', ' ')} · ${assignedTechnician.area}`,
        distanceKm: distKm,
        updatedAt: assignedTechnician.location.updatedAt,
      });
    } else if (request.status === 'searching' && request.offeredTechnicianIds?.length) {
      request.offeredTechnicianIds.forEach((techId) => {
        const candTech = dbState.users.find(
          (u): u is Technician => u.id === techId && u.role === 'technician'
        );
        if (!candTech?.location) return;
        const asn = dbState.assignments.find(
          (a) => a.requestId === request.id && a.technicianId === techId
        );
        const distKm = request.location
          ? calculateHaversineKm(request.location, candTech.location)
          : undefined;
        items.push({
          id: `offer-${candTech.id}`,
          kind: 'technician_online',
          position: { lat: candTech.location.lat, lng: candTech.location.lng },
          title: candTech.fullName,
          subtitle:
            asn?.status === 'rate_offered' && asn.offeredRate
              ? `Offered ${formatPKR(asn.offeredRate)}`
              : 'Request sent · Awaiting rate offer',
          distanceKm: distKm,
          updatedAt: candTech.location.updatedAt,
        });
      });
    }
    return items;
  }, [assignedTechnician, dbState.assignments, dbState.users, request]);

  const rateOffers = useMemo(() => {
    if (!request) return [];
    return dbState.assignments
      .filter((a) => a.requestId === request.id && a.status === 'rate_offered')
      .map((assignment) => {
        const tech = dbState.users.find(
          (u): u is Technician => u.id === assignment.technicianId && u.role === 'technician'
        );
        const distanceKm =
          request.location && tech?.location
            ? calculateHaversineKm(request.location, tech.location)
            : undefined;
        return { assignment, tech, distanceKm };
      });
  }, [dbState.assignments, dbState.users, request]);

  const liveDistanceKm = useMemo(() => {
    if (!request?.location || !assignedTechnician?.location) return null;
    return calculateHaversineKm(request.location, assignedTechnician.location);
  }, [assignedTechnician?.location, request?.location]);

  const existingReview = useMemo(() => {
    if (!request) return undefined;
    return request.review ?? dbState.reviews.find((r) => r.requestId === request.id);
  }, [dbState.reviews, request]);

  if (!request) return null;

  const currentStageIndex = STAGE_ORDER[request.status];
  const canCancel =
    request.status !== 'in_progress' &&
    request.status !== 'completed' &&
    request.status !== 'cancelled';

  const handleApproveEstimate = async () => {
    if (submittingAction) return;
    setActionError(null);
    setSubmittingAction(true);
    try {
      const res = await respondToEstimate(request.id, 'approved');
      if (res.error) setActionError(res.error);
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleRejectEstimate = async () => {
    if (submittingAction) return;
    setActionError(null);
    setSubmittingAction(true);
    try {
      const res = await respondToEstimate(request.id, 'rejected', rejectNote.trim());
      if (res.error) {
        setActionError(res.error);
      } else {
        setShowRejectInput(false);
        setRejectNote('');
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleCancelRequest = async () => {
    if (submittingAction) return;
    setActionError(null);
    setActionSuccess(null);
    setSubmittingAction(true);
    try {
      const res = await cancelServiceRequest(request.id);
      if (res.error) setActionError(res.error);
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSelectOffer = async (assignmentId: string, technicianName: string, rate: number) => {
    if (submittingAction) return;
    setActionError(null);
    setActionSuccess(null);
    setSubmittingAction(true);
    try {
      const res = await selectTechnicianOffer(request.id, assignmentId);
      if (res.error) {
        setActionError(res.error);
        return;
      }
      setNegotiatingOfferId(null);
      setActionSuccess(
        `${technicianName} selected at ${formatPKR(rate)}. Live arrival tracking is now active.`
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleSendCounterOffer = async (assignmentId: string, technicianName: string) => {
    if (submittingAction) return;
    setActionError(null);
    setActionSuccess(null);
    const rawRate = Number(counterRates[assignmentId]);
    if (Number.isNaN(rawRate) || rawRate < 500) {
      setActionError('Please enter a valid counter-offer rate of at least Rs. 500.');
      return;
    }
    setSubmittingAction(true);
    try {
      const res = await counterOfferTechnicianRate(
        request.id,
        assignmentId,
        rawRate,
        counterNotes[assignmentId]
      );
      if (res.error) {
        setActionError(res.error);
        return;
      }
      setNegotiatingOfferId(null);
      setActionSuccess(
        `Counter-offer of ${formatPKR(rawRate)} sent to ${technicianName}.`
      );
    } finally {
      setSubmittingAction(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Request ${request.id} Details`}
    >
      <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <p className="font-mono text-xs text-slate-500">
              {request.id} · <span className="font-sans capitalize">{request.urgency} priority</span>
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0B1B36]">
              {request.problemName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close request tracker"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {actionError && (
            <div
              role="alert"
              className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
              <span>{actionError}</span>
            </div>
          )}

          {actionSuccess && (
            <div
              role="status"
              className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex items-start gap-2.5"
            >
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              <span>{actionSuccess}</span>
            </div>
          )}

          {/* Request Summary */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
            <p className="text-sm text-slate-800 leading-relaxed">{request.description}</p>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-500 pt-1">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5" />
                {request.addressLine ? `${request.addressLine}, ${request.area}` : request.area}
              </span>
              {request.assignedTechnicianName && (
                <span className="inline-flex items-center gap-1.5 font-medium text-slate-800">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                  Technician: {request.assignedTechnicianName}
                </span>
              )}
              {request.agreedRate ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800 tabular-nums">
                  Agreed Rate: {formatPKR(request.agreedRate)}
                </span>
              ) : request.customerProposedRate ? (
                <span className="inline-flex items-center gap-1.5 font-semibold text-slate-700 tabular-nums">
                  Your Target Budget: {formatPKR(request.customerProposedRate)}
                </span>
              ) : null}
              {typeof liveDistanceKm === 'number' && (
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 tabular-nums">
                  <Navigation className="w-3.5 h-3.5" />
                  {formatDistanceKm(liveDistanceKm)} away (~{estimateTravelMinutes(liveDistanceKm)} min)
                </span>
              )}
              {request.preferredSchedule && (
                <span className="inline-flex items-center gap-1.5 text-slate-600">
                  <Clock className="w-3.5 h-3.5" />
                  {request.preferredSchedule.mode === 'scheduled' &&
                  request.preferredSchedule.date
                    ? `${request.preferredSchedule.date} · ${request.preferredSchedule.timeSlot || ''}`
                    : request.preferredSchedule.mode === 'urgent'
                      ? 'Urgent Dispatch'
                      : 'Flexible Timing'}
                </span>
              )}
            </div>
            {request.locationInstructions && (
              <p className="text-xs text-slate-600 pt-1">
                Instructions: {request.locationInstructions}
              </p>
            )}
            {request.problemPhotos && request.problemPhotos.length > 0 && (
              <div className="grid grid-cols-4 gap-2 pt-2 max-w-xs">
                {request.problemPhotos.map((src, idx) => (
                  <img
                    key={idx}
                    src={src}
                    alt={`Problem photo ${idx + 1}`}
                    className="w-full aspect-square object-cover rounded-xl border border-slate-200"
                  />
                ))}
              </div>
            )}
          </div>

          {/* Technician Rate Offers & Customer Negotiation */}
          {request.status === 'searching' &&
            currentUser?.role === 'customer' &&
            currentUser.id === request.customerId && (
              <div className="rounded-2xl border border-slate-200 p-5 space-y-4 bg-white">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-base font-semibold text-[#0B1B36]">
                      Technician Rate Offers &amp; Negotiation
                    </h3>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Compare offered rates from nearby verified technicians, negotiate, and select who you want.
                    </p>
                  </div>
                  <span className="text-xs font-semibold text-emerald-700 tabular-nums">
                    {rateOffers.length} offer{rateOffers.length === 1 ? '' : 's'} received
                  </span>
                </div>

                {rateOffers.length === 0 ? (
                  <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 leading-relaxed">
                    {request.offeredTechnicianIds && request.offeredTechnicianIds.length > 0
                      ? `Sent to ${request.offeredTechnicianIds.length} nearby verified technician${request.offeredTechnicianIds.length > 1 ? 's' : ''}. Rate offers will appear here as soon as a technician quotes a price.`
                      : 'Waiting for nearby verified technicians to come online and submit rate offers.'}
                  </div>
                ) : (
                  <div className="space-y-3.5">
                    {rateOffers.map(({ assignment, tech, distanceKm }) => {
                      const isNegotiating = negotiatingOfferId === assignment.id;
                      const offeredAmount = assignment.offeredRate || 0;
                      return (
                        <div
                          key={assignment.id}
                          className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-start gap-3 min-w-0">
                              <UserAvatar
                                name={assignment.technicianName}
                                imageUrl={tech?.profilePicture}
                                size="md"
                              />
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <p className="text-sm font-bold text-[#0B1B36]">
                                    {assignment.technicianName}
                                  </p>
                                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700">
                                    <ShieldCheck className="w-3.5 h-3.5" />
                                    Verified
                                  </span>
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-2 tabular-nums">
                                  {tech && (
                                    <span className="inline-flex items-center gap-1">
                                      <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                                      {tech.reviewCount > 0
                                        ? `${tech.rating.toFixed(1)} (${tech.reviewCount})`
                                        : 'New'}
                                    </span>
                                  )}
                                  {typeof distanceKm === 'number' && (
                                    <span className="text-emerald-700 font-semibold">
                                      · {formatDistanceKm(distanceKm)} away
                                    </span>
                                  )}
                                  <span>· {assignment.matchingScore}% match</span>
                                </p>
                              </div>
                            </div>

                            <div className="text-left sm:text-right shrink-0">
                              <p className="text-[11px] text-slate-500">Offered Rate</p>
                              <p className="font-display text-lg font-bold text-emerald-700 tabular-nums">
                                {formatPKR(offeredAmount)}
                              </p>
                              {assignment.negotiationStatus === 'customer_countered' &&
                                assignment.customerCounterRate && (
                                  <p className="text-[11px] font-semibold text-amber-700 tabular-nums">
                                    Your counter: {formatPKR(assignment.customerCounterRate)}
                                  </p>
                                )}
                            </div>
                          </div>

                          {assignment.offerNote && (
                            <p className="text-xs text-slate-600 bg-white border border-slate-200/80 rounded-xl px-3 py-2">
                              <span className="font-semibold text-slate-700">Technician note: </span>
                              {assignment.offerNote}
                            </p>
                          )}

                          {assignment.negotiationHistory && assignment.negotiationHistory.length > 0 && (
                            <div className="space-y-1.5 pt-1">
                              <p className="text-[11px] font-semibold text-slate-500">
                                Negotiation Log
                              </p>
                              <div className="space-y-1">
                                {assignment.negotiationHistory.slice(-3).map((entry, idx) => (
                                  <div
                                    key={`${entry.timestamp}-${idx}`}
                                    className="text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2 bg-white/80 rounded-lg px-2.5 py-1.5 border border-slate-200/60"
                                  >
                                    <span>
                                      <strong className="text-slate-800">
                                        {entry.sender === 'technician' ? assignment.technicianName : 'You'}
                                      </strong>{' '}
                                      proposed{' '}
                                      <strong className="text-emerald-800 tabular-nums">
                                        {formatPKR(entry.rate)}
                                      </strong>
                                      {entry.note ? ` — "${entry.note}"` : ''}
                                    </span>
                                    <span className="text-[10px] text-slate-400 tabular-nums">
                                      {new Date(entry.timestamp).toLocaleTimeString([], {
                                        hour: '2-digit',
                                        minute: '2-digit',
                                      })}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {isNegotiating && (
                            <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-3">
                              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div>
                                  <label
                                    htmlFor={`counter-rate-${assignment.id}`}
                                    className="block text-[11px] font-semibold text-slate-700 mb-1"
                                  >
                                    Your Counter-Offer Rate (PKR)
                                  </label>
                                  <input
                                    id={`counter-rate-${assignment.id}`}
                                    type="number"
                                    min={500}
                                    value={counterRates[assignment.id] ?? ''}
                                    onChange={(e) =>
                                      setCounterRates((prev) => ({
                                        ...prev,
                                        [assignment.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="e.g. 1200"
                                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`counter-note-${assignment.id}`}
                                    className="block text-[11px] font-semibold text-slate-700 mb-1"
                                  >
                                    Message (Optional)
                                  </label>
                                  <input
                                    id={`counter-note-${assignment.id}`}
                                    type="text"
                                    value={counterNotes[assignment.id] ?? ''}
                                    onChange={(e) =>
                                      setCounterNotes((prev) => ({
                                        ...prev,
                                        [assignment.id]: e.target.value,
                                      }))
                                    }
                                    placeholder="e.g., Please include visit check in this rate"
                                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                                  />
                                </div>
                              </div>
                              <div className="flex flex-col-reverse sm:flex-row gap-2 justify-end">
                                <button
                                  type="button"
                                  onClick={() => setNegotiatingOfferId(null)}
                                  className="w-full sm:w-auto min-h-[40px] px-3.5 py-2 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs font-semibold text-[#0D3B20] inline-flex items-center justify-center text-center transition-colors"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={submittingAction}
                                  onClick={() =>
                                    void handleSendCounterOffer(assignment.id, assignment.technicianName)
                                  }
                                  className="w-full sm:w-auto min-h-[40px] px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center"
                                >
                                  Send Counter-Offer
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                            <button
                              type="button"
                              onClick={() => {
                                if (isNegotiating) {
                                  setNegotiatingOfferId(null);
                                  return;
                                }
                                setCounterRates((prev) => ({
                                  ...prev,
                                  [assignment.id]:
                                    prev[assignment.id] ??
                                    String(
                                      assignment.customerCounterRate ??
                                        Math.max(500, Math.round(offeredAmount * 0.9))
                                    ),
                                }));
                                setNegotiatingOfferId(assignment.id);
                              }}
                              className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-[#0D3B20] text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5 transition-colors"
                            >
                              <MessageSquare className="w-4 h-4 shrink-0" />
                              <span>{isNegotiating ? 'Hide Counter-Offer' : 'Negotiate Rate'}</span>
                            </button>

                            <button
                              type="button"
                              disabled={submittingAction}
                              onClick={() =>
                                void handleSelectOffer(
                                  assignment.id,
                                  assignment.technicianName,
                                  offeredAmount
                                )
                              }
                              className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-1.5 transition-colors"
                            >
                              <CheckCircle2 className="w-4 h-4 shrink-0" />
                              <span>Select Offer ({formatPKR(offeredAmount)})</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

          {/* Live GPS Map Tracking */}
          {trackerMarkers.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
                  Live GPS Location Map
                </h3>
                <span className="text-[11px] text-emerald-700 font-semibold">
                  {assignedTechnician?.location
                    ? 'Technician live pin synced'
                    : request.status === 'searching'
                      ? 'Nearby offered technicians'
                      : 'Customer GPS pin'}
                </span>
              </div>
              <LiveGpsMap
                markers={trackerMarkers}
                center={request.location ? { lat: request.location.lat, lng: request.location.lng } : null}
                heightClassName="h-[240px]"
                focusKey={`tracker-${request.id}`}
              />
            </div>
          )}

          {request.mapsGrounding && (
            <MapsGroundingPanel
              insight={request.mapsGrounding}
              loading={false}
              error={null}
            />
          )}

          {/* Post-Completion Customer Review & Rating */}
          {request.status === 'completed' && request.assignedTechnicianId && (
            <TechnicianReviewCard
              requestId={request.id}
              technicianName={
                assignedTechnician?.fullName ||
                request.assignedTechnicianName ||
                'Assigned Technician'
              }
              technicianPicture={assignedTechnician?.profilePicture}
              existingReview={existingReview}
              canSubmit={currentUser?.role === 'customer' && currentUser.id === request.customerId}
              onSubmitReview={(payload) =>
                submitServiceReview({
                  requestId: request.id,
                  rating: payload.rating,
                  comment: payload.comment,
                  tags: payload.tags,
                })
              }
            />
          )}

          {/* Estimate Approval Card */}
          {request.estimate && (
            <div className="rounded-2xl border border-slate-200 p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-mono text-slate-500">{request.estimate.id}</p>
                  <h3 className="font-display text-base font-semibold text-[#0B1B36]">
                    Service Cost Estimate
                  </h3>
                </div>
                <span
                  className={`text-xs font-semibold capitalize ${
                    request.estimate.status === 'approved'
                      ? 'text-emerald-700'
                      : request.estimate.status === 'rejected'
                        ? 'text-rose-700'
                        : 'text-amber-700'
                  }`}
                >
                  {request.estimate.status}
                </span>
              </div>

              <div className="divide-y divide-slate-100 text-xs">
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-600">Labour Charges</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatPKR(request.estimate.labourCost)}
                  </span>
                </div>
                <div className="py-2 flex items-center justify-between">
                  <span className="text-slate-600">Parts / Material Cost</span>
                  <span className="font-semibold text-slate-900 tabular-nums">
                    {formatPKR(request.estimate.partsCost)}
                  </span>
                </div>
                {request.estimate.additionalCharges > 0 && (
                  <div className="py-2 flex items-center justify-between">
                    <span className="text-slate-600">Additional Charges</span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {formatPKR(request.estimate.additionalCharges)}
                    </span>
                  </div>
                )}
                <div className="pt-3 flex items-center justify-between text-sm">
                  <span className="font-bold text-slate-900">Total Estimated Cost</span>
                  <span className="font-display font-bold text-emerald-700 tabular-nums">
                    {formatPKR(request.estimate.totalCost)}
                  </span>
                </div>
              </div>

              {request.estimate.notes && (
                <p className="text-xs text-slate-600 bg-slate-50 p-3 rounded-xl">
                  {request.estimate.notes}
                </p>
              )}

              {request.status === 'estimate_submitted' && (
                <div className="space-y-3 pt-1">
                  {showRejectInput && (
                    <div className="space-y-2">
                      <label htmlFor="reject-reason" className="block text-xs font-semibold text-slate-700">
                        Reason for Rejection (Optional)
                      </label>
                      <input
                        id="reject-reason"
                        type="text"
                        value={rejectNote}
                        onChange={(e) => setRejectNote(e.target.value)}
                        placeholder="e.g., Parts cost is higher than expected"
                        className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
                      />
                    </div>
                  )}

                  <div className="flex flex-col sm:flex-row gap-2.5">
                    {!showRejectInput ? (
                      <button
                        type="button"
                        onClick={() => setShowRejectInput(true)}
                        className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 text-xs font-semibold inline-flex items-center justify-center text-center gap-1.5"
                      >
                        <XCircle className="w-4 h-4 shrink-0" />
                        <span>Reject Estimate</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={submittingAction}
                        onClick={() => void handleRejectEstimate()}
                        className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center justify-center text-center"
                      >
                        Confirm Rejection
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={submittingAction}
                      onClick={() => void handleApproveEstimate()}
                      className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-1.5 transition-colors"
                    >
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>Approve Estimate</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* 9-Stage Service Tracking Timeline */}
          <div className="space-y-3">
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
              9-Stage Service Tracking Timeline
            </h3>

            {request.status === 'cancelled' ? (
              <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">
                This request was cancelled before work began.
              </div>
            ) : (
              <ol className="space-y-2.5">
                {NINE_STAGE_TIMELINE.map((step, idx) => {
                  const historyEntry = [...request.statusHistory]
                    .reverse()
                    .find((h) => h.status === step.status);
                  const reached = currentStageIndex >= idx;
                  const isCurrent = currentStageIndex === idx;

                  return (
                    <li
                      key={step.status}
                      className={`p-3 rounded-xl border flex items-start justify-between gap-3 ${
                        isCurrent
                          ? 'bg-emerald-50/70 border-emerald-600/40'
                          : reached
                            ? 'bg-white border-slate-200'
                            : 'bg-slate-50/60 border-slate-200/60 opacity-60'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                            reached
                              ? 'bg-[#16803C] text-white'
                              : 'bg-slate-200 text-slate-500'
                          }`}
                        >
                          {reached ? (
                            <CheckCircle2 className="w-3.5 h-3.5" />
                          ) : (
                            <Clock className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div>
                          <p className="text-xs font-semibold text-slate-900">{step.label}</p>
                          {historyEntry?.note && (
                            <p className="text-[11px] text-slate-600 mt-0.5">{historyEntry.note}</p>
                          )}
                        </div>
                      </div>

                      {historyEntry && (
                        <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                          {new Date(historyEntry.timestamp).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                      )}
                    </li>
                  );
                })}
              </ol>
            )}
          </div>

          {/* Report Problem to Admin */}
          {currentUser && (currentUser.id === request.customerId || currentUser.id === request.assignedTechnicianId) && reportOpen && (
            <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2.5">
              <label htmlFor="report-problem-input" className="block text-xs font-semibold text-amber-950">
                Report a Booking Issue to FixNow Administration
              </label>
              <textarea
                id="report-problem-input"
                rows={2}
                value={reportReason}
                onChange={(e) => setReportReason(e.target.value)}
                placeholder="Describe any delay, charge dispute, or service concern..."
                className="w-full p-2.5 rounded-xl border border-amber-300 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-[#16803C]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setReportOpen(false);
                    setReportReason('');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={async () => {
                    if (submittingAction) return;
                    setActionError(null);
                    setActionSuccess(null);
                    setSubmittingAction(true);
                    try {
                      const res = await reportBookingProblem(request.id, reportReason);
                      if (res.error) {
                        setActionError(res.error);
                        return;
                      }
                      setReportOpen(false);
                      setReportReason('');
                      setActionSuccess('Issue reported to FixNow administrators.');
                    } finally {
                      setSubmittingAction(false);
                    }
                  }}
                  className="px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 disabled:opacity-60 text-white text-xs font-semibold"
                >
                  Send Report
                </button>
              </div>
            </div>
          )}

          {/* Actions Footer */}
          <div className="pt-3 border-t border-slate-200 flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
            <div className="flex flex-col sm:flex-row gap-2">
              {currentUser?.role === 'customer' &&
                currentUser.id === request.customerId &&
                request.assignedTechnicianId && (
                  <button
                    type="button"
                    onClick={() => setChatOpen(true)}
                    className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold min-h-[44px] inline-flex items-center justify-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5 shrink-0" />
                    <span>Message Technician</span>
                  </button>
                )}
              {currentUser &&
                (currentUser.id === request.customerId ||
                  currentUser.id === request.assignedTechnicianId) && (
                  <button
                    type="button"
                    onClick={() => setReportOpen((v) => !v)}
                    className="w-full sm:w-auto px-3.5 py-2.5 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-semibold min-h-[44px] inline-flex items-center justify-center gap-1.5"
                  >
                    <Flag className="w-3.5 h-3.5 shrink-0" />
                    <span>Report Issue</span>
                  </button>
                )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
              {canCancel && (
                <button
                  type="button"
                  disabled={submittingAction}
                  onClick={() => void handleCancelRequest()}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl border border-rose-300 text-rose-700 hover:bg-rose-50 disabled:opacity-60 text-xs font-semibold min-h-[44px] inline-flex items-center justify-center text-center"
                >
                  Cancel Request
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-[#0D3B20] text-xs font-semibold min-h-[44px] inline-flex items-center justify-center text-center transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      </div>
      {chatOpen &&
        currentUser?.role === 'customer' &&
        currentUser.id === request.customerId &&
        request.assignedTechnicianId && (
          <BookingConversationModal
            booking={request}
            viewerRole="customer"
            contactPhone={assignedTechnician?.phone}
            onClose={() => setChatOpen(false)}
          />
        )}
    </div>
  );
};
