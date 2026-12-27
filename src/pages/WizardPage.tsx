import { isAlertableDrop } from '../lib/listingNews';
import React, { useState, useEffect, useRef } from 'react';
import { FormattedText } from '../components/FormattedText';
import { Listing, PropertyType, PhotoItem, UserProfile } from '../types/listing';
import { CONTRACT_NOTICE } from '../lib/legalText';
import { db, TERMS_VERSION, ADMIN_DISPLAY_NAME } from '../lib/db';
import { coachListing, measureDarkPhotos } from '../lib/listingCoach';
import { geocodeAddress } from '../lib/geocode';
import { OPEN_PROVINCES, CLOSED_PROVINCES, QUEBEC_COMING_SOON, postalInClosedProvince, citiesInProvince, provinceName } from '../data/cities';
import { validateImageFile, processAndResizeImage } from '../lib/imageUtils';
import { coverFirst, movePhoto, withCoverFirst } from '../lib/photoOrder';
import { calculateBCCommission, commissionTax, formatCAD, LISTING_FEE_LABEL } from '../lib/commissionCalc';
import { AGENT_FIXED_RANGE, AGENT_OFFER_NOTICE, AGENT_PERCENT_RANGE, describeAgentCommission, validateAgentOffer, type AgentCommissionType } from '../lib/agentCommission';
import { 
  Building2, 
  MapPin, 
  Camera, 
  FileText, 
  Gift, 
  ShieldCheck, 
  CheckCircle2, 
  ArrowLeft, 
  ArrowRight, 
  Upload, 
  Trash2, 
  Star, 
  AlertCircle, 
  Lock, 
  HelpCircle,
  Eye,
  ShieldAlert,
  ChevronLeft,
  ChevronRight
} from 'lucide-react';
import { sanitizeHtml, stripHtml, stripHtmlKeepLines, validateCanadianPostalCode } from '../lib/security';
import { isGuestUser } from '../lib/db';
import { loadDraftPhotos, saveDraftPhotos } from '../lib/draftPhotos';
import { trackEvent } from '../lib/analytics';
import { openedFromConfirmLink } from '../lib/pendingSignup';
import { draftHasContent, draftStep, resumeStep, STEP_ORDER, takePrefill } from '../lib/listingDraft';
import { findLink } from '../lib/linkGuard';
import { ListingDetailPage } from './ListingDetailPage';
interface WizardPageProps {
  activeUser: UserProfile;
  onListingCreated: () => void;
  onCancel: () => void;
  onOpenAuth?: (mode?: 'signin' | 'signup', opts?: { title?: string; subtitle?: string }) => void;
  /** An existing listing to edit. When absent, the wizard always creates a NEW listing. */
  editListing?: Listing | null;
}

const STEPS = [
  { id: 1, title: 'Your home', subtitle: 'What kind of home it is, and the area it’s in' },
  { id: 2, title: 'Photos', subtitle: 'Your first photo is the one buyers see in search' },
  { id: 3, title: 'Details and price', subtitle: 'Size, rooms and asking price' },
  { id: 4, title: 'Description', subtitle: 'What makes your home special?' },
  { id: 5, title: 'Address and agents', subtitle: 'Your street address stays private unless you choose to show it' },
  { id: 6, title: 'Review and submit', subtitle: 'Confirm and send your listing for review' }
];


const SQFT_PER_ACRE = 43_560;

export const WizardPage: React.FC<WizardPageProps> = ({
  activeUser,
  onListingCreated,
  onCancel,
  editListing,
  onOpenAuth
}) => {
  const [currentStep, setCurrentStep] = useState(1);
  // A saved draft reopens at the step it was left on. Until that's known, autosave keeps the saved step.
  const [resumed, setResumed] = useState(false);
  const resumeAt = useRef<number | null>(null);
  const [lastSaved, setLastSaved] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  // Counts presses of the button, so pressing it again on the same problem shows the message again
  const [attempt, setAttempt] = useState(0);
  // The button is at the bottom and the message at the top: bring the message to the person
  useEffect(() => {
    if (!validationError) return;
    errorRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    errorRef.current?.focus({ preventScroll: true });
  }, [validationError, attempt]);
  const [uploadingProgress, setUploadingProgress] = useState<Record<string, number>>({});
  const [isSubmittedSuccess, setIsSubmittedSuccess] = useState(false);
  const [submittedSummary, setSubmittedSummary] = useState<{ streetAddress: string; city: string; price: number; offersCashback: boolean; cashbackAmount: number; photoCount: number; outcome: 'new' | 'rereview' | 'updated' } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [locating, setLocating] = useState(false);
  const [geoKey, setGeoKey] = useState('');
  // One id for this listing for the whole session, so a retry never creates a duplicate
  const listingIdRef = useRef<string>(typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : '');
  const [termsAccepted, setTermsAccepted] = useState(false);
  // Listing coach: how many photos look dark (measured when the seller reaches the review step)
  const [darkPhotos, setDarkPhotos] = useState(0);

  // Form State
  const [streetAddress, setStreetAddress] = useState('');
  const [unitNumber, setUnitNumber] = useState('');
  const [city, setCity] = useState('');
  const [province, setProvince] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [neighborhood, setNeighborhood] = useState('');
  const [propertyType, setPropertyType] = useState<PropertyType>('Single Family Detached');
  const [lat, setLat] = useState(49.1432);
  const [lng, setLng] = useState(-122.6582);

  // Step 2 Specs
  const [price, setPrice] = useState<number>(0);
  const [bedrooms, setBedrooms] = useState<number>(3);
  const [bathrooms, setBathrooms] = useState<number>(2);
  const [sqft, setSqft] = useState<number>(0);
  const [lotSqft, setLotSqft] = useState<number>(0);
  const [lotAcres, setLotAcres] = useState<number | undefined>(undefined);
  const [yearBuilt, setYearBuilt] = useState<number>(0);
  const [parkingSpaces, setParkingSpaces] = useState<number>(1);
  const [strataFee, setStrataFee] = useState<number>(0);
  const [propertyTaxesAnnual, setPropertyTaxesAnnual] = useState<number>(0);

  // Step 3 Photos
  const [photos, setPhotos] = useState<PhotoItem[]>([]);

  // Step 4 Description
  const [headline, setHeadline] = useState('');
  const [description, setDescription] = useState('');
  const [neighborhoodHighlights, setNeighborhoodHighlights] = useState('');
  const [upgradesInput, setUpgradesInput] = useState('');
  const [inclusionsInput, setInclusionsInput] = useState('');

  // Step 5 Cash-back
  // Buyer cash back was removed (Nov 2026): new and edited listings never offer it
  const offersCashback = false;
  const [cashbackType, setCashbackType] = useState<'fixed' | 'percentage'>('fixed');
  const [cashbackAmount, setCashbackAmount] = useState(10000);
  // "Agents welcome": the seller's own buyer's agent commission offer
  const [agentsWelcome, setAgentsWelcome] = useState(false);
  const [showAddress, setShowAddress] = useState(false);
  // Shown to everyone when filled in (optional)
  const [ownerFirstName, setOwnerFirstName] = useState('');
  const [ownerLoves, setOwnerLoves] = useState('');
  const [agentCommissionType, setAgentCommissionType] = useState<AgentCommissionType>('negotiable');
  const [agentCommissionValue, setAgentCommissionValue] = useState<number | ''>('');


  // Restore an unfinished draft (or a listing opened with "Edit") saved on this device
  const [editingId, setEditingId] = useState<string | null>(null);
  useEffect(() => {
    // Editing: load that listing directly. New listing: use the device draft, but never
    // one that points at an existing listing (that would overwrite it).
    let draft: Record<string, any> | null = editListing ? (editListing as unknown as Record<string, any>) : db.getDraft();
    if (!editListing && draft?.id) {
      db.clearDraft();
      draft = null;
    }
    // Numbers from the savings estimator fill in what the draft doesn't have yet
    if (!editListing) {
      const prefill = takePrefill();
      if (prefill) {
        draft = {
          ...draft,
          price: draft?.price || prefill.price,
          province: draft?.province || (draft?.city ? undefined : prefill.province),
        };
      }
    }
    if (!draft) return;
    if (draft.id) {
      setEditingId(draft.id);
      listingIdRef.current = draft.id;
    }
    if (!editListing && draftHasContent(draft)) resumeAt.current = draftStep(draft);
    if (draft.streetAddress) setStreetAddress(draft.streetAddress);
    if (draft.unitNumber) setUnitNumber(draft.unitNumber);
    if (draft.city) setCity(draft.city);
    if (draft.province) {
      // A draft for a province that isn't open yet (Quebec) starts with no province chosen
      if (!CLOSED_PROVINCES.includes(draft.province)) setProvince(draft.province);
    } else if (draft.city) {
      setProvince('BC'); // drafts saved before Canada-wide listings were BC-only
    }
    if (draft.postalCode) setPostalCode(draft.postalCode);
    if (draft.neighborhood) setNeighborhood(draft.neighborhood);
    if (draft.propertyType) setPropertyType(draft.propertyType);
    if (typeof draft.lat === 'number') setLat(draft.lat);
    if (typeof draft.lng === 'number') setLng(draft.lng);
    if (draft.price) setPrice(draft.price);
    if (draft.bedrooms !== undefined) setBedrooms(draft.bedrooms);
    if (draft.bathrooms) setBathrooms(draft.bathrooms);
    if (draft.sqft) setSqft(draft.sqft);
    if (draft.lotSqft) setLotSqft(draft.lotSqft);
    if (draft.lotAcres) setLotAcres(draft.lotAcres);
    if (draft.yearBuilt) setYearBuilt(draft.yearBuilt);
    if (draft.parkingSpaces !== undefined) setParkingSpaces(draft.parkingSpaces);
    if (draft.strataFee) setStrataFee(draft.strataFee);
    if (draft.propertyTaxesAnnual) setPropertyTaxesAnnual(draft.propertyTaxesAnnual);
    if (draft.headline) setHeadline(draft.headline);
    if (draft.description) setDescription(draft.description);
    if (draft.neighborhoodHighlights) setNeighborhoodHighlights(draft.neighborhoodHighlights);
    if (Array.isArray(draft.recentUpgrades)) setUpgradesInput(draft.recentUpgrades.join(', '));
    else if (draft.upgradesInput) setUpgradesInput(draft.upgradesInput);
    if (Array.isArray(draft.inclusions)) setInclusionsInput(draft.inclusions.join(', '));
    else if (draft.inclusionsInput) setInclusionsInput(draft.inclusionsInput);
    if (draft.cashbackType) setCashbackType(draft.cashbackType);
    if (draft.cashbackAmount) setCashbackAmount(draft.cashbackAmount);
    if (typeof draft.agentsWelcome === 'boolean') setAgentsWelcome(draft.agentsWelcome);
    if (typeof draft.showAddress === 'boolean') setShowAddress(draft.showAddress);
    if (draft.ownerFirstName) setOwnerFirstName(draft.ownerFirstName);
    if (draft.ownerLoves) setOwnerLoves(draft.ownerLoves);
    if (draft.agentCommissionType) setAgentCommissionType(draft.agentCommissionType);
    if (draft.agentCommissionValue) setAgentCommissionValue(Number(draft.agentCommissionValue));
    // Only photos that are already uploaded come back; new photos are not stored on the device
    if (Array.isArray(draft.photos)) {
      setPhotos(withCoverFirst(draft.photos.filter((p: PhotoItem) => typeof p.url === 'string' && p.url.startsWith('http'))));
    }
  }, []);

  // New listings: bring back photos kept on this device (they survive a reload or signing up)
  const photosRestored = useRef(false);
  useEffect(() => {
    if (editListing) {
      photosRestored.current = true;
      return;
    }
    let cancelled = false;
    // Just signed up or in: wait until the photos have moved to the account
    db.draftPhotosReady()
      .then(() => loadDraftPhotos(db.draftPhotosKey()))
      .then((saved) => {
        if (cancelled) return;
        if (saved.length) setPhotos((cur) => (cur.length ? cur : withCoverFirst(saved)));
        photosRestored.current = true;
        // Now that we know which photos came back, reopen the step they were on
        const step = resumeStep(resumeAt.current, saved.length);
        resumeAt.current = null;
        if (step > 1) {
          setCurrentStep((cur) => (cur === 1 ? step : cur));
          setResumed(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [editListing?.id]);

  // ...and keep them up to date while the seller works
  useEffect(() => {
    if (editListing || isSubmittedSuccess || !photosRestored.current) return;
    const t = setTimeout(() => void saveDraftPhotos(db.draftPhotosKey(), photos), 800);
    return () => clearTimeout(t);
  }, [photos, editListing?.id, isSubmittedSuccess, activeUser.id]);

  // Analytics: someone started (or reopened) the listing form
  useEffect(() => {
    if (!editListing) trackEvent('start_listing', { signed_in: !isGuestUser(activeUser) });
  }, []);

  const isGuest = isGuestUser(activeUser);
  // An admin fixing someone else's listing (from the admin console)
  const adminEditing = !!editListing && activeUser.role === 'admin' && editListing.userId !== activeUser.id;
  const [adminNote, setAdminNote] = useState('');
  const [previewOpen, setPreviewOpen] = useState(false);

  // Autosave text fields on this device (photos are kept on the device separately, above)
  useEffect(() => {
    if (isSubmittedSuccess) return;
    if (editingId) return; // edits are not autosaved into the new-listing draft
    const timer = setTimeout(() => {
      const draft = {
        step: resumeAt.current ?? currentStep,
        stepOrder: STEP_ORDER,
        streetAddress,
        unitNumber,
        city,
        province,
        postalCode,
        neighborhood,
        propertyType,
        lat,
        lng,
        price,
        bedrooms,
        bathrooms,
        sqft,
        lotSqft,
        lotAcres,
        yearBuilt,
        parkingSpaces,
        strataFee,
        propertyTaxesAnnual,
        headline,
        description,
        neighborhoodHighlights,
        upgradesInput,
        inclusionsInput,
        photos: photos.filter((p) => p.url.startsWith('http')),
        offersCashback,
        cashbackType,
        cashbackAmount,
        agentsWelcome,
        agentCommissionType,
        agentCommissionValue,
        showAddress,
        ownerFirstName,
        ownerLoves
      };
      // Opening the form isn't a draft yet: wait until something has been filled in
      if (!draftHasContent(draft) && !db.getDraft()) return;
      db.saveDraft(draft);
      setLastSaved(new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }));
    }, 600);

    return () => clearTimeout(timer);
  }, [
    streetAddress, unitNumber, city, province, postalCode, neighborhood, propertyType, lat, lng,
    price, bedrooms, bathrooms, sqft, lotSqft, lotAcres, yearBuilt, parkingSpaces, strataFee, propertyTaxesAnnual,
    headline, description, neighborhoodHighlights, upgradesInput, inclusionsInput, photos,
    offersCashback, cashbackType, cashbackAmount, agentsWelcome, agentCommissionType, agentCommissionValue, showAddress, ownerFirstName, ownerLoves, editingId, isSubmittedSuccess, currentStep
  ]);

  // Live Commission calculations
  const commissionBreakdown = calculateBCCommission(price, offersCashback, cashbackType, cashbackAmount, province || undefined);

  // Photo Upload Handler with Browser Resizing & Validation
  const addPhotos = async (files: File[]) => {
    if (files.length === 0) return;

    setValidationError(null);
    // One message for the whole batch, so a second bad photo doesn't hide the first
    const problems: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const tempId = `temp-${Date.now()}-${i}`;

      // 1. Validate file (size, dimension, tiny/blurry rejection)
      const validation = await validateImageFile(file);
      if (!validation.valid) {
        problems.push(`${file.name}: ${validation.reason || 'this photo can’t be used.'}`);
        continue;
      }

      // 2. Set initial progress
      setUploadingProgress((prev) => ({ ...prev, [tempId]: 20 }));

      try {
        // 3. Process & resize in browser (< 1600px, 4:3 thumb)
        const processed = await processAndResizeImage(file, photos.length === 0, (prog) => {
          setUploadingProgress((prev) => ({ ...prev, [tempId]: prog }));
        });

        setPhotos((prev) => [
          ...prev,
          {
            id: processed.id,
            url: processed.url,
            thumbnailUrl: processed.thumbnailUrl,
            isCover: prev.length === 0,
            width: processed.width,
            height: processed.height,
            fileSize: processed.fileSize
          }
        ]);
      } catch {
        problems.push(`${file.name}: this photo couldn’t be opened. Try saving it as a JPG first.`);
      } finally {
        setUploadingProgress((prev) => {
          const next = { ...prev };
          delete next[tempId];
          return next;
        });
      }
    }

    if (problems.length) {
      const shown = problems.slice(0, 3).join(' ');
      setValidationError(problems.length > 3 ? `${shown} And ${problems.length - 3} more.` : shown);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const files = Array.from(input.files ?? []) as File[];
    input.value = ''; // so the same photo can be chosen again
    await addPhotos(files);
  };

  // The first photo is the cover. Sellers move photos with the arrows (any screen) or by dragging (computer).
  const moveTo = (from: number, to: number) => setPhotos((prev) => movePhoto(prev, from, to));
  const setCoverPhoto = (photoId: string) =>
    setPhotos((prev) => movePhoto(prev, prev.findIndex((p) => p.id === photoId), 0));
  const removePhoto = (photoId: string) => setPhotos((prev) => coverFirst(prev.filter((p) => p.id !== photoId)));
  const [dragFrom, setDragFrom] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState<number | null>(null);
  const [filesOver, setFilesOver] = useState(false);

  useEffect(() => {
    if (currentStep !== 6 || photos.length === 0) return;
    let cancelled = false;
    measureDarkPhotos(photos).then((n) => {
      if (!cancelled) setDarkPhotos(n);
    });
    return () => {
      cancelled = true;
    };
  }, [currentStep, photos]);

  const coachTips = coachListing({
    propertyType,
    sqft,
    yearBuilt,
    lotSqft,
    lotAcres,
    strataFee,
    propertyTaxesAnnual,
    photos,
    headline,
    description,
    neighborhoodHighlights,
    upgrades: upgradesInput,
    inclusions: inclusionsInput,
    darkPhotos,
  });

  /** What still needs fixing on a step, in plain words, or null. Checked on Continue and again before submitting. */
  const stepProblem = (step: number): string | null => {
    if (step === 1) {
      if (!city.trim()) return 'Please enter your city or town.';
      if (!province) return 'Please choose your province or territory.';
      if (CLOSED_PROVINCES.includes(province as any)) return QUEBEC_COMING_SOON;
      if (!neighborhood.trim()) return 'Please enter your neighbourhood name (shown publicly instead of your street address).';
    }
    if (step === 2 && photos.length < 2) return 'Please add at least 2 photos (10 to 40 is best) so buyers can see your home.';
    if (step === 3) {
      if (price <= 50000) return 'Please enter your asking price (minimum $50,000).';
      if (sqft <= 100) return 'Please enter interior square footage (e.g. 1,800 sq ft).';
      if (yearBuilt < 1800 || yearBuilt > new Date().getFullYear() + 1) return 'Please enter the year the home was built (e.g. 1998).';
    }
    if (step === 4) {
      if (headline.trim().length < 5 || headline.trim().length > 150) return 'Please write a headline for your listing (5 to 150 characters).';
      if (description.trim().length < 30) return 'Please write at least a few sentences describing your home and neighbourhood.';
      const link = findLink(ownerFirstName) ?? findLink(ownerLoves);
      if (link) return `Links can’t be shown with your name or in what you love about your home. Please remove “${link}”.`;
    }
    if (step === 5) {
      if (!streetAddress.trim()) return 'Please enter your street address.';
      if (postalInClosedProvince(postalCode)) return QUEBEC_COMING_SOON;
      if (!validateCanadianPostalCode(postalCode).valid) return 'Please enter a valid Canadian postal code (e.g. V2Y 3K9).';
      if (!validateCanadianPostalCode(postalCode, province).valid)
        return `That postal code doesn’t match ${provinceName(province)}. Please check it, or go back to the first step to change the province.`;
      return validateAgentOffer({ agentsWelcome, agentCommissionType, agentCommissionValue: Number(agentCommissionValue) || undefined });
    }
    return null;
  };

  // Step Navigation Validation
  const handleNext = async () => {
    setAttempt((n) => n + 1);
    setValidationError(null);

    // Photos can wait: the last step asks for them if they're still missing
    const problem = currentStep === 2 ? null : stepProblem(currentStep);
    if (problem) {
      setValidationError(problem);
      return;
    }

    if (currentStep === 5) {
      // Place the home on the map. Falls back to the city centre if the lookup is unavailable.
      const key = `${streetAddress.trim()}|${city.trim()}|${province}|${postalCode.trim()}`;
      if (geoKey !== key) {
        setLocating(true);
        const g = await geocodeAddress(streetAddress.trim(), city.trim(), province, postalCode.trim());
        setLat(g.lat);
        setLng(g.lng);
        setGeoKey(key);
        setLocating(false);
      }
    }

    if (currentStep < 6) {
      trackEvent('listing_step', { step: currentStep + 1 });
      setResumed(false);
      setCurrentStep(currentStep + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleBack = () => {
    setValidationError(null);
    if (currentStep > 1) {
      setCurrentStep(currentStep - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      onCancel();
    }
  };

  // What buyers will see, built from the form (never saved; used by "Preview your listing")
  const buildPreviewListing = (): Listing => ({
    id: 'preview',
    userId: activeUser.id,
    sellerName: activeUser.name || 'The owner',
    sellerEmail: '',
    sellerPhone: '',
    status: 'live',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    city,
    province,
    neighborhood: neighborhood || city,
    lat,
    lng,
    propertyType,
    price,
    bedrooms,
    bathrooms,
    sqft,
    lotSqft: lotSqft || undefined,
    lotAcres,
    yearBuilt,
    parkingSpaces,
    strataFee: propertyType === 'Condo / Apartment' || propertyType === 'Townhouse' ? strataFee : 0,
    propertyTaxesAnnual: propertyTaxesAnnual || undefined,
    offersCashback,
    cashbackType,
    cashbackAmount: offersCashback ? commissionBreakdown.offeredCashback : 0,
    estimatedCommissionSaved: commissionBreakdown.traditionalTotalCommission,
    agentsWelcome,
    agentCommissionType: agentsWelcome ? agentCommissionType : undefined,
    agentCommissionValue: agentsWelcome && agentCommissionType !== 'negotiable' ? Number(agentCommissionValue) || undefined : undefined,
    showAddress,
    ownerFirstName: ownerFirstName.trim() || undefined,
    ownerLoves: ownerLoves.trim() || undefined,
    photos: [...photos].sort((a, b) => Number(b.isCover) - Number(a.isCover)),
    headline: headline || 'Your headline',
    description: stripHtmlKeepLines(description),
    neighborhoodHighlights: neighborhoodHighlights ? stripHtmlKeepLines(neighborhoodHighlights) : undefined,
    recentUpgrades: upgradesInput.split(',').map((x) => x.trim()).filter(Boolean),
    inclusions: inclusionsInput.split(',').map((x) => x.trim()).filter(Boolean),
    viewsCount: 0,
    savesCount: 0,
    inquiriesCount: 0,
  });

  const openPreview = () => {
    trackEvent('preview_listing', { signed_in: !isGuest });
    setPreviewOpen(true);
  };

  const askToSignUp = () => {
    trackEvent('signup_prompt', { from: 'listing_form' });
    onOpenAuth?.('signup', {
      title: 'Create your free account to submit',
      subtitle:
        'Your listing is saved. We’ll email you a code to enter here, then you can submit it for review.',
    });
  };

  // Final submit: saves everything to the database and sends the listing to the review queue
  const handleFinalSubmit = async () => {
    if (submitting) return;
    // Photos can be skipped earlier, and a reopened draft can be missing things: go to the first gap
    const gap = [1, 2, 3, 4, 5].find((n) => stepProblem(n));
    if (gap) {
      setAttempt((n) => n + 1);
      setValidationError(stepProblem(gap));
      setResumed(false);
      setCurrentStep(gap);
      return;
    }
    if (isGuest) {
      askToSignUp();
      return;
    }
    setAttempt((n) => n + 1);
    if (!termsAccepted && !adminEditing) {
      setValidationError('Please accept the OwnersMarket Terms of Use and Privacy Policy to submit your listing.');
      return;
    }

    const { formatted: formattedPostal } = validateCanadianPostalCode(postalCode, province);
    const upgradesList = upgradesInput.split(',').map((x) => stripHtml(x.trim())).filter(Boolean);
    const inclusionsList = inclusionsInput.split(',').map((x) => stripHtml(x.trim())).filter(Boolean);
    const finalCashback = offersCashback ? commissionBreakdown.offeredCashback : 0;

    setSubmitting(true);
    setValidationError(null);
    try {
      const submission = {
        id: listingIdRef.current || undefined,
        streetAddress: stripHtml(streetAddress),
        unitNumber: unitNumber ? stripHtml(unitNumber) : undefined,
        postalCode: formattedPostal,
        city: stripHtml(city.trim()),
        province,
        neighborhood: stripHtml(neighborhood) || stripHtml(city.trim()),
        lat,
        lng,
        propertyType,
        price,
        bedrooms,
        bathrooms,
        sqft,
        lotSqft: lotSqft || undefined,
        lotAcres,
        yearBuilt,
        parkingSpaces,
        strataFee: propertyType === 'Condo / Apartment' || propertyType === 'Townhouse' ? strataFee : 0,
        propertyTaxesAnnual: propertyTaxesAnnual || undefined,
        offersCashback,
        cashbackType,
        cashbackAmount: finalCashback,
        estimatedCommissionSaved: commissionBreakdown.traditionalTotalCommission,
        agentsWelcome,
        agentCommissionType: agentsWelcome ? agentCommissionType : undefined,
        agentCommissionValue: agentsWelcome && agentCommissionType !== 'negotiable' ? Number(agentCommissionValue) : undefined,
        showAddress,
        ownerFirstName: stripHtml(ownerFirstName).trim() || undefined,
        ownerLoves: stripHtml(ownerLoves).trim() || undefined,
        headline: stripHtml(headline),
        description: stripHtmlKeepLines(description),
        neighborhoodHighlights: neighborhoodHighlights ? stripHtmlKeepLines(neighborhoodHighlights) : undefined,
        recentUpgrades: upgradesList,
        inclusions: inclusionsList,
        photos,
      };
      const wasApproved = !!editingId && ['live', 'paused'].includes(db.getListingById(editingId)?.status ?? '');
      const needsReview = db.editNeedsReview(submission);
      await db.saveListing(submission);
      if (!editingId) db.clearDraft(); // keep any unfinished new-listing draft when saving an edit
      // The listing is saved even if the note can't be sent; the admin can message them from the console
      if (adminEditing && adminNote.trim()) {
        await db.adminMessageSeller(editListing!.id, adminNote.trim()).catch(() => setAdminNote(''));
      }
      setSubmittedSummary({
        streetAddress: stripHtml(streetAddress),
        city,
        price,
        offersCashback,
        cashbackAmount: finalCashback,
        photoCount: photos.length,
        outcome: adminEditing ? 'updated' : !wasApproved ? 'new' : needsReview ? 'rereview' : 'updated',
      });
      setIsSubmittedSuccess(true);
      trackEvent(!wasApproved ? 'submit_listing' : 'update_listing', { photos: photos.length });
    } catch (err: any) {
      // Make sure a retry updates the listing that may already have been created
      await db.refresh();
      setValidationError(err?.message || 'Your listing could not be saved. Please check your connection and try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (isSubmittedSuccess && submittedSummary) {
    return (
      <div className="max-w-[640px] mx-auto px-4 py-12 text-center space-y-6">
        <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-800 flex items-center justify-center mx-auto shadow-inner">
          <CheckCircle2 className="w-10 h-10" />
        </div>

        <div className="space-y-2">
          <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-900">
            {submittedSummary.outcome === 'updated'
              ? 'Your changes are live'
              : submittedSummary.outcome === 'rereview'
                ? 'Your changes are in review'
                : 'Your listing is in review'}
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-lg mx-auto">
            {adminEditing ? (
              <>
                {editListing!.sellerName}’s listing for <strong>{submittedSummary.streetAddress}, {submittedSummary.city}</strong> is saved
                {['live', 'paused'].includes(editListing!.status) ? ' and your changes are live' : ''}.
                {adminNote.trim() ? ' Your note was sent to them as a message.' : ''}
              </>
            ) : submittedSummary.outcome === 'updated' ? (
              <>Your listing for <strong>{submittedSummary.streetAddress}, {submittedSummary.city}</strong> has been updated.</>
            ) : submittedSummary.outcome === 'rereview' ? (
              <>You changed the words, photos or address of <strong>{submittedSummary.streetAddress}, {submittedSummary.city}</strong>, so our team will give them a quick review (usually within 1 business day). Your listing stays live as it was until then, and your new version replaces it once it’s approved. Your subscription isn’t affected.</>
            ) : (
              <>We’ve received your listing for <strong>{submittedSummary.streetAddress}, {submittedSummary.city}</strong>. Our team will give it a quick review (usually within 1 business day). Once approved, tap "Activate listing" in your dashboard to publish it.</>
            )}
          </p>
        </div>

        <div className="bg-slate-50 rounded-2xl p-6 border border-slate-200 text-left space-y-3">
          <div className="text-[13px] font-semibold text-slate-500">
            Listing summary
          </div>
          <div className="flex justify-between text-sm py-1 border-b border-slate-200/60">
            <span className="text-slate-600">Asking price</span>
            <span className="font-bold text-slate-900 tabular-nums">{formatCAD(submittedSummary.price)}</span>
          </div>
          <div className="flex justify-between text-sm py-1">
            <span className="text-slate-600">Photos uploaded</span>
            <span className="font-medium text-slate-800 tabular-nums">{submittedSummary.photoCount} photos</span>
          </div>
        </div>

        <div className="pt-4 flex flex-col sm:flex-row gap-3 justify-center">
          <button
            onClick={() => onListingCreated()}
            className="px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold rounded-xl transition-all shadow-sm min-h-[44px]"
          >
            {adminEditing ? 'Back to the admin console' : 'Go to my dashboard'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[720px] mx-auto px-4 sm:px-6 py-6 pb-20">
      
      {adminEditing && (
        <div role="note" className="mb-4 rounded-xl border-2 border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <strong>Admin: you’re editing {editListing!.sellerName}’s listing.</strong> Changes are saved straight to it, with no review
          and without changing its status or billing. You can send {editListing!.sellerName.split(' ')[0] || 'them'} a note on the last step.
        </div>
      )}

      {/* Top Header Bar: Step info + Live Saved Indicator */}
      <div className="mb-6 space-y-3">
        <div className="flex items-center justify-between text-[13px]">
          <span className="font-semibold text-emerald-800">
            Step {currentStep} of {STEPS.length}: {STEPS[currentStep - 1].title}
          </span>
          <span className="text-slate-500 flex items-center gap-1.5 tabular-nums">
            {editingId ? 'Changes save at the last step' : lastSaved ? `Saved on this device, ${lastSaved}` : null}
          </span>
        </div>

        {/* Thin Modern Progress Bar */}
        <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
          <div
            className="h-full bg-emerald-700 transition-all duration-300 ease-out"
            style={{ width: `${(currentStep / STEPS.length) * 100}%` }}
          />
        </div>
      </div>

      {/* Main Wizard Form Card (One question group per screen) */}
      <div className="bg-white rounded-2xl border border-slate-200 p-6 sm:p-8 shadow-sm space-y-6">
        
        {/* Step Title & Subtitle */}
        <div className="border-b border-slate-100 pb-4">
          <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {STEPS[currentStep - 1].title}
          </h2>
          <p className="text-sm text-slate-500 mt-1">
            {STEPS[currentStep - 1].subtitle}
          </p>
        </div>

        {/* Actionable Error Banner if validation fails */}
        {validationError && (
          <div ref={errorRef} role="alert" tabIndex={-1} className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-[15px] text-rose-800 flex items-start gap-2.5 scroll-mt-24 focus:outline-none">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <span className="min-w-0 break-words">{validationError}</span>
          </div>
        )}

        {resumed && !validationError && (
          <p role="status" className="p-4 bg-emerald-50 border border-emerald-100 rounded-xl text-[15px] text-emerald-950">
            We kept your listing. {isGuest || currentStep < 6 ? 'Carry on where you left off.' : 'Check it over, then submit it for review.'}
          </p>
        )}

        {/* They confirmed their email in a different browser or on another device: say where the listing is */}
        {openedFromConfirmLink && !isGuest && !editListing && !resumed && currentStep === 1 && !city && (
          <p role="status" className="p-4 bg-amber-50 border border-amber-200 rounded-xl text-[15px] text-amber-950">
            Your email is confirmed. Already started a listing? It’s saved in the browser where you started it. Go back to that page and
            sign in there to finish it.
          </p>
        )}

        {/* ---------------- STEP 1: Home type and area ---------------- */}
        {currentStep === 1 && (
          <div className="space-y-6">
            {!editListing && (
              <ul className="bg-emerald-50 border border-emerald-100 rounded-xl p-4 text-[15px] leading-relaxed text-emerald-950 list-disc pl-8 space-y-0.5">
                <li>Takes about 15 minutes. You can stop and come back on this device.</li>
                <li>Free to create. {LISTING_FEE_LABEL}/month starts only once we approve it and you choose to go live.</li>
                <li>Have your photos and your last property tax bill handy.</li>
              </ul>
            )}

            {/* Property Type Radio Cards */}
            <div>
              <span className="block text-[13px] font-semibold text-slate-700 mb-2">
                Property type
              </span>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {[
                  'Single Family Detached',
                  'Townhouse',
                  'Condo / Apartment',
                  'Duplex / Half-Duplex',
                  'Acreage / Farm'
                ].map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setPropertyType(t as PropertyType)}
                    className={`p-3.5 rounded-xl border text-left text-sm font-semibold transition-all min-h-[48px] flex items-center justify-between ${
                      propertyType === t
                        ? 'border-emerald-700 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-700'
                        : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span>{t}</span>
                    {propertyType === t && <span className="text-emerald-700 font-bold">✓</span>}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="wizard-city-input" className="block text-[13px] font-semibold text-slate-700 mb-1">City or town</label>
                <input
                  id="wizard-city-input"
                  type="text"
                  list="wizard-city-suggestions"
                  autoComplete="address-level2"
                  placeholder="e.g. Langley, Ottawa, Halifax"
                  value={city}
                  onChange={(e) => setCity(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
                <datalist id="wizard-city-suggestions">
                  {citiesInProvince(province).map((c) => (
                    <option key={c.name} value={c.name} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="wizard-province-select" className="block text-[13px] font-semibold text-slate-700 mb-1">Province or territory</label>
                <select
                  id="wizard-province-select"
                  value={province}
                  autoComplete="address-level1"
                  onChange={(e) => setProvince(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                >
                  <option value="">Choose…</option>
                  {OPEN_PROVINCES.map((p) => (
                    <option key={p.code} value={p.code}>{p.name}</option>
                  ))}
                </select>
                <p className="mt-1 text-[13px] text-slate-500">{QUEBEC_COMING_SOON}</p>
              </div>

            </div>

            {/* Neighborhood */}
            <div>
              <label htmlFor="wizard-neighborhood" className="block text-[13px] font-semibold text-slate-700 mb-1">
                Neighbourhood name
              </label>
              <input
                id="wizard-neighborhood"
                type="text"
                placeholder="e.g. Willoughby, The Glebe, Clayton Park"
                value={neighborhood}
                onChange={(e) => setNeighborhood(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
              />
              <span className="text-[13px] text-slate-500 mt-1 block">Buyers see this instead of your street address.</span>
            </div>

          </div>
        )}

        {/* ---------------- STEP 2: Photos (Direct & Resized) ---------------- */}
        {currentStep === 2 && (
          <div className="space-y-6">
            <p className="text-[15px] leading-relaxed text-slate-600">
              Phone photos are fine. Shoot in daylight, hold the phone sideways, and show the front, kitchen, living areas, bedrooms,
              bathrooms and yard.
            </p>

            {/* Upload Drop Zone / Button */}
            <div
              onDragOver={(e) => {
                if (!e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                setFilesOver(true);
              }}
              onDragLeave={() => setFilesOver(false)}
              onDrop={(e) => {
                if (!e.dataTransfer.types.includes('Files')) return;
                e.preventDefault();
                setFilesOver(false);
                void addPhotos(Array.from(e.dataTransfer.files) as File[]);
              }}
              className={`border-2 border-dashed rounded-2xl text-center transition-colors focus-within:border-emerald-700 focus-within:ring-2 focus-within:ring-emerald-700 ${
                filesOver ? 'border-emerald-700 bg-emerald-50' : 'border-slate-300 hover:border-emerald-700 bg-slate-50/50'
              }`}
            >
              <input
                id="photo-input"
                type="file"
                multiple
                accept="image/*"
                onChange={handlePhotoUpload}
                className="sr-only"
              />
              <label
                htmlFor="photo-input"
                className="cursor-pointer p-6 sm:p-8 flex flex-col items-center justify-center space-y-3"
              >
                <div className="w-12 h-12 rounded-full bg-emerald-100 text-emerald-700 flex items-center justify-center shadow-sm">
                  <Camera className="w-6 h-6" />
                </div>
                <div>
                  <div className="text-[17px] font-semibold text-slate-900">
                    Add your photos<span className="hidden sm:inline">, or drop them here</span>
                  </div>
                  <div className="text-[14px] text-slate-600 mt-0.5">
                    10 to 40 is best. No photos yet? Continue and add them before you submit.
                  </div>
                </div>
                <div className="px-4 py-2 bg-emerald-700 text-white rounded-xl text-[13px] font-semibold shadow-sm">
                  Choose photos
                </div>
              </label>
            </div>

            {/* Uploading progress indicators */}
            {Object.keys(uploadingProgress).length > 0 && (
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-[13px] text-emerald-900 space-y-2">
                <div className="font-semibold flex items-center gap-2">
                  <Upload className="w-4 h-4 animate-bounce text-emerald-700" />
                  <span>Getting your photos ready…</span>
                </div>
                {Object.entries(uploadingProgress).map(([id, prog]) => (
                  <div key={id} className="w-full bg-emerald-200 rounded-full h-1.5 overflow-hidden">
                    <div className="bg-emerald-700 h-full transition-all" style={{ width: `${prog}%` }} />
                  </div>
                ))}
              </div>
            )}

            {/* Current Photos Grid */}
            <div>
              <div className="flex items-center justify-between mb-3 text-[13px]">
                <span className="font-semibold text-slate-700">
                  {photos.length} {photos.length === 1 ? 'photo' : 'photos'} uploaded
                </span>
                <span className="text-slate-500 text-right">
                  The first photo is your cover. Use the arrows{' '}
                  <span className="hidden sm:inline">or drag photos </span>to change the order.
                </span>
              </div>

              <ol className="grid grid-cols-2 sm:grid-cols-3 gap-3" aria-label="Your photos, in the order buyers will see them">
                {photos.map((photo, index) => (
                  <li
                    key={photo.id}
                    draggable
                    onDragStart={(e) => {
                      setDragFrom(index);
                      e.dataTransfer.effectAllowed = 'move';
                    }}
                    onDragOver={(e) => {
                      if (dragFrom === null) return;
                      e.preventDefault();
                      if (dragOver !== index) setDragOver(index);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      if (dragFrom !== null) moveTo(dragFrom, index);
                      setDragFrom(null);
                      setDragOver(null);
                    }}
                    onDragEnd={() => {
                      setDragFrom(null);
                      setDragOver(null);
                    }}
                    className={`rounded-xl overflow-hidden bg-white border flex flex-col sm:cursor-grab ${
                      dragOver === index && dragFrom !== index ? 'border-emerald-600 ring-2 ring-emerald-600' : 'border-slate-200'
                    } ${dragFrom === index ? 'opacity-50' : ''}`}
                  >
                    <div className="relative aspect-[4/3] overflow-hidden bg-slate-100">
                      <img
                        src={photo.thumbnailUrl || photo.url}
                        alt={photo.caption || `Photo ${index + 1}`}
                        referrerPolicy="no-referrer"
                        draggable={false}
                        className="absolute inset-0 w-full h-full object-cover"
                      />
                      <span className="absolute top-2 left-2 bg-white/95 text-slate-900 text-[13px] font-bold min-w-[22px] h-[22px] px-1.5 rounded-full shadow-sm flex items-center justify-center tabular-nums">
                        {index + 1}
                      </span>
                      {index === 0 && (
                        <span className="absolute top-2 left-9 bg-emerald-700 text-white text-[13px] font-bold px-2 py-0.5 rounded-full shadow-sm flex items-center gap-1">
                          <Star className="w-3 h-3 fill-white" aria-hidden="true" />
                          Cover
                        </span>
                      )}
                    </div>

                    {/* Always visible, so they work on phones too */}
                    <div className="flex items-center justify-between px-0.5 py-0.5 border-t border-slate-100">
                      <div className="flex items-center">
                        <button
                          type="button"
                          onClick={() => moveTo(index, index - 1)}
                          disabled={index === 0}
                          aria-label={`Move photo ${index + 1} earlier`}
                          className="w-9 h-10 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 disabled:opacity-25 disabled:cursor-default cursor-pointer"
                        >
                          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveTo(index, index + 1)}
                          disabled={index === photos.length - 1}
                          aria-label={`Move photo ${index + 1} later`}
                          className="w-9 h-10 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 disabled:opacity-25 disabled:cursor-default cursor-pointer"
                        >
                          <ChevronRight className="w-5 h-5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="flex items-center">
                        {index !== 0 && (
                          <button
                            type="button"
                            onClick={() => setCoverPhoto(photo.id)}
                            aria-label={`Make photo ${index + 1} the cover`}
                            title="Make cover"
                            className="w-9 h-10 flex items-center justify-center rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
                          >
                            <Star className="w-4 h-4" aria-hidden="true" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removePhoto(photo.id)}
                          aria-label={`Remove photo ${index + 1}`}
                          title="Remove photo"
                          className="w-9 h-10 flex items-center justify-center rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </div>
        )}

        {/* ---------------- STEP 3: Details & Price ---------------- */}
        {currentStep === 3 && (
          <div className="space-y-6">
            {/* Price */}
            <div>
              <label htmlFor="wizard-asking-price" className="block mb-1 text-sm font-semibold text-slate-900">
                Asking price ($ CAD)
              </label>
              <input
                id="wizard-asking-price"
                inputMode="numeric"
                autoComplete="off"
                placeholder="e.g. 650,000"
                value={price ? price.toLocaleString('en-CA') : ''}
                onChange={(e) => setPrice(Number(e.target.value.replace(/\..*$/, '').replace(/\D/g, '').slice(0, 9)))}
                className="w-full px-4 py-3 tabular-nums bg-slate-50 border border-slate-300 rounded-xl text-base font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white min-h-[44px]"
              />
              {editListing && ['live', 'paused'].includes(editListing.status) && isAlertableDrop(editListing.price, price) ? (
                <div className="mt-2 rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-[13px] text-emerald-950">
                  <strong>
                    That’s {formatCAD(editListing.price - price)} less ({(((editListing.price - price) / editListing.price) * 100).toFixed(1)}%).
                  </strong>{' '}
                  {editListing.savesCount > 0
                    ? `${editListing.savesCount} ${editListing.savesCount === 1 ? 'buyer saved' : 'buyers saved'} your home. We’ll email them the new price, and it shows “Price reduced” in search for 14 days.`
                    : 'It shows “Price reduced” in search for 14 days, and anyone who saves your home is told about future drops.'}
                </div>
              ) : (
                <span className="text-[13px] text-slate-500 mt-1 block">
                  Not sure yet? Read{' '}
                  <a href="/guides/how-to-research-your-asking-price" target="_blank" rel="noopener noreferrer" className="font-semibold text-emerald-800 underline underline-offset-2">
                    how to research your asking price
                  </a>
                  . You can change it any time.
                </span>
              )}
            </div>

            {/* Beds and Baths */}
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label htmlFor="wizard-bedrooms" className="block text-[13px] font-semibold text-slate-700 mb-1">Bedrooms</label>
                <input
                  id="wizard-bedrooms"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  max="12"
                  value={bedrooms}
                  onChange={(e) => setBedrooms(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="wizard-bathrooms" className="block text-[13px] font-semibold text-slate-700 mb-1">Bathrooms</label>
                <input
                  id="wizard-bathrooms"
                  type="number"
                  inputMode="decimal"
                  step="0.5"
                  min="1"
                  max="10"
                  value={bathrooms}
                  onChange={(e) => setBathrooms(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>
            </div>

            {/* Size & Year */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="wizard-interior-sqft" className="block text-[13px] font-semibold text-slate-700 mb-1">Interior area (sq ft)</label>
                <input
                  id="wizard-interior-sqft"
                  type="number"
                  inputMode="numeric"
                  step="25"
                  placeholder="e.g. 2400"
                  value={sqft || ''}
                  onChange={(e) => setSqft(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="wizard-lot-size" className="block text-[13px] font-semibold text-slate-700 mb-1">
                  Lot size ({propertyType === 'Acreage / Farm' ? 'acres' : 'sq ft'})
                </label>
                <input
                  id="wizard-lot-size"
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step="any"
                  placeholder={propertyType === 'Acreage / Farm' ? 'e.g. 4.5' : 'e.g. 5000'}
                  value={
                    propertyType === 'Acreage / Farm'
                      ? (lotAcres ?? (lotSqft ? Math.round((lotSqft / SQFT_PER_ACRE) * 100) / 100 : ''))
                      : lotSqft || ''
                  }
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    if (propertyType === 'Acreage / Farm') {
                      setLotAcres(n || undefined);
                      setLotSqft(Math.round(n * SQFT_PER_ACRE));
                    } else {
                      setLotSqft(n);
                      setLotAcres(undefined);
                    }
                  }}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="wizard-year-built" className="block text-[13px] font-semibold text-slate-700 mb-1">Year built</label>
                <input
                  id="wizard-year-built"
                  type="number"
                  inputMode="numeric"
                  placeholder="e.g. 2018"
                  value={yearBuilt || ''}
                  onChange={(e) => setYearBuilt(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>
            </div>

            {/* Parking & Taxes */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="wizard-parking-spaces" className="block text-[13px] font-semibold text-slate-700 mb-1">Parking spaces</label>
                <input
                  id="wizard-parking-spaces"
                  type="number"
                  inputMode="numeric"
                  min="0"
                  value={parkingSpaces}
                  onChange={(e) => setParkingSpaces(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="wizard-annual-taxes" className="block text-[13px] font-semibold text-slate-700 mb-1">Annual taxes ($ CAD)</label>
                <input
                  id="wizard-annual-taxes"
                  type="number"
                  inputMode="numeric"
                  placeholder="e.g. 4800"
                  value={propertyTaxesAnnual || ''}
                  onChange={(e) => setPropertyTaxesAnnual(Number(e.target.value))}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              {(propertyType === 'Condo / Apartment' || propertyType === 'Townhouse') && (
                <div>
                  <label htmlFor="wizard-strata-fee" className="block text-[13px] font-semibold text-slate-700 mb-1">Strata or condo fee ($ a month)</label>
                  <input
                    id="wizard-strata-fee"
                    type="number"
                    placeholder="e.g. 350"
                    inputMode="numeric"
                    value={strataFee || ''}
                    onChange={(e) => setStrataFee(Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---------------- STEP 4: Description with Guided Prompts ---------------- */}
        {currentStep === 4 && (
          <div className="space-y-6">
            <div>
              <label htmlFor="wizard-listing-headline" className="block text-sm font-semibold text-slate-900 mb-1">
                Listing headline
              </label>
              <input
                id="wizard-listing-headline"
                type="text"
                placeholder="e.g. Custom Craftsman Family Home with Sunny South-Facing Yard"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-semibold min-h-[44px]"
              />
              <span className="text-[13px] text-slate-500 mt-1 block">Keep it concise and highlight the biggest asset.</span>
            </div>

            <div>
              <label htmlFor="wizard-full-description" className="block text-sm font-semibold text-slate-900 mb-1">
                Full description
              </label>
              <p id="wizard-description-tip" className="text-[13px] text-slate-500 mb-2">
                Leave a blank line between paragraphs. Start a line with a dash (-) to make a bulleted list, for example for room sizes.
              </p>
              <textarea
                id="wizard-full-description"
                rows={10}
                aria-describedby="wizard-description-tip"
                placeholder={'Describe your home, living spaces, sunlight, outdoor living, and why you loved living here.\n\nMain floor:\n- Living room: 16 × 14 ft\n- Kitchen: 12 × 11 ft'}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm leading-relaxed resize-y min-h-[220px]"
              />
              {/\n|^\s*[-*•]\s/m.test(description) && (
                <details className="mt-2 text-sm">
                  <summary className="cursor-pointer text-emerald-700 font-semibold">Preview how buyers will see it</summary>
                  <div className="mt-2 p-4 bg-white border border-slate-200 rounded-xl">
                    <FormattedText text={description} className="text-[15px] text-slate-800 leading-relaxed break-words" />
                  </div>
                </details>
              )}
            </div>

            {/* The owner's own voice: optional, and only once the database has the fields */}
            {db.ownerIntroReady() && (
              <fieldset className="rounded-xl bg-fern p-4 sm:p-5 space-y-4">
                <legend className="sr-only">About you, optional</legend>
                <p className="text-[15px] leading-relaxed text-slate-900">
                  <b className="font-semibold">Let buyers know who they’re writing to.</b> Both are optional. Everyone can see them on your listing.
                </p>
                <div>
                  <label htmlFor="wizard-owner-first-name" className="block text-[14px] font-semibold text-slate-900 mb-1">Your first name</label>
                  <input
                    id="wizard-owner-first-name"
                    type="text"
                    maxLength={30}
                    autoComplete="given-name"
                    placeholder="e.g. Dana"
                    value={ownerFirstName}
                    onChange={(e) => setOwnerFirstName(e.target.value)}
                    className="w-full sm:w-64 px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm min-h-[44px]"
                  />
                </div>
                <div>
                  <label htmlFor="wizard-owner-loves" className="block text-[14px] font-semibold text-slate-900 mb-1">What do you love about your home?</label>
                  <textarea
                    id="wizard-owner-loves"
                    rows={2}
                    maxLength={160}
                    placeholder="e.g. The kitchen gets sun all morning, and the school is a five minute walk."
                    value={ownerLoves}
                    onChange={(e) => setOwnerLoves(e.target.value.replace(/\n/g, ' '))}
                    className="w-full px-3.5 py-2.5 bg-white border border-slate-300 rounded-xl text-sm leading-relaxed resize-none"
                  />
                  <span className="block text-right text-[13px] text-slate-600 tabular-nums">{ownerLoves.length} of 160</span>
                </div>
              </fieldset>
            )}

            {/* Prompt helpers */}
            <div className="space-y-4 pt-2 border-t border-slate-100">
              <div>
                <label htmlFor="wizard-recent-upgrades" className="block text-[13px] font-semibold text-slate-700 mb-1">
                  Recent upgrades (comma separated)
                </label>
                <input
                  id="wizard-recent-upgrades"
                  type="text"
                  placeholder="e.g. Heat pump with A/C (2023), EV charger, Roof replaced 2021"
                  value={upgradesInput}
                  onChange={(e) => setUpgradesInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="wizard-inclusions" className="block text-[13px] font-semibold text-slate-700 mb-1">
                  Inclusions (what stays with the home?)
                </label>
                <input
                  id="wizard-inclusions"
                  type="text"
                  placeholder="e.g. Bosch appliances, washer & dryer, garden shed, custom blinds"
                  value={inclusionsInput}
                  onChange={(e) => setInclusionsInput(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="wizard-neighborhood-highlights" className="block text-[13px] font-semibold text-slate-700 mb-1">
                  Neighbourhood and school notes
                </label>
                <input
                  id="wizard-neighborhood-highlights"
                  type="text"
                  placeholder="e.g. 5 min walk to Yorkson Middle School, 4 min to Carvolth Express Bus"
                  value={neighborhoodHighlights}
                  onChange={(e) => setNeighborhoodHighlights(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>
            </div>
          </div>
        )}

        {/* ---------------- STEP 5: Address and buyers' agents ---------------- */}
        {currentStep === 5 && (
          <div className="space-y-6">
            {/* Street Address */}
            <div>
              <label htmlFor="wizard-street-address" className="block text-sm font-semibold text-slate-900 mb-1">
                Street address
              </label>
              <input
                id="wizard-street-address"
                type="text"
                placeholder="e.g. 20876 77A Avenue"
                autoComplete="address-line1"
                value={streetAddress}
                onChange={(e) => setStreetAddress(e.target.value)}
                className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm focus:outline-none focus:ring-2 focus:ring-emerald-700 focus:bg-white min-h-[44px]"
              />
              <span className="text-[13px] text-slate-500 mt-1 block">
                Private until you confirm a viewing, unless you choose to show it below. Until then, buyers see your neighbourhood and an approximate map area.
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="wizard-unit-number" className="block text-[13px] font-semibold text-slate-700 mb-1">Unit / suite # (optional)</label>
                <input
                  id="wizard-unit-number"
                  type="text"
                  placeholder="e.g. 104"
                  value={unitNumber}
                  onChange={(e) => setUnitNumber(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="wizard-postal-code" className="block text-[13px] font-semibold text-slate-700 mb-1">Postal code</label>
                <input
                  id="wizard-postal-code"
                  type="text"
                  placeholder="e.g. V2Y 3K9"
                  autoComplete="postal-code"
                  value={postalCode}
                  onChange={(e) => setPostalCode(e.target.value.toUpperCase())}
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm min-h-[44px]"
                />
              </div>
            </div>

            {/* Show the exact address to everyone (off by default) */}
            <div className="rounded-xl border border-slate-200 p-4 space-y-2">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showAddress}
                  onChange={(e) => setShowAddress(e.target.checked)}
                  className="mt-1 w-5 h-5 accent-emerald-700 shrink-0"
                />
                <span>
                  <span className="block text-sm font-semibold text-slate-900">Show my exact address on the listing</span>
                  <span className="block text-[13px] text-slate-600 leading-relaxed mt-0.5">
                    Anyone can then see your street address and where your home is on the map, and can drive by before booking a viewing. Leave
                    it off to show only your neighbourhood and an approximate area. You can change this any time by editing your listing.
                  </span>
                </span>
              </label>
            </div>


            {/* Agents welcome */}
            <div className="space-y-4">
              <div className="flex items-start justify-between gap-4 p-4 bg-slate-50 rounded-xl border border-slate-200">
                <label htmlFor="wizard-agents-welcome" className="cursor-pointer">
                  <div className="text-sm font-bold text-slate-900">Agents welcome: pay a buyer's agent commission?</div>
                  <div className="text-[13px] text-slate-600 mt-0.5 leading-relaxed">
                    Many buyers work with a real estate agent. Tick this to show agents that you'll pay their commission if their client buys
                    your home. Your listing gets an "Agents welcome" badge, and agents can find it with a filter.
                  </div>
                </label>
                <input
                  id="wizard-agents-welcome"
                  type="checkbox"
                  checked={agentsWelcome}
                  onChange={(e) => setAgentsWelcome(e.target.checked)}
                  className="w-5 h-5 accent-emerald-700 rounded cursor-pointer mt-1 shrink-0"
                />
              </div>

              {agentsWelcome && (
                <div className="space-y-4 bg-slate-50 p-5 rounded-2xl border border-slate-200">
                  <fieldset className="space-y-2">
                    <legend className="text-[13px] font-semibold text-slate-700 mb-1">Commission you would pay the buyer's agent's brokerage</legend>
                    {([
                      ['percent', 'A percentage of the sale price'],
                      ['fixed', 'A fixed amount'],
                      ['negotiable', 'To be negotiated with the agent'],
                    ] as [AgentCommissionType, string][]).map(([value, label]) => (
                      <label key={value} className="flex items-center gap-2 text-sm text-slate-800 cursor-pointer">
                        <input
                          type="radio"
                          name="agent-commission-type"
                          value={value}
                          checked={agentCommissionType === value}
                          onChange={() => setAgentCommissionType(value)}
                          className="accent-emerald-700"
                        />
                        {label}
                      </label>
                    ))}
                  </fieldset>

                  {agentCommissionType !== 'negotiable' && (
                    <label className="block">
                      <span className="block text-[13px] font-semibold text-slate-700 mb-1">
                        {agentCommissionType === 'percent' ? 'Percentage of the sale price (%)' : 'Amount ($ CAD)'}
                      </span>
                      <input
                        type="number"
                        inputMode="decimal"
                        min={agentCommissionType === 'percent' ? AGENT_PERCENT_RANGE.min : AGENT_FIXED_RANGE.min}
                        max={agentCommissionType === 'percent' ? AGENT_PERCENT_RANGE.max : AGENT_FIXED_RANGE.max}
                        step={agentCommissionType === 'percent' ? 0.25 : 500}
                        value={agentCommissionValue}
                        onChange={(e) => setAgentCommissionValue(e.target.value === '' ? '' : Number(e.target.value))}
                        className="w-full sm:w-56 px-4 py-2.5 bg-white border border-slate-300 rounded-xl text-sm"
                      />
                      {agentCommissionType === 'percent' && Number(agentCommissionValue) > 0 && (
                        <span className="block text-[13px] text-slate-500 mt-1">
                          About {formatCAD((price * Number(agentCommissionValue)) / 100)} on your asking price, plus GST/HST if it applies.
                        </span>
                      )}
                    </label>
                  )}

                  <div className="p-3 bg-white rounded-xl border border-slate-200 text-[13px] text-slate-600 leading-relaxed space-y-1">
                    <div className="font-semibold text-slate-800">Good to know:</div>
                    <p>{AGENT_OFFER_NOTICE}</p>
                    <p>
                      The amount is your choice and is negotiable; there is no standard rate. Paying a buyer's agent reduces what you keep, and
                      you can still sell to buyers who don't have an agent. Before you sign anything with a brokerage, have your lawyer or notary
                      look at it.
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

        {/* ---------------- STEP 6: Review & Submit ---------------- */}
        {currentStep === 6 && (
          <div className="space-y-6">
            <div className="bg-slate-50 rounded-2xl p-5 border border-slate-200 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                <div>
                  <h3 className="font-bold text-slate-900 text-base">{headline}</h3>
                  <div className="text-[13px] text-slate-500">{streetAddress}, {city}, {province}</div>
                </div>
                <div className="text-right">
                  <div className="text-xl font-extrabold text-slate-900 tabular-nums">{formatCAD(price)}</div>
                  <div className="text-[13px] text-slate-500">{propertyType}</div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[13px]">
                <div className="bg-white p-2.5 rounded-lg border border-slate-200/60">
                  <span className="text-slate-500">Bedrooms:</span> <strong className="text-slate-900">{bedrooms}</strong>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200/60">
                  <span className="text-slate-500">Bathrooms:</span> <strong className="text-slate-900">{bathrooms}</strong>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200/60">
                  <span className="text-slate-500">Area:</span> <strong className="text-slate-900">{sqft.toLocaleString('en-CA')} sq ft</strong>
                </div>
                <div className="bg-white p-2.5 rounded-lg border border-slate-200/60">
                  <span className="text-slate-500">Photos:</span> <strong className="text-slate-900">{photos.length}</strong>
                </div>
              </div>

              {agentsWelcome && (
                <div className="bg-white p-3 rounded-xl text-[13px] text-slate-800 border border-slate-200 flex items-center justify-between gap-3">
                  <span>Agents welcome. Buyer's agent commission:</span>
                  <span className="font-bold text-slate-900 text-right">{describeAgentCommission({ agentsWelcome, agentCommissionType, agentCommissionValue: Number(agentCommissionValue) || undefined })}</span>
                </div>
              )}
            </div>

            {/* Listing coach: tips before submitting (never about price) */}
            {coachTips.length > 0 ? (
              <div className="rounded-xl border border-amber-200 bg-amber-50/60 p-5 space-y-3">
                <div>
                  <div className="font-bold text-slate-900 text-sm">Tips to get more viewing requests</div>
                  <p className="text-[13px] text-slate-600 mt-0.5">Optional. You can submit now and improve your listing any time with Edit.</p>
                </div>
                <ul className="space-y-2">
                  {coachTips.map((tip) => (
                    <li key={tip.id} className="flex items-start gap-3 text-[13px] text-slate-800 leading-relaxed">
                      <span
                        className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[13px] font-bold  ${
                          tip.level === 'important' ? 'bg-amber-200 text-amber-950' : 'bg-white text-slate-600 border border-slate-200'
                        }`}
                      >
                        {tip.level === 'important' ? 'Buyers ask' : 'Tip'}
                      </span>
                      <span className="flex-1">{tip.text}</span>
                      <button
                        type="button"
                        onClick={() => setCurrentStep(tip.step)}
                        className="shrink-0 font-semibold text-emerald-800 underline underline-offset-2 hover:text-slate-900 cursor-pointer min-h-[32px]"
                      >
                        Fix
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-[13px] text-emerald-950 font-semibold">
                Your listing looks complete. Nice work.
              </div>
            )}

            {editListing?.pendingEdit?.status === 'rejected' && (
              <div className="bg-rose-50 p-4 rounded-xl border border-rose-200 text-[13px] text-rose-900 leading-relaxed">
                <strong>Our note on your changes:</strong> {editListing.pendingEdit.reviewNotes || 'Please review your changes and save them again.'}
              </div>
            )}

            {editListing && ['live', 'paused'].includes(editListing.status) && !editListing.adminHold && !adminEditing && (
              <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 text-[13px] text-amber-950 leading-relaxed">
                <strong>Editing an approved listing.</strong> Changes to the headline, description, photos or address get a quick review (usually within 1 business day). Your listing stays live as it is meanwhile, and the new version replaces it once approved. Changes to the price and home details (rooms, size, fees) go live right away.
              </div>
            )}

            {/* See it the way buyers will */}
            <button
              type="button"
              onClick={openPreview}
              className="w-full flex items-center justify-center gap-2 px-5 py-3.5 bg-white border-[1.5px] border-slate-900 hover:bg-slate-50 text-slate-900 font-semibold text-sm rounded-xl min-h-[48px] cursor-pointer"
            >
              <Eye className="w-4 h-4" />
              Preview your listing as buyers will see it
            </button>

            {isGuest && (
              <div className="rounded-xl border-2 border-emerald-700 bg-emerald-50 p-5 space-y-3">
                <div className="font-bold text-slate-900 text-base">Last step: create your free account</div>
                <ul className="text-sm text-slate-700 space-y-1.5 list-disc pl-5">
                  <li>Your listing and photos are saved on this device, so nothing is lost.</li>
                  <li>We’ll email you a code. Enter it here, then submit. You don’t need to leave this page.</li>
                  <li>
                    After a quick review (usually within a day), you activate your listing on the {LISTING_FEE_LABEL}/month plan. No commission,
                    cancel any time.
                  </li>
                </ul>
                <div className="flex flex-wrap gap-3 pt-1">
                  <button
                    type="button"
                    onClick={askToSignUp}
                    className="px-6 py-3 bg-emerald-700 hover:bg-emerald-800 text-white font-semibold text-sm rounded-xl min-h-[48px] cursor-pointer"
                  >
                    Create free account
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAuth?.('signin', { title: 'Sign in to submit your listing' })}
                    className="px-5 py-3 text-sm font-semibold text-slate-800 underline underline-offset-2 min-h-[48px] cursor-pointer"
                  >
                    I already have an account
                  </button>
                </div>
              </div>
            )}

            {/* Admin: optional note to the owner instead of the owner's declaration */}
            {adminEditing && (
              <div className="bg-amber-50 p-5 rounded-xl border border-amber-200 text-[13px] text-amber-950 space-y-2 leading-relaxed">
                <label htmlFor="wizard-admin-note" className="block font-bold text-slate-900">
                  Note to {editListing!.sellerName} (optional)
                </label>
                <p>Sent as a message from {ADMIN_DISPLAY_NAME} when you save, so they know what you changed.</p>
                <textarea
                  id="wizard-admin-note"
                  rows={3}
                  maxLength={2000}
                  value={adminNote}
                  onChange={(e) => setAdminNote(e.target.value)}
                  placeholder="e.g. Hi, I fixed the photo order and the postal code as you asked."
                  className="w-full px-3 py-2 bg-white border border-amber-300 rounded-lg text-sm"
                />
              </div>
            )}

            {/* Legal Confirmation & Mandatory Terms Acceptance */}
            {!adminEditing && (
            <div className="bg-slate-50 p-5 rounded-xl border border-slate-200 text-[13px] text-slate-700 space-y-3 leading-relaxed">
              <div className="font-bold text-slate-900 flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                <span>Your declaration</span>
              </div>
              <p className="text-slate-600">
                You confirm that you are the owner of this property or are legally authorized by the owner to advertise it for sale, that all information and photos are accurate, and that you are solely responsible for this listing. OwnersMarket does not verify property ownership, is an advertising marketplace only, and is not a licensed real estate brokerage.
              </p>

              {/* Mandatory Acceptance Checkbox */}
              <label className="flex items-start gap-3 p-3 bg-white rounded-xl border border-slate-300 cursor-pointer hover:border-emerald-700 transition-colors">
                <input
                  type="checkbox"
                  required
                  checked={termsAccepted}
                  onChange={(e) => {
                    setTermsAccepted(e.target.checked);
                    if (e.target.checked) setValidationError(null);
                  }}
                  className="w-5 h-5 accent-emerald-700 rounded cursor-pointer mt-0.5 shrink-0"
                />
                <div className="text-[13px] text-slate-800 leading-normal">
                  <span className="font-semibold text-slate-900">I have read and agree to the </span>
                  <a href="/terms" target="_blank" rel="noopener noreferrer" className="text-emerald-800 font-bold underline">Terms of use</a>
                  <span className="font-semibold text-slate-900"> and </span>
                  <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-emerald-800 font-bold underline">Privacy policy</a>.
                  <span className="text-[13px] text-slate-500 block mt-0.5">
                    We record the date and version you accepted ({TERMS_VERSION}).
                  </span>
                </div>
              </label>

            </div>
            )}
          </div>
        )}

        {/* ---------------- Navigation Buttons (Always visible, 44px+ min touch hitbox) ---------------- */}
        <div className="pt-6 border-t border-slate-100 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={handleBack}
            className="px-5 py-3 text-sm font-semibold text-slate-600 hover:text-slate-900 rounded-xl transition-colors min-h-[44px] flex items-center gap-1.5 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>{currentStep === 1 ? 'Cancel' : 'Back'}</span>
          </button>

          {currentStep < 6 ? (
            <button
              type="button"
              onClick={handleNext}
              disabled={locating}
              className="disabled:opacity-60 px-7 py-3 bg-emerald-700 hover:bg-emerald-800 active:scale-[0.98] text-white font-semibold text-sm rounded-xl transition-all shadow-sm min-h-[44px] flex items-center gap-2 cursor-pointer"
            >
              <span>{locating ? 'Locating your home…' : 'Continue'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={handleFinalSubmit}
              disabled={submitting}
              className="disabled:opacity-60 px-8 py-3.5 bg-emerald-700 hover:bg-emerald-800 active:scale-[0.98] text-white font-bold text-sm rounded-xl transition-all shadow-md min-h-[48px] flex items-center gap-2 cursor-pointer"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>{submitting ? 'Uploading… please keep this page open' : isGuest ? 'Create account to submit' : (editListing && ['live', 'paused'].includes(editListing.status)) || adminEditing ? 'Save changes' : 'Submit listing for review'}</span>
            </button>
          )}
        </div>
      </div>

      {previewOpen && (
        <div
          className="fixed inset-0 z-[70] bg-white overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-label="Preview of your listing"
          onKeyDown={(e) => e.key === 'Escape' && setPreviewOpen(false)}
        >
          <ListingDetailPage
            listing={buildPreviewListing()}
            activeUser={activeUser}
            isFavorited={false}
            onToggleFavorite={() => {}}
            onBack={() => setPreviewOpen(false)}
            previewMode
          />
        </div>
      )}
    </div>
  );
};
