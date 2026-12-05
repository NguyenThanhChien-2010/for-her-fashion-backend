import type { OrderSnapshotAddress } from './order-snapshot.types';

import {
  ConflictException,
  UnprocessableEntityException,
} from '@nestjs/common';

import {
  readOrderSnapshotItems,
  readOrderPromotionSnapshot,
  validateOrderSnapshot,
} from './order-snapshot.validator';

describe('M06 Order Snapshot Validation', () => {
  function makeItem() {
    return {
      id: '1',
      variantId: '1',
      productId: '10',
      productName: 'Local product',
      sku: 'LOCAL-SKU-001',

      color: {
        id: '1',
        name: 'Red',
        hex: '#FF0000',
      },

      size: {
        code: 'M',
        label: 'Medium',
      },

      quantity: 2,
      selected: true,
      eligible: true,

      originalUnitPrice: 350_000,
      discountPercent: 0,
      unitPrice: 350_000,
      lineTotal: 700_000,
    };
  }

  function makePromotion() {
    const address: OrderSnapshotAddress = {
      recipientName: 'Local Customer',
      phone: '0901234567',
      addressLine: 'Local test address',
      email: 'customer@example.test',
      province: 'TP.HCM',
      ward: null,
      district: null,
      postalCode: null,
    };

    return {
      snapshotVersion: 1,
      source: 'BUY_NOW',

      promotionType: 'NONE',
      promotionPercent: 0,
      promotionDiscount: 0,

      productDiscountAmount: 0,
      merchandiseSubtotal: 700_000,

      requiresVerification: false,
      voucherCode: null,

      paymentMethod: 'COD',

      address,
    };
  }

  function makeInput() {
    return {
      source: 'BUY_NOW',

      itemsSnapshot: [makeItem()],
      promotionSnapshot: makePromotion(),

      subtotal: 700_000,
      discountAmount: 0,
      shippingFee: 30_000,
      totalAmount: 730_000,
    };
  }

  function memberPromotion() {
    return {
      ...makePromotion(),
      promotionType: 'MEMBER',
      promotionPercent: 15,
      promotionDiscount: 105_000,
      membershipTier: 'SUPER_VIP',
      membershipPolicyVersion: 1,
      memberProfileId: 1,
    };
  }

  function voucherPromotion() {
    return {
      ...makePromotion(),
      promotionType: 'VOUCHER',
      promotionPercent: 10,
      promotionDiscount: 70_000,
      voucherCode: 'FORHER10',
      voucherId: 1,
      voucherVersion: 1,
    };
  }

  describe('item snapshot', () => {
    it('SI-01 maps nested color and size fields', () => {
      expect(
        readOrderSnapshotItems([makeItem()]),
      ).toEqual([
        {
          id: '1',
          variantId: '1',
          productId: '10',
          productName: 'Local product',
          sku: 'LOCAL-SKU-001',
          colorName: 'Red',
          sizeCode: 'M',
          quantity: 2,
          originalUnitPrice: 350_000,
          discountPercent: 0,
          unitPrice: 350_000,
          lineTotal: 700_000,
        },
      ]);
    });

    it.each([
      null,
      {},
      [],
      'invalid',
    ])('SI-02 rejects an invalid item list: %p', (value) => {
      expect(() =>
        readOrderSnapshotItems(value),
      ).toThrow(ConflictException);
    });

    it('SI-03 rejects duplicate variant identifiers', () => {
      expect(() =>
        readOrderSnapshotItems([
          makeItem(),
          {
            ...makeItem(),
            id: '2',
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('SI-04 rejects duplicate line identifiers', () => {
      expect(() =>
        readOrderSnapshotItems([
          makeItem(),
          {
            ...makeItem(),
            variantId: '2',
          },
        ]),
      ).toThrow(ConflictException);
    });

    it.each([
      0,
      -1,
      1.5,
      2_147_483_648,
      '2',
    ])('SI-05 rejects invalid quantity: %p', (quantity) => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            quantity,
          },
        ]),
      ).toThrow(ConflictException);
    });

    it.each([
      '',
      '0',
      '01',
      '2147483648',
      1,
    ])('SI-06 rejects invalid variantId: %p', (variantId) => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            variantId,
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('SI-07 rejects a missing color object', () => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            color: null,
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('SI-08 rejects a missing size code', () => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            size: {},
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('SI-09 rejects an empty product name', () => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            productName: '',
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('SI-10 rejects an oversized SKU', () => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            sku: 'A'.repeat(81),
          },
        ]),
      ).toThrow(ConflictException);
    });

    it.each([
      -1,
      350_001,
      350_000.5,
      300_000,
    ])('SI-11 rejects invalid unit price: %p', (unitPrice) => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            unitPrice,
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('SI-12 rejects inconsistent line totals', () => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            lineTotal: 699_999,
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('SI-13 accepts a product discounted by 10 percent', () => {
      expect(
        readOrderSnapshotItems([
          {
            ...makeItem(),
            discountPercent: 10,
            unitPrice: 315_000,
            lineTotal: 630_000,
          },
        ])[0],
      ).toMatchObject({
        unitPrice: 315_000,
        lineTotal: 630_000,
      });
    });

    it('SI-14 rejects an ineligible item', () => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            eligible: false,
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('SI-15 rejects an unselected item', () => {
      expect(() =>
        readOrderSnapshotItems([
          {
            ...makeItem(),
            selected: false,
          },
        ]),
      ).toThrow(ConflictException);
    });
  });

  describe('promotion snapshot', () => {
    it('SP-01 accepts a valid NONE snapshot', () => {
      expect(
        readOrderPromotionSnapshot(
          makePromotion(),
        ),
      ).toEqual(makePromotion());
    });

    it.each([
      0,
      2,
      '1',
      undefined,
    ])('SP-02 rejects unsupported snapshot version: %p', (snapshotVersion) => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...makePromotion(),
          snapshotVersion,
        }),
      ).toThrow(ConflictException);
    });

    it('SP-03 rejects an unknown promotion type', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...makePromotion(),
          promotionType: 'UNKNOWN',
        }),
      ).toThrow(ConflictException);
    });

    it('SP-04 rejects an unsupported payment method', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...makePromotion(),
          paymentMethod: 'CARD',
        }),
      ).toThrow(ConflictException);
    });

    it('SP-05 accepts MOMO', () => {
      expect(
        readOrderPromotionSnapshot({
          ...makePromotion(),
          paymentMethod: 'MOMO',
        }).paymentMethod,
      ).toBe('MOMO');
    });

    it('SP-06 rejects pending verification', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...makePromotion(),
          promotionType: 'BIRTHDAY',
          requiresVerification: true,
        }),
      ).toThrow(UnprocessableEntityException);
    });

    it('SP-07 rejects an invalid verification flag', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...makePromotion(),
          requiresVerification: 'false',
        }),
      ).toThrow(ConflictException);
    });

    it('SP-08 rejects a discount for NONE', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...makePromotion(),
          promotionDiscount: 1,
        }),
      ).toThrow(ConflictException);
    });

    it('SP-09 accepts a valid VOUCHER snapshot', () => {
      expect(
        readOrderPromotionSnapshot(
          voucherPromotion(),
        ),
      ).toEqual(voucherPromotion());
    });

    it('SP-10 rejects an invalid voucher version', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...voucherPromotion(),
          voucherVersion: 0,
        }),
      ).toThrow(ConflictException);
    });

    it('SP-11 rejects mixed voucher and membership metadata', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...voucherPromotion(),
          membershipTier: 'VIP',
        }),
      ).toThrow(ConflictException);
    });

    it('SP-12 accepts a valid MEMBER snapshot', () => {
      expect(
        readOrderPromotionSnapshot(
          memberPromotion(),
        ),
      ).toEqual(memberPromotion());
    });

    it('SP-13 rejects a missing membership profile', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...memberPromotion(),
          memberProfileId: null,
        }),
      ).toThrow(ConflictException);
    });

    it('SP-14 rejects a voucher code in a MEMBER snapshot', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...memberPromotion(),
          voucherCode: 'FORHER10',
        }),
      ).toThrow(ConflictException);
    });

    it('SP-15 rejects a birthday year in MEMBER', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...memberPromotion(),
          birthdayYear: 2026,
        }),
      ).toThrow(ConflictException);
    });

    it('SP-16 rejects BIRTHDAY without its cycle year', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...memberPromotion(),
          promotionType: 'BIRTHDAY',
        }),
      ).toThrow(ConflictException);
    });

    it('SP-17 accepts a structurally valid birthday snapshot', () => {
      const birthday = {
        ...memberPromotion(),
        promotionType: 'BIRTHDAY',
        promotionPercent: 20,
        promotionDiscount: 140_000,
        birthdayYear: 2026,
      };

      expect(
        readOrderPromotionSnapshot(birthday),
      ).toEqual(birthday);
    });

    it.each([
      -1,
      101,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      '10',
    ])('SP-18 rejects invalid promotion percent: %p', (promotionPercent) => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...voucherPromotion(),
          promotionPercent,
        }),
      ).toThrow(ConflictException);
    });

    it('SP-19 rejects an invalid phone number', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...makePromotion(),
          address: {
            ...makePromotion().address,
            phone: '123',
          },
        }),
      ).toThrow(ConflictException);
    });

    it('SP-20 rejects an empty shipping address', () => {
      expect(() =>
        readOrderPromotionSnapshot({
          ...makePromotion(),
          address: {
            ...makePromotion().address,
            addressLine: '  ',
          },
        }),
      ).toThrow(ConflictException);
    });
  });

  describe('snapshot totals and consistency', () => {
    it('ST-01 validates a complete NONE snapshot', () => {
      expect(
        validateOrderSnapshot(makeInput()),
      ).toMatchObject({
        subtotal: 700_000,
        merchandiseSubtotal: 700_000,
        discountAmount: 0,
        shippingFee: 30_000,
        totalAmount: 730_000,
      });
    });

    it.each([
      'subtotal',
      'discountAmount',
      'shippingFee',
      'totalAmount',
    ] as const)(
      'ST-02 rejects inconsistent stored %s',
      (field) => {
        const input = makeInput();

        expect(() =>
          validateOrderSnapshot({
            ...input,
            [field]: input[field] + 1,
          }),
        ).toThrow(ConflictException);
      },
    );

    it('ST-03 rejects inconsistent merchandise subtotal', () => {
      expect(() =>
        validateOrderSnapshot({
          ...makeInput(),
          promotionSnapshot: {
            ...makePromotion(),
            merchandiseSubtotal: 699_999,
          },
        }),
      ).toThrow(ConflictException);
    });

    it('ST-04 rejects inconsistent product discount', () => {
      expect(() =>
        validateOrderSnapshot({
          ...makeInput(),
          promotionSnapshot: {
            ...makePromotion(),
            productDiscountAmount: 10,
          },
        }),
      ).toThrow(ConflictException);
    });

    it('ST-05 rejects a source mismatch', () => {
      expect(() =>
        validateOrderSnapshot({
          ...makeInput(),
          source: 'CART',
        }),
      ).toThrow(ConflictException);
    });

    it('ST-06 rejects multiple BUY_NOW items', () => {
      expect(() =>
        validateOrderSnapshot({
          ...makeInput(),
          itemsSnapshot: [
            makeItem(),
            {
              ...makeItem(),
              id: '2',
              variantId: '2',
            },
          ],
        }),
      ).toThrow(ConflictException);
    });

    it('ST-07 validates voucher discounts', () => {
      expect(
        validateOrderSnapshot({
          ...makeInput(),
          promotionSnapshot: voucherPromotion(),
          discountAmount: 70_000,
          totalAmount: 660_000,
        }),
      ).toMatchObject({
        discountAmount: 70_000,
        totalAmount: 660_000,
      });
    });

    it('ST-08 accepts a capped voucher discount', () => {
      expect(
        validateOrderSnapshot({
          ...makeInput(),
          promotionSnapshot: {
            ...voucherPromotion(),
            promotionDiscount: 50_000,
          },
          discountAmount: 50_000,
          totalAmount: 680_000,
        }),
      ).toMatchObject({
        discountAmount: 50_000,
        totalAmount: 680_000,
      });
    });

    it('ST-09 rejects voucher discounts above the rate', () => {
      expect(() =>
        validateOrderSnapshot({
          ...makeInput(),
          promotionSnapshot: {
            ...voucherPromotion(),
            promotionDiscount: 70_001,
          },
          discountAmount: 70_001,
          totalAmount: 659_999,
        }),
      ).toThrow(ConflictException);
    });

    it('ST-10 validates MEMBER discounts', () => {
      expect(
        validateOrderSnapshot({
          ...makeInput(),
          promotionSnapshot: memberPromotion(),
          discountAmount: 105_000,
          totalAmount: 625_000,
        }),
      ).toMatchObject({
        discountAmount: 105_000,
        totalAmount: 625_000,
      });
    });

    it('ST-11 validates membership discounts on full-price items only', () => {
      const discounted = {
        ...makeItem(),
        discountPercent: 10,
        unitPrice: 315_000,
        lineTotal: 630_000,
      };

      const fullPrice = {
        ...makeItem(),
        id: '2',
        variantId: '2',
        quantity: 1,
        lineTotal: 350_000,
      };

      const input = {
        source: 'CART',
        itemsSnapshot: [
          discounted,
          fullPrice,
        ],
        promotionSnapshot: {
          ...memberPromotion(),
          source: 'CART',
          merchandiseSubtotal: 980_000,
          productDiscountAmount: 70_000,
          promotionDiscount: 52_500,
        },
        subtotal: 1_050_000,
        discountAmount: 122_500,
        shippingFee: 30_000,
        totalAmount: 957_500,
      };

      expect(
        validateOrderSnapshot(input),
      ).toMatchObject({
        merchandiseSubtotal: 980_000,
        discountAmount: 122_500,
        totalAmount: 957_500,
      });

      expect(() =>
        validateOrderSnapshot({
          ...input,
          promotionSnapshot: {
            ...input.promotionSnapshot,
            promotionDiscount: 147_000,
          },
          discountAmount: 217_000,
          totalAmount: 863_000,
        }),
      ).toThrow(ConflictException);
    });

    it('ST-12 rejects membership without full-price items', () => {
      expect(() =>
        validateOrderSnapshot({
          ...makeInput(),
          itemsSnapshot: [
            {
              ...makeItem(),
              discountPercent: 10,
              unitPrice: 315_000,
              lineTotal: 630_000,
            },
          ],
          promotionSnapshot: {
            ...memberPromotion(),
            promotionDiscount: 0,
            productDiscountAmount: 70_000,
            merchandiseSubtotal: 630_000,
          },
          discountAmount: 70_000,
          totalAmount: 660_000,
        }),
      ).toThrow(ConflictException);
    });

    it('ST-13 validates a simulated confirmed birthday discount', () => {
      expect(
        validateOrderSnapshot({
          ...makeInput(),
          promotionSnapshot: {
            ...memberPromotion(),
            promotionType: 'BIRTHDAY',
            promotionPercent: 20,
            promotionDiscount: 140_000,
            birthdayYear: 2026,
          },
          discountAmount: 140_000,
          totalAmount: 590_000,
        }),
      ).toMatchObject({
        discountAmount: 140_000,
        totalAmount: 590_000,
      });
    });

    it('ST-14 does not modify the supplied snapshot', () => {
      const input = makeInput();

      const before = JSON.stringify(input);

      validateOrderSnapshot(input);

      expect(
        JSON.stringify(input),
      ).toBe(before);
    });

    it('ST-15 rejects discounts above merchandise subtotal', () => {
      expect(() =>
        validateOrderSnapshot({
          ...makeInput(),
          promotionSnapshot: {
            ...voucherPromotion(),
            promotionPercent: 100,
            promotionDiscount: 700_001,
          },
        }),
      ).toThrow(ConflictException);
    });
  });


  describe('complete shipping snapshot', () => {
    it('PSA-01 preserves all validated shipping fields', () => {
      const input = makeInput();

      input.promotionSnapshot.address = {
        ...input.promotionSnapshot.address,
        ward: 'Ben Thanh',
        district: 'District 1',
        postalCode: '700000',
      };

      const result = validateOrderSnapshot(input);

      expect(result.promotion.address).toEqual({
        recipientName: 'Local Customer',
        phone: '0901234567',
        addressLine: 'Local test address',
        email: 'customer@example.test',
        province: 'TP.HCM',
        ward: 'Ben Thanh',
        district: 'District 1',
        postalCode: '700000',
      });

      expect(result.totalAmount).toBe(730_000);
    });

    it.each([
      'email',
      'province',
    ] as const)(
      'PSA-02 rejects a legacy snapshot missing %s',
      (field) => {
        const promotion = makePromotion();

        const address = {
          ...promotion.address,
          [field]: undefined,
        };

        expect(() =>
          readOrderPromotionSnapshot({
            ...promotion,
            address,
          }),
        ).toThrow(ConflictException);
      },
    );

    it.each([
      null,
      '',
      'invalid-email',
      'customer@',
      123,
    ])(
      'PSA-03 rejects invalid snapshot email: %p',
      (email) => {
        const promotion = makePromotion();

        expect(() =>
          readOrderPromotionSnapshot({
            ...promotion,
            address: {
              ...promotion.address,
              email,
            },
          }),
        ).toThrow(ConflictException);
      },
    );

    it.each([
      null,
      '',
      '   ',
      123,
      'a'.repeat(101),
    ])(
      'PSA-04 rejects invalid snapshot province: %p',
      (province) => {
        const promotion = makePromotion();

        expect(() =>
          readOrderPromotionSnapshot({
            ...promotion,
            address: {
              ...promotion.address,
              province,
            },
          }),
        ).toThrow(ConflictException);
      },
    );

    it('PSA-05 normalizes omitted optional shipping fields to null', () => {
      const promotion = makePromotion();

      const result = readOrderPromotionSnapshot({
        ...promotion,
        address: {
          recipientName: promotion.address.recipientName,
          phone: promotion.address.phone,
          addressLine: promotion.address.addressLine,
          email: promotion.address.email,
          province: promotion.address.province,
        },
      });

      expect(result.address).toMatchObject({
        ward: null,
        district: null,
        postalCode: null,
      });
    });

    it.each([
      ['ward', 'a'.repeat(101)],
      ['district', 'a'.repeat(101)],
      ['postalCode', 'a'.repeat(11)],
      ['ward', '   '],
      ['district', 123],
    ])(
      'PSA-06 rejects invalid optional shipping field %s',
      (field, value) => {
        const promotion = makePromotion();

        expect(() =>
          readOrderPromotionSnapshot({
            ...promotion,
            address: {
              ...promotion.address,
              [field]: value,
            },
          }),
        ).toThrow(ConflictException);
      },
    );

    it('PSA-07 does not mutate persisted shipping data', () => {
      const input = makeInput();

      const before = JSON.stringify(input);

      const result = validateOrderSnapshot(input);

      expect(JSON.stringify(input)).toBe(before);

      expect(result.promotion.address.email)
        .toBe('customer@example.test');

      expect(result.promotion.address.province)
        .toBe('TP.HCM');
    });

    it('PSA-08 preserves pending birthday rejection', () => {
      const promotion = makePromotion();

      expect(() =>
        readOrderPromotionSnapshot({
          ...promotion,
          promotionType: 'BIRTHDAY',
          requiresVerification: true,
        }),
      ).toThrow(UnprocessableEntityException);
    });

    it('PSA-09 never derives province from free-form addressLine', () => {
      const promotion = makePromotion();

      expect(() =>
        readOrderPromotionSnapshot({
          ...promotion,
          address: {
            ...promotion.address,
            province: undefined,
            addressLine: '12 Nguyen Trai, TP.HCM',
          },
        }),
      ).toThrow(ConflictException);
    });
  });

});
