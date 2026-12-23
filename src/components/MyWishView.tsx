import { useEffect, useState } from 'react';
import {
  Bell,
  Check,
  Copy,
  Globe,
  HeartHandshake,
  Lock,
  MapPin,
  Sparkles,
  Users,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  fetchMyNotifications,
  fetchMyReferrals,
  markNotificationRead,
  updateDotNameConsent,
  updateLocationSharing,
  updateWishPublicVisibility,
  wishCodeToLookupId,
} from '../lib/onewish-service.ts';
import type {
  CountryConfig,
  DraftWish,
  DualStarLink,
  EarthMarker,
  GlobalSettings,
  NavTab,
  Participant,
  ReferralRecord,
  SupportedLang,
  UserNotification,
  UserProfile,
  Wish,
} from '../types/onewish.ts';
import type { TranslationBundle } from '../i18n/translations.ts';
import ShareCard916 from './ShareCard916.tsx';

interface MyWishViewProps {
  user: User | null;
  userProfile?: UserProfile | null;
  participant: Participant | null;
  myWish: Wish | null;
  draftWish: DraftWish | null;
  wishCode?: string;
  shareCount?: number;
  markers: EarthMarker[];
  dualLinks: DualStarLink[];
  liveCurrentCoords: { lat: number; lng: number } | null;
  liveCurrentCity: string;
  locatingLiveDot: boolean;
  onCaptureLiveDot: () => void;
  invitesJoined: number;
  freeReferralCode?: string;
  sharedOnce: boolean;
  onRecordShare: () => void;
  onUpdateDraftWish: (d: DraftWish) => void;
  settings: GlobalSettings;
  countryCatalog: CountryConfig[];
  selectedCountry: CountryConfig;
  language: SupportedLang;
  serverNowMs: number;
  celebrationActive: boolean;
  onSignIn: () => void;
  onParticipantUpdated: (p: Participant) => void;
  onWishUpdated?: (w: Wish, isNew: boolean) => void;
  onNavigate: (tab: NavTab) => void;
  t: TranslationBundle;
}

export default function MyWishView({
  user,
  userProfile,
  participant,
  myWish,
  draftWish,
  wishCode,
  shareCount = 0,
  markers,
  dualLinks,
  liveCurrentCoords,
  liveCurrentCity,
  locatingLiveDot,
  onCaptureLiveDot,
  invitesJoined,
  freeReferralCode,
  sharedOnce,
  onRecordShare,
  onUpdateDraftWish,
  settings,
  countryCatalog,
  selectedCountry,
  language: _language,
  serverNowMs,
  celebrationActive,
  onSignIn,
  onParticipantUpdated,
  onWishUpdated,
  onNavigate,
  t,
}: MyWishViewProps) {
  const [referrals, setReferrals] = useState<ReferralRecord[]>([]);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedInviteLink, setCopiedInviteLink] = useState(false);
  const [copiedDualId, setCopiedDualId] = useState<string | null>(null);
  const [locBusy, setLocBusy] = useState(false);
  const [visibilityBusy, setVisibilityBusy] = useState(false);
  const [nameBusy, setNameBusy] = useState(false);
  const [allowDotName, setAllowDotName] = useState<boolean>(
    Boolean(participant?.nameOnGlobeConsent ?? draftWish?.allowNameOnGlobe),
  );
  const [dotNameInput, setDotNameInput] = useState<string>(
    participant?.publicDotName || draftWish?.publicDotName || '',
  );
  const [askNamePermission, setAskNamePermission] = useState(false);
  const [nameNotice, setNameNotice] = useState<string | null>(null);
  const [revealOnCard, setRevealOnCard] = useState<boolean>(
    draftWish ? draftWish.revealOnShareCard : false,
  );

  useEffect(() => {
    if (!user) return;
    void fetchMyReferrals(user.uid).then(setReferrals).catch(() => {});
    void fetchMyNotifications(user.uid).then(setNotifications).catch(() => {});
  }, [user, participant]);

  const convertedCount = Math.max(
    invitesJoined,
    userProfile?.joinedCount ?? 0,
    myWish?.joinedCount ?? 0,
    referrals.filter((r) => r.conversionStatus === 'converted').length,
  );

  const handleCopy = async (text: string, which: 'code' | 'invite' | string) => {
    try {
      await navigator.clipboard.writeText(text);
      if (which === 'code') {
        setCopiedCode(true);
        setTimeout(() => setCopiedCode(false), 2200);
      } else if (which === 'invite') {
        setCopiedInviteLink(true);
        setTimeout(() => setCopiedInviteLink(false), 2200);
      } else {
        setCopiedDualId(which);
        setTimeout(() => setCopiedDualId(null), 2200);
      }
    } catch {
      // Ignore
    }
  };

  const handleToggleWorldVisibility = async () => {
    if (visibilityBusy) return;
    if (user && myWish) {
      setVisibilityBusy(true);
      try {
        const nextPublic = !myWish.isPublic;
        await updateWishPublicVisibility({
          uid: user.uid,
          isPublic: nextPublic,
          countryConsent: myWish.countryConsent,
          countryCode: myWish.countryCode || selectedCountry.code,
          countryName: myWish.countryName || selectedCountry.name,
        });
        onWishUpdated?.(
          {
            ...myWish,
            isPublic: nextPublic,
            updatedAt: new Date().toISOString(),
          },
          false,
        );
        if (draftWish) {
          onUpdateDraftWish({ ...draftWish, isPublic: nextPublic });
        }
      } finally {
        setVisibilityBusy(false);
      }
      return;
    }
    if (draftWish) {
      onUpdateDraftWish({ ...draftWish, isPublic: !draftWish.isPublic });
    }
  };

  const handleToggleLocation = async () => {
    if (!user || !participant) return;
    setLocBusy(true);
    try {
      const countryCfg =
        countryCatalog.find((c) => c.code === participant.countryCode) || countryCatalog[0];
      const nextEnabled = !participant.locationSharingEnabled;
      await updateLocationSharing({
        uid: user.uid,
        participant,
        enabled: nextEnabled,
        countryCoords: {
          lat: liveCurrentCoords?.lat ?? countryCfg.lat,
          lng: liveCurrentCoords?.lng ?? countryCfg.lng,
          city: liveCurrentCity || participant.approxCity || countryCfg.city,
        },
        hasWish: Boolean(myWish),
      });
      onParticipantUpdated({
        ...participant,
        locationSharingEnabled: nextEnabled,
        ...(nextEnabled
          ? {
              approxCity:
                liveCurrentCity || participant.approxCity || countryCfg.city,
            }
          : {}),
        updatedAt: new Date().toISOString(),
      });
    } finally {
      setLocBusy(false);
    }
  };

  const handleToggleReveal = (next: boolean) => {
    setRevealOnCard(next);
    if (draftWish) {
      onUpdateDraftWish({ ...draftWish, revealOnShareCard: next });
    }
  };

  const handleSaveDotNamePermission = async (enable: boolean) => {
    const clean = dotNameInput.trim().slice(0, 32);
    if (enable && !clean) {
      setNameNotice(t.yourNameBesideDot);
      return;
    }
    setNameBusy(true);
    setNameNotice(null);
    try {
      if (draftWish) {
        onUpdateDraftWish({
          ...draftWish,
          allowNameOnGlobe: enable,
          publicDotName: enable ? clean : undefined,
        });
      }
      if (user && participant) {
        const res = await updateDotNameConsent({
          uid: user.uid,
          participant,
          allowNameOnGlobe: enable,
          publicDotName: clean,
          hasWish: Boolean(myWish),
        });
        onParticipantUpdated({
          ...participant,
          nameOnGlobeConsent: res.nameOnGlobeConsent,
          publicDotName: res.publicDotName,
          updatedAt: new Date().toISOString(),
        });
      }
      setAllowDotName(enable);
      setAskNamePermission(false);
      setNameNotice(
        enable ? `${t.nameShownBesideDot}: ${clean}` : t.noKeepAnon,
      );
    } finally {
      setNameBusy(false);
    }
  };

  const targetMs = Date.parse(settings.eventTimestampUtc || '2027-01-01T00:00:00.000Z');
  const diffSec = Math.max(0, Math.floor((targetMs - serverNowMs) / 1000));
  const daysLeft = Math.floor(diffSec / 86400);
  const hoursLeft = Math.floor((diffSec % 86400) / 3600);

  const resolvedWishCode =
    participant?.participantCode || wishCode || userProfile?.wishCode || myWish?.participantCode;

  // Guest who already wrote a wish sees their wish & 9:16 Share Card immediately without login wall
  if (!participant && !myWish) {
    if (draftWish) {
      const cardLat = liveCurrentCoords?.lat ?? draftWish.approxLat;
      const cardLng = liveCurrentCoords?.lng ?? draftWish.approxLng;
      return (
        <div className="max-w-4xl mx-auto px-4 pt-6 pb-32 space-y-6">
          <div className="text-center">
            <p className="font-display text-xs font-semibold tracking-[0.22em] text-amber-300">
              {t.myJourneyTitle}
            </p>
            <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-white">
              {resolvedWishCode ? `${resolvedWishCode} · ` : `${t.canvasWishWord} #${draftWish.wishNumber.toLocaleString()} · `}
              {draftWish.city}
            </h1>
            <p className="mt-1 text-xs text-slate-400">
              {daysLeft}d {hoursLeft}h · {t.canvasGlobalRelease}
            </p>
            {resolvedWishCode && (
              <p className="mt-2 text-xs text-emerald-300 font-semibold">
                {t.uniqueWishCodeLabel}: <span className="font-mono-num text-amber-300">{resolvedWishCode}</span> ·{' '}
                {t.joinedWithCount.replace('{count}', String(convertedCount))}
              </p>
            )}
          </div>

          <section className="p-5 sm:p-6 rounded-3xl bg-slate-900/65 border border-white/10">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-white">{t.mySubmittedWish}</h2>
              <button
                type="button"
                onClick={() => onNavigate('one-wish')}
                className="text-xs font-semibold text-amber-300 hover:underline cursor-pointer"
              >
                {t.viewEditWish} →
              </button>
            </div>
            <div className="mt-3 p-4 rounded-2xl bg-slate-950/80 border border-white/8 space-y-2.5">
              <p className="text-base text-slate-100 leading-relaxed">“{draftWish.text}”</p>
              {draftWish.newYearWishText && (
                <div className="pt-2 border-t border-white/8">
                  <p className="text-[11px] font-semibold text-emerald-300">
                    {t.newYearWishCardBadge}
                  </p>
                  <p className="text-sm text-slate-200 mt-0.5">“{draftWish.newYearWishText}”</p>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-slate-400">
                <span>
                  {draftWish.city}, {draftWish.countryName} · {t.catLabels[draftWish.category]} ·{' '}
                  <span className={draftWish.isPublic ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
                    {draftWish.isPublic ? t.worldVisibilityPublicStatus : t.worldVisibilityPrivateStatus}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleToggleWorldVisibility()}
                  className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                    draftWish.isPublic
                      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/15'
                      : 'bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 border border-amber-400/40'
                  }`}
                >
                  {draftWish.isPublic ? <Lock className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                  <span>{draftWish.isPublic ? t.hideFromWorldBtn : t.showToWorldBtn}</span>
                </button>
              </div>
              {!celebrationActive && (
                <p className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>{t.sealedUntilTimerEndsShort}</span>
                </p>
              )}
            </div>
          </section>

          <ShareCard916
            wishText={draftWish.text}
            newYearWishText={draftWish.newYearWishText}
            wishNumber={draftWish.wishNumber}
            countryName={draftWish.countryName}
            countryCode={draftWish.countryCode}
            city={draftWish.city}
            lat={cardLat}
            lng={cardLng}
            markers={markers}
            participantCode={resolvedWishCode}
            shareCount={shareCount}
            joinedCount={convertedCount}
            celebrationActive={celebrationActive}
            referralCode={resolvedWishCode || freeReferralCode || undefined}
            currentUid={user?.uid}
            revealOnCard={revealOnCard}
            onToggleReveal={handleToggleReveal}
            sharedOnce={sharedOnce}
            onRecordShare={onRecordShare}
            invitesJoined={convertedCount}
            dualLinks={dualLinks.filter(
              (l) =>
                Boolean(user) &&
                (l.senderUid === user?.uid ||
                  (l.claimedByUid === user?.uid && Boolean(l.recipientSubscriptionPaid))),
            )}
            hasDualStarSubscription={dualLinks.some(
              (l) =>
                Boolean(user) &&
                (l.senderUid === user?.uid ||
                  (l.claimedByUid === user?.uid && Boolean(l.recipientSubscriptionPaid))),
            )}
            onOpenDualStar={() => {
              window.location.hash = 'dual-star-section';
              onNavigate('one-wish');
            }}
            dotDisplayName={allowDotName ? dotNameInput.trim() : undefined}
            liveLocationActive={Boolean(liveCurrentCoords)}
            locatingLiveDot={locatingLiveDot}
            onCaptureLiveDot={onCaptureLiveDot}
            t={t}
          />

          {!user && (
            <section className="p-5 rounded-3xl bg-slate-900/65 border border-amber-400/25 flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  {t.wantReminderJan1}
                </h3>
                <p className="text-xs text-slate-300 mt-1">{t.reminderDesc}</p>
              </div>
              <button
                type="button"
                onClick={onSignIn}
                className="gold-cta-btn min-h-11 px-5 py-2.5 rounded-xl font-display font-bold text-xs shrink-0 cursor-pointer"
              >
                {t.signIn}
              </button>
            </section>
          )}
        </div>
      );
    }

    return (
      <div className="max-w-xl mx-auto px-4 pt-10 pb-28 text-center">
        <div className="p-8 rounded-3xl bg-slate-900/65 border border-amber-400/25 space-y-3">
          <Sparkles className="w-8 h-8 text-amber-300 mx-auto" />
          <h1 className="font-display text-2xl font-bold text-white">{t.myJourneyTitle}</h1>
          {resolvedWishCode && (
            <div className="p-3 rounded-2xl bg-slate-950/80 border border-amber-400/30">
              <p className="text-[11px] text-slate-400">{t.uniqueWishCodeLabel}</p>
              <p className="font-mono-num text-xl font-bold text-amber-300">{resolvedWishCode}</p>
            </div>
          )}
          <p className="text-sm text-slate-300">{t.guestWritePrompt}</p>
          <button
            type="button"
            onClick={() => onNavigate('one-wish')}
            className="mt-2 gold-cta-btn px-7 py-3.5 rounded-xl font-display font-bold text-sm cursor-pointer"
          >
            {t.openMyWish}
          </button>
        </div>
      </div>
    );
  }

  const cardCity = participant?.approxCity || draftWish?.city || selectedCountry.city;
  const cardCountryName = participant?.countryName || draftWish?.countryName || selectedCountry.name;
  const cardCountryCode = participant?.countryCode || draftWish?.countryCode || selectedCountry.code;
  const cardLat =
    liveCurrentCoords?.lat ?? participant?.approxLat ?? draftWish?.approxLat ?? selectedCountry.lat;
  const cardLng =
    liveCurrentCoords?.lng ?? participant?.approxLng ?? draftWish?.approxLng ?? selectedCountry.lng;
  const cardWishNum = draftWish?.wishNumber || 1;
  const isPaidParticipant = Boolean(
    participant && participant.paymentStatus === 'paid' && !participant.suspended,
  );
  const unlockedDualLinks = dualLinks.filter(
    (l) =>
      Boolean(user) &&
      (l.senderUid === user?.uid ||
        (l.claimedByUid === user?.uid && Boolean(l.recipientSubscriptionPaid))),
  );
  const activeDual = unlockedDualLinks[0]
    ? {
        fromLat: liveCurrentCoords?.lat ?? unlockedDualLinks[0].senderLat,
        fromLng: liveCurrentCoords?.lng ?? unlockedDualLinks[0].senderLng,
        toLat: unlockedDualLinks[0].recipientLat,
        toLng: unlockedDualLinks[0].recipientLng,
        ...(unlockedDualLinks[0].senderLabel ? { senderLabel: unlockedDualLinks[0].senderLabel } : {}),
        label: unlockedDualLinks[0].recipientLabel,
        recipientShowName: Boolean(
          unlockedDualLinks[0].recipientSubscriptionPaid &&
            unlockedDualLinks[0].recipientNameConsent === true,
        ),
        recipientLocked: !unlockedDualLinks[0].recipientSubscriptionPaid,
      }
    : null;

  return (
    <div className="max-w-4xl mx-auto px-4 pt-6 pb-32 space-y-6">
      <div className="text-center">
        <p className="font-display text-xs font-semibold tracking-[0.22em] text-amber-300">
          {t.myJourneyTitle}
        </p>
        <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-white">
          {t.welcomeLabel}, {user?.displayName || user?.email}
        </h1>
      </div>

      {/* Participation Summary Grid */}
      {(participant || resolvedWishCode) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-4 rounded-2xl bg-slate-900/70 border border-amber-400/30">
            <p className="text-xs text-slate-400">{t.uniqueWishCodeLabel}</p>
            <p className="mt-1 font-mono-num text-lg font-bold text-amber-300">
              {resolvedWishCode || '—'}
            </p>
            <p className="mt-0.5 text-[11px] text-emerald-300 font-semibold">
              {t.joinedWithCount.replace('{count}', String(convertedCount))}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/70 border border-white/10">
            <p className="text-xs text-slate-400">{t.countryAndPayment}</p>
            <p className="mt-1 text-sm font-semibold text-white">
              {participant
                ? `${participant.countryName} · ${
                    participant.paymentProvider === 'admin_grant'
                      ? 'Free access'
                      : participant.paymentStatus
                  }`
                : `${cardCountryName} · ${t.sharedWithPeople.replace('{count}', String(myWish?.shareCount ?? shareCount))}`}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/70 border border-white/10">
            <p className="text-xs text-slate-400">{t.wishStatusLabel}</p>
            <p className="mt-1 text-sm font-semibold text-white">
              {myWish
                ? celebrationActive
                  ? `${myWish.isPublic ? t.releasedLabel : t.privateLabel}`
                  : `${t.scheduledLabel} · ${myWish.isPublic ? t.publicAfterRelease : t.privateLabel}`
                : '—'}
            </p>
          </div>

          <div className="p-4 rounded-2xl bg-slate-900/70 border border-white/10">
            <p className="text-xs text-slate-400">{t.globalMomentLabel}</p>
            <p className="mt-1 font-mono-num text-sm font-semibold text-amber-200">
              {celebrationActive ? t.happyNewYear2027 : `${daysLeft}d ${hoursLeft}h`}
            </p>
          </div>
        </div>
      )}

      {/* My Wish Box */}
      <section className="p-6 rounded-3xl bg-slate-900/65 border border-white/10">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-lg font-bold text-white">{t.mySubmittedWish}</h2>
          <button
            type="button"
            onClick={() => onNavigate('one-wish')}
            className="text-xs font-semibold text-amber-300 hover:underline cursor-pointer"
          >
            {myWish ? t.viewEditWish : t.writeMyWishArrow}
          </button>
        </div>
        {myWish ? (
          <div className="mt-3 p-4 rounded-2xl bg-slate-950/80 border border-white/8 space-y-2.5">
            <p className="text-base text-slate-100 leading-relaxed">“{myWish.text}”</p>
            {myWish.newYearWishText && (
              <div className="pt-2 border-t border-white/8">
                <p className="text-[11px] font-semibold text-emerald-300">
                  {t.newYearWishCardBadge}
                </p>
                <p className="text-sm text-slate-200 mt-0.5">“{myWish.newYearWishText}”</p>
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <p className="text-xs text-slate-400">
                {t.catLabels[myWish.category]} · {myWish.language.toUpperCase()} ·{' '}
                <span className={myWish.isPublic ? 'text-emerald-300 font-medium' : 'text-amber-300 font-medium'}>
                  {myWish.isPublic ? t.worldVisibilityPublicStatus : t.worldVisibilityPrivateStatus}
                </span>
                {' · '}
                <span className="text-emerald-300 font-medium">
                  {t.joinedWithCount.replace('{count}', String(convertedCount))}
                </span>
              </p>
              <button
                type="button"
                disabled={visibilityBusy}
                onClick={() => void handleToggleWorldVisibility()}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-60 ${
                  myWish.isPublic
                    ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-white/15'
                    : 'bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 border border-amber-400/40'
                }`}
              >
                {myWish.isPublic ? <Lock className="w-3 h-3" /> : <Globe className="w-3 h-3" />}
                <span>{myWish.isPublic ? t.hideFromWorldBtn : t.showToWorldBtn}</span>
              </button>
            </div>
            {!celebrationActive && (
              <p className="text-[11px] text-amber-300/90 flex items-center gap-1.5">
                <Lock className="w-3 h-3 shrink-0" />
                <span>{t.sealedUntilTimerEndsShort}</span>
              </p>
            )}
          </div>
        ) : (
          <p className="mt-2 text-sm text-slate-400">{t.wishReadySubtitle}</p>
        )}
      </section>

      {/* Dual Star Linked Wishes */}
      {unlockedDualLinks.length > 0 && (
        <section className="p-6 rounded-3xl bg-slate-900/65 border border-amber-400/25 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HeartHandshake className="w-5 h-5 text-amber-300" />
              <h2 className="font-display text-lg font-bold text-white">{t.dualStarLinkedWishes}</h2>
            </div>
            <button
              type="button"
              onClick={() => {
                window.location.hash = 'dual-star-section';
                onNavigate('one-wish');
              }}
              className="text-xs font-semibold text-amber-300 hover:underline cursor-pointer"
            >
              {t.giftAnother}
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {unlockedDualLinks.map((link) => {
              const url = `${window.location.origin}/?dual=${encodeURIComponent(link.id)}`;
              return (
                <div
                  key={link.id}
                  className="p-4 rounded-2xl bg-slate-950/85 border border-white/10 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-amber-300">
                      {link.recipientLabel}
                    </span>
                    <span
                      className={`text-[11px] font-medium ${
                        link.recipientSubscriptionPaid ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {link.recipientSubscriptionPaid ? t.bothDevicesActiveBadge : t.waitingForPartnerSub}
                    </span>
                  </div>
                  <p className="text-xs text-slate-300">
                    {link.senderCity} ({link.senderCountryCode}) ↔ {link.recipientCity} ({link.recipientCountryCode})
                  </p>
                  {link.note && <p className="text-xs text-slate-400 italic">“{link.note}”</p>}
                  <button
                    type="button"
                    onClick={() => handleCopy(url, link.id)}
                    className="w-full min-h-9 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-200 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    {copiedDualId === link.id ? (
                      <Check className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedDualId === link.id ? t.linkCopied : t.copyPersonalGiftLink}</span>
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Location Privacy + Referral Row */}
      {(participant || resolvedWishCode || freeReferralCode) && (() => {
        const displayReferralCode =
          resolvedWishCode || participant?.referralCode || freeReferralCode || '';
        const inviteUrl = displayReferralCode
          ? `${window.location.origin}/?ref=${encodeURIComponent(wishCodeToLookupId(displayReferralCode))}`
          : '';
        return (
          <div className={`grid grid-cols-1 ${participant ? 'md:grid-cols-2' : ''} gap-4`}>
            {participant && (
              <section className="p-5 rounded-3xl bg-slate-900/65 border border-white/10 space-y-3">
                <div className="flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-emerald-300" />
                  <h2 className="font-display text-base font-bold text-white">
                    {t.earthBeaconPrivacy}
                  </h2>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{t.earthBeaconDesc}</p>
                <button
                  type="button"
                  disabled={locBusy || !settings.locationSharingEnabled}
                  onClick={handleToggleLocation}
                  className={`px-4 py-2.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                    participant.locationSharingEnabled
                      ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-200 hover:bg-emerald-500/30'
                      : 'bg-slate-800 border border-white/15 text-slate-300 hover:text-white'
                  }`}
                >
                  {locBusy
                    ? t.updatingCurrentDot
                    : participant.locationSharingEnabled
                      ? t.globeLightEnabled
                      : t.globeLightHidden}
                </button>

                {/* Permission-gated Name Beside Dot */}
                <div className="pt-3 border-t border-white/10 space-y-2.5">
                  <p className="text-xs font-semibold text-amber-200">{t.nameBesideDotTitle}</p>
                  <p className="text-[11px] text-slate-400">{t.nameBesideDotDesc}</p>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={dotNameInput}
                      onChange={(e) => setDotNameInput(e.target.value)}
                      maxLength={32}
                      placeholder={t.yourNameBesideDot}
                      className="flex-1 h-10 px-3 rounded-xl bg-slate-950 border border-white/15 text-xs text-white focus:outline-none focus:border-amber-400"
                    />
                    {allowDotName ? (
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={nameBusy}
                          onClick={() => void handleSaveDotNamePermission(true)}
                          className="px-3.5 h-10 rounded-xl bg-amber-400/20 border border-amber-400/50 text-xs font-semibold text-amber-200 cursor-pointer"
                        >
                          {t.updateBtn}
                        </button>
                        <button
                          type="button"
                          disabled={nameBusy}
                          onClick={() => void handleSaveDotNamePermission(false)}
                          className="px-3.5 h-10 rounded-xl bg-slate-800 text-xs font-semibold text-slate-300 cursor-pointer"
                        >
                          {t.hideNameBtn}
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={nameBusy}
                        onClick={() => setAskNamePermission(true)}
                        className="px-3.5 h-10 rounded-xl bg-slate-800 hover:bg-slate-700 border border-amber-400/35 text-xs font-semibold text-amber-200 cursor-pointer"
                      >
                        {t.allowNameNearDotBtn}
                      </button>
                    )}
                  </div>
                  {askNamePermission && !allowDotName && (
                    <div className="p-3 rounded-xl bg-amber-950/50 border border-amber-400/40 space-y-2 text-xs text-amber-100">
                      <p>{t.permissionRequiredDesc}</p>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={nameBusy}
                          onClick={() => void handleSaveDotNamePermission(true)}
                          className="px-3 py-1.5 rounded-lg bg-amber-400 text-slate-950 font-bold cursor-pointer"
                        >
                          {t.yesGrantPermission}
                        </button>
                        <button
                          type="button"
                          onClick={() => setAskNamePermission(false)}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 text-slate-200 cursor-pointer"
                        >
                          {t.keepAnonymous}
                        </button>
                      </div>
                    </div>
                  )}
                  {nameNotice && <p className="text-[11px] text-emerald-300">{nameNotice}</p>}
                </div>
              </section>
            )}

            {displayReferralCode && (
              <section className="p-5 rounded-3xl bg-slate-900/65 border border-amber-400/25 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-amber-300" />
                    <h2 className="font-display text-base font-bold text-white">{t.myReferralCode}</h2>
                  </div>
                  <span className="font-mono-num text-xs text-emerald-300 font-semibold">
                    {t.joinedWithCount.replace('{count}', String(convertedCount))}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex-1 min-w-[140px] px-3.5 py-2.5 rounded-xl bg-slate-950 border border-amber-400/35 font-mono-num text-sm font-bold text-amber-300">
                    {displayReferralCode}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleCopy(displayReferralCode, 'code')}
                    className="px-3 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedCode ? t.linkCopied : t.copyReferralCodeBtn}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopy(inviteUrl, 'invite')}
                    className="px-3 py-2.5 rounded-xl bg-amber-400/15 hover:bg-amber-400/25 border border-amber-400/35 text-xs font-semibold text-amber-200 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedInviteLink ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copiedInviteLink ? t.linkCopied : t.copyWishInviteLink}</span>
                  </button>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">{t.goldenWishFreeDesc}</p>
              </section>
            )}
          </div>
        );
      })()}

      {/* 9:16 Vertical Share Card */}
      {(myWish || draftWish) && (
        <ShareCard916
          wishText={myWish?.text || draftWish?.text || ''}
          newYearWishText={myWish?.newYearWishText || draftWish?.newYearWishText}
          wishNumber={cardWishNum}
          countryName={cardCountryName}
          countryCode={cardCountryCode}
          city={cardCity}
          lat={cardLat}
          lng={cardLng}
          markers={markers}
          participantCode={resolvedWishCode}
          shareCount={Math.max(myWish?.shareCount ?? 0, shareCount)}
          joinedCount={convertedCount}
          celebrationActive={celebrationActive}
          referralCode={resolvedWishCode || participant?.referralCode || freeReferralCode || undefined}
          currentUid={user?.uid}
          revealOnCard={revealOnCard}
          onToggleReveal={handleToggleReveal}
          sharedOnce={sharedOnce}
          onRecordShare={onRecordShare}
          invitesJoined={convertedCount}
          dualArc={activeDual}
          dualLinks={unlockedDualLinks}
          hasDualStarSubscription={isPaidParticipant || unlockedDualLinks.length > 0}
          onOpenDualStar={() => {
            window.location.hash = 'dual-star-section';
            onNavigate('one-wish');
          }}
          dotDisplayName={
            participant?.nameOnGlobeConsent && (participant?.publicDotName || user?.displayName?.split(' ')[0])
              ? (participant.publicDotName || user?.displayName?.split(' ')[0])
              : draftWish?.allowNameOnGlobe && draftWish?.publicDotName
                ? draftWish.publicDotName
                : undefined
          }
          liveLocationActive={Boolean(liveCurrentCoords)}
          locatingLiveDot={locatingLiveDot}
          onCaptureLiveDot={onCaptureLiveDot}
          t={t}
        />
      )}

      {/* Notifications */}
      {notifications.length > 0 && (
        <section className="p-5 rounded-3xl bg-slate-900/65 border border-white/10 space-y-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-300" />
            <h2 className="font-display text-base font-bold text-white">{t.eventNotifications}</h2>
          </div>
          <div className="space-y-2">
            {notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => {
                  if (!n.read) {
                    void markNotificationRead(n.id);
                    setNotifications((prev) =>
                      prev.map((x) => (x.id === n.id ? { ...x, read: true } : x)),
                    );
                  }
                }}
                className={`p-3.5 rounded-xl border text-xs cursor-pointer transition-colors ${
                  n.read
                    ? 'bg-slate-950/40 border-white/8 text-slate-400'
                    : 'bg-slate-950/85 border-amber-400/35 text-slate-100'
                }`}
              >
                <div className="flex items-center justify-between gap-2 font-semibold">
                  <span className="text-amber-300">{n.title}</span>
                  <span className="text-[11px] text-slate-500">
                    {new Date(n.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <p className="mt-1">{n.message}</p>
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
