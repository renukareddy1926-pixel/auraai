export class ApiError extends Error {
  status: number;
  fieldErrors?: Record<string, string[]>;

  constructor(message: string, status: number, fieldErrors?: Record<string, string[]>) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

export function getCsrfToken(): string {
  const match = document.cookie.match(/(?:^|;\s*)aura_csrf_token=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : '';
}

let refreshPromise: Promise<boolean> | null = null;

async function attemptTokenRefresh(): Promise<boolean> {
  if (!refreshPromise) {
    refreshPromise = (async () => {
      try {
        const res = await fetch('/api/auth/refresh', {
          method: 'POST',
          credentials: 'include',
          headers: {
            'X-CSRF-Token': getCsrfToken(),
          },
        });
        return res.ok;
      } catch {
        return false;
      } finally {
        refreshPromise = null;
      }
    })();
  }
  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { skipAuthRefresh?: boolean } = {}
): Promise<T> {
  const { skipAuthRefresh, headers, ...rest } = options;
  const method = (rest.method || 'GET').toUpperCase();
  const isMutation = !['GET', 'HEAD', 'OPTIONS'].includes(method);

  const mergedHeaders = new Headers(headers);
  if (!mergedHeaders.has('Content-Type') && rest.body && !(rest.body instanceof FormData)) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (isMutation) {
    const csrf = getCsrfToken();
    if (csrf) {
      mergedHeaders.set('X-CSRF-Token', csrf);
    }
  }

  let res = await fetch(path, {
    ...rest,
    method,
    credentials: 'include',
    headers: mergedHeaders,
  });

  if (res.status === 401 && !skipAuthRefresh && !path.startsWith('/api/auth/login') && !path.startsWith('/api/auth/refresh')) {
    const refreshed = await attemptTokenRefresh();
    if (refreshed) {
      const retryHeaders = new Headers(mergedHeaders);
      if (isMutation) {
        const csrf = getCsrfToken();
        if (csrf) retryHeaders.set('X-CSRF-Token', csrf);
      }
      res = await fetch(path, {
        ...rest,
        method,
        credentials: 'include',
        headers: retryHeaders,
      });
    }
  }

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    throw new ApiError(
      data?.error || `Request failed with status ${res.status}`,
      res.status,
      data?.fieldErrors
    );
  }

  return data as T;
}
