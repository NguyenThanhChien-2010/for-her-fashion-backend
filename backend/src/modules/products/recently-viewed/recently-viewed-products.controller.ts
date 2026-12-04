import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import { UserRole } from '@prisma/client';

import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { Roles } from '../../../common/decorators/roles.decorator';
import {
  ActionResultDto,
  ApiErrorResponses,
  ApiSuccessResponse,
} from '../../../common/swagger/api-contract.docs';
import {
  RecentlyViewedListDto,
  RecentlyViewedQueryDto,
  RecentlyViewedRecordDto,
} from './dto/recently-viewed.dto';
import { RecentlyViewedProductsService } from './recently-viewed-products.service';

@ApiTags('M02')
@ApiBearerAuth('BearerAuth')
@Controller('me/recently-viewed')
@Roles(UserRole.CUSTOMER)
export class RecentlyViewedProductsController {
  constructor(
    private readonly recentlyViewed: RecentlyViewedProductsService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Ghi nhận sản phẩm vừa xem',
    description:
      'Ghi nhận theo tài khoản trong access token. Xem lại sản phẩm sẽ cập nhật thời điểm và đưa sản phẩm lên đầu danh sách.',
  })
  @ApiBody({ type: RecentlyViewedRecordDto })
  @ApiSuccessResponse(200, ActionResultDto)
  @ApiErrorResponses(400, 401, 403, 404, 429, 500, 503)
  record(
    @CurrentUser() user: AuthenticatedUser,
    @Body() body: RecentlyViewedRecordDto,
  ) {
    return this.recentlyViewed.record(user.id, body.productId);
  }

  @Get()
  @ApiOperation({
    summary: 'Lấy lịch sử sản phẩm đã xem của tôi',
    description:
      'Trả sản phẩm đang hiển thị mới xem gần đây nhất trước; tài khoản được xác định từ access token.',
  })
  @ApiQuery({ name: 'page', required: false, type: Number, example: 1 })
  @ApiQuery({ name: 'limit', required: false, type: Number, example: 20 })
  @ApiSuccessResponse(200, RecentlyViewedListDto)
  @ApiErrorResponses(400, 401, 403, 429, 500, 503)
  list(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: RecentlyViewedQueryDto,
  ) {
    return this.recentlyViewed.listForUser(
      user.id,
      query.page ?? 1,
      query.limit ?? 20,
    );
  }
}
