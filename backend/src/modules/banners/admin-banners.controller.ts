import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiHeader, ApiOperation, ApiTags } from '@nestjs/swagger';
import { UserRole } from '@prisma/client';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { IdempotencyKey } from '../../common/decorators/idempotency-key.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import {
  ApiErrorResponses,
  ApiNoContentResponse,
  ApiSuccessResponse,
} from '../../common/swagger/api-contract.docs';
import { BannerRequester, BannersService, PaginatedBanners } from './banners.service';
import { BannerCreateDto } from './dto/banner-create.dto';
import { BannerPatchDto } from './dto/banner-patch.dto';
import { AdminBannerQueryDto } from './dto/banner-query.dto';
import { BannerResponseDto } from './dto/banner-response.dto';

@ApiTags('M15')
@ApiBearerAuth('BearerAuth')
@Controller('admin/banners')
@Roles(UserRole.ADMIN, UserRole.STAFF)
export class AdminBannersController {
  constructor(private readonly bannersService: BannersService) {}

  @Get()
  @ApiOperation({ summary: 'Danh sách banner quản trị' })
  @ApiErrorResponses(400, 401, 403, 429, 500)
  list(@Query() query: AdminBannerQueryDto): Promise<PaginatedBanners> {
    return this.bannersService.listAdmin(query);
  }

  @Get(':bannerId')
  @ApiOperation({ summary: 'Chi tiết banner' })
  @ApiSuccessResponse(200, BannerResponseDto)
  @ApiErrorResponses(400, 401, 403, 404, 429, 500)
  get(@Param('bannerId') bannerId: string): Promise<BannerResponseDto> {
    return this.bannersService.getAdmin(bannerId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Tạo banner' })
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Khóa chống tạo trùng dài 16–128 ký tự.',
  })
  @ApiSuccessResponse(201, BannerResponseDto)
  @ApiErrorResponses(400, 401, 403, 404, 409, 422, 429, 500)
  create(
    @Body() dto: BannerCreateDto,
    @IdempotencyKey() idempotencyKey: string,
    @CurrentUser() requester: BannerRequester,
  ): Promise<BannerResponseDto> {
    return this.bannersService.create(dto, idempotencyKey, requester);
  }

  @Patch(':bannerId')
  @ApiOperation({ summary: 'Cập nhật banner' })
  @ApiSuccessResponse(200, BannerResponseDto)
  @ApiErrorResponses(400, 401, 403, 404, 409, 422, 429, 500)
  update(
    @Param('bannerId') bannerId: string,
    @Body() dto: BannerPatchDto,
    @CurrentUser() requester: BannerRequester,
  ): Promise<BannerResponseDto> {
    return this.bannersService.update(bannerId, dto, requester);
  }

  @Delete(':bannerId')
  @Roles(UserRole.ADMIN)
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Xóa banner' })
  @ApiNoContentResponse('Xóa banner thành công.')
  @ApiErrorResponses(400, 401, 403, 404, 409, 429, 500)
  async remove(
    @Param('bannerId') bannerId: string,
    @CurrentUser() requester: BannerRequester,
  ): Promise<void> {
    await this.bannersService.remove(bannerId, requester);
  }
}
