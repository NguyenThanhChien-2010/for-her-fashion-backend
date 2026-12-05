import {
  BadRequestException,
} from '@nestjs/common';

import {
  createHash,
} from 'node:crypto';

import {
  buildOrderIdempotencyIdentity,
  createOrderRequestIdentity,
  readOrderIdempotencyKey,
} from './order-idempotency.identity';

import type {
  OrderCreateDto,
} from '../dto/order-create.dto';

describe('M06 Order Idempotency Identity', () => {
  const userId = 7;

  const key = 'm06-order-create-0001';

  const request: OrderCreateDto = {
    quoteId: '13',
    confirmedTotalAmount: 730_000,
    confirmed: true,
  };

  describe('idempotency key validation', () => {
    it.each([
      'm06-order-create-0001',
      '550e8400-e29b-41d4-a716-446655440000',
      'ORDER_123:retry.1',
      'a'.repeat(16),
      'a'.repeat(128),
    ])('IK-01 accepts valid key: %s', (value) => {
      expect(
        readOrderIdempotencyKey(value),
      ).toBe(value);
    });

    it.each([
      undefined,
      null,
      123,
      true,
      {},
      [],
      ['key-a', 'key-b'],
    ])('IK-02 rejects non-string key: %p', (value) => {
      expect(() =>
        readOrderIdempotencyKey(value),
      ).toThrow(BadRequestException);
    });

    it.each([
      '',
      ' ',
      '   ',
      'a',
      'a'.repeat(15),
      'a'.repeat(129),
    ])('IK-03 rejects invalid key length: %p', (value) => {
      expect(() =>
        readOrderIdempotencyKey(value),
      ).toThrow(BadRequestException);
    });

    it.each([
      ' order-key-000001',
      'order-key-000001 ',
      'order-key value-000001',
      'order-key\tvalue-000001',
      'order-key\nvalue-000001',
      'order-key\rvalue-000001',
      'order-key\u0000value-000001',
      'order-key\u007fvalue-000001',
      'order-key-a,order-key-b',
      'order-key-a, order-key-b',
      'order-key-000001-\u0111',
      'order-key-000001\n',
      'order-key-000001\r',
      'order-key-000001\r\n',
      'order-key-000001,',
    ])('IK-04 rejects invalid key characters: %p', (value) => {
      expect(() =>
        readOrderIdempotencyKey(value),
      ).toThrow(BadRequestException);
    });

    it('IK-05 preserves key case exactly', () => {
      expect(
        readOrderIdempotencyKey('Order-ABC-000001'),
      ).toBe('Order-ABC-000001');
    });
  });

  describe('request identity validation', () => {
    it('RI-01 normalizes an omitted note to null', () => {
      expect(
        createOrderRequestIdentity(request),
      ).toEqual({
        quoteId: '13',
        confirmedTotalAmount: 730_000,
        confirmed: true,
        note: null,
      });
    });

    it('RI-02 preserves an explicitly empty note', () => {
      expect(
        createOrderRequestIdentity({
          ...request,
          note: '',
        }).note,
      ).toBe('');
    });

    it('RI-03 preserves note whitespace', () => {
      const note = '  Local order note  ';

      expect(
        createOrderRequestIdentity({
          ...request,
          note,
        }).note,
      ).toBe(note);
    });

    it('RI-04 accepts a note of exactly 500 characters', () => {
      const note = 'a'.repeat(500);

      expect(
        createOrderRequestIdentity({
          ...request,
          note,
        }).note,
      ).toBe(note);
    });

    it('RI-05 rejects an oversized note', () => {
      expect(() =>
        createOrderRequestIdentity({
          ...request,
          note: 'a'.repeat(501),
        }),
      ).toThrow(BadRequestException);
    });

    it.each([
      '',
      '0',
      '-1',
      '01',
      '1.5',
      '2147483648',
    ])('RI-06 rejects invalid quote ID: %p', (quoteId) => {
      expect(() =>
        createOrderRequestIdentity({
          ...request,
          quoteId,
        }),
      ).toThrow(BadRequestException);
    });

    it.each([
      -1,
      1.5,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      1_000_000_000_000,
    ])('RI-07 rejects invalid amount: %p', (confirmedTotalAmount) => {
      expect(() =>
        createOrderRequestIdentity({
          ...request,
          confirmedTotalAmount,
        }),
      ).toThrow(BadRequestException);
    });

    it.each([
      'true',
      1,
      null,
      undefined,
    ])('RI-08 rejects non-boolean confirmation: %p', (confirmed) => {
      const invalidRequest = {
        ...request,
        confirmed,
      } as unknown as OrderCreateDto;

      expect(() =>
        createOrderRequestIdentity(
          invalidRequest,
        ),
      ).toThrow(BadRequestException);
    });

    it.each([
      null,
      123,
      true,
      {},
      [],
    ])('RI-09 rejects an invalid note: %p', (note) => {
      const invalidRequest = {
        ...request,
        note,
      } as unknown as OrderCreateDto;

      expect(() =>
        createOrderRequestIdentity(
          invalidRequest,
        ),
      ).toThrow(BadRequestException);
    });

    it('RI-10 preserves false for later business validation', () => {
      expect(
        createOrderRequestIdentity({
          ...request,
          confirmed: false,
        }).confirmed,
      ).toBe(false);
    });

    it.each([
      0,
      999_999_999_999,
    ])('RI-11 accepts valid amount boundary: %p', (confirmedTotalAmount) => {
      expect(
        createOrderRequestIdentity({
          ...request,
          confirmedTotalAmount,
        }).confirmedTotalAmount,
      ).toBe(confirmedTotalAmount);
    });
  });

  describe('request hash and customer scope', () => {
    it('IH-01 builds the order placement identity', () => {
      const result =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          request,
        );

      expect(result).toMatchObject({
        subjectKey: '7',
        scope: 'orders.create',
        key,
        request: {
          quoteId: '13',
          confirmedTotalAmount: 730_000,
          confirmed: true,
          note: null,
        },
      });

      expect(result.requestHash)
        .toMatch(/^[a-f0-9]{64}$/);
    });

    it('IH-02 produces the SHA-256 hash of the canonical request', () => {
      const expected = createHash('sha256')
        .update(
          JSON.stringify({
            quoteId: '13',
            confirmedTotalAmount: 730_000,
            confirmed: true,
            note: null,
          }),
        )
        .digest('hex');

      const result =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          request,
        );

      expect(result.requestHash)
        .toBe(expected);
    });

    it('IH-03 produces the same hash for repeated requests', () => {
      const first =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          request,
        );

      const second =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          { ...request },
        );

      expect(first.requestHash)
        .toBe(second.requestHash);
    });

    it('IH-04 ignores the original JSON property order', () => {
      const reordered = {
        confirmed: true,
        confirmedTotalAmount: 730_000,
        quoteId: '13',
      };

      const first =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          request,
        );

      const second =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          reordered,
        );

      expect(first.requestHash)
        .toBe(second.requestHash);
    });

    it.each([
      {
        quoteId: '14',
      },
      {
        confirmedTotalAmount: 730_001,
      },
      {
        confirmed: false,
      },
      {
        note: 'Changed note',
      },
    ])('IH-05 changes the hash for a changed request: %p', (change) => {
      const first =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          request,
        );

      const second =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          {
            ...request,
            ...change,
          },
        );

      expect(first.requestHash)
        .not.toBe(second.requestHash);
    });

    it('IH-06 separates an empty note from an omitted note', () => {
      const first =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          request,
        );

      const second =
        buildOrderIdempotencyIdentity(
          userId,
          key,
          {
            ...request,
            note: '',
          },
        );

      expect(first.requestHash)
        .not.toBe(second.requestHash);
    });

    it('IH-07 separates customers by subjectKey', () => {
      const first =
        buildOrderIdempotencyIdentity(
          7,
          key,
          request,
        );

      const second =
        buildOrderIdempotencyIdentity(
          8,
          key,
          request,
        );

      expect(first.subjectKey)
        .not.toBe(second.subjectKey);

      expect(first.requestHash)
        .toBe(second.requestHash);
    });

    it('IH-08 keeps request hash independent of the key', () => {
      const first =
        buildOrderIdempotencyIdentity(
          userId,
          'order-key-000001',
          request,
        );

      const second =
        buildOrderIdempotencyIdentity(
          userId,
          'order-key-000002',
          request,
        );

      expect(first.key)
        .not.toBe(second.key);

      expect(first.requestHash)
        .toBe(second.requestHash);
    });

    it.each([
      0,
      -1,
      1.5,
      2_147_483_648,
      Number.NaN,
    ])('IH-09 rejects an invalid customer ID: %p', (id) => {
      expect(() =>
        buildOrderIdempotencyIdentity(
          id,
          key,
          request,
        ),
      ).toThrow(BadRequestException);
    });

    it('IH-10 does not mutate the request', () => {
      const input = Object.freeze({
        ...request,
        note: '  Keep this note  ',
      });

      const before = JSON.stringify(input);

      buildOrderIdempotencyIdentity(
        userId,
        key,
        input,
      );

      expect(JSON.stringify(input))
        .toBe(before);
    });

    it('IH-11 rejects missing keys when building identity', () => {
      expect(() =>
        buildOrderIdempotencyIdentity(
          userId,
          undefined,
          request,
        ),
      ).toThrow(BadRequestException);
    });
  });
});
