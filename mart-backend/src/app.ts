import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import hpp from 'hpp';
import mongoSanitize from 'express-mongo-sanitize';
import compression from 'compression';
import morgan from 'morgan';
import rateLimit from 'express-rate-limit';
import path from 'path';
import * as Sentry from '@sentry/node';
import { config } from './config';
import { isValidCustomerPhone, normalizeCustomerPhone } from './utils/customerPhone';
import routes from './routes';
import { redirectQrCode } from './controllers';
import { errorHandler, notFoundHandler } from './middleware';
import { installRequestLogger } from './utils/requestLog';

const app = express();

// ── Sentry (must be first) ────────────────────────────────────────────────────
if (config.env === 'production' && process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: config.env,
    tracesSampleRate: 0.1,
  });
}

app.set('trust proxy', 1);

// API responses must never be revalidated as 304 Not Modified. The hub keeps
// its own in-memory cache and explicitly asks for fresh data after writes; a
// browser-level 304 comes back to axios with no body, so a freshly-added
// offline row (and its "added by" username) silently disappears from the UI.
// ETags are useless for JSON that changes per request, so disable them and tell
// browsers not to store API responses at all.
app.set('etag', false);
app.use('/api/v1', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc:  ["'self'"],
      styleSrc:   ["'self'", "'unsafe-inline'"],
      imgSrc:     ["'self'", 'data:', 'https:'],
      connectSrc: ["'self'"],
      objectSrc:  ["'none'"],
      frameSrc:   ["'none'"],
    },
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));

// ── CORS ──────────────────────────────────────────────────────────────────────
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (
      config.cors.origins.includes(origin) ||
      (config.env === 'development' && /^https?:\/\/(localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin))
    ) return callback(null, true);
    return callback(new Error('Not allowed by CORS'));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'Cache-Control', 'Idempotency-Key'],
}));

// ── Body parsing BEFORE rate limiters so req.body is available ────────────────
app.use(express.json({ limit: '100kb' }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));

// ── Input sanitization ────────────────────────────────────────────────────────
app.use(mongoSanitize());
app.use(hpp());

// ── Rate limiting ─────────────────────────────────────────────────────────────
const isProd = config.env === 'production';

// 1. General API — 300 req / 15 min per IP
app.use('/api/v1', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 300 : 2000,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many requests, please try again later' },
  skip: (req) => req.path === '/health',
}));

// 2. OTP send — 3 req / 15 min per phone number (falls back to IP)
// The IP budget prevents an attacker from rotating phone numbers to spend SMS
// credits while the per-phone limiter below protects an individual customer.
app.use('/api/v1/auth/send-otp', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 10 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many OTP requests from this network. Please try again later.' },
}));
app.use('/api/v1/auth/send-otp', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 3 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many OTP requests. Please wait 15 minutes before trying again.' },
  keyGenerator: (req) => {
    const phone = normalizeCustomerPhone(req.body?.phone);
    return isValidCustomerPhone(phone) ? `otp_send_${phone}` : req.ip || 'unknown';
  },
}));

// 3. OTP verify — 5 req / 15 min per phone (DB also enforces 5 attempts)
app.use('/api/v1/auth/verify-otp', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 5 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many verification attempts. Please request a new OTP.' },
  keyGenerator: (req) => {
    const phone = normalizeCustomerPhone(req.body?.phone);
    return isValidCustomerPhone(phone) ? `otp_verify_${phone}` : req.ip || 'unknown';
  },
}));

// 4. Admin login — 5 req / 15 min per IP + username combo
app.use('/api/v1/admin/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 15 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many login attempts. Please try again in 15 minutes.' },
}));
app.use('/api/v1/admin/login', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 5 : 50,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many login attempts. Please try again in 15 minutes.' },
  keyGenerator: (req) => {
    const username = req.body?.username?.toLowerCase().trim();
    return username ? `admin_login_${username}_${req.ip}` : req.ip || 'unknown';
  },
}));

// 5. Guest self-service cancel — 20 / 5 min per IP. Must be declared before the
// generic /orders limiter below, otherwise Express matches that one first and
// its message ("Too many orders placed") would be returned for a cancellation.
app.use('/api/v1/orders/track/:id/cancel', rateLimit({
  windowMs: 5 * 60 * 1000,
  max: isProd ? 20 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many cancellation attempts. Please wait a few minutes.' },
}));
app.use('/api/v1/orders/track/:id/cancellation-request', rateLimit({
  windowMs: 5 * 60 * 1000,
  max: isProd ? 20 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many cancellation requests. Please wait a few minutes.' },
}));

// 6. Public token tracking — guests poll only while tracking an active order.
// Tokens are unguessable, but retain an IP cap to bound automated probing.
app.use('/api/v1/orders/track/tokens', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 240 : 500,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many order lookups. Please try again in a few minutes.' },
  skip: (req) => req.method !== 'GET',
}));

// 6b. Guest push subscribe — public (credential is the order tracking token),
// and it writes a row, so give it its own modest budget rather than sharing the
// order-placement limiter.
app.use('/api/v1/push/subscribe/guest', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 30 : 200,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many attempts. Please try again later.' },
}));

app.use('/api/v1/push/guest-consent', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 40 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many attempts. Please try again later.' },
}));

// 5. Order placement — 10 orders / 5 min per IP (prevent order spam)
app.use('/api/v1/orders', rateLimit({
  windowMs: 5 * 60 * 1000,
  max: isProd ? 10 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many orders placed. Please wait a few minutes.' },
  skip: (req) => req.method !== 'POST',
}));

// 6. Reverse geocoding — keep optional address prefill from exhausting the provider
app.use('/api/v1/geocode/reverse', rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isProd ? 20 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, error: 'Too many location lookups. Please enter your address manually.' },
}));

// ── Compression & logging ─────────────────────────────────────────────────────
app.use(compression({
  threshold: 1024,
  level: 6,
  filter: (req, res) => {
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  },
}));
if (config.env !== 'test') {
  // The production log line carries only what is needed to follow a request:
  // method, path, status and how long it took. Everything the previous
  // "combined" format added has been left out on purpose.
  //
  //   * the query string — order tracking tokens, phone lookups and OTP
  //     related values are passed there, and a URL is exactly the kind of
  //     value that ends up in a log aggregator
  //   * the remote address — personal data, and not needed to follow a request
  //   * the user agent and referrer — large, and rarely needed
  //
  // Errors are still logged in full by the error handler below, so a failure
  // keeps its diagnostics.
  installRequestLogger(app, config.env);
}

// ── Routes ────────────────────────────────────────────────────────────────────
if (config.env !== 'production') {
  app.use('/uploads', express.static(path.resolve(__dirname, '../uploads')));
  app.use('/storage', express.static(path.resolve(__dirname, '../storage')));
}
app.get('/', (_req, res) => res.json({ name: 'Gokez Mart API', status: 'running', health: '/api/v1/health' }));
app.use('/q', rateLimit({
  windowMs: 60 * 1000,
  max: isProd ? 120 : 600,
  standardHeaders: true,
  legacyHeaders: false,
  message: 'Too many QR scans. Please try again in a minute.',
  keyGenerator: (req) => req.ip || 'unknown',
}));
app.get('/q/:code', redirectQrCode);
app.use('/api/v1', routes);

// ── Error handlers ────────────────────────────────────────────────────────────
app.use(notFoundHandler);
app.use(errorHandler);

export default app;
