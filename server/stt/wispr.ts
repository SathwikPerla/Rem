import { SttError, type SttProvider } from './provider';

export const WISPR_DEFAULT_URL = 'https://platform-api.wisprflow.ai/api/v1/dash';

export interface WisprOptions {
  apiKey: string;
  baseUrl?: string;
  timeoutMs?: number;
  /** Tests pass a fake; nothing in the test suite reaches the network. */
  fetchImpl?: typeof fetch;
}

/**
 * Wispr Flow, REST with API key auth (https://api-docs.wisprflow.ai/rest_api_transcribe.md): POST {base}/api with
 * `{ audio: <base64 16 kHz wav>, language?: [iso codes], context }` and a bearer key. No `language` = Wispr detects it (one language per clip). The key stays on the server: it is only ever
 * placed in this request's Authorization header, and no error or log line carries it, the audio or the transcript.
 */
export function wisprProvider(o: WisprOptions): SttProvider {
  const base = (o.baseUrl || WISPR_DEFAULT_URL).replace(/\/+$/, '');
  const doFetch = o.fetchImpl ?? fetch;
  return {
    name: 'wispr',
    async transcribe({ wav, languages, dictionary }) {
      let res: Response;
      try {
        res = await doFetch(`${base}/api`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${o.apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ audio: wav.toString('base64'), ...(languages?.length ? { language: languages } : {}), context: { app: { type: 'other' }, dictionary_context: dictionary ?? [] } }),
          signal: AbortSignal.timeout(o.timeoutMs ?? 15_000),
        });
      } catch (e) {
        throw new SttError(e instanceof Error && (e.name === 'TimeoutError' || e.name === 'AbortError') ? 'timeout' : 'unavailable');
      }
      if (res.status === 401 || res.status === 403) throw new SttError('unauthorized');
      if (res.status === 413) throw new SttError('too_large');
      if (res.status === 400 || res.status === 422) throw new SttError('bad_audio');
      if (!res.ok) throw new SttError('unavailable');
      const data = (await res.json().catch(() => null)) as { text?: unknown } | null;
      if (!data || typeof data.text !== 'string') throw new SttError('unavailable');
      return data.text.trim();
    },
  };
}
