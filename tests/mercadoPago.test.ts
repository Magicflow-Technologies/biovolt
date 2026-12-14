import { createHmac } from 'node:crypto';
import Fastify from 'fastify';
import { describe, expect, it, vi } from 'vitest';
import type { UserRecord } from '../src/db/types.js';
import {
  HttpMercadoPagoGateway,
  PAYMENT_PLANS,
  verifyMercadoPagoWebhookSignature,
  type MercadoPagoGateway,
} from '../src/payments/mercadoPago.js';
import {
  registerPaymentRoutes,
  type PaymentStore,
} from '../src/payments/paymentRoutes.js';
import { signSessionToken, USER_SESSION_COOKIE } from '../src/web/sessionAuth.js';

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  const now = new Date().toISOString();
  return {
    id: 'u-mp-1',
    phone_number: '51941523331',
    full_name: 'Maycol',
    email: 'maycol@biovolt.pe',
    status: 'LEAD',
    traffic_light: 'VERDE',
    phase_started_at: null,
    next_evaluation_at: null,
    baseline_locked: false,
    lead_message_count: 5,
    plan_type: 'LEAD_FREE',
    subscription_status: 'NONE',
    subscription_expires_at: null,
    monthly_message_count: 0,
    quota_reset_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('Pasarela de Pagos Mercado Pago (Checkout Pro Perú - PEN)', () => {
  const sessionSecret = 'test-mp-session-secret-at-least-32-chars';
  const webhookSecret = 'mp-webhook-secret-test-key';

  it('valida correctamente la firma x-signature HMAC-SHA256 oficial de Mercado Pago', () => {
    const dataId = '123456789';
    const requestId = 'req-abc-001';
    const ts = '1700000000';
    const manifest = `id:${dataId};request-id:${requestId};ts:${ts};`;
    const v1 = createHmac('sha256', webhookSecret).update(manifest).digest('hex');

    expect(
      verifyMercadoPagoWebhookSignature({
        xSignatureHeader: `ts=${ts},v1=${v1}`,
        xRequestIdHeader: requestId,
        dataId,
        webhookSecret,
      })
    ).toBe(true);

    expect(
      verifyMercadoPagoWebhookSignature({
        xSignatureHeader: `ts=${ts},v1=${'0'.repeat(64)}`,
        xRequestIdHeader: requestId,
        dataId,
        webhookSecret,
      })
    ).toBe(false);
  });

  it('crea checkout para planes PEN, bloquea usuarios en Semáforo ROJO y activa 90 días con idempotencia en webhook', async () => {
    const app = Fastify();
    let greenUser = makeUser();
    const redUser = makeUser({
      id: 'u-mp-red',
      traffic_light: 'ROJO',
      status: 'BLOQUEADO_ROJO',
    });

    const approvedPayments = new Set<string>();
    let activationCalls = 0;
    const sentWa: Array<{ to: string; text: string }> = [];

    const mockGateway: MercadoPagoGateway = {
      isConfigured: () => true,
      async createCheckoutPreference(input) {
        return {
          preferenceId: `pref-${input.plan.code}`,
          initPoint: `https://www.mercadopago.com.pe/checkout/v1/redirect?pref_id=pref-${input.plan.code}`,
          sandboxInitPoint: `https://sandbox.mercadopago.com.pe/checkout/v1/redirect?pref_id=pref-${input.plan.code}`,
          checkoutUrl: `https://sandbox.mercadopago.com.pe/checkout/v1/redirect?pref_id=pref-${input.plan.code}`,
          isSandbox: true,
        };
      },
      async getPaymentDetails(mpPaymentId) {
        return {
          mpPaymentId,
          status: 'approved',
          transactionAmount: PAYMENT_PLANS.BASICO_TRIMESTRAL.amountPen,
          currencyId: 'PEN',
          externalReference: `${greenUser.id}:BASICO_TRIMESTRAL`,
          paymentMethodId: 'yape',
          dateApproved: new Date().toISOString(),
        };
      },
    };

    const mockStore: PaymentStore = {
      async findUserById(id) {
        if (id === greenUser.id) return greenUser;
        if (id === redUser.id) return redUser;
        return null;
      },
      async recordPendingPreference() {
        // noop
      },
      async hasApprovedPayment(mpPaymentId) {
        return approvedPayments.has(mpPaymentId);
      },
      async upsertPaymentStatus(input) {
        if (input.status === 'APPROVED') {
          approvedPayments.add(input.mpPaymentId);
        }
      },
      async activateUserSubscription(input) {
        activationCalls += 1;
        greenUser = {
          ...greenUser,
          status: 'ONBOARDING',
          plan_type: input.dbPlanType,
          subscription_status: 'ACTIVE',
          subscription_expires_at: new Date(
            Date.now() + input.durationDays * 86_400_000
          ).toISOString(),
        };
        return greenUser;
      },
    };

    registerPaymentRoutes(app, {
      gateway: mockGateway,
      store: mockStore,
      whatsappProvider: {
        async sendTextMessage(to, text) {
          sentWa.push({ to, text });
        },
      },
      sessionSecret,
      appPublicUrl: 'https://biovolt.dashbportal.com',
      webhookSecret,
    });

    // 1. Usuario en Semáforo ROJO -> bloqueado (403) para no cobrar sin visto bueno médico
    const redToken = signSessionToken(
      { role: 'user', sub: redUser.id, exp: Date.now() + 60_000 },
      sessionSecret
    );
    const redCheckout = await app.inject({
      method: 'POST',
      url: '/api/payments/create-checkout',
      headers: { cookie: `${USER_SESSION_COOKIE}=${encodeURIComponent(redToken)}` },
      payload: { planCode: 'BASICO_MENSUAL' },
    });
    expect(redCheckout.statusCode).toBe(403);

    // 1B. Enlace mágico /pagar?t=... desde WhatsApp autentica sin login y redirige directo a #billingSection
    const magicToken = signSessionToken(
      { role: 'user', sub: greenUser.id, exp: Date.now() + 60_000 },
      sessionSecret
    );
    const magicRes = await app.inject({
      method: 'GET',
      url: `/pagar?t=${encodeURIComponent(magicToken)}`,
    });
    expect(magicRes.statusCode).toBe(302);
    expect(magicRes.headers.location).toBe('/app#pagos');
    expect(String(magicRes.headers['set-cookie'])).toContain(`${USER_SESSION_COOKIE}=`);

    // 2. Usuario VERDE -> genera checkout de Básico Trimestral (S/ 75 / 90 días)
    const greenToken = signSessionToken(
      { role: 'user', sub: greenUser.id, exp: Date.now() + 60_000 },
      sessionSecret
    );
    const greenCheckout = await app.inject({
      method: 'POST',
      url: '/api/payments/create-checkout',
      headers: { cookie: `${USER_SESSION_COOKIE}=${encodeURIComponent(greenToken)}` },
      payload: { planCode: 'BASICO_TRIMESTRAL' },
    });
    expect(greenCheckout.statusCode).toBe(200);
    expect(greenCheckout.json().plan.amountPen).toBe(75);
    expect(greenCheckout.json().plan.durationDays).toBe(90);

    // 3. Webhook Mercado Pago aprobado con firma válida -> activa suscripción y avisa por WhatsApp
    const mpPaymentId = '999888777';
    const requestId = 'req-mp-1';
    const ts = '1700000100';
    const v1 = createHmac('sha256', webhookSecret)
      .update(`id:${mpPaymentId};request-id:${requestId};ts:${ts};`)
      .digest('hex');

    const wh1 = await app.inject({
      method: 'POST',
      url: `/webhook/mercadopago?data.id=${mpPaymentId}&type=payment`,
      headers: {
        'x-signature': `ts=${ts},v1=${v1}`,
        'x-request-id': requestId,
      },
      payload: { type: 'payment', data: { id: mpPaymentId } },
    });
    expect(wh1.statusCode).toBe(200);
    expect(wh1.json().status).toBe('activated');
    expect(activationCalls).toBe(1);
    expect(greenUser.status).toBe('ONBOARDING');
    expect(greenUser.subscription_status).toBe('ACTIVE');
    expect(sentWa).toHaveLength(1);

    // 4. Reintento duplicado del mismo pago -> idempotencia evita activar dos veces
    const wh2 = await app.inject({
      method: 'POST',
      url: `/webhook/mercadopago?data.id=${mpPaymentId}&type=payment`,
      headers: {
        'x-signature': `ts=${ts},v1=${v1}`,
        'x-request-id': requestId,
      },
      payload: { type: 'payment', data: { id: mpPaymentId } },
    });
    expect(wh2.statusCode).toBe(200);
    expect(wh2.json().status).toBe('already_processed');
    expect(activationCalls).toBe(1);

    await app.close();
  });

  it('en modo MP_SANDBOX=true (incluso con token APP_USR-...) omite payer.email y usa sandbox_init_point', async () => {
    const capturedBodies: Array<Record<string, unknown>> = [];
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      capturedBodies.push(JSON.parse(String(init?.body ?? '{}')) as Record<string, unknown>);
      return new Response(
        JSON.stringify({
          id: 'pref-test-123',
          init_point: 'https://www.mercadopago.com.pe/checkout/v1/redirect?pref_id=pref-test-123',
          sandbox_init_point:
            'https://sandbox.mercadopago.com.pe/checkout/v1/redirect?pref_id=pref-test-123',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      );
    });

    try {
      const sandboxGateway = new HttpMercadoPagoGateway('APP_USR-modern-test-token', true);
      const sandboxRes = await sandboxGateway.createCheckoutPreference({
        userId: 'u-1',
        plan: PAYMENT_PLANS.BASICO_MENSUAL,
        payerEmail: 'real@gmail.com',
        payerName: 'Maycol',
        appPublicUrl: 'https://biovolt.dashbportal.com',
      });
      expect(sandboxRes.isSandbox).toBe(true);
      expect(sandboxRes.checkoutUrl).toContain('sandbox.mercadopago.com.pe');
      expect((capturedBodies[0]?.payer as Record<string, unknown> | undefined)?.email).toBeUndefined();

      const prodGateway = new HttpMercadoPagoGateway('APP_USR-prod-token', false);
      const prodRes = await prodGateway.createCheckoutPreference({
        userId: 'u-1',
        plan: PAYMENT_PLANS.BASICO_MENSUAL,
        payerEmail: 'real@gmail.com',
        payerName: 'Maycol',
        appPublicUrl: 'https://biovolt.dashbportal.com',
      });
      expect(prodRes.isSandbox).toBe(false);
      expect(prodRes.checkoutUrl).toContain('www.mercadopago.com.pe');
      expect((capturedBodies[1]?.payer as Record<string, unknown> | undefined)?.email).toBe(
        'real@gmail.com'
      );
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
