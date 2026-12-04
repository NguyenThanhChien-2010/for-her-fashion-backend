import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { KiotVietOutboxService } from './kiotviet-outbox.service';

@Injectable()
export class KiotVietWorkerService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(KiotVietWorkerService.name);
  private timer?: NodeJS.Timeout;
  private running = false;

  constructor(
    private readonly config: ConfigService,
    private readonly outbox: KiotVietOutboxService,
  ) {}

  onApplicationBootstrap(): void {
    if (!this.config.get<boolean>('KIOT_ENABLED', false)) return;
    const interval = this.config.get<number>('KIOT_SYNC_INTERVAL_MS', 15_000);
    this.timer = setInterval(() => void this.tick(), interval);
    this.timer.unref();
    void this.tick();
  }

  onApplicationShutdown(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.outbox.processDue();
    } catch (error) {
      this.logger.error(
        error instanceof Error ? error.message : 'KiotViet worker failed',
      );
    } finally {
      this.running = false;
    }
  }
}
