import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import type { ShipmentStatus } from '../models/types.ts';
import { ALL_SHIPMENT_STATUSES } from '../models/types.ts';
import { hmacSha256, timingSafeEqualStrings } from '../utils/crypto.ts';

export interface CourierPartnerRecord {
  id: number;
  publicId: string;
  name: string;
  code: string;
  apiProvider: string | null;
  apiBaseUrl: string | null;
  apiKeyEnvVar: string | null;
  trackingUrlTemplate: string | null;
  contactPerson: string | null;
  contactPhone: string | null;
  contactEmail: string | null;
  supportUrl: string | null;
  supportsPickup: number;
  supportsSelfShip: number;
  supportsApiBooking: number;
  statusMappingJson: string;
  notes: string | null;
  isActive: number;
}

function isSafeCourierApiUrl(rawUrl: string, allowTestHttp: boolean): URL | null {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' && !(allowTestHttp && parsed.protocol === 'http:')) {
      return null;
    }
    const host = parsed.hostname.toLowerCase();
    if (!allowTestHttp && (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host.startsWith('10.') || host.startsWith('192.168.') || host.startsWith('169.254.'))) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export class CourierIntegrationService {
  private readonly db: AppDatabase;
  private readonly config: AppConfig;

  constructor(db: AppDatabase, config: AppConfig) {
    this.db = db;
    this.config = config;
  }

  buildTrackingUrl(template: string | null | undefined, awbNumber: string | null | undefined): string | null {
    if (!template || !awbNumber) return null;
    return template.replace('{awb}', encodeURIComponent(awbNumber.trim()));
  }

  parseStatusMapping(rawJson: string | null | undefined): Record<string, string> {
    if (!rawJson) return {};
    try {
      const parsed = JSON.parse(rawJson);
      return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
    } catch {
      return {};
    }
  }

  mapExternalStatus(courier: Pick<CourierPartnerRecord, 'statusMappingJson'>, externalCode: string): ShipmentStatus | null {
    const mapping = this.parseStatusMapping(courier.statusMappingJson);
    const trimmed = externalCode.trim();
    const mapped =
      mapping[trimmed] ||
      mapping[trimmed.toUpperCase()] ||
      mapping[trimmed.toLowerCase()] ||
      trimmed.toUpperCase();

    if ((ALL_SHIPMENT_STATUSES as readonly string[]).includes(mapped)) {
      return mapped as ShipmentStatus;
    }
    return null;
  }

  private resolveCourierApiKey(envVarName: string | null): string | null {
    if (!envVarName || !/^[A-Z0-9_]{3,64}$/.test(envVarName)) return null;
    return process.env[envVarName] || null;
  }

  async bookShipmentWithPartner(params: {
    courier: CourierPartnerRecord;
    shipmentNumber: string;
    orderNumber: string;
    pickupPincode: string | null;
    pickupCity: string | null;
    pickupState: string | null;
    destinationPincode: string | null;
    destinationCity: string | null;
    packageCount: number;
    deviceCount: number;
  }): Promise<{
    booked: boolean;
    bookingRef: string | null;
    awbNumber: string | null;
    trackingUrl: string | null;
    bookingStatus: string;
    message: string;
  }> {
    if (!params.courier.supportsApiBooking || !params.courier.apiBaseUrl) {
      return {
        booked: false,
        bookingRef: null,
        awbNumber: null,
        trackingUrl: null,
        bookingStatus: 'MANUAL_DISPATCH_REQUIRED',
        message: 'Courier API booking is not configured; assign AWB manually once generated with carrier.',
      };
    }

    const safeUrl = isSafeCourierApiUrl(params.courier.apiBaseUrl, this.config.nodeEnv === 'test');
    if (!safeUrl) {
      return {
        booked: false,
        bookingRef: null,
        awbNumber: null,
        trackingUrl: null,
        bookingStatus: 'INVALID_ENDPOINT_URL',
        message: 'Configured courier API endpoint failed HTTPS/SSRF validation.',
      };
    }

    const apiKey = this.resolveCourierApiKey(params.courier.apiKeyEnvVar);
    const endpoint = `${safeUrl.toString().replace(/\/$/, '')}/shipments`;
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      const resp = await fetch(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          referenceNumber: params.shipmentNumber,
          orderNumber: params.orderNumber,
          originPincode: params.pickupPincode,
          originCity: params.pickupCity,
          originState: params.pickupState,
          destinationPincode: params.destinationPincode,
          destinationCity: params.destinationCity,
          packageCount: params.packageCount,
          deviceCount: params.deviceCount,
        }),
        signal: AbortSignal.timeout(5000),
      });

      if (!resp.ok) {
        return {
          booked: false,
          bookingRef: null,
          awbNumber: null,
          trackingUrl: null,
          bookingStatus: `API_HTTP_${resp.status}`,
          message: `Courier API returned HTTP ${resp.status}; shipment left in AWAITING_DISPATCH.`,
        };
      }

      const data = (await resp.json()) as {
        bookingRef?: string;
        awbNumber?: string;
        trackingUrl?: string;
      };
      const awb = data.awbNumber?.trim() || null;
      const trackingUrl = data.trackingUrl?.trim() || this.buildTrackingUrl(params.courier.trackingUrlTemplate, awb);
      return {
        booked: true,
        bookingRef: data.bookingRef?.trim() || params.shipmentNumber,
        awbNumber: awb,
        trackingUrl,
        bookingStatus: 'BOOKED',
        message: 'Courier pickup/shipment booked via configured carrier API.',
      };
    } catch {
      return {
        booked: false,
        bookingRef: null,
        awbNumber: null,
        trackingUrl: null,
        bookingStatus: 'API_UNREACHABLE',
        message: 'Courier API did not respond reliably; no AWB or delivery status fabricated.',
      };
    }
  }

  async fetchLiveTracking(params: {
    courier: CourierPartnerRecord;
    awbNumber: string;
  }): Promise<{
    available: boolean;
    message: string;
    events: Array<{
      externalEventCode: string;
      mappedStatus: ShipmentStatus | null;
      description: string;
      location: string | null;
      occurredAt: string;
      raw: Record<string, unknown>;
    }>;
  }> {
    if (!params.courier.apiBaseUrl) {
      return {
        available: false,
        message: 'Carrier tracking API is not configured. Waiting for confirmed webhook or manual staff update; no tracking data invented.',
        events: [],
      };
    }

    const safeUrl = isSafeCourierApiUrl(params.courier.apiBaseUrl, this.config.nodeEnv === 'test');
    if (!safeUrl) {
      return {
        available: false,
        message: 'Carrier tracking API endpoint rejected by security policy.',
        events: [],
      };
    }

    const apiKey = this.resolveCourierApiKey(params.courier.apiKeyEnvVar);
    const endpoint = `${safeUrl.toString().replace(/\/$/, '')}/track/${encodeURIComponent(params.awbNumber)}`;
    try {
      const headers: Record<string, string> = {};
      if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

      const resp = await fetch(endpoint, { headers, signal: AbortSignal.timeout(5000) });
      if (!resp.ok) {
        return {
          available: false,
          message: `Carrier tracking API returned HTTP ${resp.status}. No status updated.`,
          events: [],
        };
      }

      const payload = (await resp.json()) as {
        events?: Array<{
          code?: string;
          status?: string;
          description?: string;
          location?: string;
          occurredAt?: string;
        }>;
      };
      const rawEvents = Array.isArray(payload.events) ? payload.events : [];
      const parsed = rawEvents
        .filter((e) => e && (e.code || e.status))
        .map((e) => {
          const code = String(e.code || e.status);
          return {
            externalEventCode: code,
            mappedStatus: this.mapExternalStatus(params.courier, code),
            description: String(e.description || `Carrier update: ${code}`),
            location: e.location ? String(e.location) : null,
            occurredAt: e.occurredAt ? String(e.occurredAt) : new Date().toISOString(),
            raw: e as Record<string, unknown>,
          };
        });

      return {
        available: true,
        message: parsed.length ? `Synced ${parsed.length} verified carrier event(s).` : 'Carrier returned no new events.',
        events: parsed,
      };
    } catch {
      return {
        available: false,
        message: 'Unable to reach carrier tracking API; existing verified status preserved.',
        events: [],
      };
    }
  }

  verifyWebhookSignature(rawPayload: string, signatureHeader: string | undefined): boolean {
    if (!this.config.courierWebhookSecret) {
      return true;
    }
    if (!signatureHeader) return false;
    const cleanSig = signatureHeader.replace(/^sha256=/i, '').trim();
    const expected = hmacSha256(rawPayload, this.config.courierWebhookSecret);
    return timingSafeEqualStrings(cleanSig, expected);
  }
}
