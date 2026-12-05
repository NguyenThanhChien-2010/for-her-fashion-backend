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
import { OrderCreationController } from './order-creation.controller';
import { OrderCreationApplicationService } from './order-creation-application.service';

const input = { quoteId: '11', confirmedTotalAmount: 380000, confirmed: true };
const key = 'M06-http-test-key-0001';
const result = { id: '42', status: 'AWAITING_PAYMENT' };

describe('M06 OrderCreationController HTTP boundary', () => {
  let app: INestApplication;
  const application = { create: jest.fn() };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [OrderCreationController],
      providers: [{ provide: OrderCreationApplicationService, useValue: application }],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalGuards({
      canActivate(context: ExecutionContext): boolean {
        const req = context.switchToHttp().getRequest<{
          headers: Record<string, string | undefined>;
          user?: { id: number; role: UserRole };
        }>();
        const role = req.headers['x-test-role'];
        if (role !== UserRole.CUSTOMER && role !== UserRole.STAFF && role !== UserRole.ADMIN) {
          throw new UnauthorizedException();
        }
        req.user = { id: 7, role };
        return true;
      },
    }, new RolesGuard(moduleRef.get(Reflector)));
    app.useGlobalPipes(new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: validationExceptionFactory,
    }));
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    await app.init();
  });

  beforeEach(() => {
    application.create.mockReset();
    application.create.mockResolvedValue(result);
  });
  afterAll(async () => { if (app) await app.close(); });

  function post(role: UserRole | null = UserRole.CUSTOMER, header: string | null = key) {
    const req = request(app.getHttpServer()).post('/api/v1/orders');
    if (role !== null) req.set('x-test-role', role);
    if (header !== null) req.set('Idempotency-Key', header);
    return req;
  }

  it('returns 201 envelope and forwards authenticated identity and key', async () => {
    const response = await post().send(input).expect(201);
    expect(response.body).toEqual({ data: result, traceId: expect.any(String) });
    expect(application.create).toHaveBeenCalledTimes(1);
    expect(application.create).toHaveBeenCalledWith({
      userId: 7, idempotencyKey: key, input: expect.objectContaining(input),
    });
  });

  it('forwards optional note', async () => {
    await post().send({ ...input, note: 'test note' }).expect(201);
    expect(application.create).toHaveBeenCalledWith({
      userId: 7, idempotencyKey: key,
      input: expect.objectContaining({ ...input, note: 'test note' }),
    });
  });

  it('rejects unauthenticated requests', async () => {
    await post(null).send(input).expect(401);
    expect(application.create).not.toHaveBeenCalled();
  });

  it.each([UserRole.STAFF, UserRole.ADMIN])('rejects role %s', async (role) => {
    await post(role).send(input).expect(403);
    expect(application.create).not.toHaveBeenCalled();
  });

  it.each([null, '', 'short', 'a'.repeat(129), 'invalid key 123456789', `${key},${key}`])(
    'rejects invalid idempotency key %p', async (header) => {
      await post(UserRole.CUSTOMER, header).send(input).expect(400);
      expect(application.create).not.toHaveBeenCalled();
    },
  );

  it.each([
    { quoteId: '0' }, { confirmedTotalAmount: -1 },
    { confirmedTotalAmount: '380000' }, { confirmed: 'true' },
    { note: null }, { userId: 99 }, { paymentMethod: 'COD' },
  ])('rejects invalid or untrusted body %p', async (patch) => {
    await post().send({ ...input, ...patch }).expect(400);
    expect(application.create).not.toHaveBeenCalled();
  });

  it('delegates confirmed=false to the business service', async () => {
    application.create.mockRejectedValueOnce(new UnprocessableEntityException('Confirmation required'));
    await post().send({ ...input, confirmed: false }).expect(422);
    expect(application.create).toHaveBeenCalledTimes(1);
  });

  it.each([
    [new NotFoundException('Quote not found'), 404],
    [new ConflictException('Concurrent request; retry with the same key'), 409],
    [new UnprocessableEntityException('Business rule violation'), 422],
  ] as const)('propagates application error %p', async (error, status) => {
    application.create.mockRejectedValueOnce(error);
    await post().send(input).expect(status);
    expect(application.create).toHaveBeenCalledTimes(1);
  });
});
