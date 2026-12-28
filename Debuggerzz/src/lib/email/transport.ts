import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import type { SendMailOptions, SentMessageInfo, Transporter } from 'nodemailer';
import { getEmailRuntimeConfig, type EmailRuntimeConfig } from './config';

export interface OutgoingEmailMessage {
  to: string;
  toName?: string;
  subject: string;
  html: string;
  text: string;
  headers?: Record<string, string>;
  tags?: string[];
}

export interface EmailSendResult {
  ok: boolean;
  provider: EmailRuntimeConfig['provider'];
  messageId?: string;
  transient: boolean;
  skipped?: boolean;
  suppressReason?: 'hard_bounce' | 'invalid_email' | 'blocked';
  error?: string;
  responseCode?: number;
}

export interface SmtpSenderLike {
  sendMail: (mailOptions: SendMailOptions) => Promise<Pick<SentMessageInfo, 'messageId' | 'rejected' | 'accepted'>>;
  close?: () => void;
}

const TRANSIENT_SMTP_CODES = new Set([
  'ECONNECTION',
  'ETIMEDOUT',
  'ESOCKET',
  'ECONNRESET',
  'ECONNREFUSED',
  'EAI_AGAIN',
  'EDNS',
  'ENOTFOUND',
  'EPIPE',
]);

const AUTH_SMTP_CODES = new Set(['EAUTH']);

interface SmtpErrorLike {
  code?: unknown;
  responseCode?: unknown;
  response?: unknown;
  message?: unknown;
}

/**
 * Classify Nodemailer / SMTP errors into transient (retryable) vs permanent failures.
 */
export function classifySmtpError(err: unknown): {
  transient: boolean;
  suppressReason?: 'hard_bounce' | 'invalid_email' | 'blocked';
  responseCode?: number;
  summary: string;
} {
  const e = (err && typeof err === 'object' ? err : {}) as SmtpErrorLike;
  const code = typeof e.code === 'string' ? e.code.toUpperCase() : '';
  const responseCode = typeof e.responseCode === 'number' ? e.responseCode : undefined;
  const responseText = typeof e.response === 'string' ? e.response : '';
  const messageText = err instanceof Error ? err.message : typeof e.message === 'string' ? e.message : 'SMTP send failed';
  const combinedLower = `${responseText} ${messageText}`.toLowerCase();

  const summaryBase = responseCode
    ? `SMTP ${responseCode}${code ? ` (${code})` : ''}: ${responseText || messageText}`
    : `${code ? `SMTP ${code}: ` : ''}${messageText}`;
  const summary = summaryBase.slice(0, 300);

  // Credential/auth errors are permanent until config is fixed — avoid retry storms
  if (AUTH_SMTP_CODES.has(code) || responseCode === 530 || responseCode === 534 || responseCode === 535) {
    return { transient: false, responseCode, summary };
  }

  // Network/socket/connection timeouts and SMTP 4xx replies are transient (retry with backoff)
  if (
    TRANSIENT_SMTP_CODES.has(code) ||
    (responseCode !== undefined && responseCode >= 400 && responseCode < 500) ||
    combinedLower.includes('timeout') ||
    combinedLower.includes('connection closed') ||
    combinedLower.includes('rate limit') ||
    combinedLower.includes('too many')
  ) {
    return { transient: true, responseCode, summary };
  }

  if (
    combinedLower.includes('blocked') ||
    combinedLower.includes('blacklisted') ||
    combinedLower.includes('suppression') ||
    combinedLower.includes('spam')
  ) {
    return { transient: false, suppressReason: 'blocked', responseCode, summary };
  }

  if (combinedLower.includes('hard bounce') || combinedLower.includes('bounced')) {
    return { transient: false, suppressReason: 'hard_bounce', responseCode, summary };
  }

  if (
    (combinedLower.includes('invalid') && (combinedLower.includes('email') || combinedLower.includes('address') || combinedLower.includes('recipient'))) ||
    combinedLower.includes('user unknown') ||
    combinedLower.includes('unknown user') ||
    combinedLower.includes('does not exist') ||
    combinedLower.includes('no such user') ||
    combinedLower.includes('bad recipient') ||
    (code === 'EENVELOPE' && (responseCode === 550 || responseCode === 551 || responseCode === 553))
  ) {
    return { transient: false, suppressReason: 'invalid_email', responseCode, summary };
  }

  return { transient: false, responseCode, summary };
}

let cachedTransporterKey = '';
let cachedTransporter: Transporter | null = null;

function getOrCreateTransporter(config: EmailRuntimeConfig): Transporter {
  // Hash password in cache key so plaintext secrets are never stored in the key string
  const secretDigest = crypto.createHash('sha256').update(config.smtpPassword, 'utf8').digest('hex').slice(0, 16);
  const key = `${config.smtpHost}:${config.smtpPort}:${config.smtpSecure}:${config.smtpUser}:${secretDigest}`;

  if (cachedTransporter && cachedTransporterKey === key) {
    return cachedTransporter;
  }

  if (cachedTransporter) {
    try {
      cachedTransporter.close();
    } catch {
      // Ignore close errors during config rotation
    }
  }

  cachedTransporter = nodemailer.createTransport({
    host: config.smtpHost,
    port: config.smtpPort,
    secure: config.smtpSecure, // true for 465 (SMTPS), false for 587 (STARTTLS)
    requireTLS: !config.smtpSecure, // Never transmit credentials without TLS on port 587
    auth: {
      user: config.smtpUser,
      pass: config.smtpPassword,
    },
    pool: true,
    maxConnections: 3,
    maxMessages: 50,
    connectionTimeout: 8_000,
    greetingTimeout: 8_000,
    socketTimeout: 12_000,
    tls: {
      minVersion: 'TLSv1.2',
    },
  });
  cachedTransporterKey = key;
  return cachedTransporter;
}

export function closeSmtpTransporter(): void {
  if (cachedTransporter) {
    try {
      cachedTransporter.close();
    } catch {
      // Ignore close errors
    }
    cachedTransporter = null;
    cachedTransporterKey = '';
  }
}

export async function sendTransactionalEmail(
  message: OutgoingEmailMessage,
  overrideConfig?: EmailRuntimeConfig,
  options?: { transporter?: SmtpSenderLike }
): Promise<EmailSendResult> {
  const config = overrideConfig ?? getEmailRuntimeConfig();

  if (
    config.provider === 'unconfigured' ||
    !config.smtpHost ||
    !config.smtpUser ||
    !config.smtpPassword
  ) {
    return {
      ok: false,
      provider: 'unconfigured',
      transient: false,
      skipped: true,
      error: 'SMTP not configured (set SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASSWORD).',
    };
  }

  const headers: Record<string, string> = {};
  for (const [key, val] of Object.entries(message.headers || {})) {
    const cleanKey = String(key).replace(/[\r\n\0:]+/g, '').trim();
    const cleanVal = String(val).replace(/[\r\n\0]+/g, ' ').trim();
    if (cleanKey && cleanVal) headers[cleanKey] = cleanVal;
  }
  if (message.tags && message.tags.length > 0 && !headers['X-Mailin-Tag']) {
    headers['X-Mailin-Tag'] = message.tags.map((t) => String(t).replace(/[\r\n\0,]+/g, '')).join(',');
  }

  const safeSubject = String(message.subject || '').replace(/[\r\n\0]+/g, ' ').trim().slice(0, 200);
  const safeToName = message.toName
    ? String(message.toName).replace(/[\r\n\0]+/g, ' ').trim().slice(0, 120)
    : undefined;

  const mailOptions: SendMailOptions = {
    from: {
      name: String(config.fromName || '').replace(/[\r\n\0]+/g, ' ').trim(),
      address: config.fromAddress,
    },
    to: safeToName
      ? { name: safeToName, address: message.to }
      : message.to,
    subject: safeSubject,
    html: message.html,
    text: message.text,
    headers: Object.keys(headers).length > 0 ? headers : undefined,
    replyTo: config.replyTo || undefined,
  };

  try {
    const transporter = options?.transporter ?? getOrCreateTransporter(config);
    const info = await transporter.sendMail(mailOptions);

    if (Array.isArray(info.rejected) && info.rejected.length > 0 && (!info.accepted || info.accepted.length === 0)) {
      return {
        ok: false,
        provider: config.provider,
        transient: false,
        suppressReason: 'invalid_email',
        error: 'SMTP rejected recipient address.',
      };
    }

    return {
      ok: true,
      provider: config.provider,
      messageId: typeof info.messageId === 'string' ? info.messageId : undefined,
      transient: false,
      responseCode: 250,
    };
  } catch (err: unknown) {
    const classified = classifySmtpError(err);
    const safeError = config.smtpPassword
      ? classified.summary.split(config.smtpPassword).join('[REDACTED]')
      : classified.summary;

    return {
      ok: false,
      provider: config.provider,
      transient: classified.transient,
      suppressReason: classified.suppressReason,
      responseCode: classified.responseCode,
      error: safeError,
    };
  }
}
