import { useCallback, useEffect, useState } from 'react';

/** The console's own fetch. The x-rem-admin header is what the server's CSRF gate looks for; IAP supplies the identity in the browser's cookie. */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string) {
    super(code);
  }
}

export async function api<T = unknown>(path: string, method: 'GET' | 'POST' | 'PUT' | 'PATCH' = 'GET', body?: object): Promise<T> {
  const res = await fetch(`/admin-api${path}`, {
    method, credentials: 'same-origin',
    headers: { 'x-rem-admin': '1', ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new ApiError(res.status, data.error ?? 'error');
  return data as T;
}

export interface Loaded<T> { data: T | null; error: string | null; loading: boolean; reload: () => void }

/** GET a path; reloads when the path changes, and every `refreshMs` when given (a failed refresh keeps the last data on screen). */
export function useApi<T>(path: string, refreshMs?: number): Loaded<T> {
  const [state, setState] = useState<{ data: T | null; error: string | null; loading: boolean }>({ data: null, error: null, loading: true });
  const [n, setN] = useState(0);
  const reload = useCallback(() => setN((x) => x + 1), []);
  useEffect(() => {
    let live = true;
    api<T>(path).then(
      (data) => live && setState({ data, error: null, loading: false }),
      (e: ApiError) => live && setState((s) => ({ ...s, error: e.code, loading: false })),
    );
    return () => { live = false; };
  }, [path, n]);
  useEffect(() => {
    if (!refreshMs) return;
    const t = setInterval(reload, refreshMs);
    return () => clearInterval(t);
  }, [refreshMs, reload]);
  return { ...state, reload };
}

export const errorText = (e: unknown) => {
  const code = e instanceof ApiError ? e.code : 'error';
  const known: Record<string, string> = { forbidden: 'Your role cannot do this.', not_authorized: 'You are not signed in as a Rem admin.', bad_state: 'The clinic is not in a state where this applies.', bad_phone: 'That phone number is not valid.', clinic_not_open: 'The clinic is suspended or closed.', bad_transition: 'That step is not allowed from the current status.', invalid_request: 'Check the fields and try again.', exists: 'That already exists.', not_yourself: 'You cannot change your own account.', changed: 'Someone else changed it. Reload.' };
  return known[code] ?? `Something went wrong (${code}).`;
};
