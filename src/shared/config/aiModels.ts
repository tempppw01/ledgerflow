// Keep this ID aligned with the current DeepSeek API alias. Providers may still
// expose a dated model ID, but the default should remain a documented alias.
export const DEFAULT_AI_MODEL = 'deepseek-flash';

export const AI_MODEL_PRESETS: string[] = [
  DEFAULT_AI_MODEL,
  'deepseek-v4-pro',
  'gpt-6.3-astra',
  'gpt-6.2-sol',
  'gemini-4-neon',
  'gemini-4-carbon',
  'glm-5.4',
  'glm-5.3-flash'
];

export const JINA_URL = 'https://api.jina.ai/v1';
export const JINA_EMBED = 'jina-embeddings-v5-text-small';
export const JINA_RERANK = 'jina-reranker-v3.5';

const providerModels = new Map([
  ['https://api.deepseek.com/v1', AI_MODEL_PRESETS.filter((id) => id.startsWith('deepseek-'))],
  ['https://api.openai.com/v1', AI_MODEL_PRESETS.filter((id) => id.startsWith('gpt-'))],
  [
    'https://generativelanguage.googleapis.com/v1beta/openai',
    AI_MODEL_PRESETS.filter((id) => id.startsWith('gemini-'))
  ],
  [
    'https://openrouter.ai/api/v1',
    [
      'deepseek/deepseek-v4.1-flash-1214',
      'deepseek/deepseek-v4-pro-0813',
      'openai/gpt-6.3-astra',
      'openai/gpt-6.2-sol',
      'anthropic/claude-haiku-5.5',
      'google/gemini-4-neon',
      'z-ai/glm-5.4',
      'x-ai/grok-4.7'
    ]
  ]
]);

export function chatPresets(url: string): string[] {
  return providerModels.get(url.trim().replace(/[/]$/, '')) ?? AI_MODEL_PRESETS;
}

export function resolveEmbeddingChannel(
  main: { baseUrl: string; apiKey: string },
  model: string,
  channel: { enabled: boolean; baseUrl: string; apiKey: string; model: string }
) {
  const url = channel.enabled && channel.baseUrl.trim();
  return {
    baseUrl: url || main.baseUrl,
    apiKey:
      (channel.enabled && channel.apiKey.trim()) ||
      (url && url !== main.baseUrl ? '' : main.apiKey),
    model: (channel.enabled && channel.model.trim()) || model.trim()
  };
}

export function mergeAiModelOptions(
  value: string,
  presets: readonly string[],
  remoteModels: readonly string[] = []
): string[] {
  const seen = new Set<string>();
  return [value, ...remoteModels, ...presets]
    .map((item) => item.trim())
    .filter(Boolean)
    .filter((item) => {
      if (seen.has(item)) return false;
      seen.add(item);
      return true;
    });
}

export function getAiModelDisplayLabel(modelId: string): string {
  const value = modelId.trim();
  if (value === DEFAULT_AI_MODEL) return `${value}(推荐)`;
  return value;
}
