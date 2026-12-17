import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  LocateFixed,
  MapPin,
  Radio,
  ShieldCheck,
  Star,
  X,
  Zap,
} from 'lucide-react';
import { CategoryIllustration } from './CategoryIllustration';
import { GpsMapMarkerItem, LiveGpsMap } from './LiveGpsMap';
import { MapsGroundingPanel } from './MapsGroundingPanel';
import { useAuth } from '../context/AuthContext';
import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { useGeolocation } from '../hooks/useGeolocation';
import { fetchMapsGroundingInsight, reverseGeocodeAddress } from '../services/mapsGroundingClient';
import {
  Customer,
  GeoLocation,
  MapsGroundingInsight,
  ServiceCategoryId,
  ServiceRequest,
  Technician,
  UrgencyLevel,
} from '../types/fixnow';
import {
  calculateHaversineKm,
  formatCoordinates,
  formatDistanceKm,
  NEARBY_OFFER_RADIUS_KM,
} from '../utils/geo';

interface CreateRequestModalProps {
  open: boolean;
  initialCategoryId?: ServiceCategoryId;
  initialProblemId?: string;
  initialPreferredTechnicianId?: string;
  onClose: () => void;
  onCreatedAndTrack: (request: ServiceRequest) => void;
}

export const CreateRequestModal: React.FC<CreateRequestModalProps> = ({
  open,
  initialCategoryId = 'electrical',
  initialProblemId,
  initialPreferredTechnicianId,
  onClose,
  onCreatedAndTrack,
}) => {
  const { currentUser, dbState, createServiceRequest, updateLocation } = useAuth();
  const customer = currentUser as Customer;
  const geo = useGeolocation();

  const [categoryId, setCategoryId] = useState<ServiceCategoryId>(initialCategoryId);
  const [problemId, setProblemId] = useState<string>(
    initialProblemId || HOME_SERVICE_CATEGORIES.find((c) => c.id === initialCategoryId)?.problems[0]?.id || ''
  );
  const [description, setDescription] = useState('');
  const [area, setArea] = useState(customer.area || '');
  const [addressLine, setAddressLine] = useState(customer.addressLine || '');
  const [requestLocation, setRequestLocation] = useState<GeoLocation | undefined>(customer.location);
  const [groundingInsight, setGroundingInsight] = useState<MapsGroundingInsight | null>(null);
  const [groundingLoading, setGroundingLoading] = useState(false);
  const [groundingError, setGroundingError] = useState<string | null>(null);
  const [urgency, setUrgency] = useState<UrgencyLevel>('normal');
  const [customerProposedRate, setCustomerProposedRate] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [trackingAddress, setTrackingAddress] = useState(false);
  const [createdRequest, setCreatedRequest] = useState<ServiceRequest | null>(null);

  useEffect(() => {
    if (open) {
      const cat = HOME_SERVICE_CATEGORIES.find((c) => c.id === initialCategoryId) || HOME_SERVICE_CATEGORIES[0];
      setCategoryId(cat.id);
      const matchedProb = cat.problems.find((p) => p.id === initialProblemId) || cat.problems[0];
      setProblemId(matchedProb.id);
      setDescription('');
      setArea(customer.area || '');
      setAddressLine(customer.addressLine || '');
      setRequestLocation(customer.location);
      setGroundingInsight(null);
      setGroundingError(null);
      setUrgency('normal');
      setCustomerProposedRate('');
      setError(null);
      setCreatedRequest(null);
    }
  }, [open, initialCategoryId, initialProblemId, customer.area, customer.addressLine, customer.location]);

  const selectedCategory =
    HOME_SERVICE_CATEGORIES.find((c) => c.id === categoryId) || HOME_SERVICE_CATEGORIES[0];
  const selectedProblem =
    selectedCategory.problems.find((p) => p.id === problemId) || selectedCategory.problems[0];

  const preferredTechnician = useMemo(
    () =>
      initialPreferredTechnicianId
        ? dbState.users.find(
            (u): u is Technician =>
              u.id === initialPreferredTechnicianId &&
              u.role === 'technician' &&
              u.verificationStatus === 'verified'
          ) ?? null
        : null,
    [dbState.users, initialPreferredTechnicianId]
  );

  // Live preview of nearby registered verified technicians who match this service
  const nearbyRegisteredTechnicians = useMemo(() => {
    const eligible = dbState.users.filter((u): u is Technician => {
      if (u.role !== 'technician') return false;
      if (u.verificationStatus !== 'verified') return false;
      if (u.availability !== 'online') return false;
      return u.skills.includes(selectedProblem.name) || u.categories.includes(selectedCategory.id);
    });

    return eligible
      .map((tech) => {
        const distanceKm =
          requestLocation && tech.location
            ? calculateHaversineKm(requestLocation, tech.location)
            : undefined;
        return { tech, distanceKm };
      })
      .filter((item) =>
        typeof item.distanceKm === 'number' ? item.distanceKm <= NEARBY_OFFER_RADIUS_KM : true
      )
      .sort((a, b) => {
        if (typeof a.distanceKm === 'number' && typeof b.distanceKm === 'number') {
          return a.distanceKm - b.distanceKm;
        }
        if (typeof a.distanceKm === 'number') return -1;
        if (typeof b.distanceKm === 'number') return 1;
        return b.tech.reliabilityScore - a.tech.reliabilityScore;
      });
  }, [dbState.users, requestLocation, selectedCategory.id, selectedProblem.name]);

  const previewMarkers: GpsMapMarkerItem[] = useMemo(() => {
    const items: GpsMapMarkerItem[] = [];
    if (requestLocation) {
      items.push({
        id: 'req-customer-pin',
        kind: 'customer',
        position: { lat: requestLocation.lat, lng: requestLocation.lng },
        title: `${customer.fullName} (Service Location)`,
        subtitle: addressLine ? `${addressLine}, ${area}` : area || 'Customer GPS Pin',
        updatedAt: requestLocation.updatedAt,
      });
    }

    nearbyRegisteredTechnicians.forEach(({ tech, distanceKm }) => {
      if (!tech.location) return;
      items.push({
        id: tech.id,
        kind: 'technician_online',
        position: { lat: tech.location.lat, lng: tech.location.lng },
        title: tech.fullName,
        subtitle: `${tech.area} · Verified specialist`,
        distanceKm,
        meta: tech.reviewCount > 0 ? `${tech.rating.toFixed(1)} ★ (${tech.reviewCount} reviews)` : 'Verified specialist',
        updatedAt: tech.location.updatedAt,
      });
    });

    return items;
  }, [addressLine, area, customer.fullName, nearbyRegisteredTechnicians, requestLocation]);

  if (!open) return null;

  const runGroundingLookup = async (coords?: GeoLocation, areaText?: string) => {
    if (!coords && !areaText?.trim()) return;
    setGroundingLoading(true);
    setGroundingError(null);
    const res = await fetchMapsGroundingInsight({
      lat: coords?.lat,
      lng: coords?.lng,
      areaQuery: areaText?.trim() || undefined,
      categoryName: selectedCategory.name,
    });
    setGroundingLoading(false);
    if (res.error) {
      setGroundingError(res.error);
    } else if (res.insight) {
      setGroundingInsight(res.insight);
      if (!area.trim() && res.insight.resolvedArea) {
        setArea(res.insight.resolvedArea);
      }
    }
  };

  const handleDetectGps = async () => {
    setTrackingAddress(true);
    try {
      const detected = await geo.detectOnce();
      if (!detected) return;
      setRequestLocation(detected);
      void updateLocation(detected);
      const [rev] = await Promise.all([
        reverseGeocodeAddress(detected.lat, detected.lng),
        runGroundingLookup(detected, area),
      ]);
      if (!rev.error) {
        if (rev.area) setArea(rev.area);
        if (rev.addressLine) setAddressLine(rev.addressLine);
      }
    } finally {
      setTrackingAddress(false);
    }
  };

  const handlePickMapPin = (coords: { lat: number; lng: number }) => {
    const nextLoc: GeoLocation = {
      lat: coords.lat,
      lng: coords.lng,
      source: 'map_pin',
      updatedAt: new Date().toISOString(),
    };
    setRequestLocation(nextLoc);
    void updateLocation(nextLoc);
  };

  const handleCategoryChange = (nextCat: ServiceCategoryId) => {
    setCategoryId(nextCat);
    const catObj = HOME_SERVICE_CATEGORIES.find((c) => c.id === nextCat);
    if (catObj?.problems[0]) {
      setProblemId(catObj.problems[0].id);
    }
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmedBudget = customerProposedRate.trim();
    const parsedProposedRate = trimmedBudget ? Number(trimmedBudget) : undefined;
    if (
      parsedProposedRate !== undefined &&
      (Number.isNaN(parsedProposedRate) || parsedProposedRate < 500)
    ) {
      setError('Optional target budget must be at least Rs. 500, or leave it blank to receive technician offers.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await createServiceRequest({
        categoryId,
        problemId: selectedProblem.id,
        description,
        area,
        addressLine,
        location: requestLocation,
        mapsGrounding: groundingInsight ?? undefined,
        urgency,
        customerProposedRate: parsedProposedRate,
        preferredTechnicianId: preferredTechnician?.id,
      });
      if (res.error) {
        setError(res.error);
        return;
      }
      if (res.request) {
        setCreatedRequest(res.request);
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Create Service Request"
    >
      <div className="w-full max-w-2xl bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="font-display text-lg font-semibold text-[#0B1B36]">
              {createdRequest ? 'Nearby Technician Offers Sent' : 'Create Service Request'}
            </h2>
            <p className="text-xs sm:text-[13px] text-slate-500 font-normal">
              {createdRequest
                ? `Request ${createdRequest.id} · Live GPS Technician Dispatch`
                : 'Pin your GPS location to offer your request to nearby registered technicians'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {createdRequest ? (
            <div className="space-y-6">
              <div className="p-5 rounded-2xl bg-gradient-to-br from-[#0C4A23] to-[#16803C] text-white space-y-2 shadow-sm">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs text-emerald-200">{createdRequest.id}</span>
                  <span className="text-xs font-semibold capitalize text-emerald-200">
                    {createdRequest.urgency} priority
                  </span>
                </div>
                <h3 className="font-display text-lg sm:text-xl font-semibold">
                  {createdRequest.offeredTechnicianIds && createdRequest.offeredTechnicianIds.length > 0
                    ? `Offered to ${createdRequest.offeredTechnicianIds.length} Nearby Technician${createdRequest.offeredTechnicianIds.length > 1 ? 's' : ''}`
                    : 'Request Queued for Next Available Technician'}
                </h3>
                <p className="text-xs sm:text-sm text-slate-300 font-normal leading-relaxed">
                  {createdRequest.offeredTechnicianIds && createdRequest.offeredTechnicianIds.length > 0
                    ? `Your ${createdRequest.problemName} request in ${createdRequest.area} has been sent to nearby verified technicians. Open Track Request to view their rate offers, negotiate, and select your preferred technician.`
                    : `No online verified technician is currently nearby for ${createdRequest.problemName}. Your request remains active in the live queue.`}
                </p>
              </div>

              {/* Ranked Matching Candidates */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-display text-sm sm:text-base font-semibold text-slate-900">
                    Nearby Registered Technicians Notified
                  </h4>
                  <span className="text-[11px] font-medium text-emerald-700">
                    Ranked by skill, GPS distance & reliability
                  </span>
                </div>

                {!createdRequest.matchingCandidates || createdRequest.matchingCandidates.length === 0 ? (
                  <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
                    No online verified technicians matched this category right now. You can monitor queue status in Request Tracking.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {createdRequest.matchingCandidates.map((cand, index) => {
                      const wasOffered = createdRequest.offeredTechnicianIds?.includes(cand.technicianId);
                      return (
                        <div
                          key={cand.technicianId}
                          className={`p-4 rounded-2xl border ${
                            index === 0
                              ? 'bg-emerald-50/60 border-emerald-600/40'
                              : 'bg-white border-slate-200'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-mono text-xs font-bold text-slate-500">
                                  #{index + 1}
                                </span>
                                <p className="text-sm font-bold text-slate-900">
                                  {cand.technicianName}
                                </p>
                                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                                {wasOffered && (
                                  <span className="text-[11px] font-semibold text-emerald-700">
                                    Offer Sent
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-slate-500 mt-1 inline-flex items-center gap-2 flex-wrap">
                                <MapPin className="w-3.5 h-3.5" />
                                {cand.area}
                                {typeof cand.distanceKm === 'number' && (
                                  <span className="tabular-nums font-semibold text-emerald-800">
                                    ({formatDistanceKm(cand.distanceKm)})
                                  </span>
                                )}
                                {' · '}
                                <span className="inline-flex items-center gap-0.5 tabular-nums">
                                  <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                                  {cand.rating.toFixed(1)}
                                </span>
                                {' · Awaiting rate offer'}
                              </p>
                            </div>

                            <div className="text-right shrink-0">
                              <p className="font-display text-lg font-bold text-emerald-700 tabular-nums">
                                {cand.totalScore}%
                              </p>
                              <p className="text-[11px] text-slate-500">Match Score</p>
                            </div>
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-3 mt-3 border-t border-slate-200/70 text-[11px] text-slate-600 tabular-nums">
                            <div>
                              <span className="text-slate-400">Skill</span>
                              <p className="font-semibold text-slate-800">{cand.skillScore}</p>
                            </div>
                            <div>
                              <span className="text-slate-400">GPS / Area</span>
                              <p className="font-semibold text-slate-800">{cand.areaScore}</p>
                            </div>
                            <div>
                              <span className="text-slate-400">Reliability</span>
                              <p className="font-semibold text-slate-800">{cand.reliabilityScore}</p>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {createdRequest.mapsGrounding && (
                <MapsGroundingPanel
                  insight={createdRequest.mapsGrounding}
                  loading={false}
                  error={null}
                />
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs font-semibold text-[#0D3B20] inline-flex items-center justify-center text-center transition-colors"
                >
                  Back to Dashboard
                </button>
                <button
                  type="button"
                  onClick={() => onCreatedAndTrack(createdRequest)}
                  className="w-full sm:flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-2 transition-colors"
                >
                  <span>Track Request & Live GPS</span>
                  <ArrowRight className="w-4 h-4 shrink-0" />
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5" noValidate>
              {error && (
                <div
                  role="alert"
                  className="p-3.5 rounded-xl bg-red-50 border border-red-200 text-red-800 text-xs flex items-start gap-2.5"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <span>{error}</span>
                </div>
              )}

              {preferredTechnician && (
                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 text-xs flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                    <span className="truncate">
                      Preferred Specialist: <strong>{preferredTechnician.fullName}</strong> ({preferredTechnician.area})
                    </span>
                  </div>
                  <span className="text-[11px] font-semibold text-emerald-800 whitespace-nowrap shrink-0">
                    Prioritized
                  </span>
                </div>
              )}

              {/* Step 1: Service Category */}
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  1. Select Home Service Category
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  {HOME_SERVICE_CATEGORIES.map((cat) => {
                    const active = cat.id === categoryId;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleCategoryChange(cat.id)}
                        className={`p-3 rounded-xl border text-left flex items-center gap-3 transition-colors min-h-[56px] ${
                          active
                            ? 'bg-emerald-50 border-emerald-700 text-emerald-950'
                            : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <CategoryIllustration categoryId={cat.id} className="w-9 h-9" />
                        <span className="text-xs font-bold">{cat.name}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Specific Repair Problem */}
              <div>
                <label htmlFor="req-problem" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  2. Specific Repair Problem
                </label>
                <select
                  id="req-problem"
                  value={selectedProblem.id}
                  onChange={(e) => setProblemId(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                >
                  {selectedCategory.problems.map((prob) => (
                    <option key={prob.id} value={prob.id}>
                      {prob.name} ({prob.typicalDuration})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500 mt-1.5">
                  {selectedProblem.shortDescription}
                </p>
              </div>

              {/* Step 3: Problem Description */}
              <div>
                <label htmlFor="req-desc" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  3. Describe the Problem
                </label>
                <textarea
                  id="req-desc"
                  rows={3}
                  required
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Describe what happened, room location, or visible symptoms..."
                  className="w-full p-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {/* Step 4: Live GPS Pin, Map Preview & Nearby Registered Technicians */}
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="req-area" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      4. City & Service Area
                    </label>
                    <input
                      id="req-area"
                      type="text"
                      required
                      value={area}
                      onChange={(e) => setArea(e.target.value)}
                      placeholder="Enter your area and city"
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label htmlFor="req-address" className="block text-xs font-semibold text-slate-700 mb-1.5">
                      House / Street Address
                    </label>
                    <input
                      id="req-address"
                      type="text"
                      value={addressLine}
                      onChange={(e) => setAddressLine(e.target.value)}
                      placeholder="House 42, Street 14..."
                      className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold text-[#0B1B36] inline-flex items-center gap-1.5">
                        <Radio className="w-3.5 h-3.5 text-emerald-700" />
                        <span>Real-Time GPS & Nearby Registered Technicians</span>
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                        {requestLocation
                          ? `Customer Pin: ${formatCoordinates(requestLocation.lat, requestLocation.lng)} · ${nearbyRegisteredTechnicians.length} nearby online match${nearbyRegisteredTechnicians.length === 1 ? '' : 'es'}`
                          : `${nearbyRegisteredTechnicians.length} verified ${selectedCategory.name.toLowerCase()} specialist${nearbyRegisteredTechnicians.length === 1 ? '' : 's'} online — track address or tap map to set pin`}
                      </p>
                    </div>
                    <div className="grid grid-cols-2 sm:flex items-center gap-2 w-full sm:w-auto">
                      <button
                        type="button"
                        disabled={groundingLoading || (!requestLocation && !area.trim())}
                        onClick={() => void runGroundingLookup(requestLocation, area)}
                        className="px-3 py-2 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] disabled:opacity-50 text-xs font-semibold text-[#0D3B20] min-h-[40px] inline-flex items-center justify-center text-center transition-colors"
                      >
                        Verify Area
                      </button>
                      <button
                        type="button"
                        disabled={geo.status === 'locating' || trackingAddress}
                        onClick={() => void handleDetectGps()}
                        className="px-3.5 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-xs font-bold shadow-xs inline-flex items-center justify-center text-center gap-1.5 min-h-[40px] transition-colors"
                      >
                        <LocateFixed className="w-3.5 h-3.5 shrink-0" />
                        <span>{geo.status === 'locating' || trackingAddress ? 'Tracking...' : 'Track Address'}</span>
                      </button>
                    </div>
                  </div>

                  {geo.error && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
                      {geo.error}
                    </p>
                  )}

                  <LiveGpsMap
                    markers={previewMarkers}
                    center={requestLocation ? { lat: requestLocation.lat, lng: requestLocation.lng } : null}
                    heightClassName="h-[230px]"
                    interactivePinMode
                    onPickLocation={handlePickMapPin}
                  />

                  {nearbyRegisteredTechnicians.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-[11px] font-semibold text-slate-600">
                        Nearby registered technicians who will receive this offer:
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {nearbyRegisteredTechnicians.slice(0, 5).map(({ tech, distanceKm }) => (
                          <span
                            key={tech.id}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px] font-medium text-slate-800"
                          >
                            <span className="w-2 h-2 rounded-full bg-emerald-600" />
                            <span className="font-semibold">{tech.fullName}</span>
                            {typeof distanceKm === 'number' && (
                              <span className="text-emerald-700 font-semibold tabular-nums">
                                ({formatDistanceKm(distanceKm)})
                              </span>
                            )}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  <MapsGroundingPanel
                    insight={groundingInsight}
                    loading={groundingLoading}
                    error={groundingError}
                    onRefresh={() => void runGroundingLookup(requestLocation, area)}
                  />
                </div>
              </div>

              {/* Step 5: Optional Target Budget */}
              <div>
                <label htmlFor="req-budget" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  5. Your Target Budget / Offer in PKR (Optional)
                </label>
                <input
                  id="req-budget"
                  type="number"
                  min={500}
                  value={customerProposedRate}
                  onChange={(e) => setCustomerProposedRate(e.target.value)}
                  placeholder="Leave blank to receive rate offers from technicians"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-300 text-sm bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <p className="text-[11px] text-slate-500 mt-1.5">
                  No rates are fixed upfront — technicians will send you rate offers to compare, negotiate, and choose from.
                </p>
              </div>

              {/* Step 6: Urgency */}
              <div>
                <p className="text-xs font-semibold text-slate-700 mb-2">
                  6. Select Priority Level
                </p>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setUrgency('normal')}
                    className={`p-3.5 rounded-xl border text-left transition-colors min-h-[56px] ${
                      urgency === 'normal'
                        ? 'bg-[#16803C] border-[#16803C] text-white'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-[#ECFDF3]'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">Normal Priority</span>
                      {urgency === 'normal' && <CheckCircle2 className="w-4 h-4 text-emerald-200" />}
                    </div>
                    <p className={`text-[11px] mt-1 ${urgency === 'normal' ? 'text-emerald-100' : 'text-slate-500'}`}>
                      Standard queue dispatch
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setUrgency('urgent')}
                    className={`p-3.5 rounded-xl border text-left transition-colors min-h-[56px] ${
                      urgency === 'urgent'
                        ? 'bg-rose-700 border-rose-700 text-white'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold inline-flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5" />
                        Urgent Priority
                      </span>
                      {urgency === 'urgent' && <CheckCircle2 className="w-4 h-4 text-white" />}
                    </div>
                    <p className={`text-[11px] mt-1 ${urgency === 'urgent' ? 'text-rose-100' : 'text-slate-500'}`}>
                      Priority queue handling
                    </p>
                  </button>
                </div>
              </div>

              <div className="pt-2 flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2.5">
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:flex-1 min-h-[46px] px-4 py-2.5 rounded-xl border border-[#16803C] bg-white text-xs font-semibold text-[#0D3B20] hover:bg-[#ECFDF3] inline-flex items-center justify-center text-center"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full sm:flex-1 min-h-[46px] px-4 py-2.5 rounded-xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-sm font-bold shadow-xs inline-flex items-center justify-center text-center transition-colors"
                >
                  {submitting ? 'Dispatching to Nearby Pros...' : 'Send Request to Nearby Technicians'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
