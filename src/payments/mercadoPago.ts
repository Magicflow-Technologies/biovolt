import { createHmac, timingSafeEqual } from 'node:crypto';

export type PaymentPlanCode = 'BASICO_MENSUAL' | 'BASICO_TRIMESTRAL' | 'FAMILIAR_MENSUAL';

export interface PaymentPlanDefinition {
  code: PaymentPlanCode;
  title: string;
  subtitle: string;
  scopeLabel: string;
  amountPen: number;
  usdEquivalentLabel: string;
  perMonthLabel: string;
  savingsBadge: string | null;
  durationDays: number;
  dbPlanType: 'PLAN_BASICO' | 'PLAN_FAMILIAR';
  recommended: boolean;
}

export const PAYMENT_PLANS: Record<PaymentPlanCode, PaymentPlanDefinition> = {
  BASICO_MENSUAL: {
    code: 'BASICO_MENSUAL',
    title: 'Básico Mensual',
    subtitle: 'Tarifa promocional por temporada',
    scopeLabel: '1 número de WhatsApp',
    amountPen: 35,
    usdEquivalentLabel: '~$10 USD',
    perMonthLabel: 'S/ 35 / mes (antes S/ 40)',
    savingsBadge: '🔥 Oferta temporada · -13 %',
    durationDays: 30,
    dbPlanType: 'PLAN_BASICO',
    recommended: false,
  },
  BASICO_TRIMESTRAL: {
    code: 'BASICO_TRIMESTRAL',
    title: 'Básico Trimestral',
    subtitle: 'Ideal para consolidar Fase 1 y 2',
    scopeLabel: '1 número de WhatsApp',
    amountPen: 90,
    usdEquivalentLabel: '~$26 USD',
    perMonthLabel: 'S/ 30 / mes (pago único S/ 90 · antes S/ 120)',
    savingsBadge: '⭐ Recomendado · -25 % (Ahorra S/ 30)',
    durationDays: 90,
    dbPlanType: 'PLAN_BASICO',
    recommended: true,
  },
  FAMILIAR_MENSUAL: {
    code: 'FAMILIAR_MENSUAL',
    title: 'Familiar Mensual',
    subtitle: 'Acompaña a tu familia sin cruzar fichas',
    scopeLabel: 'Hasta 3 números independientes',
    amountPen: 69,
    usdEquivalentLabel: '~$19 USD',
    perMonthLabel: 'S/ 23 por persona / mes (antes S/ 80)',
    savingsBadge: '🔥 Oferta temporada · -14 %',
    durationDays: 30,
    dbPlanType: 'PLAN_FAMILIAR',
    recommended: false,
  },
};

export interface MercadoPagoPreferenceResult {
  preferenceId: string;
  initPoint: string;
  sandboxInitPoint: string;
  checkoutUrl: string;
  isSandbox: boolean;
}

export interface MercadoPagoPaymentDetails {
  mpPaymentId: string;
  status: string;
  transactionAmount: number;
  currencyId: string;
  externalReference: string | null;
  paymentMethodId: string | null;
  dateApproved: string | null;
}

export interface MercadoPagoGateway {
  isConfigured(): boolean;
  createCheckoutPreference(input: {
    userId: string;
    plan: PaymentPlanDefinition;
    payerEmail?: string | null;
    payerName?: string | null;
    appPublicUrl: string;
  }): Promise<MercadoPagoPreferenceResult>;
  getPaymentDetails(mpPaymentId: string): Promise<MercadoPagoPaymentDetails>;
}

/**
 * Verificación oficial de firma `x-signature` (HMAC-SHA256) de webhooks de Mercado Pago.
 */
export function verifyMercadoPagoWebhookSignature(input: {
  xSignatureHeader: string | string[] | undefined;
  xRequestIdHeader: string | string[] | undefined;
  dataId: string;
  webhookSecret: string;
}): boolean {
  if (!input.webhookSecret.trim()) {
    return true;
  }

  const sigHeader = Array.isArray(input.xSignatureHeader)
    ? input.xSignatureHeader[0]
    : input.xSignatureHeader;
  const reqIdHeader = Array.isArray(input.xRequestIdHeader)
    ? input.xRequestIdHeader[0]
    : input.xRequestIdHeader;

  if (!sigHeader) {
    return false;
  }

  let ts = '';
  let v1 = '';
  for (const part of sigHeader.split(',')) {
    const [rawKey, rawVal] = part.split('=');
    const key = rawKey?.trim();
    const val = rawVal?.trim();
    if (key === 'ts' && val) ts = val;
    if (key === 'v1' && val) v1 = val;
  }

  if (!ts || !v1) {
    return false;
  }

  const manifestParts: string[] = [];
  if (input.dataId) {
    manifestParts.push(`id:${input.dataId.toLowerCase()};`);
  }
  if (reqIdHeader) {
    manifestParts.push(`request-id:${reqIdHeader};`);
  }
  manifestParts.push(`ts:${ts};`);

  const manifest = manifestParts.join('');
  const expectedHex = createHmac('sha256', input.webhookSecret)
    .update(manifest)
    .digest('hex');

  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const providedBuf = Buffer.from(v1, 'hex');
  if (expectedBuf.length !== providedBuf.length) {
    return false;
  }
  return timingSafeEqual(expectedBuf, providedBuf);
}

export function parseExternalReference(
  externalReference: string | null
): { userId: string; planCode: PaymentPlanCode } | null {
  if (!externalReference) return null;
  const [userId, rawPlan] = externalReference.split(':');
  if (!userId || !rawPlan) return null;
  if (!(rawPlan in PAYMENT_PLANS)) return null;
  return { userId, planCode: rawPlan as PaymentPlanCode };
}

export class HttpMercadoPagoGateway implements MercadoPagoGateway {
  constructor(
    private readonly accessToken: string,
    private readonly forceSandbox = false
  ) {}

  isConfigured(): boolean {
    return this.accessToken.trim().length > 0;
  }

  async createCheckoutPreference(input: {
    userId: string;
    plan: PaymentPlanDefinition;
    payerEmail?: string | null;
    payerName?: string | null;
    appPublicUrl: string;
  }): Promise<MercadoPagoPreferenceResult> {
    if (!this.isConfigured()) {
      throw new Error('MP_ACCESS_TOKEN no está configurado en el servidor.');
    }

    const baseUrl = input.appPublicUrl.replace(/\/$/, '');
    // Los tokens de prueba nuevos de Mercado Pago también empiezan con APP_USR-,
    // por eso soportamos tanto MP_SANDBOX=true como el prefijo clásico TEST-.
    const isSandbox = this.forceSandbox || this.accessToken.startsWith('TEST-');

    const payerPayload: Record<string, string> = {};
    if (!isSandbox && input.payerEmail) {
      payerPayload.email = input.payerEmail;
    }
    if (input.payerName) {
      payerPayload.name = input.payerName;
    }

    const body = {
      items: [
        {
          id: input.plan.code,
          title: `BioVolt — ${input.plan.title} (${input.plan.scopeLabel})`,
          description: `Acompañamiento nutricional y hábitos por WhatsApp (${input.plan.durationDays} días).`,
          quantity: 1,
          currency_id: 'PEN',
          unit_price: input.plan.amountPen,
        },
      ],
      // En Sandbox omitimos payer.email para que Mercado Pago no precargue un correo real
      // ni bloquee la prueba con "No puedes pagar con este e-mail" / "Una de las partes es de prueba".
      ...(Object.keys(payerPayload).length > 0 ? { payer: payerPayload } : {}),
      external_reference: `${input.userId}:${input.plan.code}`,
      notification_url: `${baseUrl}/webhook/mercadopago`,
      back_urls: {
        success: `${baseUrl}/app?payment=success&plan=${input.plan.code}`,
        pending: `${baseUrl}/app?payment=pending&plan=${input.plan.code}`,
        failure: `${baseUrl}/app?payment=failure&plan=${input.plan.code}`,
      },
      auto_return: 'approved',
      statement_descriptor: 'BIOVOLT',
    };

    const res = await fetch('https://api.mercadopago.com/checkout/preferences', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error creando preferencia Mercado Pago (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      id?: string;
      init_point?: string;
      sandbox_init_point?: string;
    };

    if (!data.id || !data.init_point) {
      throw new Error('Mercado Pago no devolvió id/init_point de preferencia.');
    }

    const sandboxUrl = data.sandbox_init_point || data.init_point;
    // Mercado Pago Checkout Pro actual recomienda usar siempre `init_point` (incluso con
    // credenciales de prueba), ya que `sandbox_init_point` suele devolver "Oh, no, algo anduvo mal."
    return {
      preferenceId: data.id,
      initPoint: data.init_point,
      sandboxInitPoint: sandboxUrl,
      checkoutUrl: data.init_point,
      isSandbox,
    };
  }

  async getPaymentDetails(mpPaymentId: string): Promise<MercadoPagoPaymentDetails> {
    if (!this.isConfigured()) {
      throw new Error('MP_ACCESS_TOKEN no está configurado en el servidor.');
    }

    const res = await fetch(
      `https://api.mercadopago.com/v1/payments/${encodeURIComponent(mpPaymentId)}`,
      {
        headers: {
          Authorization: `Bearer ${this.accessToken}`,
        },
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error consultando pago ${mpPaymentId} en Mercado Pago (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      id?: number | string;
      status?: string;
      transaction_amount?: number;
      currency_id?: string;
      external_reference?: string | null;
      payment_method_id?: string | null;
      date_approved?: string | null;
    };

    return {
      mpPaymentId: String(data.id ?? mpPaymentId),
      status: String(data.status ?? 'unknown').toLowerCase(),
      transactionAmount: Number(data.transaction_amount ?? 0),
      currencyId: String(data.currency_id ?? 'PEN'),
      externalReference: data.external_reference ?? null,
      paymentMethodId: data.payment_method_id ?? null,
      dateApproved: data.date_approved ?? null,
    };
  }
}
