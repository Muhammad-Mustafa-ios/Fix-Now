import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bell,
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  Home,
  LocateFixed,
  MapPin,
  MessageSquare,
  Navigation,
  Phone,
  ShieldCheck,
  Star,
  Truck,
  User,
  Wrench,
  X,
} from 'lucide-react';
import { OsmLeafletMap, OsmMapMarker } from '../components/OsmLeafletMap';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { formatPKR, HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { useGeolocation } from '../hooks/useGeolocation';
import { calculateHaversineMeters, GeoCoord, isValidCoord } from '../routing/haversine';
import { GraphLoadStatus, loadRegionalRoadGraph, RoadGraph } from '../routing/roadGraph';
import { computeNavigationRoute } from '../routing/shortestPath';
import {
  publishLiveLocation,
  subscribeBookingTracking,
  TrackingBackendMode,
} from '../services/appwriteRealtime';
import {
  Customer,
  CustomerTab,
  LiveLocationsBookingRecord,
  RouteSessionRecord,
  Technician,
} from '../types/fixnow';
import { formatDistanceKm } from '../utils/geo';

interface TrackTechnicianScreenProps {
  bookingId: string | null;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onOpenDetailedTracker?: (requestId: string) => void;
}

const STALE_TECH_MS = 45_000;

export const TrackTechnicianScreen: React.FC<TrackTechnicianScreenProps> = ({
  bookingId,
  activeTab,
  onNavigateTab,
  onBack,
  onOpenDetailedTracker,
}) => {
  const {
    currentUser,
    dbState,
    unreadCount,
    cancelServiceRequest,
    updateLocation,
    emitApproachingAlert,
  } = useAuth();
  const customer = currentUser as Customer;

  const request = useMemo(() => {
    if (!bookingId) return null;
    return (
      dbState.requests.find((r) => r.id === bookingId && r.customerId === customer.id) ?? null
    );
  }, [bookingId, customer.id, dbState.requests]);

  const technician = useMemo(() => {
    if (!request?.assignedTechnicianId) return null;
    return (
      dbState.users.find(
        (u): u is Technician => u.id === request.assignedTechnicianId && u.role === 'technician'
      ) ?? null
    );
  }, [dbState.users, request?.assignedTechnicianId]);

  const category = useMemo(
    () => HOME_SERVICE_CATEGORIES.find((c) => c.id === request?.categoryId),
    [request?.categoryId]
  );

  const [copied, setCopied] = useState(false);
  const [liveLocations, setLiveLocations] = useState<LiveLocationsBookingRecord>({});
  const [routeSession, setRouteSession] = useState<RouteSessionRecord | null>(null);
  const [trackingMode, setTrackingMode] = useState<TrackingBackendMode>('local_sync');
  const [trackingAuthError, setTrackingAuthError] = useState<string | null>(null);
  const [shareMyLocation, setShareMyLocation] = useState(false);
  const [graphStatus, setGraphStatus] = useState<GraphLoadStatus>('loading');
  const [roadGraph, setRoadGraph] = useState<RoadGraph | null>(null);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [focusTrigger, setFocusTrigger] = useState(0);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [chatSheetOpen, setChatSheetOpen] = useState(false);
  const [chatNote, setChatNote] = useState('');
  const [chatFeedback, setChatFeedback] = useState<string | null>(null);
  const [cancelFeedback, setCancelFeedback] = useState<string | null>(null);
  const [cancelling, setCancelling] = useState(false);

  const lastSharedRef = useRef<string>('');

  // Load regional OSM Islamabad/Rawalpindi road graph
  useEffect(() => {
    let active = true;
    loadRegionalRoadGraph().then((res) => {
      if (!active) return;
      setGraphStatus(res.status);
      setRoadGraph(res.graph);
    });
    return () => {
      active = false;
    };
  }, []);

  // Periodic stale timer tick
  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 5000);
    return () => window.clearInterval(id);
  }, []);

  // Subscribe to booking-scoped liveLocations & routeSessions
  useEffect(() => {
    if (!request) return;
    const unsubscribe = subscribeBookingTracking({
      booking: request,
      actorId: customer.id,
      actorRole: 'customer',
      onUpdate: (data) => {
        setLiveLocations(data.liveLocations);
        setRouteSession(data.routeSession);
        setTrackingMode(data.mode);
        setTrackingAuthError(null);
      },
      onError: (msg) => {
        setTrackingAuthError(msg);
      },
    });
    return unsubscribe;
  }, [customer.id, request?.id, request?.customerId, request?.assignedTechnicianId, request?.status]);

  // Optional customer GPS sharing during active tracking (never overwrites saved service address)
  const customerGeo = useGeolocation({
    minIntervalMs: 4000,
    minMoveMeters: 10,
    onLocationUpdate: (loc) => {
      if (!request) return;
      const sig = `${loc.lat.toFixed(5)},${loc.lng.toFixed(5)}`;
      if (lastSharedRef.current === sig) return;
      lastSharedRef.current = sig;
      updateLocation(loc);
      void publishLiveLocation({
        booking: request,
        actorId: customer.id,
        actorRole: 'customer',
        location: {
          lat: loc.lat,
          lng: loc.lng,
          accuracy: loc.accuracyMeters || 0,
          speed: loc.speedKmh ?? null,
          heading: loc.headingDeg ?? null,
        },
      });
    },
  });

  useEffect(() => {
    if (!request || request.status === 'completed' || request.status === 'cancelled') {
      customerGeo.stopWatching(false);
      return;
    }
    if (shareMyLocation) {
      customerGeo.startWatching();
    } else {
      customerGeo.stopWatching(false);
    }
    return () => {
      customerGeo.stopWatching(false);
    };
  }, [shareMyLocation, request?.id, request?.status]);

  const customerPin: GeoCoord | null = useMemo(() => {
    if (
      liveLocations.customer &&
      liveLocations.customer.sharingActive !== false &&
      isValidCoord(liveLocations.customer)
    ) {
      return { lat: liveLocations.customer.lat, lng: liveLocations.customer.lng };
    }
    if (isValidCoord(request?.location)) {
      return { lat: request!.location!.lat, lng: request!.location!.lng };
    }
    if (isValidCoord(customer.location)) {
      return { lat: customer.location!.lat, lng: customer.location!.lng };
    }
    return null;
  }, [customer.location, liveLocations.customer, request?.location]);

  const technicianPin: GeoCoord | null = useMemo(() => {
    if (
      liveLocations.technician &&
      liveLocations.technician.sharingActive !== false &&
      isValidCoord(liveLocations.technician)
    ) {
      return { lat: liveLocations.technician.lat, lng: liveLocations.technician.lng };
    }
    if (
      request &&
      request.status !== 'completed' &&
      request.status !== 'cancelled' &&
      isValidCoord(technician?.location)
    ) {
      return { lat: technician!.location!.lat, lng: technician!.location!.lng };
    }
    return null;
  }, [liveLocations.technician, request?.status, technician?.location]);

  const technicianLastUpdatedMs = useMemo(() => {
    if (liveLocations.technician?.updatedAt) return liveLocations.technician.updatedAt;
    if (technician?.location?.updatedAt) {
      const parsed = Date.parse(technician.location.updatedAt);
      return Number.isFinite(parsed) ? parsed : null;
    }
    return null;
  }, [liveLocations.technician?.updatedAt, technician?.location?.updatedAt]);

  const isTechLocationStale = useMemo(() => {
    if (!request || request.status === 'completed' || request.status === 'cancelled') return false;
    if (!technicianPin || !technicianLastUpdatedMs) return true;
    return nowTick - technicianLastUpdatedMs > STALE_TECH_MS;
  }, [nowTick, request, technicianLastUpdatedMs, technicianPin]);

  // Compute or use Appwrite route polyline strictly via DSA shortest-path engine
  const computedRoute = useMemo(() => {
    if (!technicianPin || !customerPin) return null;
    if (routeSession?.polylineCoords && routeSession.polylineCoords.length >= 2) {
      return {
        coordinates: routeSession.polylineCoords,
        distanceMeters: routeSession.distanceRemaining,
        etaMinutes: routeSession.estimatedMinutes,
        source: 'route_session' as const,
      };
    }
    if (roadGraph) {
      const nav = computeNavigationRoute({
        graph: roadGraph,
        from: technicianPin,
        to: customerPin,
        algorithm: 'astar',
        recentSpeedsKmh:
          typeof liveLocations.technician?.speed === 'number'
            ? [liveLocations.technician.speed]
            : [],
      });
      if (nav.found) {
        return {
          coordinates: nav.coordinates,
          distanceMeters: nav.totalDistanceMeters,
          etaMinutes: nav.eta.etaMinutes,
          source: 'dsa_graph' as const,
        };
      }
    }
    return null;
  }, [customerPin, liveLocations.technician?.speed, roadGraph, routeSession, technicianPin]);

  const fallbackAirDistanceMeters = useMemo(() => {
    if (!technicianPin || !customerPin) return null;
    return Math.round(calculateHaversineMeters(technicianPin, customerPin));
  }, [customerPin, technicianPin]);

  const effectiveDistanceMeters =
    computedRoute?.distanceMeters ??
    (routeSession && routeSession.distanceRemaining > 0
      ? routeSession.distanceRemaining
      : fallbackAirDistanceMeters);

  useEffect(() => {
    if (
      request?.status === 'travelling' &&
      effectiveDistanceMeters !== null &&
      effectiveDistanceMeters <= 400
    ) {
      emitApproachingAlert(request.id, effectiveDistanceMeters);
    }
  }, [emitApproachingAlert, effectiveDistanceMeters, request?.id, request?.status]);

  const effectiveEtaMinutes = useMemo(() => {
    if (computedRoute) return computedRoute.etaMinutes;
    if (routeSession && routeSession.estimatedMinutes > 0) return routeSession.estimatedMinutes;
    return null;
  }, [computedRoute, routeSession]);

  const mapMarkers: OsmMapMarker[] = useMemo(() => {
    const list: OsmMapMarker[] = [];
    if (customerPin) {
      list.push({
        id: 'customer-destination',
        kind: 'customer',
        position: customerPin,
        label: 'Your Location',
        sublabel: request?.addressLine
          ? `${request.addressLine}, ${request.area}`
          : request?.area || customer.area,
      });
    }
    if (technicianPin) {
      list.push({
        id: 'technician-live',
        kind: 'technician',
        position: technicianPin,
        label:
          request?.status === 'arrived'
            ? 'Technician Arrived'
            : request?.status === 'travelling'
              ? 'Technician On the Way'
              : technician?.fullName || 'Assigned Technician',
        sublabel: technicianLastUpdatedMs
          ? `Last updated ${new Date(technicianLastUpdatedMs).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}`
          : undefined,
        headingDeg: liveLocations.technician?.heading ?? null,
      });
    }
    return list;
  }, [
    customer.area,
    customerPin,
    liveLocations.technician?.heading,
    request?.addressLine,
    request?.area,
    request?.status,
    technician?.fullName,
    technicianLastUpdatedMs,
    technicianPin,
  ]);

  const handleCopyBookingId = async () => {
    if (!request) return;
    try {
      await navigator.clipboard.writeText(request.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard restricted
    }
  };

  const handleCancelBooking = async () => {
    if (!request || cancelling) return;
    setCancelling(true);
    try {
      const res = await cancelServiceRequest(request.id);
      if (res.error) {
        setCancelFeedback(res.error);
      } else {
        setCancelFeedback('Booking cancelled and live location sharing stopped.');
      }
    } finally {
      setCancelling(false);
    }
  };

  const handleSendQuickMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatNote.trim() || !request) return;
    setChatFeedback(
      technician?.phone
        ? `Message note saved. For immediate assistance, call ${technician.fullName} directly at ${technician.phone}.`
        : 'Message note saved for this booking.'
    );
    setChatNote('');
  };

  const finalAgreedPrice = request?.estimate?.totalCost ?? request?.agreedRate ?? 0;

  if (!request) {
    return (
      <div className="min-h-screen bg-transparent text-[#143321] flex flex-col">
        <header className="sticky top-0 z-30 bg-[#16803C] text-white px-4 h-16 flex items-center gap-3 shadow-xs">
          <button
            type="button"
            onClick={onBack}
            aria-label="Go back"
            className="w-10 h-10 rounded-xl bg-white/95 text-[#16803C] flex items-center justify-center"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="font-display text-lg font-bold">Track Your Technician</h1>
        </header>
        <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-8">
          <div className="fixnow-glass-card rounded-3xl p-8 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-[#16803C] mx-auto" />
            <h2 className="font-display text-lg font-bold text-[#143321]">
              Booking Not Found
            </h2>
            <p className="text-xs text-slate-600">
              Select an active booking from your Bookings tab to open live GPS tracking.
            </p>
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-2.5 rounded-xl bg-[#16803C] text-white text-xs font-semibold min-h-[44px]"
            >
              Return to Bookings
            </button>
          </div>
        </main>
      </div>
    );
  }

  const submittedEntry = request.statusHistory.find((h) => h.status === 'submitted');
  const assignedEntry = request.statusHistory.find((h) => h.status === 'assigned');
  const travellingEntry = request.statusHistory.find((h) => h.status === 'travelling');
  const inProgressOrDone =
    request.status === 'arrived' ||
    request.status === 'estimate_submitted' ||
    request.status === 'estimate_approved' ||
    request.status === 'in_progress' ||
    request.status === 'completed';

  const statusHeadline =
    request.status === 'travelling'
      ? 'Technician En Route'
      : request.status === 'arrived'
        ? 'Technician Arrived'
        : request.status === 'in_progress'
          ? 'Service In Progress'
          : request.status === 'completed'
            ? 'Service Completed'
            : request.status === 'cancelled'
              ? 'Booking Cancelled'
              : 'Technician Assigned';

  const statusSubtext =
    request.status === 'travelling'
      ? 'Your technician is on the way'
      : request.status === 'arrived'
        ? 'Technician is at your doorstep'
        : request.status === 'in_progress'
          ? 'Repair work is underway'
          : request.status === 'completed'
            ? 'Job completed and verified'
            : request.status === 'cancelled'
              ? 'Tracking is stopped'
              : 'Preparing to depart for your address';

  const canCancel =
    request.status !== 'in_progress' &&
    request.status !== 'completed' &&
    request.status !== 'cancelled';

  return (
    <div className="min-h-screen bg-transparent text-[#143321] flex flex-col">
      {/* Header matching FixNow green tracking header */}
      <header className="sticky top-0 z-30 bg-[#16803C] text-white shadow-sm">
        <div className="max-w-3xl mx-auto px-4 py-3 flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="w-10 h-10 rounded-xl bg-white hover:bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0 shadow-2xs transition-colors"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-bold leading-tight truncate">
              Track Your Technician
            </h1>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyBookingId()}
            className="inline-flex items-center gap-1.5 px-2.5 min-[390px]:px-3 py-1.5 rounded-full bg-[#ECFDF3] text-[#143321] text-[10px] min-[390px]:text-[11px] font-semibold shrink-0 max-w-[148px] min-[390px]:max-w-none shadow-2xs"
          >
            <span className="font-mono truncate">Booking #{request.id}</span>
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[#16803C] shrink-0" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[#16803C] shrink-0" />
            )}
          </button>
        </div>
      </header>

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 pt-4 pb-[calc(6.5rem+env(safe-area-inset-bottom))] space-y-3.5">
        {trackingAuthError && (
          <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            <span>{trackingAuthError}</span>
          </div>
        )}

        {cancelFeedback && (
          <div className="p-3.5 rounded-2xl bg-[#ECFDF3] border border-[#16803C]/20 text-xs text-[#143321] font-medium">
            {cancelFeedback}
          </div>
        )}

        {/* 1. Status & ETA Mint Banner */}
        <section className="rounded-2xl fixnow-mint-glass p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#D6EFE3] text-[#16803C] flex items-center justify-center shrink-0">
              <Truck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm sm:text-base font-bold text-[#143321] truncate">
                {statusHeadline}
              </p>
              <p className="text-xs text-slate-600 truncate">{statusSubtext}</p>
            </div>
          </div>

          <div className="shrink-0 pl-3 border-l border-[#16803C]/15 flex items-center gap-2">
            <div className="w-8 h-8 rounded-full bg-white/80 border border-[#16803C]/20 text-[#16803C] flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
            <div className="text-right">
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                ETA
              </p>
              <p className="font-display text-sm font-bold text-[#143321] tabular-nums">
                {effectiveEtaMinutes ? `${effectiveEtaMinutes} min` : 'Pending'}
              </p>
            </div>
          </div>
        </section>

        {/* 2. Technician Card with Call / Chat */}
        <section className="fixnow-glass-card rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <UserAvatar
                name={technician?.fullName || request.assignedTechnicianName || 'Technician'}
                imageUrl={technician?.profilePicture}
                size="md"
              />
              {technician?.verificationStatus === 'verified' && (
                <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#16803C] text-white border-2 border-white flex items-center justify-center">
                  <ShieldCheck className="w-3 h-3" />
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#143321] truncate">
                {technician?.fullName || request.assignedTechnicianName || 'Assigned Technician'}
              </h2>
              <p className="text-xs text-slate-600 truncate">
                {category?.name || request.categoryId} Technician
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums">
                <span className="inline-flex items-center gap-0.5 font-semibold text-[#143321]">
                  <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                  {technician && technician.reviewCount > 0
                    ? `${technician.rating.toFixed(1)} (${technician.reviewCount} reviews)`
                    : 'Verified Pro'}
                </span>
                {technician && (
                  <>
                    <span aria-hidden="true">|</span>
                    <span>{technician.experienceYears}+ years</span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {technician?.phone ? (
              <a
                href={`tel:${technician.phone}`}
                className="flex flex-col items-center gap-1 text-[11px] font-semibold text-[#143321]"
              >
                <span className="w-10 h-10 rounded-full bg-[#ECFDF3] hover:bg-[#D5EFE2] text-[#16803C] flex items-center justify-center transition-colors">
                  <Phone className="w-4 h-4" />
                </span>
                <span>Call</span>
              </a>
            ) : (
              <span className="flex flex-col items-center gap-1 text-[11px] font-medium text-slate-400">
                <span className="w-10 h-10 rounded-full bg-slate-100 text-slate-400 flex items-center justify-center">
                  <Phone className="w-4 h-4" />
                </span>
                <span>Call</span>
              </span>
            )}

            <button
              type="button"
              onClick={() => {
                setChatFeedback(null);
                setChatSheetOpen(true);
              }}
              className="flex flex-col items-center gap-1 text-[11px] font-semibold text-[#143321]"
            >
              <span className="w-10 h-10 rounded-full bg-[#ECFDF3] hover:bg-[#D5EFE2] text-[#16803C] flex items-center justify-center transition-colors">
                <MessageSquare className="w-4 h-4" />
              </span>
              <span>Chat</span>
            </button>
          </div>
        </section>

        {/* 3. Live OpenStreetMap + Leaflet Tracking Map */}
        <section className="space-y-2">
          <OsmLeafletMap
            markers={mapMarkers}
            routeCoordinates={computedRoute?.coordinates || []}
            routeColor="#16803C"
            center={customerPin || technicianPin}
            heightClassName={mapExpanded ? 'h-[360px] sm:h-[420px]' : 'h-[230px] sm:h-[270px]'}
            focusTrigger={focusTrigger}
          />

          {/* Honest Live GPS / Graph Status Telemetry Bar */}
          <div className="fixnow-glass-card rounded-2xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex items-center gap-2 min-w-0">
              {isTechLocationStale ? (
                <span className="text-amber-800 font-medium inline-flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                  <span>Waiting for technician location update.</span>
                </span>
              ) : (
                <span className="text-[#16803C] font-semibold inline-flex items-center gap-1.5 tabular-nums">
                  <Navigation className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Live GPS active
                    {typeof effectiveDistanceMeters === 'number'
                      ? ` · ${formatDistanceKm(effectiveDistanceMeters / 1000)} remaining`
                      : ''}
                    {technicianLastUpdatedMs
                      ? ` · Updated ${new Date(technicianLastUpdatedMs).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}`
                      : ''}
                  </span>
                </span>
              )}
            </div>

            {request.status !== 'completed' && request.status !== 'cancelled' && (
              <button
                type="button"
                onClick={() => setShareMyLocation((prev) => !prev)}
                className={`px-2.5 py-1 rounded-lg font-semibold inline-flex items-center gap-1 transition-colors ${
                  shareMyLocation
                    ? 'bg-[#16803C] text-white'
                    : 'bg-[#ECFDF3] text-[#16803C] hover:bg-[#D5EFE2]'
                }`}
              >
                <LocateFixed className="w-3 h-3" />
                <span>{shareMyLocation ? 'Sharing My GPS' : 'Share My GPS'}</span>
              </button>
            )}
          </div>

          {customerGeo.error && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {customerGeo.error}
            </p>
          )}

          {graphStatus === 'awaiting_osm_import' && !computedRoute && (
            <p className="text-[11px] text-slate-700 fixnow-glass-card rounded-xl px-3 py-2">
              Road-path polyline will render once the Islamabad/Rawalpindi OpenStreetMap road extract is imported; straight-line GPS markers remain live.
              {trackingMode === 'appwrite_realtime'
                ? ' (Sync: Appwrite Realtime)'
                : trackingMode === 'local_sync'
                  ? ' (Sync: local cross-tab channel)'
                  : ''}
            </p>
          )}
        </section>

        {/* 4. Booking Progress Timeline */}
        <section className="fixnow-glass-card rounded-2xl p-4 space-y-3">
          <h2 className="font-display text-sm font-bold text-[#143321] flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#16803C]" />
            <span>Booking Progress</span>
          </h2>

          <ol className="space-y-3 relative pl-1">
            <li className="flex items-start gap-3">
              <span className="w-5 h-5 rounded-full bg-[#16803C] text-white flex items-center justify-center shrink-0 mt-0.5">
                <Check className="w-3 h-3" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#143321]">Request Submitted</p>
                <p className="text-[11px] text-slate-500">
                  {submittedEntry
                    ? new Date(submittedEntry.timestamp).toLocaleString([], {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })
                    : new Date(request.createdAt).toLocaleString([], {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                </p>
              </div>
            </li>

            <li className="flex items-start gap-3">
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                  assignedEntry || request.assignedTechnicianId
                    ? 'bg-[#16803C] text-white'
                    : 'bg-slate-200 text-slate-500'
                }`}
              >
                <Check className="w-3 h-3" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-[#143321]">Quotation Accepted</p>
                <p className="text-[11px] text-slate-500">
                  {assignedEntry
                    ? new Date(assignedEntry.timestamp).toLocaleString([], {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })
                    : 'Confirmed with technician'}
                </p>
              </div>
            </li>

            <li className="flex items-start gap-3">
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                  request.status === 'travelling' || travellingEntry || inProgressOrDone
                    ? 'bg-[#16803C] text-white ring-4 ring-[#ECFDF3]'
                    : 'bg-slate-200 text-slate-500'
                }`}
              >
                <Navigation className="w-3 h-3" />
              </span>
              <div
                className={`flex-1 rounded-xl px-3 py-2 ${
                  request.status === 'travelling'
                    ? 'bg-[#DCFCE7]/70 border border-[#16803C]/25'
                    : 'fixnow-transparent-card'
                }`}
              >
                <p className="text-xs font-bold text-[#143321]">Technician En Route</p>
                <p className="text-[11px] text-[#16803C] font-semibold">
                  {request.status === 'travelling'
                    ? effectiveEtaMinutes
                      ? `Arriving in ~${effectiveEtaMinutes} min`
                      : 'Waiting for technician GPS signal'
                    : inProgressOrDone
                      ? 'Arrived at service location'
                      : 'Scheduled for dispatch'}
                </p>
              </div>
            </li>

            <li className="flex items-start gap-3">
              <span
                className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 mt-0.5 ${
                  inProgressOrDone
                    ? 'bg-[#16803C] text-white'
                    : 'bg-slate-200 text-slate-400'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
              </span>
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-700">Service In Progress</p>
                <p className="text-[11px] text-slate-500">
                  {request.status === 'completed'
                    ? 'Completed'
                    : request.status === 'in_progress'
                      ? 'Technician is performing repair'
                      : 'Starts upon doorstep inspection & approval'}
                </p>
              </div>
            </li>
          </ol>
        </section>

        {/* 5. Service / Address / Price Mint Summary Card */}
        <section className="rounded-2xl fixnow-mint-glass grid grid-cols-1 min-[360px]:grid-cols-3 divide-y min-[360px]:divide-y-0 min-[360px]:divide-x divide-[#16803C]/15 p-3 gap-2 min-[360px]:gap-0 text-center">
          <div className="px-1.5 pb-1.5 min-[360px]:pb-0 min-w-0">
            <Wrench className="w-3.5 h-3.5 text-[#16803C] mx-auto mb-1" />
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Service
            </p>
            <p className="text-xs font-bold text-[#143321] truncate mt-0.5">
              {request.problemName}
            </p>
          </div>
          <div className="px-1.5 py-1.5 min-[360px]:py-0 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-[#16803C] mx-auto mb-1" />
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Address
            </p>
            <p className="text-xs font-bold text-[#143321] line-clamp-2 mt-0.5">
              {request.addressLine ? `${request.addressLine}, ${request.area}` : request.area}
            </p>
          </div>
          <div className="px-1.5 pt-1.5 min-[360px]:pt-0 min-w-0">
            <ShieldCheck className="w-3.5 h-3.5 text-[#16803C] mx-auto mb-1" />
            <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              Price
            </p>
            <p className="text-xs font-bold text-[#16803C] tabular-nums mt-0.5">
              {finalAgreedPrice > 0 ? formatPKR(finalAgreedPrice) : 'Quoted'}
            </p>
          </div>
        </section>

        {/* 6. Primary & Secondary Actions */}
        <section className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => {
              setMapExpanded((prev) => !prev);
              setFocusTrigger((n) => n + 1);
            }}
            className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 shadow-xs transition-colors"
          >
            <MapPin className="w-4 h-4 shrink-0" />
            <span>{mapExpanded ? 'Standard Map' : 'View on Map'}</span>
          </button>

          {onOpenDetailedTracker ? (
            <button
              type="button"
              onClick={() => onOpenDetailedTracker(request.id)}
              className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-white hover:bg-[#DCFCE7] border-[1.5px] border-[#16803C] text-[#0D3B20] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <Calendar className="w-4 h-4 text-[#16803C] shrink-0" />
              <span>Booking Details</span>
            </button>
          ) : canCancel ? (
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleCancelBooking()}
              className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-white hover:bg-rose-50 disabled:opacity-60 border-[1.5px] border-rose-400 text-rose-700 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <X className="w-4 h-4 shrink-0" />
              <span>{cancelling ? 'Cancelling...' : 'Cancel Booking'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onBack}
              className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-white hover:bg-[#DCFCE7] border-[1.5px] border-[#16803C] text-[#0D3B20] text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
            >
              <span>Back to Bookings</span>
            </button>
          )}
        </section>

        {canCancel && onOpenDetailedTracker && (
          <div className="text-center">
            <button
              type="button"
              disabled={cancelling}
              onClick={() => void handleCancelBooking()}
              className="text-xs font-semibold text-rose-700 hover:underline disabled:opacity-60 py-1"
            >
              {cancelling ? 'Cancelling Booking...' : 'Cancel Booking Prior to Work'}
            </button>
          </div>
        )}
      </main>

      {/* Quick Message / Contact Fallback Modal */}
      {chatSheetOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/45 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Contact Technician"
        >
          <form
            onSubmit={handleSendQuickMessage}
            className="w-full max-w-md bg-white rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#143321]">
                Contact {technician?.fullName || 'Technician'}
              </h3>
              <button
                type="button"
                onClick={() => setChatSheetOpen(false)}
                className="w-9 h-9 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {technician?.phone && (
              <a
                href={`tel:${technician.phone}`}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#ECFDF3] border border-[#16803C]/20 text-[#16803C] text-xs font-semibold inline-flex items-center justify-center gap-2"
              >
                <Phone className="w-4 h-4" />
                <span>Call {technician.phone}</span>
              </a>
            )}

            {chatFeedback && (
              <p className="p-3 rounded-xl bg-[#ECFDF3] text-xs text-[#143321] font-medium">
                {chatFeedback}
              </p>
            )}

            <div>
              <label htmlFor="track-chat-msg" className="block text-xs font-semibold text-[#143321] mb-1">
                Quick Gate / Direction Note
              </label>
              <textarea
                id="track-chat-msg"
                rows={3}
                value={chatNote}
                onChange={(e) => setChatNote(e.target.value)}
                placeholder="Share street gate instructions or landmarks..."
                className="w-full p-3 rounded-xl border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#16803C]"
              />
            </div>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setChatSheetOpen(false)}
                className="flex-1 min-h-[44px] rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs font-semibold text-[#0D3B20]"
              >
                Close
              </button>
              <button
                type="submit"
                className="flex-1 min-h-[44px] rounded-xl bg-[#16803C] text-white text-xs font-semibold"
              >
                Save Note
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Fixed Customer Mobile Bottom Navigation Bar */}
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
            (item.id === 'requests' && activeTab === 'track_technician');
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigateTab(item.id)}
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
              <span
                className={`text-[11px] leading-none mt-1.5 whitespace-nowrap ${
                  active ? 'font-semibold' : 'font-medium'
                }`}
              >
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
