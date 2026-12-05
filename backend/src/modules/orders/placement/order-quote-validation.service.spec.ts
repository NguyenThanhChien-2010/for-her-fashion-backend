import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';

import { Prisma } from '@prisma/client';

import {
  OrderQuoteValidationService,
} from './order-quote-validation.service';

describe('M06 OrderQuoteValidationService', () => {
  let service: OrderQuoteValidationService;

  const findFirst = jest.fn();
  const createOrder = jest.fn();
  const updateInventory = jest.fn();
  const createBirthdayUsage = jest.fn();
  const createOutbox = jest.fn();

  const tx = {
    checkoutQuote: {
      findFirst,
    },
    order: {
      create: createOrder,
    },
    inventory: {
      update: updateInventory,
    },
    birthdayUsage: {
      create: createBirthdayUsage,
    },
    syncOutbox: {
      create: createOutbox,
    },
  } as unknown as Prisma.TransactionClient;

  const userId = 7;

  const request = {
    quoteId: '13',
    confirmedTotalAmount: 730_000,
    confirmed: true,
  };

  function makeQuote() {
    const expiresAt = new Date(
      Date.now() + 60_000,
    );

    return {
      id: 13,
      contextId: 12,
      subtotal: new Prisma.Decimal(700_000),
      discountAmount: new Prisma.Decimal(0),
      shippingFee: new Prisma.Decimal(30_000),
      totalAmount: new Prisma.Decimal(730_000),
      promotionSnapshot: {
        snapshotVersion: 1,
        promotionType: 'NONE',
        promotionPercent: 0,
        promotionDiscount: 0,
        requiresVerification: false,
      },
      itemsSnapshot: [],
      expiresAt,
      createdAt: new Date(),
      context: {
        id: 12,
        userId,
        source: 'BUY_NOW',
        items: [],
        expiresAt,
        version: 1,
        createdAt: new Date(),
      },
      order: null,
    };
  }

  beforeEach(() => {
    jest.resetAllMocks();

    service = new OrderQuoteValidationService();

    findFirst.mockResolvedValue(makeQuote());
  });

  afterEach(() => {
    expect(createOrder).not.toHaveBeenCalled();

    expect(updateInventory).not.toHaveBeenCalled();

    expect(createBirthdayUsage).not.toHaveBeenCalled();

    expect(createOutbox).not.toHaveBeenCalled();
  });

  it('QV-01 accepts a quote passing basic validation', async () => {
    const quote = makeQuote();

    findFirst.mockResolvedValue(quote);

    await expect(
      service.validate(tx, userId, request),
    ).resolves.toBe(quote);

    expect(findFirst).toHaveBeenCalledTimes(1);
  });

  it('QV-02 scopes lookup to the authenticated customer', async () => {
    await service.validate(tx, userId, request);

    expect(findFirst).toHaveBeenCalledWith({
      where: {
        id: 13,
        context: {
          userId,
        },
      },
      include: {
        context: true,
        order: {
          select: {
            id: true,
          },
        },
      },
    });
  });

  it.each([
    '',
    '0',
    '-1',
    '01',
    '1.5',
    'abc',
    '2147483648',
  ])('QV-03 rejects invalid quote ID: %p', async (quoteId) => {
    await expect(
      service.validate(
        tx,
        userId,
        {
          ...request,
          quoteId,
        },
      ),
    ).rejects.toBeInstanceOf(
      BadRequestException,
    );

    expect(findFirst).not.toHaveBeenCalled();
  });

  it('QV-04 rejects an unconfirmed order request', async () => {
    await expect(
      service.validate(
        tx,
        userId,
        {
          ...request,
          confirmed: false,
        },
      ),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );

    expect(findFirst).not.toHaveBeenCalled();
  });

  it.each([
    -1,
    1.5,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1_000_000_000_000,
  ])(
    'QV-05 rejects invalid confirmation amount: %p',
    async (confirmedTotalAmount) => {
      await expect(
        service.validate(
          tx,
          userId,
          {
            ...request,
            confirmedTotalAmount,
          },
        ),
      ).rejects.toBeInstanceOf(
        BadRequestException,
      );

      expect(findFirst).not.toHaveBeenCalled();
    },
  );

  it('QV-06 hides a missing or inaccessible quote', async () => {
    findFirst.mockResolvedValue(null);

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('QV-07 rejects an inconsistent ownership result', async () => {
    const quote = makeQuote();

    findFirst.mockResolvedValue({
      ...quote,
      context: {
        ...quote.context,
        userId: 99,
      },
    });

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('QV-08 rejects a quote already used by an order', async () => {
    findFirst.mockResolvedValue({
      ...makeQuote(),
      order: {
        id: 25,
      },
    });

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('QV-09 rejects an expired quote', async () => {
    findFirst.mockResolvedValue({
      ...makeQuote(),
      expiresAt: new Date(Date.now() - 1),
    });

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('QV-10 rejects an expired checkout context', async () => {
    const quote = makeQuote();

    findFirst.mockResolvedValue({
      ...quote,
      context: {
        ...quote.context,
        expiresAt: new Date(Date.now() - 1),
      },
    });

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('QV-11 rejects an unsupported context source', async () => {
    const quote = makeQuote();

    findFirst.mockResolvedValue({
      ...quote,
      context: {
        ...quote.context,
        source: 'UNKNOWN',
      },
    });

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it('QV-12 accepts a CART checkout source', async () => {
    const quote = makeQuote();

    const cartQuote = {
      ...quote,
      context: {
        ...quote.context,
        source: 'CART',
      },
    };

    findFirst.mockResolvedValue(cartQuote);

    await expect(
      service.validate(tx, userId, request),
    ).resolves.toBe(cartQuote);
  });

  it.each([
    729_999,
    730_001,
    0,
  ])(
    'QV-13 rejects a different confirmed total: %p',
    async (confirmedTotalAmount) => {
      await expect(
        service.validate(
          tx,
          userId,
          {
            ...request,
            confirmedTotalAmount,
          },
        ),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it.each([
    '-1',
    '1.5',
    '1000000000000',
  ])('QV-14 rejects invalid stored amount: %p', async (amount) => {
    findFirst.mockResolvedValue({
      ...makeQuote(),
      totalAmount: new Prisma.Decimal(amount),
    });

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBeInstanceOf(
      ConflictException,
    );
  });

  it.each([
    null,
    [],
    'INVALID',
    123,
  ])(
    'QV-15 rejects a malformed promotion snapshot: %p',
    async (promotionSnapshot) => {
      findFirst.mockResolvedValue({
        ...makeQuote(),
        promotionSnapshot,
      });

      await expect(
        service.validate(tx, userId, request),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it.each([
    {},
    { requiresVerification: null },
    { requiresVerification: 'false' },
  ])(
    'QV-16 rejects an invalid verification flag: %p',
    async (promotionSnapshot) => {
      findFirst.mockResolvedValue({
        ...makeQuote(),
        promotionSnapshot,
      });

      await expect(
        service.validate(tx, userId, request),
      ).rejects.toBeInstanceOf(
        ConflictException,
      );
    },
  );

  it('QV-17 rejects a birthday quote awaiting verification', async () => {
    const quote = makeQuote();

    findFirst.mockResolvedValue({
      ...quote,
      promotionSnapshot: {
        ...quote.promotionSnapshot,
        promotionType: 'BIRTHDAY',
        requiresVerification: true,
      },
    });

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBeInstanceOf(
      UnprocessableEntityException,
    );
  });

  it('QV-18 propagates database errors without writes', async () => {
    const error = new Error(
      'Database read failed',
    );

    findFirst.mockRejectedValue(error);

    await expect(
      service.validate(tx, userId, request),
    ).rejects.toBe(error);
  });


  describe('quote reconfirmation error contract', () => {
    async function expectConflict(
      field: string,
      input = request,
    ): Promise<void> {
      await expect(
        service.validate(tx, userId, input),
      ).rejects.toMatchObject({
        status: 409,
        response: {
          code: 'CONFLICT',
          message: expect.any(String) as string,
          details: [
            {
              field,
              message: expect.any(String) as string,
            },
          ],
        },
      });

      expect(findFirst).toHaveBeenCalledTimes(1);
    }

    it('QR-01 identifies a quote already used by an order', async () => {
      findFirst.mockResolvedValue({
        ...makeQuote(),
        order: {
          id: 25,
        },
      });

      await expectConflict('quote.order');
    });

    it('QR-02 identifies an expired quote', async () => {
      findFirst.mockResolvedValue({
        ...makeQuote(),
        expiresAt: new Date(Date.now() - 1),
      });

      await expectConflict('quote.expiresAt');
    });

    it('QR-03 identifies an expired checkout context', async () => {
      const quote = makeQuote();

      findFirst.mockResolvedValue({
        ...quote,
        context: {
          ...quote.context,
          expiresAt: new Date(Date.now() - 1),
        },
      });

      await expectConflict('context.expiresAt');
    });

    it('QR-04 identifies an unsupported checkout source', async () => {
      const quote = makeQuote();

      findFirst.mockResolvedValue({
        ...quote,
        context: {
          ...quote.context,
          source: 'INVALID',
        },
      });

      await expectConflict('context.source');
    });

    it('QR-05 identifies an invalid stored quote total', async () => {
      findFirst.mockResolvedValue({
        ...makeQuote(),
        totalAmount: new Prisma.Decimal(-1),
      });

      await expectConflict('quote.totalAmount');
    });

    it('QR-06 requires reconfirmation when the total differs', async () => {
      await expectConflict(
        'confirmedTotalAmount',
        {
          ...request,
          confirmedTotalAmount:
            request.confirmedTotalAmount + 1,
        },
      );
    });

    it('QR-07 identifies an invalid promotion snapshot', async () => {
      findFirst.mockResolvedValue({
        ...makeQuote(),
        promotionSnapshot: null,
      });

      await expectConflict('promotionSnapshot');
    });

    it('QR-08 identifies an invalid verification flag', async () => {
      const quote = makeQuote();

      findFirst.mockResolvedValue({
        ...quote,
        promotionSnapshot: {
          ...quote.promotionSnapshot,
          requiresVerification: 'false',
        },
      });

      await expectConflict(
        'promotionSnapshot.requiresVerification',
      );
    });

    it('QR-09 preserves the 422 pending verification contract', async () => {
      const quote = makeQuote();

      findFirst.mockResolvedValue({
        ...quote,
        promotionSnapshot: {
          ...quote.promotionSnapshot,
          promotionType: 'BIRTHDAY',
          requiresVerification: true,
        },
      });

      await expect(
        service.validate(tx, userId, request),
      ).rejects.toMatchObject({
        status: 422,
        response: {
          code: 'BUSINESS_RULE_VIOLATION',
          message:
            'Ưu đãi đang chờ xác minh. Vui lòng kiểm tra lại báo giá.',
          details: [
            {
              field: 'promotionSnapshot.requiresVerification',
              message: 'Ưu đãi chưa được xác minh.',
            },
          ],
        },
      });
    });

    it('QR-10 does not disclose another customer quote', async () => {
      const quote = makeQuote();

      findFirst.mockResolvedValue({
        ...quote,
        context: {
          ...quote.context,
          userId: userId + 1,
        },
      });

      await expect(
        service.validate(tx, userId, request),
      ).rejects.toMatchObject({
        status: 404,
        response: {
          code: 'NOT_FOUND',
          message: 'Không tìm thấy báo giá thanh toán.',
        },
      });
    });

    it('QR-11 preserves explicit customer confirmation', async () => {
      await expect(
        service.validate(
          tx,
          userId,
          {
            ...request,
            confirmed: false,
          },
        ),
      ).rejects.toMatchObject({
        status: 422,
        response: {
          code: 'BUSINESS_RULE_VIOLATION',
          message: 'Khách hàng chưa xác nhận đặt hàng.',
        },
      });

      expect(findFirst).not.toHaveBeenCalled();
    });
  });

});
