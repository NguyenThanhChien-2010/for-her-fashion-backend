import type { Prisma, SyncState } from '@prisma/client';

export const VARIANT_AVAILABILITIES = [
  'AVAILABLE',
  'OUT_OF_STOCK',
  'UNAVAILABLE',
] as const;

export type VariantAvailability =
  (typeof VARIANT_AVAILABILITIES)[number];

export interface VariantResponse extends Record<string, Prisma.JsonValue> {
  id: string;
  productId: string;
  colorId: string;
  sizeCode: string;
  sku: string;
  status: 'ACTIVE' | 'INACTIVE';
  version: number;
}

export interface PublicVariantOption {
  variantId: string;
  colorId: string;
  sizeCode: string;
  sku: string;
  availableQuantity: number;
  availability: VariantAvailability;
  syncStatus: SyncState;
}
