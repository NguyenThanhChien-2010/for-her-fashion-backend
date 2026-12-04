import { PaymentMethod, PaymentStatus } from '@prisma/client';

import { KIOT_TEST_ORDER_NOTE } from '../kiotviet.constants';
import {
  mapOrderToKiotViet,
  type OrderForKiotViet,
} from './kiotviet-order.mapper';

function order(overrides: Partial<OrderForKiotViet> = {}): OrderForKiotViet {
  return {
    id: 1,
    code: 'FH-001',
    userId: 10,
    createdAt: new Date('2026-12-03T02:00:00.000Z'),
    paymentMethod: PaymentMethod.MOMO,
    paymentStatus: PaymentStatus.PAID,
    total: 850000,
    discountAmount: 20000,
    shippingFee: 30000,
    note: 'customer note',
    shipName: 'Nguyễn An',
    shipPhone: '0901234567',
    shipEmail: 'an@example.com',
    shipAddress: '1 Nguyễn Huệ',
    shipWard: 'Bến Nghé',
    shipDistrict: 'Quận 1',
    shipProvince: 'TP.HCM',
    items: [
      {
        sku: 'AD10005DOM',
        productName: 'Áo dài Mộc Tâm',
        quantity: 1,
        unitPrice: 840000,
        discountAmount: 20000,
        variant: { kiotvietVariantId: '123' },
      },
    ],
    ...overrides,
  };
}

describe('mapOrderToKiotViet', () => {
  it('forces the exact test note and never creates an invoice', () => {
    const result = mapOrderToKiotViet(order(), 2, true);

    expect(result.description).toBe(KIOT_TEST_ORDER_NOTE);
    expect(result.description).toBe(
      'Đơn Test - HKDN | Nhờ các anh/chị không chuyển thành hóa đơn ạ.',
    );
    expect(result.makeInvoice).toBe(false);
    expect(result.branchId).toBe(2);
  });

  it('maps paid MoMo as transfer with the snapshotted total', () => {
    const result = mapOrderToKiotViet(order(), 2, false);

    expect(result.method).toBe('Transfer');
    expect(result.totalPayment).toBe(850000);
    expect(result.discount).toBe(20000);
    expect(result.orderDetails[0]).toEqual(
      expect.objectContaining({ productId: 123, productCode: 'AD10005DOM' }),
    );
  });

  it('does not mark an unpaid COD order as paid', () => {
    const result = mapOrderToKiotViet(
      order({
        paymentMethod: PaymentMethod.COD,
        paymentStatus: PaymentStatus.UNPAID,
      }),
      2,
      false,
    );

    expect(result.method).toBe('Cash');
    expect(result.totalPayment).toBe(0);
  });

  it('rejects a missing KiotViet SKU mapping before sending', () => {
    const value = order();
    value.items[0].variant.kiotvietVariantId = null;

    expect(() => mapOrderToKiotViet(value, 2, false)).toThrow(
      'SKU AD10005DOM chưa được ánh xạ với KiotViet.',
    );
  });

  it('rejects an unsafe KiotViet numeric identifier', () => {
    const value = order();
    value.items[0].variant.kiotvietVariantId = '9007199254740992';

    expect(() => mapOrderToKiotViet(value, 2, false)).toThrow(
      'Mã nguồn KiotViet của SKU AD10005DOM không hợp lệ.',
    );
  });
});
