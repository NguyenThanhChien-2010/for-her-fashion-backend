import 'reflect-metadata';

import {
  plainToInstance,
} from 'class-transformer';

import {
  validateSync,
} from 'class-validator';

import {
  CheckoutQuoteDto,
} from './checkout-quote.dto';

describe('M06 Checkout Shipping Address DTO', () => {
  const request = {
    checkoutContextId: '12',

    address: {
      recipientName: 'Local Customer',
      phone: '0901234567',
      addressLine: '12 Nguyen Trai',
      province: 'TP.HCM',
    },

    paymentMethod: 'COD',
    promotionType: 'NONE',
  };

  function validateAddress(
    address: Record<string, unknown>,
  ) {
    return validateSync(
      plainToInstance(
        CheckoutQuoteDto,
        {
          ...request,
          address,
        },
      ),
      {
        whitelist: true,
        forbidNonWhitelisted: true,
      },
    );
  }

  it('AD-01 accepts a structured checkout address', () => {
    expect(
      validateAddress(request.address),
    ).toEqual([]);
  });

  it('AD-02 accepts all optional shipping fields', () => {
    expect(
      validateAddress({
        ...request.address,
        ward: 'Ben Thanh',
        district: 'District 1',
        postalCode: '700000',
      }),
    ).toEqual([]);
  });

  it('AD-03 accepts null optional shipping fields', () => {
    expect(
      validateAddress({
        ...request.address,
        ward: null,
        district: null,
        postalCode: null,
      }),
    ).toEqual([]);
  });

  it('AD-04 rejects a missing required province', () => {
    expect(
      validateAddress({
        recipientName: 'Local Customer',
        phone: '0901234567',
        addressLine: '12 Nguyen Trai',
      }).length,
    ).toBeGreaterThan(0);
  });

  it.each([
    null,
    undefined,
    '',
    ' ',
    123,
    [],
    {},
  ])('AD-13 rejects an invalid required province: %p', (province) => {
    const errors = validateAddress({
      ...request.address,
      province,
    });

    expect(errors.length).toBeGreaterThan(0);

    expect(
      errors.find((error) => error.property === 'address')?.children,
    ).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          property: 'province',
        }),
      ]),
    );
  });

  it('AD-14 accepts Vietnamese address text', () => {
    expect(
      validateAddress({
        ...request.address,
        recipientName: 'Nguy\u1ec5n An',
        province: 'Th\u00e0nh ph\u1ed1 H\u1ed3 Ch\u00ed Minh',
        ward: 'B\u1ebfn Th\u00e0nh',
      }),
    ).toEqual([]);
  });

  it.each([
    ['recipientName', 150],
    ['addressLine', 255],
    ['province', 100],
    ['ward', 100],
    ['district', 100],
    ['postalCode', 10],
  ] as const)(
    'AD-05 accepts the maximum length for %s',
    (field, limit) => {
      expect(
        validateAddress({
          ...request.address,
          [field]: 'a'.repeat(limit),
        }),
      ).toEqual([]);
    },
  );

  it.each([
    ['recipientName', 151],
    ['addressLine', 256],
    ['province', 101],
    ['ward', 101],
    ['district', 101],
    ['postalCode', 11],
  ] as const)(
    'AD-06 rejects an oversized %s',
    (field, length) => {
      expect(
        validateAddress({
          ...request.address,
          [field]: 'a'.repeat(length),
        }).length,
      ).toBeGreaterThan(0);
    },
  );

  it.each([
    'province',
    'ward',
    'district',
    'postalCode',
  ] as const)(
    'AD-07 rejects blank %s',
    (field) => {
      expect(
        validateAddress({
          ...request.address,
          [field]: '   ',
        }).length,
      ).toBeGreaterThan(0);
    },
  );

  it.each([
    'province',
    'ward',
    'district',
    'postalCode',
  ] as const)(
    'AD-08 rejects numeric %s',
    (field) => {
      expect(
        validateAddress({
          ...request.address,
          [field]: 123,
        }).length,
      ).toBeGreaterThan(0);
    },
  );

  it('AD-09 rejects client supplied email', () => {
    expect(
      validateAddress({
        ...request.address,
        email: 'other@example.test',
      }).length,
    ).toBeGreaterThan(0);
  });

  it('AD-10 rejects client supplied database columns', () => {
    expect(
      validateAddress({
        ...request.address,
        shipProvince: 'TP.HCM',
      }).length,
    ).toBeGreaterThan(0);
  });

  it('AD-11 accepts an international phone', () => {
    expect(
      validateAddress({
        ...request.address,
        phone: '+84901234567',
      }),
    ).toEqual([]);
  });

  it.each([
    '',
    '123',
    '090ABC4567',
    '1234567890123456',
  ])(
    'AD-12 rejects invalid phone: %p',
    (phone) => {
      expect(
        validateAddress({
          ...request.address,
          phone,
        }).length,
      ).toBeGreaterThan(0);
    },
  );
});
