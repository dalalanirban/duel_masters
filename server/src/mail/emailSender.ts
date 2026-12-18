/**
 * Best-effort email transport, wire-compatible with backend mail/EmailSender.kt.
 * Sending failures must never surface as a 500 — callers log and continue.
 */
export interface EmailSender {
  send(to: string, subject: string, body: string): Promise<void>;
}

export class SmtpEmailSender implements EmailSender {
  private readonly transport: (to: string, subject: string, body: string) => Promise<void>;

  constructor(transport = noop) {
    this.transport = transport;
  }

  async send(to: string, subject: string, body: string): Promise<void> {
    await this.transport(to, subject, body);
  }
}

function noop(): Promise<void> {
  return Promise.resolve();
}

/** An EmailSender that drops messages (used in tests). */
export class NoOpEmailSender implements EmailSender {
  readonly sent: Array<{ to: string; subject: string; body: string }> = [];

  async send(to: string, subject: string, body: string): Promise<void> {
    this.sent.push({ to, subject, body });
  }
}
