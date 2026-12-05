import {
  BadRequestException,
  ConflictException,
} from '@nestjs/common';

import {
  buildOrderShippingAddress,
  readOrderShippingAddress,
  toOrderShippingColumns,
} from './order-shipping-address.rules';

describe('M06 Order Shipping Address Rules', () => {
  const email = 'customer@example.test';

  function makeAddress() {
    return {
      recipientName: 'Local Customer',
      phone: '0901234567',
      addressLine: '12 Nguyen Trai',
      province: 'TP.HCM',
    };
  }

  it('SA-01 builds an address using the account email', () => {
    expect(
      buildOrderShippingAddress(
        makeAddress(),
        email,
      ),
    ).toEqual({
      ...makeAddress(),
      email,
      ward: null,
      district: null,
      postalCode: null,
    });
  });

  it('SA-02 preserves optional address components', () => {
    expect(
      buildOrderShippingAddress(
        {
          ...makeAddress(),
          ward: 'Ben Thanh',
          district: 'District 1',
          postalCode: '700000',
        },
        email,
      ),
    ).toMatchObject({
      ward: 'Ben Thanh',
      district: 'District 1',
      postalCode: '700000',
    });
  });

  it('SA-03 normalizes surrounding whitespace', () => {
    const result = buildOrderShippingAddress(
      {
        ...makeAddress(),
        recipientName: '  Local Customer  ',
        addressLine: '  12 Nguyen Trai  ',
        province: '  TP.HCM  ',
        ward: '  Ben Thanh  ',
      },
      email,
    );

    expect(result).toMatchObject({
      recipientName: 'Local Customer',
      addressLine: '12 Nguyen Trai',
      province: 'TP.HCM',
      ward: 'Ben Thanh',
    });
  });

  it.each([
    null,
    undefined,
    [],
    'invalid',
    123,
  ])('SA-04 rejects invalid address objects: %p', (value) => {
    expect(() =>
      buildOrderShippingAddress(
        value,
        email,
      ),
    ).toThrow(BadRequestException);
  });

  it.each([
    'recipientName',
    'phone',
    'addressLine',
    'province',
  ] as const)(
    'SA-05 rejects missing required field: %s',
    (field) => {
      expect(() =>
        buildOrderShippingAddress(
          {
            ...makeAddress(),
            [field]: undefined,
          },
          email,
        ),
      ).toThrow(BadRequestException);
    },
  );

  it.each([
    '',
    ' ',
    '123',
    '090ABC4567',
    '01234567890123456',
    '0901-234-567',
  ])('SA-06 rejects invalid phone: %p', (phone) => {
    expect(() =>
      buildOrderShippingAddress(
        {
          ...makeAddress(),
          phone,
        },
        email,
      ),
    ).toThrow(BadRequestException);
  });

  it('SA-07 accepts an international phone format', () => {
    expect(
      buildOrderShippingAddress(
        {
          ...makeAddress(),
          phone: '+84901234567',
        },
        email,
      ).phone,
    ).toBe('+84901234567');
  });

  it.each([
    null,
    undefined,
    '',
    ' ',
    'invalid-email',
    'customer@',
    123,
  ])('SA-08 rejects invalid account email: %p', (value) => {
    expect(() =>
      buildOrderShippingAddress(
        makeAddress(),
        value,
      ),
    ).toThrow(BadRequestException);
  });

  it('SA-09 rejects a client supplied email', () => {
    expect(() =>
      buildOrderShippingAddress(
        {
          ...makeAddress(),
          email: 'other@example.test',
        },
        email,
      ),
    ).toThrow(BadRequestException);
  });

  it.each([
    ['recipientName', 150],
    ['addressLine', 255],
    ['province', 100],
    ['ward', 100],
    ['district', 100],
    ['postalCode', 10],
  ] as const)(
    'SA-10 accepts maximum length for %s',
    (field, limit) => {
      expect(
        buildOrderShippingAddress(
          {
            ...makeAddress(),
            [field]: 'a'.repeat(limit),
          },
          email,
        )[field],
      ).toHaveLength(limit);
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
    'SA-11 rejects oversized field: %s',
    (field, length) => {
      expect(() =>
        buildOrderShippingAddress(
          {
            ...makeAddress(),
            [field]: 'a'.repeat(length),
          },
          email,
        ),
      ).toThrow(BadRequestException);
    },
  );

  it.each([
    'ward',
    'district',
    'postalCode',
  ] as const)(
    'SA-12 rejects blank optional field: %s',
    (field) => {
      expect(() =>
        buildOrderShippingAddress(
          {
            ...makeAddress(),
            [field]: '   ',
          },
          email,
        ),
      ).toThrow(BadRequestException);
    },
  );

  it('SA-13 accepts null optional address components', () => {
    expect(
      buildOrderShippingAddress(
        {
          ...makeAddress(),
          ward: null,
          district: null,
          postalCode: null,
        },
        email,
      ),
    ).toMatchObject({
      ward: null,
      district: null,
      postalCode: null,
    });
  });

  it('SA-14 rejects control characters', () => {
    expect(() =>
      buildOrderShippingAddress(
        {
          ...makeAddress(),
          addressLine: '12\u0000Nguyen Trai',
        },
        email,
      ),
    ).toThrow(BadRequestException);
  });

  it('SA-15 reads a complete persisted snapshot', () => {
    const snapshot = buildOrderShippingAddress(
      makeAddress(),
      email,
    );

    expect(
      readOrderShippingAddress(snapshot),
    ).toEqual(snapshot);
  });

  it('SA-16 rejects a legacy snapshot missing province', () => {
    expect(() =>
      readOrderShippingAddress({
        ...makeAddress(),
        province: undefined,
        email,
      }),
    ).toThrow(ConflictException);
  });

  it('SA-17 rejects a legacy snapshot missing email', () => {
    expect(() =>
      readOrderShippingAddress(
        makeAddress(),
      ),
    ).toThrow(ConflictException);
  });

  it('SA-18 rejects a corrupted snapshot email', () => {
    expect(() =>
      readOrderShippingAddress({
        ...makeAddress(),
        email: 'invalid',
      }),
    ).toThrow(ConflictException);
  });

  it('SA-19 maps all required Prisma Order shipping columns', () => {
    const snapshot = buildOrderShippingAddress(
      {
        ...makeAddress(),
        ward: 'Ben Thanh',
      },
      email,
    );

    expect(
      toOrderShippingColumns(snapshot),
    ).toEqual({
      shipName: 'Local Customer',
      shipPhone: '0901234567',
      shipEmail: email,
      shipAddress: '12 Nguyen Trai',
      shipProvince: 'TP.HCM',
      shipWard: 'Ben Thanh',
      shipDistrict: null,
      shipPostalCode: null,
    });
  });

  it('SA-20 does not mutate the supplied request', () => {
    const input = Object.freeze({
      ...makeAddress(),
    });

    const before = JSON.stringify(input);

    buildOrderShippingAddress(
      input,
      email,
    );

    expect(JSON.stringify(input))
      .toBe(before);
  });

  it('SA-21 rejects email longer than the Prisma limit', () => {
    const longEmail =
      'a'.repeat(64) +
      '@' +
      'b'.repeat(63) +
      '.' +
      'c'.repeat(63) +
      '.com';

    expect(() =>
      buildOrderShippingAddress(
        makeAddress(),
        longEmail,
      ),
    ).toThrow(BadRequestException);
  });

  it('SA-22 does not invent a province from addressLine', () => {
    expect(() =>
      buildOrderShippingAddress(
        {
          recipientName: 'Local Customer',
          phone: '0901234567',
          addressLine: '12 Nguyen Trai, TP.HCM',
        },
        email,
      ),
    ).toThrow(BadRequestException);
  });
});
