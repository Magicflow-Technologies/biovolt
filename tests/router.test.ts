import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SkillLoader } from '../src/agent/loader/skillLoader.js';
import { buildContextCachedMessages } from '../src/agent/promptBuilder/contextCacheBuilder.js';
import { evaluateClinicalGuardrails } from '../src/agent/guardrails/clinicalGuardrails.js';
import {
  enforceLayerLimits,
  SkillRouter,
  type JsonClassifierClient,
} from '../src/agent/router/semanticRouter.js';
import type { BiologicalProfileRecord, UserRecord } from '../src/db/types.js';

function makeUser(overrides: Partial<UserRecord> = {}): UserRecord {
  const now = new Date().toISOString();
  return {
    id: 'user-1',
    phone_number: '51999999999',
    full_name: 'Carlos',
    status: 'ACTIVO_FASE_1',
    traffic_light: 'VERDE',
    phase_started_at: now,
    next_evaluation_at: null,
    baseline_locked: true,
    lead_message_count: 0,
    plan_type: 'PLAN_BASICO',
    subscription_status: 'ACTIVE',
    subscription_expires_at: null,
    monthly_message_count: 1,
    quota_reset_at: now,
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

function makeProfile(overrides: Partial<BiologicalProfileRecord> = {}): BiologicalProfileRecord {
  const now = new Date().toISOString();
  return {
    id: 'prof-1',
    user_id: 'user-1',
    age: 38,
    sex: 'M',
    region_peru: 'Costa',
    baseline_conditions: [],
    medications: [],
    dietary_preferences: {},
    current_goals: 'Mejorar energía',
    pending_profile_confirmations: [],
    created_at: now,
    updated_at: now,
    ...overrides,
  };
}

describe('SkillLoader + Router de 3 Capas + Context Caching', () => {
  it('carga los 13 archivos Markdown reales completos desde agent/ sin RAG vectorial', async () => {
    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    const loaded = await loader.loadAll();

    expect(loaded.instructions.length).toBeGreaterThan(1000);
    expect(loaded.skills.size).toBe(12);
    expect(loader.getSkill('10-profundizacion-fisiologica')).toContain('SKILL 10');
    expect(loader.getSkill('11-sueno-ritmos-e-insomnio')).toContain('SKILL 11');
  });

  it('Prioridad 2: usuario LEAD carga exclusivamente 00-embudo-cierre sin llamar al LLM', async () => {
    let classifierCalled = false;
    const mockClassifier: JsonClassifierClient = {
      async classifyJson() {
        classifierCalled = true;
        return '{}';
      },
    };
    const router = new SkillRouter(mockClassifier);

    const decision = await router.route({
      user: makeUser({ status: 'LEAD', baseline_locked: false }),
      profile: makeProfile(),
      messageText: 'Hola, cuánto cuesta el plan y qué incluye?',
      hasClinicalMedia: false,
    });

    expect(classifierCalled).toBe(false);
    expect(decision.override_applied).toBe(true);
    expect(decision.primary_skills).toEqual(['00-embudo-cierre']);
    expect(decision.secondary_skills).toEqual([]);
  });

  it('Prioridad 2: usuario ONBOARDING carga exclusivamente 01-linea-base', async () => {
    const mockClassifier: JsonClassifierClient = {
      async classifyJson() {
        throw new Error('No debe invocarse en ONBOARDING');
      },
    };
    const router = new SkillRouter(mockClassifier);

    const decision = await router.route({
      user: makeUser({ status: 'ONBOARDING', baseline_locked: false }),
      profile: makeProfile(),
      messageText: 'Tengo 42 años, vivo en Arequipa y no tomo medicación',
      hasClinicalMedia: false,
    });

    expect(decision.primary_skills).toEqual(['01-linea-base']);
    expect(decision.secondary_skills).toEqual([]);
  });

  it('Prioridad 1: multimedia clínica o emergencia médica fuerza 08-escalamiento-y-examenes', async () => {
    const mockClassifier: JsonClassifierClient = {
      async classifyJson() {
        throw new Error('No debe invocarse en override de seguridad');
      },
    };
    const router = new SkillRouter(mockClassifier);

    const labDecision = await router.route({
      user: makeUser(),
      profile: makeProfile(),
      messageText: 'Aquí te mando la foto de mis análisis de sangre',
      hasClinicalMedia: true,
    });
    expect(labDecision.primary_skills).toContain('08-escalamiento-y-examenes');

    const emergencyDecision = await router.route({
      user: makeUser(),
      profile: makeProfile(),
      messageText: 'Me empezó un dolor de pecho muy fuerte y no puedo respirar bien',
      hasClinicalMedia: false,
    });
    expect(emergencyDecision.urgency).toBe('RED_FLAG');
    expect(emergencyDecision.primary_skills).toContain('08-escalamiento-y-examenes');
  });

  it('Prioridad 3: respeta tope máximo de 2 primarios + 1 secundario y compatibilidad Capa 1 → Capa 2', async () => {
    const mockClassifier: JsonClassifierClient = {
      async classifyJson() {
        return JSON.stringify({
          primary_skills: [
            '04-descanso-hepatico-ventanas',
            '05-condiciones-especificas',
            '02-equilibrio-hidroelectrolitico',
          ],
          secondary_skills: ['11-sueno-ritmos-e-insomnio', '10-profundizacion-fisiologica'],
          needs_profile_update: false,
          urgency: 'LOW',
          detected_new_conditions: [],
        });
      },
    };

    const router = new SkillRouter(mockClassifier);
    const decision = await router.route({
      user: makeUser({ status: 'ACTIVO_FASE_2' }),
      profile: makeProfile(),
      messageText: 'Ya ceno a las 6pm pero sigo con rumiación nocturna e insomnio',
      hasClinicalMedia: false,
    });

    expect(decision.primary_skills).toHaveLength(2);
    expect(decision.secondary_skills).toEqual(['11-sueno-ritmos-e-insomnio']);

    // Bloquea Capa 2 incompatible (ej. 11-sueno no es invocable desde 02-suero únicamente)
    const incompatible = enforceLayerLimits(
      ['02-equilibrio-hidroelectrolitico'],
      ['11-sueno-ritmos-e-insomnio'],
      'ACTIVO_FASE_1'
    );
    expect(incompatible.secondary).toEqual([]);
  });

  it('Context Caching: coloca contenido estático (Capa 0+1+2) antes del bloque dinámico y del historial', async () => {
    const loader = new SkillLoader(path.resolve(process.cwd(), 'agent'));
    await loader.loadAll();

    const user = makeUser();
    const profile = makeProfile({ baseline_conditions: ['gastritis'] });
    const guardrails = evaluateClinicalGuardrails(user, profile, []);

    const built = buildContextCachedMessages({
      skillLoader: loader,
      primarySkills: ['04-descanso-hepatico-ventanas', '02-equilibrio-hidroelectrolitico'],
      secondarySkills: ['11-sueno-ritmos-e-insomnio'],
      user,
      profile,
      labFlags: [],
      guardrails,
      recentMessages: [],
      currentUserMessage: '¿Puedo cenar temprano y cómo manejo el insomnio?',
    });

    expect(built.messages[0]?.role).toBe('system');
    expect(built.messages[0]?.content).toContain('CAPA 0: INSTRUCCIONES MAESTRAS');
    expect(built.messages[0]?.content).toContain('02-equilibrio-hidroelectrolitico.md');
    expect(built.messages[0]?.content).toContain('04-descanso-hepatico-ventanas.md');
    expect(built.messages[0]?.content).toContain('11-sueno-ritmos-e-insomnio.md');
    // Orden determinista para maximizar cache hits
    expect(built.orderedPrimarySkills).toEqual([
      '02-equilibrio-hidroelectrolitico',
      '04-descanso-hepatico-ventanas',
    ]);
    // El segundo system contiene los datos dinámicos del usuario
    expect(built.messages[1]?.role).toBe('system');
    expect(built.messages[1]?.content).toContain('CONTEXTO DINÁMICO DEL USUARIO');
    expect(built.messages[1]?.content).toContain('gastritis');
    expect(built.messages[0]?.content).not.toContain('Carlos');
  });
});
