import {
  createSmtpTransport,
  readSmtpSettings,
  safeSmtpErrorCode,
} from './smtp-settings';

describe('SMTP settings', () => {
  it('uses hosting defaults and requires only the mailbox password', () => {
    expect(readSmtpSettings({ SMTP_PASSWORD: 'local-test-secret' })).toEqual({
      settings: {
        host: 'mail.forherstore.vn',
        port: 587,
        user: 'admin@forherstore.vn',
        password: 'local-test-secret',
        from: 'admin@forherstore.vn',
      },
      missing: [],
    });

    expect(readSmtpSettings({}).missing).toEqual(['SMTP_PASSWORD']);
  });

  it('requires STARTTLS and normal certificate validation on port 587', () => {
    const result = readSmtpSettings({ SMTP_PASSWORD: 'local-test-secret' });
    const transport = createSmtpTransport(result.settings!);
    const options = (transport as unknown as {
      options: {
        secure: boolean;
        requireTLS: boolean;
        tls: { rejectUnauthorized: boolean; minVersion: string };
      };
    }).options;

    expect(options).toMatchObject({
      secure: false,
      requireTLS: true,
      tls: {
        rejectUnauthorized: true,
        minVersion: 'TLSv1.2',
      },
    });
    transport.close();
  });

  it('returns only a safe SMTP error code', () => {
    expect(safeSmtpErrorCode(new Error('password must not appear in logs'))).toBe('UNKNOWN');
    expect(safeSmtpErrorCode({ code: 'ECONNREFUSED' })).toBe('ECONNREFUSED');
  });
});
