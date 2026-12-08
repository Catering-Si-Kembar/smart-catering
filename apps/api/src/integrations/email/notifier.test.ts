import net, { type Server } from 'node:net';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  EnvEmailNotifier,
  createEmailNotifier,
  isValidEmailAddress,
  maskEmailForLog,
} from './notifier.js';
import type { EmailLogger } from './types.js';

let mockSmtpServer: Server | undefined;

afterEach(async () => {
  if (mockSmtpServer) {
    await new Promise<void>((resolveClose) => mockSmtpServer!.close(() => resolveClose()));
    mockSmtpServer = undefined;
  }
});

function createNoopLogger(): EmailLogger {
  return {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };
}

async function startMockSmtpServer(options: {
  rejectAt?: 'GREETING' | 'AUTH' | 'DATA' | 'RCPT';
  requireAuth?: boolean;
}): Promise<{ port: number; receivedCommands: string[] }> {
  const receivedCommands: string[] = [];

  mockSmtpServer = net.createServer((socket) => {
    if (options.rejectAt === 'GREETING') {
      socket.write('554 Service unavailable\r\n');
      socket.end();
      return;
    }

    socket.write('220 mock-smtp.local ESMTP\r\n');
    let buffer = '';
    let inData = false;
    let authStage = 0;

    socket.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if (inData) {
        if (buffer.includes('\r\n.\r\n')) {
          receivedCommands.push('DATA_BODY');
          inData = false;
          buffer = '';
          if (options.rejectAt === 'DATA') {
            socket.write('550 Message rejected\r\n');
          } else {
            socket.write('250 2.0.0 OK queued\r\n');
          }
        }
        return;
      }

      let idx = buffer.indexOf('\r\n');
      while (idx !== -1) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        receivedCommands.push(line);

        if (authStage === 1) {
          authStage = 2;
          socket.write('334 UGFzc3dvcmQ6\r\n');
        } else if (authStage === 2) {
          authStage = 0;
          if (options.rejectAt === 'AUTH') {
            socket.write('535 Authentication failed\r\n');
          } else {
            socket.write('235 Authentication successful\r\n');
          }
        } else if (line.startsWith('EHLO')) {
          socket.write('250-mock-smtp.local\r\n250 AUTH LOGIN\r\n');
        } else if (line === 'AUTH LOGIN') {
          authStage = 1;
          socket.write('334 VXNlcm5hbWU6\r\n');
        } else if (line.startsWith('MAIL FROM:')) {
          socket.write('250 OK\r\n');
        } else if (line.startsWith('RCPT TO:')) {
          if (options.rejectAt === 'RCPT') {
            socket.write('550 Recipient rejected\r\n');
          } else {
            socket.write('250 OK\r\n');
          }
        } else if (line === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
          return;
        } else if (line === 'QUIT') {
          socket.write('221 Bye\r\n');
          socket.end();
        } else {
          socket.write('250 OK\r\n');
        }
        idx = buffer.indexOf('\r\n');
      }
    });
  });

  return new Promise((resolveListen) => {
    mockSmtpServer!.listen(0, '127.0.0.1', () => {
      const addr = mockSmtpServer!.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolveListen({ port, receivedCommands });
    });
  });
}

describe('EmailNotifier helpers', () => {
  it('validates email addresses and masks them safely for logs', () => {
    expect(isValidEmailAddress('admin@catering.test')).toBe(true);
    expect(isValidEmailAddress('a@b.co')).toBe(true);
    expect(isValidEmailAddress('')).toBe(false);
    expect(isValidEmailAddress('invalid-email')).toBe(false);
    expect(isValidEmailAddress('admin@catering.test\r\nBcc:evil@x.com')).toBe(false);
    expect(isValidEmailAddress(null)).toBe(false);

    expect(maskEmailForLog('admin@catering.test')).toBe('ad***@catering.test');
    expect(maskEmailForLog('a@b.co')).toBe('a***@b.co');
    expect(maskEmailForLog('not-an-email')).toBe('redacted');
  });
});

describe('EnvEmailNotifier graceful fallback & transports', () => {
  it('gracefully reports UNCONFIGURED when SMTP and SendGrid credentials are missing', async () => {
    const logger = createNoopLogger();
    const notifier = createEmailNotifier({ env: {}, logger });

    expect(notifier.isConfigured()).toBe(false);
    expect(notifier.getAdminRecipients()).toEqual([]);
    expect(notifier.getStaffRecipients()).toEqual([]);

    const result = await notifier.send({
      to: 'admin@catering.test',
      subject: 'Pengingat H-1',
      text: 'Halo',
      idempotencyKey: 'k1',
      requestId: 'req-1',
    });

    expect(result.status).toBe('UNCONFIGURED');
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'email_notifier_unconfigured_fallback' }),
    );
  });

  it('rejects partial/invalid SMTP config gracefully as unconfigured', () => {
    const partialAuth = new EnvEmailNotifier({
      env: {
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '587',
        SMTP_FROM: 'noreply@catering.test',
        SMTP_USER: 'only-user',
      },
    });
    expect(partialAuth.isConfigured()).toBe(false);

    const invalidPort = new EnvEmailNotifier({
      env: {
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: 'not-a-port',
        SMTP_FROM: 'noreply@catering.test',
      },
    });
    expect(invalidPort.isConfigured()).toBe(false);
  });

  it('returns EMAIL_INVALID_RECIPIENT for malformed destination address', async () => {
    const notifier = createEmailNotifier({ env: {} });
    const result = await notifier.send({
      to: 'bad\r\nheader',
      subject: 'Test',
      text: 'Body',
      idempotencyKey: 'k-bad',
    });
    expect(result).toEqual({
      status: 'FAILED',
      errorCode: 'EMAIL_INVALID_RECIPIENT',
      errorMessage: 'Email recipient address is invalid.',
    });
  });

  it('delivers via SendGrid HTTP API when SENDGRID_API_KEY and SMTP_FROM are configured', async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        new Response('', { status: 202, headers: { 'x-message-id': 'sg-msg-123' } }),
      );
    const notifier = new EnvEmailNotifier({
      env: {
        SENDGRID_API_KEY: 'test-sendgrid-token',
        SMTP_FROM: 'noreply@catering.test',
        REMINDER_ADMIN_EMAILS: 'owner@catering.test, invalid, owner@catering.test',
        REMINDER_EMAIL_TO: 'ops@catering.test',
      },
      fetchImpl: fetchMock,
      logger: createNoopLogger(),
    });

    expect(notifier.isConfigured()).toBe(true);
    expect(notifier.getAdminRecipients()).toEqual(['owner@catering.test']);
    expect(notifier.getStaffRecipients()).toEqual(['ops@catering.test']);

    const res = await notifier.send({
      to: 'owner@catering.test',
      subject: 'Ringkasan Mingguan',
      text: 'Total transaksi',
      idempotencyKey: 'weekly-1',
      requestId: 'req-sg-1',
    });

    expect(res).toEqual({
      status: 'SENT',
      provider: 'sendgrid',
      messageId: 'sg-msg-123',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('records SendGrid HTTP error and network/timeout errors cleanly as FAILED', async () => {
    const logger = createNoopLogger();
    const failingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
      .mockRejectedValueOnce(Object.assign(new Error('timed out'), { name: 'TimeoutError' }))
      .mockRejectedValueOnce(new Error('socket reset'));

    const notifier = new EnvEmailNotifier({
      env: {
        SENDGRID_API_KEY: 'test-sendgrid-token',
        SMTP_FROM: 'noreply@catering.test',
      },
      fetchImpl: failingFetch,
      logger,
    });

    const httpFail = await notifier.send({
      to: 'admin@catering.test',
      subject: 'Subj',
      text: 'Body',
      idempotencyKey: 'k-http',
    });
    expect(httpFail).toMatchObject({ status: 'FAILED', errorCode: 'EMAIL_SENDGRID_HTTP_502' });

    const timeoutFail = await notifier.send({
      to: 'admin@catering.test',
      subject: 'Subj',
      text: 'Body',
      idempotencyKey: 'k-timeout',
    });
    expect(timeoutFail).toMatchObject({ status: 'FAILED', errorCode: 'EMAIL_SENDGRID_TIMEOUT' });

    const netFail = await notifier.send({
      to: 'admin@catering.test',
      subject: 'Subj',
      text: 'Body',
      idempotencyKey: 'k-net',
    });
    expect(netFail).toMatchObject({
      status: 'FAILED',
      errorCode: 'EMAIL_SENDGRID_NETWORK_ERROR',
    });
  });

  it('delivers via SMTP socket with AUTH LOGIN and handles dot-stuffing', async () => {
    const { port, receivedCommands } = await startMockSmtpServer({ requireAuth: true });
    const notifier = new EnvEmailNotifier({
      env: {
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(port),
        SMTP_USER: 'mailer@catering.test',
        SMTP_PASS: 'smtp-secret-value',
        SMTP_FROM: 'noreply@catering.test',
      },
      logger: createNoopLogger(),
    });

    expect(notifier.isConfigured()).toBe(true);
    expect(notifier.getAdminRecipients()).toEqual(['mailer@catering.test']);

    const result = await notifier.send({
      to: 'owner@catering.test',
      subject: 'Pengingat Pesanan H-1',
      text: 'Halo tim\n.baris bertitik',
      idempotencyKey: 'smtp-key-1',
    });

    expect(result).toEqual({
      status: 'SENT',
      provider: 'smtp',
      messageId: 'smtp-key-1',
    });
    expect(receivedCommands).toContain('AUTH LOGIN');
    expect(receivedCommands).toContain('DATA');
    expect(receivedCommands).toContain('DATA_BODY');
    expect(receivedCommands).toContain('QUIT');
  });

  it('returns FAILED when SMTP rejects auth or connection fails', async () => {
    const { port } = await startMockSmtpServer({ rejectAt: 'AUTH' });
    const notifier = new EnvEmailNotifier({
      env: {
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: String(port),
        SMTP_USER: 'mailer@catering.test',
        SMTP_PASS: 'wrong-pass',
        SMTP_FROM: 'noreply@catering.test',
      },
      logger: createNoopLogger(),
    });

    const authFail = await notifier.send({
      to: 'owner@catering.test',
      subject: 'Subj',
      text: 'Body',
      idempotencyKey: 'smtp-auth-fail',
    });
    expect(authFail).toMatchObject({ status: 'FAILED', errorCode: 'EMAIL_SMTP_ERROR' });

    const unreachableNotifier = new EnvEmailNotifier({
      env: {
        SMTP_HOST: '127.0.0.1',
        SMTP_PORT: '1',
        SMTP_FROM: 'noreply@catering.test',
      },
      timeoutMs: 1_000,
      logger: createNoopLogger(),
    });
    const connFail = await unreachableNotifier.send({
      to: 'owner@catering.test',
      subject: 'Subj',
      text: 'Body',
      idempotencyKey: 'smtp-conn-fail',
    });
    expect(connFail.status).toBe('FAILED');
  });
});
