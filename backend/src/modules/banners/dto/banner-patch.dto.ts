import { PartialType } from '@nestjs/swagger';
import { BannerCreateDto } from './banner-create.dto';

export class BannerPatchDto extends PartialType(BannerCreateDto) {}
