import { Controller, Get, Param, Query } from '@nestjs/common';

import {
  ApiBadRequestResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';

import { Public } from '../../../common/decorators/public.decorator';

import {
  PublicProductVariantsService,
} from './public-product-variants.service';
import { validationError } from './variant.utils';

import type {
  PublicProductVariantsQuery,
} from './public-product-variants.service';

const ALLOWED_QUERY_KEYS = new Set([
  'colorId',
  'sizeCode',
  'page',
  'limit',
]);

@ApiTags('M02')
@Public()
@Controller('products')
export class PublicProductVariantsController {
  constructor(
    private readonly variantsService: PublicProductVariantsService,
  ) {}

  @Get(':productId/variants')
  @ApiOperation({
    summary: 'Lấy size và tồn kho theo màu sản phẩm',
    operationId: 'm02_get_products_productId_variants',
  })
  @ApiParam({
    name: 'productId',
    required: true,
    type: String,
    example: '3',
  })
  @ApiQuery({
    name: 'colorId',
    required: false,
    type: String,
    example: '1',
    description: 'Màu khách đã chọn trên thẻ sản phẩm.',
  })
  @ApiQuery({
    name: 'sizeCode',
    required: false,
    type: String,
    example: 'M',
  })
  @ApiQuery({
    name: 'page',
    required: false,
    type: Number,
    example: 1,
  })
  @ApiQuery({
    name: 'limit',
    required: false,
    type: Number,
    example: 100,
  })
  @ApiOkResponse({
    description: 'Danh sách size, SKU và tồn khả dụng theo màu.',
  })
  @ApiBadRequestResponse({
    description: 'Tham số không hợp lệ.',
  })
  @ApiNotFoundResponse({
    description: 'Sản phẩm không tồn tại hoặc không hiển thị.',
  })
  findAll(
    @Param('productId') productId: string,
    @Query() query: PublicProductVariantsQuery,
  ) {
    if (Object.keys(query).some((key) => !ALLOWED_QUERY_KEYS.has(key))) {
      throw validationError('Tham số truy vấn không hợp lệ.');
    }

    return this.variantsService.findAll(
      productId,
      query,
    );
  }
}
