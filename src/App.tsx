import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase.ts';
import {
  checkIsAdmin,
  DEFAULT_GLOBAL_SETTINGS,
  detectInitialVisitorCountrySync,
  detectVisitorCountry,
  ensureFreeReferralCode,
  ensureUserProfile,
  fetchAuthoritativeServerTime,
  fetchDualStarLink,
  fetchGlobalSettings,
  fetchGlobalStats,
  fetchMyDualStarLinks,
  fetchMyParticipant,
  fetchMyReferrals,
  fetchMyWish,
  fetchPaymentGatewayStatus,
  fetchPublicEarthMarkers,
  fetchPublicConnections,
  parseCountryCatalog,
  recordFreeWishReferral,
  recordWishShareCount,
  registerVerifiedParticipant,
  reverseGeocodeCity,
  submitOrUpdateWish,
  updateParticipantCity,
  updateUserPreferredLanguage,
} from './lib/onewish-service.ts';
import { getTranslations } from './i18n/translations.ts';
import { getLocalNewYear2027Timestamp } from './lib/event-time.ts';
import {
  DEFAULT_COUNTRY_CATALOG,
  LANGUAGE_OPTIONS,
  type CountryConfig,
  type DraftWish,
  type DualArc,
  type DualStarLink,
  type EarthShare,
  type EarthMarker,
  type GlobalSettings,
  type GlobalStats,
  type NavTab,
  type Participant,
  type PaymentGatewayStatus,
  type PublicConnection,
  type SupportedLang,
  type UserProfile,
  type ViralSpotContext,
  type Wish,
} from './types/onewish.ts';
import ErrorBoundary from './components/ErrorBoundary.tsx';
import Header from './components/Header.tsx';
import BottomNav from './components/BottomNav.tsx';
import HomeView from './components/HomeView.tsx';
import OneWishView from './components/OneWishView.tsx';
import ListeningView from './components/ListeningView.tsx';
import MyWishView from './components/MyWishView.tsx';
import AdminDashboard from './components/AdminDashboard.tsx';
import LegalAndSettingsModal, { type ModalTab } from './components/LegalAndSettingsModal.tsx';
import WishConnectionView from './components/WishConnectionView.tsx';

const DRAFT_WISH_STORAGE_KEY = 'onewish_draft_wish';
const SHARED_ONCE_STORAGE_KEY = 'onewish_shared_once';
const GUEST_SHARE_COUNT_KEY = 'onewish_guest_share_count';
const PENDING_REF_STORAGE_KEY = 'onewish_pending_ref';
const LOCAL_DATA_RESET_KEY = 'onewish_simple_flow_reset_v1';
const LEGACY_LOCAL_DATA_KEYS = [
  DRAFT_WISH_STORAGE_KEY,
  SHARED_ONCE_STORAGE_KEY,
  GUEST_SHARE_COUNT_KEY,
  PENDING_REF_STORAGE_KEY,
  'onewish_guest_ref_code',
  'onewish_live_current_coords',
  'onewish_live_current_city',
  'onewish_pending_unified_checkout',
];

function parseInitialViralSpot(): ViralSpotContext | null {
  const params = new URLSearchParams(window.location.search);
  const spotParam = params.get('spot');
  const cityParam = params.get('city');
  const countryParam = params.get('country');
  const wishNumParam = params.get('wish_num');
  const refParam = params.get('ref');

  if (spotParam) {
    const parts = spotParam.split(',').map((s) => Number(s.trim()));
    if (parts.length === 2 && Number.isFinite(parts[0]) && Number.isFinite(parts[1])) {
      return {
        lat: Math.max(-85, Math.min(85, parts[0])),
        lng: Math.max(-180, Math.min(180, parts[1])),
        city: cityParam?.slice(0, 80) || 'a friend’s city',
        countryCode: countryParam?.slice(0, 2).toUpperCase() || '',
        ...(wishNumParam && Number.isFinite(Number(wishNumParam))
          ? { wishNumber: Number(wishNumParam) }
          : {}),
        ...(refParam ? { refCode: refParam.toUpperCase().slice(0, 20) } : {}),
      };
    }
  }
  return null;
}

function parseInitialEarthShare(): EarthShare | null {
  const raw = new URLSearchParams(window.location.search).get('earth');
  if (!raw) return null;
  try {
    const data = JSON.parse(raw) as Partial<EarthShare>;
    const coordinates = [data.fromLat, data.fromLng, data.toLat, data.toLng];
    if (
      !coordinates.every((value) => typeof value === 'number' && Number.isFinite(value)) ||
      data.fromLat! < -90 ||
      data.fromLat! > 90 ||
      data.toLat! < -90 ||
      data.toLat! > 90 ||
      data.fromLng! < -180 ||
      data.fromLng! > 180 ||
      data.toLng! < -180 ||
      data.toLng! > 180
    ) {
      return null;
    }
    return {
      fromLat: data.fromLat!,
      fromLng: data.fromLng!,
      toLat: data.toLat!,
      toLng: data.toLng!,
      ...(typeof data.fromName === 'string' ? { fromName: data.fromName.slice(0, 40) } : {}),
      ...(typeof data.toName === 'string' ? { toName: data.toName.slice(0, 40) } : {}),
    };
  } catch {
    return null;
  }
}

function detectInitialLanguage(): SupportedLang {
  const saved = localStorage.getItem('onewish_lang_manual') as SupportedLang | null;
  if (saved && LANGUAGE_OPTIONS.some((l) => l.code === saved)) return saved;

  const browserList =
    typeof navigator !== 'undefined'
      ? navigator.languages && navigator.languages.length > 0
        ? navigator.languages
        : [navigator.language]
      : ['en'];

  for (const raw of browserList) {
    const code = String(raw || '').trim().toLowerCase().split(/[-_]/)[0] as SupportedLang;
    if (LANGUAGE_OPTIONS.some((l) => l.code === code)) {
      return code;
    }
  }
  return 'en';
}

function MainApp() {
  const isSimpleWishFlow = false;
  const isInviteFlow = new URLSearchParams(window.location.search).get('invite') !== null;
  const [sharedEarth] = useState<EarthShare | null>(() => parseInitialEarthShare());
  const initialDualInviteId =
    new URLSearchParams(window.location.search).get('dual')?.trim() || null;
  useEffect(() => {
    try {
      if (localStorage.getItem(LOCAL_DATA_RESET_KEY) === '1') return;
      LEGACY_LOCAL_DATA_KEYS.forEach((key) => localStorage.removeItem(key));
      localStorage.setItem(LOCAL_DATA_RESET_KEY, '1');
    } catch (error) {
      console.warn('Could not clear legacy wish data from this browser:', error);
    }
  }, []);

  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('stripe_session_id') || params.get('payment_canceled')) {
      return 'one-wish';
    }
    return 'home';
  });
  const [liveCurrentCity, setLiveCurrentCity] = useState<string>(() => {
    try {
      return localStorage.getItem('onewish_live_current_city') || '';
    } catch {
      return '';
    }
  });

  const [language, setLanguage] = useState<SupportedLang>(() => detectInitialLanguage());

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const [settings, setSettings] = useState<GlobalSettings>(DEFAULT_GLOBAL_SETTINGS);
  const [stats, setStats] = useState<GlobalStats>({
    peopleJoined: 0,
    wishesSubmitted: 0,
    countriesCount: 0,
    updatedAt: new Date().toISOString(),
  });
  const [markers, setMarkers] = useState<EarthMarker[]>([]);
  const [publicConnections, setPublicConnections] = useState<PublicConnection[]>([]);
  const [userProfile, setUserProfile] = useState<UserProfile | null>(null);
  const [participant, setParticipant] = useState<Participant | null>(null);
  const [myWish, setMyWish] = useState<Wish | null>(null);
  const [dualLinks, setDualLinks] = useState<DualStarLink[]>([]);
  const [invitesJoined, setInvitesJoined] = useState(0);
  const [guestShareCount, setGuestShareCount] = useState<number>(() => {
    const raw = Number(localStorage.getItem(GUEST_SHARE_COUNT_KEY) || 0);
    return Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 0;
  });
  const [freeReferralCode, setFreeReferralCode] = useState<string>(() => {
    return localStorage.getItem('onewish_guest_ref_code') || '';
  });
  const [gatewayStatus, setGatewayStatus] = useState<PaymentGatewayStatus>({
    stripeConfigured: false,
    razorpayConfigured: false,
    geminiConfigured: false,
  });

  // Zero-friction guest draft wish + Give-to-Get state
  const [draftWish, setDraftWish] = useState<DraftWish | null>(() => {
    try {
      const raw = localStorage.getItem(DRAFT_WISH_STORAGE_KEY);
      return raw ? (JSON.parse(raw) as DraftWish) : null;
    } catch {
      return null;
    }
  });
  const [sharedOnce, setSharedOnce] = useState<boolean>(() => {
    return localStorage.getItem(SHARED_ONCE_STORAGE_KEY) === '1';
  });
  const [viralSpot, setViralSpot] = useState<ViralSpotContext | null>(() =>
    parseInitialViralSpot(),
  );
  const [incomingDualStatus, setIncomingDualStatus] = useState<
    'pending' | 'loading' | 'unavailable' | null
  >(() => (initialDualInviteId ? 'pending' : null));
  const [dismissedDualInvite, setDismissedDualInvite] = useState(false);
  const [liveCurrentCoords, setLiveCurrentCoords] = useState<{ lat: number; lng: number } | null>(() => {
    try {
      const raw = localStorage.getItem('onewish_live_current_coords');
      if (!raw) return null;
      const parsed = JSON.parse(raw) as { lat?: unknown; lng?: unknown };
      if (typeof parsed.lat === 'number' && typeof parsed.lng === 'number') {
        return { lat: parsed.lat, lng: parsed.lng };
      }
    } catch {
      // Ignore
    }
    return null;
  });
  const [locatingLiveDot, setLocatingLiveDot] = useState(false);

  const countryCatalog = useMemo(() => parseCountryCatalog(settings), [settings]);
  const [selectedCountry, setSelectedCountry] = useState<CountryConfig>(() =>
    detectInitialVisitorCountrySync(DEFAULT_COUNTRY_CATALOG),
  );

  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [serverNowMs, setServerNowMs] = useState(() => Date.now());
  const [previewCelebration, setPreviewCelebration] = useState(false);
  const [wishLaunchCount, setWishLaunchCount] = useState(0);
  const [modalTab, setModalTab] = useState<ModalTab | null>(null);

  const t = useMemo(() => getTranslations(language), [language]);

  // Apply RTL/LTR document direction for Arabic & other languages
  useEffect(() => {
    const langObj = LANGUAGE_OPTIONS.find((l) => l.code === language);
    document.documentElement.dir = langObj?.dir || 'ltr';
    document.documentElement.lang = language;
  }, [language]);

  // Silently update real current location if browser geolocation permission is already granted
  useEffect(() => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) return;
    if (!navigator.permissions?.query) return;
    void navigator.permissions
      .query({ name: 'geolocation' })
      .then((status) => {
        if (status.state === 'granted') {
          navigator.geolocation.getCurrentPosition(
            (pos) => {
              const next = { lat: pos.coords.latitude, lng: pos.coords.longitude };
              setLiveCurrentCoords(next);
              try {
                localStorage.setItem('onewish_live_current_coords', JSON.stringify(next));
              } catch {
                // Ignore
              }
              void reverseGeocodeCity(next.lat, next.lng, '').then((city) => {
                if (!city) return;
                setLiveCurrentCity(city);
                try {
                  localStorage.setItem('onewish_live_current_city', city);
                } catch {
                  // Ignore
                }
              });
            },
            () => {},
            { enableHighAccuracy: true, timeout: 6000, maximumAge: 60000 },
          );
        }
      })
      .catch(() => {});
  }, []);

  // Capture incoming ?ref= parameter even when navigating or before signing in
  useEffect(() => {
    if (isSimpleWishFlow) return;
    const params = new URLSearchParams(window.location.search);
    const refParam = params.get('ref')?.trim();
    if (refParam) {
      localStorage.setItem(PENDING_REF_STORAGE_KEY, refParam);
    }
  }, []);

  // Load incoming Dual Star gift link (?dual=...) if present
  useEffect(() => {
    if (isSimpleWishFlow) return;
    const dualId = initialDualInviteId;
    if (!dualId) return;
    if (dismissedDualInvite) return;

    if (!user) {
      setIncomingDualStatus('pending');
      return;
    }

    let active = true;
    setIncomingDualStatus('loading');
    void fetchDualStarLink(dualId)
      .then((link) => {
        if (!active) return;
        if (!link) {
          setIncomingDualStatus('unavailable');
          return;
        }
        setViralSpot({
          city: link.senderCity,
          countryCode: link.senderCountryCode,
          lat: link.senderLat,
          lng: link.senderLng,
          ...(link.senderLabel ? { senderName: link.senderLabel } : {}),
          dualLink: {
            id: link.id,
            senderUid: link.senderUid,
            shareWishWithRecipient: Boolean(link.shareWishWithRecipient),
            ...(link.claimedByUid ? { claimedByUid: link.claimedByUid } : {}),
            recipientSubscriptionPaid: Boolean(link.recipientSubscriptionPaid),
            ...(link.senderLabel ? { senderLabel: link.senderLabel } : {}),
            senderCity: link.senderCity,
            recipientCity: link.recipientCity,
            recipientLabel: link.recipientLabel,
            recipientNameConsent: Boolean(link.recipientNameConsent),
            fromLat: link.senderLat,
            fromLng: link.senderLng,
            toLat: link.recipientLat,
            toLng: link.recipientLng,
            ...(link.note ? { note: link.note } : {}),
          },
        });
        setIncomingDualStatus(null);
      })
      .catch((error: unknown) => {
        console.error('Could not load incoming Dual Star invitation:', error);
        if (active) setIncomingDualStatus('unavailable');
      });
    return () => {
      active = false;
    };
  }, [user, isSimpleWishFlow, initialDualInviteId, dismissedDualInvite]);

  // Authoritative server UTC time sync + 1s ticker
  useEffect(() => {
    let mounted = true;
    const syncTime = async () => {
      const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
      const timeInfo = await fetchAuthoritativeServerTime(timeZone);
      if (!mounted) return;
      const offset = timeInfo.serverUtcMs - Date.now();
      setServerOffsetMs(offset);
      setServerNowMs(Date.now() + offset);
    };
    void syncTime();
    const resyncTimer = window.setInterval(syncTime, 60_000);
    return () => {
      mounted = false;
      clearInterval(resyncTimer);
    };
  }, []);

  useEffect(() => {
    const tick = window.setInterval(() => {
      setServerNowMs(Date.now() + serverOffsetMs);
    }, 1000);
    return () => clearInterval(tick);
  }, [serverOffsetMs]);

  const celebrationActive = useMemo(() => {
    const localMidnightMs = getLocalNewYear2027Timestamp();
    const targetMs = localMidnightMs;
    return previewCelebration || serverNowMs >= targetMs;
  }, [previewCelebration, serverNowMs]);

  // Initial public data load
  const refreshPublicData = useCallback(async () => {
    const [loadedSettings, loadedStats, loadedMarkers, loadedConnections, gw] = await Promise.all([
      fetchGlobalSettings(),
      fetchGlobalStats(),
      fetchPublicEarthMarkers(),
      fetchPublicConnections(),
      fetchPaymentGatewayStatus(),
    ]);
    setSettings(loadedSettings);
    setStats(loadedStats);
    setMarkers(loadedMarkers);
    setPublicConnections(loadedConnections);
    setGatewayStatus(gw);

    const catalog = parseCountryCatalog(loadedSettings);
    const detected = await detectVisitorCountry(catalog);
    setSelectedCountry(detected);
  }, []);

  useEffect(() => {
    if (!isSimpleWishFlow) void refreshPublicData();
  }, [refreshPublicData, isSimpleWishFlow]);

  useEffect(() => {
    if (!user || !participant || !liveCurrentCity || participant.approxCity === liveCurrentCity) {
      return;
    }
    void updateParticipantCity(user.uid, liveCurrentCity)
      .then(() => {
        setParticipant((current) =>
          current ? { ...current, approxCity: liveCurrentCity } : current,
        );
      })
      .catch((error) => console.warn('Could not save current city:', error));
  }, [liveCurrentCity, participant, user]);

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setIsAdmin(false);
        setUserProfile(null);
        setParticipant(null);
        setMyWish(null);
        setDualLinks([]);
        setInvitesJoined(0);
        return;
      }

      if (isSimpleWishFlow) {
        setIsAdmin(false);
        setUserProfile(null);
        setParticipant(null);
        setMyWish(null);
        setDualLinks([]);
        setInvitesJoined(0);
        return;
      }

      try {
        const profile = await ensureUserProfile(
          nextUser.uid,
          nextUser.email || '',
          nextUser.displayName,
          language,
          selectedCountry.code,
        );
        setUserProfile(profile);

        const [adminFlag, storedParticipant, w, links, refs] = await Promise.all([
          checkIsAdmin(nextUser.uid),
          fetchMyParticipant(nextUser.uid),
          fetchMyWish(nextUser.uid),
          fetchMyDualStarLinks(nextUser.uid),
          fetchMyReferrals(nextUser.uid).catch(() => []),
        ]);
        const p =
          storedParticipant ||
          (await registerVerifiedParticipant({
            uid: nextUser.uid,
            country: selectedCountry,
            provider: 'admin_grant',
            transactionId: `free_${nextUser.uid.slice(0, 24)}`,
            locationSharingEnabled: false,
            ...(liveCurrentCity ? { city: liveCurrentCity } : {}),
            ...(liveCurrentCoords
              ? { rawLat: liveCurrentCoords.lat, rawLng: liveCurrentCoords.lng }
              : {}),
          }));
        setIsAdmin(adminFlag);
        setParticipant(p);
        setDualLinks(links);
        setInvitesJoined(refs.filter((r) => r.conversionStatus === 'converted').length);

        let resolvedWish = w;
        if (!resolvedWish) {
          try {
            const rawDraft = localStorage.getItem(DRAFT_WISH_STORAGE_KEY);
            const savedDraft = rawDraft ? (JSON.parse(rawDraft) as DraftWish) : null;
            if (savedDraft && savedDraft.text && savedDraft.text.trim().length >= 3) {
              const savedShareFloor = Math.max(
                Number(localStorage.getItem(GUEST_SHARE_COUNT_KEY) || 0) || 0,
                profile.shareCount ?? 0,
              );
              const synced = await submitOrUpdateWish({
                uid: nextUser.uid,
                participant: p,
                userProfile: profile,
                country: selectedCountry,
                text: savedDraft.text,
                newYearWishText: savedDraft.newYearWishText,
                category: savedDraft.category,
                language: savedDraft.language,
                isPublic: false,
                countryConsent: false,
                locationSharingEnabled: false,
                nameOnGlobeConsent: savedDraft.allowNameOnGlobe,
                publicDotName: savedDraft.publicDotName,
                rawLat: savedDraft.approxLat,
                rawLng: savedDraft.approxLng,
                initialShareCount: savedShareFloor,
              });
              resolvedWish = synced.wish;
              void refreshPublicData();
            }
          } catch {
            // Non-blocking auto-sync
          }
        }
        setMyWish(resolvedWish);

        const freeCode = await ensureFreeReferralCode(
          nextUser.uid,
          selectedCountry.code,
          profile.wishCode,
        );
        const resolvedRef = p?.referralCode || profile.wishCode || freeCode;
        setFreeReferralCode(resolvedRef);
        localStorage.setItem('onewish_guest_ref_code', resolvedRef);

        const incomingRef =
          viralSpot?.refCode ||
          localStorage.getItem(PENDING_REF_STORAGE_KEY) ||
          new URLSearchParams(window.location.search).get('ref');
        if (incomingRef) {
          void recordFreeWishReferral({
            referredByCode: incomingRef,
            referredUid: nextUser.uid,
            countryCode: selectedCountry.code,
          }).then(() => {
            localStorage.removeItem(PENDING_REF_STORAGE_KEY);
          });
        }

        if (adminFlag && new URLSearchParams(window.location.search).get('admin') === '1') {
          setActiveTab('admin');
        }
      } catch (err) {
        console.warn('Error hydrating user state:', err);
      }
    });
    return unsub;
  }, [
    language,
    selectedCountry,
    settings.locationSharingEnabled,
    liveCurrentCity,
    liveCurrentCoords,
    refreshPublicData,
    isSimpleWishFlow,
  ]);

  const handleSignIn = async () => {
    setAuthNotice(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Sign-in was canceled or blocked.');
    }
  };

  const handleSignOut = async () => {
    await signOutUser();
    if (activeTab === 'admin') {
      setActiveTab('home');
    }
  };

  const handleChangeLanguage = async (nextLang: SupportedLang) => {
    localStorage.setItem('onewish_lang_manual', nextLang);
    setLanguage(nextLang);
    if (user) {
      void updateUserPreferredLanguage(user.uid, nextLang).catch(() => {});
    }
  };

  const handleSaveDraftWish = (nextDraft: DraftWish) => {
    setDraftWish(nextDraft);
    localStorage.setItem(DRAFT_WISH_STORAGE_KEY, JSON.stringify(nextDraft));
    setWishLaunchCount((c) => c + 1);
  };

  const handleRecordShare = useCallback(
    (peopleCount = 1) => {
      const safeDelta = Math.max(1, Math.min(10, Math.floor(peopleCount)));
      setSharedOnce(true);
      localStorage.setItem(SHARED_ONCE_STORAGE_KEY, '1');
      setGuestShareCount((prev) => {
        const next = prev + safeDelta;
        localStorage.setItem(GUEST_SHARE_COUNT_KEY, String(next));
        return next;
      });
      setUserProfile((prev) =>
        prev ? { ...prev, shareCount: (prev.shareCount ?? 0) + safeDelta } : prev,
      );
      setMyWish((prev) =>
        prev ? { ...prev, shareCount: (prev.shareCount ?? 0) + safeDelta } : prev,
      );
      if (user) {
        void recordWishShareCount(user.uid, safeDelta).then((serverCount) => {
          if (serverCount > 0) {
            setUserProfile((prev) => (prev ? { ...prev, shareCount: serverCount } : prev));
            setMyWish((prev) => (prev ? { ...prev, shareCount: serverCount } : prev));
          }
        });
      }
    },
    [user],
  );

  const handleParticipantUpdated = (nextParticipant: Participant) => {
    setParticipant(nextParticipant);
    void refreshPublicData();
  };

  const handleWishUpdated = (nextWish: Wish, isNew: boolean) => {
    setMyWish(nextWish);
    if (isNew) {
      setWishLaunchCount((c) => c + 1);
    }
    void refreshPublicData();
  };

  const handleDualLinkCreated = (link: DualStarLink) => {
    setDualLinks((prev) => [link, ...prev.filter((x) => x.id !== link.id)]);
    void fetchPublicConnections().then(setPublicConnections);
  };

  const handleCaptureCurrentLocation = useCallback(
    (onDone?: (coords: { lat: number; lng: number; usedGps: boolean; city: string }) => void) => {
      if (locatingLiveDot) return;
      setLocatingLiveDot(true);

      const finish = async (lat: number, lng: number, usedGps: boolean) => {
        const next = { lat, lng };
        const city = usedGps
          ? await reverseGeocodeCity(lat, lng, selectedCountry.city)
          : selectedCountry.city;
        if (usedGps) {
          setLiveCurrentCoords(next);
          setLiveCurrentCity(city);
          try {
            localStorage.setItem('onewish_live_current_coords', JSON.stringify(next));
            localStorage.setItem('onewish_live_current_city', city);
          } catch {
            // Ignore
          }
        }
        setLocatingLiveDot(false);
        if (onDone) onDone({ lat, lng, usedGps, city });
      };

      if (typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.getCurrentPosition(
          (pos) => void finish(pos.coords.latitude, pos.coords.longitude, true),
          () => void finish(selectedCountry.lat, selectedCountry.lng, false),
          { enableHighAccuracy: true, timeout: 7000, maximumAge: 60000 },
        );
      } else {
        void finish(selectedCountry.lat, selectedCountry.lng, false);
      }
    },
    [locatingLiveDot, selectedCountry.city, selectedCountry.lat, selectedCountry.lng],
  );

  const handleDualLinkClaimed = useCallback((updatedLink: DualStarLink) => {
    setDualLinks((prev) => [updatedLink, ...prev.filter((x) => x.id !== updatedLink.id)]);
    void fetchPublicConnections().then(setPublicConnections);
    setViralSpot((prev) =>
      prev?.dualLink && prev.dualLink.id === updatedLink.id
        ? {
            ...prev,
            dualLink: {
              ...prev.dualLink,
              claimedByUid: updatedLink.claimedByUid,
              recipientSubscriptionPaid: Boolean(updatedLink.recipientSubscriptionPaid),
              toLat: updatedLink.recipientLat,
              toLng: updatedLink.recipientLng,
              recipientCity: updatedLink.recipientCity,
              recipientLabel: updatedLink.recipientLabel,
              recipientNameConsent: Boolean(updatedLink.recipientNameConsent),
            },
          }
        : prev,
    );
  }, []);

  const dualArcs: DualArc[] = useMemo(() => {
    const unlockedLinks = dualLinks.filter(
      (l) =>
        Boolean(user) &&
        !publicConnections.some((connection) => connection.id === l.publicConnectionId) &&
        (l.senderUid === user?.uid ||
          (l.claimedByUid === user?.uid && Boolean(l.recipientSubscriptionPaid))),
    );
    const arcs: DualArc[] = publicConnections.map((connection) => ({
      fromLat: connection.fromLat,
      fromLng: connection.fromLng,
      toLat: connection.toLat,
      toLng: connection.toLng,
      ...(connection.senderLabel ? { senderLabel: connection.senderLabel } : {}),
      ...(connection.recipientLabel ? { label: connection.recipientLabel } : {}),
      recipientShowName: Boolean(connection.recipientLabel),
      recipientLocked: false,
    }));
    arcs.push(...unlockedLinks.map((l) => {
      const recipientPaid = Boolean(l.recipientSubscriptionPaid);
      return {
        fromLat: l.senderLat,
        fromLng: l.senderLng,
        toLat: l.recipientLat,
        toLng: l.recipientLng,
        ...(l.senderLabel ? { senderLabel: l.senderLabel } : {}),
        label: l.recipientLabel,
        recipientShowName: Boolean(recipientPaid && l.recipientNameConsent === true),
        recipientLocked: !recipientPaid,
      };
    }));

    const viralUnlocked = Boolean(
      viralSpot?.dualLink &&
        user &&
        (viralSpot.dualLink.senderUid === user.uid ||
          (viralSpot.dualLink.claimedByUid === user.uid &&
            Boolean(viralSpot.dualLink.recipientSubscriptionPaid))),
    );
    const viralAlreadyListed = Boolean(
      viralSpot?.dualLink && unlockedLinks.some((l) => l.id === viralSpot.dualLink!.id),
    );
    if (viralUnlocked && !viralAlreadyListed && viralSpot?.dualLink) {
      const recipientPaid = Boolean(viralSpot.dualLink.recipientSubscriptionPaid);
      arcs.push({
        fromLat: viralSpot.dualLink.fromLat,
        fromLng: viralSpot.dualLink.fromLng,
        toLat: viralSpot.dualLink.toLat,
        toLng: viralSpot.dualLink.toLng,
        ...(viralSpot.dualLink.senderLabel ? { senderLabel: viralSpot.dualLink.senderLabel } : {}),
        label: viralSpot.dualLink.recipientLabel,
        recipientShowName: Boolean(recipientPaid && viralSpot.dualLink.recipientNameConsent === true),
        recipientLocked: !recipientPaid,
      });
    }
    return arcs;
  }, [dualLinks, publicConnections, viralSpot, user]);

  const goldenAuraActive = invitesJoined >= 2;
  const activeWishCode =
    participant?.participantCode || userProfile?.wishCode || myWish?.participantCode;
  const resolvedReferralCode = activeWishCode || participant?.referralCode || freeReferralCode;
  const trueJoinedCount = Math.max(
    invitesJoined,
    userProfile?.joinedCount ?? 0,
    myWish?.joinedCount ?? 0,
  );

  return (
    <div className="min-h-screen flex flex-col text-slate-100">
      <Header
        language={language}
        enabledLanguages={settings.enabledLanguages}
        onChangeLanguage={handleChangeLanguage}
        user={user}
        wishCode={activeWishCode}
        onSignIn={handleSignIn}
        onSignOut={handleSignOut}
        onOpenSettings={() => setModalTab('settings')}
        onNavigate={setActiveTab}
        simpleMode={isSimpleWishFlow || isInviteFlow}
        t={t}
      />

      {authNotice && (
        <div className="max-w-xl mx-auto mt-3 px-4 w-full">
          <div className="p-3 rounded-xl bg-amber-950/60 border border-amber-400/35 text-xs text-amber-200 flex items-center justify-between gap-2">
            <span>{authNotice}</span>
            <button
              type="button"
              onClick={() => setAuthNotice(null)}
              className="text-slate-300 hover:text-white cursor-pointer"
            >
              {t.close}
            </button>
          </div>
        </div>
      )}

      <main className="flex-1">
        {!authReady ? (
          <div className="min-h-[60vh] flex items-center justify-center">
            <p className="font-display text-sm tracking-[0.2em] text-amber-300">WISH TOGETHER</p>
          </div>
        ) : isSimpleWishFlow || isInviteFlow ? (
          <WishConnectionView
            user={user}
            onSignIn={() => void handleSignIn()}
          />
        ) : (
          <>
            {activeTab === 'home' && (
              <HomeView
                user={user}
                stats={stats}
                settings={settings}
                sharedEarth={sharedEarth}
                markers={markers}
                participant={participant}
                myWish={myWish}
                draftWish={draftWish}
                dualLinks={dualLinks}
                dualArcs={dualArcs}
                liveCurrentCoords={liveCurrentCoords}
                liveCurrentCity={liveCurrentCity}
                goldenAuraActive={goldenAuraActive}
                viralSpot={viralSpot}
                incomingDualStatus={dismissedDualInvite ? null : incomingDualStatus}
                onDismissViralSpot={() => {
                  setViralSpot(null);
                  setIncomingDualStatus(null);
                  setDismissedDualInvite(true);
                }}
                onSignIn={handleSignIn}
                onParticipantUpdated={handleParticipantUpdated}
                selectedCountry={selectedCountry}
                countryCatalog={countryCatalog}
                onChangeCountry={setSelectedCountry}
                language={language}
                wishCode={activeWishCode}
                freeReferralCode={resolvedReferralCode}
                onRecordShare={handleRecordShare}
                serverNowMs={serverNowMs}
                celebrationActive={celebrationActive}
                wishLaunchCount={wishLaunchCount}
                onNavigate={setActiveTab}
                onOpenLegal={(section) => setModalTab(section)}
                t={t}
              />
            )}

            {activeTab === 'one-wish' && (
              <OneWishView
                user={user}
                userProfile={userProfile}
                participant={participant}
                myWish={myWish}
                draftWish={draftWish}
                wishCode={activeWishCode}
                shareCount={Math.max(userProfile?.shareCount ?? 0, myWish?.shareCount ?? 0, guestShareCount)}
                stats={stats}
                markers={markers}
                dualLinks={dualLinks}
                viralSpot={viralSpot}
                onDualLinkClaimed={handleDualLinkClaimed}
                liveCurrentCoords={liveCurrentCoords}
                locatingLiveDot={locatingLiveDot}
                onCaptureLiveDot={handleCaptureCurrentLocation}
                liveCurrentCity={liveCurrentCity}
                invitesJoined={trueJoinedCount}
                freeReferralCode={resolvedReferralCode}
                sharedOnce={sharedOnce}
                onRecordShare={handleRecordShare}
                onSaveDraftWish={handleSaveDraftWish}
                onDualLinkCreated={handleDualLinkCreated}
                settings={settings}
                countryCatalog={countryCatalog}
                selectedCountry={selectedCountry}
                onChangeCountry={setSelectedCountry}
                gatewayStatus={gatewayStatus}
                language={language}
                celebrationActive={celebrationActive}
                serverNowMs={serverNowMs}
                onSignIn={handleSignIn}
                onParticipantUpdated={handleParticipantUpdated}
                onWishUpdated={handleWishUpdated}
                onNavigate={setActiveTab}
                onOpenRefundPolicy={() => setModalTab('refund')}
                t={t}
              />
            )}

            {activeTab === 'listening' && (
              <ListeningView
                user={user}
                wishCode={activeWishCode}
                shareCount={Math.max(userProfile?.shareCount ?? 0, myWish?.shareCount ?? 0, guestShareCount)}
                joinedCount={trueJoinedCount}
                language={language}
                countryCatalog={countryCatalog}
                celebrationActive={celebrationActive}
                onSignIn={handleSignIn}
                t={t}
              />
            )}

            {activeTab === 'my-wish' && (
              <MyWishView
                user={user}
                userProfile={userProfile}
                participant={participant}
                myWish={myWish}
                draftWish={draftWish}
                wishCode={activeWishCode}
                shareCount={Math.max(userProfile?.shareCount ?? 0, myWish?.shareCount ?? 0, guestShareCount)}
                markers={markers}
                dualLinks={dualLinks}
                liveCurrentCoords={liveCurrentCoords}
                liveCurrentCity={liveCurrentCity}
                locatingLiveDot={locatingLiveDot}
                onCaptureLiveDot={handleCaptureCurrentLocation}
                invitesJoined={trueJoinedCount}
                freeReferralCode={resolvedReferralCode}
                sharedOnce={sharedOnce}
                onRecordShare={handleRecordShare}
                onUpdateDraftWish={handleSaveDraftWish}
                settings={settings}
                countryCatalog={countryCatalog}
                selectedCountry={selectedCountry}
                language={language}
                serverNowMs={serverNowMs}
                celebrationActive={celebrationActive}
                onSignIn={handleSignIn}
                onParticipantUpdated={handleParticipantUpdated}
                onWishUpdated={handleWishUpdated}
                onNavigate={setActiveTab}
                t={t}
              />
            )}

            {activeTab === 'admin' && isAdmin && (
              <AdminDashboard
                settings={settings}
                gatewayStatus={gatewayStatus}
                onSettingsUpdated={setSettings}
                previewCelebration={previewCelebration}
                onTogglePreviewCelebration={() => setPreviewCelebration((p) => !p)}
              />
            )}
          </>
        )}
      </main>

      {!isSimpleWishFlow && !isInviteFlow && <BottomNav activeTab={activeTab} onSelect={setActiveTab} t={t} />}

      {!isSimpleWishFlow && !isInviteFlow && (
        <LegalAndSettingsModal
          activeTab={modalTab}
          onClose={() => setModalTab(null)}
          onSelectTab={setModalTab}
          language={language}
          onChangeLanguage={handleChangeLanguage}
          selectedCountry={selectedCountry}
          countryCatalog={countryCatalog}
          onChangeCountry={setSelectedCountry}
          isAdmin={isAdmin}
          onOpenAdmin={() => {
            setModalTab(null);
            setActiveTab('admin');
          }}
          t={t}
        />
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <MainApp />
    </ErrorBoundary>
  );
}
