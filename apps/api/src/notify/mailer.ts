import { createTransport } from 'nodemailer';

export const MAILER = Symbol('MAILER');
export const ALERT_CONFIG = Symbol('ALERT_CONFIG');

export type Mail = { from: string; to: string; subject: string; text: string };

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

export type AlertConfig = { to: string; from: string };

const ADDRESS = /^[^@\s<>,;]+@[^@\s<>,;]+\.[^@\s<>,;]+$/;
const TIMEOUT_MS = 10_000;

export class SmtpMailer implements Mailer {
  private readonly transport;

  constructor(host: string, port: number) {
    this.transport = createTransport({
      host,
      port,
      secure: false,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS,
    });
  }

  async send(mail: Mail): Promise<void> {
    await this.transport.sendMail(mail);
  }
}

export function alertConfigFromEnv(env: NodeJS.ProcessEnv): AlertConfig | null {
  const to = env.FINANCE_ALERT_EMAIL?.trim() ?? '';
  const from = env.MAIL_FROM?.trim() ?? '';
  if (!ADDRESS.test(to) || !ADDRESS.test(from)) {
    return null;
  }
  return { to, from };
}

export function mailerFromEnv(env: NodeJS.ProcessEnv): Mailer | null {
  const host = env.SMTP_HOST?.trim() ?? '';
  if (host === '') {
    return null;
  }
  const raw = env.SMTP_PORT?.trim() ?? '1025';
  const port = Number(raw);
  if (!/^[0-9]{1,5}$/.test(raw) || port < 1 || port > 65535) {
    return null;
  }
  return new SmtpMailer(host, port);
}
