import { ConflictException } from '@nestjs/common';

import {
  assertOrderContextMatches,
  readOrderContextLines,
} from './order-context.validator';

import type {
  OrderSnapshotItem,
} from '../snapshot/order-snapshot.types';

describe('M06 Order Context Consistency', () => {
  function makeContextItem() {
    return {
      id: '1',
      variantId: '1',
      quantity: 2,
      selected: true,
      eligible: true,

      originalUnitPrice: 350_000,
      unitPrice: 350_000,
      lineTotal: 700_000,
    };
  }

  function makeQuoteItem(): OrderSnapshotItem {
    return {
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
    };
  }

  describe('context line parsing', () => {
    it('CX-01 extracts only checkout line identity', () => {
      expect(
        readOrderContextLines([
          makeContextItem(),
        ]),
      ).toEqual([
        {
          id: '1',
          variantId: '1',
          quantity: 2,
        },
      ]);
    });

    it.each([
      null,
      {},
      [],
      'invalid',
    ])('CX-02 rejects invalid context lists: %p', (value) => {
      expect(() =>
        readOrderContextLines(value),
      ).toThrow(ConflictException);
    });

    it.each([
      null,
      [],
      123,
      'invalid',
    ])('CX-03 rejects invalid context rows: %p', (row) => {
      expect(() =>
        readOrderContextLines([row]),
      ).toThrow(ConflictException);
    });

    it.each([
      '',
      '0',
      '-1',
      '01',
      '2147483648',
      1,
    ])('CX-04 rejects invalid line IDs: %p', (id) => {
      expect(() =>
        readOrderContextLines([
          {
            ...makeContextItem(),
            id,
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
    ])('CX-05 rejects invalid variant IDs: %p', (variantId) => {
      expect(() =>
        readOrderContextLines([
          {
            ...makeContextItem(),
            variantId,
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
      Number.NaN,
    ])('CX-06 rejects invalid quantities: %p', (quantity) => {
      expect(() =>
        readOrderContextLines([
          {
            ...makeContextItem(),
            quantity,
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('CX-07 rejects duplicate context line IDs', () => {
      expect(() =>
        readOrderContextLines([
          makeContextItem(),
          {
            ...makeContextItem(),
            variantId: '2',
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('CX-08 rejects duplicate context variant IDs', () => {
      expect(() =>
        readOrderContextLines([
          makeContextItem(),
          {
            ...makeContextItem(),
            id: '2',
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('CX-09 rejects unselected context items', () => {
      expect(() =>
        readOrderContextLines([
          {
            ...makeContextItem(),
            selected: false,
          },
        ]),
      ).toThrow(ConflictException);
    });

    it('CX-10 rejects ineligible context items', () => {
      expect(() =>
        readOrderContextLines([
          {
            ...makeContextItem(),
            eligible: false,
          },
        ]),
      ).toThrow(ConflictException);
    });
  });

  describe('context and quote matching', () => {
    it('CM-01 accepts an identical BUY_NOW selection', () => {
      expect(() =>
        assertOrderContextMatches(
          'BUY_NOW',
          [makeContextItem()],
          [makeQuoteItem()],
        ),
      ).not.toThrow();
    });

    it('CM-02 accepts a CART line with a separate variant ID', () => {
      expect(() =>
        assertOrderContextMatches(
          'CART',
          [
            {
              ...makeContextItem(),
              id: '100',
            },
          ],
          [
            {
              ...makeQuoteItem(),
              id: '100',
            },
          ],
        ),
      ).not.toThrow();
    });

    it('CM-03 accepts matching lines in a different order', () => {
      const contextA = makeContextItem();

      const contextB = {
        ...makeContextItem(),
        id: '2',
        variantId: '2',
      };

      const quoteA = makeQuoteItem();

      const quoteB = {
        ...makeQuoteItem(),
        id: '2',
        variantId: '2',
      };

      expect(() =>
        assertOrderContextMatches(
          'CART',
          [contextA, contextB],
          [quoteB, quoteA],
        ),
      ).not.toThrow();
    });

    it('CM-04 ignores historical context prices', () => {
      expect(() =>
        assertOrderContextMatches(
          'BUY_NOW',
          [
            {
              ...makeContextItem(),
              originalUnitPrice: 300_000,
              unitPrice: 300_000,
              lineTotal: 600_000,
            },
          ],
          [makeQuoteItem()],
        ),
      ).not.toThrow();
    });

    it('CM-05 rejects a different item quantity', () => {
      expect(() =>
        assertOrderContextMatches(
          'BUY_NOW',
          [makeContextItem()],
          [
            {
              ...makeQuoteItem(),
              quantity: 3,
            },
          ],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-06 rejects a different variant', () => {
      expect(() =>
        assertOrderContextMatches(
          'CART',
          [makeContextItem()],
          [
            {
              ...makeQuoteItem(),
              variantId: '2',
            },
          ],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-07 rejects a different line identifier', () => {
      expect(() =>
        assertOrderContextMatches(
          'CART',
          [makeContextItem()],
          [
            {
              ...makeQuoteItem(),
              id: '2',
            },
          ],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-08 rejects missing quote items', () => {
      expect(() =>
        assertOrderContextMatches(
          'CART',
          [makeContextItem()],
          [],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-09 rejects additional quote items', () => {
      expect(() =>
        assertOrderContextMatches(
          'CART',
          [makeContextItem()],
          [
            makeQuoteItem(),
            {
              ...makeQuoteItem(),
              id: '2',
              variantId: '2',
            },
          ],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-10 rejects duplicate quote variants', () => {
      expect(() =>
        assertOrderContextMatches(
          'CART',
          [
            makeContextItem(),
            {
              ...makeContextItem(),
              id: '2',
              variantId: '2',
            },
          ],
          [
            makeQuoteItem(),
            {
              ...makeQuoteItem(),
              id: '2',
            },
          ],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-11 rejects duplicate quote line identifiers', () => {
      expect(() =>
        assertOrderContextMatches(
          'CART',
          [
            makeContextItem(),
            {
              ...makeContextItem(),
              id: '2',
              variantId: '2',
            },
          ],
          [
            makeQuoteItem(),
            {
              ...makeQuoteItem(),
              variantId: '2',
            },
          ],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-12 rejects multiple BUY_NOW lines', () => {
      expect(() =>
        assertOrderContextMatches(
          'BUY_NOW',
          [
            makeContextItem(),
            {
              ...makeContextItem(),
              id: '2',
              variantId: '2',
            },
          ],
          [
            makeQuoteItem(),
            {
              ...makeQuoteItem(),
              id: '2',
              variantId: '2',
            },
          ],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-13 rejects mismatched BUY_NOW line and variant IDs', () => {
      expect(() =>
        assertOrderContextMatches(
          'BUY_NOW',
          [
            {
              ...makeContextItem(),
              id: '100',
            },
          ],
          [
            {
              ...makeQuoteItem(),
              id: '100',
            },
          ],
        ),
      ).toThrow(ConflictException);
    });

    it('CM-14 does not mutate context or quote data', () => {
      const contextItems = Object.freeze([
        Object.freeze(makeContextItem()),
      ]);

      const quoteItems = Object.freeze([
        Object.freeze(makeQuoteItem()),
      ]);

      const before = JSON.stringify({
        contextItems,
        quoteItems,
      });

      assertOrderContextMatches(
        'BUY_NOW',
        contextItems,
        quoteItems,
      );

      expect(
        JSON.stringify({
          contextItems,
          quoteItems,
        }),
      ).toBe(before);
    });
  });
});
