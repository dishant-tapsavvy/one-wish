import { useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import { Clock, ExternalLink, Globe, Lock, MapPin, Share2, Sparkles, X } from 'lucide-react';
import EarthGlobe from './EarthGlobe.tsx';
import AnimatedCounter from './AnimatedCounter.tsx';
import {
  DEFAULT_GLOBAL_SETTINGS,
  PAYMENTS_TEMPORARILY_DISABLED,
  blurCoordinates,
  createConnectionRequest,
  respondToConnectionRequest,
  subscribeToConnectionRequests,
  updateDotNameConsent,
  wishCodeToLookupId,
} from '../lib/onewish-service.ts';
import { computeSphericalMidpoint } from '../lib/world-geography.ts';
import { distanceBetweenCoordinatesKm, MIN_CONNECTION_DISTANCE_KM } from '../lib/geo-distance.ts';
import { getLocalNewYear2027Timestamp } from '../lib/event-time.ts';
import {
  DEFAULT_COUNTRY_CATALOG,
  formatCountryPrice,
  type CountryConfig,
  type DraftWish,
  type DualArc,
  type DualStarLink,
  type EarthShare,
  type ConnectionRequest,
  type EarthMarker,
  type GlobalSettings,
  type GlobalStats,
  type NavTab,
  type Participant,
  type SupportedLang,
  type ViralSpotContext,
  type Wish,
} from '../types/onewish.ts';
import type { TranslationBundle } from '../i18n/translations.ts';

interface HomeViewProps {
  user: User | null;
  stats: GlobalStats;
  settings: GlobalSettings;
  markers: EarthMarker[];
  participant: Participant | null;
  myWish: Wish | null;
  draftWish: DraftWish | null;
  dualLinks: DualStarLink[];
  dualArcs: DualArc[];
  liveCurrentCoords: { lat: number; lng: number } | null;
  liveCurrentCity: string;
  goldenAuraActive: boolean;
  viralSpot: ViralSpotContext | null;
  incomingDualStatus: 'pending' | 'loading' | 'unavailable' | null;
  onDismissViralSpot: () => void;
  onSignIn: () => void;
  onParticipantUpdated: (p: Participant) => void;
  selectedCountry: CountryConfig;
  countryCatalog: CountryConfig[];
  onChangeCountry: (country: CountryConfig) => void;
  language: SupportedLang;
  wishCode?: string;
  freeReferralCode?: string;
  onRecordShare?: () => void;
  serverNowMs: number;
  celebrationActive: boolean;
  wishLaunchCount: number;
  onNavigate: (tab: NavTab) => void;
  onOpenLegal: (section: 'privacy' | 'terms' | 'refund' | 'contact') => void;
  t: TranslationBundle;
  sharedEarth: EarthShare | null;
}

const WORLD_CLOCK_CITIES = [
  { label: 'Local Midnight', tz: 'UTC' },
  { label: 'New Delhi (IST)', tz: 'Asia/Kolkata' },
  { label: 'London (GMT)', tz: 'Europe/London' },
  { label: 'New York (EST)', tz: 'America/New_York' },
  { label: 'Dubai (GST)', tz: 'Asia/Dubai' },
  { label: 'Tokyo (JST)', tz: 'Asia/Tokyo' },
  { label: 'Sydney (AEDT)', tz: 'Australia/Sydney' },
  { label: 'São Paulo (BRT)', tz: 'America/Sao_Paulo' },
];

export default function HomeView({
  user,
  stats,
  settings,
  markers,
  participant,
  myWish,
  draftWish,
  dualLinks,
  dualArcs,
  liveCurrentCoords,
  liveCurrentCity,
  goldenAuraActive,
  viralSpot,
  incomingDualStatus,
  onDismissViralSpot,
  onSignIn,
  onParticipantUpdated,
  selectedCountry,
  countryCatalog,
  onChangeCountry,
  language,
  wishCode,
  freeReferralCode,
  onRecordShare,
  serverNowMs,
  celebrationActive,
  wishLaunchCount,
  onNavigate,
  onOpenLegal,
  t,
  sharedEarth,
}: HomeViewProps) {
  const [showWorldClocks, setShowWorldClocks] = useState(false);
  const [selectedBeaconNotice, setSelectedBeaconNotice] = useState<string | null>(null);
  const [selectedBeacon, setSelectedBeacon] = useState<EarthMarker | null>(null);
  const [connectionRequests, setConnectionRequests] = useState<ConnectionRequest[]>([]);
  const [requestMessage, setRequestMessage] = useState('');
  const [requestError, setRequestError] = useState<string | null>(null);
  const [requestBusy, setRequestBusy] = useState(false);
  const [recipientName, setRecipientName] = useState('');
  const [shareCopied, setShareCopied] = useState(false);
  const [dismissedNameBanner, setDismissedNameBanner] = useState(false);
  const [savingHomeName, setSavingHomeName] = useState(false);

  useEffect(() => {
    if (!user) {
      setConnectionRequests([]);
      return undefined;
    }
    return subscribeToConnectionRequests(
      user.uid,
      setConnectionRequests,
      (error) => setRequestError(error.message),
    );
  }, [user]);

  const eventTargetMs = useMemo(() => {
    return getLocalNewYear2027Timestamp();
  }, []);

  const countdown = useMemo(() => {
    const diff = Math.max(0, eventTargetMs - serverNowMs);
    const totalSeconds = Math.floor(diff / 1000);
    const days = Math.floor(totalSeconds / 86400);
    const hours = Math.floor((totalSeconds % 86400) / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return { days, hours, minutes, seconds, reached: diff <= 0 };
  }, [eventTargetMs, serverNowMs]);

  const isCelebration = celebrationActive || countdown.reached;
  const incomingRequests = useMemo(
    () => connectionRequests.filter((request) => request.recipientUid === user?.uid),
    [connectionRequests, user?.uid],
  );
  const sentRequests = useMemo(
    () => connectionRequests.filter((request) => request.senderUid === user?.uid),
    [connectionRequests, user?.uid],
  );
  const requestArcs = useMemo<DualArc[]>(
    () =>
      connectionRequests
        .filter((request) =>
          request.status === 'accepted' &&
          request.recipientLat !== undefined &&
          request.recipientLng !== undefined &&
          (request.senderUid === user?.uid || request.recipientUid === user?.uid),
        )
        .map((request) => ({
          fromLat: request.senderLat,
          fromLng: request.senderLng,
          toLat: request.recipientLat!,
          toLng: request.recipientLng!,
          ...(request.senderName ? { senderLabel: request.senderName } : {}),
          ...(request.recipientName ? { label: request.recipientName, recipientShowName: true } : {}),
        })),
    [connectionRequests, user?.uid],
  );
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
  const isPaidMember = Boolean(
    (participant && participant.paymentStatus === 'paid' && !participant.suspended) ||
      unlockedDualLinks.length > 0,
  );
  const suggestedMemberName = useMemo(() => {
    const raw =
      participant?.publicDotName ||
      draftWish?.publicDotName ||
      user?.displayName?.split(' ')[0] ||
      '';
    return raw.trim().slice(0, 28);
  }, [participant?.publicDotName, draftWish?.publicDotName, user?.displayName]);

  const showPaidNamePrompt = Boolean(
    user &&
      participant &&
      participant.paymentStatus === 'paid' &&
      !participant.suspended &&
      !participant.nameOnGlobeConsent &&
      suggestedMemberName &&
      !dismissedNameBanner,
  );

  const userBeacon = useMemo(() => {
    const permittedName =
      participant?.nameOnGlobeConsent && (participant?.publicDotName || suggestedMemberName)
        ? (participant.publicDotName || suggestedMemberName)
        : draftWish?.allowNameOnGlobe && draftWish?.publicDotName
          ? draftWish.publicDotName
          : undefined;

    if (liveCurrentCoords && (isPaidMember || draftWish || participant?.locationSharingEnabled)) {
      return {
        lat: liveCurrentCoords.lat,
        lng: liveCurrentCoords.lng,
        ...(permittedName ? { displayName: permittedName } : {}),
      };
    }

    if (
      participant &&
      (participant.locationSharingEnabled || participant.paymentStatus === 'paid') &&
      participant.approxLat !== undefined &&
      participant.approxLng !== undefined
    ) {
      return {
        lat: participant.approxLat,
        lng: participant.approxLng,
        ...(permittedName ? { displayName: permittedName } : {}),
      };
    }

    if (draftWish) {
      return {
        lat: draftWish.approxLat,
        lng: draftWish.approxLng,
        ...(permittedName ? { displayName: permittedName } : {}),
      };
    }

    if (isPaidMember) {
      return {
        lat: selectedCountry.lat,
        lng: selectedCountry.lng,
        ...(permittedName ? { displayName: permittedName } : {}),
      };
    }
    return null;
  }, [
    participant,
    draftWish,
    liveCurrentCoords,
    isPaidMember,
    suggestedMemberName,
    selectedCountry.lat,
    selectedCountry.lng,
  ]);
  const globeMarkers = useMemo(
    () => sharedEarth ? [] : markers.filter((marker) => marker.uid !== user?.uid),
    [markers, user?.uid, sharedEarth],
  );

  const globeUserMarker = useMemo(
    () =>
      sharedEarth
        ? {
            lat: sharedEarth.fromLat,
            lng: sharedEarth.fromLng,
            ...(sharedEarth.fromName ? { displayName: sharedEarth.fromName } : {}),
          }
        : userBeacon,
    [sharedEarth, userBeacon],
  );
  const focusCoords = useMemo(() => {
    if (sharedEarth) {
      return computeSphericalMidpoint(
        sharedEarth.fromLat,
        sharedEarth.fromLng,
        sharedEarth.toLat,
        sharedEarth.toLng,
      );
    }
    if (viralSpot?.dualLink && incomingDualUnlocked) {
      return computeSphericalMidpoint(
        viralSpot.dualLink.fromLat,
        viralSpot.dualLink.fromLng,
        viralSpot.dualLink.toLat,
        viralSpot.dualLink.toLng,
      );
    }
    if (viralSpot) {
      return { lat: viralSpot.lat, lng: viralSpot.lng };
    }
    if (dualArcs.length > 0) {
      return computeSphericalMidpoint(
        dualArcs[0].fromLat,
        dualArcs[0].fromLng,
        dualArcs[0].toLat,
        dualArcs[0].toLng,
      );
    }
    return null;
  }, [viralSpot, incomingDualUnlocked, dualArcs, sharedEarth]);

  const handleSendConnectionRequest = async () => {
    if (!user || !selectedBeacon) return;
    if (selectedBeacon.uid === user.uid) {
      setRequestError('You cannot connect to your own dot.');
      return;
    }
    setRequestBusy(true);
    setRequestError(null);
    try {
      const rawLat = liveCurrentCoords?.lat ?? participant?.approxLat ?? draftWish?.approxLat ?? selectedCountry.lat;
      const rawLng = liveCurrentCoords?.lng ?? participant?.approxLng ?? draftWish?.approxLng ?? selectedCountry.lng;
      const alreadyApproximate =
        !liveCurrentCoords &&
        ((typeof participant?.approxLat === 'number' &&
          typeof participant.approxLng === 'number') ||
          (typeof draftWish?.approxLat === 'number' &&
            typeof draftWish.approxLng === 'number'));
      const location = alreadyApproximate
        ? { approxLat: rawLat, approxLng: rawLng }
        : blurCoordinates(rawLat, rawLng);
      const senderName = participant?.nameOnGlobeConsent
        ? (participant.publicDotName || user.displayName?.split(' ')[0])
        : undefined;
      await createConnectionRequest({
        senderUid: user.uid,
        ...(senderName ? { senderName } : {}),
        senderCity: liveCurrentCity || participant?.approxCity || draftWish?.city || selectedCountry.city,
        senderCountryCode: participant?.countryCode || draftWish?.countryCode || selectedCountry.code,
        senderLat: location.approxLat,
        senderLng: location.approxLng,
        recipientUid: selectedBeacon.uid,
        message: requestMessage,
      });
      setRequestMessage('');
      setSelectedBeaconNotice('Connection request sent.');
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'Could not send the connection request.');
    } finally {
      setRequestBusy(false);
    }
  };

  const handleRespondToRequest = async (
    request: ConnectionRequest,
    action: 'accepted' | 'declined' | 'blocked',
  ) => {
    if (!user) return;
    setRequestBusy(true);
    setRequestError(null);
    try {
      const rawLat = liveCurrentCoords?.lat ?? participant?.approxLat ?? draftWish?.approxLat ?? selectedCountry.lat;
      const rawLng = liveCurrentCoords?.lng ?? participant?.approxLng ?? draftWish?.approxLng ?? selectedCountry.lng;
      const alreadyApproximate =
        !liveCurrentCoords &&
        ((typeof participant?.approxLat === 'number' &&
          typeof participant.approxLng === 'number') ||
          (typeof draftWish?.approxLat === 'number' &&
            typeof draftWish.approxLng === 'number'));
      const location = alreadyApproximate
        ? { approxLat: rawLat, approxLng: rawLng }
        : blurCoordinates(rawLat, rawLng);
      await respondToConnectionRequest({
        requestId: request.id,
        uid: user.uid,
        action,
        ...(action === 'accepted'
          ? {
              recipientName: recipientName.trim() || user.displayName?.split(' ')[0] || '',
              recipientCity: liveCurrentCity || participant?.approxCity || draftWish?.city || selectedCountry.city,
              recipientCountryCode: participant?.countryCode || draftWish?.countryCode || selectedCountry.code,
              recipientLat: location.approxLat,
              recipientLng: location.approxLng,
            }
          : {}),
      });
      setRecipientName('');
    } catch (error) {
      setRequestError(error instanceof Error ? error.message : 'Could not update the connection request.');
    } finally {
      setRequestBusy(false);
    }
  };

  const handleGrantPaidNameOnGlobe = async () => {
    if (!user || !participant || !suggestedMemberName || savingHomeName) return;
    setSavingHomeName(true);
    try {
      const res = await updateDotNameConsent({
        uid: user.uid,
        participant,
        allowNameOnGlobe: true,
        publicDotName: suggestedMemberName,
        hasWish: Boolean(myWish),
      });
      onParticipantUpdated({
        ...participant,
        nameOnGlobeConsent: res.nameOnGlobeConsent,
        publicDotName: res.publicDotName,
        updatedAt: new Date().toISOString(),
      });
      setDismissedNameBanner(true);
    } finally {
      setSavingHomeName(false);
    }
  };

  const personalShareUrl = useMemo(() => {
    const url = new URL(window.location.origin);
    if (draftWish || participant?.approxLat !== undefined) {
      const lat = participant?.approxLat ?? draftWish?.approxLat ?? selectedCountry.lat;
      const lng = participant?.approxLng ?? draftWish?.approxLng ?? selectedCountry.lng;
      const city = participant?.approxCity || draftWish?.city || selectedCountry.city;
      const cc = participant?.countryCode || draftWish?.countryCode || selectedCountry.code;
      url.searchParams.set('spot', `${lat.toFixed(2)},${lng.toFixed(2)}`);
      url.searchParams.set('city', city);
      url.searchParams.set('country', cc);
      if (draftWish?.wishNumber) url.searchParams.set('wish_num', String(draftWish.wishNumber));
    }
    const ref = wishCode || participant?.referralCode || freeReferralCode;
    if (ref) url.searchParams.set('ref', wishCodeToLookupId(ref));
    return url.toString();
  }, [draftWish, participant, selectedCountry, wishCode, freeReferralCode]);

  const globeArcs = useMemo<DualArc[]>(
    () => sharedEarth
      ? [{
          fromLat: sharedEarth.fromLat,
          fromLng: sharedEarth.fromLng,
          toLat: sharedEarth.toLat,
          toLng: sharedEarth.toLng,
          ...(sharedEarth.fromName ? { senderLabel: sharedEarth.fromName } : {}),
          ...(sharedEarth.toName ? { label: sharedEarth.toName, recipientShowName: true } : {}),
        }]
      : [...dualArcs, ...requestArcs],
    [sharedEarth, dualArcs, requestArcs],
  );
  const earthShareUrl = useMemo(() => {
    if (sharedEarth) return window.location.href;
    if (!userBeacon) return personalShareUrl;
    const arc = globeArcs.find((item) =>
      distanceBetweenCoordinatesKm(userBeacon.lat, userBeacon.lng, item.fromLat, item.fromLng) <=
        MIN_CONNECTION_DISTANCE_KM ||
      distanceBetweenCoordinatesKm(userBeacon.lat, userBeacon.lng, item.toLat, item.toLng) <=
        MIN_CONNECTION_DISTANCE_KM,
    );
    if (!arc) return personalShareUrl;
    const userAtFrom =
      distanceBetweenCoordinatesKm(userBeacon.lat, userBeacon.lng, arc.fromLat, arc.fromLng) <=
      MIN_CONNECTION_DISTANCE_KM;
    const fromName = userAtFrom ? userBeacon.displayName : arc.senderLabel;
    const toName = userAtFrom
      ? arc.recipientShowName ? arc.label : undefined
      : userBeacon.displayName;
    const share: EarthShare = {
      fromLat: arc.fromLat,
      fromLng: arc.fromLng,
      toLat: arc.toLat,
      toLng: arc.toLng,
      ...(fromName ? { fromName } : {}),
      ...(toName ? { toName } : {}),
    };
    const url = new URL(window.location.origin);
    url.searchParams.set('earth', JSON.stringify(share));
    return url.toString();
  }, [sharedEarth, userBeacon, globeArcs, personalShareUrl]);

  const whatsappHref = useMemo(() => {
    const message = `${t.whatsappSharePrompt} ${personalShareUrl}`;
    return `https://wa.me/?text=${encodeURIComponent(message)}`;
  }, [t.whatsappSharePrompt, personalShareUrl]);

  // Only allow admin English headline override when language === 'en' and customized
  const resolvedHeadline = useMemo(() => {
    if (isCelebration) return t.worldHasConnected;
    if (
      language === 'en' &&
      settings.eventHeadline &&
      settings.eventHeadline !== DEFAULT_GLOBAL_SETTINGS.eventHeadline
    ) {
      return settings.eventHeadline;
    }
    return t.heroHeadline;
  }, [isCelebration, language, settings.eventHeadline, t.heroHeadline, t.worldHasConnected]);

  const resolvedSubtext = useMemo(() => {
    if (isCelebration) return t.celebrationBody;
    if (
      language === 'en' &&
      settings.eventSubtext &&
      settings.eventSubtext !== DEFAULT_GLOBAL_SETTINGS.eventSubtext
    ) {
      return settings.eventSubtext;
    }
    return t.heroSubtext;
  }, [isCelebration, language, settings.eventSubtext, t.heroSubtext, t.celebrationBody]);

  const handleShareSite = async () => {
    const text = `${t.whatsappSharePrompt}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'WISH TOGETHER', text, url: personalShareUrl });
        onRecordShare?.();
        return;
      } catch {
        // Fallback to copy
      }
    }
    try {
      await navigator.clipboard.writeText(personalShareUrl);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2500);
      onRecordShare?.();
    } catch {
      // Ignore
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 pt-4 sm:pt-6 pb-36 sm:pb-32 flex flex-col items-center text-center">
      {/* 3. Tagline */}
      <p className="font-display text-[11px] sm:text-sm font-semibold tracking-[0.22em] sm:tracking-[0.26em] text-amber-300/95">
        {t.tagline}
      </p>

      {/* 4. Main Headline */}
      <h1
        className="mt-2 sm:mt-3 font-display text-2xl sm:text-5xl lg:text-[52px] font-bold tracking-tight text-white max-w-3xl leading-[1.14]"
        style={{ textWrap: 'balance' }}
      >
        {resolvedHeadline}
      </h1>

      {/* 5. Short Emotional Introduction */}
      <p className="mt-2.5 sm:mt-3.5 text-xs sm:text-base text-slate-300/90 max-w-2xl leading-relaxed">
        {resolvedSubtext}
      </p>

      {wishCode && (
        <button
          type="button"
          onClick={() => onNavigate('my-wish')}
          className="mt-3 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-slate-900/85 border border-amber-400/40 hover:border-amber-400/70 text-xs transition-colors cursor-pointer"
        >
          <span className="text-slate-300">{t.uniqueWishCodeLabel}:</span>
          <span className="font-mono-num font-bold text-amber-300">{wishCode}</span>
        </button>
      )}

      {/* Paid Member 1-Tap Permission Banner to show name on Home 3D Globe & Story Card */}
      {showPaidNamePrompt && (
        <div className="w-full max-w-2xl mt-4 p-3.5 sm:p-4 rounded-2xl bg-amber-950/50 border border-amber-400/45 flex flex-col sm:flex-row items-center justify-between gap-3 text-left">
          <p className="text-xs sm:text-sm text-amber-100">
            {t.paidMemberShowNamePrompt}{' '}
            <strong className="text-amber-300">({suggestedMemberName})</strong>
          </p>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={savingHomeName}
              onClick={() => void handleGrantPaidNameOnGlobe()}
              className="min-h-9 px-3.5 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {t.yesShowMyName}
            </button>
            <button
              type="button"
              onClick={() => setDismissedNameBanner(true)}
              className="min-h-9 px-3 py-1.5 rounded-xl bg-slate-900 border border-white/15 text-slate-300 text-xs font-medium cursor-pointer"
            >
              {t.keepAnonymous}
            </button>
          </div>
        </div>
      )}

      {/* Step 3 Curiosity & FOMO Trigger / Mutual Dual Star Subscription Gate */}
      {(viralSpot || incomingDualStatus) && (
        <div className="w-full max-w-2xl mt-4 p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-slate-900/90 to-emerald-500/15 border border-amber-400/45 text-left relative">
          <button
            type="button"
            onClick={onDismissViralSpot}
            aria-label={t.close}
            className="absolute top-3 right-3 text-slate-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
          <div className="flex items-start gap-3 pr-6">
            {(incomingDualStatus || (viralSpot?.dualLink && !incomingDualUnlocked)) ? (
              <Lock className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
            ) : (
              <MapPin className="w-5 h-5 text-emerald-300 shrink-0 mt-0.5" />
            )}
            <div className="flex-1">
              <p className="font-display text-sm sm:text-base font-bold text-white">
                {incomingDualStatus ? (
                  incomingDualStatus === 'unavailable'
                    ? 'This connection invitation is unavailable'
                    : 'A friend sent you a connection invitation'
                ) : viralSpot?.dualLink ? (
                  incomingDualUnlocked ? (
                    t.dualBannerConnected
                      .replace('{from}', viralSpot.dualLink.senderCity)
                      .replace('{to}', viralSpot.dualLink.recipientCity)
                      .replace('{name}', viralSpot.dualLink.recipientLabel)
                  ) : (
                    t.incomingDualGateTitle
                      .replace(
                        '{from}',
                        viralSpot.dualLink.senderLabel || viralSpot.dualLink.senderCity,
                      )
                      .replace('{city}', viralSpot.dualLink.senderCity)
                  )
                ) : viralSpot ? (
                  t.someoneInCitySentWish.replace('{city}', viralSpot.city)
                ) : null}
              </p>

              {incomingDualStatus === 'unavailable' ? (
                <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                  Ask your friend to share a new invitation link.
                </p>
              ) : incomingDualStatus === 'pending' ? (
                <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                  {user
                    ? 'Opening your invitation…'
                    : 'Sign in to open and accept this connection.'}
                </p>
              ) : incomingDualStatus === 'loading' ? (
                <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                  Opening your invitation…
                </p>
              ) : viralSpot?.dualLink && !incomingDualUnlocked ? (
                <p className="mt-1.5 text-xs text-slate-300 leading-relaxed">
                  {PAYMENTS_TEMPORARILY_DISABLED
                    ? 'Sign in to connect this line for free.'
                    : t.incomingDualGateDesc.replace('{price}', formatCountryPrice(selectedCountry))}
                </p>
              ) : null}

              {viralSpot?.dualLink?.note && incomingDualUnlocked && (
                <p className="mt-1 text-xs text-amber-200 italic">“{viralSpot.dualLink.note}”</p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-3">
                {incomingDualStatus === 'pending' && !user ? (
                  <button
                    type="button"
                    onClick={onSignIn}
                    className="gold-cta-btn min-h-10 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                  >
                    Sign in to accept
                  </button>
                ) : incomingDualStatus === 'pending' || incomingDualStatus === 'loading' ? (
                  <button
                    type="button"
                    disabled
                    className="gold-cta-btn min-h-10 px-4 py-2 rounded-xl text-xs font-bold opacity-70"
                  >
                    Opening invitation…
                  </button>
                ) : incomingDualStatus === 'unavailable' ? null : (
                  <>
                    <button
                      type="button"
                      onClick={() => onNavigate('one-wish')}
                      className="gold-cta-btn min-h-10 px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
                    >
                      {viralSpot?.dualLink
                        ? incomingDualUnlocked
                          ? t.addMatchingWish
                          : PAYMENTS_TEMPORARILY_DISABLED
                            ? 'Sign in to connect for free'
                            : t.activateDualStarBtn
                        : t.lightUpCityNow}
                    </button>
                    {viralSpot?.wishNumber && !viralSpot.dualLink && (
                      <span className="font-mono-num text-xs text-emerald-300">
                        {t.canvasWishWord} #{viralSpot.wishNumber.toLocaleString()} · {viralSpot.city}
                      </span>
                    )}
                  </>
                )}
                {requestError && <p role="alert" className="text-xs text-rose-300">{requestError}</p>}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6 & 7. Large Floating 3D Earth + Real Glowing Participant Lights + Dual Star Arcs */}
      <div className="w-full mt-2 sm:mt-4">
        <EarthGlobe
          markers={globeMarkers}
          userMarker={globeUserMarker}
          dualArcs={globeArcs}
          shareUrl={earthShareUrl}
          goldenAuraActive={goldenAuraActive}
          focusSpot={focusCoords}
          wishLaunchCount={wishLaunchCount}
          celebrationActive={isCelebration}
          onSelectMarker={(m) => {
            setSelectedBeacon(m);
            setRequestError(null);
            setSelectedBeaconNotice(
              m.publicName
                ? `${m.publicName} · ${m.countryCode}`
                : `${t.participantBeaconLabel} (${m.countryCode})`,
            );
          }}
          t={t}
        />
        {selectedBeaconNotice && (
          <div className="mt-2 p-3 rounded-xl bg-slate-950/80 border border-white/10 space-y-2">
            <p className="text-xs text-emerald-300/90">{selectedBeaconNotice}</p>
            {user ? (
              selectedBeacon?.uid !== user.uid ? (
                <>
                  {sentRequests.find((request) =>
                    request.recipientUid === selectedBeacon?.uid,
                  ) ? (() => {
                    const existing = sentRequests.find((request) =>
                      request.recipientUid === selectedBeacon?.uid,
                    )!;
                    return (
                      <p className="text-xs text-slate-300">
                        Request status: <strong className="text-amber-200">{existing.status}</strong>
                        {existing.status === 'blocked' ? ' · This dot is unavailable.' : ''}
                      </p>
                    );
                  })() : (
                    <>
                      <textarea
                        value={requestMessage}
                        maxLength={300}
                        rows={2}
                        onChange={(event) => setRequestMessage(event.target.value)}
                        placeholder="Add a short message"
                        className="w-full rounded-lg bg-slate-900 border border-white/10 p-2.5 text-xs text-white placeholder:text-slate-500"
                      />
                      <button
                        type="button"
                        disabled={requestBusy}
                        onClick={() => void handleSendConnectionRequest()}
                        className="min-h-9 px-3.5 rounded-lg bg-amber-300 text-slate-950 text-xs font-bold disabled:opacity-60"
                      >
                        {requestBusy ? 'Sending…' : 'Send connection request'}
                      </button>
                    </>
                  )}
                </>
              ) : (
                <p className="text-xs text-slate-400">This is your dot.</p>
              )
            ) : (
              <p className="text-xs text-slate-400">Sign in to send a connection request.</p>
            )}
          </div>
        )}
      </div>

      {incomingRequests.filter((request) => request.status === 'pending').length > 0 && (
        <section className="w-full max-w-xl mt-4 p-4 rounded-2xl bg-slate-950/80 border border-amber-400/25 space-y-3">
          <h2 className="font-display text-sm font-bold text-amber-200">Connection requests</h2>
          {incomingRequests.filter((request) => request.status === 'pending').map((request) => (
            <div key={request.id} className="p-3 rounded-xl bg-slate-900/80 border border-white/10 space-y-3">
              <p className="text-xs text-slate-300">
                <strong className="text-white">{request.senderName || 'Someone'}</strong>
                {' · '} {request.senderCity}
              </p>
              {request.message && (
                <p className="text-sm text-slate-100">“{request.message}”</p>
              )}
              <input
                value={recipientName}
                maxLength={32}
                onChange={(event) => setRecipientName(event.target.value)}
                placeholder="Name shown on the connection (optional)"
                className="w-full h-9 px-3 rounded-lg bg-slate-950 border border-white/10 text-xs text-white placeholder:text-slate-500"
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={requestBusy}
                  onClick={() => void handleRespondToRequest(request, 'accepted')}
                  className="min-h-9 px-3 rounded-lg bg-emerald-300 text-slate-950 text-xs font-bold disabled:opacity-60"
                >
                  Accept
                </button>
                <button
                  type="button"
                  disabled={requestBusy}
                  onClick={() => void handleRespondToRequest(request, 'declined')}
                  className="min-h-9 px-3 rounded-lg bg-slate-800 text-slate-200 text-xs font-bold disabled:opacity-60"
                >
                  Decline
                </button>
                <button
                  type="button"
                  disabled={requestBusy}
                  onClick={() => void handleRespondToRequest(request, 'blocked')}
                  className="min-h-9 px-3 rounded-lg border border-rose-400/40 text-rose-300 text-xs font-bold disabled:opacity-60"
                >
                  Block
                </button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Primary Call-To-Action + One-Tap WhatsApp Chain Prompt */}
      <div className="mt-4 sm:mt-5 w-full max-w-md flex flex-col items-center gap-2.5">
        <button
          type="button"
          onClick={() => onNavigate('one-wish')}
          className="gold-cta-btn w-full min-h-12 py-3.5 sm:py-4 px-7 rounded-2xl font-display text-base sm:text-lg font-extrabold tracking-wide cursor-pointer"
        >
          {t.openMyWish}
        </button>

        <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-2">
          <a
            href={whatsappHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onRecordShare?.()}
            className="min-h-11 px-4 py-2.5 rounded-xl bg-emerald-500/15 border border-emerald-400/45 hover:bg-emerald-500/25 text-emerald-200 font-display font-bold text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <span>{t.shareOnWhatsApp}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>

          <button
            type="button"
            onClick={handleShareSite}
            className="min-h-11 px-4 py-2.5 rounded-xl bg-slate-900/90 border border-white/15 hover:border-amber-400/45 text-slate-200 font-medium text-xs sm:text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Share2 className="w-3.5 h-3.5 text-amber-300" />
            <span>{shareCopied ? t.linkCopied : t.copyWishInviteLink}</span>
          </button>
        </div>

        <p className="mt-1 text-xs sm:text-sm text-slate-400 font-medium tracking-wide">
          {t.somethingBeautiful}
        </p>
      </div>

      {/* 8. Three Live Counters (Real DB Records Only) */}
      <section aria-label="Live Global Statistics" className="w-full max-w-2xl mt-6 grid grid-cols-3 gap-2.5 sm:gap-4">
        <AnimatedCounter value={stats.peopleJoined} label={t.peopleJoined} />
        <AnimatedCounter value={stats.wishesSubmitted} label={t.wishesSubmitted} />
        <AnimatedCounter value={stats.countriesCount} label={t.countriesRepresented} />
      </section>

      {/* 9 & 10. Global Countdown OR 2027 Celebration Experience */}
      {isCelebration ? (
        <section className="w-full max-w-2xl mt-7 p-6 sm:p-8 rounded-3xl bg-gradient-to-b from-amber-500/15 via-slate-900/80 to-emerald-950/30 border border-amber-400/35">
          <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-[0.2em] text-emerald-300">
            <Sparkles className="w-4 h-4 text-amber-300" />
            <span>{t.happyNewYear2027}</span>
          </div>
          <h2 className="mt-3 font-display text-2xl sm:text-3xl font-bold text-amber-300">
            {t.wishSentUniverse}
          </h2>
          <p className="mt-3 text-sm sm:text-base text-slate-200 leading-relaxed">
            {language === 'en' && settings.celebrationMessage
              ? settings.celebrationMessage
              : t.celebrationBody}
          </p>
          {myWish && (
            <div className="mt-5 p-4 rounded-2xl bg-slate-950/75 border border-amber-400/25 text-left space-y-2">
              <p className="text-xs text-amber-300 font-medium">
                {t.canvasMyWishLabel} · {myWish.participantCode || wishCode}
              </p>
              <p className="text-sm sm:text-base text-white italic">“{myWish.text}”</p>
              {myWish.newYearWishText && (
                <p className="text-xs text-emerald-200">
                  <span className="font-semibold text-emerald-300">{t.newYearWishCardBadge}:</span> “{myWish.newYearWishText}”
                </p>
              )}
            </div>
          )}
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('listening')}
              className="gold-cta-btn px-6 py-3 rounded-xl text-sm font-bold cursor-pointer"
            >
              {t.exploreWorldWishes}
            </button>
            {participant && (
              <button
                type="button"
                onClick={() => onNavigate('my-wish')}
                className="px-6 py-3 rounded-xl bg-slate-900 border border-amber-400/40 text-amber-300 text-sm font-semibold hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {t.viewCertAndCard}
              </button>
            )}
          </div>
        </section>
      ) : (
        <section
          aria-label="Global Countdown"
          className="w-full max-w-2xl mt-6 p-5 sm:p-7 rounded-3xl bg-slate-900/50 border border-white/10"
        >
          <p className="font-display text-xs sm:text-sm font-semibold tracking-[0.22em] text-amber-300">
            {t.worldIsWaiting}
          </p>

          <div className="mt-4 grid grid-cols-4 gap-2 sm:gap-4">
            {[
              { val: countdown.days, label: t.days },
              { val: countdown.hours, label: t.hours },
              { val: countdown.minutes, label: t.minutes },
              { val: countdown.seconds, label: t.seconds },
            ].map((unit) => (
              <div
                key={unit.label}
                className="py-3 px-2 rounded-2xl bg-[#040a18]/90 border border-white/8 flex flex-col items-center"
              >
                <span className="font-mono-num text-2xl sm:text-4xl font-bold text-white">
                  {String(unit.val).padStart(2, '0')}
                </span>
                <span className="mt-1 text-[10px] sm:text-[11px] font-medium tracking-[0.14em] text-slate-400">
                  {unit.label}
                </span>
              </div>
            ))}
          </div>

          {/* Local midnight across the visitor's country */}
          <div className="mt-5 pt-4 border-t border-white/8 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-300">
            <div className="flex flex-col sm:items-start gap-0.5">
              <span className="text-slate-400">Local Midnight</span>
              <span className="font-mono-num text-amber-200 font-medium">
                1 Jan 2027 · 12:00 AM
              </span>
            </div>

            <div className="flex flex-col sm:items-end gap-1">
              <div className="flex items-center gap-2">
                <span className="text-slate-400">{t.localTimeLabel}:</span>
                <select
                  aria-label={t.localTimeLabel}
                  value={selectedCountry.code}
                  onChange={(e) => {
                    const found = (countryCatalog.length ? countryCatalog : DEFAULT_COUNTRY_CATALOG).find(
                      (c) => c.code === e.target.value,
                    );
                    if (found) onChangeCountry(found);
                  }}
                  className="bg-slate-950 border border-white/15 rounded-md px-2 py-1 text-xs text-slate-100 focus:outline-none focus:border-amber-400"
                >
                  {(countryCatalog.length ? countryCatalog : DEFAULT_COUNTRY_CATALOG).map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <span className="font-mono-num text-emerald-300 font-medium">
                1 Jan 2027 · 12:00 AM ({selectedCountry.timezone})
              </span>
            </div>
          </div>

          <div className="mt-3 flex justify-center">
            <button
              type="button"
              onClick={() => setShowWorldClocks((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-300/90 hover:text-amber-200 transition-colors cursor-pointer py-1"
            >
              <Clock className="w-3.5 h-3.5" />
              <span>{showWorldClocks ? t.hideWorldClocks : t.worldClockTitle}</span>
            </button>
          </div>

          {showWorldClocks && (
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-left">
              {WORLD_CLOCK_CITIES.map((city) => (
                <div
                  key={city.label}
                  className="px-3 py-2 rounded-xl bg-slate-950/70 border border-white/8 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="text-slate-300 truncate">{city.label}</span>
                  <span className="font-mono-num text-slate-100 shrink-0">
                    1 Jan 2027 · 12:00 AM
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 13. Footer */}
      <footer className="mt-10 pt-6 border-t border-white/8 w-full max-w-3xl flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-slate-400">
        <div className="flex items-center gap-2">
          <Globe className="w-3.5 h-3.5 text-amber-400/80" />
          <span>WISH TOGETHER · 1 January 2027</span>
        </div>

        <div className="flex flex-wrap items-center justify-center gap-4">
          <button
            type="button"
            onClick={() => onOpenLegal('privacy')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {t.privacy}
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('terms')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {t.terms}
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('refund')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {t.refundPolicy}
          </button>
          <button
            type="button"
            onClick={() => onOpenLegal('contact')}
            className="hover:text-white transition-colors cursor-pointer"
          >
            {t.contact}
          </button>
          <button
            type="button"
            onClick={handleShareSite}
            className="inline-flex items-center gap-1 text-amber-300 hover:text-amber-200 transition-colors cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>{shareCopied ? t.linkCopied : t.share}</span>
          </button>
        </div>
      </footer>
    </div>
  );
}
