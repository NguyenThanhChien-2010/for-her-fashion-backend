import { ConflictException } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { Prisma } from '@prisma/client';

import { CommonModule } from '../../common/common.module';
import { PrismaService } from '../prisma/prisma.service';
import { CheckoutQuoteApplicationService } from './checkout/checkout-quote-application.service';
import { CheckoutQuoteService } from './checkout/checkout-quote.service';
import { IdempotencyService } from '../../common/services/idempotency.service';
import { OrderDuplicateGuard } from './placement/idempotency/order-duplicate.guard';
import { OrderPlacementApplicationService } from './placement/order-placement-application.service';
import { OrderPlacementValidationService } from './placement/order-placement-validation.service';
import { OrdersModule } from './orders.module';
import { OrderPersistenceService } from './persistence/order-persistence.service';
import { OrderInventoryIntegrationService } from './inventory/order-inventory-integration.service';
import { OrderPromotionIntegrationService } from './promotion/order-promotion-integration.service';
import { OrderOutboxIntegrationService } from './outbox/order-outbox-integration.service';
import { OrderCreatedEventService } from './outbox/order-created-event.service';
import { OrderCreationOrchestrationService } from './placement/order-creation-orchestration.service';
import { OrderCreationMetadataService } from './placement/order-creation-metadata.service';
import { OrderCreationApplicationService } from './placement/order-creation-application.service';

const request = {
  checkoutContextId: '9',
  address: {
    recipientName: 'Customer M06 Test',
    phone: '0901234567',
    addressLine: 'Ho Chi Minh City',
    province: 'TP.HCM',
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

  it('DI-02 resolves internal placement providers', () => {
    const orders = moduleRef.select(OrdersModule);

    expect(orders.get(OrderDuplicateGuard, { strict: true }))
      .toBeInstanceOf(OrderDuplicateGuard);
    expect(orders.get(OrderPlacementValidationService, { strict: true }))
      .toBeInstanceOf(OrderPlacementValidationService);
    expect(orders.get(OrderPlacementApplicationService, { strict: true }))
      .toBeInstanceOf(OrderPlacementApplicationService);
    expect(moduleRef.get(IdempotencyService))
      .toBeInstanceOf(IdempotencyService);
    expect(prismaMock.$connect).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('DI-03 uses the injected Common Idempotency provider', async () => {
    const placement = moduleRef.select(OrdersModule).get(
      OrderPlacementApplicationService,
      { strict: true },
    );
    const common = moduleRef.get(IdempotencyService);
    const response = { id: '25' };
    const execute = jest.spyOn(common, 'execute').mockResolvedValue(response);
    const operation = jest.fn();

    await expect(placement.execute({
      userId: 7,
      idempotencyKey: 'di-placement-0001',
      input: {
        quoteId: '11',
        confirmedTotalAmount: 730_000,
        confirmed: true,
      },
    }, operation)).resolves.toEqual(response);

    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute).toHaveBeenCalledWith(
      '7',
      'di-placement-0001',
      'orders.create',
      expect.any(Function),
      expect.stringMatching(/^[a-f0-9]{64}$/),
      { isolationLevel: 'ReadCommitted' },
    );
    expect(operation).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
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


  it('DI-04 resolves OrderPersistenceService from OrdersModule', () => {
    const persistence = moduleRef
      .select(OrdersModule)
      .get(OrderPersistenceService, {
        strict: true,
      });

    expect(persistence).toBeInstanceOf(
      OrderPersistenceService,
    );

    expect(typeof persistence.create).toBe(
      'function',
    );
  });



  it('DI-05 resolves OrderInventoryIntegrationService with M03 dependency', () => {
    const integration = moduleRef
      .select(OrdersModule)
      .get(OrderInventoryIntegrationService, {
        strict: true,
      });

    expect(integration).toBeInstanceOf(
      OrderInventoryIntegrationService,
    );

    expect(typeof integration.createAndDeduct).toBe(
      'function',
    );
  });



  it('DI-06 resolves OrderPromotionIntegrationService with M09 dependency', () => {
    const promotion = moduleRef
      .select(OrdersModule)
      .get(OrderPromotionIntegrationService, {
        strict: true,
      });

    expect(promotion).toBeInstanceOf(
      OrderPromotionIntegrationService,
    );

    expect(typeof promotion.apply).toBe(
      'function',
    );
  });


  it('DI-07 resolves both order creation outbox providers', () => {
    const scoped = moduleRef.select(OrdersModule);
    const sync = scoped.get(OrderOutboxIntegrationService, { strict: true });
    const event = scoped.get(OrderCreatedEventService, { strict: true });
    expect(sync).toBeInstanceOf(OrderOutboxIntegrationService);
    expect(event).toBeInstanceOf(OrderCreatedEventService);
    expect(typeof sync.enqueueForNewOrder).toBe('function');
    expect(typeof event.record).toBe('function');
  });

  it('DI-08 resolves order creation orchestration with all dependencies', () => {
    const scoped = moduleRef.select(OrdersModule);

    const orchestration = scoped.get(
      OrderCreationOrchestrationService,
      { strict: true },
    );

    expect(orchestration).toBeInstanceOf(
      OrderCreationOrchestrationService,
    );

    expect(typeof orchestration.execute).toBe('function');

    expect(scoped.get(OrderInventoryIntegrationService, {
      strict: true,
    })).toBeInstanceOf(OrderInventoryIntegrationService);

    expect(scoped.get(OrderPromotionIntegrationService, {
      strict: true,
    })).toBeInstanceOf(OrderPromotionIntegrationService);

    expect(scoped.get(OrderOutboxIntegrationService, {
      strict: true,
    })).toBeInstanceOf(OrderOutboxIntegrationService);

    expect(scoped.get(OrderCreatedEventService, {
      strict: true,
    })).toBeInstanceOf(OrderCreatedEventService);

    expect(prismaMock.$connect).not.toHaveBeenCalled();

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('DI-09 resolves order creation metadata', () => {
    const scoped = moduleRef.select(OrdersModule);

    const metadata = scoped.get(
      OrderCreationMetadataService,
      { strict: true },
    );

    expect(metadata).toBeInstanceOf(
      OrderCreationMetadataService,
    );

    expect(typeof metadata.resolve).toBe('function');

    expect(prismaMock.$connect).not.toHaveBeenCalled();

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('DI-10 resolves the complete order creation application', () => {
    const scoped = moduleRef.select(OrdersModule);

    const creation = scoped.get(
      OrderCreationApplicationService,
      { strict: true },
    );

    expect(creation).toBeInstanceOf(
      OrderCreationApplicationService,
    );

    expect(typeof creation.create).toBe('function');

    expect(
      scoped.get(OrderPlacementApplicationService, {
        strict: true,
      }),
    ).toBeInstanceOf(
      OrderPlacementApplicationService,
    );

    expect(
      scoped.get(OrderCreationOrchestrationService, {
        strict: true,
      }),
    ).toBeInstanceOf(
      OrderCreationOrchestrationService,
    );

    expect(
      scoped.get(OrderCreationMetadataService, {
        strict: true,
      }),
    ).toBeInstanceOf(
      OrderCreationMetadataService,
    );

    expect(prismaMock.$connect).not.toHaveBeenCalled();

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('DI-11 uses the injected placement boundary for replay', async () => {
    const scoped = moduleRef.select(OrdersModule);

    const creation = scoped.get(
      OrderCreationApplicationService,
      { strict: true },
    );

    const placement = scoped.get(
      OrderPlacementApplicationService,
      { strict: true },
    );

    const orchestration = scoped.get(
      OrderCreationOrchestrationService,
      { strict: true },
    );

    const metadata = scoped.get(
      OrderCreationMetadataService,
      { strict: true },
    );

    const replayResponse = {
      id: '25',
      code: 'FH-DI-TEST-0001',
      totalAmount: 730_000,
    };

    const executePlacement = jest
      .spyOn(placement, 'execute')
      .mockResolvedValue(replayResponse);

    const executeOrchestration = jest
      .spyOn(orchestration, 'execute');

    const resolveMetadata = jest
      .spyOn(metadata, 'resolve');

    const command = {
      userId: 7,
      idempotencyKey: 'di-order-create-0001',
      input: {
        quoteId: '11',
        confirmedTotalAmount: 730_000,
        confirmed: true,
      },
    };

    await expect(
      creation.create(command),
    ).resolves.toEqual(replayResponse);

    expect(executePlacement).toHaveBeenCalledTimes(1);

    expect(executePlacement).toHaveBeenCalledWith(
      command,
      expect.any(Function),
    );

    expect(executeOrchestration).not.toHaveBeenCalled();

    expect(resolveMetadata).not.toHaveBeenCalled();

    expect(prismaMock.$connect).not.toHaveBeenCalled();

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });
});
