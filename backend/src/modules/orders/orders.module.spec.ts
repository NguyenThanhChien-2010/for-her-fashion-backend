import { ConflictException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';

import { CommonModule } from '../../common/common.module';
import { PrismaService } from '../prisma/prisma.service';
import { CheckoutQuoteApplicationService } from './checkout/checkout-quote-application.service';
import { CheckoutQuoteService } from './checkout/checkout-quote.service';
import { OrdersModule } from './orders.module';

const request = {
  checkoutContextId: '9',
  address: {
    recipientName: 'Customer M06 Test',
    phone: '0901234567',
    addressLine: 'Ho Chi Minh City',
  },
  paymentMethod: 'COD',
  promotionType: 'NONE',
} as const;

const quoteResult = {
  id: '11',
  checkoutContextId: '9',
  items: [],
  subtotal: 700_000,
  discountAmount: 0,
  shippingFee: 30_000,
  totalAmount: 730_000,
  currency: 'VND' as const,
  promotionType: 'NONE' as const,
  promotionPercent: 0,
  requiresVerification: false,
};

describe('M06 OrdersModule dependency injection', () => {
  let moduleRef: TestingModule;
  let application: CheckoutQuoteApplicationService;
  let checkout: CheckoutQuoteService;

  const tx = {
    checkoutQuote: {
      create: jest.fn(),
    },
  } as unknown as Prisma.TransactionClient;

  const prismaMock = {
    $connect: jest.fn(),
    $disconnect: jest.fn(),
    $transaction: jest.fn(),
  };

  beforeEach(async () => {
    jest.resetAllMocks();

    prismaMock.$transaction.mockImplementation(
      async (
        callback: (
          client: Prisma.TransactionClient,
        ) => Promise<unknown>,
      ) => callback(tx),
    );

    moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
        }),
        CommonModule,
        OrdersModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    application = moduleRef
      .select(OrdersModule)
      .get(CheckoutQuoteApplicationService, {
        strict: true,
      });

    checkout = moduleRef
      .select(OrdersModule)
      .get(CheckoutQuoteService, {
        strict: true,
      });
  });

  afterEach(async () => {
    jest.restoreAllMocks();

    if (moduleRef) {
      await moduleRef.close();
    }
  });

  it('DI-01 resolves checkout providers', () => {
    expect(application).toBeInstanceOf(
      CheckoutQuoteApplicationService,
    );

    expect(checkout).toBeInstanceOf(
      CheckoutQuoteService,
    );

    expect(moduleRef.get(PrismaService))
      .toBe(prismaMock);

    expect(prismaMock.$connect)
      .not.toHaveBeenCalled();
  });

  it('TX-01 runs checkout with the transaction client', async () => {
    const create = jest
      .spyOn(checkout, 'create')
      .mockResolvedValue(quoteResult);

    await expect(
      application.create(7, request),
    ).resolves.toEqual(quoteResult);

    expect(prismaMock.$transaction)
      .toHaveBeenCalledTimes(1);

    expect(prismaMock.$transaction)
      .toHaveBeenCalledWith(
        expect.any(Function),
        {
          isolationLevel:
            Prisma.TransactionIsolationLevel.RepeatableRead,
        },
      );

    expect(create).toHaveBeenCalledTimes(1);

    expect(create).toHaveBeenCalledWith(
      tx,
      7,
      request,
    );
  });

  it('TX-02 propagates business errors', async () => {
    const error = new ConflictException(
      'Insufficient stock',
    );

    const create = jest
      .spyOn(checkout, 'create')
      .mockRejectedValue(error);

    await expect(
      application.create(7, request),
    ).rejects.toBe(error);

    expect(create).toHaveBeenCalledTimes(1);

    expect(prismaMock.$transaction)
      .toHaveBeenCalledTimes(1);
  });

  it('TX-03 propagates transaction failure', async () => {
    const error = new Error(
      'Database transaction failed',
    );

    prismaMock.$transaction
      .mockRejectedValueOnce(error);

    const create = jest
      .spyOn(checkout, 'create')
      .mockResolvedValue(quoteResult);

    await expect(
      application.create(7, request),
    ).rejects.toBe(error);

    expect(create).not.toHaveBeenCalled();
  });
});
