import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import type { UserRecord } from '../src/db/types.js';
import type { MercadoPagoGateway } from '../src/payments/mercadoPago.js';
import type { PayPalGateway } from '../src/payments/paypal.js';
import { registerPaymentRoutes, type PaymentStore } from '../src/payments/paymentRoutes.js';
import {
  getPlansForTier,
  isTier1PhoneNumber,
  resolvePricingTier,
} from '../src/payments/pricingTier.js';
import { signSessionToken, USER_SESSION_COOKIE } from '../src/web/sessionAuth.js';

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  const now = new Date().toISOString();
  return {
    id: 'u-us-1',
    phone_number: '13055550199',
    full_name: 'Sofía',
    email: 'sofia@example.com',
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

describe('Geopricing (LATAM PEN vs EE.UU./Canadá/Europa USD) + PayPal Orders v2', () => {
  it('detecta correctamente EE. UU., Canadá y Europa ($15 / $42 / $30 USD) vs LATAM (S/ 35 / S/ 90 / S/ 69 con precios tachados)', () => {
    expect(resolvePricingTier({ ipCountryCode: 'US' })).toBe('TIER1_USD');
    expect(resolvePricingTier({ ipCountryCode: 'CA' })).toBe('TIER1_USD');
    expect(resolvePricingTier({ ipCountryCode: 'ES' })).toBe('TIER1_USD');
    expect(resolvePricingTier({ ipCountryCode: 'DE' })).toBe('TIER1_USD');
    expect(resolvePricingTier({ ipCountryCode: 'PE' })).toBe('LATAM');
    expect(resolvePricingTier({ ipCountryCode: 'CO' })).toBe('LATAM');
    expect(resolvePricingTier({ ipCountryCode: 'MX' })).toBe('LATAM');

    // Anti-VPN: prefijo WhatsApp de EE. UU. (+1) o España (+34) manda TIER1_USD incluso si IP es LATAM
    expect(isTier1PhoneNumber('13055550199')).toBe(true);
    expect(isTier1PhoneNumber('34600123456')).toBe(true);
    expect(isTier1PhoneNumber('51941523331')).toBe(false);
    expect(
      resolvePricingTier({ phoneNumber: '34600123456', ipCountryCode: 'PE', userCountry: 'Perú' })
    ).toBe('TIER1_USD');

    const usdPlans = getPlansForTier('TIER1_USD');
    expect(usdPlans.find((p) => p.code === 'BASICO_MENSUAL')?.amount).toBe(15);
    expect(usdPlans.find((p) => p.code === 'BASICO_MENSUAL')?.originalPriceDisplay ?? null).toBeNull();
    expect(usdPlans.find((p) => p.code === 'BASICO_TRIMESTRAL')?.amount).toBe(42);
    expect(usdPlans.find((p) => p.code === 'FAMILIAR_MENSUAL')?.amount).toBe(30);

    const latamPlans = getPlansForTier('LATAM');
    expect(latamPlans.find((p) => p.code === 'BASICO_MENSUAL')?.amount).toBe(35);
    expect(latamPlans.find((p) => p.code === 'BASICO_MENSUAL')?.originalPriceDisplay).toBe('S/ 40');
    expect(latamPlans.find((p) => p.code === 'BASICO_TRIMESTRAL')?.amount).toBe(90);
    expect(latamPlans.find((p) => p.code === 'BASICO_TRIMESTRAL')?.originalPriceDisplay).toBe('S/ 120');
    expect(latamPlans.find((p) => p.code === 'FAMILIAR_MENSUAL')?.amount).toBe(69);
    expect(latamPlans.find((p) => p.code === 'FAMILIAR_MENSUAL')?.originalPriceDisplay).toBe('S/ 80');
  });

  it('enruta usuarios de EE. UU./Europa a PayPal USD ($42), captura con idempotencia y devuelve 503 si PayPal no está configurado', async () => {
    const app = Fastify();
    const sessionSecret = 'test-paypal-session-secret-min-32-chars';
    let usUser = makeUser();
    const approvedIds = new Set<string>();
    let activations = 0;
    const waSent: string[] = [];
    let paypalEnabled = false;

    const mockMpGateway: MercadoPagoGateway = {
      isConfigured: () => true,
      async createCheckoutPreference() {
        throw new Error('No debería llamar a Mercado Pago para usuario de EE. UU.');
      },
      async getPaymentDetails() {
        throw new Error('noop');
      },
    };

    const mockPayPalGateway: PayPalGateway = {
      isConfigured: () => paypalEnabled,
      async createOrder(input) {
        return {
          orderId: `PP-ORDER-${input.planCode}`,
          approveUrl: `https://www.sandbox.paypal.com/checkoutnow?token=PP-ORDER-${input.planCode}`,
          isSandbox: true,
        };
      },
      async captureOrder(orderId) {
        return {
          orderId,
          captureId: 'CAP-998877',
          status: 'COMPLETED',
          amountUsd: 42,
          currencyCode: 'USD',
          customId: `${usUser.id}:BASICO_TRIMESTRAL`,
          payerEmail: 'sofia@example.com',
          approvedAt: new Date().toISOString(),
        };
      },
    };

    const mockStore: PaymentStore = {
      async findUserById(id) {
        return id === usUser.id ? usUser : null;
      },
      async getUserCountry() {
        return 'Estados Unidos';
      },
      async recordPendingPreference() {
        // noop
      },
      async hasApprovedPayment(id) {
        return approvedIds.has(id);
      },
      async upsertPaymentStatus(input) {
        if (input.status === 'APPROVED') approvedIds.add(input.mpPaymentId);
      },
      async activateUserSubscription(input) {
        activations += 1;
        usUser = {
          ...usUser,
          status: 'ONBOARDING',
          plan_type: input.dbPlanType,
          subscription_status: 'ACTIVE',
        };
        return usUser;
      },
    };

    registerPaymentRoutes(app, {
      gateway: mockMpGateway,
      paypalGateway: mockPayPalGateway,
      store: mockStore,
      whatsappProvider: {
        async sendTextMessage(_to, text) {
          waSent.push(text);
        },
      },
      sessionSecret,
      appPublicUrl: 'https://biovolt.dashbportal.com',
      webhookSecret: '',
    });

    // 1. Endpoint público /api/payments/plans con header CF-IPCountry: ES -> devuelve USD + PAYPAL
    const plansEs = await app.inject({
      method: 'GET',
      url: '/api/payments/plans',
      headers: { 'cf-ipcountry': 'ES' },
    });
    expect(plansEs.statusCode).toBe(200);
    expect(plansEs.json().tier).toBe('TIER1_USD');
    expect(plansEs.json().provider).toBe('PAYPAL');
    expect(plansEs.json().plans[0].amount).toBe(15);

    const cookie = `${USER_SESSION_COOKIE}=${encodeURIComponent(
      signSessionToken({ role: 'user', sub: usUser.id, exp: Date.now() + 60_000 }, sessionSecret)
    )}`;

    // 2. Sin credenciales PayPal aún -> 503 amigable (nunca falla feo ni llama a MP)
    const noPpRes = await app.inject({
      method: 'POST',
      url: '/api/payments/create-checkout',
      headers: { cookie },
      payload: { planCode: 'BASICO_TRIMESTRAL' },
    });
    expect(noPpRes.statusCode).toBe(503);
    expect(noPpRes.json().error).toContain('PayPal');

    // 3. Con PayPal activado -> crea orden de $42 USD
    paypalEnabled = true;
    const checkoutRes = await app.inject({
      method: 'POST',
      url: '/api/payments/create-checkout',
      headers: { cookie },
      payload: { planCode: 'BASICO_TRIMESTRAL' },
    });
    expect(checkoutRes.statusCode).toBe(200);
    expect(checkoutRes.json().provider).toBe('PAYPAL');
    expect(checkoutRes.json().amountUsd).toBe(42);
    expect(checkoutRes.json().checkoutUrl).toContain('paypal.com');

    // 4. Retorno de PayPal -> captura orden, activa 90 días y envía WhatsApp
    const return1 = await app.inject({
      method: 'GET',
      url: '/api/payments/paypal/return?token=PP-ORDER-BASICO_TRIMESTRAL&plan=BASICO_TRIMESTRAL',
    });
    expect(return1.statusCode).toBe(302);
    expect(return1.headers.location).toContain('/app?payment=success');
    expect(activations).toBe(1);
    expect(waSent).toHaveLength(1);

    // 5. Reintento del mismo retorno -> idempotencia no vuelve a activar
    const return2 = await app.inject({
      method: 'GET',
      url: '/api/payments/paypal/return?token=PP-ORDER-BASICO_TRIMESTRAL&plan=BASICO_TRIMESTRAL',
    });
    expect(return2.statusCode).toBe(302);
    expect(activations).toBe(1);

    await app.close();
  });
});
