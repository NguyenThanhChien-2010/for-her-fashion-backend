import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { RegisterDto } from './register.dto';
import { ResetPasswordDto } from './reset-password.dto';
import { InternalAccountSetupDto } from './internal-account-setup.dto';
import { RefreshTokenDto } from './refresh-token.dto';
import { TokenDto } from './token.dto';
import { LoginDto } from './login.dto';
import { EmailRequestDto } from './email-request.dto';
import {
  AccountQueryDto,
  AccountRoleUpdateDto,
  AccountStatusUpdateDto,
  InternalAccountCreateDto,
} from '../../admin/dto/account.dto';

const registration = {
  email: 'user@example.com',
  fullName: 'Test User',
  phone: '0901234567',
  dateOfBirth: '1998-06-15',
  password: 'StrongPass@123',
  passwordConfirmation: 'StrongPass@123',
};

describe('Auth DTO validation', () => {
  it.each([
    'StrongPass@123 bad',
    'StrongPass@123\n',
    'StrongPass@123#',
    'short1!',
    'lowercase123!',
    'UPPERCASE123!',
    'NoDigitsHere!',
    'NoSpecial123',
    'Aa1!' + 'a'.repeat(125),
  ])('rejects invalid complete password %j', (password) => {
    for (const [Dto, body] of [
      [RegisterDto, { ...registration, password }],
      [ResetPasswordDto, { token: 't', password, passwordConfirmation: password }],
    ] as const) {
      expect(validateSync(plainToInstance(Dto as typeof RegisterDto, body)).length).toBeGreaterThan(0);
    }
  });

  it.each(['Aa1!aaaa', 'Aa1!' + 'a'.repeat(124)])('accepts password boundaries', (password) => {
    expect(
      validateSync(
        plainToInstance(RegisterDto, { ...registration, password, passwordConfirmation: password }),
      ),
    ).toEqual([]);
  });

  it('accepts registration with matching password confirmation', () => {
    expect(validateSync(plainToInstance(RegisterDto, registration))).toEqual([]);
  });

  it.each(['1998-02-30', '15/06/1998', '2020-6-5'])('rejects invalid registration dateOfBirth %j', (dateOfBirth) => {
    expect(
      validateSync(plainToInstance(RegisterDto, { ...registration, dateOfBirth })).some(
        ({ property }) => property === 'dateOfBirth',
      ),
    ).toBe(true);
  });

  it.each(['abc', '090 123 4567', '123'])('rejects invalid registration phone %j', (phone) => {
    expect(
      validateSync(plainToInstance(RegisterDto, { ...registration, phone })).some(
        ({ property }) => property === 'phone',
      ),
    ).toBe(true);
  });

  it('rejects registration when password confirmation does not match', () => {
    const errors = validateSync(
      plainToInstance(RegisterDto, { ...registration, passwordConfirmation: 'DifferentPass@123' }),
    );

    expect(errors.some(({ property }) => property === 'passwordConfirmation')).toBe(true);
  });

  it.each(['', 123, null, []])('requires a string token %#', (token) => {
    expect(validateSync(plainToInstance(TokenDto, { token })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(RefreshTokenDto, { refreshToken: token })).length).toBeGreaterThan(0);
  });

  it('requires passwordConfirmation on the reset request', () => {
    expect(
      validateSync(plainToInstance(ResetPasswordDto, { token: 't', password: 'StrongPass@123' }))
        .length,
    ).toBeGreaterThan(0);
  });

  it('requires matching strong password confirmations', () => {
    const resetErrors = validateSync(
      plainToInstance(ResetPasswordDto, {
        token: 'one-time-reset-token',
        password: 'StrongPass@123',
        passwordConfirmation: 'DifferentPass@123',
      }),
    );
    const invitationErrors = validateSync(
      plainToInstance(InternalAccountSetupDto, {
        token: 'one-time-invitation-token',
        password: 'StrongPass@123',
        passwordConfirmation: 'DifferentPass@123',
      }),
    );

    expect(
      resetErrors.some(({ property }) => property === 'passwordConfirmation'),
    ).toBe(true);
    expect(
      invitationErrors.some(
        ({ property }) => property === 'passwordConfirmation',
      ),
    ).toBe(true);
  });

  it('validates the password setup invitation request', () => {
    expect(
      validateSync(
        plainToInstance(InternalAccountSetupDto, {
          token: 'one-time-invitation-token',
          password: 'StrongPass@123',
          passwordConfirmation: 'StrongPass@123',
        }),
      ),
    ).toEqual([]);
    expect(
      validateSync(
        plainToInstance(InternalAccountSetupDto, {
          token: 'one-time-invitation-token',
          password: 'StrongPass@123',
        }),
      ).some(({ property }) => property === 'passwordConfirmation'),
    ).toBe(true);
  });

  it('accepts identifier login with optional rememberMe', () => {
    expect(
      validateSync(
        plainToInstance(LoginDto, { identifier: 'khach@example.com', password: 'MatKhauMinhHoa!2026' }),
      ),
    ).toEqual([]);
    expect(
      validateSync(
        plainToInstance(LoginDto, {
          identifier: '0901234567',
          password: 'MatKhauMinhHoa!2026',
          rememberMe: true,
        }),
      ),
    ).toEqual([]);
  });

  it.each([{}, { identifier: '' }, { identifier: 'x', password: '' }])(
    'rejects incomplete login %#',
    (body) => {
      expect(validateSync(plainToInstance(LoginDto, body)).length).toBeGreaterThan(0);
    },
  );

  it('rejects non-boolean rememberMe', () => {
    expect(
      validateSync(plainToInstance(LoginDto, { identifier: 'a', password: 'b', rememberMe: 'yes' }))
        .length,
    ).toBeGreaterThan(0);
  });

  it('accepts only a valid email on EmailRequest', () => {
    expect(validateSync(plainToInstance(EmailRequestDto, { email: 'khach@example.com' }))).toEqual([]);
    expect(validateSync(plainToInstance(EmailRequestDto, { email: 'not-an-email' })).length).toBeGreaterThan(0);
  });

  it('transforms and validates pagination bounds', () => {
    expect(validateSync(plainToInstance(AccountQueryDto, { page: '2', limit: '100' }))).toEqual([]);
    expect(validateSync(plainToInstance(AccountQueryDto, { limit: '101' })).length).toBeGreaterThan(0);
    expect(validateSync(plainToInstance(AccountQueryDto, { page: '0' })).length).toBeGreaterThan(0);
  });

  it('accepts the contract role filter and a search keyword', () => {
    expect(validateSync(plainToInstance(AccountQueryDto, { q: 'Nguyễn', role: 'STAFF' }))).toEqual([]);
    expect(validateSync(plainToInstance(AccountQueryDto, { role: 'ROOT' })).length).toBeGreaterThan(0);
  });

  it('requires version and reason on account mutations', () => {
    expect(
      validateSync(plainToInstance(AccountRoleUpdateDto, { version: '3', role: 'STAFF', reason: 'Bổ nhiệm' })),
    ).toEqual([]);
    expect(
      validateSync(plainToInstance(AccountRoleUpdateDto, { role: 'STAFF', reason: 'x' })).length,
    ).toBeGreaterThan(0);
    expect(
      validateSync(plainToInstance(AccountRoleUpdateDto, { version: '3', role: 'CUSTOMER', reason: 'x' }))
        .length,
    ).toBeGreaterThan(0);
    expect(
      validateSync(plainToInstance(AccountStatusUpdateDto, { version: '3', status: 'LOCKED', reason: 'Gian lận' })),
    ).toEqual([]);
    expect(
      validateSync(plainToInstance(AccountStatusUpdateDto, { version: '3', status: 'BLOCKED', reason: 'x' }))
        .length,
    ).toBeGreaterThan(0);
  });

  it('restricts internal account creation to STAFF and ADMIN', () => {
    const base = {
      fullName: 'Nhân viên',
      email: 'staff@example.com',
      phone: '0901234567',
    };
    expect(validateSync(plainToInstance(InternalAccountCreateDto, { ...base, role: 'STAFF' }))).toEqual([]);
    expect(
      validateSync(plainToInstance(InternalAccountCreateDto, { ...base, role: 'CUSTOMER' })).length,
    ).toBeGreaterThan(0);
    const withoutPhone = {
      fullName: base.fullName,
      email: base.email,
    };
    expect(
      validateSync(plainToInstance(InternalAccountCreateDto, { ...withoutPhone, role: 'STAFF' })).length,
    ).toBeGreaterThan(0);
  });
});
