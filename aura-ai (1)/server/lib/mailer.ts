import nodemailer from 'nodemailer';

export interface SmtpConfigStatus {
  configured: boolean;
  host: string | null;
  port: number | null;
  fromEmail: string;
  fromName: string;
}

export function getSmtpStatus(): SmtpConfigStatus {
  const host = (process.env.SMTP_HOST || '').trim();
  const port = Number(process.env.SMTP_PORT || 1025);
  const fromEmail = (process.env.SMTP_FROM_EMAIL || 'noreply@aura-ai.local').trim();
  const fromName = (process.env.SMTP_FROM_NAME || 'AURA AI').trim();

  return {
    configured: Boolean(host),
    host: host || null,
    port: Number.isFinite(port) ? port : null,
    fromEmail,
    fromName,
  };
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendPasswordResetEmail(params: {
  toEmail: string;
  fullName: string;
  resetUrl: string;
}): Promise<{ delivered: boolean; error?: string }> {
  const host = (process.env.SMTP_HOST || '').trim();
  if (!host) {
    console.warn('[mailer] SMTP_HOST is not configured; password reset email could not be dispatched.');
    return { delivered: false, error: 'SMTP is not configured' };
  }

  const port = Number(process.env.SMTP_PORT || 1025);
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const user = (process.env.SMTP_USERNAME || '').trim();
  const pass = (process.env.SMTP_PASSWORD || '').trim();
  const fromEmail = (process.env.SMTP_FROM_EMAIL || 'noreply@aura-ai.local').trim();
  const fromName = (process.env.SMTP_FROM_NAME || 'AURA AI').trim();

  const transporter = nodemailer.createTransport({
    host,
    port,
    secure,
    ...(user ? { auth: { user, pass } } : {}),
    tls: {
      rejectUnauthorized: process.env.NODE_ENV === 'production',
    },
  });

  const safeName = escapeHtml(params.fullName);
  const safeResetUrl = escapeHtml(params.resetUrl);

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Reset your AURA AI password</title>
</head>
<body style="margin:0;padding:0;background-color:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:40px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background-color:#ffffff;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
          <tr>
            <td style="padding:28px 32px;border-bottom:1px solid #e2e8f0;background-color:#0f172a;">
              <span style="font-size:18px;font-weight:700;letter-spacing:-0.02em;color:#ffffff;">AURA AI</span>
              <div style="font-size:12px;color:#94a3b8;margin-top:4px;">Your Personal AI. Your Everyday Automation.</div>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 16px;font-size:20px;font-weight:600;color:#0f172a;">Reset your AURA AI password</h1>
              <p style="margin:0 0 16px;font-size:15px;line-height:1.6;color:#334155;">Hi ${safeName},</p>
              <p style="margin:0 0 24px;font-size:15px;line-height:1.6;color:#334155;">
                We received a request to reset the password for your AURA AI account. Click the button below to choose a new password.
              </p>
              <table role="presentation" cellspacing="0" cellpadding="0" style="margin:0 0 24px;">
                <tr>
                  <td style="border-radius:8px;background-color:#4f46e5;">
                    <a href="${safeResetUrl}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 24px;font-size:14px;font-weight:600;color:#ffffff;text-decoration:none;">
                      Reset Password
                    </a>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 12px;font-size:13px;line-height:1.6;color:#475569;">
                This link will expire in <strong>15 minutes</strong> and can only be used once.
              </p>
              <p style="margin:0 0 16px;font-size:13px;line-height:1.6;color:#64748b;word-break:break-all;">
                If the button does not work, copy and paste this URL into your browser:<br />
                <a href="${safeResetUrl}" style="color:#4f46e5;">${safeResetUrl}</a>
              </p>
              <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0;" />
              <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
                Security notice: If you did not request a password reset, you can safely ignore this email. Your password will remain unchanged.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    'AURA AI — Reset your password',
    '',
    `Hi ${params.fullName},`,
    '',
    'We received a request to reset the password for your AURA AI account.',
    'Open the link below to set a new password (valid for 15 minutes, single use):',
    '',
    params.resetUrl,
    '',
    'If you did not request this reset, you can safely ignore this message.',
  ].join('\n');

  try {
    await transporter.sendMail({
      from: `"${fromName.replace(/"/g, '')}" <${fromEmail}>`,
      to: params.toEmail,
      subject: 'Reset your AURA AI password',
      text,
      html,
    });
    return { delivered: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unknown SMTP error';
    console.error('[mailer] Failed to send password reset email:', message);
    return { delivered: false, error: message };
  }
}
