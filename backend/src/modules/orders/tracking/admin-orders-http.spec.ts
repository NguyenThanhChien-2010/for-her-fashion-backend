import { INestApplication, NotFoundException, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { UserRole, UserStatus } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import request from 'supertest';
import { JwtAuthGuard } from '../../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../../common/guards/roles.guard';
import { validationExceptionFactory } from '../../../common/errors/api-error';
import { TransformResponseInterceptor } from '../../../common/interceptors/transform-response.interceptor';
import { JwtStrategy } from '../../auth/strategies/jwt.strategy';
import { PrismaService } from '../../prisma/prisma.service';
import { AdminOrdersController } from './admin-orders.controller';
import { AdminAccountOrdersController } from './admin-account-orders.controller';
import { AdminOrderListService } from './admin-order-list.service';
import { AdminOrderDetailService } from './admin-order-detail.service';
import { AdminOrderHistoryService } from './admin-order-history.service';
import { AdminAccountOrderListService } from './admin-account-order-list.service';

const root = '/api/v1/admin/orders';
const account = '/api/v1/admin/accounts/2/orders';
const routes = [root, `${root}/42`, `${root}/42/history`, account];
const page = { items: [], pagination: { page: 1, limit: 20, total: 0 } };
const order = { id: '42' };

describe('M06 admin order HTTP security', () => {
  let app: INestApplication;
  let role: UserRole;
  const secret = randomBytes(48).toString('hex');
  const jwt = new JwtService({ secret });
  const list = jest.fn();
  const detail = jest.fn();
  const history = jest.fn();
  const accountList = jest.fn();
  const session = jest.fn();
  const user = jest.fn();
  const services = [list, detail, history, accountList];

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [PassportModule.register({ defaultStrategy: 'jwt' })],
      controllers: [AdminOrdersController, AdminAccountOrdersController],
      providers: [
        { provide: ConfigService, useValue: new ConfigService({ JWT_ACCESS_SECRET: secret }) },
        { provide: PrismaService, useValue: { authSession: { findUnique: session }, user: { findUnique: user } } },
        JwtStrategy,
        { provide: AdminOrderListService, useValue: { list } },
        { provide: AdminOrderDetailService, useValue: { detail } },
        { provide: AdminOrderHistoryService, useValue: { history } },
        { provide: AdminAccountOrderListService, useValue: { list: accountList } },
      ],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    const reflector = moduleRef.get(Reflector);
    app.useGlobalGuards(new JwtAuthGuard(reflector), new RolesGuard(reflector));
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true,
      transform: true, exceptionFactory: validationExceptionFactory }));
    app.useGlobalInterceptors(new TransformResponseInterceptor());
    await app.init();
  });
  beforeEach(() => {
    role = UserRole.ADMIN;
    session.mockReset().mockResolvedValue({ userId: 7, revokedAt: null, expiresAt: new Date(Date.now() + 60000) });
    user.mockReset().mockImplementation(() => Promise.resolve({ id: 7, role, status: UserStatus.ACTIVE, emailVerifiedAt: new Date() }));
    services.forEach(fn => fn.mockReset().mockResolvedValue(page));
    detail.mockResolvedValue(order);
  });
  afterAll(async () => { if (app) await app.close(); });
  function token(claimRole: UserRole = role, expiresIn = 300) {
    return jwt.sign({ sub: '7', sid: '8', email: 'test@example.invalid', role: claimRole, type: 'access' }, { expiresIn });
  }
  function get(path: string, bearer: string | null = token()) {
    const req = request(app.getHttpServer()).get(path);
    if (bearer !== null) req.set('Authorization', `Bearer ${bearer}`);
    return req;
  }
  function noCalls() { services.forEach(fn => expect(fn).not.toHaveBeenCalled()); }

  it.each(routes.flatMap((path, i) => [UserRole.ADMIN, UserRole.STAFF].map(r => [path, i, r] as const)))('allows %s route %i for %s', async (path, i, r) => {
    role = r;
    const res = await get(path).expect(200);
    expect(res.body).toEqual({ data: i === 1 ? order : page, traceId: expect.any(String) });
    const query = expect.objectContaining({ page: 1, limit: 20 });
    const args = i === 0 ? [query] : i === 1 ? ['42'] : [i === 2 ? '42' : '2', query];
    expect(services[i]).toHaveBeenCalledTimes(1);
    expect(services[i]).toHaveBeenCalledWith(...args);
    services.forEach((fn, j) => { if (i !== j) expect(fn).not.toHaveBeenCalled(); });
  });
  it.each(routes)('denies CUSTOMER %s', async path => {
    role = UserRole.CUSTOMER;
    await get(path).expect(403); noCalls();
  });
  it.each(routes)('denies missing JWT %s', async path => {
    await get(path, null).expect(401); noCalls();
  });
  it('uses database role rather than elevated token claim', async () => {
    role = UserRole.CUSTOMER;
    await get(root, token(UserRole.ADMIN)).expect(403); noCalls();
  });
  it('rejects invalid JWT', async () => { await get(root, 'invalid').expect(401); noCalls(); });
  it('rejects expired JWT', async () => { await get(root, token(role, -60)).expect(401); noCalls(); });
  it('rejects revoked session', async () => {
    session.mockResolvedValueOnce({ userId: 7, revokedAt: new Date(), expiresAt: new Date(Date.now() + 60000) });
    await get(root).expect(401); noCalls();
  });
  it('rejects locked account', async () => {
    user.mockResolvedValueOnce({ id: 7, role, status: UserStatus.LOCKED, emailVerifiedAt: new Date() });
    await get(root).expect(401); noCalls();
  });
  it('transforms list filters', async () => {
    await get(`${root}?q=FH&status=DELIVERED&paymentMethod=COD&syncStatus=CONFIRMED&createdFrom=2026-12-01&createdTo=2026-12-02&sort=OLDEST&page=2&limit=3`).expect(200);
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ q: 'FH', status: 'DELIVERED', paymentMethod: 'COD', syncStatus: 'CONFIRMED', createdFrom: '2026-12-01', createdTo: '2026-12-02', sort: 'OLDEST', page: 2, limit: 3 }));
  });
  it.each([`${root}?page=0`, `${root}?limit=101`, `${root}?status=UNKNOWN`, `${root}?userId=2`, `${root}?createdFrom=2026-02-29`, `${root}/0`, `${root}/2147483648`, `${root}/01/history`, `${routes[2]}?page=0`, '/api/v1/admin/accounts/0/orders', `${account}?limit=101`, `${account}?status=DELIVERED`])('rejects invalid input %s', async path => {
    await get(path).expect(400); noCalls();
  });
  it.each([[routes[1], 1], [routes[2], 2], [account, 3]] as const)('propagates not found %s', async (path, i) => {
    services[i].mockRejectedValueOnce(new NotFoundException());
    await get(path).expect(404);
  });
});
