import { createHash, createHmac, randomBytes, randomInt, scryptSync, timingSafeEqual } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';

export const USER_SESSION_COOKIE = 'bv_user_session';
export const ADMIN_SESSION_COOKIE = 'bv_admin_session';
export const ADVISOR_SESSION_COOKIE = 'bv_advisor_session';

export type SessionRole = 'user' | 'admin' | 'advisor';

export interface SignedSessionPayload {
  role: SessionRole;
  sub: string;
  exp: number;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf-8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

export function signSessionToken(payload: SignedSessionPayload, secret: string): string {
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifySessionToken(
  token: string | undefined,
  secret: string,
  expectedRole: SessionRole
): SignedSessionPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, providedSig] = parts;
  if (!encoded || !providedSig) return null;

  const expectedSig = createHmac('sha256', secret).update(encoded).digest('base64url');
  const providedBuf = Buffer.from(providedSig, 'utf-8');
  const expectedBuf = Buffer.from(expectedSig, 'utf-8');

  if (providedBuf.length !== expectedBuf.length || !timingSafeEqual(providedBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(base64UrlDecode(encoded)) as SignedSessionPayload;
    if (parsed.role !== expectedRole || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | undefined): Record<string, string> {
  const cookies: Record<string, string> = {};
  if (!cookieHeader) return cookies;

  for (const part of cookieHeader.split(';')) {
    const eqIndex = part.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (key) {
      cookies[key] = decodeURIComponent(val);
    }
  }
  return cookies;
}

export function getCookieFromRequest(req: FastifyRequest, cookieName: string): string | undefined {
  const cookies = parseCookieHeader(req.headers.cookie);
  return cookies[cookieName];
}

export function setSessionCookie(
  reply: FastifyReply,
  cookieName: string,
  token: string,
  maxAgeSeconds: number,
  isProduction: boolean
): void {
  const parts = [
    `${cookieName}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
  ];
  if (isProduction) {
    parts.push('Secure');
  }
  reply.header('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(reply: FastifyReply, cookieName: string): void {
  reply.header(
    'Set-Cookie',
    `${cookieName}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`
  );
}

export function generateOtpCode(): string {
  return String(randomInt(100000, 1000000));
}

export function hashOtpCode(phoneNumber: string, code: string, secret: string): string {
  return createHash('sha256').update(`${phoneNumber}:${code}:${secret}`).digest('hex');
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf-8');
  const bufB = Buffer.from(b, 'utf-8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
}

/**
 * Hash seguro de contraseña con scrypt + salt aleatorio de 16 bytes.
 */
export function hashPassword(plainPassword: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(plainPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(
  plainPassword: string,
  storedHash: string | null | undefined
): boolean {
  if (!storedHash || !storedHash.startsWith('scrypt$')) {
    return false;
  }
  const parts = storedHash.split('$');
  if (parts.length !== 3) return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;

  const derivedBuf = scryptSync(plainPassword, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (derivedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(derivedBuf, expectedBuf);
}

export function extractJsonBody(req: FastifyRequest): unknown {
  const rawBodyObj = req.body as { parsed?: unknown } | unknown;
  if (rawBodyObj && typeof rawBodyObj === 'object' && 'parsed' in rawBodyObj) {
    return (rawBodyObj as { parsed: unknown }).parsed;
  }
  return rawBodyObj;
}
