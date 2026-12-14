import path from 'node:path';
import Fastify from 'fastify';
import { describe, expect, it } from 'vitest';
import {
  evaluateWebTrafficLight,
  normalizeWhatsAppPhone,
  registerWebRoutes,
  type WebRegistrationPersistence,
} from '../src/web/registerRoute.js';

describe('Web Landing + Registro + Semáforo Clínico', () => {
  it('normaliza correctamente números de celular de Perú al formato Meta Cloud API', () => {
    expect(normalizeWhatsAppPhone('941 523 331')).toBe('51941523331');
    expect(normalizeWhatsAppPhone('+51 941-523-331')).toBe('51941523331');
    expect(normalizeWhatsAppPhone('51941523331')).toBe('51941523331');
    expect(normalizeWhatsAppPhone('12345')).toBeNull();
  });

  it('evalúa el Semáforo Web en VERDE, AMARILLO y ROJO según condiciones clínicas y edad', () => {
    const green = evaluateWebTrafficLight([], 34);
    expect(green.trafficLight).toBe('VERDE');
    expect(green.status).toBe('LEAD');
    expect(green.canProceedToWhatsApp).toBe(true);

    const yellow = evaluateWebTrafficLight(['gastritis', 'sin_vesicula'], 41);
    expect(yellow.trafficLight).toBe('AMARILLO');
    expect(yellow.status).toBe('LEAD');
    expect(yellow.canProceedToWhatsApp).toBe(true);

    const redTransplant = evaluateWebTrafficLight(['trasplante_inmunosupresores'], 45);
    expect(redTransplant.trafficLight).toBe('ROJO');
    expect(redTransplant.status).toBe('BLOQUEADO_ROJO');
    expect(redTransplant.canProceedToWhatsApp).toBe(false);

    const redInfant = evaluateWebTrafficLight([], 1);
    expect(redInfant.trafficLight).toBe('ROJO');
    expect(redInfant.canProceedToWhatsApp).toBe(false);
  });

  it('sirve /, /registro y procesa POST /api/register (incluso con rawBody parser activo)', async () => {
    const app = Fastify();

    // Replicar el mismo contentTypeParser que registra webhookHandler.ts
    app.addContentTypeParser(
      'application/json',
      { parseAs: 'buffer' },
      (_req, body: Buffer, done) => {
        const parsed = body.length > 0 ? JSON.parse(body.toString('utf-8')) : {};
        done(null, { parsed, rawBody: body });
      }
    );

    const savedRecords: Array<Record<string, unknown>> = [];
    const mockPersistence: WebRegistrationPersistence = {
      async registerLeadOrBlocked(input) {
        savedRecords.push(input);
        return {
          userId: `u-reg-${savedRecords.length}`,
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
      sessionSecret: 'test-session-secret-min-32-characters',
      isProduction: false,
    });

    // 1. Landing HTML
    const homeRes = await app.inject({ method: 'GET', url: '/' });
    expect(homeRes.statusCode).toBe(200);
    expect(homeRes.headers['content-type']).toContain('text/html');
    expect(homeRes.body).toContain('BioVolt');

    const regPageRes = await app.inject({ method: 'GET', url: '/registro' });
    expect(regPageRes.statusCode).toBe(200);

    const logoRes = await app.inject({ method: 'GET', url: '/assets/logo-biovolt.jpg' });
    expect(logoRes.statusCode).toBe(200);
    expect(logoRes.headers['content-type']).toContain('image/jpeg');

    // 2. Registro válido en VERDE
    const greenRes = await app.inject({
      method: 'POST',
      url: '/api/register',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        fullName: 'Maycol Test',
        phoneNumber: '941 523 331',
        email: 'maycol@example.com',
        password: 'miClaveSegura123',
        age: 32,
        sex: 'M',
        regionPeru: 'Costa',
        primaryGoal: 'Desinflamar y bajar grasa abdominal',
        conditions: [],
        medications: [],
        acceptedConsent: true,
      }),
    });

    expect(greenRes.statusCode).toBe(201);
    expect(String(greenRes.headers['set-cookie'])).toContain('bv_user_session=');
    const greenBody = greenRes.json();
    expect(greenBody.trafficLight).toBe('VERDE');
    expect(greenBody.normalizedPhone).toBe('51941523331');
    expect(greenBody.canProceedToWhatsApp).toBe(true);
    expect(greenBody.whatsappUrl).toContain('https://wa.me/51954750523');
    expect(savedRecords).toHaveLength(1);
    expect(String(savedRecords[0]?.passwordHash)).toMatch(/^scrypt\$/);

    // 3. Registro en ROJO (enfermedad renal) -> bloquea WhatsApp y sin enlace de venta
    const redRes = await app.inject({
      method: 'POST',
      url: '/api/register',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        fullName: 'Paciente Renal',
        phoneNumber: '+51 988 777 666',
        email: 'renal@example.com',
        password: 'miClaveSegura123',
        age: 58,
        sex: 'F',
        regionPeru: 'Sierra',
        primaryGoal: 'Recuperar energía estable durante el día',
        conditions: ['enfermedad_renal'],
        medications: ['Losartán'],
        acceptedConsent: true,
      }),
    });

    expect(redRes.statusCode).toBe(201);
    const redBody = redRes.json();
    expect(redBody.trafficLight).toBe('ROJO');
    expect(redBody.status).toBe('BLOQUEADO_ROJO');
    expect(redBody.canProceedToWhatsApp).toBe(false);
    expect(redBody.whatsappUrl).toBeNull();

    // 4. Sin consentimiento -> 400
    const noConsentRes = await app.inject({
      method: 'POST',
      url: '/api/register',
      headers: { 'content-type': 'application/json' },
      payload: JSON.stringify({
        fullName: 'Sin Consentimiento',
        phoneNumber: '941523331',
        email: 'noconsent@example.com',
        password: 'miClaveSegura123',
        age: 30,
        sex: 'M',
        regionPeru: 'Costa',
        primaryGoal: 'Dormir mejor',
        conditions: [],
        medications: [],
        acceptedConsent: false,
      }),
    });
    expect(noConsentRes.statusCode).toBe(400);

    await app.close();
  });
});
