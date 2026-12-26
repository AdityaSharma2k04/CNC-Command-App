import nodemailer from 'nodemailer';
import type { OtpPurpose } from '@cnc/shared';
import { getEnv } from './env.js';

export interface SendOtpResult {
  deliveredVia: 'smtp' | 'console';
  devOtpHint?: string;
}

export async function sendOtpEmail(
  email: string,
  code: string,
  purpose: OtpPurpose,
): Promise<SendOtpResult> {
  const cfg = getEnv();
  const subject =
    purpose === 'register'
      ? 'CNC Command — Verify Your Account'
      : 'CNC Command — Password Reset Code';
  const text = `Your CNC Command 6-digit verification code is: ${code}. It expires in 15 minutes.`;

  if (cfg.SMTP_HOST) {
    const transporter = nodemailer.createTransport({
      host: cfg.SMTP_HOST,
      port: cfg.SMTP_PORT,
      secure: cfg.SMTP_PORT === 465,
      auth:
        cfg.SMTP_USER && cfg.SMTP_PASS
          ? { user: cfg.SMTP_USER, pass: cfg.SMTP_PASS }
          : undefined,
    });

    await transporter.sendMail({
      from: cfg.SMTP_FROM,
      to: email,
      subject,
      text,
    });

    return { deliveredVia: 'smtp' };
  }

  console.log(`[DEV OTP] purpose=${purpose} email=${email} code=${code}`);
  if (cfg.NODE_ENV === 'development') {
    return { deliveredVia: 'console', devOtpHint: code };
  }
  return { deliveredVia: 'console' };
}
