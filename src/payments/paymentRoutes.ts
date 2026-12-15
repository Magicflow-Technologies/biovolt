import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { AppSupabaseClient } from '../db/supabaseClient.js';
import type { UserRecord, UserStatus } from '../db/types.js';
import type { FamilyPlanService } from '../family/familyPlanService.js';
import type { WhatsAppProvider } from '../whatsapp/types.js';
import {
  extractJsonBody,
  getCookieFromRequest,
  setSessionCookie,
  signSessionToken,
  USER_SESSION_COOKIE,
  verifySessionToken,
} from '../web/sessionAuth.js';
import {
  parseExternalReference,
  PAYMENT_PLANS,
  verifyMercadoPagoWebhookSignature,
  type MercadoPagoGateway,
  type PaymentPlanCode,
} from './mercadoPago.js';

const createCheckoutSchema = z.object({
  planCode: z.enum(['BASICO_MENSUAL', 'BASICO_TRIMESTRAL', 'FAMILIAR_MENSUAL']),
});

export interface PaymentStore {
  findUserById(userId: string): Promise<UserRecord | null>;
  recordPendingPreference(input: {
    userId: string;
    planCode: PaymentPlanCode;
    amountPen: number;
    durationDays: number;
    mpPreferenceId: string;
  }): Promise<void>;
  hasApprovedPayment(mpPaymentId: string): Promise<boolean>;
  upsertPaymentStatus(input: {
    userId: string;
    planCode: PaymentPlanCode;
    amountPen: number;
    durationDays: number;
    mpPaymentId: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'IN_PROCESS' | 'REFUNDED' | 'CHARGED_BACK';
    paymentMethod: string | null;
    approvedAt: string | null;
    rawMetadata: Record<string, unknown>;
  }): Promise<void>;
  activateUserSubscription(input: {
    userId: string;
    dbPlanType: 'PLAN_BASICO' | 'PLAN_FAMILIAR';
    durationDays: number;
  }): Promise<UserRecord>;
}

export class SupabasePaymentStore implements PaymentStore {
  constructor(private readonly supabase: AppSupabaseClient) {}

  async findUserById(userId: string): Promise<UserRecord | null> {
    const { data, error } = await this.supabase
      .from('users')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return data as UserRecord | null;
  }

  async recordPendingPreference(input: {
    userId: string;
    planCode: PaymentPlanCode;
    amountPen: number;
    durationDays: number;
    mpPreferenceId: string;
  }): Promise<void> {
    const { error } = await this.supabase.from('payments').insert({
      user_id: input.userId,
      plan_code: input.planCode,
      amount_pen: input.amountPen,
      duration_days: input.durationDays,
      mp_preference_id: input.mpPreferenceId,
      status: 'PENDING',
    });
    if (error) {
      throw new Error(`Error registrando preferencia de pago: ${error.message}`);
    }
  }

  async hasApprovedPayment(mpPaymentId: string): Promise<boolean> {
    const { data, error } = await this.supabase
      .from('payments')
      .select('id, status')
      .eq('mp_payment_id', mpPaymentId)
      .maybeSingle();
    if (error) throw new Error(error.message);
    return Boolean(data && data.status === 'APPROVED');
  }

  async upsertPaymentStatus(input: {
    userId: string;
    planCode: PaymentPlanCode;
    amountPen: number;
    durationDays: number;
    mpPaymentId: string;
    status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'IN_PROCESS' | 'REFUNDED' | 'CHARGED_BACK';
    paymentMethod: string | null;
    approvedAt: string | null;
    rawMetadata: Record<string, unknown>;
  }): Promise<void> {
    const { error } = await this.supabase.from('payments').upsert(
      {
        user_id: input.userId,
        plan_code: input.planCode,
        amount_pen: input.amountPen,
        duration_days: input.durationDays,
        mp_payment_id: input.mpPaymentId,
        status: input.status,
        payment_method: input.paymentMethod,
        approved_at: input.approvedAt,
        raw_metadata: input.rawMetadata,
      },
      { onConflict: 'mp_payment_id' }
    );
    if (error) {
      throw new Error(`Error actualizando estado de pago MP: ${error.message}`);
    }
  }

  async activateUserSubscription(input: {
    userId: string;
    dbPlanType: 'PLAN_BASICO' | 'PLAN_FAMILIAR';
    durationDays: number;
  }): Promise<UserRecord> {
    const existing = await this.findUserById(input.userId);
    if (!existing) {
      throw new Error(`Usuario ${input.userId} no encontrado al activar suscripción.`);
    }

    const nowMs = Date.now();
    const currentExpMs = existing.subscription_expires_at
      ? new Date(existing.subscription_expires_at).getTime()
      : 0;
    const baseMs = currentExpMs > nowMs ? currentExpMs : nowMs;
    const newExpiresAt = new Date(baseMs + input.durationDays * 86_400_000).toISOString();
    const nextQuotaReset = new Date(nowMs + 30 * 86_400_000).toISOString();
    const nextEvalAt =
      existing.next_evaluation_at ?? new Date(nowMs + 120 * 86_400_000).toISOString();

    const nextStatus: UserStatus = ['ACTIVO_FASE_1', 'ACTIVO_FASE_2', 'ACTIVO_FASE_3'].includes(
      existing.status
    )
      ? existing.status
      : 'ONBOARDING';

    const { data, error } = await this.supabase
      .from('users')
      .update({
        status: nextStatus,
        plan_type: input.dbPlanType,
        subscription_status: 'ACTIVE',
        subscription_expires_at: newExpiresAt,
        phase_started_at: existing.phase_started_at ?? new Date(nowMs).toISOString(),
        next_evaluation_at: nextEvalAt,
        monthly_message_count: 0,
        quota_reset_at: nextQuotaReset,
      })
      .eq('id', existing.id)
      .select('*')
      .single();

    if (error) {
      throw new Error(`Error activando suscripción del usuario: ${error.message}`);
    }
    return data as UserRecord;
  }
}

export interface PaymentRoutesOptions {
  gateway: MercadoPagoGateway;
  store: PaymentStore;
  whatsappProvider: Pick<WhatsAppProvider, 'sendTextMessage'>;
  sessionSecret: string;
  isProduction?: boolean;
  appPublicUrl: string;
  webhookSecret: string;
  familyService?: FamilyPlanService;
}

function mapMpStatus(
  rawStatus: string
): 'PENDING' | 'APPROVED' | 'REJECTED' | 'IN_PROCESS' | 'REFUNDED' | 'CHARGED_BACK' {
  switch (rawStatus.toLowerCase()) {
    case 'approved':
      return 'APPROVED';
    case 'rejected':
    case 'cancelled':
      return 'REJECTED';
    case 'in_process':
    case 'in_mediation':
      return 'IN_PROCESS';
    case 'refunded':
      return 'REFUNDED';
    case 'charged_back':
      return 'CHARGED_BACK';
    default:
      return 'PENDING';
  }
}

export function registerPaymentRoutes(app: FastifyInstance, options: PaymentRoutesOptions): void {
  // Enlace mágico directo desde WhatsApp (/pagar?t=<token_firmado>):
  // autentica al usuario automáticamente y lo lleva directo a elegir plan y pagar sin pedir login.
  app.get('/pagar', async (req: FastifyRequest, reply: FastifyReply) => {
    const query = req.query as Record<string, string | undefined>;
    const token = query.t;
    const session = verifySessionToken(token, options.sessionSecret, 'user');
    if (!session) {
      return reply.redirect('/app');
    }

    const maxAgeSeconds = 7 * 24 * 60 * 60;
    const freshCookieToken = signSessionToken(
      {
        role: 'user',
        sub: session.sub,
        exp: Date.now() + maxAgeSeconds * 1000,
      },
      options.sessionSecret
    );

    setSessionCookie(
      reply,
      USER_SESSION_COOKIE,
      freshCookieToken,
      maxAgeSeconds,
      Boolean(options.isProduction)
    );
    return reply.redirect('/app#pagos');
  });

  // Catálogo público de planes para landing y /app
  app.get('/api/payments/plans', async () => ({
    configured: options.gateway.isConfigured(),
    plans: Object.values(PAYMENT_PLANS),
  }));

  // Crear preferencia de pago Checkout Pro para usuario autenticado en /app
  app.post('/api/payments/create-checkout', async (req: FastifyRequest, reply: FastifyReply) => {
    const cookieVal = getCookieFromRequest(req, USER_SESSION_COOKIE);
    const session = verifySessionToken(cookieVal, options.sessionSecret, 'user');
    if (!session) {
      return reply.code(401).send({
        error: 'Inicia sesión en tu perfil (/app) para generar tu enlace de pago.',
      });
    }

    if (!options.gateway.isConfigured()) {
      return reply.code(503).send({
        error: 'La pasarela de pagos Mercado Pago aún no está activada en el servidor.',
      });
    }

    const parsed = createCheckoutSchema.safeParse(extractJsonBody(req));
    if (!parsed.success) {
      return reply.code(400).send({ error: 'Plan seleccionado inválido.' });
    }

    const user = await options.store.findUserById(session.sub);
    if (!user) {
      return reply.code(404).send({ error: 'Usuario no encontrado.' });
    }

    // Candado clínico: jamás cobrar ni activar a usuarios en Semáforo ROJO
    if (user.traffic_light === 'ROJO' || user.status === 'BLOQUEADO_ROJO') {
      return reply.code(403).send({
        error:
          'Por tu seguridad (Semáforo Rojo), no podemos activar la suscripción automatizada sin visto bueno médico previo.',
      });
    }

    const plan = PAYMENT_PLANS[parsed.data.planCode];

    try {
      const pref = await options.gateway.createCheckoutPreference({
        userId: user.id,
        plan,
        payerEmail: user.email,
        payerName: user.full_name,
        appPublicUrl: options.appPublicUrl,
      });

      await options.store.recordPendingPreference({
        userId: user.id,
        planCode: plan.code,
        amountPen: plan.amountPen,
        durationDays: plan.durationDays,
        mpPreferenceId: pref.preferenceId,
      });

      return reply.code(200).send({
        checkoutUrl: pref.checkoutUrl,
        preferenceId: pref.preferenceId,
        isSandbox: pref.isSandbox,
        plan,
      });
    } catch (err) {
      req.log.error({ err, userId: user.id, planCode: plan.code }, 'Error creando checkout MP');
      return reply.code(500).send({
        error: 'No pudimos generar el enlace de pago en este momento. Intenta en unos segundos.',
      });
    }
  });

  // Webhook oficial de Mercado Pago (Pagos)
  app.post('/webhook/mercadopago', async (req: FastifyRequest, reply: FastifyReply) => {
    const query = req.query as Record<string, string | undefined>;
    const body = (extractJsonBody(req) ?? {}) as {
      type?: string;
      topic?: string;
      action?: string;
      data?: { id?: string | number };
      resource?: string;
    };

    const eventType = body.type ?? body.topic ?? query.topic ?? query.type ?? '';
    const rawDataId = String(body.data?.id ?? query['data.id'] ?? query.id ?? '').trim();

    if (options.webhookSecret) {
      const validSig = verifyMercadoPagoWebhookSignature({
        xSignatureHeader: req.headers['x-signature'],
        xRequestIdHeader: req.headers['x-request-id'],
        dataId: rawDataId,
        webhookSecret: options.webhookSecret,
      });
      if (!validSig) {
        req.log.warn({ dataId: rawDataId }, 'Firma x-signature inválida en webhook Mercado Pago');
        return reply.code(401).send({ error: 'Invalid Mercado Pago signature' });
      }
    }

    // Solo procesar notificaciones de tipo payment
    if (!rawDataId || (eventType && eventType !== 'payment')) {
      return reply.code(200).send({ status: 'ignored', eventType });
    }

    if (!options.gateway.isConfigured()) {
      return reply.code(200).send({ status: 'gateway_not_configured' });
    }

    try {
      const payment = await options.gateway.getPaymentDetails(rawDataId);
      const parsedRef = parseExternalReference(payment.externalReference);
      if (!parsedRef) {
        req.log.warn(
          { mpPaymentId: payment.mpPaymentId, ref: payment.externalReference },
          'Pago Mercado Pago sin external_reference BioVolt válido'
        );
        return reply.code(200).send({ status: 'unmatched_reference' });
      }

      const plan = PAYMENT_PLANS[parsedRef.planCode];
      const mappedStatus = mapMpStatus(payment.status);

      // Idempotencia: si ya fue aprobado antes, no volver a sumar días
      if (mappedStatus === 'APPROVED') {
        const alreadyApproved = await options.store.hasApprovedPayment(payment.mpPaymentId);
        if (alreadyApproved) {
          return reply.code(200).send({ status: 'already_processed' });
        }
      }

      await options.store.upsertPaymentStatus({
        userId: parsedRef.userId,
        planCode: plan.code,
        amountPen: payment.transactionAmount || plan.amountPen,
        durationDays: plan.durationDays,
        mpPaymentId: payment.mpPaymentId,
        status: mappedStatus,
        paymentMethod: payment.paymentMethodId,
        approvedAt: payment.dateApproved,
        rawMetadata: {
          currency: payment.currencyId,
          rawStatus: payment.status,
        },
      });

      if (mappedStatus === 'APPROVED' && payment.transactionAmount >= plan.amountPen) {
        const activatedUser = await options.store.activateUserSubscription({
          userId: parsedRef.userId,
          dbPlanType: plan.dbPlanType,
          durationDays: plan.durationDays,
        });

        // Si contrató o renovó Plan Familiar, crear/renovar el grupo completo (3 cupos en cascada)
        if (plan.dbPlanType === 'PLAN_FAMILIAR' && options.familyService) {
          try {
            await options.familyService.activateOrRenewFamilyGroupForOwner({
              ownerUserId: activatedUser.id,
              durationDays: plan.durationDays,
            });
          } catch (famErr) {
            req.log.error(
              { err: famErr, userId: activatedUser.id },
              'Pago Plan Familiar aprobado pero falló sincronización de family_groups'
            );
          }
        }

        // Notificar activación por WhatsApp (si falla por ventana 24h no rompe el webhook)
        try {
          const extraFamilyHint =
            plan.dbPlanType === 'PLAN_FAMILIAR'
              ? `\n\n👨‍👩‍👦 Como titular del *Plan Familiar*, ya puedes agregar o gestionar tus 2 acompañantes desde tu portal web (${options.appPublicUrl.replace(/\/$/, '')}/app#pagos).`
              : '';
          await options.whatsappProvider.sendTextMessage(
            activatedUser.phone_number,
            `¡Pago confirmado, ${activatedUser.full_name ?? ''}! 🎉\n\nTu *${plan.title}* (${plan.durationDays} días) en *BioVolt* ya está activo.${extraFamilyHint}\n\nEscríbeme *"Listo para empezar"* por aquí cuando quieras iniciar o continuar tu plan personalizado.`
          );
        } catch (waErr) {
          req.log.error(
            { err: waErr, userId: activatedUser.id },
            'Pago activado pero no se pudo enviar confirmación WhatsApp'
          );
        }

        return reply.code(200).send({ status: 'activated', userId: activatedUser.id });
      }

      return reply.code(200).send({ status: mappedStatus.toLowerCase() });
    } catch (err) {
      req.log.error({ err, rawDataId }, 'Error procesando webhook de Mercado Pago');
      return reply.code(500).send({ error: 'Webhook processing error' });
    }
  });
}
