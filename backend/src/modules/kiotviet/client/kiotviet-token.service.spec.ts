import { ConfigService } from '@nestjs/config';

import { KiotVietTokenService } from './kiotviet-token.service';

describe('KiotVietTokenService', () => {
  const config = {
    get: jest.fn((key: string, fallback?: unknown) => {
      const values: Record<string, unknown> = {
        KIOT_CLIENT_ID: 'client-id',
        KIOT_CLIENT_SECRET: 'secret',
        KIOT_TOKEN_URL: 'https://id.kiotviet.vn/connect/token',
        KIOT_REQUEST_TIMEOUT_MS: 30000,
      };
      return values[key] ?? fallback;
    }),
  } as unknown as ConfigService;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('coalesces concurrent token requests and caches the token', async () => {
    const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          access_token: 'access-token',
          expires_in: 86400,
          token_type: 'Bearer',
        }),
        { status: 200 },
      ),
    );
    const service = new KiotVietTokenService(config);

    await expect(
      Promise.all([service.getAccessToken(), service.getAccessToken()]),
    ).resolves.toEqual(['access-token', 'access-token']);
    await expect(service.getAccessToken()).resolves.toBe('access-token');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not include the secret in an authentication error', async () => {
    jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response('denied', { status: 401 }));
    const service = new KiotVietTokenService(config);

    await expect(service.getAccessToken()).rejects.not.toThrow('secret');
  });
});
