import nodemailer, { type Transporter } from "nodemailer";

export interface MailMessage {
  to: string[];
  subject: string;
  text: string;
}

/** Sends email. Alerts depend on this alone; tests record what would be sent. */
export interface Mailer {
  /** False when the registry has no mail server configured: nothing is sent. */
  readonly enabled: boolean;
  send(message: MailMessage): Promise<void>;
}

/** Email through the SMTP server configured in SMTP_URL. */
export class SmtpMailer implements Mailer {
  readonly enabled = true;
  private readonly transport: Transporter;

  constructor(
    url: string,
    private readonly from: string,
  ) {
    this.transport = nodemailer.createTransport(url);
  }

  async send(message: MailMessage): Promise<void> {
    await this.transport.sendMail({ from: this.from, to: message.to, subject: message.subject, text: message.text });
  }
}

/** No mail server configured: alerts are recorded and logged only. */
export class NoMailer implements Mailer {
  readonly enabled = false;
  async send(): Promise<void> {}
}
