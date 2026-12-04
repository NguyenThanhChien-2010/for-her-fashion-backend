import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';

import { Roles } from '../../../common/decorators/roles.decorator';
import { SyncJobQueryDto } from './dto/sync-job-query.dto';
import { KiotVietSyncJobsService } from './kiotviet-sync-jobs.service';

@ApiTags('M08')
@ApiBearerAuth()
@Controller('admin/sync-jobs')
@Roles(UserRole.ADMIN, UserRole.STAFF)
export class AdminSyncJobsController {
  constructor(private readonly service: KiotVietSyncJobsService) {}

  @Get()
  @ApiOperation({ summary: 'Theo dõi đồng bộ KiotViet' })
  @ApiOkResponse({ description: 'Danh sách tác vụ đồng bộ có phân trang.' })
  list(@Query() query: SyncJobQueryDto) {
    return this.service.list(query);
  }
}
