import crypto from 'node:crypto';
import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import type { OtpPurpose } from '../models/types.ts';
import { generatePublicId, hmacSha256, timingSafeEqualStrings } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import type { CommunicationService } from './communication.service.ts';
import { SettingsService } from './settings.service.ts';

export interface OtpSendResult {
  providerName: string;
  providerMessageId: string;
  isExternalGateway?: boolean;
}

export interface IOtpProvider {
  readonly name: string;
  readonly isExternalGateway?: boolean;
  sendOtp(mobileNumber: string, otpCode: string, purpose: OtpPurpose): Promise<OtpSendResult>;
}

export class ConsoleOtpProvider implements IOtpProvider {
  public readonly name = 'CONSOLE_DEV';
  public readonly isExternalGateway = false;

  async sendOtp(mobileNumber: string, _otpCode: string, purpose: OtpPurpose): Promise<OtpSendResult> {
    // Never log plaintext OTPs in production logs; emit only masked metadata.
    const masked = `******${mobileNumber.slice(-4)}`;
    if (process.env.NODE_ENV !== 'production') {
      console.info(`[OTP:${this.name}] Dispatched ${purpose} OTP to ${masked}`);
    }
    return {
      providerName: this.name,
      providerMessageId: `dev_${crypto.randomBytes(6).toString('hex')}`,
      isExternalGateway: false,
    };
  }
}

export class WebhookSmsOtpProvider implements IOtpProvider {
  public readonly name = 'WEBHOOK_SMS';
  public readonly isExternalGateway = true;
  private readonly url: string;
  private readonly apiKey: string;

  constructor(url: string, apiKey: string) {
    this.url = url;
    this.apiKey = apiKey;
  }

  async sendOtp(mobileNumber: string, otpCode: string, purpose: OtpPurpose): Promise<OtpSendResult> {
    if (!this.url || !this.apiKey) {
      throw new ApiError(
        503,
        'OTP_PROVIDER_NOT_CONFIGURED',
        'External SMS OTP provider credentials (OTP_PROVIDER_URL, OTP_PROVIDER_API_KEY) are not configured.'
      );
    }

    const res = await fetch(this.url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: JSON.stringify({ to: mobileNumber, code: otpCode, purpose }),
      signal: AbortSignal.timeout(8000),
    });

    const body = (await res.json().catch(() => ({}))) as { messageId?: string; id?: string; sid?: string };
    const verifiedId = body.messageId || body.id || body.sid;
    if (!res.ok || !verifiedId) {
      throw new ApiError(502, 'OTP_DELIVERY_FAILED', 'External SMS gateway failed or omitted verified message receipt');
    }
    return {
      providerName: this.name,
      providerMessageId: verifiedId,
      isExternalGateway: true,
    };
  }
}

export class OtpService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;
  private readonly settings: SettingsService;
  private readonly provider: IOtpProvider;
  private readonly communication?: CommunicationService;
  // Used strictly by test harnesses via dependency injection or test-only hook
  private lastGeneratedTestOtp: Map<string, string> = new Map();

  constructor(
    db: AppDatabase,
    config: AppConfig,
    customProvider?: IOtpProvider,
    communication?: CommunicationService
  ) {
    this.db = db;
    this.config = config;
    this.settings = new SettingsService(db);
    this.communication = communication;
    if (customProvider) {
      this.provider = customProvider;
    } else if (config.otpProvider === 'webhook') {
      this.provider = new WebhookSmsOtpProvider(config.otpProviderUrl, config.otpProviderApiKey);
    } else {
      this.provider = new ConsoleOtpProvider();
    }
  }

  async issueOtp(mobileNumber: string, purpose: OtpPurpose, ipAddress?: string) {
    const expirySeconds = this.settings.getNumber('auth.otp_expiry_seconds', 300);
    const maxAttempts = this.settings.getNumber('auth.otp_max_attempts', 5);
    const cooldownSeconds = this.settings.getNumber('auth.otp_resend_cooldown_seconds', 60);
    const hourlyLimit = this.settings.getNumber('auth.otp_hourly_limit', 10);

    // Check cooldown against latest unconsumed OTP
    const latest = this.db
      .prepare(`
        SELECT id, created_at, resend_count
        FROM otp_verifications
        WHERE mobile_number = ? AND purpose = ? AND consumed_at IS NULL
        ORDER BY id DESC LIMIT 1
      `)
      .get(mobileNumber, purpose) as { id: number; created_at: string; resend_count: number } | undefined;

    if (latest) {
      const elapsedSec = (Date.now() - new Date(latest.created_at + 'Z').getTime()) / 1000;
      if (elapsedSec < cooldownSeconds) {
        throw new ApiError(
          429,
          'OTP_RESEND_COOLDOWN',
          `Please wait ${Math.ceil(cooldownSeconds - elapsedSec)} seconds before requesting another OTP`
        );
      }
    }

    // Check hourly rate limit
    const hourlyRow = this.db
      .prepare(`
        SELECT COUNT(*) as cnt
        FROM otp_verifications
        WHERE mobile_number = ? AND datetime(created_at) >= datetime('now', '-1 hour')
      `)
      .get(mobileNumber) as { cnt: number };

    if (hourlyRow.cnt >= hourlyLimit) {
      throw new ApiError(429, 'OTP_RATE_LIMITED', 'Hourly OTP request limit exceeded for this mobile number');
    }

    // Invalidate prior active OTPs for same mobile & purpose
    this.db
      .prepare(`
        UPDATE otp_verifications
        SET consumed_at = datetime('now')
        WHERE mobile_number = ? AND purpose = ? AND consumed_at IS NULL
      `)
      .run(mobileNumber, purpose);

    const rawCode = String(crypto.randomInt(100000, 1000000));
    const otpHash = hmacSha256(`${mobileNumber}:${purpose}:${rawCode}`, this.config.authTokenSecret);
    const expiresAt = new Date(Date.now() + expirySeconds * 1000).toISOString();

    let dispatchResult: OtpSendResult;
    try {
      dispatchResult = await this.provider.sendOtp(mobileNumber, rawCode, purpose);
    } catch (err) {
      this.communication?.recordOtpDeliveryAttempt({
        mobileNumber,
        purpose,
        result: {
          status: 'FAILED',
          providerName: this.provider.name,
          errorCode: err instanceof ApiError ? err.code : 'OTP_PROVIDER_ERROR',
          errorMessage: err instanceof Error ? err.message : 'OTP delivery failed',
        },
      });
      throw err;
    }

    const isExternal = dispatchResult.isExternalGateway ?? (this.provider.name !== 'CONSOLE_DEV');
    this.communication?.recordOtpDeliveryAttempt({
      mobileNumber,
      purpose,
      result: isExternal
        ? {
            status: 'DELIVERED',
            providerName: dispatchResult.providerName,
            providerMessageId: dispatchResult.providerMessageId,
          }
        : {
            status: 'SKIPPED_UNCONFIGURED',
            providerName: dispatchResult.providerName,
            errorCode: 'CONSOLE_DEV_MODE',
            errorMessage: 'Local console OTP mode active; configure OTP_PROVIDER=webhook for real SMS delivery',
          },
    });

    const publicId = generatePublicId('otp');

    this.db
      .prepare(`
        INSERT INTO otp_verifications (
          public_id, mobile_number, purpose, otp_hash, provider_name,
          provider_message_id, max_attempts, resend_count, expires_at, ip_address
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        publicId,
        mobileNumber,
        purpose,
        otpHash,
        dispatchResult.providerName,
        dispatchResult.providerMessageId,
        maxAttempts,
        latest ? latest.resend_count + 1 : 0,
        expiresAt,
        ipAddress ?? null
      );

    if (this.config.nodeEnv === 'test') {
      this.lastGeneratedTestOtp.set(`${mobileNumber}:${purpose}`, rawCode);
    }

    return {
      otpRequestId: publicId,
      expiresInSeconds: expirySeconds,
      resendCooldownSeconds: cooldownSeconds,
      provider: dispatchResult.providerName,
    };
  }

  getTestOtp(mobileNumber: string, purpose: OtpPurpose): string | undefined {
    if (this.config.nodeEnv !== 'test') {
      return undefined;
    }
    return this.lastGeneratedTestOtp.get(`${mobileNumber}:${purpose}`);
  }

  verifyAndConsumeOtp(mobileNumber: string, purpose: OtpPurpose, otpCode: string): string {
    const row = this.db
      .prepare(`
        SELECT id, public_id, otp_hash, attempts_count, max_attempts, expires_at
        FROM otp_verifications
        WHERE mobile_number = ? AND purpose = ? AND consumed_at IS NULL
        ORDER BY id DESC LIMIT 1
      `)
      .get(mobileNumber, purpose) as
      | {
          id: number;
          public_id: string;
          otp_hash: string;
          attempts_count: number;
          max_attempts: number;
          expires_at: string;
        }
      | undefined;

    if (!row) {
      throw new ApiError(400, 'OTP_NOT_FOUND', 'No active OTP found for this mobile number and purpose');
    }

    if (new Date(row.expires_at).getTime() <= Date.now()) {
      this.db.prepare("UPDATE otp_verifications SET consumed_at = datetime('now') WHERE id = ?").run(row.id);
      throw new ApiError(400, 'OTP_EXPIRED', 'OTP has expired. Please request a new one.');
    }

    if (row.attempts_count >= row.max_attempts) {
      this.db.prepare("UPDATE otp_verifications SET consumed_at = datetime('now') WHERE id = ?").run(row.id);
      throw new ApiError(429, 'OTP_MAX_ATTEMPTS', 'Maximum OTP verification attempts exceeded');
    }

    const candidateHash = hmacSha256(`${mobileNumber}:${purpose}:${otpCode}`, this.config.authTokenSecret);
    if (!timingSafeEqualStrings(candidateHash, row.otp_hash)) {
      const nextAttempts = row.attempts_count + 1;
      this.db
        .prepare('UPDATE otp_verifications SET attempts_count = ? WHERE id = ?')
        .run(nextAttempts, row.id);
      if (nextAttempts >= row.max_attempts) {
        this.db.prepare("UPDATE otp_verifications SET consumed_at = datetime('now') WHERE id = ?").run(row.id);
      }
      throw new ApiError(400, 'INVALID_OTP', 'Invalid OTP code');
    }

    this.db
      .prepare("UPDATE otp_verifications SET verified_at = datetime('now'), consumed_at = datetime('now') WHERE id = ?")
      .run(row.id);

    return row.public_id;
  }
}
