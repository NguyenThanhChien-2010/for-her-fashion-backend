import { AuthEmailListener } from './auth-email.listener';

describe('AuthEmailListener', () => {
  it('sends verification email to the address carried by the event', () => {
    const mail = { sendVerificationEmail: jest.fn().mockResolvedValue(undefined) };
    const logger = { error: jest.fn() };
    const listener = new AuthEmailListener(mail as never, logger as never);

    listener.handleEmailVerification({
      userId: 7,
      email: 'customer@example.test',
      token: 'one-time-test-token',
    });

    expect(mail.sendVerificationEmail).toHaveBeenCalledWith(
      'customer@example.test',
      'one-time-test-token',
    );
  });

  it('logs only a safe error code when SMTP delivery fails', async () => {
    const mail = {
      sendVerificationEmail: jest.fn().mockRejectedValue({
        code: 'EAUTH',
        response: 'secret response text',
      }),
    };
    const logger = { error: jest.fn() };
    const listener = new AuthEmailListener(mail as never, logger as never);

    listener.handleEmailVerification({
      userId: 7,
      email: 'customer@example.test',
      token: 'one-time-test-token',
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(logger.error).toHaveBeenCalledWith(
      { userId: 7, errorCode: 'EAUTH' },
      'Email verification delivery failed',
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('one-time-test-token');
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('secret response text');
  });

  it('sends a password setup invitation to the internal account email', () => {
    const mail = { sendInternalAccountInvitationEmail: jest.fn().mockResolvedValue(undefined) };
    const logger = { error: jest.fn() };
    const listener = new AuthEmailListener(mail as never, logger as never);

    listener.handleInternalAccountInvitation({
      userId: 9,
      email: 'staff@example.test',
      token: 'one-time-invitation-token',
    });

    expect(mail.sendInternalAccountInvitationEmail).toHaveBeenCalledWith(
      'staff@example.test',
      'one-time-invitation-token',
    );
  });

});
