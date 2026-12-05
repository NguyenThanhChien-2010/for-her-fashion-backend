import type { OrderCreateDto } from './dto/order-create.dto';

export interface OrderPlacementCommand {
  userId: number;
  idempotencyKey: string;
  input: Readonly<OrderCreateDto>;
}

export interface OrderPlacementRequestIdentity {
  quoteId: string;
  confirmedTotalAmount: number;
  confirmed: boolean;
  note: string | null;
}
