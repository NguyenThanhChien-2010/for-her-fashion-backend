
import {
  applyDecorators,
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
  ApiCreatedResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import {
  UserRole,
} from '@prisma/client';

import {
  Roles,
} from '../../../common/decorators/roles.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { IdempotencyKey } from '../../../common/decorators/idempotency-key.decorator';

import {
  ProductOptionsService,
} from '../options/product-options.service';
import { ColorCreateDto } from '../options/dto/color-create.dto';
import { SizeCreateDto } from '../options/dto/size-create.dto';
import type { ProductRequester } from '../catalog/products.service';

// Shared method metadata; preserve the original decorator application order.
function ApiProductOptionList(
  summary: string,
  operationId: string,
  description: string,
) {
  return applyDecorators(
    ApiOkResponse({ description }),
    ApiQuery({ name: 'limit', required: false, type: Number, example: 20 }),
    ApiQuery({ name: 'page', required: false, type: Number, example: 1 }),
    ApiOperation({ summary, operationId }),
    Get(),
  );
}

// ==========================================
// ADMIN COLORS
// ==========================================

@ApiTags('M02')
@ApiBearerAuth()
@Roles(UserRole.ADMIN, UserRole.STAFF)
@Controller('admin/colors')
export class AdminColorsController {
  constructor(
    private readonly optionsService: ProductOptionsService,
  ) {}

  @Post()
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Tạo màu chuẩn',
    operationId: 'm02_post_admin_colors',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Khóa nghiệp vụ duy nhất, dài 16–128 ký tự.',
  })
  @ApiBody({ type: ColorCreateDto })
  @ApiCreatedResponse({ description: 'Tạo màu thành công.' })
  create(
    @Body() dto: ColorCreateDto,
    @IdempotencyKey() idempotencyKey: string,
    @CurrentUser() requester: ProductRequester,
  ) {
    return this.optionsService.createColor(
      dto,
      idempotencyKey,
      requester,
    );
  }

  @ApiProductOptionList(
    'Danh mục màu chuẩn để chọn biến thể',
    'm02_get_admin_colors',
    'Danh sách màu chuẩn kèm thông tin phân trang.',
  )
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.optionsService.listColors(
      page,
      limit,
    );
  }
}

// ==========================================
// ADMIN SIZES
// ==========================================

@ApiTags('M02')
@ApiBearerAuth()
@Roles(UserRole.ADMIN, UserRole.STAFF)
@Controller('admin/sizes')
export class AdminSizesController {
  constructor(
    private readonly optionsService: ProductOptionsService,
  ) {}

  @Post()
  @Roles(UserRole.ADMIN, UserRole.STAFF)
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Tạo size chuẩn',
    operationId: 'm02_post_admin_sizes',
    description:
      'ADMIN và STAFF tạo mã size mới để dùng cho biến thể SKU và bảng số đo.',
  })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Khóa nghiệp vụ duy nhất, dài 16–128 ký tự.',
  })
  @ApiBody({ type: SizeCreateDto })
  @ApiCreatedResponse({ description: 'Tạo size thành công.' })
  create(
    @Body() dto: SizeCreateDto,
    @IdempotencyKey() idempotencyKey: string,
    @CurrentUser() requester: ProductRequester,
  ) {
    return this.optionsService.createSize(dto, idempotencyKey, requester);
  }

  @ApiProductOptionList(
    'Danh mục size và hậu tố chuẩn',
    'm02_get_admin_sizes',
    'Danh sách size chuẩn kèm thông tin phân trang.',
  )
  list(
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    return this.optionsService.listSizes(
      page,
      limit,
    );
  }
}
