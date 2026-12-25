export type NavTab = 'home' | 'one-wish' | 'listening' | 'my-wish' | 'admin';

export type SupportedLang =
  | 'en'
  | 'hi'
  | 'mr'
  | 'es'
  | 'pt'
  | 'ar'
  | 'fr'
  | 'zh'
  | 'de'
  | 'ja'
  | 'id';

export const LANGUAGE_OPTIONS: { code: SupportedLang; label: string; nativeName: string; dir: 'ltr' | 'rtl' }[] = [
  { code: 'en', label: 'English', nativeName: 'English', dir: 'ltr' },
  { code: 'hi', label: 'Hindi', nativeName: 'हिन्दी', dir: 'ltr' },
  { code: 'mr', label: 'Marathi', nativeName: 'मराठी', dir: 'ltr' },
  { code: 'es', label: 'Spanish', nativeName: 'Español', dir: 'ltr' },
  { code: 'pt', label: 'Portuguese', nativeName: 'Português', dir: 'ltr' },
  { code: 'ar', label: 'Arabic', nativeName: 'العربية', dir: 'rtl' },
  { code: 'fr', label: 'French', nativeName: 'Français', dir: 'ltr' },
  { code: 'zh', label: 'Chinese', nativeName: '中文', dir: 'ltr' },
  { code: 'de', label: 'German', nativeName: 'Deutsch', dir: 'ltr' },
  { code: 'ja', label: 'Japanese', nativeName: '日本語', dir: 'ltr' },
  { code: 'id', label: 'Indonesian', nativeName: 'Bahasa Indonesia', dir: 'ltr' },
];

export const WISH_CATEGORIES = [
  'Love and Family',
  'Happiness',
  'Health',
  'Career and Success',
  'Education',
  'Peace',
  'Dreams and Personal Goals',
  'Other',
] as const;

export type WishCategory = (typeof WISH_CATEGORIES)[number];

export interface CountryConfig {
  code: string;
  name: string;
  currency: string;
  symbol: string;
  price: number;
  dualStarPrice?: number;
  timezone: string;
  lat: number;
  lng: number;
  city: string;
}

export const DEFAULT_COUNTRY_CATALOG: CountryConfig[] = [
  { code: 'US', name: 'United States', currency: 'USD', symbol: '$', price: 2.99, dualStarPrice: 2.99, timezone: 'America/New_York', lat: 39.8283, lng: -98.5795, city: 'New York' },
  { code: 'IN', name: 'India', currency: 'INR', symbol: '₹', price: 129, dualStarPrice: 129, timezone: 'Asia/Kolkata', lat: 20.5937, lng: 78.9629, city: 'New Delhi / Mumbai' },
  { code: 'GB', name: 'United Kingdom', currency: 'GBP', symbol: '£', price: 2.49, dualStarPrice: 2.49, timezone: 'Europe/London', lat: 51.5074, lng: -0.1278, city: 'London' },
  { code: 'DE', name: 'Germany (Eurozone)', currency: 'EUR', symbol: '€', price: 2.79, dualStarPrice: 2.79, timezone: 'Europe/Berlin', lat: 52.52, lng: 13.405, city: 'Berlin' },
  { code: 'FR', name: 'France (Eurozone)', currency: 'EUR', symbol: '€', price: 2.79, dualStarPrice: 2.79, timezone: 'Europe/Paris', lat: 48.8566, lng: 2.3522, city: 'Paris' },
  { code: 'ES', name: 'Spain (Eurozone)', currency: 'EUR', symbol: '€', price: 2.79, dualStarPrice: 2.79, timezone: 'Europe/Madrid', lat: 40.4168, lng: -3.7038, city: 'Madrid' },
  { code: 'IT', name: 'Italy (Eurozone)', currency: 'EUR', symbol: '€', price: 2.79, dualStarPrice: 2.79, timezone: 'Europe/Rome', lat: 41.9028, lng: 12.4964, city: 'Rome' },
  { code: 'NL', name: 'Netherlands (Eurozone)', currency: 'EUR', symbol: '€', price: 2.79, dualStarPrice: 2.79, timezone: 'Europe/Amsterdam', lat: 52.3676, lng: 4.9041, city: 'Amsterdam' },
  { code: 'CN', name: 'China', currency: 'CNY', symbol: '¥', price: 22, dualStarPrice: 22, timezone: 'Asia/Shanghai', lat: 31.2304, lng: 121.4737, city: 'Shanghai' },
  { code: 'JP', name: 'Japan', currency: 'JPY', symbol: '¥', price: 450, dualStarPrice: 450, timezone: 'Asia/Tokyo', lat: 35.6762, lng: 139.6503, city: 'Tokyo' },
  { code: 'AE', name: 'United Arab Emirates', currency: 'AED', symbol: 'د.إ', price: 11, dualStarPrice: 11, timezone: 'Asia/Dubai', lat: 25.2048, lng: 55.2708, city: 'Dubai' },
  { code: 'SA', name: 'Saudi Arabia', currency: 'SAR', symbol: '﷼', price: 11, dualStarPrice: 11, timezone: 'Asia/Riyadh', lat: 24.7136, lng: 46.6753, city: 'Riyadh' },
  { code: 'BR', name: 'Brazil', currency: 'BRL', symbol: 'R$', price: 14.9, dualStarPrice: 14.9, timezone: 'America/Sao_Paulo', lat: -23.5505, lng: -46.6333, city: 'São Paulo' },
  { code: 'CA', name: 'Canada', currency: 'CAD', symbol: 'CA$', price: 3.99, dualStarPrice: 3.99, timezone: 'America/Toronto', lat: 43.6532, lng: -79.3832, city: 'Toronto' },
  { code: 'AU', name: 'Australia', currency: 'AUD', symbol: 'A$', price: 4.49, dualStarPrice: 4.49, timezone: 'Australia/Sydney', lat: -33.8688, lng: 151.2093, city: 'Sydney' },
  { code: 'ID', name: 'Indonesia', currency: 'IDR', symbol: 'Rp', price: 49000, dualStarPrice: 49000, timezone: 'Asia/Jakarta', lat: -6.2088, lng: 106.8456, city: 'Jakarta' },
  { code: 'SG', name: 'Singapore', currency: 'SGD', symbol: 'S$', price: 3.99, dualStarPrice: 3.99, timezone: 'Asia/Singapore', lat: 1.3521, lng: 103.8198, city: 'Singapore' },
  { code: 'KR', name: 'South Korea', currency: 'KRW', symbol: '₩', price: 4200, dualStarPrice: 4200, timezone: 'Asia/Seoul', lat: 37.5665, lng: 126.978, city: 'Seoul' },
  { code: 'MX', name: 'Mexico', currency: 'MXN', symbol: 'MX$', price: 55, dualStarPrice: 55, timezone: 'America/Mexico_City', lat: 19.4326, lng: -99.1332, city: 'Mexico City' },
  { code: 'ZA', name: 'South Africa', currency: 'ZAR', symbol: 'R', price: 55, dualStarPrice: 55, timezone: 'Africa/Johannesburg', lat: -26.2041, lng: 28.0473, city: 'Johannesburg' },
  { code: 'NG', name: 'Nigeria', currency: 'NGN', symbol: '₦', price: 4500, dualStarPrice: 4500, timezone: 'Africa/Lagos', lat: 6.5244, lng: 3.3792, city: 'Lagos' },
  { code: 'KE', name: 'Kenya', currency: 'KES', symbol: 'KSh', price: 390, dualStarPrice: 390, timezone: 'Africa/Nairobi', lat: -1.2921, lng: 36.8219, city: 'Nairobi' },
  { code: 'EG', name: 'Egypt', currency: 'EGP', symbol: 'E£', price: 149, dualStarPrice: 149, timezone: 'Africa/Cairo', lat: 30.0444, lng: 31.2357, city: 'Cairo' },
  { code: 'PT', name: 'Portugal (Eurozone)', currency: 'EUR', symbol: '€', price: 2.79, dualStarPrice: 2.79, timezone: 'Europe/Lisbon', lat: 38.7223, lng: -9.1393, city: 'Lisbon' },
  { code: 'PH', name: 'Philippines', currency: 'PHP', symbol: '₱', price: 169, dualStarPrice: 169, timezone: 'Asia/Manila', lat: 14.5995, lng: 120.9842, city: 'Manila' },
  { code: 'MY', name: 'Malaysia', currency: 'MYR', symbol: 'RM', price: 12.9, dualStarPrice: 12.9, timezone: 'Asia/Kuala_Lumpur', lat: 3.139, lng: 101.6869, city: 'Kuala Lumpur' },
  { code: 'TH', name: 'Thailand', currency: 'THB', symbol: '฿', price: 99, dualStarPrice: 99, timezone: 'Asia/Bangkok', lat: 13.7563, lng: 100.5018, city: 'Bangkok' },
  { code: 'NZ', name: 'New Zealand', currency: 'NZD', symbol: 'NZ$', price: 4.99, dualStarPrice: 4.99, timezone: 'Pacific/Auckland', lat: -36.8485, lng: 174.7633, city: 'Auckland' },
  { code: 'CH', name: 'Switzerland', currency: 'CHF', symbol: 'CHF', price: 2.79, dualStarPrice: 2.79, timezone: 'Europe/Zurich', lat: 47.3769, lng: 8.5417, city: 'Zurich' },
];

export function getDualStarPrice(country: CountryConfig): number {
  return country.price;
}

export const COUNTRY_CODE_3: Record<string, string> = {
  US: 'usa',
  IN: 'ind',
  GB: 'gbr',
  DE: 'deu',
  FR: 'fra',
  ES: 'esp',
  IT: 'ita',
  NL: 'nld',
  CN: 'chn',
  JP: 'jpn',
  AE: 'uae',
  SA: 'sau',
  BR: 'bra',
  CA: 'can',
  AU: 'aus',
  ID: 'idn',
  SG: 'sgp',
  KR: 'kor',
  MX: 'mex',
  ZA: 'zaf',
  NG: 'nga',
  KE: 'ken',
  EG: 'egy',
  PT: 'prt',
  PH: 'phl',
  MY: 'mys',
  TH: 'tha',
  NZ: 'nzl',
  CH: 'che',
};

export function formatUniqueWishCode(countryCode: string, seq: number): string {
  const upper = (countryCode || 'US').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 2) || 'US';
  const iso3 = COUNTRY_CODE_3[upper] || upper.toLowerCase();
  return `#${iso3}${Math.max(1, Math.floor(seq))}`;
}

export function wishCodeToLookupId(code: string): string {
  return code.trim().replace(/^#/, '').toUpperCase();
}

export function normalizeReferralCodeDisplay(code: string): string {
  const trimmed = code.trim();
  if (/^#?[a-zA-Z]{2,4}[0-9]{1,8}$/.test(trimmed)) {
    return `#${trimmed.replace(/^#/, '').toLowerCase()}`;
  }
  return trimmed.toUpperCase();
}

export function formatCountryPrice(country: CountryConfig): string {
  const num = Number.isInteger(country.price)
    ? country.price.toLocaleString()
    : country.price.toFixed(2);
  return `${country.symbol}${num} ${country.currency}`;
}

export function formatCountryPriceShort(country: CountryConfig): string {
  const num = Number.isInteger(country.price)
    ? country.price.toLocaleString()
    : country.price.toFixed(2);
  return `${country.symbol}${num}`;
}

export function formatDualStarPrice(country: CountryConfig): string {
  const amount = getDualStarPrice(country);
  const num = Number.isInteger(amount) ? amount.toLocaleString() : amount.toFixed(2);
  return `${country.symbol}${num} ${country.currency}`;
}

export function formatDualStarPriceShort(country: CountryConfig): string {
  const amount = getDualStarPrice(country);
  const num = Number.isInteger(amount) ? amount.toLocaleString() : amount.toFixed(2);
  return `${country.symbol}${num}`;
}

export const EVENT_TARGET_UTC = '2027-01-01T00:00:00.000Z';
export const BOOTSTRAPPED_ADMIN_EMAIL = 'shrutijivrak@gmail.com';

export interface UserProfile {
  uid: string;
  email: string;
  displayName?: string;
  preferredLanguage: string;
  countryCode?: string;
  wishCode?: string;
  shareCount?: number;
  joinedCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface Participant {
  uid: string;
  participantCode: string;
  countryCode: string;
  countryName: string;
  currency: string;
  amountPaid: number;
  paymentStatus: 'pending' | 'paid' | 'failed' | 'refunded';
  paymentProvider: 'stripe' | 'razorpay' | 'admin_grant';
  transactionId: string;
  referralCode: string;
  referredByCode?: string;
  referredByUid?: string;
  referralCount: number;
  locationSharingEnabled: boolean;
  nameOnGlobeConsent?: boolean;
  publicDotName?: string;
  approxLat?: number;
  approxLng?: number;
  approxCity?: string;
  suspended: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EarthMarker {
  uid: string;
  countryCode: string;
  approxLat: number;
  approxLng: number;
  hasWish: boolean;
  active: boolean;
  publicName?: string;
  updatedAt: string;
}

export interface Wish {
  uid: string;
  participantCode: string;
  text: string;
  newYearWishText?: string;
  category: WishCategory;
  language: string;
  isPublic: boolean;
  status: 'scheduled' | 'released' | 'hidden' | 'removed';
  countryCode?: string;
  countryName?: string;
  countryConsent: boolean;
  locationSharingEnabled: boolean;
  heartsCount: number;
  reportCount: number;
  shareCount?: number;
  joinedCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface PaymentRecord {
  id: string;
  uid: string;
  participantCode?: string;
  countryCode: string;
  currency: string;
  amount: number;
  providerFeeEstimate?: number;
  provider: 'stripe' | 'razorpay' | 'admin_grant';
  transactionId: string;
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  failureReason?: string;
  refundReason?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralRecord {
  id: string;
  referrerUid: string;
  referrerCode: string;
  referredUid: string;
  referredParticipantCode?: string;
  countryCode: string;
  paymentStatus: 'pending' | 'paid' | 'failed' | 'refunded';
  conversionStatus: 'pending' | 'converted' | 'rejected';
  createdAt: string;
  updatedAt: string;
}

export interface CountryCounter {
  countryCode: string;
  countryName: string;
  lastSeq: number;
  paidCount: number;
  wishCount: number;
  updatedAt: string;
}

export interface GlobalStats {
  peopleJoined: number;
  wishesSubmitted: number;
  countriesCount: number;
  updatedAt: string;
}

export interface GlobalSettings {
  maxWishChars: number;
  allowWishEditBeforeEvent: boolean;
  locationSharingEnabled: boolean;
  stripeEnabled: boolean;
  razorpayEnabled: boolean;
  eventTimestampUtc: string;
  eventHeadline: string;
  eventSubtext: string;
  celebrationMessage: string;
  enabledLanguages: string[];
  countryPricingJson: string;
  updatedAt: string;
}

export interface ModerationReport {
  id: string;
  wishUid: string;
  reporterUid: string;
  reason: string;
  status: 'open' | 'resolved' | 'dismissed';
  createdAt: string;
}

export interface UserNotification {
  id: string;
  uid: string;
  type: 'payment_confirmed' | 'wish_scheduled' | 'event_completed' | 'system';
  title: string;
  message: string;
  read: boolean;
  createdAt: string;
}

export interface PaymentGatewayStatus {
  stripeConfigured: boolean;
  razorpayConfigured: boolean;
  razorpayKeyId?: string | null;
  geminiConfigured: boolean;
}

export interface DraftWish {
  text: string;
  newYearWishText?: string;
  category: WishCategory;
  language: string;
  city: string;
  countryCode: string;
  countryName: string;
  approxLat: number;
  approxLng: number;
  isPublic: boolean;
  revealOnShareCard: boolean;
  allowNameOnGlobe?: boolean;
  publicDotName?: string;
  wishNumber: number;
  shareCount?: number;
  joinedCount?: number;
  reminderEmail?: string;
  goldenWishUnlocked?: boolean;
  createdAt: string;
}

export interface DualStarLink {
  id: string;
  publicConnectionId?: string;
  publicNames?: boolean;
  shareWishWithRecipient?: boolean;
  senderUid: string;
  senderLabel?: string;
  senderCity: string;
  senderCountryCode: string;
  senderLat: number;
  senderLng: number;
  recipientLabel: string;
  recipientNameConsent?: boolean;
  recipientCity: string;
  recipientCountryCode: string;
  recipientLat: number;
  recipientLng: number;
  note?: string;
  transactionId: string;
  provider: 'stripe' | 'razorpay' | 'admin_grant';
  claimedByUid?: string;
  recipientSubscriptionPaid?: boolean;
  recipientTransactionId?: string;
  recipientProvider?: 'stripe' | 'razorpay' | 'admin_grant';
  status: 'active' | 'claimed';
  createdAt: string;
}

export interface PublicConnection {
  id: string;
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  senderLabel?: string;
  recipientLabel?: string;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface WishInvite {
  id: string;
  senderUid: string;
  senderName?: string;
  senderCity: string;
  senderCountryCode: string;
  senderLat: number;
  senderLng: number;
  wishText: string;
  status: 'pending' | 'accepted';
  acceptedByUid?: string;
  recipientName?: string;
  recipientCity?: string;
  recipientCountryCode?: string;
  recipientLat?: number;
  recipientLng?: number;
  createdAt: string;
  acceptedAt?: string;
}

export interface ConnectionRequest {
  id: string;
  senderUid: string;
  senderName?: string;
  senderCity: string;
  senderCountryCode: string;
  senderLat: number;
  senderLng: number;
  recipientUid: string;
  recipientName?: string;
  recipientCity?: string;
  recipientCountryCode?: string;
  recipientLat?: number;
  recipientLng?: number;
  message: string;
  status: 'pending' | 'accepted' | 'declined' | 'blocked';
  blockedByUid?: string;
  createdAt: string;
  respondedAt?: string;
}

export interface SimpleWish {
  uid: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

export interface DualArc {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  senderLabel?: string;
  label?: string;
  recipientShowName?: boolean;
  recipientLocked?: boolean;
}

export interface EarthShare {
  fromLat: number;
  fromLng: number;
  toLat: number;
  toLng: number;
  fromName?: string;
  toName?: string;
}

export interface ViralSpotContext {
  city: string;
  countryCode: string;
  lat: number;
  lng: number;
  wishNumber?: number;
  refCode?: string;
  senderName?: string;
  dualLink?: {
    id: string;
    senderUid: string;
    senderLabel?: string;
    shareWishWithRecipient?: boolean;
    senderCity: string;
    recipientCity: string;
    recipientLabel: string;
    recipientNameConsent?: boolean;
    claimedByUid?: string;
    recipientSubscriptionPaid?: boolean;
    fromLat: number;
    fromLng: number;
    toLat: number;
    toLng: number;
    note?: string;
  };
}

