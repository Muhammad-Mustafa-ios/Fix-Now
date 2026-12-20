import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  Home,
  MapPin,
  Pencil,
  Plus,
  ShieldCheck,
  Star,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import electricalHeroImg from '../assets/images/service_electrical_hero_1797360559501.jpg';
import plumbingHeroImg from '../assets/images/service_plumbing_hero_1797360556924.jpg';
import applianceHeroImg from '../assets/images/service_appliance_hero_1797360557922.jpg';
import carpentryHeroImg from '../assets/images/service_carpentry_hero_1797360558667.jpg';
import { CategoryIllustration } from '../components/CategoryIllustration';
import { SlideToBookButton } from '../components/SlideToBookButton';
import { UserAvatar } from '../components/UserAvatar';
import { useAuth } from '../context/AuthContext';
import { HOME_SERVICE_CATEGORIES } from '../data/servicesCatalog';
import { reverseGeocodeAddress } from '../services/mapsGroundingClient';
import { processImageUpload } from '../utils/imageUpload';
import {
  Customer,
  CustomerAddress,
  CustomerTab,
  ServiceCategoryId,
  ServiceRequest,
  Technician,
} from '../types/fixnow';
import { calculateHaversineKm, formatDistanceKm } from '../utils/geo';

interface BookingRequestScreenProps {
  serviceId: string | null;
  preferredTechnicianId?: string;
  activeTab: CustomerTab;
  onNavigateTab: (tab: CustomerTab) => void;
  onBack: () => void;
  onBrowseAllServices: () => void;
  onSelectServiceId: (serviceId: string) => void;
  onBookingSubmitted?: (request: ServiceRequest) => void;
  onCreatedAndTrack: (request: ServiceRequest) => void;
  onViewBookings: () => void;
}

const CATEGORY_DISPLAY_NAMES: Record<ServiceCategoryId, string> = {
  electrical: 'Electrical Work',
  plumbing: 'Plumbing',
  appliance: 'Home Appliances',
  carpentry: 'Carpentry',
};

const SERVICE_HERO_IMAGES: Record<ServiceCategoryId, string> = {
  electrical: electricalHeroImg,
  plumbing: plumbingHeroImg,
  appliance: applianceHeroImg,
  carpentry: carpentryHeroImg,
};

const SUPPORTED_CITIES = [
  'Lahore',
  'Karachi',
  'Islamabad',
  'Rawalpindi',
  'Faisalabad',
  'Multan',
  'Peshawar',
  'Quetta',
  'Other',
];

function buildProfileFallbackAddress(customer: Customer): CustomerAddress | null {
  const area = customer.area?.trim() || '';
  const addressLine = customer.addressLine?.trim() || '';
  if (!addressLine) return null;

  const parts = area
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const city = parts.length > 1 ? parts[parts.length - 1] : area;
  const street = parts.length > 1 ? parts.slice(0, -1).join(', ') : area;

  return {
    id: `addr-home-${customer.id}`,
    label: 'Home',
    houseOrApartment: addressLine,
    streetAndArea: street || area,
    city,
    fullAddressLine: [addressLine, area].filter(Boolean).join(', '),
    location: customer.location,
    isDefault: true,
    createdAt: customer.createdAt,
  };
}

export const BookingRequestScreen: React.FC<BookingRequestScreenProps> = ({
  serviceId,
  preferredTechnicianId: initialPreferredTechId,
  activeTab,
  onNavigateTab,
  onBack,
  onBrowseAllServices,
  onSelectServiceId,
  onBookingSubmitted,
  onCreatedAndTrack,
  onViewBookings,
}) => {
  const {
    currentUser,
    dbState,
    createServiceRequest,
    saveCustomerAddress,
    deleteCustomerAddress,
  } = useAuth();
  const customer = currentUser as Customer;

  // Service resolution from Page 04
  const resolvedService = useMemo(() => {
    if (serviceId) {
      for (const cat of HOME_SERVICE_CATEGORIES) {
        const found = cat.problems.find((p) => p.id === serviceId);
        if (found) return { category: cat, problem: found };
      }
    }
    const fallbackCat = HOME_SERVICE_CATEGORIES[0];
    return { category: fallbackCat, problem: fallbackCat.problems[0] };
  }, [serviceId]);

  const { category: selectedCategory, problem: selectedProblem } = resolvedService;
  const [serviceImgFailed, setServiceImgFailed] = useState(false);

  useEffect(() => {
    setServiceImgFailed(false);
  }, [selectedCategory.id]);

  // Saved addresses from customer profile
  const savedAddresses = useMemo<CustomerAddress[]>(() => {
    if (customer.savedAddresses && customer.savedAddresses.length > 0) {
      return customer.savedAddresses;
    }
    const fallback = buildProfileFallbackAddress(customer);
    return fallback ? [fallback] : [];
  }, [customer]);

  // Optional silent geocoded address fallback if profile text is empty but profile location coordinates exist
  const [geocodedAddress, setGeocodedAddress] = useState<CustomerAddress | null>(null);
  useEffect(() => {
    if (savedAddresses.length > 0 || !customer.location) return;
    let active = true;
    void reverseGeocodeAddress(customer.location.lat, customer.location.lng).then((res) => {
      if (!active || res.error) return;
      const areaText = res.area?.trim() || '';
      const streetText = res.addressLine?.trim() || res.formattedAddress?.trim() || '';
      if (!areaText && !streetText) return;
      const parts = areaText.split(',').map((s) => s.trim()).filter(Boolean);
      const city = parts.length > 1 ? parts[parts.length - 1] : areaText;
      setGeocodedAddress({
        id: `addr-geocoded-${customer.id}`,
        label: 'Home',
        houseOrApartment: streetText,
        streetAndArea: areaText || streetText,
        city: city || areaText,
        fullAddressLine: [streetText, areaText].filter(Boolean).join(', '),
        location: customer.location,
        isDefault: true,
        createdAt: new Date().toISOString(),
      });
    });
    return () => {
      active = false;
    };
  }, [customer.id, customer.location, savedAddresses.length]);

  const [selectedAddressId, setSelectedAddressId] = useState<string>(() => {
    const def = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0];
    return def?.id || '';
  });

  useEffect(() => {
    if (savedAddresses.length > 0 && !savedAddresses.some((a) => a.id === selectedAddressId)) {
      const def = savedAddresses.find((a) => a.isDefault) ?? savedAddresses[0];
      setSelectedAddressId(def.id);
    }
  }, [savedAddresses, selectedAddressId]);

  const activeAddress = useMemo(
    () =>
      savedAddresses.find((a) => a.id === selectedAddressId) ??
      savedAddresses[0] ??
      geocodedAddress,
    [geocodedAddress, savedAddresses, selectedAddressId]
  );

  // Modals / Bottom Sheets
  const [serviceModalOpen, setServiceModalOpen] = useState(false);
  const [serviceModalCategory, setServiceModalCategory] = useState<ServiceCategoryId>(
    selectedCategory.id
  );
  useEffect(() => {
    setServiceModalCategory(selectedCategory.id);
  }, [selectedCategory.id]);

  const [addressModalOpen, setAddressModalOpen] = useState(false);
  const [addressModalTab, setAddressModalTab] = useState<'saved' | 'new'>('saved');
  const [newAddrLabel, setNewAddrLabel] = useState<'Home' | 'Work' | 'Other'>('Home');
  const [newAddrHouse, setNewAddrHouse] = useState('');
  const [newAddrStreet, setNewAddrStreet] = useState('');
  const [newAddrCity, setNewAddrCity] = useState('Lahore');
  const [newAddrCustomCity, setNewAddrCustomCity] = useState('');
  const [newAddrInstructions, setNewAddrInstructions] = useState('');
  const [editingAddressId, setEditingAddressId] = useState<string | null>(null);
  const [deletingAddressId, setDeletingAddressId] = useState<string | null>(null);
  const [newAddrError, setNewAddrError] = useState<string | null>(null);
  const [savingAddress, setSavingAddress] = useState(false);
  const [problemPhotos, setProblemPhotos] = useState<string[]>([]);
  const [processingPhotos, setProcessingPhotos] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const [techModalOpen, setTechModalOpen] = useState(false);
  const [matchingMode, setMatchingMode] = useState<'broadcast' | 'preferred'>(
    initialPreferredTechId ? 'preferred' : 'broadcast'
  );
  const [preferredTechId, setPreferredTechId] = useState<string | undefined>(initialPreferredTechId);

  useEffect(() => {
    if (initialPreferredTechId) {
      setMatchingMode('preferred');
      setPreferredTechId(initialPreferredTechId);
    }
  }, [initialPreferredTechId]);

  const [createdRequest, setCreatedRequest] = useState<ServiceRequest | null>(null);

  // Eligible verified technicians from existing user records
  const eligibleVerifiedTechnicians = useMemo(() => {
    const refLocation = activeAddress?.location ?? customer.location;
    return dbState.users
      .filter((u): u is Technician => {
        if (u.role !== 'technician') return false;
        if (u.verificationStatus !== 'verified') return false;
        return (
          u.skills.includes(selectedProblem.name) ||
          u.categories.includes(selectedCategory.id)
        );
      })
      .map((tech) => ({
        tech,
        distanceKm:
          refLocation && tech.location
            ? calculateHaversineKm(refLocation, tech.location)
            : undefined,
      }))
      .sort((a, b) => {
        const rank = (t: Technician) =>
          t.availability === 'online' ? 0 : t.availability === 'busy' ? 1 : 2;
        const availDiff = rank(a.tech) - rank(b.tech);
        if (availDiff !== 0) return availDiff;
        if (a.distanceKm !== undefined && b.distanceKm !== undefined) {
          return a.distanceKm - b.distanceKm;
        }
        if (a.distanceKm !== undefined) return -1;
        if (b.distanceKm !== undefined) return 1;
        return b.tech.rating - a.tech.rating;
      });
  }, [
    activeAddress?.location,
    customer.location,
    dbState.users,
    selectedCategory.id,
    selectedProblem.name,
  ]);

  const selectedPreferredTech = useMemo(
    () =>
      matchingMode === 'preferred' && preferredTechId
        ? eligibleVerifiedTechnicians.find((item) => item.tech.id === preferredTechId)?.tech ?? null
        : null,
    [eligibleVerifiedTechnicians, matchingMode, preferredTechId]
  );

  // Progress indicator (Step 1 of 2 -> Step 2 of 2 once address is ready)
  const currentStep = activeAddress ? 2 : 1;

  const resetAddressEditor = () => {
    setEditingAddressId(null);
    setNewAddrLabel('Home');
    setNewAddrHouse('');
    setNewAddrStreet('');
    setNewAddrCity('Lahore');
    setNewAddrCustomCity('');
    setNewAddrInstructions('');
  };

  const openAddressSheet = (mode: 'saved' | 'new') => {
    setNewAddrError(null);
    if (mode === 'new') resetAddressEditor();
    setAddressModalTab(mode);
    setAddressModalOpen(true);
  };

  const handleSaveNewAddress = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingAddress) return;
    setNewAddrError(null);
    const effectiveCity =
      newAddrCity === 'Other' ? newAddrCustomCity.trim() : newAddrCity.trim();
    if (!newAddrHouse.trim()) {
      setNewAddrError('Please enter your house or apartment number.');
      return;
    }
    if (!newAddrStreet.trim()) {
      setNewAddrError('Please enter your street and area.');
      return;
    }
    if (!effectiveCity) {
      setNewAddrError('Please select or enter your city.');
      return;
    }

    setSavingAddress(true);
    try {
      const res = await saveCustomerAddress({
        id: editingAddressId ?? undefined,
        label: newAddrLabel,
        houseOrApartment: newAddrHouse.trim(),
        streetAndArea: newAddrStreet.trim(),
        city: effectiveCity,
        instructions: newAddrInstructions.trim() || undefined,
        location:
          (editingAddressId
            ? savedAddresses.find((address) => address.id === editingAddressId)?.location
            : activeAddress?.location) ?? customer.location,
        makePrimary: editingAddressId
          ? Boolean(
              customer.savedAddresses?.find((address) => address.id === editingAddressId)
                ?.isDefault
            )
          : !customer.savedAddresses?.length,
      });

      if (res.error) {
        setNewAddrError(res.error);
        return;
      }
      if (res.address) {
        setSelectedAddressId(res.address.id);
        setNewAddrHouse('');
        setNewAddrStreet('');
        setNewAddrCustomCity('');
        setNewAddrInstructions('');
        setEditingAddressId(null);
        setAddressModalOpen(false);
      }
    } finally {
      setSavingAddress(false);
    }
  };

  const handleEditAddress = (address: CustomerAddress) => {
    setNewAddrError(null);
    setEditingAddressId(address.id);
    setSelectedAddressId(address.id);
    setNewAddrLabel(
      address.label === 'Home' || address.label === 'Work' || address.label === 'Other'
        ? address.label
        : 'Other'
    );
    setNewAddrHouse(address.houseOrApartment);
    setNewAddrStreet(address.streetAndArea);
    setNewAddrInstructions(address.instructions || '');
    if (SUPPORTED_CITIES.includes(address.city)) {
      setNewAddrCity(address.city);
      setNewAddrCustomCity('');
    } else {
      setNewAddrCity('Other');
      setNewAddrCustomCity(address.city);
    }
    setAddressModalTab('new');
  };

  const handleDeleteAddress = async (address: CustomerAddress) => {
    if (!window.confirm(`Delete the saved ${address.label.toLowerCase()} address?`)) return;
    setNewAddrError(null);
    setDeletingAddressId(address.id);
    try {
      const result = await deleteCustomerAddress(address.id);
      if (result.error) {
        setNewAddrError(result.error);
        return;
      }
      if (selectedAddressId === address.id) setSelectedAddressId('');
      if (editingAddressId === address.id) setEditingAddressId(null);
    } finally {
      setDeletingAddressId(null);
    }
  };

  const handleProblemPhotosChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = '';
    if (files.length === 0) return;

    const availableSlots = Math.max(0, 4 - problemPhotos.length);
    setPhotoError(
      files.length > availableSlots ? 'You can attach up to four photos per booking.' : null
    );
    if (availableSlots === 0) return;

    setProcessingPhotos(true);
    const preparedPhotos: string[] = [];
    try {
      for (const file of files.slice(0, availableSlots)) {
        const result = await processImageUpload(file, { maxDimension: 1440, quality: 0.8 });
        if (result.error || !result.dataUrl) {
          setPhotoError(result.error || 'Could not process the selected photo.');
          continue;
        }
        preparedPhotos.push(result.dataUrl);
      }
      setProblemPhotos((current) => [...current, ...preparedPhotos].slice(0, 4));
    } finally {
      setProcessingPhotos(false);
    }
  };

  const handleSlideBook = async () => {
    if (!activeAddress) {
      openAddressSheet('new');
      throw new Error('Please add your service address before booking.');
    }

    const areaString =
      activeAddress.streetAndArea && activeAddress.city
        ? activeAddress.streetAndArea.toLowerCase().includes(activeAddress.city.toLowerCase())
          ? activeAddress.streetAndArea
          : `${activeAddress.streetAndArea}, ${activeAddress.city}`
        : activeAddress.city || activeAddress.streetAndArea || customer.area;

    if (!areaString.trim()) {
      openAddressSheet('new');
      throw new Error('Please add a valid city and area to book.');
    }

    if (matchingMode === 'preferred' && !preferredTechId) {
      setTechModalOpen(true);
      throw new Error('Please select a verified technician or switch to Nearby.');
    }

    const autoDescription = `${selectedProblem.name} — ${selectedProblem.shortDescription}`;

    const res = await createServiceRequest({
      categoryId: selectedCategory.id,
      problemId: selectedProblem.id,
      description: autoDescription,
      area: areaString.trim(),
      addressLine: activeAddress.houseOrApartment || activeAddress.fullAddressLine,
      addressLabel: activeAddress.label,
      location: activeAddress.location ?? customer.location,
      urgency: 'normal',
      matchingMode,
      preferredTechnicianId: matchingMode === 'preferred' ? preferredTechId : undefined,
      problemPhotos,
    });

    if (res.error) {
      throw new Error(res.error);
    }
    if (res.request) {
      if (onBookingSubmitted) {
        onBookingSubmitted(res.request);
      } else {
        setCreatedRequest(res.request);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }
  };

  // Display formatting for the active address card
  const addressPrimaryLine = activeAddress
    ? [activeAddress.houseOrApartment, activeAddress.streetAndArea].filter(Boolean).join(', ') ||
      activeAddress.fullAddressLine
    : '';
  const addressSecondaryLine = activeAddress?.city || '';

  return (
    <>
      {/* 1. Header: Back, Booking Request, Step Indicator & Slim Progress Bar */}
      <header className="sticky top-0 z-30 fixnow-glass-bar border-b">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <div className="h-14 sm:h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
              <button
                type="button"
                onClick={onBack}
                aria-label="Go back"
                className="w-10 h-10 rounded-xl bg-white/70 hover:bg-[#DCFCE7]/75 border border-white/75 text-[#143321] flex items-center justify-center transition-colors shrink-0"
              >
                <ArrowLeft className="w-5 h-5" />
              </button>
              <div className="min-w-0">
                <h1 className="font-display text-base sm:text-xl font-bold text-[#143321] leading-tight truncate">
                  Booking Request
                </h1>
                <p className="text-[11px] sm:text-xs text-slate-500 leading-tight truncate">
                  Tell us what you need
                </p>
              </div>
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
                  (activeTab === 'booking_request' && navItem.id === 'services');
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

            <span className="text-xs font-semibold text-[#16803C] tabular-nums whitespace-nowrap shrink-0">
              {createdRequest ? 'Booked' : `Step ${currentStep} of 2`}
            </span>
          </div>

          {!createdRequest && (
            <div className="pb-3 pt-0.5">
              <div
                aria-label={`Booking progress step ${currentStep} of 2`}
                className="w-full h-1.5 rounded-full bg-[#16803C]/15 overflow-hidden"
              >
                <div
                  style={{ transform: `scaleX(${currentStep === 2 ? 1 : 0.5})` }}
                  className="h-full w-full bg-[#16803C] rounded-full origin-left transition-transform duration-300"
                />
              </div>
            </div>
          )}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 pt-4 sm:pt-5 pb-[calc(7rem+env(safe-area-inset-bottom))] lg:py-8 lg:pb-12 overflow-x-hidden">
        {createdRequest ? (
          /* Post-Submission Confirmation View */
          <div className="space-y-5">
            <section className="rounded-3xl bg-[#16803C] text-white p-6 sm:p-7 shadow-sm space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-mono text-xs text-[#D1FADF]">{createdRequest.id}</span>
                <span className="text-xs font-semibold text-[#ECFDF3]">
                  Awaiting PKR Quotations
                </span>
              </div>

              <div className="flex items-start gap-3">
                <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0 mt-0.5">
                  <CheckCircle2 className="w-5 h-5 text-white" />
                </span>
                <div className="space-y-1 min-w-0">
                  <h2 className="font-display text-xl sm:text-2xl font-bold leading-snug">
                    {createdRequest.offeredTechnicianIds &&
                    createdRequest.offeredTechnicianIds.length > 0
                      ? `Request Sent to ${createdRequest.offeredTechnicianIds.length} Nearby Technician${
                          createdRequest.offeredTechnicianIds.length > 1 ? 's' : ''
                        }`
                      : 'Booking Request Submitted'}
                  </h2>
                  <p className="text-xs sm:text-sm text-[#ECFDF3]/90 leading-relaxed">
                    {createdRequest.offeredTechnicianIds &&
                    createdRequest.offeredTechnicianIds.length > 0
                      ? `Nearby verified specialists in ${createdRequest.area} will send competitive PKR quotations for you to review and accept.`
                      : `Your ${createdRequest.problemName} request in ${createdRequest.area} is active in our live queue.`}
                  </p>
                </div>
              </div>
            </section>

            <section className="fixnow-glass-card rounded-2xl p-5 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-xl fixnow-mint-glass space-y-1">
                  <p className="font-medium text-slate-600">Service</p>
                  <p className="font-semibold text-[#143321]">
                    {CATEGORY_DISPLAY_NAMES[createdRequest.categoryId]} · {createdRequest.problemName}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl fixnow-transparent-card space-y-1">
                  <p className="font-medium text-slate-600">Service Address</p>
                  <p className="font-semibold text-[#143321] break-words">
                    {[createdRequest.addressLine, createdRequest.area].filter(Boolean).join(', ')}
                  </p>
                </div>
              </div>
            </section>

            {createdRequest.matchingCandidates && createdRequest.matchingCandidates.length > 0 && (
              <section className="fixnow-glass-card rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm sm:text-base font-semibold text-[#143321]">
                    Technicians Notified
                  </h3>
                  <span className="text-[11px] font-medium text-[#16803C]">
                    Awaiting Quotations
                  </span>
                </div>
                <div className="space-y-2.5">
                  {createdRequest.matchingCandidates.slice(0, 5).map((cand, index) => (
                    <div
                      key={cand.technicianId}
                      className="p-3.5 rounded-xl fixnow-mint-glass flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-semibold text-[#143321] inline-flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono text-xs text-slate-400">#{index + 1}</span>
                          <span>{cand.technicianName}</span>
                          <ShieldCheck className="w-3.5 h-3.5 text-[#16803C]" />
                        </p>
                        <p className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1.5 flex-wrap">
                          <MapPin className="w-3 h-3 text-[#16803C]" />
                          <span>{cand.area}</span>
                          {typeof cand.distanceKm === 'number' && (
                            <span className="tabular-nums font-medium text-[#16803C]">
                              ({formatDistanceKm(cand.distanceKm)})
                            </span>
                          )}
                          {cand.rating > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-0.5 tabular-nums">
                                <Star className="w-3 h-3 text-amber-500 fill-amber-500" />
                                {cand.rating.toFixed(1)}
                              </span>
                            </>
                          )}
                        </p>
                      </div>
                      <span className="font-display text-sm font-bold text-[#16803C] tabular-nums shrink-0">
                        {cand.totalScore}% match
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}

            <div className="flex flex-col-reverse sm:flex-row gap-3 pt-1">
              <button
                type="button"
                onClick={onViewBookings}
                className="w-full sm:flex-1 min-h-[48px] px-5 py-3 rounded-2xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-sm font-semibold text-[#0D3B20] inline-flex items-center justify-center transition-colors"
              >
                View My Bookings
              </button>
              <button
                type="button"
                onClick={() => onCreatedAndTrack(createdRequest)}
                className="w-full sm:flex-1 min-h-[48px] px-5 py-3 rounded-2xl bg-[#16803C] hover:bg-[#11662F] text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs transition-colors"
              >
                <span>Track Request &amp; Quotations</span>
                <ArrowRight className="w-4 h-4 shrink-0" />
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-5 sm:space-y-6">
            {/* 2. Selected Service Card */}
            <section
              aria-label="Selected Service"
              className="rounded-2xl fixnow-mint-glass p-3 sm:p-4"
            >
              <div className="flex items-center gap-3 sm:gap-3.5">
                <div className="w-16 h-16 sm:w-[72px] sm:h-[72px] rounded-xl overflow-hidden bg-white/80 border border-white/75 flex items-center justify-center shrink-0">
                  {serviceImgFailed ? (
                    <CategoryIllustration
                      categoryId={selectedCategory.id}
                      className="w-12 h-12"
                    />
                  ) : (
                    <img
                      src={SERVICE_HERO_IMAGES[selectedCategory.id]}
                      alt={`${CATEGORY_DISPLAY_NAMES[selectedCategory.id]} service`}
                      referrerPolicy="no-referrer"
                      onError={() => setServiceImgFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-0.5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-sm sm:text-[15px] font-bold text-[#143321] leading-tight truncate">
                      {CATEGORY_DISPLAY_NAMES[selectedCategory.id]}
                    </h2>
                    <button
                      type="button"
                      onClick={() => setServiceModalOpen(true)}
                      className="inline-flex items-center gap-0.5 text-xs font-semibold text-[#16803C] hover:text-[#11662F] whitespace-nowrap shrink-0 py-0.5"
                    >
                      <span>Change Service</span>
                      <ChevronRight className="w-3.5 h-3.5 shrink-0" />
                    </button>
                  </div>

                  <p className="text-xs sm:text-[13px] font-semibold text-[#16803C] leading-snug truncate">
                    {selectedProblem.name}
                  </p>
                  <p className="text-[11px] sm:text-xs text-slate-600 leading-snug line-clamp-1">
                    {selectedProblem.shortDescription}
                  </p>
                </div>
              </div>
            </section>

            {/* 3. Service Address Card */}
            <section aria-label="Service Address" className="space-y-2.5">
              <div className="flex items-center gap-2">
                <MapPin className="w-4 h-4 text-[#16803C] shrink-0" />
                <h2 className="font-display text-sm sm:text-base font-semibold text-[#143321]">
                  Where do you need the service?
                </h2>
              </div>

              {activeAddress ? (
                <div className="fixnow-glass-card rounded-2xl p-4 flex flex-col min-[390px]:flex-row min-[390px]:items-center justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <span className="w-11 h-11 rounded-xl bg-[#DCFCE7]/80 text-[#16803C] flex items-center justify-center shrink-0">
                      {activeAddress.label.toLowerCase() === 'work' ? (
                        <Building2 className="w-5 h-5" />
                      ) : (
                        <Home className="w-5 h-5" />
                      )}
                    </span>
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs font-semibold text-[#16803C]">
                        {activeAddress.label}
                      </p>
                      <p className="text-sm font-bold text-[#143321] leading-snug break-words">
                        {addressPrimaryLine}
                      </p>
                      {addressSecondaryLine && (
                        <p className="text-xs text-slate-600 leading-snug break-words">
                          {addressSecondaryLine}
                        </p>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => openAddressSheet('saved')}
                    className="w-full min-[390px]:w-auto min-h-[42px] px-3.5 py-2 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs font-semibold text-[#0D3B20] inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5 shrink-0" />
                    <span>Change Address</span>
                  </button>
                </div>
              ) : (
                <div className="fixnow-glass-card rounded-2xl p-4 flex flex-col min-[390px]:flex-row min-[390px]:items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="w-11 h-11 rounded-xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0">
                      <Home className="w-5 h-5" />
                    </span>
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-[#143321]">Add your service address</p>
                      <p className="text-xs text-slate-500">
                        Required so nearby verified technicians can reach you.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAddressSheet('new')}
                    className="w-full min-[390px]:w-auto min-h-[42px] px-4 py-2 rounded-xl bg-[#16803C] hover:bg-[#11662F] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add Address</span>
                  </button>
                </div>
              )}
            </section>

            {/* Optional issue photos */}
            <section aria-label="Issue Photos" className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm sm:text-base font-semibold text-[#143321]">
                    Issue Photos <span className="text-xs font-normal text-slate-500">(Optional)</span>
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Add up to four JPG, PNG, or WebP photos to help explain the problem.
                  </p>
                </div>
                <label
                  htmlFor="booking-problem-photos"
                  className={`shrink-0 min-h-[40px] px-3 py-2 rounded-xl border border-[#16803C]/25 text-xs font-semibold text-[#16803C] inline-flex items-center cursor-pointer ${
                    processingPhotos || problemPhotos.length >= 4
                      ? 'opacity-60 pointer-events-none'
                      : 'hover:bg-[#ECFDF3]'
                  }`}
                >
                  {processingPhotos ? 'Preparing…' : 'Add Photos'}
                </label>
                <input
                  id="booking-problem-photos"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  disabled={processingPhotos || problemPhotos.length >= 4}
                  onChange={(event) => void handleProblemPhotosChange(event)}
                  className="sr-only"
                />
              </div>
              {photoError && (
                <p role="alert" className="text-xs text-rose-700">
                  {photoError}
                </p>
              )}
              {problemPhotos.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {problemPhotos.map((photo, index) => (
                    <div key={`${index}-${photo.slice(0, 24)}`} className="relative">
                      <img
                        src={photo}
                        alt={`Selected issue photo ${index + 1}`}
                        className="w-full aspect-square object-cover rounded-xl border border-slate-200"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setProblemPhotos((current) => current.filter((_, itemIndex) => itemIndex !== index))
                        }
                        aria-label={`Remove issue photo ${index + 1}`}
                        className="absolute top-1.5 right-1.5 w-7 h-7 rounded-full bg-white/95 text-rose-700 flex items-center justify-center shadow"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 4. Single Technician Selection Button */}
            <section aria-label="Choose Your Technician" className="space-y-2.5">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#16803C] shrink-0" />
                <h2 className="font-display text-sm sm:text-base font-semibold text-[#143321]">
                  Choose Your Technician
                </h2>
              </div>

              <button
                type="button"
                onClick={() => setTechModalOpen(true)}
                className="w-full min-h-[52px] px-4 sm:px-5 py-3 rounded-2xl bg-[#16803C] hover:bg-[#11662F] active:scale-[0.995] text-white text-[13px] min-[390px]:text-sm sm:text-[15px] font-semibold leading-snug shadow-xs inline-flex items-center justify-center gap-2.5 sm:gap-3 text-center transition-all"
              >
                <UserCheck className="w-[18px] h-[18px] sm:w-5 sm:h-5 shrink-0" />
                <span>Choose a Specific Technician or Nearby</span>
              </button>

              <p className="text-xs text-slate-600 px-1">
                {matchingMode === 'preferred' && selectedPreferredTech
                  ? `Selected: ${selectedPreferredTech.fullName} · ${selectedPreferredTech.area}`
                  : 'Selected: Nearby Verified Technicians'}
              </p>
            </section>

            {/* 5. Slide-to-Book Button */}
            <section aria-label="Swipe to Book" className="pt-1 pb-2 space-y-2">
              <SlideToBookButton
                label="Swipe to Book This Service"
                onComplete={handleSlideBook}
                disabled={processingPhotos}
              />
            </section>
          </div>
        )}
      </main>

      {/* Change Service Modal */}
      {serviceModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Change Service"
        >
          <div className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[85vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#143321]">
                Change Service
              </h2>
              <button
                type="button"
                onClick={() => setServiceModalOpen(false)}
                aria-label="Close service picker"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="px-5 pt-3 pb-2 flex items-center gap-2 overflow-x-auto no-scrollbar border-b border-slate-100">
              {HOME_SERVICE_CATEGORIES.map((cat) => {
                const active = serviceModalCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setServiceModalCategory(cat.id)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                      active
                        ? 'bg-[#16803C] text-white'
                        : 'bg-[#F8F7F2] text-[#143321] hover:bg-[#ECFDF3]'
                    }`}
                  >
                    {CATEGORY_DISPLAY_NAMES[cat.id]}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-2.5">
              {HOME_SERVICE_CATEGORIES.find((c) => c.id === serviceModalCategory)?.problems.map(
                (prob) => {
                  const isCurrent = prob.id === selectedProblem.id;
                  return (
                    <button
                      key={prob.id}
                      type="button"
                      onClick={() => {
                        onSelectServiceId(prob.id);
                        setServiceModalOpen(false);
                      }}
                      className={`w-full p-3.5 rounded-2xl border text-left flex items-start justify-between gap-3 transition-colors ${
                        isCurrent
                          ? 'bg-[#ECFDF3]/60 border-[#16803C]'
                          : 'bg-white border-[#16803C]/12 hover:bg-[#F8F7F2]'
                      }`}
                    >
                      <div className="min-w-0 space-y-0.5">
                        <p className="text-sm font-bold text-[#143321]">{prob.name}</p>
                        <p className="text-xs text-slate-500 line-clamp-2">
                          {prob.shortDescription}
                        </p>
                      </div>
                      {isCurrent && (
                        <CheckCircle2 className="w-4 h-4 text-[#16803C] shrink-0 mt-0.5" />
                      )}
                    </button>
                  );
                }
              )}
            </div>

            <div className="px-5 py-3.5 border-t border-slate-100 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setServiceModalOpen(false);
                  onBrowseAllServices();
                }}
                className="text-xs font-semibold text-[#16803C] hover:underline"
              >
                Browse All Services
              </button>
              <button
                type="button"
                onClick={() => setServiceModalOpen(false)}
                className="px-4 py-2 rounded-xl border-[1.5px] border-[#16803C] bg-white hover:bg-[#DCFCE7] text-xs font-semibold text-[#0D3B20] transition-colors"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change / Add Address Modal */}
      {addressModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Service Address Selection"
        >
          <div className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#143321]">
                Service Address
              </h2>
              <button
                type="button"
                onClick={() => setAddressModalOpen(false)}
                aria-label="Close address modal"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {savedAddresses.length > 0 && (
              <div className="px-5 pt-3 flex items-center gap-2 border-b border-slate-100 pb-3">
                <button
                  type="button"
                  onClick={() => {
                    setEditingAddressId(null);
                    setAddressModalTab('saved');
                  }}
                  className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold transition-colors ${
                    addressModalTab === 'saved'
                      ? 'bg-[#16803C] text-white'
                      : 'bg-[#F8F7F2] text-[#143321] hover:bg-[#ECFDF3]'
                  }`}
                >
                  Saved Addresses ({savedAddresses.length})
                </button>
                <button
                  type="button"
                  onClick={() => {
                    resetAddressEditor();
                    setAddressModalTab('new');
                    setNewAddrError(null);
                  }}
                  className={`flex-1 min-h-[40px] rounded-xl text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                    addressModalTab === 'new'
                      ? 'bg-[#16803C] text-white'
                      : 'bg-[#F8F7F2] text-[#143321] hover:bg-[#ECFDF3]'
                  }`}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{editingAddressId ? 'Edit Address' : 'Add New Address'}</span>
                </button>
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5">
              {addressModalTab === 'saved' && savedAddresses.length > 0 ? (
                <div className="space-y-2.5">
                  {newAddrError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                      <span>{newAddrError}</span>
                    </div>
                  )}
                  {savedAddresses.map((addr) => {
                    const isSelected = activeAddress?.id === addr.id;
                    const isSavedAddress = Boolean(
                      customer.savedAddresses?.some((saved) => saved.id === addr.id)
                    );
                    return (
                      <div
                        key={addr.id}
                        className={`w-full p-3 rounded-2xl border transition-colors ${
                          isSelected
                            ? 'bg-[#ECFDF3]/60 border-[#16803C] ring-1 ring-[#16803C]/25'
                            : 'bg-white border-[#16803C]/15 hover:bg-[#F8F7F2]'
                        }`}
                      >
                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedAddressId(addr.id);
                              setAddressModalOpen(false);
                            }}
                            className="flex-1 min-w-0 text-left flex items-start justify-between gap-3 p-1"
                          >
                            <span className="flex items-start gap-3 min-w-0">
                              <span className="w-10 h-10 rounded-xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0">
                                {addr.label.toLowerCase() === 'work' ? (
                                  <Building2 className="w-5 h-5" />
                                ) : (
                                  <Home className="w-5 h-5" />
                                )}
                              </span>
                              <span className="min-w-0 space-y-0.5">
                                <span className="block text-xs font-semibold text-[#16803C]">
                                  {addr.label}
                                </span>
                                <span className="block text-sm font-bold text-[#143321] break-words">
                                  {[addr.houseOrApartment, addr.streetAndArea]
                                    .filter(Boolean)
                                    .join(', ') || addr.fullAddressLine}
                                </span>
                                {addr.city && (
                                  <span className="block text-xs text-slate-500">{addr.city}</span>
                                )}
                              </span>
                            </span>
                            {isSelected && (
                              <CheckCircle2 className="w-5 h-5 text-[#16803C] shrink-0 mt-0.5" />
                            )}
                          </button>
                          {isSavedAddress && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => handleEditAddress(addr)}
                                aria-label={`Edit ${addr.label} address`}
                                className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-[#16803C] hover:bg-[#ECFDF3]"
                              >
                                <Pencil className="w-3.5 h-3.5 inline mr-1" />
                                Edit
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteAddress(addr)}
                                disabled={deletingAddressId === addr.id}
                                aria-label={`Delete ${addr.label} address`}
                                className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                              >
                                <Trash2 className="w-3.5 h-3.5 inline mr-1" />
                                {deletingAddressId === addr.id ? 'Deleting…' : 'Delete'}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <form onSubmit={handleSaveNewAddress} className="space-y-4">
                  {editingAddressId && (
                    <div className="flex items-center justify-between gap-3">
                      <p className="text-sm font-semibold text-[#143321]">Edit Saved Address</p>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingAddressId(null);
                          setAddressModalTab('saved');
                          setNewAddrError(null);
                        }}
                        className="text-xs font-semibold text-slate-600 hover:text-[#16803C]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#143321]">Address Label</span>
                    <div className="flex items-center gap-1.5">
                      {(['Home', 'Work', 'Other'] as const).map((lbl) => (
                        <button
                          key={lbl}
                          type="button"
                          onClick={() => setNewAddrLabel(lbl)}
                          className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                            newAddrLabel === lbl
                              ? 'bg-[#16803C] text-white'
                              : 'bg-[#F8F7F2] text-[#143321] border border-[#16803C]/15'
                          }`}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  {newAddrError && (
                    <div
                      role="alert"
                      className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2"
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 text-red-600" />
                      <span>{newAddrError}</span>
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="modal-addr-house"
                      className="block text-xs font-semibold text-[#143321] mb-1.5"
                    >
                      House / Apartment Number
                    </label>
                    <input
                      id="modal-addr-house"
                      type="text"
                      value={newAddrHouse}
                      onChange={(e) => setNewAddrHouse(e.target.value)}
                      placeholder="e.g. House 42, Apt 3B"
                      className="w-full h-11 px-3.5 rounded-xl border border-[#16803C]/20 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]/30 focus:border-[#16803C]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="modal-addr-street"
                      className="block text-xs font-semibold text-[#143321] mb-1.5"
                    >
                      Street &amp; Area
                    </label>
                    <input
                      id="modal-addr-street"
                      type="text"
                      value={newAddrStreet}
                      onChange={(e) => setNewAddrStreet(e.target.value)}
                      placeholder="e.g. Street 5, DHA"
                      className="w-full h-11 px-3.5 rounded-xl border border-[#16803C]/20 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]/30 focus:border-[#16803C]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="modal-addr-city"
                      className="block text-xs font-semibold text-[#143321] mb-1.5"
                    >
                      City
                    </label>
                    <select
                      id="modal-addr-city"
                      value={newAddrCity}
                      onChange={(e) => setNewAddrCity(e.target.value)}
                      className="w-full h-11 px-3.5 rounded-xl border border-[#16803C]/20 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]/30 focus:border-[#16803C]"
                    >
                      {SUPPORTED_CITIES.map((city) => (
                        <option key={city} value={city}>
                          {city}
                        </option>
                      ))}
                    </select>
                  </div>

                  {newAddrCity === 'Other' && (
                    <div>
                      <label
                        htmlFor="modal-addr-custom-city"
                        className="block text-xs font-semibold text-[#143321] mb-1.5"
                      >
                        City Name
                      </label>
                      <input
                        id="modal-addr-custom-city"
                        type="text"
                        value={newAddrCustomCity}
                        onChange={(e) => setNewAddrCustomCity(e.target.value)}
                        placeholder="Enter your city"
                        className="w-full h-11 px-3.5 rounded-xl border border-[#16803C]/20 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]/30 focus:border-[#16803C]"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="modal-addr-instructions"
                      className="block text-xs font-semibold text-[#143321] mb-1.5"
                    >
                      Delivery / Access Instructions (Optional)
                    </label>
                    <textarea
                      id="modal-addr-instructions"
                      value={newAddrInstructions}
                      onChange={(e) => setNewAddrInstructions(e.target.value)}
                      rows={2}
                      maxLength={500}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#16803C]/20 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-[#16803C]/30 focus:border-[#16803C]"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={savingAddress}
                    className="w-full min-h-[48px] px-5 py-3 rounded-2xl bg-[#16803C] hover:bg-[#11662F] disabled:opacity-60 text-white text-sm font-semibold transition-colors"
                  >
                    {savingAddress
                      ? editingAddressId
                        ? 'Saving Changes...'
                        : 'Saving Address...'
                      : editingAddressId
                        ? 'Save Changes'
                        : 'Save & Use Address'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Technician Selection Sheet */}
      {techModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Choose Your Technician"
        >
          <div className="w-full max-w-lg bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <h2 className="font-display text-base sm:text-lg font-bold text-[#143321]">
                Choose Your Technician
              </h2>
              <button
                type="button"
                onClick={() => setTechModalOpen(false)}
                aria-label="Close technician selection"
                className="w-10 h-10 rounded-xl flex items-center justify-center text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {/* Option A: Nearby Verified Technicians */}
              <button
                type="button"
                onClick={() => {
                  setMatchingMode('broadcast');
                  setTechModalOpen(false);
                }}
                className={`w-full p-4 rounded-2xl border text-left flex items-start justify-between gap-3 transition-colors ${
                  matchingMode === 'broadcast'
                    ? 'bg-[#ECFDF3]/70 border-[#16803C] ring-1 ring-[#16803C]/25'
                    : 'bg-white border-[#16803C]/15 hover:bg-[#F8F7F2]'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-xl bg-[#ECFDF3] text-[#16803C] flex items-center justify-center shrink-0">
                    <Users className="w-5 h-5" />
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-bold text-[#143321]">
                      Nearby Verified Technicians
                    </p>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Automatically match with nearby verified professionals and compare PKR quotations.
                    </p>
                  </div>
                </div>
                {matchingMode === 'broadcast' && (
                  <CheckCircle2 className="w-5 h-5 text-[#16803C] shrink-0 mt-0.5" />
                )}
              </button>

              {/* Option B: Specific Technician */}
              <div className="space-y-2.5 pt-1">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Specific Technician
                  </p>
                  <span className="text-xs text-[#16803C] font-medium tabular-nums">
                    {eligibleVerifiedTechnicians.length} verified
                  </span>
                </div>

                {eligibleVerifiedTechnicians.length === 0 ? (
                  <div className="p-4 rounded-2xl bg-[#F8F7F2] border border-[#16803C]/10 text-xs text-slate-600 text-center space-y-1">
                    <p className="font-semibold text-[#143321]">
                      No verified specialists available for direct selection right now.
                    </p>
                    <p>Choose Nearby Verified Technicians above to receive quotes as soon as they come online.</p>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {eligibleVerifiedTechnicians.map(({ tech, distanceKm }) => {
                      const isPicked =
                        matchingMode === 'preferred' && preferredTechId === tech.id;
                      return (
                        <button
                          key={tech.id}
                          type="button"
                          onClick={() => {
                            setMatchingMode('preferred');
                            setPreferredTechId(tech.id);
                            setTechModalOpen(false);
                          }}
                          className={`w-full p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-colors ${
                            isPicked
                              ? 'bg-[#ECFDF3]/70 border-[#16803C] ring-1 ring-[#16803C]/25'
                              : 'bg-white border-[#16803C]/15 hover:bg-[#F8F7F2]'
                          }`}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar
                              name={tech.fullName}
                              imageUrl={tech.profilePicture}
                              size="md"
                            />
                            <div className="min-w-0 space-y-0.5">
                              <p className="text-sm font-bold text-[#143321] truncate inline-flex items-center gap-1">
                                <span>{tech.fullName}</span>
                                <ShieldCheck className="w-3.5 h-3.5 text-[#16803C] shrink-0" />
                              </p>
                              <p className="text-xs text-slate-500 truncate tabular-nums">
                                {tech.area}
                                {typeof distanceKm === 'number'
                                  ? ` · ${formatDistanceKm(distanceKm)}`
                                  : ''}
                                {' · '}
                                <span className="capitalize">{tech.availability}</span>
                                {tech.reviewCount > 0
                                  ? ` · ${tech.rating.toFixed(1)} ★ (${tech.reviewCount})`
                                  : ''}
                              </p>
                            </div>
                          </div>
                          {isPicked && (
                            <CheckCircle2 className="w-5 h-5 text-[#16803C] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
