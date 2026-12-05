import {
  ExecutionContext,
  INestApplication,
  NotFoundException,
  UnauthorizedException,
  ValidationPipe,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { UserRole } from '@prisma/client';
import request from 'supertest';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { validationExceptionFactory } from '../../../common/errors/api-error';
import { TransformResponseInterceptor } from '../../../common/interceptors/transform-response.interceptor';
import { CustomerOrdersController } from './customer-orders.controller';
import { CustomerOrderListService } from './customer-order-list.service';
import { CustomerOrderDetailService } from './customer-order-detail.service';
import { CustomerOrderHistoryService } from './customer-order-history.service';

const root = '/api/v1/me/orders';
const page = { items: [], pagination: { page: 1, limit: 20, total: 0 } };
const order = { id: '42' };
const routes = [root, `${root}/42`, `${root}/42/history`];

describe('M06 customer tracking HTTP boundary', () => {
  let app: INestApplication;
  const list = jest.fn();
  const detail = jest.fn();
  const history = jest.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [CustomerOrdersController],
      providers: [
        { provide: CustomerOrderListService, useValue: { list } },
        { provide: CustomerOrderDetailService, useValue: { detail } },
        { provide: CustomerOrderHistoryService, useValue: { history } },
      ],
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
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true,
      transform: true, exceptionFactory: validationExceptionFactory }));
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    await app.init();
  });
  beforeEach(() => {
    list.mockReset().mockResolvedValue(page);
    detail.mockReset().mockResolvedValue(order);
    history.mockReset().mockResolvedValue(page);
  });
  afterAll(async () => { if (app) await app.close(); });
  function get(path: string, role: UserRole | null = UserRole.CUSTOMER) {
    const req = request(app.getHttpServer()).get(path);
    if (role !== null) req.set('x-test-role', role);
    return req;
  }
  function noCalls() {
    expect(list).not.toHaveBeenCalled();
    expect(detail).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
  }
  it('lists with defaults and authenticated identity', async () => {
    const res = await get(root).expect(200);
    expect(res.body).toEqual({ data: page, traceId: expect.any(String) });
    expect(list).toHaveBeenCalledWith(7, expect.objectContaining({ page: 1, limit: 20 }));
  });
  it('transforms list pagination', async () => {
    await get(`${root}?page=2&limit=3`).expect(200);
    expect(list).toHaveBeenCalledWith(7, expect.objectContaining({ page: 2, limit: 3 }));
  });
  it('routes detail with string ID', async () => {
    const res = await get(routes[1]).expect(200);
    expect(res.body).toEqual({ data: order, traceId: expect.any(String) });
    expect(detail).toHaveBeenCalledWith(7, '42');
    expect(history).not.toHaveBeenCalled();
  });
  it('routes history with pagination', async () => {
    const res = await get(`${routes[2]}?page=2&limit=5`).expect(200);
    expect(res.body).toEqual({ data: page, traceId: expect.any(String) });
    expect(history).toHaveBeenCalledWith(7, '42', expect.objectContaining({ page: 2, limit: 5 }));
    expect(detail).not.toHaveBeenCalled();
  });
  it.each(routes)('rejects unauthenticated %s', async path => {
    await get(path, null).expect(401); noCalls();
  });
  it.each(routes.flatMap(path => [UserRole.ADMIN, UserRole.STAFF].map(role => [path, role] as const)))('rejects %s for %s', async (path, role) => {
    await get(path, role).expect(403); noCalls();
  });
  it.each([`${root}?userId=99`, `${root}?page=0`, `${root}?limit=101`, `${root}?status=DELIVERED`, `${root}/0`, `${root}/01`, `${root}/2147483648`, `${root}/0/history`, `${routes[2]}?userId=99`, `${routes[2]}?page=1e2`])('rejects invalid request %s', async path => {
    await get(path).expect(400); noCalls();
  });
  it('propagates inaccessible detail', async () => {
    detail.mockRejectedValueOnce(new NotFoundException());
    await get(routes[1]).expect(404);
  });
  it('propagates inaccessible history', async () => {
    history.mockRejectedValueOnce(new NotFoundException());
    await get(routes[2]).expect(404);
  });
});
