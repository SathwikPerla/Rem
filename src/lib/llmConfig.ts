const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};

export const PROVIDER = env.VITE_LLM_PROVIDER?.toLowerCase() ?? 'none';
export const API_KEY = env.VITE_LLM_API_KEY;
export const MODEL = env.VITE_LLM_MODEL || (PROVIDER === 'anthropic' ? 'claude-opus-5-5' : '');
export const BASE_URL = env.VITE_LLM_BASE_URL;

export const llmEnabled = () => !!API_KEY && (PROVIDER === 'anthropic' || PROVIDER === 'openai');
export const llmLabel = () => (llmEnabled() ? `${PROVIDER} · ${MODEL}` : 'rule-based (no API key)');
