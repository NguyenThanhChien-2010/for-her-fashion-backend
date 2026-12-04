import { Module } from '@nestjs/common';

import { AdminSyncJobsController } from './admin/admin-sync-jobs.controller';
import { KiotVietSyncJobsService } from './admin/kiotviet-sync-jobs.service';
import { KiotVietCatalogService } from './catalog/kiotviet-catalog.service';
import { KiotVietClient } from './client/kiotviet-client.service';
import { KiotVietTokenService } from './client/kiotviet-token.service';
import { KiotVietOrderService } from './orders/kiotviet-order.service';
import { KiotVietOutboxService } from './sync/kiotviet-outbox.service';
import { KiotVietSyncLogService } from './sync/kiotviet-sync-log.service';
import { KiotVietWorkerService } from './sync/kiotviet-worker.service';

@Module({
  controllers: [AdminSyncJobsController],
  providers: [
    KiotVietTokenService,
    KiotVietClient,
    KiotVietCatalogService,
    KiotVietOrderService,
    KiotVietSyncLogService,
    KiotVietOutboxService,
    KiotVietWorkerService,
    KiotVietSyncJobsService,
  ],
  exports: [
    KiotVietCatalogService,
    KiotVietOrderService,
    KiotVietOutboxService,
  ],
})
export class KiotVietModule {}
