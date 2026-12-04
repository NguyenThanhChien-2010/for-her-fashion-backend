import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { KIOT_TOKEN_EXPIRY_SKEW_MS } from '../kiotviet.constants';
import type { KiotVietTokenResponse } from '../kiotviet.types';
import { KiotVietApiError } from './kiotviet-api.error';

@Injectable()
export class KiotVietTokenService {
  private token?: { value: string; expiresAt: number };
  private inflight?: Promise<string>;

  constructor(private readonly config: ConfigService) {}

  invalidate(): void {
    this.token = undefined;
  }

  async getAccessToken(): Promise<string> {
    if (
      this.token &&
      this.token.expiresAt - KIOT_TOKEN_EXPIRY_SKEW_MS > Date.now()
    ) {
      return this.token.value;
    }
    this.inflight ??= this.fetchToken().finally(() => {
      this.inflight = undefined;
    });
    return this.inflight;
  }

  private async fetchToken(): Promise<string> {
    const clientId = this.requireConfig('KIOT_CLIENT_ID');
    const clientSecret = this.requireConfig('KIOT_CLIENT_SECRET');
    const tokenUrl = this.config.get<string>(
      'KIOT_TOKEN_URL',
      'https://id.kiotviet.vn/connect/token',
    );
    const timeout = this.config.get<number>('KIOT_REQUEST_TIMEOUT_MS', 30_000);
    const body = new URLSearchParams({
      scopes: 'PublicApi.Access',
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret,
    });

    let response: Response;
    try {
      response = await fetch(tokenUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new KiotVietApiError(
        'Không thể kết nối máy chủ cấp token KiotViet.',
        undefined,
        true,
      );
    }

    if (!response.ok) {
      throw new KiotVietApiError(
        `KiotViet từ chối cấp token (HTTP ${response.status}).`,
        response.status,
        response.status === 429 || response.status >= 500,
      );
    }
    const data = (await response.json()) as Partial<KiotVietTokenResponse>;
    if (!data.access_token || !data.expires_in) {
      throw new KiotVietApiError('Phản hồi token KiotViet không hợp lệ.');
    }
    this.token = {
      value: data.access_token,
      expiresAt: Date.now() + data.expires_in * 1000,
    };
    return data.access_token;
  }

  private requireConfig(name: string): string {
    const value = this.config.get<string>(name)?.trim();
    if (!value) {
      throw new KiotVietApiError(`Thiếu cấu hình ${name}.`);
    }
    return value;
  }
}
