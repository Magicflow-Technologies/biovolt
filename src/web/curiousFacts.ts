import type { LabFlagCode } from '../config/constants.js';
import type { BiologicalProfileRecord, UserRecord } from '../db/types.js';
import type { ClinicalGuardrailEvaluation } from '../agent/guardrails/clinicalGuardrails.js';

export interface CuriousFactCard {
  id: string;
  category: string;
  title: string;
  body: string;
}

/**
 * Genera datos curiosos y cápsulas educativas 100 % marca blanca adaptadas
 * a la fase, región del Perú y candados clínicos del usuario (nunca contradice un candado).
 */
export function buildPersonalizedCuriousFacts(
  user: UserRecord,
  profile: BiologicalProfileRecord,
  labFlags: readonly LabFlagCode[],
  guardrails: ClinicalGuardrailEvaluation
): CuriousFactCard[] {
  const facts: CuriousFactCard[] = [];
  const conditions = new Set(profile.baseline_conditions.map((c) => c.toLowerCase()));

  // 1. Cápsula bioeléctrica segura según bloqueo de sodio
  if (guardrails.blockHighSodium) {
    facts.push({
      id: 'hydration-safe-sodium',
      category: 'Seguridad Clínica',
      title: '¿Por qué cuidamos tu sodio al milímetro?',
      body: 'Con hipertensión o alerta renal tu cuerpo regula líquidos con mayor sensibilidad. Por eso priorizamos agua limpia según tu sed, alimentos reales sin ultraprocesados y cero cargas altas de sal ni bicarbonato.',
    });
  } else {
    facts.push({
      id: 'bioelectric-water',
      category: 'Equilibrio Hidroelectrolítico',
      title: '¿Sabías que tomar mucha agua sola puede dejarte más cansado?',
      body: 'Tus células transmiten impulsos eléctricos gracias a minerales como sodio, potasio y magnesio. Beber litros de agua sin minerales diluye esa conductividad; acompañar tu hidratación con electrolitos reales mantiene estable tu energía.',
    });
  }

  // 2. Cápsula de descanso hepático nocturno (si no hay bloqueo estricto de ayunos)
  if (!guardrails.blockFastingAndRestrictive) {
    facts.push({
      id: 'liver-night-shift',
      category: 'Descanso Hepático',
      title: 'El turno nocturno de tu hígado (2:00 a 4:00 a.m.)',
      body: 'Mientras duermes, tu hígado realiza tareas de reparación y limpieza metabólica. Cenar tarde o con exceso de harinas lo obliga a seguir digiriendo de madrugada, lo que suele explicar el despertar súbito a las 3 a.m.',
    });
  }

  // 3. Cápsulas adaptadas por condición confirmada
  if (conditions.has('sin_apendice')) {
    facts.push({
      id: 'appendix-microbiota',
      category: 'Tu Microbiota',
      title: 'El apéndice era la "bóveda de respaldo" de tu flora',
      body: 'No tener apéndice no te impide digerir carnes ni grasas reales, pero hace que tu colon tarde un poco más en repoblar flora buena tras antibióticos o azúcares. Cuidar tus días limpios y sumar fermentados reales te da un plus.',
    });
  }

  if (conditions.has('calculos_vesicula')) {
    facts.push({
      id: 'gallstones-care',
      category: 'Cuidado Biliar',
      title: 'Por qué evitamos hierbas colagogas y grasas bruscas',
      body: 'Cuando hay cálculos en la vesícula, estimular contracciones fuertes con hierbas como boldo o cargas súbitas de grasa pesada puede desencadenar un cólico. La clave es la suavidad y progresión controlada.',
    });
  }

  if (conditions.has('gastritis') || conditions.has('reflujo')) {
    facts.push({
      id: 'gastric-shield',
      category: 'Cuidado Digestivo',
      title: 'Proteger tu mucosa antes de acelerar',
      body: 'El caldo de huesos tibio o colapiz sin sabor aporta glicina y colágeno que ayudan a calmar la mucosa gástrica. Evitar irritantes y cenar temprano reduce notablemente la acidez nocturna.',
    });
  }

  if (conditions.has('estres_cronico_insomnio')) {
    facts.push({
      id: 'thermal-sleep',
      category: 'Sueño y Ritmos',
      title: 'El truco térmico: "pies calientes, cabeza fría"',
      body: 'Para iniciar el sueño profundo, tu temperatura central necesita descender ligeramente. Mantener los pies abrigados ayuda a vasodilatar y liberar calor interno, mientras una habitación fresca favorece el descanso.',
    });
  }

  // 4. Cápsula adaptada a la región del Perú
  if (profile.region_peru === 'Costa') {
    facts.push({
      id: 'peru-costa',
      category: 'Gastronomía · Costa',
      title: 'Aliados bioeléctricos del mar peruano',
      body: 'Los pescados azules de nuestra costa (bonito, caballa, jurel) aportan omega-3 real y proteína de altísima densidad. Acompañados con palta y verduras frescas te dan saciedad estable sin el bajón de las 4 p.m.',
    });
  } else if (profile.region_peru === 'Sierra') {
    facts.push({
      id: 'peru-sierra',
      category: 'Gastronomía · Sierra',
      title: 'Densidad nutricional en altura',
      body: 'En la Sierra, los caldos reales de huesos, la trucha, el cuy y los huevos de corral aportan minerales y proteína limpia ideales para sostener el calor corporal y la energía sin depender de harinas refinadas.',
    });
  } else if (profile.region_peru === 'Selva') {
    facts.push({
      id: 'peru-selva',
      category: 'Gastronomía · Selva',
      title: 'Hidratación inteligente en clima cálido',
      body: 'En la Selva se pierden más electrolitos por sudoración diaria. Priorizar pescados amazónicos (paiche, doncella), palta y evitar jugos azucarados mantiene tu energía pareja todo el día.',
    });
  }

  // 5. Cápsula por fase o biomarcador
  if (user.status === 'ACTIVO_FASE_3') {
    facts.push({
      id: 'phase3-muscle',
      category: 'Fase 3 · Longevidad',
      title: 'Tus piernas son tu mayor órgano metabólico',
      body: 'Entrenar fuerza en piernas y glúteos aumenta los receptores de glucosa independientes de insulina. Ganar músculo es el mejor seguro contra la sarcopenia y la fatiga a partir de los 40 años.',
    });
  } else if (labFlags.includes('FLAG_TG_HIGH') || labFlags.includes('FLAG_GLU_HIGH')) {
    facts.push({
      id: 'post-meal-walk',
      category: 'Metabolismo',
      title: '10 minutos de caminata después de almorzar',
      body: 'Una caminata suave de 10 a 15 minutos después de la comida principal permite que tus músculos absorban glucosa directamente, suavizando el pico glucémico y la somnolencia de la tarde.',
    });
  }

  // Garantizar al menos 3 cápsulas ricas
  if (facts.length < 3) {
    facts.push({
      id: 'hardware-first',
      category: 'Filosofía BioVolt',
      title: 'Hardware antes que Software',
      body: 'Muchas veces creemos que el cansancio o la ansiedad son falta de fuerza de voluntad, cuando en realidad es biología pidiendo orden: buena hidratación, comida real y descanso nocturno potencian cualquier otro objetivo personal.',
    });
  }

  return facts.slice(0, 4);
}
