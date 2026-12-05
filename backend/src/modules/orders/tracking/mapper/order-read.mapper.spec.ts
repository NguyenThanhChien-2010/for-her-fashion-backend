import { InternalServerErrorException } from '@nestjs/common';
import { DeliveryStatus, PaymentMethod, PaymentStatus, Prisma, SyncState } from '@prisma/client';
import { mapOrderReadResponse, type OrderReadRecord, type OrderReadMetadata } from './order-read.mapper';

const money = (value: number) => new Prisma.Decimal(value);
function order(overrides: Partial<OrderReadRecord> = {}): OrderReadRecord {
  return {
    id: 1, userId: 2, code: 'FH-1', createdAt: new Date('2026-12-01T00:00:00Z'),
    status: 'DELIVERED', deliveryStatus: DeliveryStatus.DELIVERED,
    paymentStatus: PaymentStatus.PAID, paymentMethod: PaymentMethod.COD,
    items: [{ id: 3, orderId: 1, variantId: 4, sku: 'SKU-1', productName: 'Snapshot name',
      colorName: 'Red', sizeCode: 'M', quantity: 2, unitPrice: money(100000),
      lineTotal: money(200000), discountAmount: money(20000), netAmount: money(180000) }],
    shipName: 'Recipient', shipPhone: '0901234567', shipAddress: '12 Street',
    shipWard: 'Ward', shipDistrict: null, shipProvince: 'Province',
    subtotal: money(200000), discountAmount: money(20000), shippingFee: money(30000),
    total: money(210000), paymentExpiresAt: null, version: 5, note: null,
    ...overrides,
  };
}
function metadata(overrides: Partial<OrderReadMetadata> = {}): OrderReadMetadata {
  return { customerName: 'Customer', imagesByVariantId: new Map([[4, { fileId: '8', url: '/uploads/a.jpg' }]]),
    kiotOrderCode: 'KV-1', syncStatus: SyncState.CONFIRMED, ...overrides };
}

describe('M06 order read mapper', () => {
  it.each(['AWAITING_PAYMENT', 'AWAITING_CONFIRMATION', 'CONFIRMED', 'PREPARING', 'SHIPPING', 'DELIVERED', 'CANCELLED', 'DELIVERY_UNSUCCESSFUL'])('preserves status %s', (status) => {
    expect(mapOrderReadResponse(order({ status }), metadata()).status).toBe(status);
  });
  it.each(Object.values(SyncState))('preserves supplied sync state %s', (syncStatus) => {
    expect(mapOrderReadResponse(order(), metadata({ syncStatus })).syncStatus).toBe(syncStatus);
  });
  it('maps snapshot amounts, IDs and current version', () => {
    const result = mapOrderReadResponse(order(), metadata());
    expect(result).toMatchObject({ id: '1', customerId: '2', customerName: 'Customer', version: 5,
      subtotal: 200000, discountAmount: 20000, shippingFee: 30000, totalAmount: 210000,
      paymentStatus: 'PAID', kiotOrderCode: 'KV-1', createdAt: '2026-12-01T00:00:00.000Z' });
    expect(result.items[0]).toMatchObject({ id: '3', variantId: '4', productName: 'Snapshot name', quantity: 2, unitPrice: 100000, netAmount: 180000, image: { fileId: '8', url: '/uploads/a.jpg' } });
    expect(result.items[0]).not.toHaveProperty('returnableQuantity');
  });
  it('does not invent shipping metadata', () => {
    const result = mapOrderReadResponse(order(), metadata({ kiotOrderCode: null }));
    expect(result.shipping).toEqual({ carrierName: null, trackingCode: null, status: 'DELIVERED', estimatedDeliveryFrom: null, estimatedDeliveryTo: null });
    expect(result.address.addressLine).toBe('12 Street, Ward, Province');
    expect(result.kiotOrderCode).toBeNull();
  });
  it('preserves historical payment expiry', () => {
    const paymentExpiresAt = new Date('2026-12-01T00:15:00Z');
    expect(mapOrderReadResponse(order({ paymentMethod: PaymentMethod.MOMO, paymentExpiresAt }), metadata()).paymentExpiresAt).toBe(paymentExpiresAt.toISOString());
  });
  it.each<Partial<OrderReadRecord>>([{ status: 'UNKNOWN' }, { version: 0 }, { id: 0 }, { items: [] }, { total: money(1) }, { shipPhone: 'bad' }, { createdAt: new Date('invalid') }])('rejects inconsistent record %p', (overrides) => {
    expect(() => mapOrderReadResponse(order(overrides), metadata())).toThrow(InternalServerErrorException);
  });
  it('rejects missing image rather than inventing one', () => {
    expect(() => mapOrderReadResponse(order(), metadata({ imagesByVariantId: new Map() }))).toThrow(InternalServerErrorException);
  });
  it('rejects item belonging to another order', () => {
    const value = order();
    value.items[0].orderId = 999;
    expect(() => mapOrderReadResponse(value, metadata())).toThrow(InternalServerErrorException);
  });
});
