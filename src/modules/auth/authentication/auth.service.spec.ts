/// <reference types="jest" />

import { BadRequestException, ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { AuthTokenType, User, UserRole, UserStatus } from '@prisma/client';
import * as argon2 from 'argon2';
import { AuthService } from './auth.service';

const user = (overrides: Partial<User> = {}): User => ({
  id: 1,
  email: 'a@example.com',
  passwordHash: '',
  fullName: 'Nguyễn An',
  phone: '0901234567',
  role: UserRole.CUSTOMER,
  status: UserStatus.ACTIVE,
  emailVerifiedAt: new Date(),
  lockedReason: null,
  createdBy: null,
  version: 1,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
});

function authTokenRecord(
  type: AuthTokenType,
  overrides: Partial<{
    id: number;
    userId: number;
    usedAt: Date | null;
    revokedAt: Date | null;
    expiresAt: Date;
  }> = {},
) {
  return {
    id: 5,
    userId: 1,
    type,
    usedAt: null,
    revokedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    ...overrides,
  };
}

function authSessionRecord(
  overrides: Partial<{
    id: number;
    userId: number;
    refreshTokenHash: string;
    revokedAt: Date | null;
    rotatedAt: Date | null;
    expiresAt: Date;
    user: User;
  }> = {},
) {
  return {
    id: 10,
    userId: 1,
    refreshTokenHash: 'hash',
    revokedAt: null,
    rotatedAt: null,
    expiresAt: new Date(Date.now() + 60_000),
    user: user(),
    ...overrides,
  };
}

function deps() {
  const tx = {
    user: {
      create: jest.fn(),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      findUnique: jest.fn(),
    },
    memberProfile: { create: jest.fn() },
    authToken: { create: jest.fn(), updateMany: jest.fn().mockResolvedValue({ count: 1 }) },
    authSession: {
      create: jest.fn().mockResolvedValue({ id: 10 }),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 99 }) },
  };
  const prisma = {
    user: { findUnique: jest.fn(), findFirst: jest.fn(), create: jest.fn(), updateMany: jest.fn() },
    authToken: {
      findUnique: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      create: jest.fn(),
    },
    authSession: {
      findUnique: jest.fn(),
      create: jest.fn().mockResolvedValue({ id: 10 }),
      update: jest.fn(),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    auditLog: { create: jest.fn().mockResolvedValue({ id: 99 }) },
    $transaction: jest.fn(async (fn: (x: typeof tx) => Promise<unknown>) => fn(tx)),
  };
  const jwt = {
    sign: jest.fn((payload: object, options?: Record<string, unknown>) =>
      options ? `${JSON.stringify(payload)}|${String(options.expiresIn ?? '')}` : JSON.stringify(payload),
    ),
    verify: jest.fn(),
  };
  const config = {
    get: jest.fn((key: string, fallback?: unknown) => {
      const values: Record<string, string> = {
        JWT_SECRET: 'test-secret-value-32-chars-minimum-x',
        JWT_ACCESS_SECRET: 'access-secret-value-32-chars-minimum-x',
        JWT_REFRESH_SECRET: 'refresh-secret-value-32-chars-minimum',
        JWT_ACCESS_EXPIRES_IN: '15m',
        JWT_REFRESH_EXPIRES_IN: '7d',
        JWT_REMEMBER_ME_EXPIRES_IN: '30d',
      };
      return values[key] ?? fallback;
    }),
    getOrThrow: jest.fn(() => 'test-secret-value-32-chars-minimum-x'),
  };
  const events = { emit: jest.fn() };
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
  return {
    prisma,
    tx,
    jwt,
    config,
    events,
    logger,
    service: new AuthService(
      prisma as never,
      jwt as never,
      config as never,
      events as never,
      logger as never,
    ),
  };
}

describe('AuthService', () => {
  beforeEach(() => jest.restoreAllMocks());

  it('rejects duplicate registration by email', async () => {
    const d = deps();
    d.prisma.user.findFirst.mockResolvedValue({ id: 1 });
    await expect(
      d.service.register({
        email: user().email,
        phone: '0901234567',
        dateOfBirth: '1998-06-15',
        password: 'Password1!',
        fullName: 'A',
        passwordConfirmation: 'Password1!',
      }),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(d.prisma.user.findFirst).toHaveBeenCalledWith({
      where: { OR: [{ email: user().email }, { phone: '0901234567' }] },
      select: { id: true },
    });
  });

  it('creates a PENDING_VERIFICATION account with a VERIFY_EMAIL token', async () => {
    const d = deps();
    d.prisma.user.findFirst.mockResolvedValue(null);
    d.tx.user.create.mockResolvedValue({ id: 2 });
    await expect(
      d.service.register({
        email: 'new@example.com',
        phone: '0901234568',
        dateOfBirth: '1998-06-15',
        password: 'Password1!',
        fullName: 'A',
        passwordConfirmation: 'Password1!',
      }),
    ).resolves.toEqual({
      status: 'PENDING_VERIFICATION',
      message: 'Đăng ký thành công. Vui lòng kiểm tra email để xác thực.',
    });
    expect(d.tx.authToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: AuthTokenType.VERIFY_EMAIL, userId: 2 }),
      }),
    );
    expect(d.tx.user.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ phone: '0901234568' }),
      }),
    );
    expect(d.tx.memberProfile.create).toHaveBeenCalledWith({
      data: { userId: 2, dateOfBirth: new Date('1998-06-15T00:00:00.000Z') },
    });
    expect(d.events.emit).toHaveBeenCalledWith(
      'auth.email_verification',
      expect.objectContaining({ userId: 2, email: 'new@example.com', token: expect.any(String) }),
    );
  });

  it('confirms email by setting emailVerifiedAt and consuming the token', async () => {
    const d = deps();
    d.prisma.authToken.findUnique.mockResolvedValue(authTokenRecord(AuthTokenType.VERIFY_EMAIL));
    await expect(d.service.confirmEmail('raw-token')).resolves.toEqual({
      status: 'COMPLETED',
      message: 'Xác thực email thành công.',
    });
    expect(d.tx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { emailVerifiedAt: expect.any(Date) } }),
    );
  });

  it('confirms email for a LOCKED account without changing its locked status', async () => {
    const d = deps();
    d.prisma.authToken.findUnique.mockResolvedValue(authTokenRecord(AuthTokenType.VERIFY_EMAIL));

    await expect(d.service.confirmEmail('raw-token')).resolves.toMatchObject({ status: 'COMPLETED' });
    expect(d.tx.user.updateMany).toHaveBeenCalledWith({
      where: { id: 1 },
      data: { emailVerifiedAt: expect.any(Date) },
    });
  });

  it('does not consume email verification when the user no longer exists', async () => {
    const d = deps();
    d.prisma.authToken.findUnique.mockResolvedValue(authTokenRecord(AuthTokenType.VERIFY_EMAIL));
    d.tx.user.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(d.service.confirmEmail('raw-token')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('rejects an expired or already used verification token', async () => {
    const d = deps();
    d.prisma.authToken.findUnique.mockResolvedValue(
      authTokenRecord(AuthTokenType.VERIFY_EMAIL, { usedAt: new Date() }),
    );
    await expect(d.service.confirmEmail('raw-token')).rejects.toBeInstanceOf(BadRequestException);
  });

  it('returns 403 for an unverified login', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(
      user({ passwordHash: hash, emailVerifiedAt: null }),
    );
    await expect(
      d.service.login({ identifier: user().email, password: 'MatKhauMinhHoa!2026' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('blocks a LOCKED account at login', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(
      user({ passwordHash: hash, status: UserStatus.LOCKED }),
    );
    await expect(
      d.service.login({ identifier: user().email, password: 'MatKhauMinhHoa!2026' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rejects a wrong password with 401 UNAUTHORIZED', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash }));
    await expect(
      d.service.login({ identifier: user().email, password: 'WrongPassword!1' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects login for an invited account before password verification', async () => {
    const d = deps();
    d.prisma.user.findUnique.mockResolvedValue(
      user({ passwordHash: null, emailVerifiedAt: null, role: UserRole.STAFF }),
    );
    await expect(
      d.service.login({ identifier: 'a@example.com', password: 'StrongPass@123' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('issues Bearer tokens with account payload and creates an AuthSession', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash }));
    const tokens = await d.service.login({
      identifier: user().email,
      password: 'MatKhauMinhHoa!2026',
      rememberMe: true,
    });
    expect(tokens).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    expect(tokens.account).toMatchObject({ id: '1', role: 'CUSTOMER', status: 'ACTIVE', version: 1 });
    expect(d.prisma.authSession.create).toHaveBeenCalled();
  });

  it.each([UserRole.STAFF, UserRole.ADMIN])(
    'allows %s accounts to use shared login and returns their role',
    async (role) => {
      const d = deps();
      const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
      d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash, role }));

      const tokens = await d.service.login({
        identifier: user().email,
        password: 'MatKhauMinhHoa!2026',
      });

      expect(tokens.account.role).toBe(role);
      expect(d.prisma.authSession.create).toHaveBeenCalled();
      expect(d.prisma.auditLog.create).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ action: 'ADMIN_LOGIN' }),
        }),
      );
    },
  );

  it('applies rememberMe to both the session expiry and the refresh JWT TTL', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash }));
    const before = Date.now();
    await d.service.login({
      identifier: user().email,
      password: 'MatKhauMinhHoa!2026',
      rememberMe: true,
    });

    const sessionExpiry = d.prisma.authSession.create.mock.calls[0][0].data.expiresAt as Date;
    expect(sessionExpiry.getTime() - before).toBeGreaterThan(30 * 86_400_000 - 5_000);

    const refreshSignOptions = d.jwt.sign.mock.calls.at(-1)?.[1] as { expiresIn: number };
    expect(refreshSignOptions.expiresIn).toBe(30 * 86_400);
  });

  it('keeps the 7-day refresh TTL when rememberMe is absent', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash }));
    await d.service.login({ identifier: user().email, password: 'MatKhauMinhHoa!2026' });
    const refreshSignOptions = d.jwt.sign.mock.calls.at(-1)?.[1] as { expiresIn: number };
    expect(refreshSignOptions.expiresIn).toBe(7 * 86_400);
  });

  it('writes a LOGIN audit entry with the actor and IP', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash }));
    await d.service.login(
      { identifier: user().email, password: 'MatKhauMinhHoa!2026' },
      'jest-agent',
      '127.0.0.1',
    );
    expect(d.prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'LOGIN', actorId: 1, ip: '127.0.0.1' }),
      }),
    );
  });

  it('does not fail the login when the audit table is unavailable', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash }));
    d.prisma.auditLog.create.mockRejectedValueOnce(new Error('audit table down'));
    await expect(
      d.service.login({ identifier: user().email, password: 'MatKhauMinhHoa!2026' }),
    ).resolves.toMatchObject({ tokenType: 'Bearer' });
  });

  it('rejects CUSTOMER accounts on the admin login endpoint with 403', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash }));
    await expect(
      d.service.adminLogin({ identifier: user().email, password: 'MatKhauMinhHoa!2026' }),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows STAFF accounts on the admin login endpoint', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash, role: UserRole.STAFF }));
    await expect(
      d.service.adminLogin({ identifier: user().email, password: 'MatKhauMinhHoa!2026' }),
    ).resolves.toMatchObject({ tokenType: 'Bearer' });
  });

  it('looks the account up by phone when identifier is not an email', async () => {
    const d = deps();
    const hash = await argon2.hash('MatKhauMinhHoa!2026', { type: argon2.argon2id });
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: hash }));
    await d.service.login({ identifier: '0901234567', password: 'MatKhauMinhHoa!2026' });
    expect(d.prisma.user.findUnique).toHaveBeenCalledWith({ where: { phone: '0901234567' } });
  });

  it('reset password consumes the token and revokes every session in one transaction', async () => {
    const d = deps();
    d.prisma.authToken.findUnique.mockResolvedValue(
      authTokenRecord(AuthTokenType.RESET_PASSWORD, { id: 7 }),
    );
    await expect(
      d.service.resetPassword({
        token: 'raw',
        password: 'NewPassword1!',
        passwordConfirmation: 'NewPassword1!',
      }),
    ).resolves.toEqual({ status: 'COMPLETED', message: 'Đặt mật khẩu mới thành công.' });
    expect(d.tx.authToken.updateMany).toHaveBeenCalled();
    expect(d.tx.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 1, revokedAt: null } }),
    );
  });

  it('rejects reset when password confirmation does not match', async () => {
    const d = deps();
    await expect(
      d.service.resetPassword({
        token: 'raw',
        password: 'NewPassword1!',
        passwordConfirmation: 'Other1!',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(d.prisma.authToken.findUnique).not.toHaveBeenCalled();
  });

  it('rotates the refresh token in place on the same AuthSession', async () => {
    const d = deps();
    d.jwt.verify.mockReturnValue({ sub: '1', tokenId: '10', type: 'refresh' });
    d.prisma.authSession.findUnique.mockResolvedValue(authSessionRecord());
    (d.service as unknown as { hashToken: (v: string) => string }).hashToken = jest.fn(() => 'hash');
    const tokens = await d.service.refreshTokens('1', 'jwt-refresh', '10');
    expect(tokens).toMatchObject({ tokenType: 'Bearer', expiresIn: 900 });
    expect(d.tx.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ id: 10, userId: 1, revokedAt: null }) }),
    );
  });

  it('keeps the absolute session deadline when rotating (no TTL extension)', async () => {
    const d = deps();
    const sessionExpiry = new Date(Date.now() + 60_000);
    d.jwt.verify.mockReturnValue({ sub: '1', tokenId: '10', type: 'refresh' });
    d.prisma.authSession.findUnique.mockResolvedValue(
      authSessionRecord({ expiresAt: sessionExpiry }),
    );
    (d.service as unknown as { hashToken: (v: string) => string }).hashToken = jest.fn(() => 'hash');
    await d.service.refreshTokens('1', 'jwt-refresh', '10');

    const refreshSignOptions = d.jwt.sign.mock.calls.at(-1)?.[1] as { expiresIn: number };
    expect(refreshSignOptions.expiresIn).toBeLessThanOrEqual(60);
    expect(refreshSignOptions.expiresIn).toBeGreaterThan(0);
    expect(d.tx.authSession.updateMany.mock.calls[0][0].data).not.toHaveProperty('expiresAt');
  });

  it('revokes every active session when a concurrent refresh loses the rotation race', async () => {
    const d = deps();
    d.jwt.verify.mockReturnValue({ sub: '1', tokenId: '10', type: 'refresh' });
    d.prisma.authSession.findUnique.mockResolvedValue(authSessionRecord());
    (d.service as unknown as { hashToken: (v: string) => string }).hashToken = jest.fn(() => 'hash');
    d.tx.authSession.updateMany.mockResolvedValueOnce({ count: 0 });

    await expect(d.service.refreshTokens('1', 'jwt-refresh', '10')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(d.prisma.authSession.updateMany).toHaveBeenCalledWith({
      where: { userId: 1, revokedAt: null },
      data: { revokedAt: expect.any(Date) },
    });
  });

  it('writes a PASSWORD_RESET audit entry instead of silently changing the hash', async () => {
    const d = deps();
    d.prisma.authToken.findUnique.mockResolvedValue(
      authTokenRecord(AuthTokenType.RESET_PASSWORD, { id: 7 }),
    );
    await d.service.resetPassword({
      token: 'raw',
      password: 'NewPassword1!',
      passwordConfirmation: 'NewPassword1!',
    });
    expect(d.prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'PASSWORD_RESET', actorId: 1 }),
      }),
    );
  });

  it('writes a LOGOUT audit entry for the revoked session', async () => {
    const d = deps();
    await d.service.logout('1', '10');
    expect(d.prisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ action: 'LOGOUT', entityId: '10' }),
      }),
    );
  });

  it('revokes every session before throwing on refresh replay', async () => {
    const d = deps();
    d.jwt.verify.mockReturnValue({ sub: '1', tokenId: '10', type: 'refresh' });
    d.prisma.authSession.findUnique.mockResolvedValue(
      authSessionRecord({ refreshTokenHash: 'different', revokedAt: new Date() }),
    );
    await expect(d.service.refreshTokens('1', 'jwt-refresh', '10')).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    expect(d.prisma.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 1, revokedAt: null } }),
    );
  });

  it('revokes only the current session on logout when the access token carries sid', async () => {
    const d = deps();
    await d.service.logout('1', '10');
    expect(d.prisma.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 10, userId: 1, revokedAt: null } }),
    );
  });

  it('falls back to revoking all sessions when the access token has no session id', async () => {
    const d = deps();
    await d.service.logout('1');
    expect(d.prisma.authSession.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 1, revokedAt: null } }),
    );
  });

  it('always answers ACCEPTED for unknown password-reset emails', async () => {
    const d = deps();
    d.prisma.user.findUnique.mockResolvedValue(null);
    await expect(d.service.forgotPassword({ email: 'ghost@example.com' })).resolves.toEqual({
      status: 'ACCEPTED',
      message: 'Yêu cầu đã được ghi nhận.',
    });
  });

  it('issues a fresh VERIFY_EMAIL token on resend when the account is unverified', async () => {
    const d = deps();
    d.prisma.user.findUnique.mockResolvedValue(
      user({ emailVerifiedAt: null, status: UserStatus.ACTIVE }),
    );
    await expect(
      d.service.resendEmailVerification({ email: 'a@example.com' }),
    ).resolves.toEqual({
      status: 'ACCEPTED',
      message: 'Yêu cầu gửi lại email xác thực đã được ghi nhận.',
    });
    expect(d.tx.authToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ data: { revokedAt: expect.any(Date) } }),
    );
    expect(d.tx.authToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: AuthTokenType.VERIFY_EMAIL, userId: 1 }),
      }),
    );
    expect(d.events.emit).toHaveBeenCalledWith(
      'auth.email_verification',
      expect.objectContaining({ userId: 1, email: 'a@example.com', token: expect.any(String) }),
    );
  });

  it('answers ACCEPTED without writing anything on resend for an unknown email', async () => {
    const d = deps();
    d.prisma.user.findUnique.mockResolvedValue(null);
    await expect(
      d.service.resendEmailVerification({ email: 'ghost@example.com' }),
    ).resolves.toEqual({
      status: 'ACCEPTED',
      message: 'Yêu cầu gửi lại email xác thực đã được ghi nhận.',
    });
    expect(d.tx.authToken.create).not.toHaveBeenCalled();
    expect(d.events.emit).not.toHaveBeenCalled();
  });

  it('answers ACCEPTED but skips token issuance on resend for a LOCKED account', async () => {
    const d = deps();
    d.prisma.user.findUnique.mockResolvedValue(
      user({ emailVerifiedAt: null, status: UserStatus.LOCKED }),
    );
    await expect(
      d.service.resendEmailVerification({ email: 'a@example.com' }),
    ).resolves.toEqual({
      status: 'ACCEPTED',
      message: 'Yêu cầu gửi lại email xác thực đã được ghi nhận.',
    });
    expect(d.tx.authToken.create).not.toHaveBeenCalled();
  });

  it('issues a RESET_PASSWORD token on forgot-password for a known email', async () => {
    const d = deps();
    d.prisma.user.findUnique.mockResolvedValue(user({ passwordHash: 'stored-password-hash' }));
    await expect(d.service.forgotPassword({ email: 'a@example.com' })).resolves.toEqual({
      status: 'ACCEPTED',
      message: 'Yêu cầu đã được ghi nhận.',
    });
    expect(d.tx.authToken.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ type: AuthTokenType.RESET_PASSWORD, userId: 1 }),
      }),
    );
    expect(d.events.emit).toHaveBeenCalledWith(
      'auth.password_reset',
      expect.objectContaining({ userId: 1 }),
    );
  });

  it('does not issue a reset token for an internal account that has not set a password', async () => {
    const d = deps();
    d.prisma.user.findUnique.mockResolvedValue(
      user({ passwordHash: null, emailVerifiedAt: null, role: UserRole.STAFF }),
    );

    await d.service.forgotPassword({ email: 'a@example.com' });

    expect(d.tx.authToken.create).not.toHaveBeenCalled();
    expect(d.events.emit).not.toHaveBeenCalled();
  });

  it('accepts an internal invitation once and sets password and verified email atomically', async () => {
    const d = deps();
    d.prisma.authToken.findUnique.mockResolvedValue({
      ...authTokenRecord(AuthTokenType.SET_PASSWORD, { id: 12, userId: 8 }),
      user: {
        role: UserRole.STAFF,
        status: UserStatus.ACTIVE,
        emailVerifiedAt: null,
        passwordHash: null,
      },
    });

    await expect(
      d.service.completeInternalAccountSetup({
        token: 'raw-invitation-token',
        password: 'StrongPass@123',
        passwordConfirmation: 'StrongPass@123',
      }),
    ).resolves.toEqual({
      status: 'COMPLETED',
      message: 'Thiết lập mật khẩu thành công. Bạn có thể đăng nhập.',
    });

    expect(d.tx.authToken.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 12, type: AuthTokenType.SET_PASSWORD }),
        data: { usedAt: expect.any(Date) },
      }),
    );
    expect(d.tx.user.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ id: 8, passwordHash: null, emailVerifiedAt: null }),
        data: expect.objectContaining({ passwordHash: expect.any(String), emailVerifiedAt: expect.any(Date) }),
      }),
    );
    expect(d.tx.authSession.updateMany).toHaveBeenCalled();
    expect(d.tx.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ action: 'INTERNAL_ACCOUNT_SETUP' }) }),
    );
  });

  it('rejects an internal invitation when password confirmation differs', async () => {
    const d = deps();
    await expect(
      d.service.completeInternalAccountSetup({
        token: 'raw-invitation-token',
        password: 'StrongPass@123',
        passwordConfirmation: 'DifferentPass@123',
      }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(d.prisma.authToken.findUnique).not.toHaveBeenCalled();
  });

  it('maps LOCKED status and missing emailVerifiedAt into the contract Account', () => {
    const d = deps();
    expect(d.service.toAccount(user({ status: UserStatus.LOCKED })).status).toBe('LOCKED');
    expect(d.service.toAccount(user({ emailVerifiedAt: null })).status).toBe('PENDING_VERIFICATION');
    const account = d.service.toAccount(user());
    expect(account).not.toHaveProperty('passwordHash');
    expect(account.id).toBe('1');
    expect(account.emailVerified).toBe(true);
  });
});
