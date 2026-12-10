export type EmailSendInput = Readonly<{
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
  requestId?: string | undefined;
}>;

export type EmailSendResult =
  | Readonly<{
      status: 'SENT';
      provider: 'smtp' | 'sendgrid' | 'custom';
      messageId?: string | undefined;
    }>
  | Readonly<{
      status: 'UNCONFIGURED';
      reason: string;
    }>
  | Readonly<{
      status: 'FAILED';
      errorCode: string;
      errorMessage: string;
    }>;

export interface EmailLogger {
  info(payload: Record<string, unknown>): void;
  warn(payload: Record<string, unknown>): void;
  error(payload: Record<string, unknown>): void;
}

export interface EmailNotifier {
  isConfigured(): boolean;
  getAdminRecipients(): readonly string[];
  getStaffRecipients(): readonly string[];
  send(input: EmailSendInput): Promise<EmailSendResult>;
}
