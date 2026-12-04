import { ApiProperty } from '@nestjs/swagger';
import { SyncState } from '@prisma/client';

import { PaginationDto } from '../../../../common/swagger/api-contract.docs';

export class AdminInventoryItemDto {
  @ApiProperty({ example: '1' })
  variantId!: string;

  @ApiProperty({ example: 'AD10005DOS' })
  sku!: string;

  @ApiProperty({ example: 'Áo dài Mộc Tâm' })
  productName!: string;

  @ApiProperty({ example: 'Đỏ' })
  colorName!: string;

  @ApiProperty({ example: 'S' })
  sizeCode!: string;

  @ApiProperty({ example: 8, minimum: 0 })
  availableQuantity!: number;

  @ApiProperty({ example: 10, nullable: true, minimum: 0 })
  sourceQuantity!: number | null;

  @ApiProperty({ example: 1, minimum: 0 })
  pendingEffectCount!: number;

  @ApiProperty({ example: -2 })
  pendingDelta!: number;

  @ApiProperty({ enum: SyncState, example: SyncState.PENDING })
  syncStatus!: SyncState;

  @ApiProperty({
    example: '2026-11-26T07:00:00.000Z',
    nullable: true,
    format: 'date-time',
  })
  lastConfirmedAt!: string | null;

  @ApiProperty({ example: 3, minimum: 1 })
  version!: number;
}

export class AdminInventoryListDto {
  @ApiProperty({ type: [AdminInventoryItemDto] })
  items!: AdminInventoryItemDto[];

  @ApiProperty({ type: PaginationDto })
  pagination!: PaginationDto;
}
