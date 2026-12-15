import { describe, expect, it } from 'vitest';
import {
  ProactiveFollowupService,
  sanitizeMetaTemplateParam,
  type ProactiveCandidateUser,
  type ProactiveLogEntry,
  type ProactiveStore,
} from '../src/agent/proactive/proactiveFollowupService.js';

function daysAgoIso(now: Date, days: number): string {
  return new Date(now.getTime() - days * 86_400_000).toISOString();
}

function createMemoryStore(users: ProactiveCandidateUser[]) {
  const sentMarks: Array<{ userId: string; sentAtIso: string }> = [];
  const savedMessages: Array<{ userId: string; content: string }> = [];
  const logs: ProactiveLogEntry[] = [];

  const store: ProactiveStore = {
    async listEligibleActiveUsers() {
      return users;
    },
    async getUserForProactive(userId) {
      return users.find((u) => u.id === userId) ?? null;
    },
    async markProactiveSent(userId, sentAtIso) {
      sentMarks.push({ userId, sentAtIso });
    },
    async saveAssistantProactiveMessage(userId, content) {
      savedMessages.push({ userId, content });
    },
    async recordProactiveLog(entry) {
      logs.push(entry);
    },
  };

  return { store, sentMarks, savedMessages, logs };
}

describe('Seguimiento proactivo y avisos generales (biovolt_aviso_general)', () => {
  it('sanitiza parámetros para cumplir reglas de Meta (sin saltos de línea ni espacios múltiples)', () => {
    const clean = sanitizeMetaTemplateParam('Hola\n\nesto tiene\ttabs     y muchos espacios', 80);
    expect(clean).toBe('Hola esto tiene tabs y muchos espacios');
    expect(clean).not.toMatch(/[\r\n\t]/);
    expect(clean).not.toMatch(/\s{2,}/);
  });

  it('respeta apagado por defecto, filtra inactivos >= 3 días, respeta cooldown 5d y excluye Semáforo ROJO', async () => {
    // 16:00 UTC = 11:00 AM hora Perú (dentro de ventana permitida 10:00-20:00)
    const now = new Date('2026-12-15T16:00:00.000Z');
    const futureExp = new Date(now.getTime() + 20 * 86_400_000).toISOString();

    const users: ProactiveCandidateUser[] = [
      {
        id: 'u-due',
        phoneNumber: '51911111111',
        fullName: 'Maycol Quicaño',
        status: 'ACTIVO_FASE_1',
        trafficLight: 'VERDE',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: futureExp,
        createdAt: daysAgoIso(now, 10),
        lastProactiveSentAt: null,
        lastUserMessageAt: daysAgoIso(now, 4),
        conversationSummary: 'Quedamos en armar tus opciones de almuerzo criollo y revisar el suero.',
        currentGoals: 'Bajar de peso',
      },
      {
        id: 'u-recent',
        phoneNumber: '51922222222',
        fullName: 'Julissa',
        status: 'ACTIVO_FASE_1',
        trafficLight: 'AMARILLO',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: futureExp,
        createdAt: daysAgoIso(now, 10),
        lastProactiveSentAt: null,
        lastUserMessageAt: daysAgoIso(now, 1), // habló ayer -> no enviar
        conversationSummary: null,
        currentGoals: 'Dormir mejor',
      },
      {
        id: 'u-cooldown',
        phoneNumber: '51933333333',
        fullName: 'Carlos',
        status: 'ACTIVO_FASE_1',
        trafficLight: 'VERDE',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: futureExp,
        createdAt: daysAgoIso(now, 15),
        lastProactiveSentAt: daysAgoIso(now, 2), // ya le escribimos hace 2d (< 5d cooldown)
        lastUserMessageAt: daysAgoIso(now, 6),
        conversationSummary: null,
        currentGoals: null,
      },
      {
        id: 'u-rojo',
        phoneNumber: '51944444444',
        fullName: 'Bloqueado',
        status: 'ACTIVO_FASE_1',
        trafficLight: 'ROJO', // nunca enviar a ROJO
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: futureExp,
        createdAt: daysAgoIso(now, 15),
        lastProactiveSentAt: null,
        lastUserMessageAt: daysAgoIso(now, 6),
        conversationSummary: null,
        currentGoals: null,
      },
    ];

    const sentTemplates: Array<{ to: string; template: string; lang: string; params: string[] }> = [];
    const provider = {
      async sendTextMessage() {
        // noop
      },
      async sendTemplateMessage(
        to: string,
        payload: { templateName: string; languageCode: string; bodyParams: string[] }
      ) {
        sentTemplates.push({
          to,
          template: payload.templateName,
          lang: payload.languageCode,
          params: payload.bodyParams,
        });
      },
    };

    // 1. Apagado por defecto -> no envía nada
    const memOff = createMemoryStore(users);
    const serviceOff = new ProactiveFollowupService(memOff.store, provider, {
      enabled: false,
      templateName: 'biovolt_aviso_general',
      templateLanguageCode: 'es_PE',
      inactiveDays: 3,
      cooldownDays: 5,
      sendHourPeru: 10,
      checkIntervalMinutes: 60,
    });
    const skipped = await serviceOff.runInactivityCycle({ now });
    expect(skipped.skippedReason).toBe('PROACTIVE_FOLLOWUP_ENABLED=false');
    expect(sentTemplates).toHaveLength(0);

    // 2. Simulación (dryRun) -> encuentra solo a u-due sin enviar WhatsApp
    const dryRes = await serviceOff.runInactivityCycle({ now, dryRun: true });
    expect(dryRes.candidatesFound).toBe(1);
    expect(dryRes.candidates[0]?.userId).toBe('u-due');
    expect(dryRes.candidates[0]?.messagePreview).toContain('almuerzo criollo');
    expect(sentTemplates).toHaveLength(0);

    // 3. Activo -> envía plantilla solo a u-due y guarda historial + log
    const memOn = createMemoryStore(users);
    const serviceOn = new ProactiveFollowupService(memOn.store, provider, {
      enabled: true,
      templateName: 'biovolt_aviso_general',
      templateLanguageCode: 'es_PE',
      inactiveDays: 3,
      cooldownDays: 5,
      sendHourPeru: 10,
      checkIntervalMinutes: 60,
    });
    const runRes = await serviceOn.runInactivityCycle({ now });
    expect(runRes.sentCount).toBe(1);
    expect(runRes.failedCount).toBe(0);
    expect(sentTemplates).toHaveLength(1);
    expect(sentTemplates[0]?.to).toBe('51911111111');
    expect(sentTemplates[0]?.template).toBe('biovolt_aviso_general');
    expect(sentTemplates[0]?.lang).toBe('es_PE');
    expect(sentTemplates[0]?.params[0]).toBe('Maycol');
    expect(sentTemplates[0]?.params[1]).toContain('almuerzo criollo');
    expect(memOn.savedMessages).toHaveLength(1);
    expect(memOn.logs[0]?.triggerType).toBe('INACTIVITY_3D');
    expect(memOn.logs[0]?.status).toBe('SENT');
  });

  it('permite enviar novedades desde /admin (individual o masivo sin ROJO) y exige plantilla configurada', async () => {
    const now = new Date();
    const futureExp = new Date(now.getTime() + 20 * 86_400_000).toISOString();
    const users: ProactiveCandidateUser[] = [
      {
        id: 'u-1',
        phoneNumber: '51941523331',
        fullName: 'Maycol Quicaño',
        status: 'ACTIVO_FASE_1',
        trafficLight: 'VERDE',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: futureExp,
        createdAt: now.toISOString(),
        lastProactiveSentAt: null,
        lastUserMessageAt: now.toISOString(),
        conversationSummary: null,
        currentGoals: null,
      },
      {
        id: 'u-2',
        phoneNumber: '51942900456',
        fullName: 'Vánedy Coral',
        status: 'ONBOARDING',
        trafficLight: 'ROJO',
        subscriptionStatus: 'ACTIVE',
        subscriptionExpiresAt: futureExp,
        createdAt: now.toISOString(),
        lastProactiveSentAt: null,
        lastUserMessageAt: now.toISOString(),
        conversationSummary: null,
        currentGoals: null,
      },
    ];

    const sent: Array<{ to: string; params: string[] }> = [];
    const provider = {
      async sendTextMessage() {
        // noop
      },
      async sendTemplateMessage(
        to: string,
        payload: { templateName: string; languageCode: string; bodyParams: string[] }
      ) {
        sent.push({ to, params: payload.bodyParams });
      },
    };

    // Sin plantilla configurada -> rechaza con mensaje claro
    const memNoTpl = createMemoryStore(users);
    const serviceNoTpl = new ProactiveFollowupService(memNoTpl.store, provider, {
      enabled: false,
      templateName: '',
      templateLanguageCode: 'es_PE',
      inactiveDays: 3,
      cooldownDays: 5,
      sendHourPeru: 10,
      checkIntervalMinutes: 60,
    });
    await expect(
      serviceNoTpl.sendAdminNotice({
        target: 'ALL_ACTIVE',
        message: 'Ya activamos notas de voz en WhatsApp.',
      })
    ).rejects.toThrow(/META_WA_TEMPLATE_GENERAL/);

    // Con plantilla configurada -> envío masivo solo llega a u-1 (excluye ROJO u-2)
    const memOk = createMemoryStore(users);
    const serviceOk = new ProactiveFollowupService(memOk.store, provider, {
      enabled: false,
      templateName: 'biovolt_aviso_general',
      templateLanguageCode: 'es_PE',
      inactiveDays: 3,
      cooldownDays: 5,
      sendHourPeru: 10,
      checkIntervalMinutes: 60,
    });
    const res = await serviceOk.sendAdminNotice({
      target: 'ALL_ACTIVE',
      message: 'Ya activamos\nnotas de voz en WhatsApp.',
    });
    expect(res.targetCount).toBe(1);
    expect(res.sentCount).toBe(1);
    expect(sent[0]?.to).toBe('51941523331');
    expect(sent[0]?.params[1]).toBe('Ya activamos notas de voz en WhatsApp.');
  });
});
