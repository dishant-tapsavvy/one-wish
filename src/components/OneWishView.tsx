import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  Edit3,
  Globe,
  HeartHandshake,
  LocateFixed,
  Lock,
  MapPin,
  RefreshCw,
  Shield,
  Sparkles,
  CalendarDays,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { authFetch } from '../lib/firebase.ts';
import { getLocalNewYear2027Timestamp } from '../lib/event-time.ts';
import { computeSphericalMidpoint } from '../lib/world-geography.ts';
import {
  PAYMENTS_TEMPORARILY_DISABLED,
  blurCoordinates,
  claimDualStarLink,
  createDualStarLink,
  fetchDualStarWish,
  normalizeReferralCodeDisplay,
  recordFailedPaymentAttempt,
  recordFreeWishReferral,
  registerVerifiedParticipant,
  submitOrUpdateWish,
  scheduleWishReminder,
  updateWishPublicVisibility,
  validateReferralCode,
  wishCodeToLookupId,
} from '../lib/onewish-service.ts';
import {
  formatCountryPrice,
  formatCountryPriceShort,
  LANGUAGE_OPTIONS,
  WISH_CATEGORIES,
  type CountryConfig,
  type DraftWish,
  type DualArc,
  type DualStarLink,
  type EarthMarker,
  type GlobalSettings,
  type GlobalStats,
  type NavTab,
  type Participant,
  type PaymentGatewayStatus,
  type SupportedLang,
  type UserProfile,
  type ViralSpotContext,
  type Wish,
  type WishCategory,
} from '../types/onewish.ts';
import type { TranslationBundle } from '../i18n/translations.ts';
import EarthGlobe from './EarthGlobe.tsx';
import ShareCard916 from './ShareCard916.tsx';

interface PendingDualStarDraft {
  publicNames: boolean;
  shareWishWithRecipient: boolean;
  senderLabel?: string;
  senderCity: string;
  senderCountryCode: string;
  senderLat: number;
  senderLng: number;
  recipientLabel: string;
  recipientCity: string;
  recipientCountryCode: string;
  recipientLat: number;
  recipientLng: number;
  note: string;
}

interface DualRecipientDraft {
  recipientLabel: string;
  recipientCity: string;
  recipientCountryCode: string;
  note: string;
}

interface PendingDualStarClaim {
  linkId: string;
  recipientLat: number;
  recipientLng: number;
  recipientCity: string;
  recipientCountryCode: string;
  recipientLabel?: string;
  recipientNameConsent: boolean;
}

interface PendingUnifiedCheckout {
  countryCode: string;
  referredByCode?: string;
  locationConsent: boolean;
  nameOnGlobeConsent: boolean;
  publicDotName?: string;
  rawLat: number;
  rawLng: number;
  dualDrafts?: PendingDualStarDraft[];
  // Retained for checkout drafts created by older app versions.
  dualDraft?: PendingDualStarDraft;
  dualClaim?: PendingDualStarClaim;
}

const PENDING_UNIFIED_CHECKOUT_KEY = 'onewish_pending_unified_checkout';

interface OneWishViewProps {
  user: User | null;
  userProfile?: UserProfile | null;
  participant: Participant | null;
  myWish: Wish | null;
  draftWish: DraftWish | null;
  wishCode?: string;
  shareCount?: number;
  stats: GlobalStats;
  markers: EarthMarker[];
  dualLinks: DualStarLink[];
  viralSpot: ViralSpotContext | null;
  onDualLinkClaimed: (link: DualStarLink) => void;
  liveCurrentCoords: { lat: number; lng: number } | null;
  liveCurrentCity: string;
  locatingLiveDot: boolean;
  onCaptureLiveDot: (
    onDone?: (coords: { lat: number; lng: number; usedGps: boolean; city: string }) => void,
  ) => void;
  invitesJoined: number;
  freeReferralCode?: string;
  sharedOnce: boolean;
  onRecordShare: () => void;
  onSaveDraftWish: (draft: DraftWish) => void;
  onDualLinkCreated: (link: DualStarLink) => void;
  settings: GlobalSettings;
  countryCatalog: CountryConfig[];
  selectedCountry: CountryConfig;
  onChangeCountry: (c: CountryConfig) => void;
  gatewayStatus: PaymentGatewayStatus;
  language: SupportedLang;
  celebrationActive: boolean;
  serverNowMs?: number;
  onSignIn: () => void;
  onParticipantUpdated: (p: Participant) => void;
  onWishUpdated: (w: Wish, isNew: boolean) => void;
  onNavigate: (tab: NavTab) => void;
  onOpenRefundPolicy: () => void;
  t: TranslationBundle;
}

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

export default function OneWishView({
  user,
  userProfile,
  participant,
  myWish,
  draftWish,
  wishCode,
  shareCount = 0,
  stats,
  markers,
  dualLinks,
  viralSpot,
  onDualLinkClaimed,
  liveCurrentCoords,
  liveCurrentCity,
  locatingLiveDot,
  onCaptureLiveDot,
  invitesJoined,
  freeReferralCode,
  sharedOnce,
  onRecordShare,
  onSaveDraftWish,
  onDualLinkCreated,
  settings,
  countryCatalog,
  selectedCountry,
  onChangeCountry,
  gatewayStatus,
  language,
  celebrationActive,
  serverNowMs = Date.now(),
  onSignIn,
  onParticipantUpdated,
  onWishUpdated,
  onNavigate,
  onOpenRefundPolicy,
  t,
}: OneWishViewProps) {
  const [referralInput, setReferralInput] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get('ref') || viralSpot?.refCode || '';
    return raw ? normalizeReferralCodeDisplay(raw) : '';
  });
  const [referralFeedback, setReferralFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [countryConfirmed, setCountryConfirmed] = useState(true);
  const [locationConsent, setLocationConsent] = useState(true);

  const [paymentBusy, setPaymentBusy] = useState(false);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [paymentSuccessInfo, setPaymentSuccessInfo] = useState<string | null>(null);

  // Frictionless Wish + Optional New Year Wish + City Pin Form State
  const [wishText, setWishText] = useState(myWish?.text || draftWish?.text || '');
  const [includeNewYearWish, setIncludeNewYearWish] = useState<boolean>(
    Boolean(myWish?.newYearWishText || draftWish?.newYearWishText),
  );
  const [newYearWishText, setNewYearWishText] = useState<string>(
    myWish?.newYearWishText || draftWish?.newYearWishText || '',
  );
  const [wishCategory, setWishCategory] = useState<WishCategory>(
    myWish?.category || draftWish?.category || 'Peace',
  );
  const [wishLang, setWishLang] = useState<string>(myWish?.language || draftWish?.language || language);
  const [wishCity, setWishCity] = useState<string>(
    participant?.approxCity || draftWish?.city || '',
  );
  const [isPublic, setIsPublic] = useState<boolean>(
    myWish ? myWish.isPublic : draftWish ? draftWish.isPublic : true,
  );
  const [countryConsent, setCountryConsent] = useState<boolean>(
    myWish ? myWish.countryConsent : true,
  );
  const [wishLocationSharing, setWishLocationSharing] = useState<boolean>(
    myWish ? myWish.locationSharingEnabled : true,
  );
  const [revealOnCard, setRevealOnCard] = useState<boolean>(
    draftWish ? draftWish.revealOnShareCard : false,
  );
  const [allowNameOnGlobe, setAllowNameOnGlobe] = useState<boolean>(
    Boolean(participant?.nameOnGlobeConsent ?? draftWish?.allowNameOnGlobe),
  );
  const [namePermissionPromptOpen, setNamePermissionPromptOpen] = useState(false);
  const [publicDotName, setPublicDotName] = useState<string>(
    participant?.publicDotName || draftWish?.publicDotName || '',
  );
  const [wishSubmitting, setWishSubmitting] = useState(false);
  const [wishError, setWishError] = useState<string | null>(null);
  const [isEditingWish, setIsEditingWish] = useState(!myWish && !draftWish);
  const [localLaunchCount, setLocalLaunchCount] = useState(0);
  const [showParticleCelebration, setShowParticleCelebration] = useState(false);

  // Optional Jan 1 reminder email (only asked AFTER writing wish, zero forced login)
  const [reminderEmail, setReminderEmail] = useState<string>(
    draftWish?.reminderEmail || user?.email || '',
  );
  const [reminderSaved, setReminderSaved] = useState(false);
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderError, setReminderError] = useState<string | null>(null);

  // Unified Global Plan & Dual Star state
  const [wantDualStar, setWantDualStar] = useState(
    () => window.location.hash === '#dual-star-section',
  );
  const [allowDualSenderName, setAllowDualSenderName] = useState<boolean>(
    Boolean(participant?.nameOnGlobeConsent ?? draftWish?.allowNameOnGlobe),
  );
  const [dualSenderName, setDualSenderName] = useState<string>(
    participant?.publicDotName || draftWish?.publicDotName || '',
  );
  const [dualRecipients, setDualRecipients] = useState<DualRecipientDraft[]>(() => {
    const country = countryCatalog.find((c) => c.code !== selectedCountry.code) || selectedCountry;
    return [{
      recipientLabel: '',
      recipientCountryCode: country.code,
      recipientCity: '',
      note: '',
    }];
  });
  const [dualBusy, setDualBusy] = useState(false);
  const [dualError, setDualError] = useState<string | null>(null);
  const [copiedDualLinkId, setCopiedDualLinkId] = useState<string | null>(null);
  const [claimedBanner, setClaimedBanner] = useState<string | null>(null);
  const [liveCoords, setLiveCoords] = useState<{ lat: number; lng: number } | null>(() => {
    if (participant?.approxLat !== undefined && participant?.approxLng !== undefined) {
      return { lat: participant.approxLat, lng: participant.approxLng };
    }
    if (draftWish) {
      return { lat: draftWish.approxLat, lng: draftWish.approxLng };
    }
    if (liveCurrentCoords) {
      const blurred = blurCoordinates(liveCurrentCoords.lat, liveCurrentCoords.lng);
      return { lat: blurred.approxLat, lng: blurred.approxLng };
    }
    return null;
  });
  const [locatingGps, setLocatingGps] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<string | null>(null);
  const [dualFocusSpot, setDualFocusSpot] = useState<{ lat: number; lng: number } | null>(null);
  const [connectingIncomingDual, setConnectingIncomingDual] = useState(false);
  const [incomingAllowName, setIncomingAllowName] = useState(false);
  const [incomingMyName, setIncomingMyName] = useState('');
  const [allowDualWishReveal, setAllowDualWishReveal] = useState(false);
  const [linkedWishText, setLinkedWishText] = useState<string | null>(null);
  const [linkedWishError, setLinkedWishError] = useState<string | null>(null);
  const [loadingLinkedWish, setLoadingLinkedWish] = useState(false);

  useEffect(() => {
    if (
      liveCurrentCoords &&
      participant?.approxLat === undefined &&
      participant?.approxLng === undefined &&
      !draftWish
    ) {
      const blurred = blurCoordinates(liveCurrentCoords.lat, liveCurrentCoords.lng);
      setLiveCoords({ lat: blurred.approxLat, lng: blurred.approxLng });
    }
  }, [liveCurrentCoords, participant?.approxLat, participant?.approxLng, draftWish]);

  useEffect(() => {
    if (myWish) {
      setWishText(myWish.text);
      setIncludeNewYearWish(Boolean(myWish.newYearWishText));
      setNewYearWishText(myWish.newYearWishText || '');
      setWishCategory(myWish.category);
      setWishLang(myWish.language);
      setIsPublic(myWish.isPublic);
      setCountryConsent(myWish.countryConsent);
      setWishLocationSharing(myWish.locationSharingEnabled);
      setIsEditingWish(false);
    }
  }, [myWish]);

  useEffect(() => {
    if (user?.email && !reminderEmail) {
      setReminderEmail(user.email);
    }
  }, [user?.email, reminderEmail]);

  const sentDualLinks = useMemo(
    () => dualLinks.filter((link) => link.senderUid === user?.uid),
    [dualLinks, user?.uid],
  );
  const canRevealLinkedWish = Boolean(
    user &&
      viralSpot?.dualLink?.shareWishWithRecipient &&
      viralSpot.dualLink.claimedByUid === user.uid,
  );

  useEffect(() => {
    setLinkedWishText(null);
    setLinkedWishError(null);
  }, [viralSpot?.dualLink?.id]);

  const handleRevealLinkedWish = async () => {
    if (!viralSpot?.dualLink || !canRevealLinkedWish || loadingLinkedWish) return;
    setLoadingLinkedWish(true);
    setLinkedWishError(null);
    try {
      setLinkedWishText(await fetchDualStarWish(viralSpot.dualLink.id));
    } catch (error) {
      setLinkedWishError(error instanceof Error ? error.message : 'Could not load the shared wish.');
    } finally {
      setLoadingLinkedWish(false);
    }
  };

  const updateDualRecipient = (index: number, updates: Partial<DualRecipientDraft>) => {
    setDualRecipients((current) =>
      current.map((recipient, currentIndex) =>
        currentIndex === index ? { ...recipient, ...updates } : recipient,
      ),
    );
  };

  const addDualRecipient = () => {
    const country = countryCatalog.find((c) => c.code !== selectedCountry.code) || selectedCountry;
    setDualRecipients((current) => [
      ...current,
      {
        recipientLabel: '',
        recipientCountryCode: country.code,
        recipientCity: '',
        note: '',
      },
    ]);
  };

  const resetDualRecipients = () => {
    const country = countryCatalog.find((c) => c.code !== selectedCountry.code) || selectedCountry;
    setDualRecipients([
      {
        recipientLabel: '',
        recipientCountryCode: country.code,
        recipientCity: '',
        note: '',
      },
    ]);
  };

  // Scroll smoothly to unified plan / Dual Star section when requested via #dual-star-section hash
  useEffect(() => {
    if (window.location.hash === '#dual-star-section') {
      setWantDualStar(true);
      window.setTimeout(() => {
        document.getElementById('dual-star-section')?.scrollIntoView({ behavior: 'smooth' });
        window.history.replaceState({}, '', window.location.pathname + window.location.search);
      }, 150);
    }
  }, []);

  const finalizeUnifiedActivation = async (args: {
    activeUser: User;
    provider: 'stripe' | 'razorpay' | 'admin_grant';
    transactionId: string;
    pending: PendingUnifiedCheckout;
  }) => {
    const { activeUser, provider, transactionId, pending } = args;
    const matchedCountry =
      countryCatalog.find((c) => c.code === pending.countryCode) || selectedCountry;
    let wishSaveFailed = false;

    let verifiedParticipant = participant;
    if (!verifiedParticipant || verifiedParticipant.paymentStatus !== 'paid') {
      verifiedParticipant = await registerVerifiedParticipant({
        uid: activeUser.uid,
        country: matchedCountry,
        provider,
        transactionId,
        referredByCode: pending.referredByCode || undefined,
        locationSharingEnabled: pending.locationConsent,
        nameOnGlobeConsent: pending.nameOnGlobeConsent,
        publicDotName: pending.publicDotName,
        rawLat: pending.rawLat,
        rawLng: pending.rawLng,
      });
      onParticipantUpdated(verifiedParticipant);
      setPaymentSuccessInfo(
        provider === 'admin_grant'
          ? `You’re connected! Your participant ID is ${verifiedParticipant.participantCode}.`
          : `Payment verified! Your participant ID is ${verifiedParticipant.participantCode}.`,
      );

      if (draftWish && !myWish && draftWish.text.trim().length >= 3) {
        try {
          const savedWish = await submitOrUpdateWish({
            uid: activeUser.uid,
            participant: verifiedParticipant,
            userProfile,
            country: matchedCountry,
            text: draftWish.text,
            newYearWishText: draftWish.newYearWishText,
            category: draftWish.category,
            language: draftWish.language,
            isPublic: draftWish.isPublic,
            countryConsent: true,
            locationSharingEnabled: settings.locationSharingEnabled ? pending.locationConsent : false,
            nameOnGlobeConsent: pending.nameOnGlobeConsent,
            publicDotName: pending.publicDotName,
            rawLat: draftWish.approxLat,
            rawLng: draftWish.approxLng,
            initialShareCount: shareCount,
          });
          onWishUpdated(savedWish.wish, savedWish.isNew);
        } catch (error) {
          console.error('Could not save the draft wish during connection activation:', error);
          wishSaveFailed = true;
        }
      }
    }

    if (pending.dualClaim) {
      const claimedLink = await claimDualStarLink(pending.dualClaim.linkId, activeUser.uid, {
        recipientLat: pending.dualClaim.recipientLat,
        recipientLng: pending.dualClaim.recipientLng,
        recipientCity: pending.dualClaim.recipientCity,
        recipientCountryCode: pending.dualClaim.recipientCountryCode,
        recipientNameConsent: pending.dualClaim.recipientNameConsent,
        ...(pending.dualClaim.recipientLabel
          ? { recipientLabel: pending.dualClaim.recipientLabel }
          : {}),
        recipientTransactionId: transactionId,
        recipientProvider: provider,
      });
      onDualLinkClaimed(claimedLink);
      setClaimedBanner(t.liveDotConnectedOnEarth);
      setDualFocusSpot(
        computeSphericalMidpoint(
          claimedLink.senderLat,
          claimedLink.senderLng,
          claimedLink.recipientLat,
          claimedLink.recipientLng,
        ),
      );
    }

    const dualDrafts = pending.dualDrafts || (pending.dualDraft ? [pending.dualDraft] : []);
    for (const draft of dualDrafts) {
      const link = await createDualStarLink({
        senderUid: activeUser.uid,
        publicNames: draft.publicNames,
        shareWishWithRecipient: draft.shareWishWithRecipient,
        ...(draft.senderLabel ? { senderLabel: draft.senderLabel } : {}),
        senderCity: draft.senderCity,
        senderCountryCode: draft.senderCountryCode,
        senderLat: draft.senderLat,
        senderLng: draft.senderLng,
        recipientLabel: draft.recipientLabel,
        recipientCity: draft.recipientCity,
        recipientCountryCode: draft.recipientCountryCode,
        recipientLat: draft.recipientLat,
        recipientLng: draft.recipientLng,
        note: draft.note,
        transactionId,
        provider,
      });
      onDualLinkCreated(link);
      setDualFocusSpot(
        computeSphericalMidpoint(
          link.senderLat,
          link.senderLng,
          link.recipientLat,
          link.recipientLng,
        ),
      );
    }
    if (dualDrafts.length > 0) resetDualRecipients();
    if (wishSaveFailed) {
      setPaymentSuccessInfo(
        'Your connection was created, but your wish could not be saved. Please try saving it again from the wish form.',
      );
    }
  };

  // Handle Stripe Checkout redirect return (?stripe_session_id=...)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const sessionId = params.get('stripe_session_id');
    const canceled = params.get('payment_canceled');
    if (canceled) {
      setPaymentError('Checkout was canceled. You can review your details and retry whenever you are ready.');
      const url = new URL(window.location.href);
      url.searchParams.delete('payment_canceled');
      window.history.replaceState({}, '', url.toString());
      return;
    }
    if (!sessionId || !user) return;
    const savedRaw = localStorage.getItem(PENDING_UNIFIED_CHECKOUT_KEY);
    if (!savedRaw && participant) return;

    let active = true;
    (async () => {
      setPaymentBusy(true);
      setDualBusy(true);
      setPaymentError(null);
      setDualError(null);
      try {
        const res = await authFetch('/api/payments/stripe/verify', {
          method: 'POST',
          body: JSON.stringify({ sessionId }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Could not verify Stripe payment.');
        }

        const matchedCountry =
          countryCatalog.find((c) => c.code === data.countryCode) || selectedCountry;
        const paidDotConsent = Boolean(
          (allowNameOnGlobe && publicDotName.trim()) ||
            (draftWish?.allowNameOnGlobe && draftWish?.publicDotName),
        );
        const paidDotName =
          (allowNameOnGlobe && publicDotName.trim().slice(0, 32)) || draftWish?.publicDotName;

        const rawStripeRef = data.referredByCode || referralInput.trim() || '';
        const pending: PendingUnifiedCheckout = savedRaw
          ? JSON.parse(savedRaw)
          : {
              countryCode: matchedCountry.code,
              referredByCode: rawStripeRef ? normalizeReferralCodeDisplay(rawStripeRef) : undefined,
              locationConsent,
              nameOnGlobeConsent: paidDotConsent,
              publicDotName: paidDotName,
              rawLat: draftWish?.approxLat ?? matchedCountry.lat,
              rawLng: draftWish?.approxLng ?? matchedCountry.lng,
            };

        await finalizeUnifiedActivation({
          activeUser: user,
          provider: 'stripe',
          transactionId: data.transactionId,
          pending,
        });
        localStorage.removeItem(PENDING_UNIFIED_CHECKOUT_KEY);

        if (active) {
          const url = new URL(window.location.href);
          url.searchParams.delete('stripe_session_id');
          url.searchParams.delete('stripe_purpose');
          window.history.replaceState({}, '', url.toString());
        }
      } catch (err) {
        if (active) {
          const msg = err instanceof Error ? err.message : 'Stripe verification failed.';
          setPaymentError(msg);
          setDualError(msg);
        }
      } finally {
        if (active) {
          setPaymentBusy(false);
          setDualBusy(false);
        }
      }
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, participant]);

  const handleCheckReferral = async () => {
    if (!referralInput.trim()) {
      setReferralFeedback(null);
      return;
    }
    const cleanDisplay = normalizeReferralCodeDisplay(referralInput);
    setReferralInput(cleanDisplay);
    const res = await validateReferralCode(cleanDisplay, user?.uid);
    if (res.valid) {
      setReferralFeedback({ ok: true, msg: 'Referral code verified and will be linked on payment.' });
    } else {
      setReferralFeedback({ ok: false, msg: res.reason || 'Invalid referral code.' });
    }
  };

  const handleCaptureLiveLocation = (onDone?: (coords: { lat: number; lng: number }) => void) => {
    if (locatingGps || locatingLiveDot) return;
    setLocatingGps(true);
    setGpsStatus(null);

    onCaptureLiveDot(({ lat, lng, usedGps, city }) => {
      const blurred = blurCoordinates(lat, lng);
      const next = { lat: blurred.approxLat, lng: blurred.approxLng };
      setLiveCoords(next);
      setWishCity(city);
      if (draftWish) {
        onSaveDraftWish({
          ...draftWish,
          approxLat: next.lat,
          approxLng: next.lng,
        });
      }
      setGpsStatus(
        usedGps
          ? `${t.realDotLockedText}: ${lat.toFixed(2)}, ${lng.toFixed(2)}`
          : `${city}: ${next.lat.toFixed(2)}, ${next.lng.toFixed(2)}`,
      );
      setLocatingGps(false);
      if (onDone) onDone(next);
    });
  };

  // Step 1: Frictionless Wish + City Pin Submission (Works Immediately for Guests & Paid Users)
  const handleSaveWishAndDropPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = wishText.trim();
    if (clean.length < 3) {
      setWishError('Please write at least 3 characters for your wish.');
      return;
    }
    if (clean.length > settings.maxWishChars) {
      setWishError(`Your wish must be ${settings.maxWishChars} characters or fewer.`);
      return;
    }

    setWishError(null);
    setWishSubmitting(true);
    try {
      const blurred = liveCoords
        ? { approxLat: liveCoords.lat, approxLng: liveCoords.lng }
        : blurCoordinates(selectedCountry.lat, selectedCountry.lng);
      const assignedNumber =
        draftWish?.wishNumber || Math.max(1, (stats.wishesSubmitted || 0) + 1);
      const cleanCity = wishCity.trim().slice(0, 80);

      const cleanDotName =
        allowNameOnGlobe && publicDotName.trim()
          ? publicDotName.trim().slice(0, 32)
          : undefined;
      if (allowNameOnGlobe && !cleanDotName) {
        setWishError('Please enter the name you would like displayed near your dot, or switch it back to anonymous.');
        setWishSubmitting(false);
        return;
      }

      const cleanNewYear =
        includeNewYearWish && newYearWishText.trim()
          ? newYearWishText.trim().slice(0, 500)
          : undefined;

      const nextDraft: DraftWish = {
        text: clean,
        ...(cleanNewYear ? { newYearWishText: cleanNewYear } : {}),
        category: wishCategory,
        language: wishLang,
        city: cleanCity,
        countryCode: selectedCountry.code,
        countryName: selectedCountry.name,
        approxLat: blurred.approxLat,
        approxLng: blurred.approxLng,
        isPublic,
        revealOnShareCard: revealOnCard,
        allowNameOnGlobe: Boolean(cleanDotName),
        ...(cleanDotName ? { publicDotName: cleanDotName } : {}),
        wishNumber: assignedNumber,
        ...(reminderEmail.trim() ? { reminderEmail: reminderEmail.trim() } : {}),
        createdAt: draftWish?.createdAt || new Date().toISOString(),
      };
      onSaveDraftWish(nextDraft);

      // Record invite credit if user arrived via ?ref= and is signed in
      const rawRef = referralInput.trim() || viralSpot?.refCode || '';
      const effectiveRef = rawRef ? normalizeReferralCodeDisplay(rawRef) : '';
      if (user && effectiveRef) {
        void recordFreeWishReferral({
          referredByCode: effectiveRef,
          referredUid: user.uid,
          countryCode: selectedCountry.code,
        }).catch(() => {});
      }

      // Persist immediately to Firestore for ALL signed-in users (using their #countrySeq wishCode)
      if (user && !participant?.suspended) {
        const res = await submitOrUpdateWish({
          uid: user.uid,
          participant,
          userProfile,
          country: selectedCountry,
          text: clean,
          newYearWishText: cleanNewYear,
          category: wishCategory,
          language: wishLang,
          isPublic,
          countryConsent,
          locationSharingEnabled: settings.locationSharingEnabled ? wishLocationSharing : false,
          nameOnGlobeConsent: Boolean(cleanDotName),
          publicDotName: cleanDotName,
          rawLat: blurred.approxLat,
          rawLng: blurred.approxLng,
          initialShareCount: shareCount,
        });
        if (participant && participant.paymentStatus === 'paid') {
          onParticipantUpdated({
            ...participant,
            nameOnGlobeConsent: Boolean(cleanDotName),
            publicDotName: cleanDotName,
          });
        }
        onWishUpdated(res.wish, res.isNew);
      }

      setLocalLaunchCount((c) => c + 1);
      setIsEditingWish(false);
      setShowParticleCelebration(true);
      setTimeout(() => setShowParticleCelebration(false), 3200);
    } catch (err) {
      setWishError(err instanceof Error ? err.message : 'Could not save your wish. Please try again.');
    } finally {
      setWishSubmitting(false);
    }
  };

  const handleToggleReveal = (nextReveal: boolean) => {
    setRevealOnCard(nextReveal);
    if (draftWish) {
      onSaveDraftWish({
        ...draftWish,
        revealOnShareCard: nextReveal,
      });
    }
  };

  const handleToggleWorldVisibility = async () => {
    const nextPublic = !isPublic;
    setIsPublic(nextPublic);
    if (draftWish) {
      onSaveDraftWish({
        ...draftWish,
        isPublic: nextPublic,
      });
    }
    if (user && myWish) {
      await updateWishPublicVisibility({
        uid: user.uid,
        isPublic: nextPublic,
        countryConsent: myWish.countryConsent,
        countryCode: myWish.countryCode || selectedCountry.code,
        countryName: myWish.countryName || selectedCountry.name,
      }).catch(() => {});
      onWishUpdated(
        {
          ...myWish,
          isPublic: nextPublic,
          updatedAt: new Date().toISOString(),
        },
        false,
      );
    }
  };

  const handleSaveReminder = async () => {
    setReminderError(null);
    if (!user) {
      setReminderError('Sign in with a verified email address to schedule the reminder.');
      onSignIn();
      return;
    }
    if (!user.emailVerified || !user.email) {
      setReminderError('Verify your account email before scheduling the reminder.');
      return;
    }
    if (reminderEmail.trim().toLowerCase() !== user.email.toLowerCase()) {
      setReminderError('The reminder can only be sent to your verified account email.');
      return;
    }
    if (reminderBusy) return;
    setReminderBusy(true);
    try {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (!timeZone) throw new Error('Could not detect your local time zone.');
      await scheduleWishReminder(timeZone);
    } catch (error) {
      setReminderError(error instanceof Error ? error.message : 'Could not schedule your reminder.');
      setReminderBusy(false);
      return;
    }
    if (draftWish) {
      onSaveDraftWish({
        ...draftWish,
        reminderEmail: reminderEmail.trim(),
      });
    }
    setReminderSaved(true);
    setTimeout(() => setReminderSaved(false), 3000);
    setReminderBusy(false);
  };

  const loadRazorpayScript = (): Promise<boolean> =>
    new Promise((resolve) => {
      if (window.Razorpay) return resolve(true);
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });

  const buildPendingUnifiedPayload = (
    mode: 'plan' | 'incoming_claim',
  ): PendingUnifiedCheckout | null => {
    const originLat =
      liveCoords?.lat ?? participant?.approxLat ?? draftWish?.approxLat ?? selectedCountry.lat;
    const originLng =
      liveCoords?.lng ?? participant?.approxLng ?? draftWish?.approxLng ?? selectedCountry.lng;

    const wantIncomingName = Boolean(incomingAllowName && incomingMyName.trim());
    const wantPlanName = Boolean(
      (allowNameOnGlobe && publicDotName.trim()) ||
        (draftWish?.allowNameOnGlobe && draftWish?.publicDotName),
    );
    const resolvedDotName =
      (mode === 'incoming_claim' && wantIncomingName && incomingMyName.trim().slice(0, 32)) ||
      (allowNameOnGlobe && publicDotName.trim().slice(0, 32)) ||
      draftWish?.publicDotName ||
      undefined;

    let dualDrafts: PendingDualStarDraft[] | undefined;
    if (mode === 'plan' && wantDualStar) {
      if (dualRecipients.some((recipient) => !recipient.recipientLabel.trim())) {
        setPaymentError('Please enter a name or role for every Dual Star friend.');
        return null;
      }
      const cleanSenderLabel =
        allowDualSenderName && dualSenderName.trim()
          ? dualSenderName.trim().slice(0, 32)
          : resolvedDotName;
      dualDrafts = dualRecipients.map((recipient) => {
        const recipientCountry =
          countryCatalog.find((country) => country.code === recipient.recipientCountryCode) ||
          selectedCountry;
        const destCoords = blurCoordinates(recipientCountry.lat, recipientCountry.lng);
        return {
          publicNames: Boolean(allowDualSenderName && cleanSenderLabel),
          shareWishWithRecipient: allowDualWishReveal,
          ...(cleanSenderLabel ? { senderLabel: cleanSenderLabel } : {}),
          senderCity: liveCurrentCity || participant?.approxCity || draftWish?.city || wishCity.trim(),
          senderCountryCode: participant?.countryCode || selectedCountry.code,
          senderLat: originLat,
          senderLng: originLng,
          recipientLabel: recipient.recipientLabel.trim(),
          recipientCity: recipient.recipientCity.trim(),
          recipientCountryCode: recipientCountry.code,
          recipientLat: destCoords.approxLat,
          recipientLng: destCoords.approxLng,
          note: recipient.note.trim(),
        };
      });
    }

    let dualClaim: PendingDualStarClaim | undefined;
    if (mode === 'incoming_claim' && viralSpot?.dualLink) {
      dualClaim = {
        linkId: viralSpot.dualLink.id,
        recipientLat: originLat,
        recipientLng: originLng,
        recipientCity: liveCurrentCity || wishCity.trim(),
        recipientCountryCode: selectedCountry.code,
        recipientNameConsent: wantIncomingName || wantPlanName,
        ...(resolvedDotName ? { recipientLabel: resolvedDotName } : {}),
      };
    }

    const rawRefInput = referralInput.trim();
    return {
      countryCode: selectedCountry.code,
      referredByCode: rawRefInput ? normalizeReferralCodeDisplay(rawRefInput) : undefined,
      locationConsent,
      nameOnGlobeConsent: mode === 'incoming_claim' ? Boolean(wantIncomingName || wantPlanName) : wantPlanName,
      ...(resolvedDotName ? { publicDotName: resolvedDotName } : {}),
      rawLat: originLat,
      rawLng: originLng,
      ...(dualDrafts ? { dualDrafts } : {}),
      ...(dualClaim ? { dualClaim } : {}),
    };
  };

  const handleUnifiedStripeCheckout = async (mode: 'plan' | 'incoming_claim' = 'plan') => {
    if (!user) {
      onSignIn();
      return;
    }
    if (!countryConfirmed) {
      const msg = 'Please confirm your country and currency before proceeding.';
      if (mode === 'incoming_claim') setDualError(msg);
      else setPaymentError(msg);
      return;
    }
    const pending = buildPendingUnifiedPayload(mode);
    if (!pending) return;

    localStorage.setItem(PENDING_UNIFIED_CHECKOUT_KEY, JSON.stringify(pending));
    if (mode === 'incoming_claim') {
      setConnectingIncomingDual(true);
      setDualError(null);
    } else {
      setPaymentBusy(true);
      setPaymentError(null);
    }

    try {
      const res = await authFetch('/api/payments/stripe/create-session', {
        method: 'POST',
        body: JSON.stringify({
          countryCode: selectedCountry.code,
          currency: selectedCountry.currency,
          amount: selectedCountry.price,
          referredByCode: pending.referredByCode,
          returnUrl: window.location.origin,
          purpose: 'participation',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to initiate Stripe checkout.');
      }
      if (data.checkoutUrl) {
        window.location.assign(data.checkoutUrl);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Payment initialization failed.';
      if (mode === 'incoming_claim') {
        setDualError(msg);
        setConnectingIncomingDual(false);
      } else {
        setPaymentError(msg);
        setPaymentBusy(false);
      }
      await recordFailedPaymentAttempt({
        uid: user.uid,
        country: selectedCountry,
        provider: 'stripe',
        transactionId: `fail_stripe_${Date.now()}`,
        reason: msg,
      }).catch(() => {});
    }
  };

  const handleUnifiedRazorpayCheckout = async (mode: 'plan' | 'incoming_claim' = 'plan') => {
    if (!user) {
      onSignIn();
      return;
    }
    if (!countryConfirmed) {
      const msg = 'Please confirm your country and currency before proceeding.';
      if (mode === 'incoming_claim') setDualError(msg);
      else setPaymentError(msg);
      return;
    }
    const pending = buildPendingUnifiedPayload(mode);
    if (!pending) return;

    if (mode === 'incoming_claim') {
      setConnectingIncomingDual(true);
      setDualError(null);
    } else {
      setPaymentBusy(true);
      setPaymentError(null);
    }

    try {
      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        throw new Error('Could not load Razorpay checkout script.');
      }
      const res = await authFetch('/api/payments/razorpay/create-order', {
        method: 'POST',
        body: JSON.stringify({
          countryCode: selectedCountry.code,
          currency: selectedCountry.currency,
          amount: selectedCountry.price,
          purpose: 'participation',
        }),
      });
      const orderData = await res.json();
      if (!res.ok) {
        throw new Error(orderData.error || 'Failed to create Razorpay order.');
      }

      const isIndia = selectedCountry.code === 'IN';
      const rzp = new window.Razorpay({
        key: orderData.keyId,
        amount: orderData.amountSubunits,
        currency: orderData.currency,
        name: 'WISH TOGETHER',
        description: '2027 Global Registry Seal & Dual Star Plan (One-Time)',
        order_id: orderData.orderId,
        prefill: { email: user.email || '' },
        theme: { color: '#facc15' },
        ...(isIndia
          ? {
              config: {
                display: {
                  blocks: {
                    upi: {
                      name: 'UPI One-Tap (GPay, PhonePe, Paytm, BHIM)',
                      instruments: [{ method: 'upi' }],
                    },
                  },
                  sequence: ['block.upi'],
                  preferences: { show_default_blocks: true },
                },
              },
            }
          : {}),
        handler: async (response: {
          razorpay_order_id: string;
          razorpay_payment_id: string;
          razorpay_signature: string;
        }) => {
          try {
            const verifyRes = await authFetch('/api/payments/razorpay/verify', {
              method: 'POST',
              body: JSON.stringify(response),
            });
            const verified = await verifyRes.json();
            if (!verifyRes.ok) {
              throw new Error(verified.error || 'Payment signature verification failed.');
            }
            await finalizeUnifiedActivation({
              activeUser: user,
              provider: 'razorpay',
              transactionId: verified.transactionId,
              pending,
            });
          } catch (err) {
            const msg = err instanceof Error ? err.message : 'Razorpay verification failed.';
            if (mode === 'incoming_claim') setDualError(msg);
            else setPaymentError(msg);
            await recordFailedPaymentAttempt({
              uid: user.uid,
              country: selectedCountry,
              provider: 'razorpay',
              transactionId: response.razorpay_payment_id || `fail_rzp_${Date.now()}`,
              reason: msg,
            }).catch(() => {});
          } finally {
            setPaymentBusy(false);
            setConnectingIncomingDual(false);
          }
        },
        modal: {
          ondismiss: () => {
            setPaymentBusy(false);
            setConnectingIncomingDual(false);
          },
        },
      });
      rzp.open();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Razorpay checkout failed.';
      if (mode === 'incoming_claim') {
        setDualError(msg);
        setConnectingIncomingDual(false);
      } else {
        setPaymentError(msg);
        setPaymentBusy(false);
      }
    }
  };

  // Already-paid subscriber uses their existing active plan to connect a Dual Star recipient without paying again
  const handleConnectDualWithActivePlan = async () => {
    if (!user || !participant || participant.paymentStatus !== 'paid') return;
    if (dualRecipients.some((recipient) => !recipient.recipientLabel.trim())) {
      setDualError('Please enter a name or role for every Dual Star friend.');
      return;
    }
    setDualBusy(true);
    setDualError(null);
    let createdCount = 0;
    try {
      const originLat = liveCoords?.lat ?? participant.approxLat ?? draftWish?.approxLat ?? selectedCountry.lat;
      const originLng = liveCoords?.lng ?? participant.approxLng ?? draftWish?.approxLng ?? selectedCountry.lng;
      const cleanSenderLabel =
        allowDualSenderName && dualSenderName.trim()
          ? dualSenderName.trim().slice(0, 32)
          : participant.nameOnGlobeConsent && participant.publicDotName
            ? participant.publicDotName
            : undefined;
      for (const recipient of dualRecipients) {
        const recipientCountry =
          countryCatalog.find((country) => country.code === recipient.recipientCountryCode) ||
          selectedCountry;
        const destCoords = blurCoordinates(recipientCountry.lat, recipientCountry.lng);
        const link = await createDualStarLink({
          senderUid: user.uid,
          publicNames: Boolean(allowDualSenderName && cleanSenderLabel),
          shareWishWithRecipient: allowDualWishReveal,
          ...(cleanSenderLabel ? { senderLabel: cleanSenderLabel } : {}),
          senderCity: liveCurrentCity || participant.approxCity || draftWish?.city || wishCity.trim(),
          senderCountryCode: participant.countryCode || selectedCountry.code,
          senderLat: originLat,
          senderLng: originLng,
          recipientLabel: recipient.recipientLabel.trim(),
          recipientCity: recipient.recipientCity.trim(),
          recipientCountryCode: recipientCountry.code,
          recipientLat: destCoords.approxLat,
          recipientLng: destCoords.approxLng,
          note: recipient.note.trim(),
          transactionId: participant.transactionId,
          provider: participant.paymentProvider,
        });
        createdCount += 1;
        onDualLinkCreated(link);
        setDualFocusSpot(
          computeSphericalMidpoint(
            link.senderLat,
            link.senderLng,
            link.recipientLat,
            link.recipientLng,
          ),
        );
      }
      resetDualRecipients();
    } catch (err) {
      if (createdCount > 0) {
        setDualRecipients((current) => current.slice(createdCount));
        setDualError(
          `${createdCount} personal link${createdCount === 1 ? '' : 's'} created. ${
            err instanceof Error ? err.message : 'Could not connect the remaining recipients.'
          }`,
        );
      } else {
        setDualError(err instanceof Error ? err.message : 'Could not connect recipients on Earth.');
      }
    } finally {
      setDualBusy(false);
    }
  };

  // Already-paid subscriber unlocks an incoming ?dual={linkId} immediately using their existing active plan
  const handleUnlockIncomingDualWithActivePlan = async () => {
    if (!user || !participant || participant.paymentStatus !== 'paid' || !viralSpot?.dualLink) return;
    setConnectingIncomingDual(true);
    setDualError(null);
    try {
      const originLat = liveCoords?.lat ?? participant.approxLat ?? draftWish?.approxLat ?? selectedCountry.lat;
      const originLng = liveCoords?.lng ?? participant.approxLng ?? draftWish?.approxLng ?? selectedCountry.lng;
      const wantName = Boolean(
        (incomingAllowName && incomingMyName.trim()) ||
          (participant.nameOnGlobeConsent && participant.publicDotName),
      );
      const label =
        (incomingAllowName && incomingMyName.trim().slice(0, 32)) ||
        participant.publicDotName ||
        undefined;
      const claimedLink = await claimDualStarLink(viralSpot.dualLink.id, user.uid, {
        recipientLat: originLat,
        recipientLng: originLng,
        recipientCity: wishCity.trim() || participant.approxCity || '',
        recipientCountryCode: selectedCountry.code,
        recipientNameConsent: wantName,
        ...(wantName && label ? { recipientLabel: label } : {}),
        recipientTransactionId: participant.transactionId,
        recipientProvider: participant.paymentProvider,
      });
      onDualLinkClaimed(claimedLink);
      setClaimedBanner(t.liveDotConnectedOnEarth);
      setDualFocusSpot(
        computeSphericalMidpoint(
          claimedLink.senderLat,
          claimedLink.senderLng,
          claimedLink.recipientLat,
          claimedLink.recipientLng,
        ),
      );
    } catch (err) {
      setDualError(err instanceof Error ? err.message : 'Could not unlock Dual Star connection.');
    } finally {
      setConnectingIncomingDual(false);
    }
  };

  const handleConnectWithoutPayment = async (mode: 'plan' | 'incoming_claim' = 'plan') => {
    if (!user) {
      onSignIn();
      return;
    }
    const pending = buildPendingUnifiedPayload(mode);
    if (!pending) return;

    setPaymentError(null);
    setDualError(null);
    if (mode === 'incoming_claim') setConnectingIncomingDual(true);
    else {
      setPaymentBusy(true);
      setDualBusy(true);
    }
    try {
      await finalizeUnifiedActivation({
        activeUser: user,
        provider: 'admin_grant',
        transactionId: `free_${user.uid.slice(0, 24)}_${Date.now()}`,
        pending,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not create the connection.';
      if (mode === 'incoming_claim') setDualError(message);
      else setPaymentError(message);
    } finally {
      setPaymentBusy(false);
      setDualBusy(false);
      setConnectingIncomingDual(false);
    }
  };

  const activeWishText = myWish?.text || draftWish?.text || '';
  const activeNewYearWish = myWish?.newYearWishText || draftWish?.newYearWishText;
  const resolvedWishCode =
    participant?.participantCode || wishCode || userProfile?.wishCode || myWish?.participantCode;
  const trueJoinedCount = Math.max(
    invitesJoined,
    userProfile?.joinedCount ?? 0,
    myWish?.joinedCount ?? 0,
  );
  const myPromoReferralCode =
    resolvedWishCode || participant?.referralCode || freeReferralCode || '';
  const hasPlacedWish = Boolean(myWish || draftWish);
  const localMidnightTargetMs = useMemo(
    () => getLocalNewYear2027Timestamp(),
    [],
  );
  const wishCountdown = useMemo(() => {
    const diff = Math.max(0, localMidnightTargetMs - serverNowMs);
    const totalSeconds = Math.floor(diff / 1000);
    return {
      reached: diff <= 0,
      days: Math.floor(totalSeconds / 86400),
      hours: Math.floor((totalSeconds % 86400) / 3600),
      minutes: Math.floor((totalSeconds % 3600) / 60),
      seconds: totalSeconds % 60,
    };
  }, [localMidnightTargetMs, serverNowMs]);
  const handleDownloadCalendarReminder = () => {
    const calendar = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//WISH TOGETHER//January Wish//EN',
      'BEGIN:VEVENT',
      'UID:wish-together-2027@onewish',
      'DTSTAMP:20261224T000000Z',
      'DTSTART:20270101T000000',
      'DTEND:20270101T003000',
      'SUMMARY:WISH TOGETHER - Your 2027 wish arrives',
      'DESCRIPTION:Open WISH TOGETHER and see wishes arriving worldwide.',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const url = URL.createObjectURL(new Blob([calendar], { type: 'text/calendar;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'wish-together-2027.ics';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };
  const isPaidParticipant = Boolean(
    participant && participant.paymentStatus === 'paid' && !participant.suspended,
  );
  const anyGatewayReady =
    (settings.stripeEnabled && gatewayStatus.stripeConfigured) ||
    (settings.razorpayEnabled && gatewayStatus.razorpayConfigured);

  const unlockedDualLinks = useMemo(
    () =>
      dualLinks.filter(
        (l) =>
          Boolean(user) &&
          (l.senderUid === user?.uid ||
            (l.claimedByUid === user?.uid && Boolean(l.recipientSubscriptionPaid))),
      ),
    [dualLinks, user],
  );

  const incomingDualUnlocked = Boolean(
    viralSpot?.dualLink &&
      user &&
      (viralSpot.dualLink.senderUid === user.uid ||
        (viralSpot.dualLink.claimedByUid === user.uid &&
          Boolean(viralSpot.dualLink.recipientSubscriptionPaid))),
  );

  const activeCity = liveCurrentCity || participant?.approxCity || draftWish?.city || wishCity.trim();
  const activeCountryName = participant?.countryName || draftWish?.countryName || selectedCountry.name;
  const activeCountryCode = participant?.countryCode || draftWish?.countryCode || selectedCountry.code;
  const activeLat = liveCoords?.lat ?? participant?.approxLat ?? draftWish?.approxLat ?? selectedCountry.lat;
  const activeLng = liveCoords?.lng ?? participant?.approxLng ?? draftWish?.approxLng ?? selectedCountry.lng;
  const activeWishNumber = draftWish?.wishNumber || Math.max(1, stats.wishesSubmitted || 1);

  const activePermittedDotName =
    (participant?.nameOnGlobeConsent && participant?.publicDotName) ||
    (draftWish?.allowNameOnGlobe && draftWish?.publicDotName) ||
    (allowNameOnGlobe && publicDotName.trim() ? publicDotName.trim().slice(0, 32) : undefined);

  const previewDualArc: DualArc[] = useMemo(() => {
    const arcs: DualArc[] = [];
    unlockedDualLinks.forEach((l) =>
      arcs.push({
        fromLat: l.senderLat,
        fromLng: l.senderLng,
        toLat: l.recipientLat,
        toLng: l.recipientLng,
        ...(l.senderLabel ? { senderLabel: l.senderLabel } : {}),
        label: l.recipientLabel,
        recipientLocked: !l.recipientSubscriptionPaid,
        recipientShowName: Boolean(l.recipientSubscriptionPaid && l.recipientNameConsent === true),
      }),
    );
    if (isPaidParticipant || wantDualStar) {
      const senderLabelPreview =
        allowDualSenderName && dualSenderName.trim()
          ? dualSenderName.trim().slice(0, 32)
          : undefined;
      dualRecipients.forEach((recipient) => {
        const recipientCountry =
          countryCatalog.find((country) => country.code === recipient.recipientCountryCode) ||
          selectedCountry;
        arcs.push({
          fromLat: activeLat,
          fromLng: activeLng,
          toLat: recipientCountry.lat,
          toLng: recipientCountry.lng,
          ...(senderLabelPreview ? { senderLabel: senderLabelPreview } : {}),
          label: recipient.recipientLabel || recipientCountry.city,
          recipientLocked: true,
          recipientShowName: false,
        });
      });
    }
    return arcs;
  }, [
    unlockedDualLinks,
    isPaidParticipant,
    wantDualStar,
    activeLat,
    activeLng,
    dualRecipients,
    countryCatalog,
    selectedCountry,
    allowDualSenderName,
    dualSenderName,
  ]);

  const handleCopyDualLink = async (linkId: string) => {
    const link = sentDualLinks.find((item) => item.id === linkId);
    if (!link) return;
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/?dual=${encodeURIComponent(link.id)}`,
      );
      setCopiedDualLinkId(link.id);
      setTimeout(() => setCopiedDualLinkId(null), 2400);
    } catch (error) {
      setDualError(error instanceof Error ? error.message : 'Could not copy the personal link.');
    }
  };

  return (
    <div className="max-w-3xl mx-auto px-4 pt-6 pb-32 space-y-6">
      <div className="text-center">
        <p className="font-display text-xs font-semibold tracking-[0.22em] text-amber-300">
          {t.tagline}
        </p>
        <h1 className="mt-2 font-display text-3xl sm:text-4xl font-bold text-white">
          {t.oneWishTitle}
        </h1>
        <p className="mt-2 text-sm sm:text-base text-slate-300 max-w-xl mx-auto">
          {t.oneWishSubtitle}
        </p>
      </div>

      {/* Incoming Friend Link Prompt / Unified Global Plan Gate */}
      {viralSpot && (
        <div className="p-4 sm:p-5 rounded-2xl bg-emerald-950/45 border border-amber-400/40 flex items-start gap-3 text-xs sm:text-sm text-emerald-100">
          {viralSpot.dualLink && !incomingDualUnlocked ? (
            <Lock className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
          ) : (
            <MapPin className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
          )}
          <div className="flex-1 space-y-2.5">
            <p className="font-semibold text-white">
              {viralSpot.dualLink
                ? incomingDualUnlocked
                  ? t.dualBannerConnected
                      .replace('{from}', viralSpot.dualLink.senderCity)
                      .replace('{to}', viralSpot.dualLink.recipientCity)
                      .replace('{name}', viralSpot.dualLink.recipientLabel)
                  : t.incomingDualGateTitle
                      .replace(
                        '{from}',
                        viralSpot.dualLink.senderLabel || viralSpot.dualLink.senderCity,
                      )
                      .replace('{city}', viralSpot.dualLink.senderCity)
                : t.someoneInCitySentWish.replace('{city}', viralSpot.city)}
            </p>

            {viralSpot.dualLink && !incomingDualUnlocked ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-300 leading-relaxed">
                  {PAYMENTS_TEMPORARILY_DISABLED
                    ? 'Sign in to connect this line for free.'
                    : isPaidParticipant
                    ? t.activeGlobalPlanBadge
                    : t.incomingDualGateDesc.replace('{price}', formatCountryPrice(selectedCountry))}
                </p>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={locatingGps || locatingLiveDot}
                    onClick={() => handleCaptureLiveLocation()}
                    className="min-h-9 px-3 py-1.5 rounded-xl bg-slate-900 border border-emerald-400/45 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <LocateFixed className="w-3.5 h-3.5" />
                    <span>{locatingGps || locatingLiveDot ? t.locatingBtn : t.useMyLiveLocationDot}</span>
                  </button>
                  {liveCoords && (
                    <span className="text-[11px] font-mono-num text-emerald-300">
                      ({liveCoords.lat.toFixed(2)}, {liveCoords.lng.toFixed(2)})
                    </span>
                  )}
                </div>

                <label className="flex items-start gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={incomingAllowName}
                    onChange={(e) => {
                      setIncomingAllowName(e.target.checked);
                      if (e.target.checked && !incomingMyName.trim() && user?.displayName) {
                        setIncomingMyName(user.displayName.split(' ')[0].slice(0, 28));
                      }
                    }}
                    className="mt-0.5 accent-amber-400 w-3.5 h-3.5"
                  />
                  <span>{t.permissionShowConnectedName}</span>
                </label>

                {incomingAllowName && (
                  <input
                    type="text"
                    value={incomingMyName}
                    onChange={(e) => setIncomingMyName(e.target.value)}
                    maxLength={32}
                    placeholder={t.yourNameBesideDot}
                    className="w-full sm:w-64 h-9 px-3 rounded-lg bg-slate-950/90 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                )}

                {!isPaidParticipant && !PAYMENTS_TEMPORARILY_DISABLED && (
                  <div className="p-3 rounded-xl bg-slate-950/75 border border-white/10 space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">
                          {t.countryAndCurrency}
                        </label>
                        <select
                          value={selectedCountry.code}
                          onChange={(e) => {
                            const found = countryCatalog.find((c) => c.code === e.target.value);
                            if (found) onChangeCountry(found);
                          }}
                          className="w-full h-9 px-2.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white"
                        >
                          {countryCatalog.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.name} ({formatCountryPrice(c)})
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[11px] text-slate-300 mb-1">
                          {t.haveReferralCode}
                        </label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={referralInput}
                            onChange={(e) => setReferralInput(e.target.value)}
                            placeholder={t.optionalCodePlaceholder}
                            maxLength={20}
                            className="flex-1 h-9 px-2.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-white font-mono-num"
                          />
                          <button
                            type="button"
                            onClick={handleCheckReferral}
                            className="px-2.5 h-9 rounded-lg bg-slate-800 hover:bg-slate-700 text-[11px] font-semibold text-slate-200 cursor-pointer"
                          >
                            {t.verifyBtn}
                          </button>
                        </div>
                        {referralFeedback && (
                          <p className={`mt-1 text-[11px] ${referralFeedback.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                            {referralFeedback.msg}
                          </p>
                        )}
                      </div>
                    </div>

                    <label className="flex items-start gap-2 text-[11px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={countryConfirmed}
                        onChange={(e) => setCountryConfirmed(e.target.checked)}
                        className="mt-0.5 accent-amber-400 w-3.5 h-3.5"
                      />
                      <span>
                        {t.confirmCountryStatement} ({selectedCountry.name})
                      </span>
                    </label>
                  </div>
                )}

                {dualError && (
                  <p className="text-xs text-red-300 bg-red-950/40 border border-red-400/30 p-2.5 rounded-xl">
                    {dualError}
                  </p>
                )}

                {PAYMENTS_TEMPORARILY_DISABLED ? (
                  <button
                    type="button"
                    disabled={connectingIncomingDual}
                    onClick={() => handleConnectWithoutPayment('incoming_claim')}
                    className="gold-cta-btn min-h-10 px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <HeartHandshake className="w-3.5 h-3.5" />
                    <span>
                      {connectingIncomingDual
                        ? t.activatingDualStar
                        : user
                          ? 'Connect for free'
                          : t.signInWithGoogle}
                    </span>
                  </button>
                ) : isPaidParticipant ? (
                  <button
                    type="button"
                    disabled={connectingIncomingDual}
                    onClick={handleUnlockIncomingDualWithActivePlan}
                    className="gold-cta-btn min-h-10 px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <HeartHandshake className="w-3.5 h-3.5" />
                    <span>
                      {connectingIncomingDual ? t.activatingDualStar : t.connectWithActivePlanBtn}
                    </span>
                  </button>
                ) : anyGatewayReady ? (
                  <div className="flex flex-wrap gap-2.5 pt-1">
                    {selectedCountry.code === 'IN' ? (
                      <>
                        {settings.razorpayEnabled && gatewayStatus.razorpayConfigured && (
                          <button
                            type="button"
                            disabled={connectingIncomingDual}
                            onClick={() => handleUnifiedRazorpayCheckout('incoming_claim')}
                            className="gold-cta-btn min-h-10 px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <HeartHandshake className="w-3.5 h-3.5" />
                            <span>
                              {connectingIncomingDual
                                ? t.activatingDualStar
                                : user
                                  ? `${t.payViaUpi} (${formatCountryPriceShort(selectedCountry)})`
                                  : `${t.signInAndPayUpi} (${formatCountryPriceShort(selectedCountry)})`}
                            </span>
                          </button>
                        )}
                        {settings.stripeEnabled && gatewayStatus.stripeConfigured && (
                          <button
                            type="button"
                            disabled={connectingIncomingDual}
                            onClick={() => handleUnifiedStripeCheckout('incoming_claim')}
                            className="min-h-10 px-4 py-2 rounded-xl bg-slate-900 border border-white/15 text-xs font-bold text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <CreditCard className="w-3.5 h-3.5 text-amber-300" />
                            <span>
                              {connectingIncomingDual
                                ? t.activatingDualStar
                                : user
                                  ? `${t.payByCard} (${formatCountryPriceShort(selectedCountry)})`
                                  : `${t.signInAndPay} (${formatCountryPriceShort(selectedCountry)})`}
                            </span>
                          </button>
                        )}
                      </>
                    ) : (
                      <>
                        {settings.stripeEnabled && gatewayStatus.stripeConfigured && (
                          <button
                            type="button"
                            disabled={connectingIncomingDual}
                            onClick={() => handleUnifiedStripeCheckout('incoming_claim')}
                            className="gold-cta-btn min-h-10 px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <Sparkles className="w-3.5 h-3.5" />
                            <span>
                              {connectingIncomingDual
                                ? t.activatingDualStar
                                : user
                                  ? `${t.payByCardWallet} (${formatCountryPriceShort(selectedCountry)})`
                                  : `${t.signInAndPay} (${formatCountryPriceShort(selectedCountry)})`}
                            </span>
                          </button>
                        )}
                        {settings.razorpayEnabled && gatewayStatus.razorpayConfigured && (
                          <button
                            type="button"
                            disabled={connectingIncomingDual}
                            onClick={() => handleUnifiedRazorpayCheckout('incoming_claim')}
                            className="min-h-10 px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                          >
                            <HeartHandshake className="w-3.5 h-3.5" />
                            <span>
                              {connectingIncomingDual
                                ? t.activatingDualStar
                                : user
                                  ? `${t.sealViaRazorpay} (${formatCountryPriceShort(selectedCountry)})`
                                  : `${t.signInAndPay} (${formatCountryPriceShort(selectedCountry)})`}
                            </span>
                          </button>
                        )}
                      </>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-slate-400">{t.serverVerifiedNoSub}</p>
                )}
              </div>
            ) : (
              <p className="mt-0.5 text-xs text-slate-300">{t.oneWishSubtitle}</p>
            )}
          </div>
        </div>
      )}

      {claimedBanner && (
        <div className="p-4 rounded-2xl bg-amber-500/15 border border-amber-400/40 flex items-center gap-3 text-xs sm:text-sm text-amber-100">
          <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
          <span>{claimedBanner}</span>
        </div>
      )}

      {canRevealLinkedWish && (
        <section className="p-4 rounded-2xl bg-slate-950/80 border border-amber-400/35 space-y-3">
          <div>
            <h2 className="font-display text-sm font-bold text-amber-200">Your connection shared a wish</h2>
            <p className="mt-1 text-xs text-slate-300">
              The wish stays hidden until you choose to reveal it.
            </p>
          </div>
          {linkedWishText ? (
            <p className="rounded-xl bg-slate-900 p-3 text-sm leading-relaxed text-white">
              “{linkedWishText}”
            </p>
          ) : (
            <button
              type="button"
              onClick={() => void handleRevealLinkedWish()}
              disabled={loadingLinkedWish}
              className="min-h-10 px-4 rounded-xl bg-amber-300 text-slate-950 text-xs font-bold disabled:opacity-60"
            >
              {loadingLinkedWish ? 'Loading wish…' : 'Show my friend’s wish'}
            </button>
          )}
          {linkedWishError && <p role="alert" className="text-xs text-rose-300">{linkedWishError}</p>}
        </section>
      )}

      {paymentSuccessInfo && (
        <div className="p-4 rounded-2xl bg-emerald-950/50 border border-emerald-400/35 flex items-center gap-3 text-sm text-emerald-200">
          <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          <span>{paymentSuccessInfo}</span>
        </div>
      )}

      {showParticleCelebration && (
        <div className="p-5 rounded-2xl bg-gradient-to-r from-amber-500/20 via-emerald-500/20 to-amber-500/20 border border-amber-300/50 text-center">
          <Sparkles className="w-6 h-6 text-amber-300 mx-auto" />
          <p className="mt-1 font-display text-lg font-bold text-amber-200">
            {t.cityGlowingHeadline}
          </p>
          <p className="text-xs text-slate-200">{t.cityGlowingSubtext}</p>
        </div>
      )}

      {/* STEP 1 — ZERO-FRICTION WISH + CITY PIN (IMMEDIATELY ACCESSIBLE) */}
      {hasPlacedWish && !isEditingWish ? (
        <section className="p-5 sm:p-7 rounded-3xl bg-slate-900/70 border border-amber-400/35 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-display text-xs font-semibold tracking-[0.2em] text-emerald-300">
                {t.step1Title} · {activeCity.toUpperCase()}
              </p>
              <h2 className="mt-1 font-display text-xl sm:text-2xl font-bold text-white">
                {t.wishReadyTitle}
              </h2>
            </div>

            {(!celebrationActive || settings.allowWishEditBeforeEvent) && (
              <button
                type="button"
                onClick={() => setIsEditingWish(true)}
                className="min-h-10 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{t.editWishOrCity}</span>
              </button>
            )}
          </div>

          <div className="p-4 rounded-2xl bg-slate-950/85 border border-white/10 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span className="font-mono-num text-amber-300 font-semibold">
                {resolvedWishCode || `${t.canvasWishWord} #${activeWishNumber.toLocaleString()}`}
                {` · ${t.joinedWithCount.replace('{count}', String(trueJoinedCount))}`}
              </span>
              <span>
                {activeCity}, {activeCountryName} ·{' '}
                <span className={isPublic ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
                  {isPublic ? t.worldVisibilityPublicStatus : t.worldVisibilityPrivateStatus}
                </span>
              </span>
            </div>
            <p className="text-base sm:text-lg text-white leading-relaxed">
              “{activeWishText}”
            </p>
            {activeNewYearWish && (
              <div className="pt-2 border-t border-white/10">
                <p className="text-[11px] font-semibold text-emerald-300">
                  {t.newYearWishCardBadge}
                </p>
                <p className="text-sm text-slate-200 mt-0.5">“{activeNewYearWish}”</p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/8">
              <span className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
                {!celebrationActive ? (
                  <>
                    <Lock className="w-3 h-3 shrink-0" />
                    <span>{t.sealedUntilTimerEndsShort}</span>
                  </>
                ) : (
                  <span>{isPublic ? t.worldVisibilityPublicStatus : t.worldVisibilityPrivateStatus}</span>
                )}
              </span>
              <button
                type="button"
                onClick={() => void handleToggleWorldVisibility()}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                  isPublic
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/15'
                    : 'bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 border border-amber-400/40'
                }`}
              >
                {isPublic ? <Lock className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                <span>{isPublic ? t.hideFromWorldBtn : t.showToWorldBtn}</span>
              </button>
            </div>
          </div>

          {/* Live Compact 3D Earth showing their dropped pin & Golden Aura */}
          <EarthGlobe
            compact
            markers={markers}
            userMarker={{
              lat: liveCurrentCoords?.lat ?? activeLat,
              lng: liveCurrentCoords?.lng ?? activeLng,
              ...(activePermittedDotName ? { displayName: activePermittedDotName } : {}),
            }}
            goldenAuraActive={invitesJoined >= 2}
            focusSpot={{
              lat: liveCurrentCoords?.lat ?? activeLat,
              lng: liveCurrentCoords?.lng ?? activeLng,
            }}
            wishLaunchCount={localLaunchCount}
            celebrationActive={celebrationActive}
            t={t}
          />
        </section>
      ) : (
        <form
          onSubmit={handleSaveWishAndDropPin}
          className="p-5 sm:p-8 rounded-3xl bg-slate-900/65 border border-white/10 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-bold text-amber-300">
              {t.step1WriteHeading}
            </h2>
            {resolvedWishCode ? (
              <span className="font-mono-num text-xs font-bold text-amber-300 bg-slate-950 px-2.5 py-1 rounded-lg border border-amber-400/35">
                {t.uniqueWishCodeLabel}: {resolvedWishCode}
              </span>
            ) : (
              <span className="text-xs text-emerald-300">{t.noSignUpRequired}</span>
            )}
          </div>

          <div>
            <label className="block font-display text-sm sm:text-base font-bold text-white mb-2">
              {t.wishQuestion}
            </label>
            <textarea
              value={wishText}
              onChange={(e) => setWishText(e.target.value.slice(0, settings.maxWishChars))}
              rows={4}
              placeholder={t.wishPlaceholder}
              required
              className="w-full p-4 rounded-2xl bg-slate-950/95 border border-white/15 text-base text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-400 resize-none leading-relaxed"
            />
            <div className="mt-1.5 flex items-center justify-between text-xs text-slate-400">
              <span>{t.writeAnyLangHint}</span>
              <span className="font-mono-num">
                {wishText.length}/{settings.maxWishChars}
              </span>
            </div>
          </div>

          {/* Optional New Year Wish alongside main 2027 wish */}
          <div className="p-3.5 rounded-2xl bg-slate-950/65 border border-white/10 space-y-2.5">
            <label className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeNewYearWish}
                onChange={(e) => setIncludeNewYearWish(e.target.checked)}
                className="mt-0.5 accent-emerald-400 w-4 h-4"
              />
              <span>{t.optionalNewYearToggle}</span>
            </label>

            {includeNewYearWish && (
              <div>
                <label className="block font-display text-xs font-bold text-emerald-300 mb-1.5">
                  {t.newYearWishLabel}
                </label>
                <textarea
                  value={newYearWishText}
                  onChange={(e) => setNewYearWishText(e.target.value.slice(0, 500))}
                  rows={2}
                  placeholder={t.newYearWishPlaceholder}
                  className="w-full p-3 rounded-xl bg-slate-900/95 border border-emerald-400/30 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-emerald-400 resize-none"
                />
                <div className="mt-1 text-right text-[11px] font-mono-num text-slate-400">
                  {newYearWishText.length}/500
                </div>
              </div>
            )}
          </div>

          {/* City + Country pin */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t.yourCountry}
              </label>
              <select
                value={selectedCountry.code}
                onChange={(e) => {
                  const found = countryCatalog.find((c) => c.code === e.target.value);
                  if (found) onChangeCountry(found);
                }}
                className="w-full h-11 px-3 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
              >
                {countryCatalog.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t.yourCityLabel}
              </label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={wishCity}
                  onChange={(e) => setWishCity(e.target.value)}
                  maxLength={80}
                  placeholder={t.cityPlaceholder}
                  className="flex-1 h-11 px-3.5 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
                />
                <button
                  type="button"
                  disabled={locatingGps || locatingLiveDot}
                  onClick={() => handleCaptureLiveLocation()}
                  title={t.updateCurrentDotBtn}
                  className="min-h-11 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-xs font-semibold text-emerald-300 inline-flex items-center gap-1.5 shrink-0 cursor-pointer disabled:opacity-60"
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {locatingGps || locatingLiveDot ? t.locatingBtn : t.liveDotBtn}
                  </span>
                </button>
              </div>
              {gpsStatus && <p className="mt-1 text-[11px] text-emerald-300">{gpsStatus}</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t.wishCategoryLabel}
              </label>
              <select
                value={wishCategory}
                onChange={(e) => setWishCategory(e.target.value as WishCategory)}
                className="w-full h-11 px-3 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
              >
                {WISH_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {t.catLabels[cat] || cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1.5">
                {t.wishLanguageLabel}
              </label>
              <select
                value={wishLang}
                onChange={(e) => setWishLang(e.target.value)}
                className="w-full h-11 px-3 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
              >
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code}>
                    {l.nativeName} ({l.label})
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Visibility */}
          <div className="p-4 rounded-2xl bg-slate-950/75 border border-white/10 space-y-3">
            <p className="text-xs font-semibold text-slate-200">{t.chooseVisibility}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setIsPublic(true)}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  isPublic
                    ? 'bg-amber-400/12 border-amber-400/60 text-white'
                    : 'bg-slate-900/60 border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Globe className="w-3.5 h-3.5 text-amber-300" />
                  <span>{t.sharePubliclyAnon}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{t.sharePubliclyDesc}</p>
              </button>

              <button
                type="button"
                onClick={() => setIsPublic(false)}
                className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                  !isPublic
                    ? 'bg-emerald-400/12 border-emerald-400/60 text-white'
                    : 'bg-slate-900/60 border-white/10 text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <Lock className="w-3.5 h-3.5 text-emerald-300" />
                  <span>{t.keepWishPrivate}</span>
                </div>
                <p className="mt-1 text-[11px] text-slate-400">{t.keepWishPrivateDesc}</p>
              </button>
            </div>

            {isPublic && (
              <label className="flex items-center gap-2.5 text-xs text-slate-300 pt-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={countryConsent}
                  onChange={(e) => setCountryConsent(e.target.checked)}
                  className="accent-amber-400 w-4 h-4"
                />
                <span>
                  {t.showCountryAnonConsent} ({selectedCountry.name})
                </span>
              </label>
            )}

            {/* Explicit Permission Toggle to Show Name Beside Dot */}
            <div className="pt-2.5 border-t border-white/10 space-y-2.5">
              <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowNameOnGlobe}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setNamePermissionPromptOpen(true);
                    } else {
                      setAllowNameOnGlobe(false);
                      setNamePermissionPromptOpen(false);
                    }
                  }}
                  className="mt-0.5 accent-amber-400 w-4 h-4"
                />
                <span>
                  {t.showNameNearDotLabel}{' '}
                  <span className="text-emerald-300">{t.asksPermissionFirst}</span>
                </span>
              </label>

              {namePermissionPromptOpen && !allowNameOnGlobe && (
                <div className="p-3.5 rounded-xl bg-amber-950/45 border border-amber-400/40 space-y-2 text-xs text-amber-100">
                  <p className="font-semibold text-amber-200">{t.permissionRequiredTitle}</p>
                  <p className="text-slate-300">{t.permissionRequiredDesc}</p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setAllowNameOnGlobe(true);
                        setNamePermissionPromptOpen(false);
                        if (!publicDotName.trim() && user?.displayName) {
                          setPublicDotName(user.displayName.split(' ')[0].slice(0, 28));
                        }
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-bold cursor-pointer"
                    >
                      {t.yesGrantPermission}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAllowNameOnGlobe(false);
                        setNamePermissionPromptOpen(false);
                      }}
                      className="px-3.5 py-1.5 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
                    >
                      {t.noKeepAnon}
                    </button>
                  </div>
                </div>
              )}

              {allowNameOnGlobe && (
                <div>
                  <label className="block text-[11px] font-medium text-amber-200 mb-1">
                    {t.nameShownBesideDot}
                  </label>
                  <input
                    type="text"
                    value={publicDotName}
                    onChange={(e) => setPublicDotName(e.target.value)}
                    maxLength={32}
                    placeholder={t.yourNameBesideDot}
                    className="w-full sm:w-72 h-10 px-3 rounded-xl bg-slate-900 border border-amber-400/45 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              )}
            </div>
          </div>

          {wishError && (
            <p className="text-xs text-red-300 bg-red-950/40 border border-red-400/30 p-3 rounded-xl">
              {wishError}
            </p>
          )}

          <div className="flex flex-wrap gap-3">
            <button
              type="submit"
              disabled={wishSubmitting}
              className="gold-cta-btn flex-1 min-h-12 py-4 px-6 rounded-2xl font-display font-extrabold text-sm sm:text-base cursor-pointer disabled:opacity-60"
            >
              {wishSubmitting ? t.lightingUpCity : t.dropPinPreviewCardBtn}
            </button>
            {hasPlacedWish && isEditingWish && (
              <button
                type="button"
                onClick={() => setIsEditingWish(false)}
                className="px-5 py-4 rounded-2xl bg-slate-800 hover:bg-slate-700 text-sm font-medium text-slate-200 cursor-pointer"
              >
                {t.cancel}
              </button>
            )}
          </div>
        </form>
      )}

      {/* STEP 2 & 4 — 9:16 SHARE CARD + GIVE-TO-GET + OPTION B */}
      {hasPlacedWish && (
        <ShareCard916
          wishText={activeWishText}
          newYearWishText={activeNewYearWish}
          wishNumber={activeWishNumber}
          countryName={activeCountryName}
          countryCode={activeCountryCode}
          city={activeCity}
          lat={liveCurrentCoords?.lat ?? activeLat}
          lng={liveCurrentCoords?.lng ?? activeLng}
          markers={markers}
          participantCode={resolvedWishCode}
          shareCount={shareCount}
          joinedCount={trueJoinedCount}
          celebrationActive={celebrationActive}
          referralCode={myPromoReferralCode || undefined}
          currentUid={user?.uid}
          revealOnCard={revealOnCard}
          onToggleReveal={handleToggleReveal}
          sharedOnce={sharedOnce}
          onRecordShare={onRecordShare}
          invitesJoined={trueJoinedCount}
          dualArc={
            unlockedDualLinks[0]
                ? {
                    fromLat: unlockedDualLinks[0].senderLat,
                    fromLng: unlockedDualLinks[0].senderLng,
                    toLat: unlockedDualLinks[0].recipientLat,
                    toLng: unlockedDualLinks[0].recipientLng,
                    ...(unlockedDualLinks[0].senderLabel ? { senderLabel: unlockedDualLinks[0].senderLabel } : {}),
                    label: unlockedDualLinks[0].recipientLabel,
                    recipientLocked: !unlockedDualLinks[0].recipientSubscriptionPaid,
                    recipientShowName: Boolean(
                      unlockedDualLinks[0].recipientSubscriptionPaid &&
                        unlockedDualLinks[0].recipientNameConsent === true,
                    ),
                  }
                : incomingDualUnlocked && viralSpot?.dualLink
                  ? {
                      fromLat: viralSpot.dualLink.fromLat,
                      fromLng: viralSpot.dualLink.fromLng,
                      toLat: viralSpot.dualLink.toLat,
                      toLng: viralSpot.dualLink.toLng,
                      ...(viralSpot.dualLink.senderLabel
                        ? { senderLabel: viralSpot.dualLink.senderLabel }
                        : {}),
                      label: viralSpot.dualLink.recipientLabel,
                      recipientLocked: !viralSpot.dualLink.recipientSubscriptionPaid,
                      recipientShowName: Boolean(
                        viralSpot.dualLink.recipientSubscriptionPaid &&
                          viralSpot.dualLink.recipientNameConsent === true,
                      ),
                    }
                  : null
          }
          dualLinks={unlockedDualLinks}
          hasDualStarSubscription={isPaidParticipant || unlockedDualLinks.length > 0}
          onOpenDualStar={() => {
            document.getElementById('dual-star-section')?.scrollIntoView({ behavior: 'smooth' });
          }}
          dotDisplayName={activePermittedDotName}
          liveLocationActive={Boolean(liveCurrentCoords)}
          locatingLiveDot={locatingLiveDot}
          onCaptureLiveDot={() => onCaptureLiveDot()}
          t={t}
        />
      )}

      {/* LOCAL-MIDNIGHT COUNTDOWN & CALENDAR REMINDER (AFTER WRITING WISH) */}
      {hasPlacedWish && (
        <section className="p-5 sm:p-6 rounded-3xl bg-slate-900/65 border border-white/10 space-y-4">
          <div className="flex items-start gap-3">
            <Bell className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            <div>
              <h3 className="font-display text-base sm:text-lg font-bold text-white">
                {wishCountdown.reached ? 'Your local 2027 moment has arrived.' : 'Your wish countdown'}
              </h3>
              <p className="mt-1 text-xs sm:text-sm text-slate-300">
                {wishCountdown.reached
                  ? 'Wishes are now arriving in their own local-time windows.'
                  : 'Your wish will join the world at 12:00 AM on 1 January 2027 in your local time.'}
              </p>
            </div>
          </div>

          {!wishCountdown.reached && (
            <div className="grid grid-cols-4 gap-2">
              {[
                { value: wishCountdown.days, label: t.days },
                { value: wishCountdown.hours, label: t.hours },
                { value: wishCountdown.minutes, label: t.minutes },
                { value: wishCountdown.seconds, label: t.seconds },
              ].map((unit) => (
                <div key={unit.label} className="rounded-xl bg-slate-950/80 border border-white/10 py-3 text-center">
                  <p className="text-xl font-bold text-white">{String(unit.value).padStart(2, '0')}</p>
                  <p className="mt-1 text-[10px] tracking-wider text-slate-400">{unit.label}</p>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="button"
              onClick={handleDownloadCalendarReminder}
              className="min-h-11 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-amber-200 inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <CalendarDays className="w-4 h-4" />
              Add 1 January to my calendar
            </button>
          </div>
          <div className="border-t border-white/10 pt-4 space-y-2.5">
            <label htmlFor="wish-reminder-email" className="block text-xs font-medium text-slate-200">
              Email me a reminder on 1 January 2027
            </label>
            <div className="flex flex-col sm:flex-row gap-2">
              <input
                id="wish-reminder-email"
                type="email"
                autoComplete="email"
                readOnly={Boolean(user?.email)}
                value={reminderEmail}
                onChange={(event) => {
                  setReminderEmail(event.target.value);
                  setReminderSaved(false);
                }}
                maxLength={254}
                placeholder="Your verified account email"
                className="min-w-0 flex-1 h-11 px-3 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
              />
              <button
                type="button"
                onClick={() => void handleSaveReminder()}
                disabled={reminderBusy || reminderSaved}
                className="min-h-11 px-4 rounded-xl bg-amber-400/15 border border-amber-400/40 text-xs font-semibold text-amber-200 disabled:opacity-60"
              >
                {reminderBusy ? 'Scheduling…' : reminderSaved ? 'Reminder scheduled' : 'Schedule email reminder'}
              </button>
            </div>
            <p className="text-[11px] text-slate-400">
              Sent to your verified account email at midnight in your device’s time zone. No wish text is included in the email.
            </p>
            {reminderError && <p role="alert" className="text-xs text-rose-300">{reminderError}</p>}
            {reminderSaved && (
              <p role="status" className="text-xs text-emerald-300">
                Your email reminder is scheduled for your local midnight.
              </p>
            )}
          </div>
        </section>
      )}

      {/* STEP 3 — UNIFIED $2.99 USD GLOBAL PLAN (PERMANENT REGISTRY SEAL + REFERRAL CODE + DUAL STAR) */}
      <section
        id="dual-star-section"
        className="p-5 sm:p-7 rounded-3xl bg-gradient-to-b from-slate-900/80 to-[#07122a]/90 border border-amber-400/30 space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <HeartHandshake className="w-5 h-5 text-amber-300" />
            <div>
              <p className="font-display text-xs font-semibold tracking-[0.2em] text-amber-300">
                {t.dualStarKicker}
              </p>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                {t.officialSealTitle}
              </h2>
              <p className="text-xs text-slate-400 mt-0.5">{t.officialSealDesc}</p>
            </div>
          </div>
          {PAYMENTS_TEMPORARILY_DISABLED ? (
            <span className="px-3 py-1 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-semibold text-emerald-300">
              Free access
            </span>
          ) : isPaidParticipant ? (
            <span className="px-3 py-1 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-semibold text-emerald-300">
              {t.activeGlobalPlanBadge}
            </span>
          ) : (
            <span className="font-mono-num text-lg font-bold text-amber-300">
              {formatCountryPrice(selectedCountry)}
            </span>
          )}
        </div>

        {participant?.suspended && (
          <div className="p-4 rounded-2xl bg-red-950/50 border border-red-400/35 text-sm text-red-200">
            This participant account is currently suspended. Contact support for review.
          </div>
        )}

        {/* Active Plan & Referral Code Summary */}
        {(isPaidParticipant && participant) || myPromoReferralCode ? (
          <div className="p-4 rounded-2xl bg-slate-950/75 border border-emerald-400/25">
            <div>
              <p className="text-[11px] text-slate-400">{t.uniqueWishCodeLabel}</p>
              <p className="font-mono-num text-base font-bold text-amber-300">
                {resolvedWishCode || participant?.participantCode || '—'}
              </p>
              <p className="text-[11px] text-emerald-300 font-semibold mt-0.5">
                {t.joinedWithCount.replace('{count}', String(trueJoinedCount))}
              </p>
            </div>
          </div>
        ) : null}

        {/* Payment-related details remain available only when payments are re-enabled. */}
        {!isPaidParticipant && !PAYMENTS_TEMPORARILY_DISABLED && (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  {t.countryAndCurrency}
                </label>
                <select
                  value={selectedCountry.code}
                  onChange={(e) => {
                    const found = countryCatalog.find((c) => c.code === e.target.value);
                    if (found) onChangeCountry(found);
                  }}
                  className="w-full h-11 px-3 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
                >
                  {countryCatalog.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name} ({formatCountryPrice(c)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  {t.haveReferralCode}
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={referralInput}
                    onChange={(e) => setReferralInput(e.target.value)}
                    placeholder={t.optionalCodePlaceholder}
                    maxLength={20}
                    className="flex-1 h-11 px-3 rounded-xl bg-slate-950 border border-white/15 text-sm text-white font-mono-num focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    onClick={handleCheckReferral}
                    className="px-3.5 h-11 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200 cursor-pointer"
                  >
                    {t.verifyBtn}
                  </button>
                </div>
                {referralFeedback && (
                  <p className={`mt-1 text-xs ${referralFeedback.ok ? 'text-emerald-300' : 'text-amber-300'}`}>
                    {referralFeedback.msg}
                  </p>
                )}
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={countryConfirmed}
                onChange={(e) => setCountryConfirmed(e.target.checked)}
                className="mt-0.5 accent-amber-400 w-4 h-4"
              />
              <span>
                {t.confirmCountryStatement} ({selectedCountry.name})
              </span>
            </label>

            {settings.locationSharingEnabled && (
              <label className="flex items-start gap-2.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={locationConsent}
                  onChange={(e) => setLocationConsent(e.target.checked)}
                  className="mt-0.5 accent-emerald-400 w-4 h-4"
                />
                <span>{t.keepBlurredLightConsent}</span>
              </label>
            )}

            <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-amber-400/25 space-y-2">
              <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowNameOnGlobe}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setAllowNameOnGlobe(next);
                    if (next && !publicDotName.trim() && user?.displayName) {
                      setPublicDotName(user.displayName.split(' ')[0].slice(0, 28));
                    }
                  }}
                  className="mt-0.5 accent-amber-400 w-4 h-4"
                />
                <span>{t.paidMemberShowNamePrompt}</span>
              </label>
              {allowNameOnGlobe && (
                <div>
                  <label className="block text-[11px] font-medium text-amber-200 mb-1">
                    {t.nameShownBesideDot}
                  </label>
                  <input
                    type="text"
                    value={publicDotName}
                    onChange={(e) => setPublicDotName(e.target.value)}
                    maxLength={32}
                    placeholder={t.yourNameBesideDot}
                    className="w-full sm:w-72 h-10 px-3 rounded-xl bg-slate-900 border border-amber-400/45 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                </div>
              )}
            </div>
          </div>
        )}

        {/* Included Dual Star Cross-Globe Link Builder */}
        <div className="pt-3 border-t border-white/10 space-y-4">
          {!isPaidParticipant && !PAYMENTS_TEMPORARILY_DISABLED && (
            <label className="flex items-start gap-2.5 text-xs sm:text-sm font-medium text-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={wantDualStar}
                onChange={(e) => setWantDualStar(e.target.checked)}
                className="mt-0.5 accent-amber-400 w-4 h-4"
              />
              <span>{t.wantDualStarToggle}</span>
            </label>
          )}

          {(isPaidParticipant || wantDualStar) && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-950/70 border border-white/10">
                <span className="text-xs text-slate-300">
                  {t.yourLiveDotLabel} <strong className="text-amber-300">{activeCity}</strong> (
                  {(liveCurrentCoords?.lat ?? activeLat).toFixed(2)},{' '}
                  {(liveCurrentCoords?.lng ?? activeLng).toFixed(2)})
                </span>
                <button
                  type="button"
                  disabled={locatingGps || locatingLiveDot}
                  onClick={() => handleCaptureLiveLocation()}
                  className="min-h-9 px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/45 hover:bg-emerald-500/25 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <LocateFixed className="w-3.5 h-3.5" />
                  <span>{locatingGps || locatingLiveDot ? t.locatingBtn : t.useMyLiveLocationDot}</span>
                </button>
              </div>

              <div className="p-3 rounded-xl bg-amber-950/35 border border-amber-400/30 flex items-center gap-2 text-xs text-amber-200">
                <Lock className="w-4 h-4 text-amber-300 shrink-0" />
                <span>
                  {PAYMENTS_TEMPORARILY_DISABLED
                    ? 'The connection completes when the recipient signs in for free.'
                    : t.recipientLockedNotice}
                </span>
              </div>

              <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-slate-950/60 p-3 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={allowDualWishReveal}
                  onChange={(event) => setAllowDualWishReveal(event.target.checked)}
                  className="mt-0.5 accent-amber-400"
                />
                <span>
                  Let this recipient choose whether to view my wish after connecting. The wish stays hidden until they tap “Show.”
                </span>
              </label>

              <EarthGlobe
                compact
                markers={markers}
                userMarker={{
                  lat: liveCurrentCoords?.lat ?? activeLat,
                  lng: liveCurrentCoords?.lng ?? activeLng,
                  ...(activePermittedDotName ? { displayName: activePermittedDotName } : {}),
                }}
                dualArcs={previewDualArc}
                focusSpot={
                  dualFocusSpot ||
                  (previewDualArc[0]
                    ? computeSphericalMidpoint(
                        previewDualArc[0].fromLat,
                        previewDualArc[0].fromLng,
                        previewDualArc[0].toLat,
                        previewDualArc[0].toLng,
                      )
                    : null)
                }
                goldenAuraActive={invitesJoined >= 2}
                t={t}
              />

              {sentDualLinks.length > 0 && (
                <div className="space-y-2.5">
                  {sentDualLinks.map((link) => {
                    const personalUrl = `${window.location.origin}/?dual=${encodeURIComponent(link.id)}`;
                    return (
                      <div
                        key={link.id}
                        className="p-4 rounded-2xl bg-emerald-950/55 border border-emerald-400/45 space-y-2.5"
                      >
                        <p className="text-sm font-bold text-emerald-200 flex items-center gap-1.5">
                          {!link.recipientSubscriptionPaid && (
                            <Lock className="w-3.5 h-3.5 text-amber-300" />
                          )}
                          <span>
                            {link.recipientLabel} ({link.senderCity} → {link.recipientCity}) ·{' '}
                            {link.recipientSubscriptionPaid
                              ? t.bothDevicesActiveBadge
                              : t.waitingForPartnerSub}
                          </span>
                        </p>
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            readOnly
                            value={personalUrl}
                            className="flex-1 h-10 px-3 rounded-xl bg-slate-950 border border-white/15 font-mono-num text-xs text-slate-200"
                          />
                          <button
                            type="button"
                            onClick={() => void handleCopyDualLink(link.id)}
                            className="min-h-10 px-4 rounded-xl bg-emerald-500 text-slate-950 font-bold text-xs inline-flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            {copiedDualLinkId === link.id
                              ? <Check className="w-3.5 h-3.5" />
                              : <Copy className="w-3.5 h-3.5" />}
                            <span>
                              {copiedDualLinkId === link.id ? t.linkCopied : t.copyPersonalGiftLink}
                            </span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {dualRecipients.map((recipient, index) => (
                <div
                  key={index}
                  className="p-3 rounded-2xl bg-slate-950/45 border border-white/10 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-amber-200">
                      {t.recipientNameLabel} {index + 1}
                    </p>
                    {dualRecipients.length > 1 && (
                      <button
                        type="button"
                        disabled={dualBusy}
                        onClick={() =>
                          setDualRecipients((current) =>
                            current.filter((_, currentIndex) => currentIndex !== index),
                          )
                        }
                        aria-label={`Remove ${t.recipientNameLabel.toLowerCase()} ${index + 1}`}
                        className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 cursor-pointer"
                      >
                        ×
                      </button>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        {t.recipientNameLabel}
                      </label>
                      <input
                        type="text"
                        disabled={dualBusy}
                        value={recipient.recipientLabel}
                        onChange={(e) =>
                          updateDualRecipient(index, { recipientLabel: e.target.value })
                        }
                        maxLength={60}
                        placeholder={t.recipientNamePlaceholder}
                        className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        {t.recipientCountryLabel}
                      </label>
                      <select
                        disabled={dualBusy}
                        value={recipient.recipientCountryCode}
                        onChange={(e) => {
                          updateDualRecipient(index, { recipientCountryCode: e.target.value });
                        }}
                        className="w-full h-11 px-3 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
                      >
                        {countryCatalog.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        {t.recipientCityLabel}
                      </label>
                      <input
                        type="text"
                        disabled={dualBusy}
                        value={recipient.recipientCity}
                        onChange={(e) =>
                          updateDualRecipient(index, { recipientCity: e.target.value })
                        }
                        maxLength={80}
                        placeholder={t.recipientCityLabel}
                        className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        {t.dedicationNoteLabel}
                      </label>
                      <input
                        type="text"
                        disabled={dualBusy}
                        value={recipient.note}
                        onChange={(e) => updateDualRecipient(index, { note: e.target.value })}
                        maxLength={240}
                        placeholder={t.dedicationNotePlaceholder}
                        className="w-full h-11 px-3.5 rounded-xl bg-slate-950 border border-white/15 text-sm text-white focus:outline-none focus:border-amber-400"
                      />
                    </div>
                  </div>
                </div>
              ))}

              <button
                type="button"
                disabled={dualBusy}
                onClick={addDualRecipient}
                className="min-h-10 px-3 py-2 rounded-xl bg-amber-400/15 border border-amber-400/35 text-xs font-semibold text-amber-200 cursor-pointer disabled:opacity-60"
              >
                {t.addAnotherPersonLine}
              </button>

              <div className="p-3.5 rounded-2xl bg-slate-950/70 border border-white/10 space-y-2.5">
                <label className="flex items-start gap-2.5 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowDualSenderName}
                    onChange={(e) => {
                      setAllowDualSenderName(e.target.checked);
                      if (e.target.checked && !dualSenderName.trim() && user?.displayName) {
                        setDualSenderName(user.displayName.split(' ')[0].slice(0, 28));
                      }
                    }}
                    className="mt-0.5 accent-amber-400 w-4 h-4"
                  />
                  <span>{t.permissionDualSenderName}</span>
                </label>
                <p className="text-[11px] text-slate-400">{t.connectionPrivacyHint}</p>
                {allowDualSenderName && (
                  <input
                    type="text"
                    value={dualSenderName}
                    onChange={(e) => setDualSenderName(e.target.value)}
                    maxLength={32}
                    placeholder={t.dualSenderNamePlaceholder}
                    className="w-full sm:w-72 h-10 px-3 rounded-xl bg-slate-900 border border-amber-400/40 text-xs text-white focus:outline-none focus:border-amber-400"
                  />
                )}
              </div>
            </>
          )}
        </div>

        {(paymentError || dualError) && (
          <div className="p-4 rounded-xl bg-red-950/50 border border-red-400/35 flex items-start gap-2.5 text-xs text-red-200">
            <AlertTriangle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p>{paymentError || dualError}</p>
              <button
                type="button"
                onClick={() => {
                  setPaymentError(null);
                  setDualError(null);
                }}
                className="mt-2 inline-flex items-center gap-1 text-amber-300 font-semibold hover:underline cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" /> {t.close}
              </button>
            </div>
          </div>
        )}

        {isPaidParticipant ? (
          <button
            type="button"
            disabled={dualBusy}
            onClick={handleConnectDualWithActivePlan}
            className="gold-cta-btn w-full min-h-12 py-3.5 px-5 rounded-xl font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <HeartHandshake className="w-4 h-4" />
            <span>
              {dualBusy
                ? t.creatingDualStar
                : PAYMENTS_TEMPORARILY_DISABLED
                  ? 'Connect on Earth · Free'
                  : t.connectWithActivePlanBtn}
            </span>
          </button>
        ) : PAYMENTS_TEMPORARILY_DISABLED ? (
          <button
            type="button"
            disabled={paymentBusy || dualBusy || Boolean(participant?.suspended)}
            onClick={() => handleConnectWithoutPayment('plan')}
            className="gold-cta-btn w-full min-h-12 py-3.5 px-5 rounded-xl font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
          >
            <HeartHandshake className="w-4 h-4" />
            <span>
              {paymentBusy || dualBusy
                ? t.creatingDualStar
                : user
                  ? 'Connect on Earth · Free'
                  : t.signInWithGoogle}
            </span>
          </button>
        ) : anyGatewayReady ? (
          <div className="space-y-3">
            <p className="text-xs text-slate-300">
              {formatCountryPrice(selectedCountry)} ({selectedCountry.currency})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {selectedCountry.code === 'IN' ? (
                <>
                  {settings.razorpayEnabled && gatewayStatus.razorpayConfigured && (
                    <button
                      type="button"
                      disabled={paymentBusy}
                      onClick={() => handleUnifiedRazorpayCheckout('plan')}
                      className="gold-cta-btn min-h-12 py-3.5 px-5 rounded-xl font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <Shield className="w-4 h-4" />
                      <span>
                        {paymentBusy
                          ? t.connectingPayment
                          : user
                            ? `${t.payViaUpi} (${formatCountryPriceShort(selectedCountry)})`
                            : `${t.signInAndPayUpi} (${formatCountryPriceShort(selectedCountry)})`}
                      </span>
                    </button>
                  )}

                  {settings.stripeEnabled && gatewayStatus.stripeConfigured && (
                    <button
                      type="button"
                      disabled={paymentBusy}
                      onClick={() => handleUnifiedStripeCheckout('plan')}
                      className="min-h-12 py-3.5 px-5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-white/15 text-slate-100 font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <CreditCard className="w-4 h-4 text-amber-300" />
                      <span>
                        {paymentBusy
                          ? t.connectingPayment
                          : user
                            ? `${t.payByCard} (${formatCountryPriceShort(selectedCountry)})`
                            : `${t.signInAndPay} (${formatCountryPriceShort(selectedCountry)})`}
                      </span>
                    </button>
                  )}
                </>
              ) : (
                <>
                  {settings.stripeEnabled && gatewayStatus.stripeConfigured && (
                    <button
                      type="button"
                      disabled={paymentBusy}
                      onClick={() => handleUnifiedStripeCheckout('plan')}
                      className="gold-cta-btn min-h-12 py-3.5 px-5 rounded-xl font-display font-bold text-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      <CreditCard className="w-4 h-4" />
                      <span>
                        {paymentBusy
                          ? t.connectingPayment
                          : user
                            ? `${t.payByCardWallet} (${formatCountryPriceShort(selectedCountry)})`
                            : `${t.signInAndPay} (${formatCountryPriceShort(selectedCountry)})`}
                      </span>
                    </button>
                  )}

                  {settings.razorpayEnabled && gatewayStatus.razorpayConfigured && (
                    <button
                      type="button"
                      disabled={paymentBusy}
                      onClick={() => handleUnifiedRazorpayCheckout('plan')}
                      className="min-h-12 py-3.5 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-display font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <Shield className="w-4 h-4" />
                      <span>
                        {paymentBusy
                          ? t.connectingPayment
                          : user
                            ? `${t.sealViaRazorpay} (${formatCountryPriceShort(selectedCountry)})`
                            : `${t.signInAndPay} (${formatCountryPriceShort(selectedCountry)})`}
                      </span>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-2xl bg-amber-950/35 border border-amber-400/30 text-xs text-amber-100 space-y-1.5">
            <div className="flex items-center gap-2 font-semibold text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>Payment Gateway Credentials Required</span>
            </div>
            <p className="text-slate-300">
              Your wish & 9:16 Share Card work right away above. Paid checkout activates automatically once <span className="font-mono-num text-amber-200">STRIPE_SECRET_KEY</span> or <span className="font-mono-num text-amber-200">RAZORPAY_KEY_ID</span> / <span className="font-mono-num text-amber-200">RAZORPAY_KEY_SECRET</span> is configured in Secrets.
            </p>
          </div>
        )}

        <div className="flex items-center justify-between text-xs text-slate-400">
          <span>{t.serverVerifiedNoSub}</span>
          <button
            type="button"
            onClick={onOpenRefundPolicy}
            className="text-amber-300 hover:underline cursor-pointer"
          >
            {t.refundPolicy}
          </button>
        </div>
      </section>

      {isPaidParticipant && (
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => onNavigate('my-wish')}
            className="px-6 py-3 rounded-xl bg-slate-900 border border-amber-400/35 text-xs font-semibold text-amber-300 hover:bg-slate-800 cursor-pointer"
          >
            {t.viewCertificateAllStars}
          </button>
        </div>
      )}
    </div>
  );
}
