import { EmailClient, KnownEmailSendStatus } from '@azure/communication-email';

let emailClientInstance: EmailClient | null = null;

export function getAzureEmailClient(): EmailClient | null {
  if (emailClientInstance) return emailClientInstance;
  const connStr = process.env.AZURE_COMMUNICATION_SERVICES_CONNECTION_STRING;
  if (!connStr) return null;
  emailClientInstance = new EmailClient(connStr);
  return emailClientInstance;
}

export function isAzureEmailConfigured(): boolean {
  return !!process.env.AZURE_COMMUNICATION_SERVICES_CONNECTION_STRING;
}

export interface SendOtpEmailParams {
  toEmail: string;
  otpCode: string;
  purpose: 'signup' | 'recovery';
  userName?: string;
  expiresInMinutes?: number;
}

export async function sendOtpEmail({
  toEmail,
  otpCode,
  purpose,
  userName = 'Creator',
  expiresInMinutes = 10,
}: SendOtpEmailParams): Promise<{ success: boolean; messageId?: string; error?: string }> {
  const client = getAzureEmailClient();
  if (!client) {
    console.warn('[AzureEmail] Azure Communication Services connection string is missing.');
    return {
      success: false,
      error: 'Azure Communication Services is not configured on the server.',
    };
  }

  const senderAddress =
    process.env.AZURE_COMMUNICATION_SERVICES_SENDER_EMAIL || 'DoNotReply@clipthat.in';

  const isSignup = purpose === 'signup';
  const subject = isSignup
    ? `${otpCode} is your ClipThat verification code`
    : `${otpCode} is your ClipThat password reset code`;

  const title = isSignup ? 'Verify Your Email Address' : 'Reset Your ClipThat Password';
  const subtitle = isSignup
    ? 'Welcome to ClipThat! Please use the 6-digit verification code below to verify your email address and activate your account.'
    : 'We received a request to reset your password for your ClipThat account. Enter the 6-digit code below to set a new password.';

  const htmlContent = `
<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${subject}</title>
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <style>
    body { margin: 0; padding: 0; background-color: #0c0e14; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #ffffff; }
    .container { max-width: 540px; margin: 40px auto; background-color: #12151d; border-radius: 12px; border: 1px solid #1f2430; padding: 40px 32px; text-align: center; }
    .logo { font-size: 26px; font-weight: 800; letter-spacing: -0.5px; margin-bottom: 24px; color: #ffffff; }
    .logo span { background: linear-gradient(135deg, #a855f7 0%, #3b82f6 100%); -webkit-background-clip: text; -webkit-text-fill-color: transparent; }
    .heading { font-size: 22px; font-weight: 700; color: #ffffff; margin-bottom: 12px; }
    .text { font-size: 14px; line-height: 1.6; color: #94a3b8; margin-bottom: 28px; }
    .otp-box { background-color: #1a1e29; border: 1px solid #2d3446; border-radius: 8px; padding: 20px; margin-bottom: 28px; letter-spacing: 12px; font-size: 32px; font-family: 'Courier New', Courier, monospace; font-weight: 700; color: #38bdf8; text-indent: 12px; }
    .expiry { font-size: 13px; color: #64748b; margin-bottom: 24px; }
    .footer { font-size: 12px; color: #475569; border-top: 1px solid #1e2433; padding-top: 20px; line-height: 1.5; }
  </style>
</head>
<body>
  <div class="container">
    <div class="logo">Clip<span>That</span></div>
    <div class="heading">${title}</div>
    <div class="text">Hello ${userName},<br>${subtitle}</div>
    <div class="otp-box">${otpCode}</div>
    <div class="expiry">This code will expire in <strong>${expiresInMinutes} minutes</strong>. Never share this code with anyone.</div>
    <div class="footer">
      If you did not make this request, you can safely ignore this email. No changes will be made to your ClipThat account.<br>
      © ${new Date().getFullYear()} ClipThat. All rights reserved.
    </div>
  </div>
</body>
</html>
  `.trim();

  const plainText = `
ClipThat - ${title}

Hello ${userName},

${subtitle}

Your 6-digit verification code is: ${otpCode}

This code expires in ${expiresInMinutes} minutes.

If you did not request this verification, please safely ignore this email.
© ${new Date().getFullYear()} ClipThat
  `.trim();

  try {
    const poller = await client.beginSend({
      senderAddress,
      content: {
        subject,
        plainText,
        html: htmlContent,
      },
      recipients: {
        to: [{ address: toEmail, displayName: userName }],
      },
    });

    const result = await poller.pollUntilDone();
    if (result.status === KnownEmailSendStatus.Succeeded) {
      return { success: true, messageId: result.id };
    }
    return {
      success: false,
      messageId: result.id,
      error: `Email delivery status: ${result.status}`,
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error('[AzureEmail] Failed to send email via Azure Communication Services:', err);
    return { success: false, error: message };
  }
}
