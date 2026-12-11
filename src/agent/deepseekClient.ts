import OpenAI from 'openai';
import { getEnv } from '../config/env.js';
import type { LlmChatMessage } from './promptBuilder/contextCacheBuilder.js';
import type { JsonClassifierClient } from './router/semanticRouter.js';

export interface DeepSeekUsageMetrics {
  promptTokens: number;
  cachedPromptTokens: number;
  completionTokens: number;
  latencyMs: number;
}

export interface DeepSeekReplyResult {
  content: string;
  usage: DeepSeekUsageMetrics;
}

export interface ConversationalLlmClient extends JsonClassifierClient {
  generateReply(messages: LlmChatMessage[], temperature?: number): Promise<DeepSeekReplyResult>;
}

interface DeepSeekRawUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_tokens_details?: {
    cached_tokens?: number;
  };
}

export class DeepSeekClient implements ConversationalLlmClient {
  private readonly client: OpenAI;
  private readonly model: string;

  constructor(options?: { apiKey?: string; baseURL?: string; model?: string }) {
    const env = getEnv();
    this.client = new OpenAI({
      apiKey: options?.apiKey ?? env.DEEPSEEK_API_KEY,
      baseURL: options?.baseURL ?? env.DEEPSEEK_BASE_URL,
    });
    this.model = options?.model ?? env.DEEPSEEK_MODEL;
  }

  /**
   * Llamada rápida en JSON (temperatura 0.3) para el Clasificador Semántico Ligero.
   */
  async classifyJson(systemPrompt: string, userPayload: string): Promise<string> {
    const completion = await this.client.chat.completions.create({
      model: this.model,
      temperature: 0.3,
      response_format: { type: 'json_object' },
      max_tokens: 300,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPayload },
      ],
    });

    return completion.choices[0]?.message?.content ?? '{}';
  }

  /**
   * Generación conversacional con DeepSeek Context Caching (temperatura 0.5).
   */
  async generateReply(
    messages: LlmChatMessage[],
    temperature = 0.5
  ): Promise<DeepSeekReplyResult> {
    const startedAt = Date.now();
    const completion = await this.client.chat.completions.create({
      model: this.model,
      temperature,
      max_tokens: 750,
      messages,
    });
    const latencyMs = Date.now() - startedAt;

    const rawUsage = (completion.usage ?? {}) as DeepSeekRawUsage;
    const cachedPromptTokens =
      rawUsage.prompt_cache_hit_tokens ??
      rawUsage.prompt_tokens_details?.cached_tokens ??
      0;

    return {
      content: completion.choices[0]?.message?.content?.trim() ?? '',
      usage: {
        promptTokens: rawUsage.prompt_tokens ?? 0,
        cachedPromptTokens,
        completionTokens: rawUsage.completion_tokens ?? 0,
        latencyMs,
      },
    };
  }
}
