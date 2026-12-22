import { type Page, type Request } from '@playwright/test';

/**
 * A stand-in for the address-book backend, served through `page.route`. Point
 * the app at it by persisting its URL
 * (`EFFECTOR_CACHE_KEYS.addressBookBackendUrl` in `seedApp.ts`) or by typing it
 * into the connection modal.
 */

/** A backend address no real server answers; every request to it is mocked. */
export const MOCK_ADDRESS_BOOK_URL = 'https://mock-address-book.e2e';

export type ChallengeBody = Record<string, unknown>;

export type BackendMock = {
  /** Requests the app sent to the mocked backend, in order. */
  requests: { method: string; path: string; body: string | null }[];
};

export type BackendMockOptions = {
  baseUrl: string;
  /** Body of `POST /auth/challenge`. */
  challenge?: ChallengeBody;
  /** Body of `GET /auth/me`; `null` answers 401 (no session). */
  session?: { accountId: string; permissions: string[] } | null;
  /** Raw contacts returned by `GET /contacts` (see `backendContact`). */
  contacts?: Record<string, unknown>[];
};

/** A backend contact of a plain account, as `GET /contacts` lists it. */
export const backendContact = (id: string, name: string, accountId: string) => ({
  id,
  name,
  accountId,
  chain: null,
  derivationPath: null,
  ownerAccountId: null,
  signatories: null,
  threshold: null,
  contactFieldOptions: [],
});

const HEALTHY = { status: 'ok', info: { database: { status: 'up' }, blockchain: { status: 'up' } } };
const EMPTY_PAGE = { data: [], total: 0 };

/**
 * Answers every request to the backend origin: health, the sign-in challenge,
 * the session, contacts, and empty drafts and operation descriptions. Responses
 * carry the CORS headers a real backend sends for a credentialed cross-origin
 * request from the renderer's origin. Routes are scoped to the backend origin,
 * so the dev server's own module URLs are untouched.
 */
export async function mockAddressBookBackend(page: Page, options: BackendMockOptions): Promise<BackendMock> {
  const mock: BackendMock = { requests: [] };
  const backendOrigin = new URL(options.baseUrl).origin;
  const basePath = new URL(options.baseUrl).pathname.replace(/\/$/, '');

  await page.route(`${backendOrigin}/**`, (route) => {
    const request: Request = route.request();
    const url = new URL(request.url());
    const appOrigin = request.headers()['origin'] ?? '*';
    const corsHeaders = {
      'access-control-allow-origin': appOrigin,
      'access-control-allow-credentials': 'true',
      'access-control-allow-headers': 'content-type, x-csrf-token',
      'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
      'access-control-expose-headers': 'x-csrf-token',
    };

    if (request.method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers: corsHeaders });
    }

    mock.requests.push({ method: request.method(), path: url.pathname, body: request.postData() });

    const json = (status: number, body: unknown) =>
      route.fulfill({
        status,
        headers: { ...corsHeaders, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });

    const path = url.pathname.replace(basePath, '');

    if (path === '/health') return json(200, HEALTHY);
    if (path === '/auth/challenge') return json(200, options.challenge ?? {});
    if (path === '/auth/me') {
      return options.session ? json(200, options.session) : json(401, { message: 'Unauthorized' });
    }
    if (path === '/contacts') return json(200, { data: options.contacts ?? [], total: options.contacts?.length ?? 0 });
    if (path.startsWith('/draft-operations')) return json(200, EMPTY_PAGE);
    if (path.startsWith('/operations')) return json(200, []);

    return json(200, {});
  });

  return mock;
}

/**
 * Marks the address book as connected before, which the app needs to show
 * backend-backed sections (drafts, recipient verification) on start. Call
 * before the first navigation.
 */
export async function markAddressBookEverConnected(page: Page): Promise<void> {
  await page.addInitScript(() => {
    window.localStorage.setItem('address-book-has-ever-connected', 'true');
  });
}
