import {
  ConflictException,
  ExecutionContext,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
  UnprocessableEntityException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import request from 'supertest';

import { RolesGuard } from '../../../common/guards/roles.guard';
import { validationExceptionFactory } from '../../../common/errors/api-error';
import { TransformResponseInterceptor } from '../../../common/interceptors/transform-response.interceptor';

import { CheckoutQuoteController } from './checkout-quote.controller';
import { CheckoutQuoteApplicationService } from './checkout-quote-application.service';

const validRequest = {
  checkoutContextId: '9',
  address: {
    recipientName: 'Customer M06 Test',
    phone: '0901234567',
    addressLine: 'Ho Chi Minh City',
    province: 'TP.HCM',
  },
  paymentMethod: 'COD',
  promotionType: 'NONE',
};

const quoteResult = {
  id: '11',
  checkoutContextId: '9',
  items: [
    {
      id: '2',
      variantId: '2',
      productId: '1',
      productName: 'M06 Test Product',
      slug: 'm06-test-product',
      images: [],
      color: {
        id: '1',
        name: 'Red',
        hex: '#FF0000',
      },
      size: {
        code: 'M',
        label: 'M',
      },
      sku: 'M06TEST01',
      quantity: 2,
      selected: true,
      originalUnitPrice: 350_000,
      discountPercent: 0,
      unitPrice: 350_000,
      lineTotal: 700_000,
      availableQuantity: 5,
      eligible: true,
      availability: 'AVAILABLE',
      ineligibleReason: null,
    },
  ],
  subtotal: 700_000,
  discountAmount: 0,
  shippingFee: 30_000,
  totalAmount: 730_000,
  currency: 'VND',
  promotionType: 'NONE',
  promotionPercent: 0,
  requiresVerification: false,
};

describe('M06 CheckoutQuoteController HTTP', () => {
  let app: INestApplication;

  const applicationMock = {
    create: jest.fn(),
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CheckoutQuoteController],
      providers: [
        {
          provide: CheckoutQuoteApplicationService,
          useValue: applicationMock,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();

    app.setGlobalPrefix('api/v1');

    // Test-only authentication simulation.
    // This guard is never registered in the real application.
    app.useGlobalGuards(
      {
        canActivate(context: ExecutionContext): boolean {
          const req = context.switchToHttp().getRequest<{
            headers: Record<string, string | undefined>;
            user?: {
              id: number;
              role: UserRole;
            };
          }>();

          const role = req.headers['x-test-role'];

          if (
            role !== UserRole.CUSTOMER &&
            role !== UserRole.STAFF
          ) {
            throw new UnauthorizedException();
          }

          req.user = {
            id: 7,
            role,
          };

          return true;
        },
      },
      new RolesGuard(moduleRef.get(Reflector)),
    );

    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        exceptionFactory: validationExceptionFactory,
      }),
    );

    app.useGlobalInterceptors(
      new TransformResponseInterceptor(),
    );

    await app.init();
  });

  beforeEach(() => {
    applicationMock.create.mockReset();
    applicationMock.create.mockResolvedValue(quoteResult);
  });

  afterAll(async () => {
    if (app) {
      await app.close();
    }
  });

  function postQuote(role?: UserRole) {
    const req = request(app.getHttpServer())
      .post('/api/v1/checkout/quotes');

    return role
      ? req.set('x-test-role', role)
      : req;
  }

  it('CTL-01 returns HTTP 200 for valid customer request', async () => {
    const response = await postQuote(UserRole.CUSTOMER)
      .send(validRequest)
      .expect(200);

    expect(response.body).toEqual({
      data: quoteResult,
      traceId: expect.any(String),
    });

    expect(applicationMock.create)
      .toHaveBeenCalledTimes(1);

    expect(applicationMock.create)
      .toHaveBeenCalledWith(
        7,
        expect.objectContaining(validRequest),
      );
  });

  it('CTL-02 rejects unauthenticated request', async () => {
    await postQuote()
      .send(validRequest)
      .expect(401);

    expect(applicationMock.create)
      .not.toHaveBeenCalled();
  });

  it('CTL-03 rejects staff access', async () => {
    await postQuote(UserRole.STAFF)
      .send(validRequest)
      .expect(403);

    expect(applicationMock.create)
      .not.toHaveBeenCalled();
  });

  it('CTL-04 rejects invalid context ID', async () => {
    await postQuote(UserRole.CUSTOMER)
      .send({
        ...validRequest,
        checkoutContextId: '0',
      })
      .expect(400);

    expect(applicationMock.create)
      .not.toHaveBeenCalled();
  });

  it('CTL-05 rejects client supplied total amount', async () => {
    await postQuote(UserRole.CUSTOMER)
      .send({
        ...validRequest,
        totalAmount: 1,
      })
      .expect(400);

    expect(applicationMock.create)
      .not.toHaveBeenCalled();
  });

  it('CTL-06 propagates context not found', async () => {
    applicationMock.create.mockRejectedValueOnce(
      new NotFoundException('Context not found'),
    );

    await postQuote(UserRole.CUSTOMER)
      .send(validRequest)
      .expect(404);
  });

  it('CTL-07 propagates checkout conflict', async () => {
    applicationMock.create.mockRejectedValueOnce(
      new ConflictException('Insufficient stock'),
    );

    await postQuote(UserRole.CUSTOMER)
      .send(validRequest)
      .expect(409);
  });

  it('CTL-08 propagates business rule violation', async () => {
    applicationMock.create.mockRejectedValueOnce(
      new UnprocessableEntityException('Invalid promotion'),
    );

    await postQuote(UserRole.CUSTOMER)
      .send(validRequest)
      .expect(422);
  });

  it.each([
    undefined,
    null,
    '',
    ' ',
    123,
    'a'.repeat(101),
  ])('HTTP-ADDR-01 rejects an invalid province: %p', async (province) => {
    await postQuote(UserRole.CUSTOMER)
      .send({
        ...validRequest,
        address: {
          ...validRequest.address,
          province,
        },
      })
      .expect(400);

    expect(applicationMock.create)
      .not.toHaveBeenCalled();
  });

  it('HTTP-ADDR-02 rejects a client supplied shipping email', async () => {
    await postQuote(UserRole.CUSTOMER)
      .send({
        ...validRequest,
        address: {
          ...validRequest.address,
          email: 'other@example.test',
        },
      })
      .expect(400);

    expect(applicationMock.create)
      .not.toHaveBeenCalled();
  });

  it('HTTP-ADDR-03 forwards structured shipping fields', async () => {
    const body = {
      ...validRequest,
      address: {
        ...validRequest.address,
        ward: 'Ben Thanh',
        district: 'District 1',
        postalCode: '700000',
      },
    };

    await postQuote(UserRole.CUSTOMER)
      .send(body)
      .expect(200);

    expect(applicationMock.create)
      .toHaveBeenCalledTimes(1);

    expect(applicationMock.create)
      .toHaveBeenCalledWith(
        7,
        expect.objectContaining({
          address: expect.objectContaining(body.address),
        }),
      );
  });

  it('HTTP-ADDR-04 rejects an oversized recipient name', async () => {
    await postQuote(UserRole.CUSTOMER)
      .send({
        ...validRequest,
        address: {
          ...validRequest.address,
          recipientName: 'a'.repeat(151),
        },
      })
      .expect(400);

    expect(applicationMock.create)
      .not.toHaveBeenCalled();
  });

  it('HTTP-ADDR-05 rejects an oversized address line', async () => {
    await postQuote(UserRole.CUSTOMER)
      .send({
        ...validRequest,
        address: {
          ...validRequest.address,
          addressLine: 'a'.repeat(256),
        },
      })
      .expect(400);

    expect(applicationMock.create)
      .not.toHaveBeenCalled();
  });

});
