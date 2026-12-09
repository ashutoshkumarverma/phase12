import { GoogleGenAI, Type } from '@google/genai';
import type { AppConfig } from '../config/env.ts';
import { ApiError } from '../utils/http.ts';
import { assertSafeExternalHttpUrl } from '../utils/url-safety.ts';

export interface ImeiOcrExtractionResult {
  imei1: string | null;
  imei2: string | null;
  serialNumber?: string | null;
  deviceModel?: string | null;
  rawText: string;
  confidence: 'HIGH' | 'MEDIUM' | 'LOW';
  provider: string;
  requiresSellerConfirmation: true;
  isOfficialVerification?: false;
  disclaimer: string;
}

export interface IImeiOcrExtractor {
  isConfigured(): boolean;
  extractFromImage(params: { buffer: Buffer; mimeType: string }): Promise<ImeiOcrExtractionResult>;
}

export const OCR_DISCLAIMER =
  'Assisted OCR extraction is preliminary only and is NEVER treated as official IMEI verification. Extracted IMEI, serial number, and model details MUST be confirmed and independently verified.';

function cleanImeiDigits(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const digits = v.replace(/\D/g, '');
  return digits.length === 15 ? digits : null;
}

function cleanOptionalText(v: unknown, maxLen = 120): string | null {
  if (typeof v !== 'string') return null;
  const trimmed = v.trim().slice(0, maxLen);
  return trimmed.length > 0 ? trimmed : null;
}

export class GeminiImeiOcrExtractor implements IImeiOcrExtractor {
  private readonly apiKey?: string;

  constructor(apiKey = process.env.GEMINI_API_KEY) {
    this.apiKey = apiKey?.trim() || undefined;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async extractFromImage(params: { buffer: Buffer; mimeType: string }): Promise<ImeiOcrExtractionResult> {
    if (!this.apiKey) {
      throw new ApiError(
        503,
        'OCR_NOT_CONFIGURED',
        'Assisted IMEI OCR requires GEMINI_API_KEY or OCR_API_URL on the server. Enter IMEI details manually.'
      );
    }

    const ai = new GoogleGenAI({
      apiKey: this.apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: [
        {
          inlineData: {
            data: params.buffer.toString('base64'),
            mimeType: params.mimeType,
          },
        },
        {
          text: 'Extract any 15-digit IMEI 1, IMEI 2, hardware serial number (S/N or Serial No), and smartphone device model name/code visible on this phone screen, *#06# display, Settings > About screen, or box/IMEI sticker label. Return null for any field not clearly readable.',
        },
      ],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            imei1: { type: Type.STRING, nullable: true },
            imei2: { type: Type.STRING, nullable: true },
            serialNumber: { type: Type.STRING, nullable: true },
            deviceModel: { type: Type.STRING, nullable: true },
            rawText: { type: Type.STRING },
            confidence: { type: Type.STRING, enum: ['HIGH', 'MEDIUM', 'LOW'] },
          },
          required: ['rawText', 'confidence'],
        },
      },
    });

    const rawJson = response.text?.trim();
    if (!rawJson) {
      throw new ApiError(502, 'OCR_EMPTY_RESPONSE', 'OCR service returned an empty response');
    }

    let parsed: {
      imei1?: string | null;
      imei2?: string | null;
      serialNumber?: string | null;
      deviceModel?: string | null;
      rawText?: string;
      confidence?: string;
    };
    try {
      parsed = JSON.parse(rawJson) as typeof parsed;
    } catch {
      throw new ApiError(502, 'OCR_PARSE_FAILED', 'Unable to parse structured IMEI output from OCR service');
    }

    const confidence =
      parsed.confidence === 'HIGH' || parsed.confidence === 'MEDIUM' || parsed.confidence === 'LOW'
        ? parsed.confidence
        : 'MEDIUM';

    return {
      imei1: cleanImeiDigits(parsed.imei1),
      imei2: cleanImeiDigits(parsed.imei2),
      serialNumber: cleanOptionalText(parsed.serialNumber, 80),
      deviceModel: cleanOptionalText(parsed.deviceModel, 120),
      rawText: String(parsed.rawText || ''),
      confidence,
      provider: 'GEMINI_VISION_OCR',
      requiresSellerConfirmation: true,
      isOfficialVerification: false,
      disclaimer: OCR_DISCLAIMER,
    };
  }
}

export class HttpImeiOcrExtractor implements IImeiOcrExtractor {
  private readonly apiUrl?: string;
  private readonly apiKey?: string;

  constructor(apiUrl = process.env.OCR_API_URL, apiKey = process.env.OCR_API_KEY) {
    this.apiUrl = apiUrl?.trim() || undefined;
    this.apiKey = apiKey?.trim() || undefined;
  }

  isConfigured(): boolean {
    return Boolean(this.apiUrl);
  }

  async extractFromImage(params: { buffer: Buffer; mimeType: string }): Promise<ImeiOcrExtractionResult> {
    if (!this.apiUrl) {
      throw new ApiError(
        503,
        'OCR_NOT_CONFIGURED',
        'External OCR provider (OCR_API_URL) is not configured.'
      );
    }

    assertSafeExternalHttpUrl(this.apiUrl, 'OCR provider URL');

    let response: globalThis.Response;
    try {
      response = await fetch(this.apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(this.apiKey ? { Authorization: `Bearer ${this.apiKey}` } : {}),
        },
        body: JSON.stringify({
          imageBase64: params.buffer.toString('base64'),
          mimeType: params.mimeType,
          extractFields: ['imei1', 'imei2', 'serialNumber', 'deviceModel'],
        }),
      });
    } catch (err) {
      throw new ApiError(
        502,
        'OCR_PROVIDER_UNREACHABLE',
        `OCR provider request failed: ${err instanceof Error ? err.message : 'network error'}`
      );
    }

    if (!response.ok) {
      throw new ApiError(502, 'OCR_PROVIDER_ERROR', `OCR provider returned HTTP ${response.status}`);
    }

    let payload: {
      imei1?: string | null;
      imei2?: string | null;
      serialNumber?: string | null;
      deviceModel?: string | null;
      rawText?: string;
      confidence?: string;
      provider?: string;
    };
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      throw new ApiError(502, 'OCR_PARSE_FAILED', 'Unable to parse JSON response from OCR provider');
    }

    const confidence =
      payload.confidence === 'HIGH' || payload.confidence === 'MEDIUM' || payload.confidence === 'LOW'
        ? payload.confidence
        : 'MEDIUM';

    return {
      imei1: cleanImeiDigits(payload.imei1),
      imei2: cleanImeiDigits(payload.imei2),
      serialNumber: cleanOptionalText(payload.serialNumber, 80),
      deviceModel: cleanOptionalText(payload.deviceModel, 120),
      rawText: String(payload.rawText || ''),
      confidence,
      provider: cleanOptionalText(payload.provider, 60) || 'EXTERNAL_HTTP_OCR',
      requiresSellerConfirmation: true,
      isOfficialVerification: false,
      disclaimer: OCR_DISCLAIMER,
    };
  }
}

export class ConfigurableImeiOcrExtractor implements IImeiOcrExtractor {
  private readonly httpExtractor: HttpImeiOcrExtractor;
  private readonly geminiExtractor: GeminiImeiOcrExtractor;

  constructor(config?: Partial<AppConfig>) {
    this.httpExtractor = new HttpImeiOcrExtractor(config?.ocrApiUrl, config?.ocrApiKey);
    this.geminiExtractor = new GeminiImeiOcrExtractor(process.env.GEMINI_API_KEY);
  }

  isConfigured(): boolean {
    return this.httpExtractor.isConfigured() || this.geminiExtractor.isConfigured();
  }

  async extractFromImage(params: { buffer: Buffer; mimeType: string }): Promise<ImeiOcrExtractionResult> {
    if (this.httpExtractor.isConfigured()) {
      return this.httpExtractor.extractFromImage(params);
    }
    if (this.geminiExtractor.isConfigured()) {
      return this.geminiExtractor.extractFromImage(params);
    }
    throw new ApiError(
      503,
      'OCR_NOT_CONFIGURED',
      'Assisted IMEI OCR requires OCR_API_URL or GEMINI_API_KEY on the server. Enter IMEI numbers manually.'
    );
  }
}
