import { Controller, Get, Param, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { Roles } from '../../../common/decorators/roles.decorator';
import { AdminOrderQueryDto } from './dto/admin-order-query.dto';
import {
  CustomerOrderParamsDto,
  CustomerOrderQueryDto,
} from './dto/customer-order-query.dto';

import { AdminOrderListService } from './admin-order-list.service';
import { AdminOrderDetailService } from './admin-order-detail.service';
import { AdminOrderHistoryService } from './admin-order-history.service';

@Controller('admin/orders')
@Roles(UserRole.ADMIN, UserRole.STAFF)
export class AdminOrdersController {
  constructor(
    private readonly listService: AdminOrderListService,
    private readonly detailService: AdminOrderDetailService,
    private readonly historyService: AdminOrderHistoryService,
  ) {}

  @Get()
  list(@Query() query: AdminOrderQueryDto) {
    return this.listService.list(query);
  }

  @Get(':orderId')
  detail(@Param() params: CustomerOrderParamsDto) {
    return this.detailService.detail(params.orderId);
  }

  @Get(':orderId/history')
  history(
    @Param() params: CustomerOrderParamsDto,
    @Query() query: CustomerOrderQueryDto,
  ) {
    return this.historyService.history(
      params.orderId,
      query,
    );
  }
}
