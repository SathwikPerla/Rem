export interface ApiResult<T> {
  ok: boolean;
  status: number;
  data: T;
}

export async function api<T = Record<string, unknown>>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<ApiResult<T>> {
  try {
    const res = await fetch(path, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const data = (await res.json().catch(() => ({}))) as T;
    // A session that ended (logged out elsewhere, membership removed) is announced once so the app can go back to the login screen.
    if (res.status === 401 && !path.startsWith('/api/auth/')) window.dispatchEvent(new Event('rem:unauthorized'));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: {} as T };
  }
}
