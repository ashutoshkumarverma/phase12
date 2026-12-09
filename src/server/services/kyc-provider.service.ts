import crypto from 'node:crypto';
import type { AppConfig } from '../config/env.ts';
import type { SellerCategory } from '../models/types.ts';
import { ApiError } from '../utils/http.ts';
import { maskAadhaarLast4, maskPan } from '../utils/crypto.ts';

export type KycVerificationMethod =
  | 'DIGILOCKER'
  | 'UIDAI_AUTHORIZED_GATEWAY'
  | 'PAN_GST_VERIFICATION'
  | 'MANUAL_DOCUMENT_REVIEW';

export type KycProviderStatus =
  | 'PENDING'
  | 'VERIFIED_MATCH'
  | 'MISMATCH'
  | 'FAILED'
  | 'UNAVAILABLE'
  | 'MANUAL_FALLBACK';

export interface KycProviderRequest {
  sellerPublicId: string;
  sellerCategory: SellerCategory;
  fullName: string;
  kycMethod: KycVerificationMethod;
  panNumber?: string;
  gstin?: string;
  aadhaarLast4?: string;
  digilockerAuthCode?: string;
  consentReference: string;
}

export interface KycProviderResponse {
  ok: boolean;
  providerName: string;
  providerStatus: KycProviderStatus;
  verificationReference: string;
  maskedSummary: Record<string, unknown>;
  failureCode?: string;
  failureReason?: string;
  manualFallbackEligible: boolean;
}

export interface IKycProviderAdapter {
  verify(req: KycProviderRequest): Promise<KycProviderResponse>;
}

/**
 * Blocks unauthorized collection/processing of raw 12-digit Aadhaar numbers or Aadhaar OTPs.
 */
export function assertNoUnauthorizedAadhaarData(payload: Record<string, unknown>): void {
  const forbiddenKeys = [
    'aadhaarNumber',
    'aadhaar_number',
    'fullAadhaar',
    'aadhaarOtp',
    'aadhaar_otp',
    'uidaiOtp',
    'biometricData',
  ];
  for (const key of forbiddenKeys) {
    if (payload[key] !== undefined && payload[key] !== null && String(payload[key]).trim() !== '') {
      throw new ApiError(
        400,
        'UNAUTHORIZED_AADHAAR_INPUT',
        'Direct Aadhaar number or Aadhaar OTP collection is strictly prohibited. Use DigiLocker, PAN/GST verification, or authorized masked references only.'
      );
    }
  }
}

export class AuthorizedHttpKycAdapter implements IKycProviderAdapter {
  private readonly gatewayUrl: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(config: AppConfig, timeoutMs = 8000) {
    this.gatewayUrl = config.kycGatewayUrl;
    this.apiKey = config.kycGatewayApiKey;
    this.timeoutMs = timeoutMs;
  }

  async verify(req: KycProviderRequest): Promise<KycProviderResponse> {
    const providerName =
      req.kycMethod === 'DIGILOCKER'
        ? 'DIGILOCKER_AUTHORIZED_GATEWAY'
        : req.kycMethod === 'PAN_GST_VERIFICATION'
          ? 'NSDL_GSTN_AUTHORIZED_API'
          : req.kycMethod === 'UIDAI_AUTHORIZED_GATEWAY'
            ? 'UIDAI_ASA_AUTHORIZED_GATEWAY'
            : 'MANUAL_REVIEW_FALLBACK';

    if (req.kycMethod === 'MANUAL_DOCUMENT_REVIEW') {
      const ref = `MREV-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
      return {
        ok: true,
        providerName: 'MANUAL_REVIEW_FALLBACK',
        providerStatus: 'MANUAL_FALLBACK',
        verificationReference: ref,
        maskedSummary: {
          mode: 'MANUAL_DOCUMENT_REVIEW',
          panMasked: req.panNumber ? maskPan(req.panNumber) : null,
          aadhaarLast4Masked: req.aadhaarLast4 ? maskAadhaarLast4(req.aadhaarLast4) : null,
          gstin: req.gstin || null,
          consentReference: req.consentReference,
        },
        manualFallbackEligible: true,
      };
    }

    if (!this.gatewayUrl || !this.apiKey) {
      const failRef = `KYC-UNCFG-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      return {
        ok: false,
        providerName,
        providerStatus: 'UNAVAILABLE',
        verificationReference: failRef,
        maskedSummary: {
          mode: req.kycMethod,
          panMasked: req.panNumber ? maskPan(req.panNumber) : null,
          aadhaarLast4Masked: req.aadhaarLast4 ? maskAadhaarLast4(req.aadhaarLast4) : null,
          gstin: req.gstin || null,
          status: 'GATEWAY_NOT_CONFIGURED',
        },
        failureCode: 'KYC_PROVIDER_UNAVAILABLE',
        failureReason:
          'Authorized KYC provider gateway is not configured in this environment. Please upload supporting documents and continue via Manual Compliance Review.',
        manualFallbackEligible: true,
      };
    }

    try {
      const response = await fetch(this.gatewayUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: AbortSignal.timeout(this.timeoutMs),
        body: JSON.stringify({
          sellerPublicId: req.sellerPublicId,
          sellerCategory: req.sellerCategory,
          fullName: req.fullName,
          method: req.kycMethod,
          panNumber: req.panNumber?.toUpperCase(),
          gstin: req.gstin?.toUpperCase(),
          aadhaarLast4: req.aadhaarLast4,
          digilockerAuthCode: req.digilockerAuthCode,
          consentReference: req.consentReference,
        }),
      });

      const body = (await response.json().catch(() => ({}))) as {
        verified?: boolean;
        status?: string;
        reference?: string;
        message?: string;
        nameMatchScore?: number;
      };

      const ref = body.reference || `KYC-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;

      if (!response.ok || body.verified === false) {
        const isMismatch = body.status === 'MISMATCH';
        return {
          ok: false,
          providerName,
          providerStatus: isMismatch ? 'MISMATCH' : 'FAILED',
          verificationReference: ref,
          maskedSummary: {
            httpStatus: response.status,
            providerStatus: body.status || 'FAILED',
            panMasked: req.panNumber ? maskPan(req.panNumber) : null,
            aadhaarLast4Masked: req.aadhaarLast4 ? maskAadhaarLast4(req.aadhaarLast4) : null,
            gstin: req.gstin || null,
          },
          failureCode: isMismatch ? 'KYC_DATA_MISMATCH' : 'KYC_PROVIDER_FAILED',
          failureReason: body.message || 'Authorized KYC verification did not pass.',
          manualFallbackEligible: true,
        };
      }

      return {
        ok: true,
        providerName,
        providerStatus: 'VERIFIED_MATCH',
        verificationReference: ref,
        maskedSummary: {
          providerStatus: 'VERIFIED_MATCH',
          nameMatchScore: body.nameMatchScore ?? 100,
          panMasked: req.panNumber ? maskPan(req.panNumber) : null,
          aadhaarLast4Masked: req.aadhaarLast4 ? maskAadhaarLast4(req.aadhaarLast4) : null,
          gstin: req.gstin || null,
          verifiedAt: new Date().toISOString(),
        },
        manualFallbackEligible: false,
      };
    } catch (err) {
      const ref = `KYC-ERR-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
      return {
        ok: false,
        providerName,
        providerStatus: 'UNAVAILABLE',
        verificationReference: ref,
        maskedSummary: {
          error: err instanceof Error ? err.message : 'Timeout or network error',
          panMasked: req.panNumber ? maskPan(req.panNumber) : null,
        },
        failureCode: 'KYC_PROVIDER_TIMEOUT',
        failureReason: 'Authorized KYC verification service timed out or could not be reached. Please try again or use Manual Review Fallback.',
        manualFallbackEligible: true,
      };
    }
  }
}
