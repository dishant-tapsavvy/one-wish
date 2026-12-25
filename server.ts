import crypto from 'node:crypto';
import express, { type Request, type Response, type NextFunction } from 'express';
import dotenv from 'dotenv';
import { initializeApp, getApps, getApp } from 'firebase-admin/app';
import { getAuth, type DecodedIdToken } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import firebaseConfig from './firebase-applet-config.json' with { type: 'json' };
import {
  distanceBetweenCoordinatesKm,
  MIN_CONNECTION_DISTANCE_KM,
} from './src/lib/geo-distance.ts';
import { getNewYear2027TimestampForTimeZone } from './src/lib/event-time.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const EVENT_TIMESTAMP_UTC = '2027-01-01T00:00:00.000Z';

const adminApp = getApps().length
  ? getApp()
  : initializeApp({
      projectId: firebaseConfig.projectId,
    });
const adminAuth = getAuth(adminApp);
const adminDb = getFirestore(adminApp, firebaseConfig.firestoreDatabaseId);

const PAYMENT_SIGNING_KEY =
  process.env.PAYMENT_SIGNING_SECRET || crypto.randomBytes(32).toString('hex');
const PAYMENTS_ENABLED = process.env.PAYMENTS_ENABLED === 'true';

// Idempotency guard against duplicate payment verification within server lifecycle
const processedTransactions = new Set<string>();

// Simple sliding-window rate limiter per IP
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function rateLimit(maxPerMinute: number) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const ip = req.ip || 'unknown';
    const now = Date.now();
    const bucket = rateBuckets.get(ip);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(ip, { count: 1, resetAt: now + 60_000 });
      next();
      return;
    }
    if (bucket.count >= maxPerMinute) {
      res.status(429).json({ error: 'Too many requests. Please wait a moment.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

interface AuthenticatedRequest extends Request {
  user?: DecodedIdToken;
}

class ApiError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Unauthorized: Empty token' });
    return;
  }
  try {
    req.user = await adminAuth.verifyIdToken(token);
    next();
  } catch {
    res.status(401).json({ error: 'Unauthorized: Invalid authentication token' });
  }
}

const ZERO_DECIMAL_CURRENCIES = new Set(['JPY', 'KRW']);

function toSubunits(amount: number, currency: string): number {
  if (ZERO_DECIMAL_CURRENCIES.has(currency.toUpperCase())) {
    return Math.round(amount);
  }
  return Math.round(amount * 100);
}

function signVerifiedReceipt(payload: string): string {
  return crypto.createHmac('sha256', PAYMENT_SIGNING_KEY).update(payload).digest('hex');
}

async function createApp(): Promise<ReturnType<typeof express>> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));
  app.use('/api/payments', (req, res, next) => {
    if (!PAYMENTS_ENABLED && req.method !== 'GET') {
      res.status(503).json({ error: 'Payments are temporarily disabled.' });
      return;
    }
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      uptimeSec: Math.round(process.uptime()),
      serverUtc: new Date().toISOString(),
    });
  });

  app.get('/api/time', (req, res) => {
    const nowMs = Date.now();
    const requestedZone = typeof req.query.timeZone === 'string' ? req.query.timeZone : '';
    let targetMs = Date.parse(EVENT_TIMESTAMP_UTC);
    if (requestedZone) {
      try {
        targetMs = getNewYear2027TimestampForTimeZone(requestedZone);
      } catch {
        res.status(400).json({ error: 'Choose a valid local time zone.' });
        return;
      }
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      serverUtcMs: nowMs,
      serverUtcIso: new Date(nowMs).toISOString(),
      eventTimestampUtc: new Date(targetMs).toISOString(),
      eventReached: nowMs >= targetMs,
    });
  });

  app.post(
    '/api/reminders/schedule',
    rateLimit(3),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const email = req.user?.email?.trim().toLowerCase();
      const timeZone = typeof req.body?.timeZone === 'string' ? req.body.timeZone.trim() : '';
      if (!email || req.user?.email_verified !== true) {
        res.status(403).json({ error: 'Verify your account email before scheduling a reminder.' });
        return;
      }
      if (!timeZone || timeZone.length > 100) {
        res.status(400).json({ error: 'Choose a valid local time zone.' });
        return;
      }

      const apiKey = process.env.RESEND_API_KEY?.trim();
      const from = process.env.RESEND_FROM_EMAIL?.trim();
      if (!apiKey || !from) {
        res.status(503).json({
          error: 'Email reminders are not configured yet. Please try again later.',
        });
        return;
      }

      let scheduledAt: string;
      try {
        scheduledAt = new Date(getNewYear2027TimestampForTimeZone(timeZone)).toISOString();
      } catch {
        res.status(400).json({ error: 'Choose a valid local time zone.' });
        return;
      }
      if (Date.parse(scheduledAt) <= Date.now()) {
        res.status(409).json({ error: 'The 1 January 2027 reminder time has already passed.' });
        return;
      }

      const uid = req.user!.uid;
      const reminderRef = adminDb.collection('wish_reminders').doc(`${uid}_2027`);
      const now = new Date().toISOString();
      try {
        const reservation = await adminDb.runTransaction(async (transaction) => {
          const current = await transaction.get(reminderRef);
          if (current.exists && current.data()?.status === 'scheduled') {
            return { alreadyScheduled: true };
          }
          if (current.exists && current.data()?.status === 'scheduling') {
            const startedAt = Date.parse(String(current.data()?.updatedAt || ''));
            if (Number.isFinite(startedAt) && Date.now() - startedAt < 5 * 60_000) {
              throw new ApiError(409, 'Your reminder is already being scheduled.');
            }
          }
          transaction.set(reminderRef, {
            uid,
            email,
            timeZone,
            scheduledAt,
            status: 'scheduling',
            updatedAt: now,
          });
          return { alreadyScheduled: false };
        });

        if (reservation.alreadyScheduled) {
          res.json({ scheduled: true, alreadyScheduled: true });
          return;
        }

        const providerResponse = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'Idempotency-Key': `wish-reminder-2027-${uid}`,
          },
          body: JSON.stringify({
            from,
            to: [email],
            subject: 'Your 2027 wish moment is here',
            text: 'It is 1 January 2027 in your local time zone. Open WISH TOGETHER to see your wish.',
            html: '<p>It is 1 January 2027 in your local time zone.</p><p>Open WISH TOGETHER to see your wish.</p>',
            scheduled_at: scheduledAt,
          }),
        });

        if (!providerResponse.ok) {
          await reminderRef.update({ status: 'failed', updatedAt: new Date().toISOString() });
          console.error('Resend could not schedule a wish reminder:', providerResponse.status);
          res.status(502).json({ error: 'The email provider could not schedule your reminder.' });
          return;
        }

        const providerResult = (await providerResponse.json()) as { id?: unknown };
        await reminderRef.update({
          status: 'scheduled',
          providerMessageId: typeof providerResult.id === 'string' ? providerResult.id : null,
          updatedAt: new Date().toISOString(),
        });
        res.json({ scheduled: true, scheduledAt });
      } catch (error) {
        if (error instanceof ApiError) {
          res.status(error.statusCode).json({ error: error.message });
          return;
        }
        console.error('Could not schedule a wish reminder:', error);
        res.status(500).json({ error: 'Could not schedule your reminder. Please try again.' });
      }
    },
  );

  app.post(
    '/api/dual-star/reveal-wish',
    rateLimit(10),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const linkId = typeof req.body?.linkId === 'string' ? req.body.linkId.trim() : '';
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(linkId)) {
        res.status(400).json({ error: 'Invalid connection link.' });
        return;
      }

      try {
        const linkSnapshot = await adminDb.collection('dual_stars').doc(linkId).get();
        if (!linkSnapshot.exists) {
          res.status(404).json({ error: 'This connection link is no longer available.' });
          return;
        }
        const link = linkSnapshot.data()!;
        if (link.claimedByUid !== req.user!.uid) {
          res.status(403).json({ error: 'Only the connected recipient can view this wish.' });
          return;
        }
        if (link.shareWishWithRecipient !== true) {
          res.status(403).json({ error: 'The sender has not enabled wish sharing for this link.' });
          return;
        }

        const wishSnapshot = await adminDb.collection('wishes').doc(link.senderUid).get();
        const wishText = wishSnapshot.data()?.text;
        if (!wishSnapshot.exists || typeof wishText !== 'string' || !wishText.trim()) {
          res.status(404).json({ error: 'The sender has no saved wish to reveal.' });
          return;
        }
        res.json({ wishText });
      } catch (error) {
        console.error('Could not reveal a Dual Star wish:', error);
        res.status(500).json({ error: 'Could not load the shared wish. Please try again.' });
      }
    },
  );

  app.post(
      '/api/connection-requests/respond',
      rateLimit(30),
      requireFirebaseAuth,
      async (req: AuthenticatedRequest, res) => {
        const { requestId, action } = req.body || {};
        if (
          typeof requestId !== 'string' ||
          !/^[A-Za-z0-9_-]{1,256}$/.test(requestId) ||
          !['accepted', 'declined', 'blocked'].includes(action)
        ) {
          res.status(400).json({ error: 'Invalid connection response.' });
          return;
        }

        const accepted = action === 'accepted';
        const recipientLat = req.body.recipientLat;
        const recipientLng = req.body.recipientLng;
        const recipientCity =
          typeof req.body.recipientCity === 'string' ? req.body.recipientCity.trim() : '';
        const recipientCountryCode =
          typeof req.body.recipientCountryCode === 'string'
            ? req.body.recipientCountryCode.toUpperCase()
            : '';
        const recipientName =
          typeof req.body.recipientName === 'string' ? req.body.recipientName.trim().slice(0, 32) : '';

        if (
          accepted &&
          (
            !Number.isFinite(recipientLat) ||
            recipientLat < -90 ||
            recipientLat > 90 ||
            !Number.isFinite(recipientLng) ||
            recipientLng < -180 ||
            recipientLng > 180 ||
            !recipientCity ||
            recipientCity.length > 80 ||
            !/^[A-Z]{2}$/.test(recipientCountryCode) ||
            (req.body.recipientName !== undefined && typeof req.body.recipientName !== 'string')
          )
        ) {
          res.status(400).json({ error: 'Valid name and location details are required to accept.' });
          return;
        }

        try {
          const requestRef = adminDb.collection('connection_requests').doc(requestId);
          const updatedRequest = await adminDb.runTransaction(async (transaction) => {
            const snapshot = await transaction.get(requestRef);
            if (!snapshot.exists) throw new ApiError(404, 'This connection request no longer exists.');
            const existing = snapshot.data()!;
            if (existing.recipientUid !== req.user!.uid) {
              throw new ApiError(403, 'Only the recipient can respond.');
            }
            if (existing.status !== 'pending') {
              throw new ApiError(409, 'This request has already been answered.');
            }

            const now = new Date().toISOString();
            const update: Record<string, unknown> = {
              status: action,
              respondedAt: now,
            };
            if (accepted) {
              const senderLat = existing.senderLat;
              const senderLng = existing.senderLng;
              const roundedRecipientLat = Number(recipientLat.toFixed(2));
              const roundedRecipientLng = Number(recipientLng.toFixed(2));
              if (!Number.isFinite(senderLat) || !Number.isFinite(senderLng)) {
                throw new ApiError(409, 'This request does not have a usable location.');
              }
              if (
                distanceBetweenCoordinatesKm(
                  senderLat,
                  senderLng,
                  roundedRecipientLat,
                  roundedRecipientLng,
                ) <= MIN_CONNECTION_DISTANCE_KM
              ) {
                throw new ApiError(
                  409,
                  `You can only accept connection requests from people more than ${MIN_CONNECTION_DISTANCE_KM} km away.`,
                );
              }
              Object.assign(update, {
                ...(recipientName ? { recipientName } : {}),
                recipientCity,
                recipientCountryCode,
                recipientLat: roundedRecipientLat,
                recipientLng: roundedRecipientLng,
              });
            }
            if (action === 'blocked') update.blockedByUid = req.user!.uid;
            transaction.update(requestRef, update);
            return { ...existing, ...update } as Record<string, unknown>;
          });
          res.json({ request: updatedRequest });
        } catch (error) {
          if (error instanceof ApiError) {
            res.status(error.statusCode).json({ error: error.message });
            return;
          }
          console.error('Could not respond to connection request:', error);
          res.status(500).json({ error: 'Could not update the connection request.' });
        }
      },
  );

  app.get('/api/geo', (req, res) => {
    const headerCountry =
      (req.headers['x-appengine-country'] as string) ||
      (req.headers['cf-ipcountry'] as string) ||
      (req.headers['x-country-code'] as string) ||
      '';
    const acceptLang = String(req.headers['accept-language'] || '');
    let inferred = headerCountry.trim().toUpperCase();
    if (!inferred && acceptLang.includes('-')) {
      const regionMatch = acceptLang.match(/[a-z]{2}-([A-Z]{2})/);
      if (regionMatch) inferred = regionMatch[1];
    }
    res.json({ countryCode: inferred || '' });
  });

  app.get('/api/payments/config-status', (_req, res) => {
    const stripeConfigured = PAYMENTS_ENABLED && Boolean(process.env.STRIPE_SECRET_KEY?.trim());
    const razorpayConfigured = Boolean(
      PAYMENTS_ENABLED &&
        process.env.RAZORPAY_KEY_ID?.trim() &&
        process.env.RAZORPAY_KEY_SECRET?.trim(),
    );
    const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
    res.json({
      stripeConfigured,
      razorpayConfigured,
      razorpayKeyId: razorpayConfigured ? process.env.RAZORPAY_KEY_ID : null,
      geminiConfigured,
    });
  });

  // Stripe Checkout Session Creation
  app.post(
    '/api/payments/stripe/create-session',
    rateLimit(20),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
      if (!secretKey) {
        res.status(503).json({
          error: 'Stripe is not configured on the server. Set STRIPE_SECRET_KEY in environment secrets.',
        });
        return;
      }

      const { countryCode, currency, amount, referredByCode, returnUrl, purpose } = req.body || {};
      if (
        typeof countryCode !== 'string' ||
        !/^[A-Z]{2}$/.test(countryCode) ||
        typeof currency !== 'string' ||
        !/^[A-Z]{3}$/.test(currency) ||
        typeof amount !== 'number' ||
        amount <= 0
      ) {
        res.status(400).json({ error: 'Invalid payment parameters.' });
        return;
      }

      const paymentPurpose = purpose === 'dual_star' ? 'dual_star' : 'participation';
      const baseUrl =
        typeof returnUrl === 'string' && returnUrl.startsWith('http')
          ? returnUrl.replace(/\/$/, '')
          : process.env.APP_URL || 'http://localhost:3000';

      try {
        const params = new URLSearchParams();
        params.append('mode', 'payment');
        params.append(
          'success_url',
          `${baseUrl}/?stripe_session_id={CHECKOUT_SESSION_ID}&stripe_purpose=${paymentPurpose}`,
        );
        params.append('cancel_url', `${baseUrl}/?payment_canceled=1`);
        params.append('line_items[0][price_data][currency]', currency.toLowerCase());
        params.append('line_items[0][price_data][unit_amount]', String(toSubunits(amount, currency)));
        params.append(
          'line_items[0][price_data][product_data][name]',
          'WISH TOGETHER 2027 Global Pass & Dual Star',
        );
        params.append(
          'line_items[0][price_data][product_data][description]',
          'Permanent Global Registry Seal, Referral Code, 3D Earth Beacon & Dual Star Connection for 1 Jan 2027',
        );
        params.append('line_items[0][quantity]', '1');
        params.append('metadata[uid]', req.user!.uid);
        params.append('metadata[countryCode]', countryCode);
        params.append('metadata[purpose]', paymentPurpose);
        if (typeof referredByCode === 'string' && referredByCode.trim()) {
          params.append('metadata[referredByCode]', referredByCode.trim().toUpperCase().slice(0, 20));
        }

        const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${secretKey}`,
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body: params.toString(),
        });
        const session = (await stripeRes.json()) as { id?: string; url?: string; error?: { message?: string } };
        if (!stripeRes.ok || !session.url) {
          res.status(400).json({ error: session.error?.message || 'Stripe session creation failed.' });
          return;
        }
        res.json({ sessionId: session.id, checkoutUrl: session.url });
      } catch (error) {
        console.error('Stripe create-session error:', error);
        res.status(500).json({ error: 'Failed to create Stripe checkout session.' });
      }
    },
  );

  // Stripe Server-Side Payment Verification
  app.post(
    '/api/payments/stripe/verify',
    rateLimit(20),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const secretKey = process.env.STRIPE_SECRET_KEY?.trim();
      if (!secretKey) {
        res.status(503).json({ error: 'Stripe is not configured on the server.' });
        return;
      }

      const { sessionId } = req.body || {};
      if (typeof sessionId !== 'string' || !sessionId.startsWith('cs_')) {
        res.status(400).json({ error: 'Invalid Stripe session identifier.' });
        return;
      }

      if (processedTransactions.has(`stripe:${sessionId}`)) {
        res.status(409).json({ error: 'This payment session has already been processed.' });
        return;
      }

      try {
        const stripeRes = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${encodeURIComponent(sessionId)}`,
          {
            headers: { Authorization: `Bearer ${secretKey}` },
          },
        );
        const session = (await stripeRes.json()) as {
          id?: string;
          payment_status?: string;
          payment_intent?: string;
          metadata?: { uid?: string; countryCode?: string; referredByCode?: string; purpose?: string };
          error?: { message?: string };
        };

        if (!stripeRes.ok || session.payment_status !== 'paid') {
          res.status(402).json({
            error: session.error?.message || 'Payment has not been completed on Stripe.',
          });
          return;
        }

        if (session.metadata?.uid && session.metadata.uid !== req.user!.uid) {
          res.status(403).json({ error: 'Payment session belongs to a different account.' });
          return;
        }

        const txId = String(session.payment_intent || session.id);
        processedTransactions.add(`stripe:${sessionId}`);
        const signature = signVerifiedReceipt(`${req.user!.uid}:${txId}:stripe`);

        res.json({
          verified: true,
          transactionId: txId,
          countryCode: session.metadata?.countryCode || 'US',
          referredByCode: session.metadata?.referredByCode || '',
          purpose: session.metadata?.purpose === 'dual_star' ? 'dual_star' : 'participation',
          receiptSignature: signature,
        });
      } catch (error) {
        console.error('Stripe verify error:', error);
        res.status(500).json({ error: 'Could not verify Stripe payment.' });
      }
    },
  );

  // Razorpay Order Creation
  app.post(
    '/api/payments/razorpay/create-order',
    rateLimit(20),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const keyId = process.env.RAZORPAY_KEY_ID?.trim();
      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
      if (!keyId || !keySecret) {
        res.status(503).json({
          error: 'Razorpay is not configured on the server. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.',
        });
        return;
      }

      const { countryCode, currency, amount, purpose } = req.body || {};
      if (
        typeof countryCode !== 'string' ||
        !/^[A-Z]{2}$/.test(countryCode) ||
        typeof currency !== 'string' ||
        !/^[A-Z]{3}$/.test(currency) ||
        typeof amount !== 'number' ||
        amount <= 0
      ) {
        res.status(400).json({ error: 'Invalid payment parameters.' });
        return;
      }

      const paymentPurpose = purpose === 'dual_star' ? 'dual_star' : 'participation';
      const subunits = toSubunits(amount, currency);
      const authHeader = `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`;

      try {
        const rzpRes = await fetch('https://api.razorpay.com/v1/orders', {
          method: 'POST',
          headers: {
            Authorization: authHeader,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            amount: subunits,
            currency: currency.toUpperCase(),
            receipt: `ow_${req.user!.uid.slice(0, 10)}_${Date.now()}`,
            notes: {
              uid: req.user!.uid,
              countryCode,
              purpose: paymentPurpose,
            },
          }),
        });
        const order = (await rzpRes.json()) as { id?: string; error?: { description?: string } };
        if (!rzpRes.ok || !order.id) {
          res.status(400).json({ error: order.error?.description || 'Failed to create Razorpay order.' });
          return;
        }
        res.json({
          keyId,
          orderId: order.id,
          amountSubunits: subunits,
          currency: currency.toUpperCase(),
        });
      } catch (error) {
        console.error('Razorpay create-order error:', error);
        res.status(500).json({ error: 'Could not connect to Razorpay.' });
      }
    },
  );

  // Razorpay Cryptographic Signature Verification
  app.post(
    '/api/payments/razorpay/verify',
    rateLimit(20),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const keySecret = process.env.RAZORPAY_KEY_SECRET?.trim();
      if (!keySecret) {
        res.status(503).json({ error: 'Razorpay secret not configured on server.' });
        return;
      }

      const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
      if (
        typeof razorpay_order_id !== 'string' ||
        typeof razorpay_payment_id !== 'string' ||
        typeof razorpay_signature !== 'string'
      ) {
        res.status(400).json({ error: 'Missing Razorpay verification parameters.' });
        return;
      }

      if (processedTransactions.has(`rzp:${razorpay_payment_id}`)) {
        res.status(409).json({ error: 'This payment ID has already been processed.' });
        return;
      }

      const expected = crypto
        .createHmac('sha256', keySecret)
        .update(`${razorpay_order_id}|${razorpay_payment_id}`)
        .digest('hex');

      const sigBuf = Buffer.from(razorpay_signature, 'utf8');
      const expBuf = Buffer.from(expected, 'utf8');
      if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
        res.status(400).json({ error: 'Payment signature mismatch. Verification failed.' });
        return;
      }

      processedTransactions.add(`rzp:${razorpay_payment_id}`);
      const signature = signVerifiedReceipt(`${req.user!.uid}:${razorpay_payment_id}:razorpay`);
      res.json({
        verified: true,
        transactionId: razorpay_payment_id,
        receiptSignature: signature,
      });
    },
  );

  // Optional Wish Translation using Gemini (original text remains untouched in Firestore)
  app.post(
    '/api/translate-wish',
    rateLimit(30),
    requireFirebaseAuth,
    async (req: AuthenticatedRequest, res) => {
      const apiKey = process.env.GEMINI_API_KEY?.trim();
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        res.status(503).json({ error: 'Translation service requires GEMINI_API_KEY in Secrets.' });
        return;
      }

      const { text, targetLanguage } = req.body || {};
      if (typeof text !== 'string' || !text.trim() || text.length > 1000) {
        res.status(400).json({ error: 'Invalid wish text.' });
        return;
      }
      const target = typeof targetLanguage === 'string' ? targetLanguage.slice(0, 40) : 'English';

      try {
        const ai = new GoogleGenAI({ apiKey });
        const response = await ai.models.generateContent({
          model: 'gemini-2.5-flash',
          contents: `Translate the following personal New Year wish faithfully and warmly into ${target}. Output ONLY the translated wish text with no quotes or extra commentary:\n\n${text}`,
        });
        res.json({ translatedText: (response.text || text).trim() });
      } catch (error) {
        console.error('Translation error:', error);
        res.status(500).json({ error: 'Could not translate wish right now.' });
      }
    },
  );

  // Local MediaPipe WASM assets for optional hand-gesture Earth rotation
  app.use(
    '/mediapipe-wasm',
    express.static(path.resolve(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm')),
  );

  if (process.env.VERCEL !== '1') {
    // Vite dev middleware or static production serving
    if (process.env.NODE_ENV !== 'production') {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: 'spa',
      });
      app.use(vite.middlewares);
    } else {
      const distPath = path.resolve(__dirname, 'dist');
      app.use(express.static(distPath));
      app.get('*', (_req, res) => {
        res.sendFile(path.join(distPath, 'index.html'));
      });
    }
  }

  return app;
}

const appPromise = createApp();

async function startServer(): Promise<void> {
  const app = await appPromise;
  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`WISH TOGETHER server listening on http://0.0.0.0:${port}`);
  });
}

export default async function handler(req: Request, res: Response): Promise<void> {
  const app = await appPromise;
  app(req, res);
}

if (process.env.VERCEL !== '1') {
  void startServer();
}
