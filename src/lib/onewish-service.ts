import {
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  runTransaction,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import { auth, authFetch, db, handleFirestoreError, OperationType } from './firebase.ts';
import { getLocalNewYear2027Timestamp } from './event-time.ts';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  DEFAULT_COUNTRY_CATALOG,
  EVENT_TARGET_UTC,
  formatUniqueWishCode,
  normalizeReferralCodeDisplay,
  wishCodeToLookupId,
  type CountryConfig,
  type CountryCounter,
  type DualStarLink,
  type EarthMarker,
  type GlobalSettings,
  type GlobalStats,
  type ModerationReport,
  type Participant,
  type PaymentGatewayStatus,
  type PaymentRecord,
  type PublicConnection,
  type ReferralRecord,
  type UserNotification,
  type UserProfile,
  type Wish,
  type WishInvite,
  type SimpleWish,
  type ConnectionRequest,
  type WishCategory,
} from '../types/onewish.ts';

export const PAYMENTS_TEMPORARILY_DISABLED = import.meta.env.VITE_PAYMENTS_ENABLED !== 'true';

export const DEFAULT_GLOBAL_SETTINGS: GlobalSettings = {
  maxWishChars: 280,
  allowWishEditBeforeEvent: true,
  locationSharingEnabled: true,
  stripeEnabled: false,
  razorpayEnabled: false,
  eventTimestampUtc: EVENT_TARGET_UTC,
  eventHeadline: 'Every heart has a wish. What is yours?',
  eventSubtext:
    'On 1 January 2027, people across the world will come together for one special moment. Share your wish and become part of something bigger.',
  celebrationMessage:
    'Your wish has joined thousands of dreams, hopes and wishes from people across the world. As we welcome 2027, remember that you are not alone in what you hope for.',
  enabledLanguages: ['en', 'hi', 'mr', 'es', 'pt', 'ar', 'fr', 'zh', 'de', 'ja', 'id'],
  countryPricingJson: JSON.stringify(DEFAULT_COUNTRY_CATALOG),
  updatedAt: new Date().toISOString(),
};

/**
 * Geographically blurs coordinates to ~35km approximate city radius
 * so exact home/GPS coordinates are NEVER persisted or exposed publicly.
 */
export function blurCoordinates(lat: number, lng: number): { approxLat: number; approxLng: number } {
  const latJitter = (Math.random() - 0.5) * 0.55;
  const lngJitter = (Math.random() - 0.5) * 0.55;
  return {
    approxLat: Math.max(-85, Math.min(85, Number((lat + latJitter).toFixed(2)))),
    approxLng: Math.max(-180, Math.min(180, Number((lng + lngJitter).toFixed(2)))),
  };
}

export interface CityLocation {
  city: string;
  countryCode: string;
  lat: number;
  lng: number;
}

type NominatimResult = {
  lat?: string;
  lon?: string;
  name?: string;
  address?: Record<string, string | undefined>;
};

function cityNameFromAddress(address?: Record<string, string | undefined>): string | undefined {
  return address?.city ||
    address?.town ||
    address?.village ||
    address?.municipality ||
    address?.county;
}

function getCountryCode(address?: Record<string, string | undefined>): string | undefined {
  const countryCode = address?.country_code?.toUpperCase();
  return countryCode && /^[A-Z]{2}$/.test(countryCode) ? countryCode : undefined;
}

export async function reverseGeocodeLocation(lat: number, lng: number): Promise<CityLocation> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 5000);
  try {
    const url = new URL('https://nominatim.openstreetmap.org/reverse');
    url.search = new URLSearchParams({
      format: 'jsonv2',
      lat: String(Number(lat.toFixed(2))),
      lon: String(Number(lng.toFixed(2))),
      zoom: '10',
      addressdetails: '1',
    }).toString();
    const response = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`City lookup failed (${response.status}).`);
    const data = (await response.json()) as NominatimResult;
    const city = cityNameFromAddress(data.address);
    const countryCode = getCountryCode(data.address);
    if (!city || !countryCode) throw new Error('Could not identify a city at this location.');
    return { city: city.trim().slice(0, 80), countryCode, lat, lng };
  } finally {
    clearTimeout(timeout);
  }
}

export async function geocodeCity(cityQuery: string): Promise<CityLocation> {
  const cleanQuery = cityQuery.trim().slice(0, 100);
  if (cleanQuery.length < 2) throw new Error('Enter a city name.');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 7000);
  try {
    const url = new URL('https://nominatim.openstreetmap.org/search');
    url.search = new URLSearchParams({
      format: 'jsonv2',
      q: cleanQuery,
      limit: '1',
      addressdetails: '1',
    }).toString();
    const response = await fetch(url.toString(), {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`City lookup failed (${response.status}).`);
    const results = (await response.json()) as NominatimResult[];
    const match = results[0];
    const lat = Number(match?.lat);
    const lng = Number(match?.lon);
    const city = cityNameFromAddress(match?.address) || match?.name;
    const countryCode = getCountryCode(match?.address);
    if (!match || !city || !countryCode || !Number.isFinite(lat) || !Number.isFinite(lng)) {
      throw new Error('No matching city found. Try adding the country name.');
    }
    return { city: city.trim().slice(0, 80), countryCode, lat, lng };
  } finally {
    clearTimeout(timeout);
  }
}

export async function reverseGeocodeCity(
  lat: number,
  lng: number,
  fallbackCity: string,
): Promise<string> {
  try {
    const location = await reverseGeocodeLocation(lat, lng);
    return location.city || fallbackCity;
  } catch (error) {
    console.warn('Could not resolve current city:', error);
    return fallbackCity;
  }
}

export function parseCountryCatalog(settings?: GlobalSettings | null): CountryConfig[] {
  if (!settings?.countryPricingJson) return DEFAULT_COUNTRY_CATALOG;
  try {
    const parsed = JSON.parse(settings.countryPricingJson);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.map((item: CountryConfig) => {
        const def = DEFAULT_COUNTRY_CATALOG.find((d) => d.code === item.code);
        const unifiedPrice =
          typeof item.dualStarPrice === 'number' && item.dualStarPrice > item.price
            ? item.dualStarPrice
            : def && item.price < def.price
              ? def.price
              : item.price;
        return {
          ...item,
          price: unifiedPrice,
          dualStarPrice: unifiedPrice,
        };
      });
    }
  } catch {
    // Fallback to default catalog
  }
  return DEFAULT_COUNTRY_CATALOG;
}

export async function fetchAuthoritativeServerTime(timeZone?: string): Promise<{
  serverUtcMs: number;
  eventTimestampUtc: string;
  eventReached: boolean;
}> {
  try {
    const zone = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const params = new URLSearchParams();
    if (zone) params.set('timeZone', zone);
    const res = await fetch(`/api/time?${params.toString()}`, { cache: 'no-store' });
    if (res.ok) {
      const data = await res.json();
      return {
        serverUtcMs: Number(data.serverUtcMs) || Date.now(),
        eventTimestampUtc: data.eventTimestampUtc || EVENT_TARGET_UTC,
        eventReached: Boolean(data.eventReached),
      };
    }
  } catch {
    // Graceful network fallback
  }
  const now = Date.now();
  const target = getLocalNewYear2027Timestamp();
  return {
    serverUtcMs: now,
    eventTimestampUtc: new Date(target).toISOString(),
    eventReached: now >= target,
  };
}

export async function scheduleWishReminder(timeZone: string): Promise<void> {
  const response = await authFetch('/api/reminders/schedule', {
    method: 'POST',
    body: JSON.stringify({ timeZone }),
  });
  const result = (await response.json().catch(() => ({}))) as { error?: unknown };
  if (!response.ok) {
    throw new Error(
      typeof result.error === 'string' ? result.error : 'Could not schedule your email reminder.',
    );
  }
}

export function detectInitialVisitorCountrySync(catalog: CountryConfig[]): CountryConfig {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  const tzMatch = catalog.find((c) => c.timezone === tz);
  if (tzMatch) return tzMatch;

  if (tz.startsWith('Asia/Calcutta') || tz.startsWith('Asia/Kolkata')) {
    return catalog.find((c) => c.code === 'IN') || catalog[0];
  }
  if (tz.startsWith('Europe/London')) {
    return catalog.find((c) => c.code === 'GB') || catalog[0];
  }
  if (tz.startsWith('Europe/')) {
    return catalog.find((c) => c.currency === 'EUR') || catalog[0];
  }
  if (tz.startsWith('America/Sao_Paulo')) {
    return catalog.find((c) => c.code === 'BR') || catalog[0];
  }
  if (tz.startsWith('Asia/Tokyo')) {
    return catalog.find((c) => c.code === 'JP') || catalog[0];
  }

  const langs = typeof navigator !== 'undefined' ? navigator.languages || [navigator.language] : [];
  const baseLangToCountry: Record<string, string> = {
    hi: 'IN',
    mr: 'IN',
    pt: 'BR',
    ja: 'JP',
    es: 'ES',
    fr: 'FR',
    de: 'DE',
    zh: 'CN',
    id: 'ID',
    ko: 'KR',
    ar: 'AE',
  };
  for (const l of langs) {
    const parts = String(l || '').split(/[-_]/);
    if (parts.length >= 2) {
      const region = parts[1].toUpperCase();
      const regionMatch = catalog.find((c) => c.code === region);
      if (regionMatch) return regionMatch;
    }
    const base = parts[0]?.toLowerCase();
    if (base && baseLangToCountry[base]) {
      const baseMatch = catalog.find((c) => c.code === baseLangToCountry[base]);
      if (baseMatch) return baseMatch;
    }
  }

  return catalog.find((c) => c.code === 'US') || catalog[0];
}

export async function detectVisitorCountry(catalog: CountryConfig[]): Promise<CountryConfig> {
  try {
    const res = await fetch('/api/geo');
    if (res.ok) {
      const data = await res.json();
      const match = catalog.find((c) => c.code === String(data.countryCode || '').toUpperCase());
      if (match) return match;
    }
  } catch {
    // Ignore geo failure and infer from browser Intl timezone / locale
  }

  return detectInitialVisitorCountrySync(catalog);
}

export async function fetchPaymentGatewayStatus(): Promise<PaymentGatewayStatus> {
  try {
    const res = await fetch('/api/payments/config-status');
    if (res.ok) {
      return await res.json();
    }
  } catch {
    // Ignore
  }
  return {
    stripeConfigured: false,
    razorpayConfigured: false,
    razorpayKeyId: null,
    geminiConfigured: false,
  };
}

export async function ensureUserProfile(
  uid: string,
  email: string,
  displayName?: string | null,
  preferredLanguage = 'en',
  countryCode?: string,
): Promise<UserProfile> {
  const path = `users/${uid}`;
  try {
    const userRef = doc(db, 'users', uid);
    const participantRef = doc(db, 'participants', uid);
    const now = new Date().toISOString();

    const profile = await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      if (userSnap.exists()) {
        const existingData = userSnap.data() as UserProfile;
        if (existingData.wishCode && /^#[a-z]{2,4}[0-9]{1,8}$/.test(existingData.wishCode)) {
          return existingData;
        }
      }

      const participantSnap = await tx.get(participantRef);
      const existingData = userSnap.exists() ? (userSnap.data() as UserProfile) : null;
      const cc =
        (countryCode || existingData?.countryCode || 'US')
          .toUpperCase()
          .replace(/[^A-Z]/g, '')
          .slice(0, 2) || 'US';
      const matchedCountry = DEFAULT_COUNTRY_CATALOG.find((c) => c.code === cc);
      const countryName = matchedCountry?.name || cc;
      const countryRef = doc(db, 'country_counters', cc);
      const countrySnap = await tx.get(countryRef);

      let wishCode: string;
      const existingParticipantCode = participantSnap.exists()
        ? (participantSnap.data() as Participant).participantCode
        : undefined;

      if (existingParticipantCode && /^#[a-z]{2,4}[0-9]{1,8}$/.test(existingParticipantCode)) {
        wishCode = existingParticipantCode;
      } else {
        const currentCountry: CountryCounter = countrySnap.exists()
          ? (countrySnap.data() as CountryCounter)
          : {
              countryCode: cc,
              countryName,
              lastSeq: 0,
              paidCount: 0,
              wishCount: 0,
              updatedAt: now,
            };
        const nextSeq = currentCountry.lastSeq + 1;
        wishCode = formatUniqueWishCode(cc, nextSeq);

        tx.set(countryRef, {
          countryCode: cc,
          countryName: currentCountry.countryName || countryName,
          lastSeq: nextSeq,
          paidCount: currentCountry.paidCount,
          wishCount: currentCountry.wishCount,
          updatedAt: now,
        });
      }

      if (existingData) {
        const updatedProfile: UserProfile = {
          ...existingData,
          countryCode: existingData.countryCode || cc,
          wishCode,
          shareCount: existingData.shareCount ?? 0,
          updatedAt: now,
        };
        tx.update(userRef, {
          countryCode: updatedProfile.countryCode,
          wishCode,
          shareCount: updatedProfile.shareCount,
          updatedAt: now,
        });
        return updatedProfile;
      }

      const newProfile: UserProfile = {
        uid,
        email,
        ...(displayName ? { displayName: displayName.slice(0, 120) } : {}),
        preferredLanguage: preferredLanguage.slice(0, 10),
        countryCode: cc,
        wishCode,
        shareCount: 0,
        joinedCount: 0,
        createdAt: now,
        updatedAt: now,
      };
      tx.set(userRef, newProfile);
      return newProfile;
    });

    return profile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserPreferredLanguage(uid: string, preferredLanguage: string): Promise<void> {
  const path = `users/${uid}`;
  try {
    await updateDoc(doc(db, 'users', uid), {
      preferredLanguage: preferredLanguage.slice(0, 10),
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchGlobalSettings(): Promise<GlobalSettings> {
  const path = 'settings/global';
  try {
    const snap = await getDoc(doc(db, 'settings', 'global'));
    if (snap.exists()) {
      return snap.data() as GlobalSettings;
    }
    return DEFAULT_GLOBAL_SETTINGS;
  } catch {
    return DEFAULT_GLOBAL_SETTINGS;
  }
}

export async function fetchGlobalStats(): Promise<GlobalStats> {
  try {
    const snap = await getDoc(doc(db, 'stats', 'global'));
    if (snap.exists()) {
      return snap.data() as GlobalStats;
    }
    return {
      peopleJoined: 0,
      wishesSubmitted: 0,
      countriesCount: 0,
      updatedAt: new Date().toISOString(),
    };
  } catch {
    return {
      peopleJoined: 0,
      wishesSubmitted: 0,
      countriesCount: 0,
      updatedAt: new Date().toISOString(),
    };
  }
}

export async function fetchPublicEarthMarkers(): Promise<EarthMarker[]> {
  try {
    const q = query(
      collection(db, 'earth_markers'),
      where('active', '==', true),
      limit(300),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as EarthMarker);
  } catch (error) {
    console.warn('Could not load public earth markers:', error);
    return [];
  }
}

export async function fetchPublicConnections(): Promise<PublicConnection[]> {
  try {
    const q = query(
      collection(db, 'public_connections'),
      where('active', '==', true),
      limit(300),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as PublicConnection);
  } catch (error) {
    console.warn('Could not load public connections:', error);
    return [];
  }
}

export async function fetchCountryCounters(): Promise<CountryCounter[]> {
  try {
    const q = query(collection(db, 'country_counters'), limit(250));
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as CountryCounter);
  } catch {
    return [];
  }
}

export async function fetchMyParticipant(uid: string): Promise<Participant | null> {
  const path = `participants/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'participants', uid));
    return snap.exists() ? (snap.data() as Participant) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchMyWish(uid: string): Promise<Wish | null> {
  const path = `wishes/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'wishes', uid));
    return snap.exists() ? (snap.data() as Wish) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function fetchMyReferrals(uid: string): Promise<ReferralRecord[]> {
  const path = 'referrals';
  try {
    const q = query(
      collection(db, 'referrals'),
      where('referrerUid', '==', uid),
      limit(100),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as ReferralRecord);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function fetchMyNotifications(uid: string): Promise<UserNotification[]> {
  const path = 'notifications';
  try {
    const q = query(
      collection(db, 'notifications'),
      where('uid', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as UserNotification)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  const path = `notifications/${notifId}`;
  try {
    await updateDoc(doc(db, 'notifications', notifId), { read: true });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export { wishCodeToLookupId, normalizeReferralCodeDisplay };

export async function validateReferralCode(
  code: string,
  currentUid?: string,
): Promise<{ valid: boolean; ownerUid?: string; reason?: string }> {
  const normalized = wishCodeToLookupId(code);
  if (!normalized || normalized.length < 4 || !/^[A-Z0-9-]+$/.test(normalized)) {
    return { valid: false, reason: 'Invalid referral code format.' };
  }
  try {
    const snap = await getDoc(doc(db, 'referral_codes', normalized));
    if (!snap.exists()) {
      return { valid: false, reason: 'Referral code not found.' };
    }
    const data = snap.data() as { ownerUid: string; code: string };
    if (currentUid && data.ownerUid === currentUid) {
      return { valid: false, reason: 'Self-referrals are not permitted.' };
    }
    return { valid: true, ownerUid: data.ownerUid };
  } catch {
    return { valid: false, reason: 'Unable to validate referral code right now.' };
  }
}

export async function ensureFreeReferralCode(
  uid: string,
  countryCode: string,
  wishCode?: string,
): Promise<string> {
  const cc = (countryCode || 'US').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) || 'US';
  const cleanUid = uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase();
  const displayCode =
    wishCode && /^#?[a-z]{2,4}[0-9]{1,8}$/i.test(wishCode.trim())
      ? normalizeReferralCodeDisplay(wishCode)
      : `OW${cc}${cleanUid}`;
  const lookupId = wishCodeToLookupId(displayCode);

  try {
    const refDoc = doc(db, 'referral_codes', lookupId);
    const snap = await getDoc(refDoc);
    if (snap.exists()) {
      const data = snap.data() as { ownerUid?: string };
      if (data.ownerUid === uid) return displayCode;
    } else {
      await setDoc(refDoc, {
        code: lookupId,
        ownerUid: uid,
        createdAt: new Date().toISOString(),
      });
      return displayCode;
    }
  } catch {
    // Fallback if offline or unverified email
  }
  return displayCode;
}

export async function recordFreeWishReferral(params: {
  referredByCode: string;
  referredUid: string;
  countryCode: string;
}): Promise<boolean> {
  const lookupId = wishCodeToLookupId(params.referredByCode);
  const displayCode = normalizeReferralCodeDisplay(params.referredByCode);
  if (!lookupId || lookupId.length < 4) return false;
  const check = await validateReferralCode(lookupId, params.referredUid);
  if (!check.valid || !check.ownerUid || check.ownerUid === params.referredUid) return false;

  const referralId = `join_${params.referredUid}_${check.ownerUid}`.slice(0, 128);
  const refDoc = doc(db, 'referrals', referralId);
  const ownerUserRef = doc(db, 'users', check.ownerUid);
  const ownerWishRef = doc(db, 'wishes', check.ownerUid);

  try {
    return await runTransaction(db, async (tx) => {
      const existing = await tx.get(refDoc);
      if (existing.exists()) return false;

      const ownerUserSnap = await tx.get(ownerUserRef);
      const ownerWishSnap = await tx.get(ownerWishRef);

      const now = new Date().toISOString();
      const record: ReferralRecord = {
        id: referralId,
        referrerUid: check.ownerUid!,
        referrerCode: displayCode,
        referredUid: params.referredUid,
        countryCode: (params.countryCode || 'US').toUpperCase().slice(0, 2) || 'US',
        paymentStatus: 'pending',
        conversionStatus: 'converted',
        createdAt: now,
        updatedAt: now,
      };
      tx.set(refDoc, record);

      if (ownerUserSnap.exists()) {
        const nextJoined = ((ownerUserSnap.data() as UserProfile).joinedCount ?? 0) + 1;
        tx.update(ownerUserRef, {
          joinedCount: nextJoined,
          updatedAt: now,
        });
      }

      if (ownerWishSnap.exists()) {
        const nextJoined = ((ownerWishSnap.data() as Wish).joinedCount ?? 0) + 1;
        tx.update(ownerWishRef, {
          joinedCount: nextJoined,
          updatedAt: now,
        });
      }

      return true;
    });
  } catch {
    return false;
  }
}

export async function recordFailedPaymentAttempt(params: {
  uid: string;
  country: CountryConfig;
  provider: 'stripe' | 'razorpay';
  transactionId: string;
  reason: string;
}): Promise<void> {
  const now = new Date().toISOString();
  const paymentId = `pay_${params.uid.slice(0, 8)}_${Date.now()}`;
  const path = `payments/${paymentId}`;
  try {
    const record: PaymentRecord = {
      id: paymentId,
      uid: params.uid,
      countryCode: params.country.code,
      currency: params.country.currency,
      amount: params.country.price,
      provider: params.provider,
      transactionId: params.transactionId.slice(0, 128),
      status: 'failed',
      failureReason: params.reason.slice(0, 300),
      createdAt: now,
      updatedAt: now,
    };
    await setDoc(doc(db, 'payments', paymentId), record);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function registerVerifiedParticipant(params: {
  uid: string;
  country: CountryConfig;
  provider: 'stripe' | 'razorpay' | 'admin_grant';
  transactionId: string;
  referredByCode?: string;
  locationSharingEnabled: boolean;
  nameOnGlobeConsent?: boolean;
  publicDotName?: string;
  city?: string;
  rawLat?: number;
  rawLng?: number;
}): Promise<Participant> {
  const now = new Date().toISOString();
  const trimmedRef = params.referredByCode ? normalizeReferralCodeDisplay(params.referredByCode) : undefined;
  let referrerUid: string | undefined;

  if (trimmedRef) {
    const refCheck = await validateReferralCode(trimmedRef, params.uid);
    if (refCheck.valid && refCheck.ownerUid) {
      referrerUid = refCheck.ownerUid;
    }
  }

  const blurred = params.locationSharingEnabled
    ? blurCoordinates(params.rawLat ?? params.country.lat, params.rawLng ?? params.country.lng)
    : null;
  const cleanPublicName =
    params.nameOnGlobeConsent && params.publicDotName?.trim()
      ? params.publicDotName.trim().slice(0, 32)
      : undefined;

  const participantRef = doc(db, 'participants', params.uid);
  const countryRef = doc(db, 'country_counters', params.country.code);
  const statsRef = doc(db, 'stats', 'global');
  const paymentId = `pay_${params.uid.slice(0, 8)}_${Date.now()}`;
  const paymentRef = doc(db, 'payments', paymentId);
  const notifId = `notif_pay_${params.uid.slice(0, 8)}_${Date.now()}`;
  const notifRef = doc(db, 'notifications', notifId);

  try {
    const created = await runTransaction(db, async (tx) => {
      // Phase 1: ALL reads first
      const existingParticipant = await tx.get(participantRef);
      if (existingParticipant.exists()) {
        return existingParticipant.data() as Participant;
      }

      const userRef = doc(db, 'users', params.uid);
      const userSnap = await tx.get(userRef);
      const countrySnap = await tx.get(countryRef);
      const statsSnap = await tx.get(statsRef);

      const currentCountry: CountryCounter = countrySnap.exists()
        ? (countrySnap.data() as CountryCounter)
        : {
            countryCode: params.country.code,
            countryName: params.country.name,
            lastSeq: 0,
            paidCount: 0,
            wishCount: 0,
            updatedAt: now,
          };

      const isNewCountry = !countrySnap.exists() || currentCountry.paidCount === 0;
      const existingUserWishCode = userSnap.exists()
        ? (userSnap.data() as UserProfile).wishCode
        : undefined;
      const hasExistingShortCode = Boolean(
        existingUserWishCode && /^#[a-z]{2,4}[0-9]{1,8}$/.test(existingUserWishCode),
      );
      const nextSeq = hasExistingShortCode ? currentCountry.lastSeq : currentCountry.lastSeq + 1;
      const participantCode = hasExistingShortCode
        ? existingUserWishCode!
        : formatUniqueWishCode(params.country.code, Math.max(1, nextSeq));

      const myReferralCode = participantCode;
      const lookupCodeId = wishCodeToLookupId(participantCode);
      const refLookupRef = doc(db, 'referral_codes', lookupCodeId);
      const refLookupSnap = await tx.get(refLookupRef);

      const joinRefId = referrerUid ? `join_${params.uid}_${referrerUid}`.slice(0, 128) : null;
      const joinRefDoc = joinRefId ? doc(db, 'referrals', joinRefId) : null;
      const joinRefSnap = joinRefDoc ? await tx.get(joinRefDoc) : null;
      const referrerUserRef = referrerUid ? doc(db, 'users', referrerUid) : null;
      const referrerUserSnap = referrerUserRef ? await tx.get(referrerUserRef) : null;
      const referrerWishRef = referrerUid ? doc(db, 'wishes', referrerUid) : null;
      const referrerWishSnap = referrerWishRef ? await tx.get(referrerWishRef) : null;

      const currentStats: GlobalStats = statsSnap.exists()
        ? (statsSnap.data() as GlobalStats)
        : {
            peopleJoined: 0,
            wishesSubmitted: 0,
            countriesCount: 0,
            updatedAt: now,
          };

      const participant: Participant = {
        uid: params.uid,
        participantCode,
        countryCode: params.country.code,
        countryName: params.country.name,
        currency: params.country.currency,
        amountPaid: params.provider === 'admin_grant' ? 0 : params.country.price,
        paymentStatus: 'paid',
        paymentProvider: params.provider,
        transactionId: params.transactionId.slice(0, 128),
        referralCode: myReferralCode,
        ...(referrerUid && trimmedRef ? { referredByCode: trimmedRef, referredByUid: referrerUid } : {}),
        referralCount: 0,
        locationSharingEnabled: params.locationSharingEnabled,
        nameOnGlobeConsent: Boolean(cleanPublicName),
        ...(cleanPublicName ? { publicDotName: cleanPublicName } : {}),
        ...(params.city?.trim()
          ? { approxCity: params.city.trim().slice(0, 80) }
          : {}),
        ...(blurred
          ? {
              approxLat: blurred.approxLat,
              approxLng: blurred.approxLng,
            }
          : {}),
        suspended: false,
        createdAt: now,
        updatedAt: now,
      };

      const feeEstimate =
        params.provider === 'admin_grant' ? 0 : Number((params.country.price * 0.029).toFixed(2));

      const paymentRecord: PaymentRecord = {
        id: paymentId,
        uid: params.uid,
        participantCode,
        countryCode: params.country.code,
        currency: params.country.currency,
        amount: params.provider === 'admin_grant' ? 0 : params.country.price,
        providerFeeEstimate: feeEstimate,
        provider: params.provider,
        transactionId: params.transactionId.slice(0, 128),
        status: 'paid',
        createdAt: now,
        updatedAt: now,
      };

      // Phase 2: ALL writes
      tx.set(participantRef, participant);
      if (userSnap.exists() && !hasExistingShortCode) {
        tx.update(userRef, {
          wishCode: participantCode,
          updatedAt: now,
        });
      }
      tx.set(countryRef, {
        countryCode: params.country.code,
        countryName: params.country.name,
        lastSeq: Math.max(nextSeq, currentCountry.lastSeq),
        paidCount: currentCountry.paidCount + 1,
        wishCount: currentCountry.wishCount,
        updatedAt: now,
      });
      tx.set(statsRef, {
        peopleJoined: currentStats.peopleJoined + 1,
        wishesSubmitted: currentStats.wishesSubmitted,
        countriesCount: currentStats.countriesCount + (isNewCountry ? 1 : 0),
        updatedAt: now,
      });
      if (params.provider !== 'admin_grant') {
        tx.set(paymentRef, paymentRecord);
      }
      if (!refLookupSnap.exists()) {
        tx.set(refLookupRef, {
          code: lookupCodeId,
          ownerUid: params.uid,
          createdAt: now,
        });
      }

      if (referrerUid && trimmedRef) {
        if (joinRefId && joinRefDoc && joinRefSnap && !joinRefSnap.exists()) {
          const referralRecord: ReferralRecord = {
            id: joinRefId,
            referrerUid,
            referrerCode: trimmedRef,
            referredUid: params.uid,
            referredParticipantCode: participantCode,
            countryCode: params.country.code,
            paymentStatus: params.provider === 'admin_grant' ? 'pending' : 'paid',
            conversionStatus: 'converted',
            createdAt: now,
            updatedAt: now,
          };
          tx.set(joinRefDoc, referralRecord);

          if (referrerUserRef && referrerUserSnap?.exists()) {
            const nextJoined = ((referrerUserSnap.data() as UserProfile).joinedCount ?? 0) + 1;
            tx.update(referrerUserRef, { joinedCount: nextJoined, updatedAt: now });
          }
          if (referrerWishRef && referrerWishSnap?.exists()) {
            const nextJoined = ((referrerWishSnap.data() as Wish).joinedCount ?? 0) + 1;
            tx.update(referrerWishRef, { joinedCount: nextJoined, updatedAt: now });
          }
        } else {
          const referralId = `ref_${params.uid.slice(0, 16)}_${Date.now()}`;
          const referralRecord: ReferralRecord = {
            id: referralId,
            referrerUid,
            referrerCode: trimmedRef,
            referredUid: params.uid,
            referredParticipantCode: participantCode,
            countryCode: params.country.code,
            paymentStatus: params.provider === 'admin_grant' ? 'pending' : 'paid',
            conversionStatus: 'converted',
            createdAt: now,
            updatedAt: now,
          };
          tx.set(doc(db, 'referrals', referralId), referralRecord);
        }
      }

      if (blurred) {
        const marker: EarthMarker = {
          uid: params.uid,
          countryCode: params.country.code,
          approxLat: blurred.approxLat,
          approxLng: blurred.approxLng,
          hasWish: false,
          active: true,
          ...(cleanPublicName ? { publicName: cleanPublicName } : {}),
          updatedAt: now,
        };
        tx.set(doc(db, 'earth_markers', params.uid), marker);
      }

      const notif: UserNotification = {
        id: notifId,
        uid: params.uid,
        type: params.provider === 'admin_grant' ? 'system' : 'payment_confirmed',
        title: 'Participation Confirmed',
        message: `Welcome to WISH TOGETHER! Your permanent participant code is ${participantCode}.`,
        read: false,
        createdAt: now,
      };
      tx.set(notifRef, notif);

      return participant;
    });

    return created;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `participants/${params.uid}`);
  }
}

export async function submitOrUpdateWish(params: {
  uid: string;
  participant?: Participant | null;
  userProfile?: UserProfile | null;
  country?: CountryConfig;
  text: string;
  newYearWishText?: string;
  category: WishCategory;
  language: string;
  isPublic: boolean;
  countryConsent: boolean;
  locationSharingEnabled: boolean;
  nameOnGlobeConsent?: boolean;
  publicDotName?: string;
  rawLat?: number;
  rawLng?: number;
  initialShareCount?: number;
}): Promise<{ wish: Wish; isNew: boolean }> {
  const now = new Date().toISOString();
  const cleanText = params.text.trim();
  const cleanNewYear = params.newYearWishText?.trim().slice(0, 500) || undefined;
  const isPaid = Boolean(
    params.participant && params.participant.paymentStatus === 'paid' && !params.participant.suspended,
  );
  const resolvedCountryCode =
    params.participant?.countryCode ||
    params.userProfile?.countryCode ||
    params.country?.code ||
    'US';
  const resolvedCountryName =
    params.participant?.countryName ||
    params.country?.name ||
    DEFAULT_COUNTRY_CATALOG.find((c) => c.code === resolvedCountryCode)?.name ||
    resolvedCountryCode;
  const fallbackLat =
    params.rawLat ?? params.participant?.approxLat ?? params.country?.lat ?? 0;
  const fallbackLng =
    params.rawLng ?? params.participant?.approxLng ?? params.country?.lng ?? 0;

  const wishRef = doc(db, 'wishes', params.uid);
  const statsRef = doc(db, 'stats', 'global');
  const countryRef = doc(db, 'country_counters', resolvedCountryCode);
  const markerRef = doc(db, 'earth_markers', params.uid);
  const participantRef = doc(db, 'participants', params.uid);
  const userRef = doc(db, 'users', params.uid);

  const blurred = params.locationSharingEnabled
    ? blurCoordinates(fallbackLat, fallbackLng)
    : null;
  // Public name on Earth marker remains reserved for paid members with explicit consent
  const cleanPublicName =
    isPaid && params.nameOnGlobeConsent && params.publicDotName?.trim()
      ? params.publicDotName.trim().slice(0, 32)
      : undefined;

  try {
    const result = await runTransaction(db, async (tx) => {
      const existingWishSnap = await tx.get(wishRef);
      const userSnap = await tx.get(userRef);
      const statsSnap = await tx.get(statsRef);
      const countrySnap = await tx.get(countryRef);

      const userData = userSnap.exists() ? (userSnap.data() as UserProfile) : params.userProfile;
      const resolvedCode =
        params.participant?.participantCode ||
        userData?.wishCode ||
        formatUniqueWishCode(resolvedCountryCode, 1);

      if (existingWishSnap.exists()) {
        const existingWish = existingWishSnap.data() as Wish;
        const { newYearWishText: _prevNy, ...wishWithoutNy } = existingWish;
        const nextShareCount = Math.max(
          existingWish.shareCount ?? 0,
          params.initialShareCount ?? userData?.shareCount ?? 0,
        );
        const updatedWish: Wish = {
          ...wishWithoutNy,
          text: cleanText,
          ...(cleanNewYear ? { newYearWishText: cleanNewYear } : {}),
          category: params.category,
          language: params.language,
          isPublic: params.isPublic,
          countryConsent: params.countryConsent,
          locationSharingEnabled: params.locationSharingEnabled,
          shareCount: nextShareCount,
          ...(params.countryConsent
            ? {
                countryCode: resolvedCountryCode,
                countryName: resolvedCountryName,
              }
            : {
                countryCode: '',
                countryName: '',
              }),
          updatedAt: now,
        };
        tx.set(wishRef, updatedWish);
        if (blurred) {
          tx.set(markerRef, {
            uid: params.uid,
            countryCode: resolvedCountryCode,
            approxLat: blurred.approxLat,
            approxLng: blurred.approxLng,
            hasWish: true,
            active: true,
            ...(cleanPublicName ? { publicName: cleanPublicName } : {}),
            updatedAt: now,
          });
        }
        if (isPaid && typeof params.nameOnGlobeConsent === 'boolean') {
          tx.update(participantRef, {
            nameOnGlobeConsent: Boolean(cleanPublicName),
            publicDotName: cleanPublicName ?? deleteField(),
            updatedAt: now,
          });
        }
        return { wish: updatedWish, isNew: false };
      }

      const initialShares = Math.max(
        0,
        Math.floor(params.initialShareCount ?? userData?.shareCount ?? 0),
      );
      const newWish: Wish = {
        uid: params.uid,
        participantCode: resolvedCode,
        text: cleanText,
        ...(cleanNewYear ? { newYearWishText: cleanNewYear } : {}),
        category: params.category,
        language: params.language,
        isPublic: params.isPublic,
        status: 'scheduled',
        countryConsent: params.countryConsent,
        locationSharingEnabled: params.locationSharingEnabled,
        ...(params.countryConsent
          ? {
              countryCode: resolvedCountryCode,
              countryName: resolvedCountryName,
            }
          : {}),
        heartsCount: 0,
        reportCount: 0,
        shareCount: initialShares,
        joinedCount: userData?.joinedCount ?? 0,
        createdAt: now,
        updatedAt: now,
      };

      tx.set(wishRef, newWish);

      const currentStats: GlobalStats = statsSnap.exists()
        ? (statsSnap.data() as GlobalStats)
        : { peopleJoined: 1, wishesSubmitted: 0, countriesCount: 1, updatedAt: now };

      tx.set(statsRef, {
        peopleJoined: currentStats.peopleJoined,
        wishesSubmitted: currentStats.wishesSubmitted + 1,
        countriesCount: currentStats.countriesCount,
        updatedAt: now,
      });

      if (countrySnap.exists()) {
        const cc = countrySnap.data() as CountryCounter;
        tx.set(countryRef, {
          ...cc,
          wishCount: cc.wishCount + 1,
          updatedAt: now,
        });
      }

      if (blurred) {
        tx.set(markerRef, {
          uid: params.uid,
          countryCode: resolvedCountryCode,
          approxLat: blurred.approxLat,
          approxLng: blurred.approxLng,
          hasWish: true,
          active: true,
          ...(cleanPublicName ? { publicName: cleanPublicName } : {}),
          updatedAt: now,
        });
        if (isPaid) {
          tx.update(participantRef, {
            locationSharingEnabled: true,
            ...(typeof params.nameOnGlobeConsent === 'boolean'
              ? {
                  nameOnGlobeConsent: Boolean(cleanPublicName),
                  publicDotName: cleanPublicName ?? deleteField(),
                }
              : {}),
            approxLat: blurred.approxLat,
            approxLng: blurred.approxLng,
            updatedAt: now,
          });
        }
      }

      const notifId = `notif_wish_${params.uid.slice(0, 8)}_${Date.now()}`;
      tx.set(doc(db, 'notifications', notifId), {
        id: notifId,
        uid: params.uid,
        type: 'wish_scheduled',
        title: 'Wish Scheduled for 2027',
        message: 'Your wish is sealed and scheduled to arrive at local midnight on 1 January 2027.',
        read: false,
        createdAt: now,
      });

      return { wish: newWish, isNew: true };
    });

    return result;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `wishes/${params.uid}`);
  }
}

export async function updateWishPublicVisibility(params: {
  uid: string;
  isPublic: boolean;
  countryConsent?: boolean;
  countryCode?: string;
  countryName?: string;
}): Promise<void> {
  const path = `wishes/${params.uid}`;
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'wishes', params.uid), {
      isPublic: params.isPublic,
      ...(typeof params.countryConsent === 'boolean'
        ? {
            countryConsent: params.countryConsent,
            countryCode: params.countryConsent ? params.countryCode || '' : '',
            countryName: params.countryConsent ? params.countryName || '' : '',
          }
        : {}),
      updatedAt: now,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordWishShareCount(uid: string, delta = 1): Promise<number> {
  const now = new Date().toISOString();
  const safeDelta = Math.max(1, Math.min(10, Math.floor(delta)));
  const userRef = doc(db, 'users', uid);
  const wishRef = doc(db, 'wishes', uid);

  try {
    return await runTransaction(db, async (tx) => {
      const userSnap = await tx.get(userRef);
      const wishSnap = await tx.get(wishRef);

      const userShares = userSnap.exists() ? ((userSnap.data() as UserProfile).shareCount ?? 0) : 0;
      const wishShares = wishSnap.exists() ? ((wishSnap.data() as Wish).shareCount ?? 0) : 0;
      const nextCount = Math.max(userShares, wishShares) + safeDelta;

      if (userSnap.exists()) {
        tx.update(userRef, {
          shareCount: nextCount,
          updatedAt: now,
        });
      }
      if (wishSnap.exists()) {
        tx.update(wishRef, {
          shareCount: nextCount,
          updatedAt: now,
        });
      }
      return nextCount;
    });
  } catch {
    return 0;
  }
}

export async function updateLocationSharing(params: {
  uid: string;
  participant: Participant;
  enabled: boolean;
  countryCoords: { lat: number; lng: number; city: string };
  hasWish: boolean;
}): Promise<void> {
  const now = new Date().toISOString();
  const participantRef = doc(db, 'participants', params.uid);
  const markerRef = doc(db, 'earth_markers', params.uid);
  const cleanName =
    params.participant.nameOnGlobeConsent && params.participant.publicDotName?.trim()
      ? params.participant.publicDotName.trim().slice(0, 32)
      : undefined;

  try {
    if (params.enabled) {
      const blurred = blurCoordinates(params.countryCoords.lat, params.countryCoords.lng);
      await updateDoc(participantRef, {
        locationSharingEnabled: true,
        approxLat: blurred.approxLat,
        approxLng: blurred.approxLng,
        approxCity: params.countryCoords.city,
        updatedAt: now,
      });
      await setDoc(markerRef, {
        uid: params.uid,
        countryCode: params.participant.countryCode,
        approxLat: blurred.approxLat,
        approxLng: blurred.approxLng,
        hasWish: params.hasWish,
        active: true,
        ...(cleanName ? { publicName: cleanName } : {}),
        updatedAt: now,
      });
    } else {
      await updateDoc(participantRef, {
        locationSharingEnabled: false,
        updatedAt: now,
      });
      await deleteDoc(markerRef);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `participants/${params.uid}`);
  }
}

export async function updateParticipantCity(uid: string, city: string): Promise<void> {
  const cleanCity = city.trim().slice(0, 80);
  if (!cleanCity) return;
  const path = `participants/${uid}`;
  try {
    await updateDoc(doc(db, 'participants', uid), {
      approxCity: cleanCity,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateDotNameConsent(params: {
  uid: string;
  participant: Participant;
  allowNameOnGlobe: boolean;
  publicDotName: string;
  hasWish: boolean;
}): Promise<{ nameOnGlobeConsent: boolean; publicDotName?: string }> {
  const now = new Date().toISOString();
  const cleanName =
    params.allowNameOnGlobe && params.publicDotName.trim()
      ? params.publicDotName.trim().slice(0, 32)
      : undefined;
  const participantRef = doc(db, 'participants', params.uid);
  const markerRef = doc(db, 'earth_markers', params.uid);

  try {
    await updateDoc(participantRef, {
      nameOnGlobeConsent: Boolean(cleanName),
      publicDotName: cleanName ?? deleteField(),
      updatedAt: now,
    });
    if (params.participant.locationSharingEnabled && params.participant.approxLat !== undefined && params.participant.approxLng !== undefined) {
      await setDoc(markerRef, {
        uid: params.uid,
        countryCode: params.participant.countryCode,
        approxLat: params.participant.approxLat,
        approxLng: params.participant.approxLng,
        hasWish: params.hasWish,
        active: true,
        ...(cleanName ? { publicName: cleanName } : {}),
        updatedAt: now,
      });
    }
    return {
      nameOnGlobeConsent: Boolean(cleanName),
      ...(cleanName ? { publicDotName: cleanName } : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `participants/${params.uid}`);
  }
}

export async function fetchPublicWishes(options: {
  category?: WishCategory | 'All';
  countryCode?: string;
  sortBy?: 'rank' | 'hearts' | 'newest';
  pageSize?: number;
  cursorDoc?: QueryDocumentSnapshot<DocumentData> | null;
}): Promise<{ wishes: Wish[]; lastDoc: QueryDocumentSnapshot<DocumentData> | null }> {
  const fetchLimit = Math.max(options.pageSize ?? 60, 120);
  const sortMode = options.sortBy ?? 'rank';

  const sortWishes = (list: Wish[]) => {
    const copy = [...list];
    if (sortMode === 'hearts') {
      copy.sort(
        (a, b) =>
          (b.heartsCount ?? 0) - (a.heartsCount ?? 0) ||
          (b.joinedCount ?? 0) - (a.joinedCount ?? 0) ||
          (b.shareCount ?? 0) - (a.shareCount ?? 0) ||
          b.createdAt.localeCompare(a.createdAt),
      );
    } else if (sortMode === 'newest') {
      copy.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    } else {
      // Ranked by number of friends joined via your code (joinedCount desc), then shareCount & hearts
      copy.sort(
        (a, b) =>
          (b.joinedCount ?? 0) - (a.joinedCount ?? 0) ||
          (b.shareCount ?? 0) - (a.shareCount ?? 0) ||
          (b.heartsCount ?? 0) - (a.heartsCount ?? 0) ||
          b.createdAt.localeCompare(a.createdAt),
      );
    }
    return copy;
  };

  try {
    const constraints = [
      where('isPublic', '==', true),
      where('status', 'in', ['scheduled', 'released']),
      ...(options.category && options.category !== 'All'
        ? [where('category', '==', options.category)]
        : []),
      ...(options.countryCode && options.countryCode !== 'ALL'
        ? [where('countryCode', '==', options.countryCode)]
        : []),
      limit(fetchLimit),
    ];

    const q = query(collection(db, 'wishes'), ...constraints);
    const snap = await getDocs(q);
    return {
      wishes: sortWishes(snap.docs.map((d) => d.data() as Wish)),
      lastDoc: null,
    };
  } catch {
    // Fallback if composite index is still building: query public wishes and filter in memory
    try {
      const q = query(
        collection(db, 'wishes'),
        where('isPublic', '==', true),
        limit(120),
      );
      const snap = await getDocs(q);
      let items = snap.docs
        .map((d) => d.data() as Wish)
        .filter((w) => w.status === 'scheduled' || w.status === 'released');
      if (options.category && options.category !== 'All') {
        items = items.filter((w) => w.category === options.category);
      }
      if (options.countryCode && options.countryCode !== 'ALL') {
        items = items.filter((w) => w.countryCode === options.countryCode);
      }
      return { wishes: sortWishes(items), lastDoc: null };
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, 'wishes');
    }
  }
}

export async function heartPublicWish(wishUid: string, myUid: string): Promise<boolean> {
  const wishRef = doc(db, 'wishes', wishUid);
  const heartRef = doc(db, 'wishes', wishUid, 'hearts', myUid);
  const now = new Date().toISOString();

  try {
    return await runTransaction(db, async (tx) => {
      const heartSnap = await tx.get(heartRef);
      if (heartSnap.exists()) {
        return false; // Already hearted
      }
      const wishSnap = await tx.get(wishRef);
      if (!wishSnap.exists()) return false;
      const wishData = wishSnap.data() as Wish;
      tx.set(heartRef, { uid: myUid, createdAt: now });
      tx.update(wishRef, { heartsCount: wishData.heartsCount + 1 });
      return true;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `wishes/${wishUid}`);
  }
}

export async function reportPublicWish(wishUid: string, reporterUid: string, reason: string): Promise<void> {
  const now = new Date().toISOString();
  const reportId = `rep_${reporterUid.slice(0, 8)}_${Date.now()}`;
  try {
    await runTransaction(db, async (tx) => {
      const wishRef = doc(db, 'wishes', wishUid);
      const wishSnap = await tx.get(wishRef);
      if (!wishSnap.exists()) return;
      const wish = wishSnap.data() as Wish;
      tx.set(doc(db, 'reports', reportId), {
        id: reportId,
        wishUid,
        reporterUid,
        reason: reason.trim().slice(0, 300),
        status: 'open',
        createdAt: now,
      });
      tx.update(wishRef, { reportCount: wish.reportCount + 1 });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `reports/${reportId}`);
  }
}

export async function translateDisplayedWish(text: string, targetLangName: string): Promise<string> {
  const res = await authFetch('/api/translate-wish', {
    method: 'POST',
    body: JSON.stringify({ text, targetLanguage: targetLangName }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Translation unavailable');
  }
  const data = await res.json();
  return String(data.translatedText || text);
}

export function isCurrentUserAdmin(): boolean {
  const email = auth.currentUser?.email?.toLowerCase();
  const verified = auth.currentUser?.emailVerified;
  return Boolean(verified && email === BOOTSTRAPPED_ADMIN_EMAIL.toLowerCase());
}

export async function checkIsAdmin(uid: string): Promise<boolean> {
  if (isCurrentUserAdmin()) return true;
  try {
    const snap = await getDoc(doc(db, 'admins', uid));
    return snap.exists();
  } catch {
    return false;
  }
}

// ---------------- ADMIN OPERATIONS ----------------

export async function fetchAdminAllData(): Promise<{
  participants: Participant[];
  wishes: Wish[];
  payments: PaymentRecord[];
  referrals: ReferralRecord[];
  reports: ModerationReport[];
  countries: CountryCounter[];
}> {
  try {
    const [pSnap, wSnap, paySnap, refSnap, repSnap, cSnap] = await Promise.all([
      getDocs(query(collection(db, 'participants'), limit(300))),
      getDocs(query(collection(db, 'wishes'), limit(300))),
      getDocs(query(collection(db, 'payments'), limit(300))),
      getDocs(query(collection(db, 'referrals'), limit(300))),
      getDocs(query(collection(db, 'reports'), limit(200))),
      getDocs(query(collection(db, 'country_counters'), limit(200))),
    ]);

    return {
      participants: pSnap.docs.map((d) => d.data() as Participant),
      wishes: wSnap.docs.map((d) => d.data() as Wish),
      payments: paySnap.docs.map((d) => d.data() as PaymentRecord),
      referrals: refSnap.docs.map((d) => d.data() as ReferralRecord),
      reports: repSnap.docs.map((d) => d.data() as ModerationReport),
      countries: cSnap.docs.map((d) => d.data() as CountryCounter),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'admin_dashboard');
  }
}

export async function adminSaveGlobalSettings(settings: GlobalSettings): Promise<void> {
  try {
    await setDoc(doc(db, 'settings', 'global'), {
      ...settings,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'settings/global');
  }
}

export async function adminModerateWish(
  wishUid: string,
  status: 'scheduled' | 'released' | 'hidden' | 'removed',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'wishes', wishUid), {
      status,
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `wishes/${wishUid}`);
  }
}

export async function adminResolveReport(
  reportId: string,
  status: 'resolved' | 'dismissed',
): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', reportId), { status });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `reports/${reportId}`);
  }
}

export async function adminToggleSuspendParticipant(uid: string, suspended: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'participants', uid), {
      suspended,
      updatedAt: new Date().toISOString(),
    });
    if (suspended) {
      await deleteDoc(doc(db, 'earth_markers', uid)).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `participants/${uid}`);
  }
}

export async function adminMarkPaymentRefunded(
  paymentId: string,
  participantUid: string | undefined,
  refundReason: string,
): Promise<void> {
  const now = new Date().toISOString();
  try {
    await updateDoc(doc(db, 'payments', paymentId), {
      status: 'refunded',
      refundReason: refundReason.slice(0, 300),
      updatedAt: now,
    });
    if (participantUid) {
      await updateDoc(doc(db, 'participants', participantUid), {
        paymentStatus: 'refunded',
        updatedAt: now,
      }).catch(() => {});
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${paymentId}`);
  }
}

// ---------------- DUAL STAR & VIRAL LOOP ----------------

export async function fetchRandomPublicWish(excludeUid?: string): Promise<Wish | null> {
  try {
    const q = query(
      collection(db, 'wishes'),
      where('isPublic', '==', true),
      where('status', 'in', ['scheduled', 'released']),
      limit(30),
    );
    const snap = await getDocs(q);
    const list = snap.docs
      .map((d) => d.data() as Wish)
      .filter((w) => (!excludeUid || w.uid !== excludeUid) && w.text.trim().length > 0);
    if (list.length === 0) return null;
    return list[Math.floor(Math.random() * list.length)];
  } catch {
    return null;
  }
}

export async function createDualStarLink(params: {
  senderUid: string;
  senderLabel?: string;
  shareWishWithRecipient?: boolean;
  senderCity: string;
  senderCountryCode: string;
  senderLat: number;
  senderLng: number;
  recipientLabel: string;
  recipientCity: string;
  recipientCountryCode: string;
  recipientLat: number;
  recipientLng: number;
  note?: string;
  publicNames?: boolean;
  transactionId: string;
  provider: 'stripe' | 'razorpay' | 'admin_grant';
}): Promise<DualStarLink> {
  const now = new Date().toISOString();
  const id = doc(collection(db, 'dual_stars')).id;
  const path = `dual_stars/${id}`;
  const cleanNote = params.note?.trim().slice(0, 240);
  const publicNames = Boolean(params.publicNames && params.senderLabel?.trim());
  const cleanSenderLabel = publicNames ? params.senderLabel?.trim().slice(0, 60) : undefined;
  const linkRef = doc(db, 'dual_stars', id);
  const publicConnectionId = doc(collection(db, 'public_connections')).id;

  const link: DualStarLink = {
    id,
    publicConnectionId,
    publicNames,
    shareWishWithRecipient: Boolean(params.shareWishWithRecipient),
    senderUid: params.senderUid,
    ...(cleanSenderLabel ? { senderLabel: cleanSenderLabel } : {}),
    senderCity: params.senderCity.trim().slice(0, 80) || 'Origin City',
    senderCountryCode: params.senderCountryCode,
    senderLat: Number(params.senderLat.toFixed(2)),
    senderLng: Number(params.senderLng.toFixed(2)),
    recipientLabel: params.recipientLabel.trim().slice(0, 60) || 'Loved One',
    recipientNameConsent: false,
    recipientCity: params.recipientCity.trim().slice(0, 80) || 'Destination City',
    recipientCountryCode: params.recipientCountryCode,
    recipientLat: Number(params.recipientLat.toFixed(2)),
    recipientLng: Number(params.recipientLng.toFixed(2)),
    ...(cleanNote ? { note: cleanNote } : {}),
    transactionId: params.transactionId.slice(0, 128),
    provider: params.provider,
    recipientSubscriptionPaid: false,
    status: 'active',
    createdAt: now,
  };

  try {
    const batch = writeBatch(db);
    batch.set(linkRef, link);
    batch.set(doc(db, 'public_connections', publicConnectionId), {
      id: publicConnectionId,
      fromLat: link.senderLat,
      fromLng: link.senderLng,
      toLat: link.recipientLat,
      toLng: link.recipientLng,
      ...(cleanSenderLabel ? { senderLabel: cleanSenderLabel } : {}),
      active: true,
      createdAt: now,
      updatedAt: now,
    } satisfies PublicConnection);
    batch.set(doc(db, 'public_connection_refs', publicConnectionId), {
      id: publicConnectionId,
      linkId: id,
      senderUid: params.senderUid,
    });
    await batch.commit();
    return link;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function fetchDualStarWish(linkId: string): Promise<string> {
  const response = await authFetch('/api/dual-star/reveal-wish', {
    method: 'POST',
    body: JSON.stringify({ linkId }),
  });
  const result = (await response.json().catch(() => ({}))) as {
    error?: unknown;
    wishText?: unknown;
  };
  if (!response.ok) {
    throw new Error(
      typeof result.error === 'string' ? result.error : 'Could not load the shared wish.',
    );
  }
  if (typeof result.wishText !== 'string' || !result.wishText.trim()) {
    throw new Error('No wish is available to show for this connection.');
  }
  return result.wishText;
}

export async function fetchDualStarLink(linkId: string): Promise<DualStarLink | null> {
  if (!linkId || !/^[a-zA-Z0-9_-]{1,128}$/.test(linkId)) return null;
  try {
    const snap = await getDoc(doc(db, 'dual_stars', linkId));
    return snap.exists() ? (snap.data() as DualStarLink) : null;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `dual_stars/${linkId}`);
  }
}

export async function claimDualStarLink(
  linkId: string,
  uid: string,
  recipientLive: {
    recipientLat: number;
    recipientLng: number;
    recipientCity?: string;
    recipientCountryCode?: string;
    recipientLabel?: string;
    recipientNameConsent?: boolean;
    recipientTransactionId: string;
    recipientProvider: 'stripe' | 'razorpay' | 'admin_grant';
  },
): Promise<DualStarLink> {
  const path = `dual_stars/${linkId}`;
  try {
    const docRef = doc(db, 'dual_stars', linkId);
    const snap = await getDoc(docRef);
    if (!snap.exists()) throw new Error('This connection is no longer available.');
    const link = snap.data() as DualStarLink;
    const updatedLink: DualStarLink = {
      ...link,
      claimedByUid: uid,
      status: 'claimed',
      recipientSubscriptionPaid: true,
      recipientTransactionId: recipientLive.recipientTransactionId.slice(0, 128),
      recipientProvider: recipientLive.recipientProvider,
      recipientLat: Number(recipientLive.recipientLat.toFixed(2)),
      recipientLng: Number(recipientLive.recipientLng.toFixed(2)),
      ...(recipientLive.recipientCity
        ? { recipientCity: recipientLive.recipientCity.trim().slice(0, 80) }
        : {}),
      ...(recipientLive.recipientCountryCode
        ? { recipientCountryCode: recipientLive.recipientCountryCode.trim().toUpperCase().slice(0, 2) }
        : {}),
      ...(recipientLive.recipientLabel?.trim()
        ? { recipientLabel: recipientLive.recipientLabel.trim().slice(0, 60) }
        : {}),
      ...(typeof recipientLive.recipientNameConsent === 'boolean'
        ? {
            recipientNameConsent: Boolean(
              recipientLive.recipientNameConsent && recipientLive.recipientLabel?.trim(),
            ),
          }
        : {}),
    };
    const publicLink: PublicConnection = {
      id: updatedLink.publicConnectionId || '',
      fromLat: updatedLink.senderLat,
      fromLng: updatedLink.senderLng,
      toLat: updatedLink.recipientLat,
      toLng: updatedLink.recipientLng,
      ...(updatedLink.publicNames && updatedLink.senderLabel
        ? { senderLabel: updatedLink.senderLabel }
        : {}),
      ...(updatedLink.publicNames &&
      updatedLink.recipientNameConsent &&
      updatedLink.recipientLabel
        ? { recipientLabel: updatedLink.recipientLabel }
        : {}),
      active: true,
      createdAt: updatedLink.createdAt,
      updatedAt: new Date().toISOString(),
    };
    const batch = writeBatch(db);
    batch.set(docRef, updatedLink);
    if (updatedLink.publicConnectionId) {
      batch.set(doc(db, 'public_connections', updatedLink.publicConnectionId), publicLink);
    }
    await batch.commit();
    return updatedLink;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function fetchMyDualStarLinks(uid: string): Promise<DualStarLink[]> {
  try {
    const [sentSnap, claimedSnap] = await Promise.all([
      getDocs(query(collection(db, 'dual_stars'), where('senderUid', '==', uid), limit(30))),
      getDocs(query(collection(db, 'dual_stars'), where('claimedByUid', '==', uid), limit(30))),
    ]);
    const map = new Map<string, DualStarLink>();
    sentSnap.docs.forEach((d) => map.set(d.id, d.data() as DualStarLink));
    claimedSnap.docs.forEach((d) => map.set(d.id, d.data() as DualStarLink));
    return Array.from(map.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function createWishInvite(params: {
    senderUid: string;
    senderName?: string;
    senderCity: string;
    senderCountryCode: string;
    senderLat: number;
    senderLng: number;
    wishText: string;
  }): Promise<WishInvite> {
    const inviteRef = doc(collection(db, 'wish_invites'));
    const now = new Date().toISOString();
    const senderName = params.senderName?.trim().slice(0, 60);
    const invite: WishInvite = {
      id: inviteRef.id,
      senderUid: params.senderUid,
      ...(senderName ? { senderName } : {}),
      senderCity: params.senderCity.trim().slice(0, 80),
      senderCountryCode: params.senderCountryCode.toUpperCase().slice(0, 2),
      senderLat: Number(params.senderLat.toFixed(2)),
      senderLng: Number(params.senderLng.toFixed(2)),
      wishText: params.wishText.trim().slice(0, 1000),
      status: 'pending',
      createdAt: now,
    };

    try {
      await setDoc(inviteRef, invite);
      return invite;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `wish_invites/${inviteRef.id}`);
    }
  }

  export async function fetchSimpleWish(uid: string): Promise<SimpleWish | null> {
    try {
      const snapshot = await getDoc(doc(db, 'simple_wishes', uid));
      return snapshot.exists() ? (snapshot.data() as SimpleWish) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `simple_wishes/${uid}`);
  }
  }

  export async function saveSimpleWish(uid: string, text: string): Promise<SimpleWish> {
    const cleanText = text.trim().slice(0, 1000);
    if (cleanText.length < 3) throw new Error('Write at least 3 characters for your wish.');
    const wishRef = doc(db, 'simple_wishes', uid);
    const now = new Date().toISOString();
    try {
      return await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(wishRef);
        const wish: SimpleWish = {
          uid,
          text: cleanText,
          createdAt: snapshot.exists() ? (snapshot.data() as SimpleWish).createdAt : now,
          updatedAt: now,
        };
        transaction.set(wishRef, wish);
        return wish;
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `simple_wishes/${uid}`);
  }
  }

export async function fetchWishInvite(inviteId: string): Promise<WishInvite | null> {
    if (!inviteId || !/^[a-zA-Z0-9_-]{1,128}$/.test(inviteId)) return null;
    try {
      const snapshot = await getDoc(doc(db, 'wish_invites', inviteId));
      return snapshot.exists() ? (snapshot.data() as WishInvite) : null;
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, `wish_invites/${inviteId}`);
  }
  }

export async function acceptWishInvite(params: {
    inviteId: string;
    uid: string;
    recipientName: string;
    recipientCity: string;
    recipientCountryCode: string;
    recipientLat: number;
    recipientLng: number;
  }): Promise<WishInvite> {
    const inviteRef = doc(db, 'wish_invites', params.inviteId);
    const acceptedAt = new Date().toISOString();

    try {
      return await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(inviteRef);
        if (!snapshot.exists()) throw new Error('This invite is no longer available.');
        const invite = snapshot.data() as WishInvite;
        if (invite.senderUid === params.uid) throw new Error('You cannot accept your own invite.');
        if (invite.status !== 'pending') throw new Error('This invite has already been accepted.');

        const acceptedInvite: WishInvite = {
          ...invite,
          status: 'accepted',
          acceptedByUid: params.uid,
          recipientName: params.recipientName.trim().slice(0, 60),
          recipientCity: params.recipientCity.trim().slice(0, 80),
          recipientCountryCode: params.recipientCountryCode.toUpperCase().slice(0, 2),
          recipientLat: Number(params.recipientLat.toFixed(2)),
          recipientLng: Number(params.recipientLng.toFixed(2)),
          acceptedAt,
        };
        transaction.update(inviteRef, {
          status: acceptedInvite.status,
          acceptedByUid: acceptedInvite.acceptedByUid,
          recipientName: acceptedInvite.recipientName,
          recipientCity: acceptedInvite.recipientCity,
          recipientCountryCode: acceptedInvite.recipientCountryCode,
          recipientLat: acceptedInvite.recipientLat,
          recipientLng: acceptedInvite.recipientLng,
          acceptedAt,
      });
        return acceptedInvite;
      });
    } catch (error) {
      if (
        error instanceof Error &&
        [
          'This invite is no longer available.',
          'You cannot accept your own invite.',
          'This invite has already been accepted.',
        ].includes(error.message)
      ) {
        throw error;
      }
      handleFirestoreError(error, OperationType.UPDATE, `wish_invites/${params.inviteId}`);
  }
  }

export function subscribeToMyWishInvites(
    uid: string,
    onChange: (invites: WishInvite[]) => void,
    onError: (error: Error) => void,
  ): () => void {
    let sentInvites: WishInvite[] = [];
    let acceptedInvites: WishInvite[] = [];
    const publish = () => {
      const invites = new Map<string, WishInvite>();
      [...sentInvites, ...acceptedInvites].forEach((invite) => invites.set(invite.id, invite));
      onChange(Array.from(invites.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
    };
    const sentUnsubscribe = onSnapshot(
      query(collection(db, 'wish_invites'), where('senderUid', '==', uid), limit(50)),
      (snapshot) => {
        sentInvites = snapshot.docs.map((item) => item.data() as WishInvite);
        publish();
      },
      onError,
    );
    const acceptedUnsubscribe = onSnapshot(
      query(collection(db, 'wish_invites'), where('acceptedByUid', '==', uid), limit(50)),
      (snapshot) => {
        acceptedInvites = snapshot.docs.map((item) => item.data() as WishInvite);
        publish();
      },
      onError,
    );
    return () => {
      sentUnsubscribe();
      acceptedUnsubscribe();
    };
  }

export async function createConnectionRequest(params: {
  senderUid: string;
  senderName?: string;
  senderCity: string;
  senderCountryCode: string;
  senderLat: number;
  senderLng: number;
  recipientUid: string;
  message: string;
}): Promise<ConnectionRequest> {
  if (params.senderUid === params.recipientUid) throw new Error('You cannot connect to your own dot.');
  const requestId = `${params.senderUid}_${params.recipientUid}`;
  const requestRef = doc(db, 'connection_requests', requestId);
  const now = new Date().toISOString();
  const request: ConnectionRequest = {
    id: requestId,
    senderUid: params.senderUid,
    ...(params.senderName?.trim() ? { senderName: params.senderName.trim().slice(0, 32) } : {}),
    senderCity: params.senderCity.trim().slice(0, 80),
    senderCountryCode: params.senderCountryCode.toUpperCase().slice(0, 2),
    senderLat: Number(params.senderLat.toFixed(2)),
    senderLng: Number(params.senderLng.toFixed(2)),
    recipientUid: params.recipientUid,
    message: params.message.trim().slice(0, 300),
    status: 'pending',
    createdAt: now,
  };
  try {
    await runTransaction(db, async (transaction) => {
      const existing = await transaction.get(requestRef);
      if (existing.exists()) {
        const previous = existing.data() as ConnectionRequest;
        throw new Error(
          previous.status === 'blocked'
            ? 'This connection is unavailable.'
            : previous.status === 'accepted'
              ? 'You are already connected.'
              : 'A request is already pending.',
        );
      }
      transaction.set(requestRef, request);
    });
    return request;
  } catch (error) {
    if (error instanceof Error && (
      error.message === 'This connection is unavailable.' ||
      error.message === 'You are already connected.' ||
      error.message === 'A request is already pending.' ||
      error.message === 'You cannot connect to your own dot.'
    )) throw error;
    handleFirestoreError(error, OperationType.CREATE, `connection_requests/${requestId}`);
  }
}

export function subscribeToConnectionRequests(
  uid: string,
  onChange: (requests: ConnectionRequest[]) => void,
  onError: (error: Error) => void,
): () => void {
  let sentRequests: ConnectionRequest[] = [];
  let receivedRequests: ConnectionRequest[] = [];
  const publish = () => {
    const requests = new Map<string, ConnectionRequest>();
    [...sentRequests, ...receivedRequests].forEach((request) => requests.set(request.id, request));
    onChange(Array.from(requests.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
  };
  const sentUnsubscribe = onSnapshot(
    query(collection(db, 'connection_requests'), where('senderUid', '==', uid), limit(100)),
    (snapshot) => {
      sentRequests = snapshot.docs.map((item) => item.data() as ConnectionRequest);
      publish();
    },
    onError,
  );
  const receivedUnsubscribe = onSnapshot(
    query(collection(db, 'connection_requests'), where('recipientUid', '==', uid), limit(100)),
    (snapshot) => {
      receivedRequests = snapshot.docs.map((item) => item.data() as ConnectionRequest);
      publish();
    },
    onError,
  );
  return () => {
    sentUnsubscribe();
    receivedUnsubscribe();
  };
}

export async function respondToConnectionRequest(params: {
  requestId: string;
  uid: string;
  action: 'accepted' | 'declined' | 'blocked';
  recipientName?: string;
  recipientCity?: string;
  recipientCountryCode?: string;
  recipientLat?: number;
  recipientLng?: number;
}): Promise<ConnectionRequest> {
  const response = await authFetch('/api/connection-requests/respond', {
    method: 'POST',
    body: JSON.stringify(params),
  });
  const result = (await response.json()) as {
    error?: unknown;
    request?: ConnectionRequest;
  };
  if (!response.ok) {
    throw new Error(
      typeof result.error === 'string' ? result.error : 'Could not update the connection request.',
    );
  }
  if (!result.request) throw new Error('The server returned an invalid connection response.');
  return result.request;
}

