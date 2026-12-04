import {
  createSmtpTransport,
  readSmtpSettings,
  safeSmtpErrorCode,
} from '../src/common/mail/smtp-settings';

function describeFailure(error: unknown): string {
  const code = safeSmtpErrorCode(error);
  const details = error as {
    responseCode?: unknown;
    command?: unknown;
    cause?: { code?: unknown };
  };
  const causeCode =
    typeof details?.cause?.code === 'string' ? details.cause.code : code;
  const responseCode =
    typeof details?.responseCode === 'number'
      ? ` (SMTP ${details.responseCode})`
      : '';
  const command =
    typeof details?.command === 'string' && /^[A-Z ]+$/.test(details.command)
      ? ` during ${details.command}`
      : '';

  if (code === 'EAUTH' || details?.responseCode === 535) {
    return `SMTP authentication was rejected${responseCode}${command}. Check the mailbox username, password, and SMTP AUTH setting.`;
  }
  if (code === 'ENOTFOUND' || code === 'EAI_AGAIN') {
    return `SMTP hostname could not be resolved (${code}). Check SMTP_HOST and DNS.`;
  }
  if (code === 'ECONNREFUSED') {
    return `SMTP server refused the connection${command}. Check SMTP_HOST and SMTP_PORT.`;
  }
  if (code === 'ETIMEDOUT' || code === 'ESOCKETTIMEDOUT') {
    return `SMTP connection timed out${command}. Check outbound port access and the provider status.`;
  }
  if (
    ['CERT_HAS_EXPIRED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'SELF_SIGNED_CERT_IN_CHAIN'].includes(causeCode)
  ) {
    return `TLS certificate validation failed (${causeCode}). The certificate was not bypassed.`;
  }

  return `SMTP verification failed (${code}${responseCode})${command}. No credentials or server response text were printed.`;
}

async function verifySmtp(): Promise<void> {
  const result = readSmtpSettings(process.env);
  if (!result.settings) {
    throw new Error(`Missing SMTP settings: ${result.missing.join(', ')}`);
  }

  const transport = createSmtpTransport(result.settings);
  try {
    await transport.verify();
    process.stdout.write(
      `SMTP connection, TLS certificate, and authentication verified for ${result.settings.host}:${result.settings.port}; no email was sent.\n`,
    );
  } finally {
    transport.close();
  }
}

verifySmtp().catch((error: unknown) => {
  const message =
    error instanceof Error && error.message.startsWith('Missing SMTP settings:')
      ? error.message
      : describeFailure(error);
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
