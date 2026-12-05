import { IsIn, IsString, Length, Matches, ValidateIf, IsDateString } from 'class-validator';
import { PaymentMethod, SyncState } from '@prisma/client';
import { POSITIVE_INT32_ID_PATTERN } from '../../../../common/validators/positive-int32-id';
import { CustomerOrderQueryDto } from './customer-order-query.dto';

export const ADMIN_ORDER_STATUSES = [
  'AWAITING_PAYMENT', 'AWAITING_CONFIRMATION', 'CONFIRMED', 'PREPARING',
  'SHIPPING', 'DELIVERED', 'CANCELLED', 'DELIVERY_UNSUCCESSFUL',
] as const;
export type AdminOrderStatus = (typeof ADMIN_ORDER_STATUSES)[number];
const datePattern = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$(?![\s\S])/;

export class AdminOrderQueryDto extends CustomerOrderQueryDto {
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, 255)
  @Matches(/\S/)
  q?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsIn(ADMIN_ORDER_STATUSES)
  status?: AdminOrderStatus;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsIn(Object.values(PaymentMethod))
  paymentMethod?: PaymentMethod;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsIn(Object.values(SyncState))
  syncStatus?: SyncState;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(datePattern)
  @IsDateString({ strict: true })
  createdFrom?: string;

  @ValidateIf((_object, value: unknown) => value !== undefined)
  @IsString()
  @Matches(datePattern)
  @IsDateString({ strict: true })
  createdTo?: string;

  @IsIn(['NEWEST', 'OLDEST'])
  sort: 'NEWEST' | 'OLDEST' = 'NEWEST';
}

export class AdminAccountOrderParamsDto {
  @IsString()
  @Matches(POSITIVE_INT32_ID_PATTERN)
  @Matches(/^[0-9]+$(?![\s\S])/)
  accountId!: string;
}
