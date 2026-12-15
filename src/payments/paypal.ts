import type { PaymentPlanCode } from './mercadoPago.js';

export interface PayPalOrderResult {
  orderId: string;
  approveUrl: string;
  isSandbox: boolean;
}

export interface PayPalCaptureDetails {
  orderId: string;
  captureId: string;
  status: string;
  amountUsd: number;
  currencyCode: string;
  customId: string | null;
  payerEmail: string | null;
  approvedAt: string | null;
}

export interface PayPalGateway {
  isConfigured(): boolean;
  createOrder(input: {
    userId: string;
    planCode: PaymentPlanCode;
    title: string;
    description: string;
    amountUsd: number;
    appPublicUrl: string;
  }): Promise<PayPalOrderResult>;
  captureOrder(orderId: string): Promise<PayPalCaptureDetails>;
}

/**
 * Integración nativa con PayPal Orders API v2 (sin dependencias externas)
 * para cobros internacionales en USD ($15 / $42 / $30) a clientes de EE. UU., Canadá y Europa.
 */
export class HttpPayPalGateway implements PayPalGateway {
  constructor(
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly sandbox = true
  ) {}

  isConfigured(): boolean {
    return this.clientId.trim().length > 0 && this.clientSecret.trim().length > 0;
  }

  private get baseUrl(): string {
    return this.sandbox ? 'https://api-m.sandbox.paypal.com' : 'https://api-m.paypal.com';
  }

  private async getAccessToken(): Promise<string> {
    if (!this.isConfigured()) {
      throw new Error('PAYPAL_CLIENT_ID y PAYPAL_CLIENT_SECRET no están configurados.');
    }

    const auth = Buffer.from(`${this.clientId}:${this.clientSecret}`).toString('base64');
    const res = await fetch(`${this.baseUrl}/v1/oauth2/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error autenticando con PayPal (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as { access_token?: string };
    if (!data.access_token) {
      throw new Error('PayPal no devolvió access_token.');
    }
    return data.access_token;
  }

  async createOrder(input: {
    userId: string;
    planCode: PaymentPlanCode;
    title: string;
    description: string;
    amountUsd: number;
    appPublicUrl: string;
  }): Promise<PayPalOrderResult> {
    const token = await this.getAccessToken();
    const publicBase = input.appPublicUrl.replace(/\/$/, '');

    const res = await fetch(`${this.baseUrl}/v2/checkout/orders`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        intent: 'CAPTURE',
        purchase_units: [
          {
            reference_id: input.planCode,
            custom_id: `${input.userId}:${input.planCode}`,
            description: `${input.title} — ${input.description}`.slice(0, 127),
            amount: {
              currency_code: 'USD',
              value: input.amountUsd.toFixed(2),
            },
          },
        ],
        application_context: {
          brand_name: 'BioVolt',
          landing_page: 'LOGIN',
          user_action: 'PAY_NOW',
          return_url: `${publicBase}/api/payments/paypal/return?plan=${encodeURIComponent(input.planCode)}`,
          cancel_url: `${publicBase}/app?payment=failure&plan=${encodeURIComponent(input.planCode)}#pagos`,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error creando orden PayPal (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      id?: string;
      links?: Array<{ rel?: string; href?: string }>;
    };
    const approveLink = data.links?.find((l) => l.rel === 'approve')?.href;
    if (!data.id || !approveLink) {
      throw new Error('PayPal no devolvió id/approveUrl para la orden.');
    }

    return {
      orderId: data.id,
      approveUrl: approveLink,
      isSandbox: this.sandbox,
    };
  }

  async captureOrder(orderId: string): Promise<PayPalCaptureDetails> {
    const token = await this.getAccessToken();
    const res = await fetch(
      `${this.baseUrl}/v2/checkout/orders/${encodeURIComponent(orderId)}/capture`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
      }
    );

    if (!res.ok) {
      const errText = await res.text();
      throw new Error(`Error capturando orden PayPal ${orderId} (${res.status}): ${errText}`);
    }

    const data = (await res.json()) as {
      id?: string;
      status?: string;
      payer?: { email_address?: string };
      purchase_units?: Array<{
        payments?: {
          captures?: Array<{
            id?: string;
            status?: string;
            custom_id?: string;
            create_time?: string;
            amount?: { value?: string; currency_code?: string };
          }>;
        };
      }>;
    };

    const capture = data.purchase_units?.[0]?.payments?.captures?.[0];
    return {
      orderId: String(data.id ?? orderId),
      captureId: String(capture?.id ?? data.id ?? orderId),
      status: String(capture?.status ?? data.status ?? 'UNKNOWN').toUpperCase(),
      amountUsd: Number(capture?.amount?.value ?? 0),
      currencyCode: String(capture?.amount?.currency_code ?? 'USD'),
      customId: capture?.custom_id ?? null,
      payerEmail: data.payer?.email_address ?? null,
      approvedAt: capture?.create_time ?? new Date().toISOString(),
    };
  }
}
