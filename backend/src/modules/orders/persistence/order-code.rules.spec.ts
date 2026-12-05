import {
  formatOrderCodeDate,
  generateOrderCode,
  ORDER_CODE_MAX_LENGTH,
} from './order-code.rules';

describe('M06 Order Code Rules', () => {
  it('OC-01 generates an FH order code', () => {
    const code = generateOrderCode(
      new Date('2026-12-05T09:00:00.000Z'),
    );

    expect(code).toMatch(
      /^FH20261205[0-9A-F]{16}$/,
    );
  });

  it('OC-02 respects the Prisma code length', () => {
    const code = generateOrderCode();

    expect(code).toHaveLength(26);

    expect(code.length).toBeLessThanOrEqual(
      ORDER_CODE_MAX_LENGTH,
    );
  });

  it('OC-03 uses the Vietnam calendar date', () => {
    expect(
      formatOrderCodeDate(
        new Date('2026-12-05T17:00:00.000Z'),
      ),
    ).toBe('20261206');
  });

  it('OC-04 preserves the date before local midnight', () => {
    expect(
      formatOrderCodeDate(
        new Date('2026-12-05T16:59:59.999Z'),
      ),
    ).toBe('20261205');
  });

  it('OC-05 handles the local year boundary', () => {
    expect(
      formatOrderCodeDate(
        new Date('2026-12-31T17:00:00.000Z'),
      ),
    ).toBe('20270101');
  });

  it('OC-06 preserves zero-padded month and day', () => {
    expect(
      formatOrderCodeDate(
        new Date('2026-01-02T00:00:00.000Z'),
      ),
    ).toBe('20260102');
  });

  it('OC-07 rejects an invalid date', () => {
    expect(() =>
      generateOrderCode(new Date(NaN)),
    ).toThrow(RangeError);
  });

  it('OC-08 does not mutate the supplied date', () => {
    const createdAt =
      new Date('2026-12-05T09:00:00.000Z');

    const originalTime = createdAt.getTime();

    generateOrderCode(createdAt);

    expect(createdAt.getTime()).toBe(
      originalTime,
    );
  });

  it('OC-09 generates a sample of distinct codes', () => {
    const createdAt =
      new Date('2026-12-05T09:00:00.000Z');

    const codes = Array.from(
      { length: 2000 },
      () => generateOrderCode(createdAt),
    );

    expect(new Set(codes).size).toBe(
      codes.length,
    );
  });

  it('OC-10 uses uppercase ASCII characters', () => {
    const code = generateOrderCode();

    expect(code).toMatch(
      /^FH[0-9]{8}[0-9A-F]{16}$/,
    );
  });
});
