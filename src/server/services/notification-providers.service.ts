import crypto from 'node:crypto';
import type { AppConfig } from '../config/env.ts';

export type ProviderDeliveryStatus =
  | 'DELIVERED'
  | 'FAILED'
  | 'SKIPPED_UNCONFIGURED'
  | 'REJECTED_INVALID_TOKEN';

export interface ProviderDeliveryResult {
  status: ProviderDeliveryStatus;
  providerName: string;
  providerMessageId?: string;
  httpStatus?: number;
  errorCode?: string;
  errorMessage?: string;
}

export interface PushSendPayload {
  fcmToken: string;
  platform: 'ANDROID' | 'IOS' | 'WEB';
  title: string;
  body: string;
  data?: Record<string, string>;
}

export interface EmailSendPayload {
  to: string;
  subject: string;
  text: string;
  html?: string;
  eventType: string;
  metadata?: Record<string, string>;
}

export interface SmsSendPayload {
  to: string;
  message: string;
  eventType: string;
  metadata?: Record<string, string>;
}

export interface IPushProvider {
  readonly name: string;
  isConfigured(): boolean;
  getSafeStatus(): { configured: boolean; provider: string; projectId?: string };
  sendPush(payload: PushSendPayload): Promise<ProviderDeliveryResult>;
}

export interface IEmailProvider {
  readonly name: string;
  isConfigured(): boolean;
  getSafeStatus(): { configured: boolean; provider: string; senderMasked?: string };
  sendEmail(payload: EmailSendPayload): Promise<ProviderDeliveryResult>;
}

export interface ISmsProvider {
  readonly name: string;
  isConfigured(): boolean;
  getSafeStatus(): { configured: boolean; provider: string; senderMasked?: string };
  sendSms(payload: SmsSendPayload): Promise<ProviderDeliveryResult>;
}

function assertSafeOutboundUrl(rawUrl: string, allowLocalInTest: boolean): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid outbound provider URL');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Provider URL must not embed credentials');
  }
  const hostname = parsed.hostname.toLowerCase();
  const isMetadataHost =
    hostname === '169.254.169.254' ||
    hostname === 'metadata.google.internal' ||
    hostname === 'metadata.goog';
  if (isMetadataHost) {
    throw new Error('Cloud metadata endpoints are forbidden');
  }
  const isLoopback = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1';
  if (parsed.protocol !== 'https:' && !(allowLocalInTest && isLoopback && parsed.protocol === 'http:')) {
    throw new Error('Outbound provider URL must use HTTPS');
  }
  return parsed;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '');
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!domain) return '***';
  const prefix = local.slice(0, Math.min(2, local.length));
  return `${prefix}***@${domain}`;
}

export function maskMobile(mobile: string): string {
  if (mobile.length <= 4) return '****';
  return `${'*'.repeat(Math.max(4, mobile.length - 4))}${mobile.slice(-4)}`;
}

// ============================================================================
// FIREBASE CLOUD MESSAGING (FCM HTTP v1)
// ============================================================================
export class FcmPushProvider implements IPushProvider {
  public readonly name = 'FCM_HTTP_V1';
  private readonly projectId: string;
  private readonly clientEmail: string;
  private readonly privateKey: string;
  private cachedAccessToken: { token: string; expiresAtMs: number } | null = null;

  constructor(config: Pick<AppConfig, 'fcmProjectId' | 'fcmClientEmail' | 'fcmPrivateKey'>) {
    this.projectId = config.fcmProjectId.trim();
    this.clientEmail = config.fcmClientEmail.trim();
    this.privateKey = config.fcmPrivateKey.trim();
  }

  isConfigured(): boolean {
    return Boolean(this.projectId && this.clientEmail && this.privateKey);
  }

  getSafeStatus() {
    return {
      configured: this.isConfigured(),
      provider: this.name,
      projectId: this.projectId || undefined,
    };
  }

  private async getOAuthAccessToken(): Promise<string> {
    if (this.cachedAccessToken && Date.now() < this.cachedAccessToken.expiresAtMs - 60_000) {
      return this.cachedAccessToken.token;
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = base64UrlEncode(
      JSON.stringify({
        iss: this.clientEmail,
        scope: 'https://www.googleapis.com/auth/firebase.messaging',
        aud: 'https://oauth2.googleapis.com/token',
        iat: nowSec,
        exp: nowSec + 3600,
      })
    );
    const signingInput = `${header}.${claims}`;
    const signer = crypto.createSign('RSA-SHA256');
    signer.update(signingInput);
    signer.end();
    const signature = base64UrlEncode(signer.sign(this.privateKey));
    const assertion = `${signingInput}.${signature}`;

    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    });

    const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
      signal: AbortSignal.timeout(8000),
    });

    const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
      error_description?: string;
    };

    if (!tokenRes.ok || !tokenJson.access_token) {
      throw new Error(tokenJson.error_description || tokenJson.error || `OAuth token failed (${tokenRes.status})`);
    }

    const ttlMs = Math.max(300, Number(tokenJson.expires_in || 3600)) * 1000;
    this.cachedAccessToken = {
      token: tokenJson.access_token,
      expiresAtMs: Date.now() + ttlMs,
    };
    return tokenJson.access_token;
  }

  async sendPush(payload: PushSendPayload): Promise<ProviderDeliveryResult> {
    if (!this.isConfigured()) {
      return {
        status: 'SKIPPED_UNCONFIGURED',
        providerName: this.name,
        errorCode: 'FCM_NOT_CONFIGURED',
        errorMessage: 'FCM service account credentials (FCM_PROJECT_ID, FCM_CLIENT_EMAIL, FCM_PRIVATE_KEY) are not configured',
      };
    }

    try {
      const accessToken = await this.getOAuthAccessToken();
      const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(this.projectId)}/messages:send`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: JSON.stringify({
          message: {
            token: payload.fcmToken,
            notification: {
              title: payload.title,
              body: payload.body,
            },
            data: payload.data || {},
            android: {
              priority: 'HIGH',
            },
            apns: {
              payload: {
                aps: { sound: 'default' },
              },
            },
          },
        }),
        signal: AbortSignal.timeout(8000),
      });

      const json = (await res.json().catch(() => ({}))) as {
        name?: string;
        error?: {
          code?: number;
          message?: string;
          status?: string;
          details?: Array<{ errorCode?: string }>;
        };
      };

      // Truthful delivery verification: FCM HTTP v1 returns a message resource name on real acceptance
      if (res.ok && typeof json.name === 'string' && json.name.length > 0) {
        return {
          status: 'DELIVERED',
          providerName: this.name,
          providerMessageId: json.name,
          httpStatus: res.status,
        };
      }

      const fcmDetailCode = json.error?.details?.find((d) => d.errorCode)?.errorCode || json.error?.status || '';
      const errMsg = json.error?.message || `FCM HTTP v1 rejected push (${res.status})`;
      const isInvalidToken =
        res.status === 404 ||
        fcmDetailCode === 'UNREGISTERED' ||
        fcmDetailCode === 'SENDER_ID_MISMATCH' ||
        (fcmDetailCode === 'INVALID_ARGUMENT' && errMsg.toLowerCase().includes('registration token'));

      return {
        status: isInvalidToken ? 'REJECTED_INVALID_TOKEN' : 'FAILED',
        providerName: this.name,
        httpStatus: res.status,
        errorCode: fcmDetailCode || `FCM_HTTP_${res.status}`,
        errorMessage: errMsg,
      };
    } catch (err) {
      return {
        status: 'FAILED',
        providerName: this.name,
        errorCode: 'FCM_TRANSPORT_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Unknown FCM error',
      };
    }
  }
}

// ============================================================================
// CONFIGURABLE EMAIL PROVIDER (Resend / SendGrid / Custom Webhook)
// ============================================================================
export class ConfigurableEmailProvider implements IEmailProvider {
  public readonly name: string;
  private readonly providerType: AppConfig['emailProvider'];
  private readonly apiUrl: string;
  private readonly apiKey: string;
  private readonly fromEmail: string;
  private readonly fromName: string;
  private readonly allowLocalInTest: boolean;

  constructor(config: Pick<AppConfig, 'emailProvider' | 'emailApiUrl' | 'emailApiKey' | 'emailFrom' | 'emailFromName' | 'nodeEnv'>) {
    this.providerType = config.emailProvider;
    this.name = config.emailProvider === 'disabled' ? 'EMAIL_UNCONFIGURED' : `EMAIL_${config.emailProvider.toUpperCase()}`;
    this.apiUrl = config.emailApiUrl.trim();
    this.apiKey = config.emailApiKey.trim();
    this.fromEmail = config.emailFrom.trim();
    this.fromName = config.emailFromName.trim() || 'ReCom Procurement';
    this.allowLocalInTest = config.nodeEnv === 'test';
  }

  isConfigured(): boolean {
    if (this.providerType === 'disabled') return false;
    if (!this.apiKey || !this.fromEmail) return false;
    if (this.providerType === 'webhook' && !this.apiUrl) return false;
    return true;
  }

  getSafeStatus() {
    return {
      configured: this.isConfigured(),
      provider: this.name,
      senderMasked: this.fromEmail ? maskEmail(this.fromEmail) : undefined,
    };
  }

  async sendEmail(payload: EmailSendPayload): Promise<ProviderDeliveryResult> {
    if (!this.isConfigured()) {
      return {
        status: 'SKIPPED_UNCONFIGURED',
        providerName: this.name,
        errorCode: 'EMAIL_NOT_CONFIGURED',
        errorMessage: 'Transactional email provider credentials (EMAIL_PROVIDER, EMAIL_API_KEY, EMAIL_FROM) are not configured',
      };
    }

    try {
      if (this.providerType === 'resend') {
        const res = await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            from: `${this.fromName} <${this.fromEmail}>`,
            to: [payload.to],
            subject: payload.subject,
            text: payload.text,
            ...(payload.html ? { html: payload.html } : {}),
          }),
          signal: AbortSignal.timeout(8000),
        });
        const body = (await res.json().catch(() => ({}))) as { id?: string; message?: string; name?: string };
        if (res.ok && typeof body.id === 'string' && body.id.length > 0) {
          return { status: 'DELIVERED', providerName: this.name, providerMessageId: body.id, httpStatus: res.status };
        }
        return {
          status: 'FAILED',
          providerName: this.name,
          httpStatus: res.status,
          errorCode: body.name || `RESEND_HTTP_${res.status}`,
          errorMessage: body.message || 'Resend rejected email request or omitted receipt id',
        };
      }

      if (this.providerType === 'sendgrid') {
        const res = await fetch('https://api.sendgrid.com/v3/mail/send', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
          },
          body: JSON.stringify({
            personalizations: [{ to: [{ email: payload.to }], subject: payload.subject }],
            from: { email: this.fromEmail, name: this.fromName },
            content: [
              { type: 'text/plain', value: payload.text },
              ...(payload.html ? [{ type: 'text/html', value: payload.html }] : []),
            ],
          }),
          signal: AbortSignal.timeout(8000),
        });
        const messageId = res.headers.get('x-message-id') || '';
        if (res.ok && messageId) {
          return { status: 'DELIVERED', providerName: this.name, providerMessageId: messageId, httpStatus: res.status };
        }
        const errBody = await res.text().catch(() => '');
        return {
          status: 'FAILED',
          providerName: this.name,
          httpStatus: res.status,
          errorCode: `SENDGRID_HTTP_${res.status}`,
          errorMessage: errBody.slice(0, 240) || 'SendGrid did not return verified x-message-id',
        };
      }

      // Webhook email provider
      const safeUrl = assertSafeOutboundUrl(this.apiUrl, this.allowLocalInTest);
      const res = await fetch(safeUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          from: this.fromEmail,
          fromName: this.fromName,
          to: payload.to,
          subject: payload.subject,
          text: payload.text,
          html: payload.html,
          eventType: payload.eventType,
          metadata: payload.metadata,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const body = (await res.json().catch(() => ({}))) as { messageId?: string; id?: string; error?: string };
      const msgId = body.messageId || body.id;
      if (res.ok && typeof msgId === 'string' && msgId.length > 0) {
        return { status: 'DELIVERED', providerName: this.name, providerMessageId: msgId, httpStatus: res.status };
      }
      return {
        status: 'FAILED',
        providerName: this.name,
        httpStatus: res.status,
        errorCode: `EMAIL_WEBHOOK_HTTP_${res.status}`,
        errorMessage: body.error || 'Email webhook failed or did not return a verified messageId',
      };
    } catch (err) {
      return {
        status: 'FAILED',
        providerName: this.name,
        errorCode: 'EMAIL_TRANSPORT_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Unknown email transport error',
      };
    }
  }
}

// ============================================================================
// CONFIGURABLE SMS PROVIDER (Webhook / Twilio / MSG91)
// ============================================================================
export class ConfigurableSmsProvider implements ISmsProvider {
  public readonly name: string;
  private readonly providerType: AppConfig['smsProvider'];
  private readonly apiUrl: string;
  private readonly apiKey: string;
  private readonly senderId: string;
  private readonly accountSid: string;
  private readonly authToken: string;
  private readonly fromNumber: string;
  private readonly allowLocalInTest: boolean;

  constructor(
    config: Pick<
      AppConfig,
      'smsProvider' | 'smsApiUrl' | 'smsApiKey' | 'smsSenderId' | 'smsAccountSid' | 'smsAuthToken' | 'smsFromNumber' | 'nodeEnv'
    >
  ) {
    this.providerType = config.smsProvider;
    this.name = config.smsProvider === 'disabled' ? 'SMS_UNCONFIGURED' : `SMS_${config.smsProvider.toUpperCase()}`;
    this.apiUrl = config.smsApiUrl.trim();
    this.apiKey = config.smsApiKey.trim();
    this.senderId = config.smsSenderId.trim();
    this.accountSid = config.smsAccountSid.trim();
    this.authToken = config.smsAuthToken.trim();
    this.fromNumber = config.smsFromNumber.trim();
    this.allowLocalInTest = config.nodeEnv === 'test';
  }

  isConfigured(): boolean {
    if (this.providerType === 'disabled') return false;
    if (this.providerType === 'twilio') {
      return Boolean(this.accountSid && this.authToken && this.fromNumber);
    }
    if (this.providerType === 'msg91') {
      return Boolean(this.apiKey && this.senderId);
    }
    return Boolean(this.apiUrl && this.apiKey);
  }

  getSafeStatus() {
    return {
      configured: this.isConfigured(),
      provider: this.name,
      senderMasked: this.fromNumber ? maskMobile(this.fromNumber) : this.senderId || undefined,
    };
  }

  async sendSms(payload: SmsSendPayload): Promise<ProviderDeliveryResult> {
    if (!this.isConfigured()) {
      return {
        status: 'SKIPPED_UNCONFIGURED',
        providerName: this.name,
        errorCode: 'SMS_NOT_CONFIGURED',
        errorMessage: 'Transactional SMS provider credentials (SMS_PROVIDER, SMS_API_KEY / gateway credentials) are not configured',
      };
    }

    try {
      if (this.providerType === 'twilio') {
        const endpoint = `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(this.accountSid)}/Messages.json`;
        const authHeader = Buffer.from(`${this.accountSid}:${this.authToken}`).toString('base64');
        const form = new URLSearchParams({
          To: payload.to,
          From: this.fromNumber,
          Body: payload.message,
        });
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            Authorization: `Basic ${authHeader}`,
          },
          body: form.toString(),
          signal: AbortSignal.timeout(8000),
        });
        const body = (await res.json().catch(() => ({}))) as { sid?: string; message?: string; code?: number };
        if (res.ok && typeof body.sid === 'string' && body.sid.length > 0) {
          return { status: 'DELIVERED', providerName: this.name, providerMessageId: body.sid, httpStatus: res.status };
        }
        return {
          status: 'FAILED',
          providerName: this.name,
          httpStatus: res.status,
          errorCode: body.code ? `TWILIO_${body.code}` : `TWILIO_HTTP_${res.status}`,
          errorMessage: body.message || 'Twilio rejected SMS or omitted sid',
        };
      }

      if (this.providerType === 'msg91') {
        const endpoint = this.apiUrl
          ? assertSafeOutboundUrl(this.apiUrl, this.allowLocalInTest).toString()
          : 'https://api.msg91.com/api/v2/sendsms';
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            authkey: this.apiKey,
          },
          body: JSON.stringify({
            sender: this.senderId,
            route: '4',
            country: '91',
            sms: [{ message: payload.message, to: [payload.to.replace(/^\+91/, '')] }],
          }),
          signal: AbortSignal.timeout(8000),
        });
        const body = (await res.json().catch(() => ({}))) as { type?: string; message?: string; request_id?: string };
        const receiptId = body.request_id || (body.type === 'success' ? body.message : undefined);
        if (res.ok && receiptId) {
          return { status: 'DELIVERED', providerName: this.name, providerMessageId: String(receiptId), httpStatus: res.status };
        }
        return {
          status: 'FAILED',
          providerName: this.name,
          httpStatus: res.status,
          errorCode: `MSG91_HTTP_${res.status}`,
          errorMessage: body.message || 'MSG91 rejected SMS request',
        };
      }

      const safeUrl = assertSafeOutboundUrl(this.apiUrl, this.allowLocalInTest);
      const res = await fetch(safeUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        body: JSON.stringify({
          to: payload.to,
          message: payload.message,
          senderId: this.senderId || undefined,
          eventType: payload.eventType,
          metadata: payload.metadata,
        }),
        signal: AbortSignal.timeout(8000),
      });
      const body = (await res.json().catch(() => ({}))) as { messageId?: string; id?: string; sid?: string; error?: string };
      const msgId = body.messageId || body.id || body.sid;
      if (res.ok && typeof msgId === 'string' && msgId.length > 0) {
        return { status: 'DELIVERED', providerName: this.name, providerMessageId: msgId, httpStatus: res.status };
      }
      return {
        status: 'FAILED',
        providerName: this.name,
        httpStatus: res.status,
        errorCode: `SMS_WEBHOOK_HTTP_${res.status}`,
        errorMessage: body.error || 'SMS webhook failed or omitted verified receipt id',
      };
    } catch (err) {
      return {
        status: 'FAILED',
        providerName: this.name,
        errorCode: 'SMS_TRANSPORT_ERROR',
        errorMessage: err instanceof Error ? err.message : 'Unknown SMS transport error',
      };
    }
  }
}
