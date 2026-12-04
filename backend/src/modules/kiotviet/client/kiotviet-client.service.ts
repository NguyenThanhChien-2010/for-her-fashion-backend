import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { KiotVietQuery } from '../kiotviet.types';
import { KiotVietApiError } from './kiotviet-api.error';
import { KiotVietTokenService } from './kiotviet-token.service';

interface RequestOptions {
  query?: KiotVietQuery;
  body?: unknown;
}

@Injectable()
export class KiotVietClient {
  constructor(
    private readonly config: ConfigService,
    private readonly tokens: KiotVietTokenService,
  ) {}

  get<T>(path: string, query?: KiotVietQuery): Promise<T> {
    return this.request<T>('GET', path, { query });
  }

  post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, { body });
  }

  private async request<T>(
    method: 'GET' | 'POST',
    path: string,
    options: RequestOptions,
    authenticationRetry = true,
  ): Promise<T> {
    const token = await this.tokens.getAccessToken();
    const retailer = this.requireConfig('KIOT_RETAILER');
    const baseUrl = this.config
      .get<string>('KIOT_BASE_URL', 'https://public.kiotapi.com')
      .replace(/\/$/, '');
    const url = new URL(
      `${baseUrl}${path.startsWith('/') ? path : `/${path}`}`,
    );
    this.appendQuery(url, options.query);
    const timeout = this.config.get<number>('KIOT_REQUEST_TIMEOUT_MS', 30_000);

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: `Bearer ${token}`,
          Retailer: retailer,
          Accept: 'application/json',
          ...(options.body === undefined
            ? {}
            : { 'Content-Type': 'application/json' }),
        },
        body:
          options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(timeout),
      });
    } catch {
      throw new KiotVietApiError(
        'Kết nối KiotViet bị gián đoạn hoặc hết thời gian chờ.',
        undefined,
        true,
        method === 'POST',
      );
    }

    if (response.status === 401 && authenticationRetry) {
      this.tokens.invalidate();
      return this.request<T>(method, path, options, false);
    }
    const data = await this.readBody(response);
    if (!response.ok) {
      throw new KiotVietApiError(
        `KiotViet trả lỗi HTTP ${response.status}.`,
        response.status,
        response.status === 408 ||
          response.status === 429 ||
          response.status >= 500,
        false,
      );
    }
    return data as T;
  }

  private appendQuery(url: URL, query?: KiotVietQuery): void {
    if (!query) return;
    for (const [key, raw] of Object.entries(query)) {
      if (raw === undefined || raw === null) continue;
      for (const value of Array.isArray(raw) ? raw : [raw]) {
        url.searchParams.append(key, String(value));
      }
    }
  }

  private async readBody(response: Response): Promise<unknown> {
    const text = await response.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return { message: text.slice(0, 1000) };
    }
  }

  private requireConfig(name: string): string {
    const value = this.config.get<string>(name)?.trim();
    if (!value) throw new KiotVietApiError(`Thiếu cấu hình ${name}.`);
    return value;
  }
}
