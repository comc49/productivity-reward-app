import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Auth } from '@angular/fire/auth';
import {
  ExtensionBridgeService,
  EXTENSION_ID,
} from './extension-bridge.service';

const EXT_ID = 'abcdefghijklmnopabcdefghijklmnop';

type Mock = ReturnType<typeof vi.fn>;

const setupChrome = (sendMessage?: Mock, lastError?: { message?: string }) => {
  (globalThis as Record<string, unknown>)['chrome'] = {
    runtime: sendMessage ? { sendMessage, lastError } : {},
  };
};

const clearChrome = () =>
  delete (globalThis as Record<string, unknown>)['chrome'];

/** Builds a fake Firebase user whose token result the bridge will read. */
const fakeUser = (token: string, expirationTime: string) => ({
  getIdTokenResult: vi.fn().mockResolvedValue({ token, expirationTime }),
});

describe('ExtensionBridgeService', () => {
  let sendMessage: Mock;
  let onIdTokenChanged: Mock;

  const createService = (extensionId = EXT_ID) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ExtensionBridgeService,
        { provide: Auth, useValue: { onIdTokenChanged } },
        { provide: EXTENSION_ID, useValue: extensionId },
      ],
    });
    return TestBed.inject(ExtensionBridgeService);
  };

  /** Runs init() then invokes the registered token-change callback with `user`. */
  const initAndEmit = async (
    service: ExtensionBridgeService,
    user: unknown,
  ) => {
    service.init();
    const callback = onIdTokenChanged.mock.calls.at(-1)?.[0];
    if (callback) await callback(user);
  };

  beforeEach(() => {
    vi.clearAllMocks();
    sendMessage = vi.fn();
    onIdTokenChanged = vi.fn();
    setupChrome(sendMessage);
  });

  afterEach(() => clearChrome());

  describe('when configured and chrome is present', () => {
    it('pushes the pinned FIREBASE_ID_TOKEN message shape on token change', async () => {
      const expirationTime = new Date(Date.now() + 3_600_000).toISOString();

      await initAndEmit(createService(), fakeUser('tok-123', expirationTime));

      expect(sendMessage).toHaveBeenCalledTimes(1);
      const [extensionId, message] = sendMessage.mock.calls[0];
      expect(extensionId).toBe(EXT_ID);
      expect(message).toEqual({
        type: 'FIREBASE_ID_TOKEN',
        token: 'tok-123',
        expiresAt: Date.parse(expirationTime),
      });
    });

    it('sends expiresAt as epoch milliseconds', async () => {
      const expirationTime = new Date(Date.now() + 3_600_000).toISOString();

      await initAndEmit(createService(), fakeUser('tok', expirationTime));

      const { expiresAt } = sendMessage.mock.calls[0][1];
      expect(typeof expiresAt).toBe('number');
      expect(expiresAt).toBe(Date.parse(expirationTime));
    });

    it('pushes again when the token is refreshed', async () => {
      const service = createService();
      service.init();
      const callback = onIdTokenChanged.mock.calls[0][0];
      const exp = new Date(Date.now() + 3_600_000).toISOString();

      await callback(fakeUser('tok-1', exp));
      await callback(fakeUser('tok-2', exp));

      expect(sendMessage).toHaveBeenCalledTimes(2);
      expect(sendMessage.mock.calls[1][1].token).toBe('tok-2');
    });

    it('passes a callback so chrome.runtime.lastError is consumed', async () => {
      setupChrome(sendMessage, { message: 'Could not establish connection.' });

      await initAndEmit(
        createService(),
        fakeUser('tok', new Date(Date.now() + 1000).toISOString()),
      );

      const callback = sendMessage.mock.calls[0][2];
      expect(typeof callback).toBe('function');
      // Reading lastError inside the callback must not throw.
      expect(() => callback(undefined)).not.toThrow();
    });

    it('does not push when signed out (null user)', async () => {
      await initAndEmit(createService(), null);
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('does not push when the token cannot be fetched', async () => {
      const user = {
        getIdTokenResult: vi.fn().mockRejectedValue(new Error('offline')),
      };

      await expect(initAndEmit(createService(), user)).resolves.not.toThrow();
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('does not push when the expiry is unparseable', async () => {
      await initAndEmit(createService(), fakeUser('tok', 'not-a-date'));
      expect(sendMessage).not.toHaveBeenCalled();
    });

    it('swallows a synchronous throw from sendMessage', async () => {
      sendMessage.mockImplementation(() => {
        throw new Error('Invalid extension id');
      });

      await expect(
        initAndEmit(
          createService(),
          fakeUser('tok', new Date(Date.now() + 1000).toISOString()),
        ),
      ).resolves.not.toThrow();
    });
  });

  describe('no-op safety', () => {
    it('does not subscribe or throw in a plain browser (chrome undefined)', () => {
      clearChrome();
      const service = createService();

      expect(() => service.init()).not.toThrow();
      expect(onIdTokenChanged).not.toHaveBeenCalled();
    });

    it('does not subscribe when chrome exists but runtime.sendMessage does not', () => {
      setupChrome(undefined);
      const service = createService();

      expect(() => service.init()).not.toThrow();
      expect(onIdTokenChanged).not.toHaveBeenCalled();
    });

    it('does not subscribe when extensionId is empty', () => {
      const service = createService('');

      expect(() => service.init()).not.toThrow();
      expect(onIdTokenChanged).not.toHaveBeenCalled();
      expect(sendMessage).not.toHaveBeenCalled();
    });
  });
});
