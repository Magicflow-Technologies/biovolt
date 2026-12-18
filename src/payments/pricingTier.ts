import type { FastifyRequest } from 'fastify';
import { PAYMENT_PLANS, type PaymentPlanCode } from './mercadoPago.js';

export type PricingTier = 'LATAM' | 'TIER1_USD';
export type PaymentProviderKind = 'MERCADO_PAGO' | 'PAYPAL';

export interface TierPlanView {
  code: PaymentPlanCode;
  title: string;
  subtitle: string;
  scopeLabel: string;
  durationDays: number;
  dbPlanType: 'PLAN_BASICO' | 'PLAN_FAMILIAR';
  recommended: boolean;
  currency: 'PEN' | 'USD';
  amount: number;
  priceDisplay: string;
  originalPriceDisplay?: string | null;
  discountTag?: string | null;
  unitDisplay: string;
  subnote: string;
  savingsBadge: string | null;
  buttonLabel: string;
}

/**
 * Países Tier 1 (EE. UU., Canadá y Europa) que ven tarifa en USD ($15 / $42 / $30) y pagan con PayPal.
 */
export const TIER1_ISO_COUNTRIES = new Set<string>([
  'US', 'CA',
  // Europa (UE + UK + EFTA + microestados europeos)
  'ES', 'FR', 'DE', 'IT', 'GB', 'UK', 'PT', 'NL', 'BE', 'CH', 'AT', 'SE', 'NO',
  'DK', 'FI', 'IE', 'PL', 'CZ', 'GR', 'RO', 'HU', 'BG', 'HR', 'SK', 'SI', 'LT',
  'LV', 'EE', 'CY', 'MT', 'LU', 'IS', 'AD', 'MC', 'SM', 'VA', 'LI', 'RS', 'UA',
]);

const TIER1_COUNTRY_NAMES = new Set<string>([
  'estados unidos', 'eeuu', 'ee.uu.', 'usa', 'united states',
  'canada', 'canadá',
  'espana', 'españa', 'spain',
  'francia', 'france',
  'alemania', 'germany',
  'italia', 'italy',
  'reino unido', 'uk', 'united kingdom', 'inglaterra',
  'portugal', 'paises bajos', 'países bajos', 'holanda', 'belgica', 'bélgica',
  'suiza', 'austria', 'suecia', 'noruega', 'dinamarca', 'finlandia', 'irlanda',
  'polonia', 'grecia', 'europa',
]);

/**
 * Prefijos telefónicos de WhatsApp de EE. UU., Canadá (+1) y Europa.
 */
const TIER1_PHONE_PREFIXES = [
  '351', '352', '353', '354', '356', '357', '358', '359',
  '370', '371', '372', '376', '377', '378', '380', '381', '385', '386',
  '420', '421', '423',
  '30', '31', '32', '33', '34', '36', '39',
  '40', '41', '43', '44', '45', '46', '47', '48', '49',
];

const TIER1_USD_AMOUNTS: Record<PaymentPlanCode, number> = {
  BASICO_MENSUAL: 15,
  BASICO_TRIMESTRAL: 42,
  FAMILIAR_MENSUAL: 30,
};

export function isTier1CountryName(country: string | null | undefined): boolean {
  if (!country) return false;
  const normalized = country.trim().toLowerCase();
  if (TIER1_ISO_COUNTRIES.has(normalized.toUpperCase())) return true;
  return TIER1_COUNTRY_NAMES.has(normalized);
}

export function isTier1PhoneNumber(phoneNumber: string | null | undefined): boolean {
  if (!phoneNumber) return false;
  const digits = phoneNumber.replace(/\D/g, '');
  if (digits.length < 10) return false;

  // EE. UU. / Canadá: código +1 seguido de 10 dígitos (11 dígitos en total)
  // Excluimos códigos NANP caribeños de LATAM si hiciera falta; 1 + 10 dígitos estándar es US/CA.
  if (digits.length === 11 && digits.startsWith('1')) {
    return true;
  }

  for (const prefix of TIER1_PHONE_PREFIXES) {
    if (digits.startsWith(prefix)) {
      return true;
    }
  }
  return false;
}

export function isTier1TimeZone(tz: string | null | undefined): boolean {
  if (!tz) return false;
  const clean = tz.trim();
  if (clean.startsWith('Europe/')) return true;
  const usCanadaZones = [
    'America/New_York',
    'America/Chicago',
    'America/Denver',
    'America/Los_Angeles',
    'America/Phoenix',
    'America/Anchorage',
    'Pacific/Honolulu',
    'America/Toronto',
    'America/Vancouver',
    'America/Montreal',
    'America/Edmonton',
    'America/Winnipeg',
    'America/Halifax',
    'America/Detroit',
  ];
  return usCanadaZones.includes(clean);
}

/**
 * Resuelve la tarifa efectiva combinando país registrado, prefijo WhatsApp, país por IP y zona horaria.
 * Regla anti-evasión: si el usuario tiene país o WhatsApp de EE. UU./Canadá/Europa, SIEMPRE aplica TIER1_USD.
 */
export function resolvePricingTier(input: {
  userCountry?: string | null;
  phoneNumber?: string | null;
  ipCountryCode?: string | null;
  timeZone?: string | null;
  previewOverride?: string | null;
}): PricingTier {
  const override = (input.previewOverride ?? '').trim().toLowerCase();
  if (override === 'usd' || override === 'tier1') return 'TIER1_USD';
  if (override === 'latam' || override === 'pen') return 'LATAM';

  if (isTier1CountryName(input.userCountry)) return 'TIER1_USD';
  if (isTier1PhoneNumber(input.phoneNumber)) return 'TIER1_USD';

  // Si el usuario ya declaró explícitamente un país LATAM (ej. Perú/Colombia/México), respetar LATAM
  if (input.userCountry && input.userCountry.trim().length > 0 && !isTier1CountryName(input.userCountry)) {
    return 'LATAM';
  }

  if (input.ipCountryCode && TIER1_ISO_COUNTRIES.has(input.ipCountryCode.trim().toUpperCase())) {
    return 'TIER1_USD';
  }

  if (!input.ipCountryCode && isTier1TimeZone(input.timeZone)) {
    return 'TIER1_USD';
  }

  return 'LATAM';
}

export function getPlansForTier(tier: PricingTier): TierPlanView[] {
  if (tier === 'TIER1_USD') {
    return [
      {
        code: 'BASICO_MENSUAL',
        title: 'Básico Mensual',
        subtitle: 'Entrada sin compromiso',
        scopeLabel: '1 número de WhatsApp',
        durationDays: 30,
        dbPlanType: 'PLAN_BASICO',
        recommended: false,
        currency: 'USD',
        amount: TIER1_USD_AMOUNTS.BASICO_MENSUAL,
        priceDisplay: '$15',
        unitDisplay: 'USD / mes',
        subnote: 'Entrada sin compromiso',
        savingsBadge: null,
        buttonLabel: 'Pagar $15 USD con PayPal',
      },
      {
        code: 'BASICO_TRIMESTRAL',
        title: 'Básico Trimestral',
        subtitle: 'Ideal para consolidar Fase 1 y 2',
        scopeLabel: '1 número de WhatsApp · 90 días',
        durationDays: 90,
        dbPlanType: 'PLAN_BASICO',
        recommended: true,
        currency: 'USD',
        amount: TIER1_USD_AMOUNTS.BASICO_TRIMESTRAL,
        priceDisplay: '$42',
        unitDisplay: 'USD / 3 meses',
        subnote: 'Equivale a $14 USD al mes',
        savingsBadge: '⭐ Recomendado · Ahorra $3 USD',
        buttonLabel: 'Pagar $42 USD con PayPal',
      },
      {
        code: 'FAMILIAR_MENSUAL',
        title: 'Familiar Mensual',
        subtitle: 'Acompaña a tu familia sin cruzar fichas',
        scopeLabel: 'Hasta 3 números independientes',
        durationDays: 30,
        dbPlanType: 'PLAN_FAMILIAR',
        recommended: false,
        currency: 'USD',
        amount: TIER1_USD_AMOUNTS.FAMILIAR_MENSUAL,
        priceDisplay: '$30',
        unitDisplay: 'USD / mes',
        subnote: 'Solo $10 USD por persona al mes',
        savingsBadge: 'Ahorra 33 % por persona',
        buttonLabel: 'Pagar $30 USD con PayPal',
      },
    ];
  }

  return [
    {
      code: 'BASICO_MENSUAL',
      title: PAYMENT_PLANS.BASICO_MENSUAL.title,
      subtitle: PAYMENT_PLANS.BASICO_MENSUAL.subtitle,
      scopeLabel: PAYMENT_PLANS.BASICO_MENSUAL.scopeLabel,
      durationDays: PAYMENT_PLANS.BASICO_MENSUAL.durationDays,
      dbPlanType: PAYMENT_PLANS.BASICO_MENSUAL.dbPlanType,
      recommended: false,
      currency: 'PEN',
      amount: PAYMENT_PLANS.BASICO_MENSUAL.amountPen,
      priceDisplay: 'S/ 35',
      originalPriceDisplay: 'S/ 40',
      discountTag: '-13 % · Ahorra S/ 5',
      unitDisplay: '/ mes · ~$10 USD',
      subnote: 'Precio de temporada · Ahorras S/ 5 al mes',
      savingsBadge: '🔥 Oferta de temporada · -13 %',
      buttonLabel: 'Pagar S/ 35',
    },
    {
      code: 'BASICO_TRIMESTRAL',
      title: PAYMENT_PLANS.BASICO_TRIMESTRAL.title,
      subtitle: PAYMENT_PLANS.BASICO_TRIMESTRAL.subtitle,
      scopeLabel: '1 número de WhatsApp · 90 días',
      durationDays: PAYMENT_PLANS.BASICO_TRIMESTRAL.durationDays,
      dbPlanType: PAYMENT_PLANS.BASICO_TRIMESTRAL.dbPlanType,
      recommended: true,
      currency: 'PEN',
      amount: PAYMENT_PLANS.BASICO_TRIMESTRAL.amountPen,
      priceDisplay: 'S/ 90',
      originalPriceDisplay: 'S/ 120',
      discountTag: '-25 % · Ahorra S/ 30',
      unitDisplay: '/ 3 meses · ~$26 USD',
      subnote: 'Equivale a S/ 30 al mes · Ahorras S/ 30',
      savingsBadge: '⭐ Recomendado · -25 % (Ahorra S/ 30)',
      buttonLabel: 'Pagar S/ 90 (Recomendado)',
    },
    {
      code: 'FAMILIAR_MENSUAL',
      title: PAYMENT_PLANS.FAMILIAR_MENSUAL.title,
      subtitle: PAYMENT_PLANS.FAMILIAR_MENSUAL.subtitle,
      scopeLabel: PAYMENT_PLANS.FAMILIAR_MENSUAL.scopeLabel,
      durationDays: PAYMENT_PLANS.FAMILIAR_MENSUAL.durationDays,
      dbPlanType: PAYMENT_PLANS.FAMILIAR_MENSUAL.dbPlanType,
      recommended: false,
      currency: 'PEN',
      amount: PAYMENT_PLANS.FAMILIAR_MENSUAL.amountPen,
      priceDisplay: 'S/ 69',
      originalPriceDisplay: 'S/ 80',
      discountTag: '-14 % · Ahorra S/ 11',
      unitDisplay: '/ mes · ~$19 USD',
      subnote: 'Solo S/ 23 por persona · Ahorras S/ 11',
      savingsBadge: '🔥 Oferta de temporada · -14 %',
      buttonLabel: 'Pagar S/ 69',
    },
  ];
}

export function getUsdAmountForPlan(planCode: PaymentPlanCode): number {
  return TIER1_USD_AMOUNTS[planCode];
}

// Caché en RAM de GeoIP por IP (24h, máx 2000 IPs) para evitar llamadas repetidas
const ipCountryCache = new Map<string, { code: string | null; exp: number }>();

function isPrivateOrLocalIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/, '').trim();
  if (!clean || clean === '::1' || clean === 'localhost') return true;
  if (clean.startsWith('127.') || clean.startsWith('10.') || clean.startsWith('192.168.')) return true;
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(clean)) return true;
  return false;
}

function extractClientIp(req: FastifyRequest): string | null {
  const forwarded = req.headers['x-forwarded-for'];
  const firstForwarded = Array.isArray(forwarded)
    ? forwarded[0]
    : typeof forwarded === 'string'
      ? forwarded.split(',')[0]
      : undefined;
  const candidate =
    (typeof req.headers['cf-connecting-ip'] === 'string' ? req.headers['cf-connecting-ip'] : undefined) ??
    (typeof req.headers['x-real-ip'] === 'string' ? req.headers['x-real-ip'] : undefined) ??
    firstForwarded ??
    req.ip;

  if (!candidate) return null;
  const clean = candidate.replace(/^::ffff:/, '').trim();
  return isPrivateOrLocalIp(clean) ? null : clean;
}

/**
 * Detecta el código ISO-2 del país del visitante usando headers de CDN/proxy
 * (Cloudflare CF-IPCountry, etc.) o una consulta GeoIP ligera cacheada en RAM (timeout 1.5 s).
 */
export async function detectVisitorCountryCode(req: FastifyRequest): Promise<string | null> {
  const headerCode =
    req.headers['cf-ipcountry'] ??
    req.headers['x-vercel-ip-country'] ??
    req.headers['x-country-code'];
  const rawHeader = Array.isArray(headerCode) ? headerCode[0] : headerCode;
  if (typeof rawHeader === 'string' && /^[A-Za-z]{2}$/.test(rawHeader.trim())) {
    const upper = rawHeader.trim().toUpperCase();
    if (upper !== 'XX' && upper !== 'T1') {
      return upper;
    }
  }

  const ip = extractClientIp(req);
  if (!ip) return null;

  const now = Date.now();
  const cached = ipCountryCache.get(ip);
  if (cached && cached.exp > now) {
    return cached.code;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    const res = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}?fields=success,country_code`, {
      signal: controller.signal,
    });
    clearTimeout(timer);

    if (!res.ok) return null;
    const data = (await res.json()) as { success?: boolean; country_code?: string };
    const code =
      data.success && typeof data.country_code === 'string' && /^[A-Za-z]{2}$/.test(data.country_code)
        ? data.country_code.toUpperCase()
        : null;

    if (ipCountryCache.size > 2000) {
      ipCountryCache.clear();
    }
    ipCountryCache.set(ip, { code, exp: now + 24 * 60 * 60_000 });
    return code;
  } catch {
    return null;
  }
}
