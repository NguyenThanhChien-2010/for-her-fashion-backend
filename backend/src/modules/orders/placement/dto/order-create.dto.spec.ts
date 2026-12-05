import {
  BadRequestException,
  ValidationPipe,
} from '@nestjs/common';

import { OrderCreateDto } from './order-create.dto';

describe('M06 OrderCreateDto', () => {
  const pipe = new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    transformOptions: {
      enableImplicitConversion: false,
    },
  });

  const validRequest = {
    quoteId: '13',
    confirmedTotalAmount: 730_000,
    confirmed: true,
  };

  function validate(
    input: Record<string, unknown>,
  ): Promise<OrderCreateDto> {
    return pipe.transform(input, {
      type: 'body',
      metatype: OrderCreateDto,
    }) as Promise<OrderCreateDto>;
  }

  it('DTO-01 accepts a valid confirmed order request', async () => {
    const result = await validate(validRequest);

    expect(result).toBeInstanceOf(OrderCreateDto);
    expect(result).toMatchObject(validRequest);
  });

  it('DTO-02 accepts a request without a note', async () => {
    const result = await validate(validRequest);

    expect(result.note).toBeUndefined();
  });

  it('DTO-03 accepts an optional order note', async () => {
    const note = 'Local order test';

    const result = await validate({
      ...validRequest,
      note,
    });

    expect(result.note).toBe(note);
  });

  it('DTO-04 accepts a note with exactly 500 characters', async () => {
    const note = 'a'.repeat(500);

    const result = await validate({
      ...validRequest,
      note,
    });

    expect(result.note).toBe(note);
  });

  it('DTO-05 rejects a note longer than 500 characters', async () => {
    await expect(
      validate({
        ...validRequest,
        note: 'a'.repeat(501),
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    '',
    '0',
    '-1',
    '01',
    '1.5',
    'abc',
    '2147483648',
    13,
    null,
    undefined,
  ])('DTO-06 rejects invalid quoteId: %p', async (quoteId) => {
    await expect(
      validate({
        ...validRequest,
        quoteId,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('DTO-07 accepts the maximum supported Int32 quote ID', async () => {
    const result = await validate({
      ...validRequest,
      quoteId: '2147483647',
    });

    expect(result.quoteId).toBe('2147483647');
  });

  it.each([
    -1,
    1.5,
    '730000',
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1_000_000_000_000,
    null,
    undefined,
  ])(
    'DTO-08 rejects invalid confirmedTotalAmount: %p',
    async (confirmedTotalAmount) => {
      await expect(
        validate({
          ...validRequest,
          confirmedTotalAmount,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it.each([
    0,
    999_999_999_999,
  ])('DTO-09 accepts amount boundary: %p', async (confirmedTotalAmount) => {
    const result = await validate({
      ...validRequest,
      confirmedTotalAmount,
    });

    expect(result.confirmedTotalAmount).toBe(
      confirmedTotalAmount,
    );
  });

  it.each([
    'true',
    'false',
    1,
    0,
    null,
    undefined,
  ])('DTO-10 rejects non-boolean confirmed: %p', async (confirmed) => {
    await expect(
      validate({
        ...validRequest,
        confirmed,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it('DTO-11 accepts false as a boolean for later business validation', async () => {
    const result = await validate({
      ...validRequest,
      confirmed: false,
    });

    expect(result.confirmed).toBe(false);
  });

  it.each([
    null,
    123,
    true,
    {},
    [],
  ])('DTO-12 rejects invalid note: %p', async (note) => {
    await expect(
      validate({
        ...validRequest,
        note,
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it.each([
    ['userId', 99],
    ['totalAmount', 1],
    ['discountAmount', 700_000],
    ['paymentMethod', 'COD'],
    ['promotionType', 'BIRTHDAY'],
    ['birthdayVerification', { status: 'CLEAR' }],
    ['idempotencyKey', 'client-body-key'],
    ['items', []],
    ['address', {}],
    ['status', 'DELIVERED'],
  ])(
    'DTO-13 rejects unauthorized request property: %s',
    async (key, value) => {
      await expect(
        validate({
          ...validRequest,
          [key]: value,
        }),
      ).rejects.toBeInstanceOf(BadRequestException);
    },
  );

  it('DTO-14 preserves the supplied note without implicit conversion', async () => {
    const note = '  Local test note  ';

    const result = await validate({
      ...validRequest,
      note,
    });

    expect(result.note).toBe(note);
  });
});
