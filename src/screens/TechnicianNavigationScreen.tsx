import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  Bike,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  FileText,
  Flag,
  LocateFixed,
  MapPin,
  Navigation,
  Pause,
  Phone,
  Play,
  ShieldCheck,
  Star,
  User,
} from 'lucide-react';
import { OsmLeafletMap, OsmMapMarker } from '../components/OsmLeafletMap';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { useGeolocation } from '../hooks/useGeolocation';
import { calculateHaversineMeters, GeoCoord, isValidCoord } from '../routing/haversine';
import { GraphLoadStatus, loadRegionalRoadGraph, RoadGraph } from '../routing/roadGraph';
import {
  computeNavigationRoute,
  evaluateRouteDeviation,
  RoutingAlgorithm,
} from '../routing/shortestPath';
import {
  publishLiveLocation,
  publishRouteSession,
  stopLiveLocationSharing,
  subscribeBookingTracking,
} from '../services/appwriteRealtime';
import { Customer, LiveLocationsBookingRecord, Technician, TrackingStatus } from '../types/fixnow';
import { formatDistanceKm } from '../utils/geo';

interface TechnicianNavigationScreenProps {
  bookingId: string | null;
  onBack: () => void;
  onOpenJobDetails?: (requestId: string) => void;
}

export const TechnicianNavigationScreen: React.FC<TechnicianNavigationScreenProps> = ({
  bookingId,
  onBack,
  onOpenJobDetails,
}) => {
  const {
    currentUser,
    dbState,
    updateLocation,
    updateJobProgress,
    emitApproachingAlert,
  } = useAuth();
  const technician = currentUser as Technician;

  const request = useMemo(() => {
    if (!bookingId) return null;
    return (
      dbState.requests.find(
        (r) => r.id === bookingId && r.assignedTechnicianId === technician.id
      ) ?? null
    );
  }, [bookingId, dbState.requests, technician.id]);

  const customerProfile = useMemo(() => {
    if (!request) return null;
    return (
      dbState.users.find(
        (u): u is Customer => u.id === request.customerId && u.role === 'customer'
      ) ?? null
    );
  }, [dbState.users, request]);

  const category = useMemo(
    () => HOME_SERVICE_CATEGORIES.find((c) => c.id === request?.categoryId),
    [request?.categoryId]
  );

  const [copied, setCopied] = useState(false);
  const [paused, setPaused] = useState(false);
  const [algorithm, setAlgorithm] = useState<RoutingAlgorithm>('astar');
  const [liveLocations, setLiveLocations] = useState<LiveLocationsBookingRecord>({});
  const [graphStatus, setGraphStatus] = useState<GraphLoadStatus>('loading');
  const [roadGraph, setRoadGraph] = useState<RoadGraph | null>(null);
  const [routePolyline, setRoutePolyline] = useState<GeoCoord[]>([]);
  const [routeDistanceMeters, setRouteDistanceMeters] = useState<number | null>(null);
  const [routeEtaMinutes, setRouteEtaMinutes] = useState<number | null>(null);
  const [etaDisclaimer, setEtaDisclaimer] = useState<string>('');
  const [routeVersion, setRouteVersion] = useState(1);
  const [graphMessage, setGraphMessage] = useState<string | null>(null);
  const [trackingError, setTrackingError] = useState<string | null>(null);
  const [actionFeedback, setActionFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [advancingStatus, setAdvancingStatus] = useState(false);
  const [focusTrigger, setFocusTrigger] = useState(0);

  const recentSpeedsRef = useRef<number[]>([]);
  const lastRecalcAtRef = useRef<number>(0);

  // Load regional OSM road graph
  useEffect(() => {
    let active = true;
    loadRegionalRoadGraph().then((res) => {
      if (!active) return;
      setGraphStatus(res.status);
      setRoadGraph(res.graph);
      setGraphMessage(res.message ?? null);
    }).catch((error: unknown) => {
      if (!active) return;
      setGraphStatus('error');
      setRoadGraph(null);
      setGraphMessage(
        error instanceof Error ? error.message : 'Could not load the regional road graph.'
      );
    });
    return () => {
      active = false;
    };
  }, []);

  // Subscribe to booking Appwrite Realtime sync (allows live customer location updates)
  useEffect(() => {
    if (!request) return;
    const unsubscribe = subscribeBookingTracking({
      booking: request,
      actorId: technician.id,
      actorRole: 'technician',
      onUpdate: (data) => {
        setLiveLocations(data.liveLocations);
      },
      onError: setTrackingError,
    });
    return unsubscribe;
  }, [request?.id, request?.customerId, request?.assignedTechnicianId, request?.status, technician.id]);

  // Adaptive GPS tracking while navigating & unpaused
  const techGeo = useGeolocation({
    minIntervalMs: 3500,
    minMoveMeters: 8,
    onLocationUpdate: (loc) => {
      if (!request || paused) return;
      if (request.status === 'completed' || request.status === 'cancelled') return;

      if (typeof loc.speedKmh === 'number' && loc.speedKmh >= 5) {
        recentSpeedsRef.current = [...recentSpeedsRef.current.slice(-4), loc.speedKmh];
      }

      void updateLocation(loc).then((result) => {
        if (result.error) setTrackingError(`Could not save your GPS location: ${result.error}`);
      }).catch(() => {
        setTrackingError('Could not save your GPS location.');
      });
      void publishLiveLocation({
        booking: request,
        actorId: technician.id,
        actorRole: 'technician',
        location: {
          lat: loc.lat,
          lng: loc.lng,
          accuracy: loc.accuracyMeters || 0,
          speed: loc.speedKmh ?? null,
          heading: loc.headingDeg ?? null,
        },
      }).then((result) => {
        if (!result.ok) {
          setTrackingError(result.error || 'Could not publish your live GPS location.');
        }
      }).catch(() => {
        setTrackingError('Could not publish your live GPS location.');
      });
    },
  });

  const isBookingActive =
    Boolean(request) &&
    request?.status !== 'completed' &&
    request?.status !== 'cancelled';

  useEffect(() => {
    if (!request || !isBookingActive) {
      techGeo.stopWatching(false);
      if (request) {
        void stopLiveLocationSharing({
          booking: request,
          actorId: technician.id,
          actorRole: 'technician',
          finalStatus: request.status === 'cancelled' ? 'cancelled' : 'completed',
        }).then((result) => {
          if (!result.ok) setTrackingError(result.error || 'Could not stop live GPS sharing.');
        }).catch(() => setTrackingError('Could not stop live GPS sharing.'));
      }
      return;
    }

    if (paused) {
      techGeo.stopWatching(true);
      void stopLiveLocationSharing({
        booking: request,
        actorId: technician.id,
        actorRole: 'technician',
        finalStatus: 'paused',
      }).then((result) => {
        if (!result.ok) setTrackingError(result.error || 'Could not pause live GPS sharing.');
      }).catch(() => setTrackingError('Could not pause live GPS sharing.'));
      return;
    }

    techGeo.startWatching();
    return () => {
      techGeo.stopWatching(false);
    };
  }, [isBookingActive, paused, request?.id, request?.status]);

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
    if (isValidCoord(customerProfile?.location)) {
      return { lat: customerProfile!.location!.lat, lng: customerProfile!.location!.lng };
    }
    return null;
  }, [customerProfile?.location, liveLocations.customer, request?.location]);

  const technicianPin: GeoCoord | null = useMemo(() => {
    if (isValidCoord(techGeo.lastFix)) {
      return { lat: techGeo.lastFix!.lat, lng: techGeo.lastFix!.lng };
    }
    if (isValidCoord(liveLocations.technician)) {
      return { lat: liveLocations.technician!.lat, lng: liveLocations.technician!.lng };
    }
    if (isValidCoord(technician.location)) {
      return { lat: technician.location!.lat, lng: technician.location!.lng };
    }
    return null;
  }, [liveLocations.technician, techGeo.lastFix, technician.location]);

  // Recalculate DSA shortest route when graph + endpoints load or technician deviates > 60m
  useEffect(() => {
    if (!request || !technicianPin || !customerPin) return;
    if (!isBookingActive || paused) return;

    const now = Date.now();
    const deviation = evaluateRouteDeviation({
      currentPosition: technicianPin,
      activePolyline: routePolyline,
      lastRecalculatedAt: lastRecalcAtRef.current,
      nowMs: now,
      deviationThresholdMeters: 60,
      minRecalcIntervalMs: 6000,
      currentRouteVersion: routeVersion,
    });

    if (roadGraph && (deviation.shouldRecalculate || routePolyline.length < 2)) {
      const result = computeNavigationRoute({
        graph: roadGraph,
        from: technicianPin,
        to: customerPin,
        algorithm,
        recentSpeedsKmh: recentSpeedsRef.current,
      });

      if (result.found) {
        lastRecalcAtRef.current = now;
        setRoutePolyline(result.coordinates);
        setRouteDistanceMeters(result.totalDistanceMeters);
        setRouteEtaMinutes(result.eta.etaMinutes);
        setEtaDisclaimer(result.eta.disclaimer);
        setRouteVersion(deviation.nextRouteVersion);

        const trackingStatus: TrackingStatus =
          request.status === 'travelling'
            ? 'travelling'
            : request.status === 'arrived'
              ? 'arrived'
              : request.status === 'in_progress'
                ? 'in_progress'
                : 'idle';

        void publishRouteSession({
          booking: request,
          actorId: technician.id,
          actorRole: 'technician',
          session: {
            distanceRemaining: result.totalDistanceMeters,
            estimatedArrival: new Date(result.eta.etaTimestampMs).toISOString(),
            estimatedMinutes: result.eta.etaMinutes,
            routeUpdatedAt: now,
            trackingStatus,
            routeVersion: deviation.nextRouteVersion,
            algorithm,
            polylineCoords: result.coordinates,
            graphStatus: 'ready',
          },
        }).then((publishResult) => {
          if (!publishResult.ok) {
            setTrackingError(
              publishResult.error || 'Could not publish the road route to live tracking.'
            );
          }
        }).catch(() => setTrackingError('Could not publish the road route to live tracking.'));
      }
      return;
    }

    // Even when regional OSM graph awaits import, publish honest straight-line distance update
    if (!roadGraph && graphStatus !== 'loading' && now - lastRecalcAtRef.current >= 5000) {
      lastRecalcAtRef.current = now;
      const straightMeters = Math.round(calculateHaversineMeters(technicianPin, customerPin));
      setRouteDistanceMeters(straightMeters);
      void publishRouteSession({
        booking: request,
        actorId: technician.id,
        actorRole: 'technician',
        session: {
          distanceRemaining: straightMeters,
          estimatedArrival: '',
          estimatedMinutes: 0,
          routeUpdatedAt: now,
          trackingStatus:
            request.status === 'travelling'
              ? 'travelling'
              : request.status === 'arrived'
                ? 'arrived'
                : 'idle',
          routeVersion,
          algorithm,
          graphStatus: graphStatus === 'error' ? 'error' : 'awaiting_osm_import',
        },
      }).then((publishResult) => {
        if (!publishResult.ok) {
          setTrackingError(
            publishResult.error || 'Could not publish the fallback tracking distance.'
          );
        }
      }).catch(() => setTrackingError('Could not publish the fallback tracking distance.'));
    }
  }, [
    algorithm,
    customerPin,
    graphStatus,
    isBookingActive,
    paused,
    request,
    roadGraph,
    routePolyline,
    routeVersion,
    technician.id,
    technicianPin,
  ]);

  useEffect(() => {
    if (!request || request.status !== 'travelling') return;
    if (!technicianPin || !customerPin) return;
    const approxMeters =
      routeDistanceMeters ?? Math.round(calculateHaversineMeters(technicianPin, customerPin));
    if (approxMeters <= 400) {
      emitApproachingAlert(request.id, approxMeters);
    }
  }, [
    customerPin,
    emitApproachingAlert,
    request?.id,
    request?.status,
    routeDistanceMeters,
    technicianPin,
  ]);

  const mapMarkers: OsmMapMarker[] = useMemo(() => {
    const items: OsmMapMarker[] = [];
    if (customerPin) {
      items.push({
        id: 'nav-customer',
        kind: 'customer',
        position: customerPin,
        label: 'Customer Location',
        sublabel: request?.addressLine
          ? `${request.addressLine}, ${request.area}`
          : request?.area,
      });
    }
    if (technicianPin) {
      items.push({
        id: 'nav-technician',
        kind: 'technician',
        position: technicianPin,
        label: 'Your Position',
        sublabel: paused ? 'Navigation Paused' : 'Live GPS Sharing Active',
        headingDeg: techGeo.lastFix?.headingDeg ?? null,
      });
    }
    return items;
  }, [customerPin, paused, request?.addressLine, request?.area, techGeo.lastFix?.headingDeg, technicianPin]);

  const handleCopyBookingId = async () => {
    if (!request) return;
    try {
      await navigator.clipboard.writeText(request.id);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard failure
    }
  };

  const handleAdvanceStatus = async (nextStatus: 'travelling' | 'arrived' | 'completed') => {
    if (!request || advancingStatus) return;
    setActionFeedback(null);
    setAdvancingStatus(true);
    try {
      const res = await updateJobProgress(request.id, nextStatus);
      if (res.error) {
        setActionFeedback({ ok: false, text: res.error });
      } else {
        setActionFeedback({
          ok: true,
          text:
            nextStatus === 'travelling'
              ? 'Navigation active. Customer now sees your live GPS route.'
              : nextStatus === 'arrived'
                ? 'Marked as arrived! Submit inspection estimate inside Job Details.'
                : 'Service completed and live GPS sharing stopped.',
        });
      }
    } finally {
      setAdvancingStatus(false);
    }
  };

  if (!request) {
    return (
      <div className="min-h-screen bg-transparent text-[#143321] flex flex-col">
        <header className="sticky top-0 z-30 bg-[#16803C] text-white px-4 h-16 flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-xl bg-white text-[#16803C] flex items-center justify-center"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <h1 className="font-display text-lg font-bold">Navigate to Customer</h1>
        </header>
        <main className="flex-1 max-w-2xl w-full mx-auto px-4 py-8">
          <div className="fixnow-glass-card rounded-3xl p-8 text-center space-y-3">
            <AlertCircle className="w-10 h-10 text-[#16803C] mx-auto" />
            <h2 className="font-display text-lg font-bold">Assigned Job Not Found</h2>
            <p className="text-xs text-slate-600">
              Select an active assigned job from your Technician Dashboard to start navigation.
            </p>
            <button
              type="button"
              onClick={onBack}
              className="px-5 py-2.5 rounded-xl bg-[#16803C] text-white text-xs font-semibold min-h-[44px]"
            >
              Back to My Jobs
            </button>
          </div>
        </main>
      </div>
    );
  }

  const appointmentText = request.preferredSchedule?.date
    ? `${request.preferredSchedule.date}${request.preferredSchedule.timeSlot ? ` · ${request.preferredSchedule.timeSlot}` : ''}`
    : new Date(request.createdAt).toLocaleString([], {
        dateStyle: 'medium',
        timeStyle: 'short',
      });

  const directDistanceMeters =
    routeDistanceMeters ??
    (technicianPin && customerPin ? Math.round(calculateHaversineMeters(technicianPin, customerPin)) : null);
  const hasRoadBasedRoute = graphStatus === 'ready' && routePolyline.length >= 2;

  return (
    <div className="min-h-screen bg-transparent text-[#143321] flex flex-col">
      {/* Header matching FixNow green navigation bar */}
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
              Navigate to Customer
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

      <main className="flex-1 max-w-3xl w-full mx-auto px-4 pt-4 pb-[calc(2.5rem+env(safe-area-inset-bottom))] space-y-3.5">
        {actionFeedback && (
          <div
            role="alert"
            className={`p-3.5 rounded-2xl border text-xs font-medium flex items-start gap-2 ${
              actionFeedback.ok
                ? 'bg-[#ECFDF3] border-[#16803C]/25 text-[#143321]'
                : 'bg-rose-50 border-rose-200 text-rose-800'
            }`}
          >
            {actionFeedback.ok ? (
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#16803C]" />
            ) : (
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
            )}
            <span>{actionFeedback.text}</span>
          </div>
        )}

        {/* 1. Navigation Status & ETA Mint Banner */}
        <section className="rounded-2xl fixnow-mint-glass p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-11 h-11 rounded-2xl bg-[#D6EFE3] text-[#16803C] flex items-center justify-center shrink-0">
              <Bike className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm sm:text-base font-bold text-[#143321] truncate">
                {paused
                  ? 'Navigation Paused'
                  : request.status === 'travelling'
                    ? 'On the Way to Customer'
                    : request.status === 'arrived'
                      ? 'Arrived at Customer Location'
                      : 'Ready to Navigate'}
              </p>
              <p className="text-xs text-slate-600 truncate">
                {paused ? 'Tap Resume Navigation to continue live GPS sharing' : 'Reach the customer safely and on time'}
              </p>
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
                {routeEtaMinutes ? `${routeEtaMinutes} min` : 'Pending'}
              </p>
            </div>
          </div>
        </section>

        {/* 2. Technician Identity Strip */}
        <section className="fixnow-glass-card rounded-2xl p-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <UserAvatar name={technician.fullName} imageUrl={technician.profilePicture} size="md" />
              {technician.verificationStatus === 'verified' && (
                <span className="absolute -bottom-0.5 -right-0.5 w-5 h-5 rounded-full bg-[#16803C] text-white border-2 border-white flex items-center justify-center">
                  <ShieldCheck className="w-3 h-3" />
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm sm:text-base font-bold text-[#143321] truncate">
                {technician.fullName}
              </h2>
              <p className="text-xs text-slate-600 truncate">
                {category?.name || request.categoryId} Technician
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums">
                <span className="inline-flex items-center gap-0.5 font-semibold text-[#143321]">
                  <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                  {technician.reviewCount > 0
                    ? `${technician.rating.toFixed(1)} (${technician.reviewCount} reviews)`
                    : 'Verified'}
                </span>
                <span aria-hidden="true">|</span>
                <span>{technician.experienceYears}+ years</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setAlgorithm((prev) => (prev === 'astar' ? 'dijkstra' : 'astar'))}
              title="Switch shortest-path algorithm"
              className="px-2.5 py-1.5 rounded-xl bg-[#ECFDF3] text-[#16803C] text-[11px] font-bold uppercase"
            >
              {algorithm === 'astar' ? 'A*' : 'Dijkstra'}
            </button>
            <button
              type="button"
              onClick={() => {
                void techGeo.detectOnce();
                setFocusTrigger((n) => n + 1);
              }}
              className="w-9 h-9 rounded-xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center"
              aria-label="Update current GPS fix"
            >
              <LocateFixed className="w-4 h-4" />
            </button>
          </div>
        </section>

        {/* 3. OpenStreetMap Navigation Map with Blue Shortest Route */}
        <section className="space-y-2">
          <OsmLeafletMap
            markers={mapMarkers}
            routeCoordinates={routePolyline}
            routeColor="#2563EB"
            center={technicianPin || customerPin}
            heightClassName="h-[250px] sm:h-[300px]"
            focusTrigger={focusTrigger}
          />

          {techGeo.error && (
            <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              {techGeo.error}
            </p>
          )}

          {trackingError && (
            <div
              role="alert"
              className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-[11px] text-rose-800 flex flex-wrap items-center justify-between gap-2"
            >
              <span>{trackingError}</span>
              <button
                type="button"
                onClick={() => setTrackingError(null)}
                className="font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}

          {graphStatus === 'awaiting_osm_import' && (
            <p role="status" className="text-[11px] text-slate-700 fixnow-glass-card rounded-xl px-3 py-2">
              {graphMessage || 'Regional OpenStreetMap road data is not available yet.'} Showing straight-line GPS separation; live technician broadcast remains active.
            </p>
          )}

          {graphStatus === 'error' && (
            <p role="alert" className="text-[11px] text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              Road routing is unavailable: {graphMessage || 'The regional OpenStreetMap graph could not be loaded.'} Showing straight-line GPS separation; live technician broadcast remains active.
            </p>
          )}

          {graphStatus === 'ready' && !hasRoadBasedRoute && (
            <p role="status" className="text-[11px] text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              No road path is available between these locations. The distance below is straight-line GPS separation.
            </p>
          )}
        </section>

        {/* 4. Distance Remaining & Estimated Arrival Twin Cards */}
        <section className="grid grid-cols-1 min-[360px]:grid-cols-2 gap-3">
          <div className="rounded-2xl fixnow-mint-glass p-3.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/80 text-[#16803C] flex items-center justify-center shrink-0">
              <Navigation className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-600 truncate">
                {hasRoadBasedRoute ? 'Road Route Distance' : 'Straight-Line GPS Distance'}
              </p>
              <p className="font-display text-base font-bold text-[#143321] tabular-nums">
                {typeof directDistanceMeters === 'number'
                  ? formatDistanceKm(directDistanceMeters / 1000)
                  : '--'}
              </p>
            </div>
          </div>

          <div className="rounded-2xl fixnow-mint-glass p-3.5 flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-white/80 text-[#16803C] flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-medium text-slate-600 truncate">Estimated Arrival</p>
              <p className="font-display text-base font-bold text-[#143321] tabular-nums">
                {routeEtaMinutes ? `${routeEtaMinutes} min` : '--'}
              </p>
            </div>
          </div>
        </section>

        {etaDisclaimer && (
          <p className="text-[10px] text-slate-500 px-1">{etaDisclaimer}</p>
        )}

        {/* 5. Customer Details Card */}
        <section className="fixnow-glass-card rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-sm font-bold text-[#143321] flex items-center gap-2">
              <FileText className="w-4 h-4 text-[#16803C]" />
              <span>Customer Details</span>
            </h2>
            {customerProfile?.phone && (
              <a
                href={`tel:${customerProfile.phone}`}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#16803C] hover:underline"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>Call Customer</span>
              </a>
            )}
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex items-start gap-2.5">
              <User className="w-4 h-4 text-[#16803C] shrink-0 mt-0.5" />
              <span className="text-slate-500 w-24 sm:w-28 shrink-0">Customer Name</span>
              <span className="font-semibold text-[#143321] min-w-0 break-words">{request.customerName}</span>
            </div>
            <div className="flex items-start gap-2.5">
              <MapPin className="w-4 h-4 text-[#16803C] shrink-0 mt-0.5" />
              <span className="text-slate-500 w-24 sm:w-28 shrink-0">Service Address</span>
              <span className="font-semibold text-[#143321] min-w-0 break-words">
                {request.addressLine ? `${request.addressLine}, ${request.area}` : request.area}
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <Calendar className="w-4 h-4 text-[#16803C] shrink-0 mt-0.5" />
              <span className="text-slate-500 w-24 sm:w-28 shrink-0">Appointment Time</span>
              <span className="font-semibold text-[#143321] min-w-0 break-words">{appointmentText}</span>
            </div>
          </div>
        </section>

        {/* 6. Status & Primary Navigation Controls */}
        <section className="space-y-2.5">
          <div className="rounded-2xl fixnow-mint-glass p-3.5 flex items-center justify-center gap-3">
            <span className="w-8 h-8 rounded-full bg-[#16803C] text-white flex items-center justify-center shrink-0">
              <Check className="w-4 h-4" />
            </span>
            <div>
              <p className="text-sm font-bold text-[#143321]">
                {request.status === 'travelling'
                  ? 'Travelling to Customer'
                  : request.status === 'arrived'
                    ? 'Arrived at Doorstep'
                    : request.status === 'in_progress'
                      ? 'Service in Progress'
                      : 'Job Status: ' + request.status.replace('_', ' ')}
              </p>
              <p className="text-xs text-slate-600">
                {request.status === 'assigned'
                  ? 'Tap Start Travelling to broadcast live GPS'
                  : request.status === 'travelling'
                    ? 'Mark arrival once you reach the customer'
                    : 'Manage repair & estimate steps in Job Details'}
              </p>
            </div>
          </div>

          {request.status === 'assigned' && (
            <button
              type="button"
              disabled={advancingStatus}
              onClick={() => void handleAdvanceStatus('travelling')}
              className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs"
            >
              <Navigation className="w-4 h-4" />
              <span>{advancingStatus ? 'Updating...' : 'Start Travelling'}</span>
            </button>
          )}

          {request.status === 'travelling' && (
            <button
              type="button"
              disabled={advancingStatus}
              onClick={() => void handleAdvanceStatus('arrived')}
              className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs"
            >
              <Flag className="w-4 h-4" />
              <span>{advancingStatus ? 'Updating...' : 'Mark as Arrived'}</span>
            </button>
          )}

          {onOpenJobDetails && request.status !== 'assigned' && request.status !== 'travelling' && (
            <button
              type="button"
              onClick={() => onOpenJobDetails(request.id)}
              className="w-full min-h-[48px] px-4 py-3 rounded-2xl bg-[#16803C] hover:bg-[#11662F] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Open Estimate &amp; Job Workflow</span>
            </button>
          )}

          {isBookingActive && (
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-white hover:bg-[#DCFCE7] border-[1.5px] border-[#16803C] text-[#0D3B20] text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {paused ? (
                <>
                  <Play className="w-4 h-4" />
                  <span>Resume Navigation</span>
                </>
              ) : (
                <>
                  <Pause className="w-4 h-4" />
                  <span>Pause Navigation</span>
                </>
              )}
            </button>
          )}
        </section>
      </main>
    </div>
  );
};
