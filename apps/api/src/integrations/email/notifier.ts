import net from 'node:net';
import tls from 'node:tls';
import type { RuntimeEnvironment } from '../../lib/docs-security.js';
import type { EmailLogger, EmailNotifier, EmailSendInput, EmailSendResult } from './types.js';

export const DEFAULT_SMTP_PORT = 587;
export const DEFAULT_EMAIL_TIMEOUT_MS = 10_000;
const SENDGRID_ENDPOINT = 'https://api.sendgrid.com/v3/mail/send';

const SIMPLE_EMAIL_REGEX = /^[^\s@<>(),;:\\"[\]]+@[^\s@<>(),;:\\"[\]]+\.[^\s@<>(),;:\\"[\]]+$/;
const HEADER_CONTROL_REGEX = /[\r\n\0]/g;

const DEFAULT_LOGGER: EmailLogger = {
  info: (payload) => console.info(JSON.stringify(payload)),
  warn: (payload) => console.warn(JSON.stringify(payload)),
  error: (payload) => console.error(JSON.stringify(payload)),
};

export function isValidEmailAddress(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 254 || /[\r\n\0]/.test(trimmed)) {
    return false;
  }
  return SIMPLE_EMAIL_REGEX.test(trimmed);
}

export function maskEmailForLog(raw: string | null | undefined): string {
  if (!raw || !isValidEmailAddress(raw)) {
    return 'redacted';
  }
  const [local, domain] = raw.trim().split('@');
  if (!local || !domain) {
    return 'redacted';
  }
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(HEADER_CONTROL_REGEX, ' ').trim();
}

function parseEmailList(raw: string | undefined): readonly string[] {
  if (!raw || raw.trim().length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(',')) {
    const trimmed = part.trim().toLowerCase();
    if (isValidEmailAddress(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return Object.freeze(result);
}

function parseSmtpPort(raw: string | undefined): number | null {
  const trimmed = raw?.trim() ?? '';
  if (trimmed.length === 0) {
    return DEFAULT_SMTP_PORT;
  }
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const port = Number(trimmed);
  return Number.isSafeInteger(port) && port >= 1 && port <= 65_535 ? port : null;
}

type SmtpConfig = Readonly<{
  host: string;
  port: number;
  user: string;
  pass: string;
  from: string;
  secure: boolean;
}>;

type SendGridConfig = Readonly<{
  apiKey: string;
  from: string;
}>;

export interface ConfiguredEmailNotifierOptions {
  readonly env?: RuntimeEnvironment | undefined;
  readonly timeoutMs?: number | undefined;
  readonly fetchImpl?: typeof fetch | undefined;
  readonly logger?: EmailLogger | undefined;
}

interface SmtpResponse {
  readonly code: number;
  readonly message: string;
}

function dotStuffBody(text: string): string {
  return text
    .replace(/\r?\n/g, '\r\n')
    .split('\r\n')
    .map((line) => (line.startsWith('.') ? `.${line}` : line))
    .join('\r\n');
}

async function sendViaSmtpSocket(
  config: SmtpConfig,
  input: EmailSendInput,
  timeoutMs: number,
): Promise<EmailSendResult> {
  const from = sanitizeHeaderValue(config.from);
  const to = sanitizeHeaderValue(input.to);
  const subject = sanitizeHeaderValue(input.subject);
  const idempotencyKey = sanitizeHeaderValue(input.idempotencyKey);

  return new Promise<EmailSendResult>((resolveResult) => {
    let settled = false;
    const socket: net.Socket | tls.TLSSocket = config.secure
      ? tls.connect({ host: config.host, port: config.port, servername: config.host })
      : net.createConnection({ host: config.host, port: config.port });

    let buffer = '';
    let pendingResolve: ((response: SmtpResponse) => void) | null = null;
    let pendingReject: ((error: Error) => void) | null = null;
    const queuedResponses: SmtpResponse[] = [];
    let currentLines: string[] = [];

    const finish = (result: EmailSendResult) => {
      if (settled) {
        return;
      }
      settled = true;
      socket.removeAllListeners();
      socket.destroy();
      resolveResult(result);
    };

    const failPending = (error: Error) => {
      if (pendingReject) {
        const rejectFn = pendingReject;
        pendingResolve = null;
        pendingReject = null;
        rejectFn(error);
      }
    };

    socket.setTimeout(timeoutMs, () => {
      const err = new Error('SMTP connection timed out.');
      err.name = 'TimeoutError';
      failPending(err);
      finish({
        status: 'FAILED',
        errorCode: 'EMAIL_SMTP_TIMEOUT',
        errorMessage: 'SMTP connection timed out.',
      });
    });

    socket.on('error', (error: Error) => {
      failPending(error);
      finish({
        status: 'FAILED',
        errorCode: 'EMAIL_SMTP_NETWORK_ERROR',
        errorMessage: error.message || 'SMTP network error.',
      });
    });

    socket.on('close', () => {
      if (!settled) {
        failPending(new Error('SMTP connection closed unexpectedly.'));
      }
    });

    socket.on('data', (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      let newlineIdx = buffer.indexOf('\n');
      while (newlineIdx !== -1) {
        const line = buffer.slice(0, newlineIdx).replace(/\r$/, '');
        buffer = buffer.slice(newlineIdx + 1);
        currentLines.push(line);

        if (/^\d{3}(?: |$)/.test(line)) {
          const code = Number(line.slice(0, 3));
          const response: SmtpResponse = { code, message: currentLines.join('\n') };
          currentLines = [];
          if (pendingResolve) {
            const resolveFn = pendingResolve;
            pendingResolve = null;
            pendingReject = null;
            resolveFn(response);
          } else {
            queuedResponses.push(response);
          }
        }
        newlineIdx = buffer.indexOf('\n');
      }
    });

    const readResponse = (): Promise<SmtpResponse> => {
      const queued = queuedResponses.shift();
      if (queued) {
        return Promise.resolve(queued);
      }
      return new Promise<SmtpResponse>((res, rej) => {
        pendingResolve = res;
        pendingReject = rej;
      });
    };

    const sendCommand = async (
      command: string,
      expectedCodes: readonly number[],
    ): Promise<SmtpResponse> => {
      socket.write(`${command}\r\n`);
      const response = await readResponse();
      if (!expectedCodes.includes(response.code)) {
        throw new Error(`SMTP rejected command with code ${response.code}`);
      }
      return response;
    };

    void (async () => {
      try {
        const greeting = await readResponse();
        if (greeting.code !== 220) {
          throw new Error(`Unexpected SMTP greeting code ${greeting.code}`);
        }

        await sendCommand('EHLO smart-catering.local', [250]);

        if (config.user.length > 0 && config.pass.length > 0) {
          await sendCommand('AUTH LOGIN', [334]);
          await sendCommand(Buffer.from(config.user, 'utf8').toString('base64'), [334]);
          await sendCommand(Buffer.from(config.pass, 'utf8').toString('base64'), [235]);
        }

        await sendCommand(`MAIL FROM:<${from}>`, [250]);
        await sendCommand(`RCPT TO:<${to}>`, [250, 251]);
        await sendCommand('DATA', [354]);

        const payload = [
          `From: ${from}`,
          `To: ${to}`,
          `Subject: ${subject}`,
          `Date: ${new Date().toUTCString()}`,
          'MIME-Version: 1.0',
          'Content-Type: text/plain; charset=utf-8',
          `X-Idempotency-Key: ${idempotencyKey}`,
          '',
          dotStuffBody(input.text),
          '.',
        ].join('\r\n');

        await sendCommand(payload, [250]);
        try {
          await sendCommand('QUIT', [221]);
        } catch {
          // Best-effort QUIT after accepted DATA response.
        }

        finish({
          status: 'SENT',
          provider: 'smtp',
          messageId: idempotencyKey,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : 'SMTP delivery failed.';
        const isTimeout = error instanceof Error && error.name === 'TimeoutError';
        finish({
          status: 'FAILED',
          errorCode: isTimeout ? 'EMAIL_SMTP_TIMEOUT' : 'EMAIL_SMTP_ERROR',
          errorMessage: message,
        });
      }
    })();
  });
}

export class EnvEmailNotifier implements EmailNotifier {
  private readonly sendGridConfig: SendGridConfig | null;
  private readonly smtpConfig: SmtpConfig | null;
  private readonly adminRecipients: readonly string[];
  private readonly staffRecipients: readonly string[];
  private readonly timeoutMs: number;
  private readonly fetchImpl: typeof fetch;
  private readonly logger: EmailLogger;

  public constructor(options: ConfiguredEmailNotifierOptions = {}) {
    const env = options.env ?? process.env;
    this.timeoutMs = options.timeoutMs ?? DEFAULT_EMAIL_TIMEOUT_MS;
    this.fetchImpl = options.fetchImpl ?? fetch;
    this.logger = options.logger ?? DEFAULT_LOGGER;

    const from = (env['SMTP_FROM'] ?? '').trim();
    const sendGridKey = (env['SENDGRID_API_KEY'] ?? '').trim();

    if (sendGridKey.length > 0 && isValidEmailAddress(from)) {
      this.sendGridConfig = Object.freeze({ apiKey: sendGridKey, from });
    } else {
      this.sendGridConfig = null;
    }

    const host = (env['SMTP_HOST'] ?? '').trim();
    const port = parseSmtpPort(env['SMTP_PORT']);
    const user = (env['SMTP_USER'] ?? '').trim();
    const pass = (env['SMTP_PASS'] ?? '').trim();
    const authConsistent =
      (user.length === 0 && pass.length === 0) || (user.length > 0 && pass.length > 0);

    if (host.length > 0 && port !== null && isValidEmailAddress(from) && authConsistent) {
      this.smtpConfig = Object.freeze({
        host,
        port,
        user,
        pass,
        from,
        secure: port === 465,
      });
    } else {
      this.smtpConfig = null;
    }

    const configuredAdminEmails = parseEmailList(env['REMINDER_ADMIN_EMAILS']);
    const configuredGeneralEmails = parseEmailList(env['REMINDER_EMAIL_TO']);
    const fallbackEmails = isValidEmailAddress(user)
      ? Object.freeze([user.toLowerCase()])
      : isValidEmailAddress(from)
        ? Object.freeze([from.toLowerCase()])
        : Object.freeze([]);

    this.adminRecipients =
      configuredAdminEmails.length > 0
        ? configuredAdminEmails
        : configuredGeneralEmails.length > 0
          ? configuredGeneralEmails
          : fallbackEmails;

    this.staffRecipients =
      configuredGeneralEmails.length > 0 ? configuredGeneralEmails : this.adminRecipients;
  }

  public isConfigured(): boolean {
    return (
      (this.sendGridConfig !== null || this.smtpConfig !== null) && this.adminRecipients.length > 0
    );
  }

  public getAdminRecipients(): readonly string[] {
    return this.adminRecipients;
  }

  public getStaffRecipients(): readonly string[] {
    return this.staffRecipients;
  }

  public async send(input: EmailSendInput): Promise<EmailSendResult> {
    if (!isValidEmailAddress(input.to)) {
      return {
        status: 'FAILED',
        errorCode: 'EMAIL_INVALID_RECIPIENT',
        errorMessage: 'Email recipient address is invalid.',
      };
    }

    if (this.sendGridConfig !== null) {
      return this.sendViaSendGrid(this.sendGridConfig, input);
    }

    if (this.smtpConfig !== null) {
      return sendViaSmtpSocket(this.smtpConfig, input, this.timeoutMs);
    }

    this.logger.info({
      event: 'email_notifier_unconfigured_fallback',
      recipient: maskEmailForLog(input.to),
      requestId: input.requestId ?? 'unknown',
    });

    return {
      status: 'UNCONFIGURED',
      reason: 'Email credentials (SMTP or SendGrid) are not configured in environment.',
    };
  }

  private async sendViaSendGrid(
    config: SendGridConfig,
    input: EmailSendInput,
  ): Promise<EmailSendResult> {
    try {
      const response = await this.fetchImpl(SENDGRID_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${config.apiKey}`,
          ...(input.requestId ? { 'X-Request-Id': input.requestId } : {}),
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: input.to.trim() }] }],
          from: { email: config.from },
          subject: sanitizeHeaderValue(input.subject),
          content: [{ type: 'text/plain', value: input.text }],
        }),
        signal: AbortSignal.timeout(this.timeoutMs),
      });

      if (response.ok) {
        const messageId = response.headers.get('x-message-id') ?? input.idempotencyKey;
        return {
          status: 'SENT',
          provider: 'sendgrid',
          messageId,
        };
      }

      this.logger.error({
        event: 'email_sendgrid_delivery_failed',
        recipient: maskEmailForLog(input.to),
        status: response.status,
        requestId: input.requestId ?? 'unknown',
      });

      return {
        status: 'FAILED',
        errorCode: `EMAIL_SENDGRID_HTTP_${response.status}`,
        errorMessage: `SendGrid returned HTTP ${response.status}.`,
      };
    } catch (error) {
      const isTimeout =
        error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      const errorCode = isTimeout ? 'EMAIL_SENDGRID_TIMEOUT' : 'EMAIL_SENDGRID_NETWORK_ERROR';
      const errorMessage = error instanceof Error ? error.message : 'SendGrid request failed.';

      this.logger.error({
        event: 'email_sendgrid_delivery_error',
        recipient: maskEmailForLog(input.to),
        errorCode,
        requestId: input.requestId ?? 'unknown',
      });

      return {
        status: 'FAILED',
        errorCode,
        errorMessage,
      };
    }
  }
}

export function createEmailNotifier(options?: ConfiguredEmailNotifierOptions): EmailNotifier {
  return new EnvEmailNotifier(options);
}
