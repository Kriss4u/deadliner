import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/**
 * Development mailer: writes each email to var/mail/ and prints the first link,
 * so you can click "verify" without a real mail server.
 */
export class OutboxMailer implements Mailer {
  readonly sent: Mail[] = [];

  constructor(private readonly dir: string | null) {}

  async send(mail: Mail): Promise<void> {
    this.sent.push(mail);
    const link = mail.text.match(/https?:\/\/\S+/)?.[0];
    console.log(`\n[mail] to ${mail.to}: ${mail.subject}${link ? `\n       ${link}` : ''}\n`);
    if (!this.dir) return;
    await mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${Date.now()}-${mail.to.replace(/[^\w.@-]/g, '_')}.html`);
    await writeFile(file, `<!-- To: ${mail.to} | Subject: ${mail.subject} -->\n${mail.html}`);
  }
}

/** Production mailer using the Resend HTTP API (works on hosts that block SMTP ports). */
export class ResendMailer implements Mailer {
  constructor(
    private readonly apiKey: string,
    private readonly from: string,
    private readonly http: typeof fetch = fetch,
  ) {}

  async send(mail: Mail): Promise<void> {
    const res = await this.http('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: this.from, to: [mail.to], subject: mail.subject, html: mail.html, text: mail.text }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) throw new Error(`Email delivery failed: ${res.status} ${await res.text()}`);
  }
}
