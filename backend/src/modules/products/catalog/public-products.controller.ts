
import {
  BadRequestException,
  Controller,
  Get,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';

import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
import type { Request } from 'express';

import { Public } from '../../../common/decorators/public.decorator';
import type { AuthenticatedUser } from '../../../common/decorators/current-user.decorator';
import { OptionalJwtAuthGuard } from '../../../common/guards/optional-jwt-auth.guard';

import {
  apiErrorPayload,
  ErrorCode,
} from '../../../common/errors/api-error';

import {
  PublicProductsQuery,
  PublicProductsService,
} from './public-products.service';

import {
  PublicProductsFiltersService,
} from './public-products-filters.service';

@ApiTags('M02')
@Public()
@UseGuards(OptionalJwtAuthGuard)
@Controller('products')
export class PublicProductsController {
  constructor(
    private readonly publicProductsService:
      PublicProductsService,

    private readonly filtersService:
      PublicProductsFiltersService,
  ) {}

  // ==========================================
  // GET /api/v1/products
  // ==========================================

  @Get()
  @ApiOperation({
    summary:
      'Danh sách sản phẩm công khai - tìm kiếm và lọc',
    operationId: 'm02_get_products',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    minimum: 1,
    default: 1,
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    minimum: 1,
    maximum: 100,
    default: 12,
    example: 12,
  })
  @ApiQuery({
    name: 'q',
    required: false,
    type: String,
    maxLength: 100,
    example: 'áo',
  })
  @ApiQuery({
    name: 'categoryId',
    required: false,
    type: String,
    example: '4',
  })
  @ApiQuery({
    name: 'colorIds',
    required: false,
    type: [String],
    style: 'form',
    explode: true,
    example: ['1', '2'],
  })
  @ApiQuery({
    name: 'sizeCodes',
    required: false,
    type: [String],
    style: 'form',
    explode: true,
    example: ['M', 'L'],
  })
  @ApiQuery({
    name: 'inStock',
    required: false,
    type: Boolean,
    example: true,
  })
  @ApiQuery({
    name: 'minPrice',
    required: false,
    type: Number,
    example: 100000,
  })
  @ApiQuery({
    name: 'maxPrice',
    required: false,
    type: Number,
    example: 500000,
  })
  @ApiQuery({
    name: 'minDiscountPercent',
    required: false,
    type: Number,
    minimum: 0,
    maximum: 100,
    example: 15,
  })
  @ApiQuery({
    name: 'sort',
    required: false,
    enum: [
      'NEWEST',
      'PRICE_ASC',
      'PRICE_DESC',
      'RELEVANCE',
    ],
    description:
      'Mặc định RELEVANCE khi có q, ngược lại là NEWEST. RELEVANCE xếp theo độ khớp từ khóa, còn hàng, ngày tạo và ID.',
  })
  @ApiOkResponse({
    description: 'Danh sách sản phẩm công khai.',
  })
  @ApiBadRequestResponse({
    description: 'Tham số không hợp lệ.',
  })
  findAll(
    @Query() query: PublicProductsQuery,
    @Req() request: Request & { user?: AuthenticatedUser },
  ) {
    return this.publicProductsService.findAll(query, request.user?.id);
  }

  // ==========================================
  // GET /api/v1/products/filters
  // ==========================================

  @Get('filters')
  @ApiOperation({
    summary: 'Lấy các giá trị bộ lọc thực có',
    operationId: 'm02_get_products_filters',
  })
  @ApiQuery({
    name: 'categoryId',
    required: false,
    type: String,
    example: '4',
    description:
      'Danh mục cần lấy bộ lọc. Để trống để lấy tất cả.',
  })
  @ApiOkResponse({
    description:
      'Danh sách màu, size và khoảng giá thực có.',
  })
  @ApiBadRequestResponse({
    description: 'categoryId không hợp lệ.',
  })
  getFilters(
    @Query('categoryId') categoryId?: string,
    @Query() query?: Record<string, unknown>,
  ) {
    // Endpoint chỉ chấp nhận categoryId.
    if (
      query &&
      Object.keys(query).some(
        (key) => key !== 'categoryId',
      )
    ) {
      throw new BadRequestException(
        apiErrorPayload(
          ErrorCode.VALIDATION_ERROR,
          'Tham số bộ lọc không hợp lệ.',
        ),
      );
    }

    return this.filtersService.getFilters(
      categoryId,
    );
  }

  // ==========================================
  // GET /api/v1/products/:productId
  // ==========================================

  @Get(':productId')
  @ApiOperation({
    summary: 'Chi tiết sản phẩm đang hiển thị',
    operationId: 'm02_get_products_productId',
  })
  @ApiParam({
    name: 'productId',
    required: true,
    description: 'ID sản phẩm dạng số nguyên dương.',
    example: '3',
  })
  @ApiOkResponse({
    description: 'Chi tiết sản phẩm công khai.',
  })
  @ApiBadRequestResponse({
    description: 'ID sản phẩm không hợp lệ.',
  })
  @ApiNotFoundResponse({
    description:
      'Sản phẩm không tồn tại hoặc không hiển thị.',
  })
  findOne(
    @Param('productId') productId: string,
    @Req() request: Request & { user?: AuthenticatedUser },
  ) {
    return this.publicProductsService.findOne(
      productId,
      request.user?.id,
    );
  }
}
