import path from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import { registerWebRoutes, type WebRegistrationPersistence } from '../src/web/registerRoute.js';
import type { WhatsAppTemplatePayload } from '../src/whatsapp/types.js';

describe('Plantillas de WhatsApp Meta (Bienvenida al registrarse)', () => {
  it('envía automáticamente la plantilla de bienvenida en VERDE/AMARILLO y NO la envía en ROJO', async () => {
    const app = Fastify();
    const sentTemplates: Array<{ to: string; template: WhatsAppTemplatePayload }> = [];

    const mockPersistence: WebRegistrationPersistence = {
      async registerLeadOrBlocked(input) {
        return {
          alreadyActiveSubscriber: false,
          effectiveStatus: input.status,
          effectiveTrafficLight: input.trafficLight,
        };
      },
    };

    registerWebRoutes(app, {
      webDir: path.resolve(process.cwd(), 'web'),
      persistence: mockPersistence,
      whatsappBotNumber: '51954750523',
      planBasicoPriceLabel: 'S/ 30 al mes (~$9 USD)',
      planFamiliarPriceLabel: 'Plan Familiar (hasta 3 números independientes)',
      whatsappProvider: {
        async sendTemplateMessage(to, template) {
          sentTemplates.push({ to, template });
        },
      },
      welcomeTemplateName: 'biovolt_bienvenida_registro',
      templateLanguageCode: 'es',
    });

    // 1. Registro en VERDE -> dispara plantilla con nombre y objetivo
    const greenRes = await app.inject({
      method: 'POST',
      url: '/api/register',
      payload: {
        fullName: 'Maycol',
        phoneNumber: '941523331',
        email: 'maycol@biovolt.pe',
        password: 'claveSegura2026',
        age: 32,
        sex: 'M',
        regionPeru: 'Costa',
        primaryGoal: 'Bajar de peso y reducir barriga para el verano',
        conditions: [],
        medications: [],
        acceptedConsent: true,
      },
    });

    expect(greenRes.statusCode).toBe(201);
    expect(greenRes.json().welcomeTemplateSent).toBe(true);
    expect(sentTemplates).toHaveLength(1);
    expect(sentTemplates[0]).toEqual({
      to: '51941523331',
      template: {
        templateName: 'biovolt_bienvenida_registro',
        languageCode: 'es',
        bodyParams: ['Maycol', 'Bajar de peso y reducir barriga para el verano'],
      },
    });

    // 2. Registro en ROJO -> NO debe enviar plantilla de bienvenida/embudo
    const redRes = await app.inject({
      method: 'POST',
      url: '/api/register',
      payload: {
        fullName: 'Paciente Trasplante',
        phoneNumber: '988111222',
        email: 'trasplante@biovolt.pe',
        password: 'claveSegura2026',
        age: 50,
        sex: 'F',
        regionPeru: 'Sierra',
        primaryGoal: 'Bajar de peso',
        conditions: ['trasplante_inmunosupresores'],
        medications: ['Tacrolimus'],
        acceptedConsent: true,
      },
    });

    expect(redRes.statusCode).toBe(201);
    expect(redRes.json().welcomeTemplateSent).toBe(false);
    expect(sentTemplates).toHaveLength(1);

    await app.close();
  });
});
