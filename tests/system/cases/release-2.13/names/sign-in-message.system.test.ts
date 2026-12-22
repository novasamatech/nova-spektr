import { type Page } from '@playwright/test';

import { BackendConnectionModalWindow } from '../../../pages/modals/BackendConnectionModalWindow';
import { type ChallengeBody, mockAddressBookBackend } from '../../../utils/addressBookBackendMock';
import { expect, setupTestMetadata, test } from '../../../utils/baseRegularFixture';
import { type NamesWallet, DEV_ACCOUNTS, namesState } from '../../../utils/namesReleaseFixture';
import { captureEvidence, describeReleaseCase } from '../../../utils/releaseEvidence';
import { seedAndBoot } from '../../../utils/seedApp';

const PR = '#6087';

// A URL with a port and a path: the signed text has to name only its origin.
const BACKEND_URL = 'https://mock-address-book.e2e:8443/api';
const BACKEND_ORIGIN = 'https://mock-address-book.e2e:8443';
const NONCE = `0x${'0123456789abcdef'.repeat(4)}`;

// Real UI copy from `src/renderer/shared/i18n/locales/en.json`.
const UI_TEXT = {
  messageToSignLabel: 'Message to sign', // signing.messageToSignLabel
  scanQrTitle: 'Scan with Polkadot Vault', // addressBook.auth.scanQrTitle
  signingInProgress: 'Signing...', // signing.signingInProgress
  authErrorTitle: 'Authentication failed', // addressBook.auth.errorTitle
  // addressBook.auth.unsupportedSignInFormat
  unsupportedSignInFormat:
    'This server doesn’t support the sign-in format this app requires. The server has to be updated before you can sign in.',
} as const;
const SIGN_STEP_TIMEOUT_MS = 30_000;

const EXPECTED_MESSAGE = `<Bytes>ADDRESS_BOOK_AUTH v2\norigin: ${BACKEND_ORIGIN}\nnonce: ${NONCE}</Bytes>`;

const challenge = (extra: ChallengeBody): ChallengeBody => ({
  challengeId: 'release-challenge-1',
  nonce: NONCE,
  expiresAt: Date.now() + 5 * 60_000,
  ...extra,
});

const VAULT_WALLET: NamesWallet = { id: 42, name: 'Release Vault Signer', account: DEV_ACCOUNTS.alice, kind: 'vault' };
const EXTENSION_WALLET: NamesWallet = {
  id: 43,
  name: 'Release Extension Signer',
  account: DEV_ACCOUNTS.bob,
  kind: 'polkadot-extension',
};

// The signer gets the account in the Polkadot (prefix 0) format of `toAddress`.
const EXTENSION_SIGNER_POLKADOT_ADDRESS = '14E5nqKAp3oAJcmzgZhUD2RcptBeUBScxKHgJKU4HPNcKVf3';

const messageBlock = (page: Page) => page.getByTestId('message-to-sign');

async function connect(page: Page): Promise<BackendConnectionModalWindow> {
  const modal = new BackendConnectionModalWindow(page);
  await modal.openFromSettings();
  await modal.typeUrl(BACKEND_URL);
  await modal.expectReachable();
  await modal.expectConnectEnabled();

  return modal;
}

test.describe('Release 2.13 — address book sign-in message', { tag: ['@release-2.13'] }, () => {
  test.beforeEach(async () => {
    await setupTestMetadata('Address Book', 'Sign-in message (#6087)');
  });

  test('Polkadot Vault signing shows the origin-bound message above the QR code', async ({ page }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A08',
      pr: PR,
      expected:
        'For a challenge with messageVersion 2 the Vault signing step shows "Message to sign" with exactly <Bytes>ADDRESS_BOOK_AUTH v2 / origin: <configured origin> / nonce: <challenge nonce></Bytes>, line breaks kept.',
    });

    const backend = await mockAddressBookBackend(page, {
      baseUrl: BACKEND_URL,
      challenge: challenge({ messageVersion: 2 }),
      session: null,
    });
    await seedAndBoot(page, namesState([VAULT_WALLET]));

    const modal = await connect(page);
    await modal.expectSelectedAccount(VAULT_WALLET.name);
    await captureEvidence(page, testInfo, `Connection modal: ${BACKEND_URL} reachable, Vault account selected`);

    await modal.connectButton().click();

    await expect(page.getByText(UI_TEXT.messageToSignLabel, { exact: true })).toBeVisible({
      timeout: SIGN_STEP_TIMEOUT_MS,
    });
    await expect(page.getByText(UI_TEXT.scanQrTitle, { exact: true })).toBeVisible();
    await expect.poll(async () => messageBlock(page).textContent()).toBe(EXPECTED_MESSAGE);
    // Line breaks are kept on screen, not only in the DOM text.
    await expect.poll(async () => messageBlock(page).innerText()).toBe(EXPECTED_MESSAGE);

    await captureEvidence(page, testInfo, 'Vault signing step: "Message to sign" above the QR code');
    await captureEvidence(page, testInfo, 'The "Message to sign" block', messageBlock(page));

    const challengeRequest = backend.requests.find((request) => request.path.endsWith('/auth/challenge'));
    expect(JSON.parse(challengeRequest?.body ?? '{}')).toEqual({ accountId: VAULT_WALLET.account.accountId });
  });

  const unsupportedChallenges: [string, string, ChallengeBody][] = [
    ['R213-A09', 'without messageVersion', challenge({})],
    ['R213-A09b', 'with messageVersion 1', challenge({ messageVersion: 1 })],
  ];

  for (const [id, label, body] of unsupportedChallenges) {
    test(`a challenge ${label} stops sign-in before signing and asks to update the server`, async ({
      page,
    }, testInfo) => {
      describeReleaseCase(testInfo, {
        id,
        pr: PR,
        expected: `A challenge ${label} shows "Authentication failed" with the "server has to be updated" message; no message, QR code or signature request appears.`,
      });

      const backend = await mockAddressBookBackend(page, { baseUrl: BACKEND_URL, challenge: body, session: null });
      await seedAndBoot(page, namesState([VAULT_WALLET]));

      const modal = await connect(page);
      await modal.expectSelectedAccount(VAULT_WALLET.name);
      await modal.connectButton().click();

      await expect(page.getByText(UI_TEXT.authErrorTitle, { exact: true })).toBeVisible({
        timeout: SIGN_STEP_TIMEOUT_MS,
      });
      await expect(page.getByText(UI_TEXT.unsupportedSignInFormat, { exact: true })).toBeVisible();
      await expect(messageBlock(page)).toHaveCount(0);
      await expect(page.getByText(UI_TEXT.scanQrTitle, { exact: true })).toHaveCount(0);
      await captureEvidence(page, testInfo, `Challenge ${label}: error with the "server has to be updated" text`);

      expect(backend.requests.some((request) => request.path.endsWith('/auth/challenge'))).toBe(true);
      expect(backend.requests.some((request) => request.path.endsWith('/auth/verify'))).toBe(false);
    });
  }

  test('a browser-extension account sees the same message while the extension prompt is open', async ({
    page,
  }, testInfo) => {
    describeReleaseCase(testInfo, {
      id: 'R213-A10',
      pr: PR,
      expected:
        'For an extension account the signing step shows the same "Message to sign" text while the extension signRaw request (with the same bytes) is pending.',
    });

    // A stand-in for the Polkadot.js extension, injected the way extensions inject
    // themselves (`window.injectedWeb3`). Its signer records the request and never
    // answers, so the app stays on the step shown while the extension prompt is open.
    await page.addInitScript(() => {
      const calls: unknown[] = [];
      Object.assign(window, {
        releaseSignRawCalls: calls,
        injectedWeb3: {
          'polkadot-js': {
            version: '0.0.0-release-check',
            enable: async () => ({
              accounts: { get: async () => [], subscribe: () => () => undefined },
              signer: {
                signRaw: (payload: unknown) => {
                  calls.push(payload);

                  return new Promise(() => undefined);
                },
              },
            }),
          },
        },
      });
    });

    await mockAddressBookBackend(page, {
      baseUrl: BACKEND_URL,
      challenge: challenge({ messageVersion: 2 }),
      session: null,
    });
    await seedAndBoot(page, namesState([EXTENSION_WALLET]));

    const modal = await connect(page);
    await modal.expectSelectedAccount(EXTENSION_WALLET.name);
    await modal.connectButton().click();

    await expect(page.getByText(UI_TEXT.messageToSignLabel, { exact: true })).toBeVisible({
      timeout: SIGN_STEP_TIMEOUT_MS,
    });
    await expect(page.getByText(UI_TEXT.signingInProgress, { exact: true })).toBeVisible();

    // The extension has been asked to sign, and has not answered yet.
    await expect
      .poll(async () =>
        page.evaluate(() => (window as unknown as { releaseSignRawCalls: unknown[] }).releaseSignRawCalls),
      )
      .toEqual([
        {
          address: EXTENSION_SIGNER_POLKADOT_ADDRESS,
          data: `0x${Buffer.from(EXPECTED_MESSAGE, 'utf8').toString('hex')}`,
          type: 'bytes',
        },
      ]);
    await expect.poll(async () => messageBlock(page).innerText()).toBe(EXPECTED_MESSAGE);

    await captureEvidence(page, testInfo, 'Extension signing step while the extension prompt is pending');
    await captureEvidence(page, testInfo, 'The "Message to sign" block', messageBlock(page));
  });
});
