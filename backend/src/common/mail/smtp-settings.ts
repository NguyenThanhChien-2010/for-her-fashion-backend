import nodemailer from 'nodemailer';

export interface SmtpSettings {
  host: string;
  port: 465 | 587;
  user: string;
  password: string;
  from: string;
}

export interface SmtpSettingsResult {
  settings: SmtpSettings | null;
  missing: string[];
}

export function readSmtpSettings(
  environment: NodeJS.ProcessEnv,
): SmtpSettingsResult {
  const host = environment.SMTP_HOST?.trim() || 'mail.forherstore.vn';
  const portValue = environment.SMTP_PORT?.trim() ?? '587';
  const user = environment.SMTP_USER?.trim() || 'admin@forherstore.vn';
  const password = environment.SMTP_PASSWORD ?? '';
  const from = environment.SMTP_FROM?.trim() || 'admin@forherstore.vn';
  const missing = [
    ...(!password ? ['SMTP_PASSWORD'] : []),
  ];

  if (missing.length) {
    return { settings: null, missing };
  }

  const port = Number(portValue);
  if (port !== 465 && port !== 587) {
    throw new Error('SMTP_PORT must be either 465 or 587.');
  }

  return {
    settings: { host, port, user, password, from },
    missing: [],
  };
}

export function createSmtpTransport(settings: SmtpSettings) {
  return nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.port === 465,
    requireTLS: settings.port === 587,
    auth: { user: settings.user, pass: settings.password },
    tls: {
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true,
      servername: settings.host,
    },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
    disableFileAccess: true,
    disableUrlAccess: true,
  });
}

export function safeSmtpErrorCode(error: unknown): string {
  if (!error || typeof error !== 'object') {
    return 'UNKNOWN';
  }

  const smtpError = error as {
    code?: unknown;
    cause?: { code?: unknown };
  };
  const code = smtpError.cause?.code ?? smtpError.code;

  return typeof code === 'string' && /^[A-Z0-9_]+$/.test(code)
    ? code
    : 'UNKNOWN';
}
