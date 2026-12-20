import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  Clock,
  Hammer,
  Image,
  LocateFixed,
  MapPin,
  Navigation,
  User,
  X,
} from 'lucide-react';
import { OsmLeafletMap, OsmMapMarker } from './OsmLeafletMap';
import { MapsGroundingPanel } from './MapsGroundingPanel';
import { TechnicianReviewCard } from './TechnicianReviewCard';
import { useAuth } from '../context/AuthContext';
import { formatPKR, HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { useGeolocation } from '../hooks/useGeolocation';
import { fetchMapsGroundingInsight } from '../services/mapsGroundingClient';
import { MapsGroundingInsight, ServiceRequest, Technician } from '../types/fixnow';
import { calculateHaversineKm, estimateTravelMinutes, formatDistanceKm } from '../utils/geo';

interface TechnicianJobModalProps {
  request: ServiceRequest | null;
  defaultRate: number;
  onClose: () => void;
  onOpenNavigation?: (requestId: string) => void;
}

const PROGRESS_LABELS: Record<ServiceRequest['status'], string> = {
  submitted: 'Submitted',
  searching: 'Searching Technician',
  assigned: 'Assigned to You',
  travelling: 'Travelling to Location',
  arrived: 'Arrived at Doorstep',
  estimate_submitted: 'Estimate Submitted (Awaiting Customer)',
  estimate_approved: 'Estimate Approved — Ready to Start',
  in_progress: 'Work In Progress',
  completed: 'Service Completed',
  cancelled: 'Cancelled',
};

function getSafeProblemPhotoUrl(value: string): string | null {
  const source = value.trim();
  if (/^data:image\/(?:jpeg|png|webp);base64,/i.test(source)) return source;

  try {
    const url = new URL(source);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export const TechnicianJobModal: React.FC<TechnicianJobModalProps> = ({
  request,
  defaultRate,
  onClose,
  onOpenNavigation,
}) => {
  const { currentUser, dbState, updateJobProgress, submitJobEstimate, updateLocation } = useAuth();
  const technician = currentUser as Technician;
  const geo = useGeolocation();

  const [labourCost, setLabourCost] = useState(
    String(request?.agreedRate ?? defaultRate ?? 1500)
  );
  const [partsCost, setPartsCost] = useState('0');
  const [additionalCharges, setAdditionalCharges] = useState('0');
  const [estimateNotes, setEstimateNotes] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [areaInsight, setAreaInsight] = useState<MapsGroundingInsight | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const [insightError, setInsightError] = useState<string | null>(null);
  const [submittingAction, setSubmittingAction] = useState(false);
  const [unavailablePhotoUrls, setUnavailablePhotoUrls] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (request) {
      setLabourCost(String(request.estimate?.labourCost ?? request.agreedRate ?? (defaultRate || 1500)));
      setPartsCost(String(request.estimate?.partsCost ?? 0));
      setAdditionalCharges(String(request.estimate?.additionalCharges ?? 0));
      setEstimateNotes(request.estimate?.notes ?? '');
      setFeedback(null);
      setAreaInsight(request.mapsGrounding ?? null);
      setInsightError(null);
      setUnavailablePhotoUrls(new Set());
    }
  }, [request?.id, request?.agreedRate, defaultRate]);

  const osmMarkers: OsmMapMarker[] = useMemo(() => {
    if (!request) return [];
    const items: OsmMapMarker[] = [];
    if (request.location) {
      items.push({
        id: `cust-${request.id}`,
        kind: 'customer',
        position: { lat: request.location.lat, lng: request.location.lng },
        label: 'Customer Location',
        sublabel: request.addressLine ? `${request.addressLine}, ${request.area}` : request.area,
      });
    }
    if (technician?.location) {
      items.push({
        id: `tech-self-${technician.id}`,
        kind: 'technician',
        position: { lat: technician.location.lat, lng: technician.location.lng },
        label: 'Your Position',
        sublabel: technician.area,
      });
    }
    return items;
  }, [request, technician]);

  const liveDistanceKm = useMemo(() => {
    if (!request?.location || !technician?.location) return null;
    return calculateHaversineKm(request.location, technician.location);
  }, [request?.location, technician?.location]);

  if (!request) return null;

  const handleRefreshMyGps = async () => {
    const detected = await geo.detectOnce();
    if (detected) {
      await updateLocation(detected);
      setFeedback({ ok: true, text: 'Your live GPS location has been updated for the customer.' });
    }
  };

  const handleLookupCustomerArea = async () => {
    setInsightLoading(true);
    setInsightError(null);
    const res = await fetchMapsGroundingInsight({
      lat: request.location?.lat,
      lng: request.location?.lng,
      areaQuery: request.addressLine ? `${request.addressLine}, ${request.area}` : request.area,
      categoryName: request.problemName,
    });
    setInsightLoading(false);
    if (res.error) {
      setInsightError(res.error);
    } else if (res.insight) {
      setAreaInsight(res.insight);
    }
  };

  const category = HOME_SERVICE_CATEGORIES.find((c) => c.id === request.categoryId);
  const parsedLabour = Math.max(0, Number(labourCost) || 0);
  const parsedParts = Math.max(0, Number(partsCost) || 0);
  const parsedAdditional = Math.max(0, Number(additionalCharges) || 0);
  const calculatedTotal = Math.round(parsedLabour + parsedParts + parsedAdditional);

  const handleProgress = async (nextStatus: 'travelling' | 'arrived' | 'in_progress' | 'completed') => {
    if (submittingAction) return;
    setFeedback(null);
    setSubmittingAction(true);
    try {
      const res = await updateJobProgress(request.id, nextStatus);
      if (res.error) {
        setFeedback({ ok: false, text: res.error });
      } else {
        setFeedback({
          ok: true,
          text: `Job updated to "${PROGRESS_LABELS[nextStatus]}".`,
        });
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  const handleEstimateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingAction) return;
    setFeedback(null);
    setSubmittingAction(true);
    try {
      const res = await submitJobEstimate({
        requestId: request.id,
        labourCost: Number(labourCost),
        partsCost: Number(partsCost),
        additionalCharges: Number(additionalCharges),
        notes: estimateNotes,
      });
      if (res.error) {
        setFeedback({ ok: false, text: res.error });
      } else {
        setFeedback({
          ok: true,
          text: `PKR estimate (${formatPKR(calculatedTotal)}) sent to ${request.customerName} for approval.`,
        });
      }
    } finally {
      setSubmittingAction(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Job ${request.id} Details`}
    >
      <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <p className="font-mono text-xs text-slate-500">
              {request.id} · <span className="font-sans">{category?.name || request.categoryId}</span> ·{' '}
              <span className="font-sans capitalize font-semibold text-slate-700">
                {request.urgency} priority
              </span>
            </p>
            <h2 className="font-display text-lg sm:text-xl font-semibold text-[#0B1B36]">
              {request.problemName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close job details"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {feedback && (
            <div
              role="alert"
              className={`p-3.5 rounded-xl border text-xs font-medium flex items-start gap-2.5 ${
                feedback.ok
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {feedback.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              )}
              <span>{feedback.text}</span>
            </div>
          )}

          {/* Customer & Location Details */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                <User className="w-3.5 h-3.5 text-[#0B1B36]" />
                Customer: {request.customerName}
              </span>
              <span className="text-xs font-semibold text-emerald-700">
                {PROGRESS_LABELS[request.status]}
              </span>
            </div>
            <p className="text-sm text-slate-700 leading-relaxed">{request.description}</p>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs text-slate-500 inline-flex items-center gap-1.5">
                <MapPin className="w-3.5 h-3.5 shrink-0" />
                {request.addressLine ? `${request.addressLine}, ${request.area}` : request.area}
              </p>
              <div className="flex flex-wrap items-center gap-3">
                {request.agreedRate && (
                  <span className="text-xs font-semibold text-emerald-800 tabular-nums">
                    Agreed Rate: {formatPKR(request.agreedRate)}
                  </span>
                )}
                {typeof liveDistanceKm === 'number' && (
                  <span className="text-xs font-semibold text-emerald-700 inline-flex items-center gap-1 tabular-nums">
                    <Navigation className="w-3.5 h-3.5" />
                    {formatDistanceKm(liveDistanceKm)} (~{estimateTravelMinutes(liveDistanceKm)} min)
                  </span>
                )}
              </div>
            </div>
          </div>

          {request.problemPhotos && request.problemPhotos.length > 0 && (
            <section className="space-y-2.5" aria-labelledby="problem-photos-heading">
              <div className="flex items-center gap-2">
                <Image className="w-4 h-4 text-emerald-700" />
                <h3
                  id="problem-photos-heading"
                  className="font-display text-sm sm:text-base font-semibold text-[#0B1B36]"
                >
                  Customer Problem Photos
                </h3>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {request.problemPhotos.map((photoUrl, index) => {
                  const safeUrl = getSafeProblemPhotoUrl(photoUrl);
                  const unavailable = !safeUrl || unavailablePhotoUrls.has(photoUrl);
                  return (
                    <div
                      key={`${index}-${photoUrl}`}
                      className="rounded-xl border border-slate-200 bg-slate-50 p-2"
                    >
                      {unavailable ? (
                        <div
                          role="img"
                          aria-label={`Problem photo ${index + 1} is unavailable`}
                          className="aspect-[4/3] rounded-lg bg-slate-100 flex items-center justify-center px-4 text-center text-xs text-slate-500"
                        >
                          This photo could not be loaded.
                        </div>
                      ) : (
                        <a
                          href={safeUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Open customer problem photo ${index + 1} at full size`}
                          className="block rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        >
                          <img
                            src={safeUrl}
                            alt={`Customer problem photo ${index + 1}`}
                            loading="lazy"
                            onError={() =>
                              setUnavailablePhotoUrls((current) => new Set(current).add(photoUrl))
                            }
                            className="w-full aspect-[4/3] object-contain rounded-lg bg-white"
                          />
                          <span className="block pt-1.5 text-center text-[11px] font-medium text-slate-600">
                            Open full-size photo
                          </span>
                        </a>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Live Route & Customer Pin Map */}
          <div className="space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <h3 className="font-display text-sm sm:text-base font-semibold text-[#0B1B36]">
                Customer & Technician GPS Map
              </h3>
              <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                <button
                  type="button"
                  disabled={insightLoading}
                  onClick={() => void handleLookupCustomerArea()}
                  className="px-3 py-2 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs font-semibold text-[#0D3B20] min-h-[40px] inline-flex items-center justify-center text-center transition-colors"
                >
                  Area & Supply Context
                </button>
                <button
                  type="button"
                  disabled={geo.status === 'locating'}
                  onClick={() => void handleRefreshMyGps()}
                  className="px-3.5 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-1.5 min-h-[40px] transition-colors"
                >
                  <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                  <span>{geo.status === 'locating' ? 'Updating...' : 'Update My GPS'}</span>
                </button>
              </div>
            </div>

            {geo.error && (
              <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                {geo.error}
              </p>
            )}

            <OsmLeafletMap
              markers={osmMarkers}
              center={request.location ? { lat: request.location.lat, lng: request.location.lng } : null}
              heightClassName="h-[230px]"
            />

            {onOpenNavigation &&
              request.status !== 'completed' &&
              request.status !== 'cancelled' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenNavigation(request.id);
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-xs"
                >
                  <Navigation className="w-4 h-4 shrink-0" />
                  <span>Open Live OpenStreetMap Navigation</span>
                </button>
              )}

            <MapsGroundingPanel
              insight={areaInsight}
              loading={insightLoading}
              error={insightError}
              onRefresh={() => void handleLookupCustomerArea()}
              title="Customer Area & Hardware Context"
            />
          </div>

          {/* Valid State-Machine Action Area */}
          {request.status === 'assigned' && (
            <div className="rounded-2xl border border-slate-200 p-5 space-y-3 bg-white">
              <h3 className="font-display text-sm font-bold text-[#0D3B20]">
                Step 1: Dispatch to Customer Location
              </h3>
              <p className="text-xs text-slate-600">
                Confirm when you leave for {request.area} so {request.customerName} receives live travel status.
              </p>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void handleProgress('travelling')}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-2"
              >
                <Navigation className="w-4 h-4 text-emerald-100 shrink-0" />
                <span>Start Travelling</span>
              </button>
            </div>
          )}

          {request.status === 'travelling' && (
            <div className="rounded-2xl border border-slate-200 p-5 space-y-3 bg-white">
              <h3 className="font-display text-sm font-bold text-[#0B1B36]">
                Step 2: Confirm Arrival
              </h3>
              <p className="text-xs text-slate-600">
                Mark arrival once you reach {request.addressLine ? request.addressLine : request.area} to unlock inspection & PKR estimate submission.
              </p>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void handleProgress('arrived')}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-2 transition-colors"
              >
                <MapPin className="w-4 h-4 shrink-0" />
                <span>Mark Arrived at Location</span>
              </button>
            </div>
          )}

          {request.status === 'arrived' && (
            <form
              onSubmit={handleEstimateSubmit}
              className="rounded-2xl border border-slate-200 p-5 space-y-4 bg-white"
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="font-display text-base font-bold text-[#0B1B36] flex items-center gap-2">
                    <Calculator className="w-4 h-4 text-emerald-700" />
                    <span>Submit PKR Service Estimate</span>
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Inspect the fault and provide an itemised quote for customer approval before starting repair.
                  </p>
                </div>
              </div>

              {request.estimate?.status === 'rejected' && (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  The customer declined the previous quote ({formatPKR(request.estimate.totalCost)}). Adjust the itemised breakdown and resubmit.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="est-labour" className="block text-xs font-semibold text-slate-700 mb-1">
                    Labour Cost (PKR)
                  </label>
                  <input
                    id="est-labour"
                    type="number"
                    min={0}
                    step={50}
                    required
                    value={labourCost}
                    onChange={(e) => setLabourCost(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="est-parts" className="block text-xs font-semibold text-slate-700 mb-1">
                    Parts / Materials (PKR)
                  </label>
                  <input
                    id="est-parts"
                    type="number"
                    min={0}
                    step={50}
                    required
                    value={partsCost}
                    onChange={(e) => setPartsCost(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label htmlFor="est-extra" className="block text-xs font-semibold text-slate-700 mb-1">
                    Additional Charges (PKR)
                  </label>
                  <input
                    id="est-extra"
                    type="number"
                    min={0}
                    step={50}
                    required
                    value={additionalCharges}
                    onChange={(e) => setAdditionalCharges(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-300 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="est-notes" className="block text-xs font-semibold text-slate-700 mb-1">
                  Inspection & Parts Notes
                </label>
                <textarea
                  id="est-notes"
                  rows={2}
                  required
                  value={estimateNotes}
                  onChange={(e) => setEstimateNotes(e.target.value)}
                  placeholder="Describe required parts, fault findings, and warranty coverage..."
                  className="w-full p-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-700">Total Estimated Cost</span>
                <span className="font-display text-lg font-bold text-emerald-700 tabular-nums">
                  {formatPKR(calculatedTotal)}
                </span>
              </div>

              <button
                type="submit"
                disabled={submittingAction}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center transition-colors"
              >
                {submittingAction ? 'Submitting Estimate...' : 'Submit Estimate to Customer'}
              </button>
            </form>
          )}

          {request.status === 'estimate_submitted' && request.estimate && (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 space-y-2">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold text-amber-950">
                  Waiting for Customer Estimate Approval
                </h3>
                <span className="font-display text-sm font-bold text-amber-900 tabular-nums">
                  {formatPKR(request.estimate.totalCost)}
                </span>
              </div>
              <p className="text-xs text-amber-800 leading-relaxed">
                Estimate {request.estimate.id} has been sent to {request.customerName}. Repair work unlocks as soon as the customer approves the quote.
              </p>
            </div>
          )}

          {request.status === 'estimate_approved' && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-5 space-y-3">
              <h3 className="font-display text-sm font-bold text-emerald-950">
                Estimate Approved — Start Repair Work
              </h3>
              <p className="text-xs text-emerald-900">
                {request.customerName} approved {formatPKR(request.estimate?.totalCost ?? 0)}. Mark work in progress as you begin repairs.
              </p>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void handleProgress('in_progress')}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-2 transition-colors"
              >
                <Hammer className="w-4 h-4 shrink-0" />
                <span>Start Repair Work</span>
              </button>
            </div>
          )}

          {request.status === 'in_progress' && (
            <div className="rounded-2xl border border-slate-200 p-5 space-y-3 bg-white">
              <h3 className="font-display text-sm font-bold text-[#0B1B36]">
                Final Step: Complete Repair & Test
              </h3>
              <p className="text-xs text-slate-600">
                After verifying repair safety and testing with the customer, mark this job as completed to log earnings into your history.
              </p>
              <button
                type="button"
                disabled={submittingAction}
                onClick={() => void handleProgress('completed')}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-2 transition-colors"
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Complete Service</span>
              </button>
            </div>
          )}

          {request.status === 'completed' && request.estimate && (
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-emerald-800">Completed Job Summary</span>
                <span className="font-display text-base font-bold text-emerald-700 tabular-nums">
                  {formatPKR(request.estimate.totalCost)}
                </span>
              </div>
              <p className="text-xs text-slate-600">{request.estimate.notes}</p>
            </div>
          )}

          {request.status === 'completed' && (() => {
            const jobReview =
              request.review ?? dbState.reviews.find((r) => r.requestId === request.id);
            if (!jobReview) return null;
            return (
              <TechnicianReviewCard
                requestId={request.id}
                technicianName={technician.fullName}
                technicianPicture={technician.profilePicture}
                existingReview={jobReview}
                canSubmit={false}
              />
            );
          })()}

          {/* Timestamped Progress Log */}
          <div className="space-y-2.5">
            <h3 className="font-display text-sm sm:text-base font-semibold text-slate-900">
              Job Activity Log
            </h3>
            <ol className="space-y-2">
              {request.statusHistory.map((entry, idx) => (
                <li
                  key={`${entry.status}-${idx}`}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-start justify-between gap-3"
                >
                  <div className="flex items-start gap-2.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                    <div>
                      <p className="text-xs font-semibold text-slate-900 capitalize">
                        {entry.status.replace('_', ' ')}
                      </p>
                      {entry.note && <p className="text-[11px] text-slate-600 mt-0.5">{entry.note}</p>}
                    </div>
                  </div>
                  <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                    {new Date(entry.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 flex justify-end shrink-0">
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
  );
};
