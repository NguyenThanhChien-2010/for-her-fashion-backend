import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Public } from '../../common/decorators/public.decorator';
import {
  ApiErrorResponses,
  ApiSuccessArrayResponse,
} from '../../common/swagger/api-contract.docs';
import { BannersService } from './banners.service';
import { PublicBannerQueryDto } from './dto/banner-query.dto';
import { BannerResponseDto } from './dto/banner-response.dto';

@ApiTags('M15')
@Controller('banners')
export class PublicBannersController {
  constructor(private readonly bannersService: BannersService) {}

  @Public()
  @Get()
  @ApiOperation({ summary: 'Lấy banner hiển thị phía khách hàng' })
  @ApiSuccessArrayResponse(200, BannerResponseDto)
  @ApiErrorResponses(400, 429, 500)
  list(@Query() query: PublicBannerQueryDto): Promise<BannerResponseDto[]> {
    return this.bannersService.listPublic(query);
  }
}
