import type { AppDatabase } from '../db/database.ts';
import type { AppConfig } from '../config/env.ts';
import { generateImmutableRef, generatePublicId } from '../utils/crypto.ts';
import { ApiError } from '../utils/http.ts';
import { AuditService } from './audit.service.ts';
import {
  ConfigurableEmailProvider,
  ConfigurableSmsProvider,
  FcmPushProvider,
  maskEmail,
  maskMobile,
  type IEmailProvider,
  type IPushProvider,
  type ISmsProvider,
  type ProviderDeliveryResult,
} from './notification-providers.service.ts';
import { SettingsService } from './settings.service.ts';
import { StorageService } from './storage.service.ts';

export const SUPPORT_TICKET_CATEGORIES = [
  'REGISTRATION',
  'KYC',
  'SELL_ORDERS',
  'ORDER',
  'PRICING',
  'COURIER',
  'LOGISTICS',
  'INSPECTION',
  'PAYMENT',
  'DOCUMENTS',
  'ACCOUNT',
  'OTHER',
] as const;

export type SupportTicketCategory = (typeof SUPPORT_TICKET_CATEGORIES)[number];

export type NotificationEventType =
  | 'REGISTRATION_COMPLETED'
  | 'KYC_SUBMITTED'
  | 'KYC_APPROVED'
  | 'KYC_REJECTED'
  | 'ORDER_CREATED'
  | 'INITIAL_OFFER_SENT'
  | 'OFFER_ACCEPTED'
  | 'REVISED_OFFER_SENT'
  | 'DISPATCH_AUTHORIZED'
  | 'CHECKPOINT_ASSIGNED'
  | 'SHIPMENT_UPDATED'
  | 'DEVICE_RECEIVED'
  | 'INSPECTION_RESULT'
  | 'FINAL_OFFER_SENT'
  | 'PURCHASE_COMPLETED'
  | 'PAYMENT_UPDATED'
  | 'DOCUMENT_AVAILABLE'
  | 'ACCOUNT_SECURITY_ALERT'
  | 'SUPPORT_TICKET_UPDATE'
  | 'LOYALTY_REWARD_EARNED'
  | 'OTP_DISPATCHED'
  | 'ADMIN_TEST_DISPATCH';

export interface NotificationDispatchInput {
  userId: number;
  eventType: NotificationEventType;
  category?: string;
  title: string;
  body: string;
  smsText?: string;
  emailSubject?: string;
  referenceType?: string;
  referenceId?: string;
  deepLink?: string;
  data?: Record<string, string>;
  forceCritical?: boolean;
  includePush?: boolean;
  includeEmail?: boolean;
  includeSms?: boolean;
}

export interface NotificationProviders {
  pushProvider?: IPushProvider;
  emailProvider?: IEmailProvider;
  smsProvider?: ISmsProvider;
}

const EVENT_DEFAULTS: Record<NotificationEventType, { category: string; routePrefix: string }> = {
  REGISTRATION_COMPLETED: { category: 'ACCOUNT', routePrefix: '/dashboard' },
  KYC_SUBMITTED: { category: 'KYC', routePrefix: '/kyc' },
  KYC_APPROVED: { category: 'KYC', routePrefix: '/kyc' },
  KYC_REJECTED: { category: 'KYC', routePrefix: '/kyc' },
  ORDER_CREATED: { category: 'ORDER', routePrefix: '/orders' },
  INITIAL_OFFER_SENT: { category: 'OFFER', routePrefix: '/orders' },
  OFFER_ACCEPTED: { category: 'OFFER', routePrefix: '/orders' },
  REVISED_OFFER_SENT: { category: 'OFFER', routePrefix: '/orders' },
  DISPATCH_AUTHORIZED: { category: 'LOGISTICS', routePrefix: '/orders' },
  CHECKPOINT_ASSIGNED: { category: 'LOGISTICS', routePrefix: '/orders' },
  SHIPMENT_UPDATED: { category: 'LOGISTICS', routePrefix: '/shipments' },
  DEVICE_RECEIVED: { category: 'LOGISTICS', routePrefix: '/orders' },
  INSPECTION_RESULT: { category: 'INSPECTION', routePrefix: '/orders' },
  FINAL_OFFER_SENT: { category: 'OFFER', routePrefix: '/orders' },
  PURCHASE_COMPLETED: { category: 'PURCHASE', routePrefix: '/orders' },
  PAYMENT_UPDATED: { category: 'PAYMENT', routePrefix: '/payments' },
  DOCUMENT_AVAILABLE: { category: 'DOCUMENTS', routePrefix: '/documents' },
  ACCOUNT_SECURITY_ALERT: { category: 'ACCOUNT', routePrefix: '/settings' },
  SUPPORT_TICKET_UPDATE: { category: 'SUPPORT', routePrefix: '/support' },
  LOYALTY_REWARD_EARNED: { category: 'LOYALTY', routePrefix: '/loyalty' },
  OTP_DISPATCHED: { category: 'ACCOUNT', routePrefix: '/settings' },
  ADMIN_TEST_DISPATCH: { category: 'SYSTEM', routePrefix: '/notifications' },
};

export function resolveDeepLink(
  eventType: NotificationEventType,
  referenceType?: string,
  referenceId?: string,
  explicitDeepLink?: string
): string {
  if (explicitDeepLink) return explicitDeepLink;
  if (referenceType === 'sell_orders' && referenceId) {
    if (
      eventType === 'INITIAL_OFFER_SENT' ||
      eventType === 'REVISED_OFFER_SENT' ||
      eventType === 'FINAL_OFFER_SENT' ||
      eventType === 'OFFER_ACCEPTED'
    ) {
      return `/orders/${referenceId}?tab=offers`;
    }
    if (eventType === 'INSPECTION_RESULT') {
      return `/orders/${referenceId}?tab=inspection`;
    }
    if (
      eventType === 'DISPATCH_AUTHORIZED' ||
      eventType === 'CHECKPOINT_ASSIGNED' ||
      eventType === 'DEVICE_RECEIVED'
    ) {
      return `/orders/${referenceId}?tab=logistics`;
    }
    return `/orders/${referenceId}`;
  }
  if (referenceType === 'shipments' && referenceId) {
    return `/shipments/${referenceId}`;
  }
  if (referenceType === 'documents' && referenceId) {
    return `/documents/${referenceId}`;
  }
  if (referenceType === 'support_tickets' && referenceId) {
    return `/support/${referenceId}`;
  }
  if (referenceType === 'payments' && referenceId) {
    return `/payments/${referenceId}`;
  }
  if (referenceType === 'seller_kyc') {
    return '/kyc';
  }
  return EVENT_DEFAULTS[eventType]?.routePrefix || '/notifications';
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class CommunicationService {
  private readonly db: AppDatabase;
  private readonly settings: SettingsService;
  private readonly audit: AuditService;
  private readonly pushProvider: IPushProvider;
  private readonly emailProvider: IEmailProvider;
  private readonly smsProvider: ISmsProvider;
  private readonly appUrl: string;
  private readonly pendingDispatches = new Set<Promise<unknown>>();

  constructor(db: AppDatabase, config?: AppConfig, providers?: NotificationProviders) {
    this.db = db;
    this.settings = new SettingsService(db);
    this.audit = new AuditService(db);
    this.appUrl = config?.appUrl || 'http://localhost:3000';
    this.pushProvider =
      providers?.pushProvider ||
      new FcmPushProvider(
        config || {
          fcmProjectId: '',
          fcmClientEmail: '',
          fcmPrivateKey: '',
        }
      );
    this.emailProvider =
      providers?.emailProvider ||
      new ConfigurableEmailProvider(
        config || {
          emailProvider: 'disabled',
          emailApiUrl: '',
          emailApiKey: '',
          emailFrom: '',
          emailFromName: 'ReCom Procurement',
          nodeEnv: 'development',
        }
      );
    this.smsProvider =
      providers?.smsProvider ||
      new ConfigurableSmsProvider(
        config || {
          smsProvider: 'disabled',
          smsApiUrl: '',
          smsApiKey: '',
          smsSenderId: '',
          smsAccountSid: '',
          smsAuthToken: '',
          smsFromNumber: '',
          nodeEnv: 'development',
        }
      );
  }

  async flushPendingDispatches(): Promise<void> {
    while (this.pendingDispatches.size > 0) {
      await Promise.allSettled([...this.pendingDispatches]);
    }
  }

  private trackPending<T>(promise: Promise<T>): Promise<T> {
    this.pendingDispatches.add(promise);
    promise.finally(() => {
      this.pendingDispatches.delete(promise);
    });
    return promise;
  }

  private insertNotificationRow(input: NotificationDispatchInput): {
    notificationId: number | null;
    publicId: string | null;
    deepLink: string;
    category: string;
  } {
    const deepLink = resolveDeepLink(input.eventType, input.referenceType, input.referenceId, input.deepLink);
    const category = input.category || EVENT_DEFAULTS[input.eventType]?.category || 'SYSTEM';
    const inAppEnabled = this.settings.getBoolean('notifications.in_app_enabled', true);

    if (!inAppEnabled && !input.forceCritical) {
      return { notificationId: null, publicId: null, deepLink, category };
    }

    const publicId = generatePublicId('ntf');
    const res = this.db
      .prepare(`
        INSERT INTO notifications (
          public_id, user_id, channel, category, event_type, title, body,
          reference_type, reference_id, deep_link, metadata_json
        ) VALUES (?, ?, 'IN_APP', ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        publicId,
        input.userId,
        category,
        input.eventType,
        input.title,
        input.body,
        input.referenceType ?? null,
        input.referenceId ?? null,
        deepLink,
        input.data ? JSON.stringify(input.data) : null
      );

    return {
      notificationId: Number(res.lastInsertRowid),
      publicId,
      deepLink,
      category,
    };
  }

  private recordDeliveryLog(params: {
    notificationId: number | null;
    userId: number | null;
    eventType: string;
    channel: 'IN_APP' | 'PUSH' | 'EMAIL' | 'SMS';
    recipientMasked?: string;
    result: ProviderDeliveryResult;
  }) {
    const publicId = generatePublicId('dlv');
    this.db
      .prepare(`
        INSERT INTO notification_deliveries (
          public_id, notification_id, user_id, event_type, channel,
          provider_name, recipient_masked, delivery_status,
          provider_message_id, http_status, error_code, error_message, delivered_at
        ) VALUES (
          ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
          CASE WHEN ? = 'DELIVERED' THEN datetime('now') ELSE NULL END
        )
      `)
      .run(
        publicId,
        params.notificationId,
        params.userId,
        params.eventType,
        params.channel,
        params.result.providerName,
        params.recipientMasked ?? null,
        params.result.status,
        params.result.providerMessageId ?? null,
        params.result.httpStatus ?? null,
        params.result.errorCode ?? null,
        params.result.errorMessage ?? null,
        params.result.status
      );

    return {
      publicId,
      channel: params.channel,
      providerName: params.result.providerName,
      recipientMasked: params.recipientMasked ?? null,
      status: params.result.status,
      providerMessageId: params.result.providerMessageId ?? null,
      httpStatus: params.result.httpStatus ?? null,
      errorCode: params.result.errorCode ?? null,
      errorMessage: params.result.errorMessage ?? null,
    };
  }

  private async deliverExternalChannels(
    input: NotificationDispatchInput,
    inserted: { notificationId: number | null; publicId: string | null; deepLink: string; category: string },
    logNoTokenPush = false
  ) {
    // Microtask yield ensures any synchronous caller transaction commits before async delivery logs run
    await Promise.resolve();

    const logs: Array<ReturnType<CommunicationService['recordDeliveryLog']>> = [];

    if (inserted.notificationId && inserted.publicId) {
      logs.push(
        this.recordDeliveryLog({
          notificationId: inserted.notificationId,
          userId: input.userId,
          eventType: input.eventType,
          channel: 'IN_APP',
          recipientMasked: `user#${input.userId}`,
          result: {
            status: 'DELIVERED',
            providerName: 'INTERNAL_NOTIFICATION_CENTER',
            providerMessageId: inserted.publicId,
          },
        })
      );
    }

    const user = this.db
      .prepare('SELECT id, mobile_number, email, account_status FROM users WHERE id = ? AND deleted_at IS NULL')
      .get(input.userId) as
      | { id: number; mobile_number: string; email: string | null; account_status: string }
      | undefined;
    if (!user) return logs;

    const prefs = this.db
      .prepare('SELECT sms_enabled, email_enabled, push_enabled FROM notification_preferences WHERE user_id = ?')
      .get(input.userId) as { sms_enabled: number; email_enabled: number; push_enabled: number } | undefined;

    const sysPush = this.settings.getBoolean('notifications.push_enabled', true);
    const sysEmail = this.settings.getBoolean('notifications.email_enabled', true);
    const sysSms = this.settings.getBoolean('notifications.sms_enabled', true);

    const allowPush = (input.includePush ?? true) && sysPush && (input.forceCritical || (prefs ? prefs.push_enabled === 1 : true));
    const allowEmail = (input.includeEmail ?? true) && sysEmail && (input.forceCritical || (prefs ? prefs.email_enabled === 1 : true));
    const allowSms = (input.includeSms ?? true) && sysSms && (input.forceCritical || (prefs ? prefs.sms_enabled === 1 : true));

    if (allowPush) {
      const tokens = this.db
        .prepare('SELECT id, fcm_token, platform FROM user_push_tokens WHERE user_id = ? AND is_active = 1')
        .all(input.userId) as Array<{ id: number; fcm_token: string; platform: 'ANDROID' | 'IOS' | 'WEB' }>;

      if (tokens.length === 0 && logNoTokenPush) {
        logs.push(
          this.recordDeliveryLog({
            notificationId: inserted.notificationId,
            userId: input.userId,
            eventType: input.eventType,
            channel: 'PUSH',
            recipientMasked: 'no_registered_device_token',
            result: {
              status: this.pushProvider.isConfigured() ? 'FAILED' : 'SKIPPED_UNCONFIGURED',
              providerName: this.pushProvider.name,
              errorCode: 'NO_ACTIVE_PUSH_TOKEN',
              errorMessage: 'User has no active registered FCM push device token',
            },
          })
        );
      }

      for (const t of tokens) {
        const result = await this.pushProvider.sendPush({
          fcmToken: t.fcm_token,
          platform: t.platform,
          title: input.title,
          body: input.body,
          data: {
            eventType: input.eventType,
            category: inserted.category,
            deepLink: inserted.deepLink,
            ...(inserted.publicId ? { notificationPublicId: inserted.publicId } : {}),
            ...(input.referenceType ? { referenceType: input.referenceType } : {}),
            ...(input.referenceId ? { referenceId: input.referenceId } : {}),
            ...(input.data || {}),
          },
        });

        this.db
          .prepare(`
            UPDATE user_push_tokens
            SET last_delivery_status = ?,
                last_delivery_error = ?,
                is_active = CASE WHEN ? = 'REJECTED_INVALID_TOKEN' THEN 0 ELSE is_active END,
                updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(
            result.status,
            result.errorMessage ?? null,
            result.status,
            t.id
          );

        logs.push(
          this.recordDeliveryLog({
            notificationId: inserted.notificationId,
            userId: input.userId,
            eventType: input.eventType,
            channel: 'PUSH',
            recipientMasked: `${t.platform}:${t.fcm_token.slice(0, 6)}...${t.fcm_token.slice(-4)}`,
            result,
          })
        );
      }
    }

    if (allowEmail && user.email) {
      const subject = input.emailSubject || `[ReCom Procurement] ${input.title}`;
      const text = `${input.title}\n\n${input.body}\n\nView details: ${this.appUrl}${inserted.deepLink}`;
      const html = `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;color:#0f172a">
          <h2 style="margin-bottom:8px">${escapeHtml(input.title)}</h2>
          <p style="line-height:1.5;color:#334155">${escapeHtml(input.body)}</p>
          <p style="margin-top:20px">
            <a href="${escapeHtml(this.appUrl + inserted.deepLink)}" style="background:#0f172a;color:#fff;padding:10px 16px;text-decoration:none;border-radius:6px;display:inline-block">Open in ReCom</a>
          </p>
          <hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0" />
          <p style="font-size:12px;color:#64748b">Reference: ${escapeHtml(input.referenceId || input.eventType)}</p>
        </div>
      `;
      const result = await this.emailProvider.sendEmail({
        to: user.email,
        subject,
        text,
        html,
        eventType: input.eventType,
        metadata: {
          ...(input.referenceType ? { referenceType: input.referenceType } : {}),
          ...(input.referenceId ? { referenceId: input.referenceId } : {}),
        },
      });
      logs.push(
        this.recordDeliveryLog({
          notificationId: inserted.notificationId,
          userId: input.userId,
          eventType: input.eventType,
          channel: 'EMAIL',
          recipientMasked: maskEmail(user.email),
          result,
        })
      );
    }

    if (allowSms && user.mobile_number) {
      const smsMessage = input.smsText || `${input.title}: ${input.body}`.slice(0, 320);
      const result = await this.smsProvider.sendSms({
        to: user.mobile_number,
        message: smsMessage,
        eventType: input.eventType,
        metadata: {
          ...(input.referenceType ? { referenceType: input.referenceType } : {}),
          ...(input.referenceId ? { referenceId: input.referenceId } : {}),
        },
      });
      logs.push(
        this.recordDeliveryLog({
          notificationId: inserted.notificationId,
          userId: input.userId,
          eventType: input.eventType,
          channel: 'SMS',
          recipientMasked: maskMobile(user.mobile_number),
          result,
        })
      );
    }

    return logs;
  }

  /**
   * Synchronous in-app creation + tracked external Push/Email/SMS dispatch.
   * Safe to invoke from inside synchronous SQLite transactions.
   */
  notifyEvent(input: NotificationDispatchInput): { publicId: string | null; deepLink: string } {
    const inserted = this.insertNotificationRow(input);
    void this.trackPending(
      this.deliverExternalChannels(input, inserted).catch((err) => {
        console.error('[NotificationDispatchError]', input.eventType, err);
      })
    );
    return { publicId: inserted.publicId, deepLink: inserted.deepLink };
  }

  /**
   * Awaited multi-channel dispatch returning truthful delivery records per channel.
   */
  async dispatchEventAndAwait(input: NotificationDispatchInput, logNoTokenPush = true) {
    const inserted = this.insertNotificationRow(input);
    const deliveries = await this.trackPending(this.deliverExternalChannels(input, inserted, logNoTokenPush));
    return {
      publicId: inserted.publicId,
      deepLink: inserted.deepLink,
      category: inserted.category,
      eventType: input.eventType,
      deliveries,
    };
  }

  notifyActiveAdmins(input: Omit<NotificationDispatchInput, 'userId'>) {
    const admins = this.db
      .prepare("SELECT u.id FROM admin_users au JOIN users u ON u.id = au.user_id WHERE au.is_active = 1 AND u.account_status = 'ACTIVE'")
      .all() as Array<{ id: number }>;
    for (const adm of admins) {
      this.notifyEvent({
        ...input,
        userId: adm.id,
        includeSms: false,
      });
    }
  }

  recordOtpDeliveryAttempt(params: {
    mobileNumber: string;
    purpose: string;
    result: ProviderDeliveryResult;
  }) {
    const userRow = this.db
      .prepare('SELECT id FROM users WHERE mobile_number = ? AND deleted_at IS NULL')
      .get(params.mobileNumber) as { id: number } | undefined;

    return this.recordDeliveryLog({
      notificationId: null,
      userId: userRow?.id ?? null,
      eventType: `OTP_${params.purpose}`,
      channel: 'SMS',
      recipientMasked: maskMobile(params.mobileNumber),
      result: params.result,
    });
  }

  // Backward-compatible wrapper
  sendNotification(input: {
    userId: number;
    channel?: 'IN_APP' | 'SMS' | 'EMAIL' | 'PUSH';
    category: string;
    eventType?: NotificationEventType;
    title: string;
    body: string;
    referenceType?: string;
    referenceId?: string;
    deepLink?: string;
  }) {
    const eventType = input.eventType || 'ORDER_CREATED';
    const res = this.notifyEvent({
      userId: input.userId,
      eventType,
      category: input.category,
      title: input.title,
      body: input.body,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      deepLink: input.deepLink,
    });
    return { publicId: res.publicId || generatePublicId('ntf') };
  }

  // ============================================================================
  // PUSH TOKEN MANAGEMENT (FCM)
  // ============================================================================
  registerPushToken(
    userId: number,
    input: {
      fcmToken: string;
      platform: 'ANDROID' | 'IOS' | 'WEB';
      deviceId?: string;
      deviceName?: string;
      appVersion?: string;
    }
  ) {
    const token = input.fcmToken.trim();
    const existing = this.db
      .prepare('SELECT id, public_id FROM user_push_tokens WHERE user_id = ? AND fcm_token = ?')
      .get(userId, token) as { id: number; public_id: string } | undefined;

    if (existing) {
      this.db
        .prepare(`
          UPDATE user_push_tokens
          SET platform = ?, device_id = COALESCE(?, device_id), device_name = COALESCE(?, device_name),
              app_version = COALESCE(?, app_version), is_active = 1,
              last_seen_at = datetime('now'), updated_at = datetime('now')
          WHERE id = ?
        `)
        .run(input.platform, input.deviceId ?? null, input.deviceName ?? null, input.appVersion ?? null, existing.id);
      return { publicId: existing.public_id, platform: input.platform, isActive: true };
    }

    const publicId = generatePublicId('ptk');
    this.db
      .prepare(`
        INSERT INTO user_push_tokens (
          public_id, user_id, fcm_token, platform, device_id, device_name, app_version, is_active
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1)
      `)
      .run(
        publicId,
        userId,
        token,
        input.platform,
        input.deviceId ?? null,
        input.deviceName ?? null,
        input.appVersion ?? null
      );

    return { publicId, platform: input.platform, isActive: true };
  }

  unregisterPushToken(userId: number, tokenOrPublicId: string) {
    const res = this.db
      .prepare(`
        UPDATE user_push_tokens
        SET is_active = 0, updated_at = datetime('now')
        WHERE user_id = ? AND (public_id = ? OR fcm_token = ?)
      `)
      .run(userId, tokenOrPublicId, tokenOrPublicId);
    if (res.changes === 0) {
      throw new ApiError(404, 'PUSH_TOKEN_NOT_FOUND', 'Push token not found for this user');
    }
    return { deactivated: true };
  }

  listUserPushTokens(userId: number) {
    const rows = this.db
      .prepare(`
        SELECT public_id AS publicId, fcm_token AS fcmToken, platform,
               device_id AS deviceId, device_name AS deviceName, app_version AS appVersion,
               is_active AS isActive, last_seen_at AS lastSeenAt,
               last_delivery_status AS lastDeliveryStatus, last_delivery_error AS lastDeliveryError,
               updated_at AS updatedAt
        FROM user_push_tokens
        WHERE user_id = ?
        ORDER BY id DESC
      `)
      .all(userId) as Array<Record<string, unknown>>;

    return rows.map((r) => {
      const tok = String(r.fcmToken || '');
      return {
        publicId: r.publicId,
        tokenMasked: tok.length > 10 ? `${tok.slice(0, 6)}...${tok.slice(-4)}` : '****',
        platform: r.platform,
        deviceId: r.deviceId,
        deviceName: r.deviceName,
        appVersion: r.appVersion,
        isActive: r.isActive === 1,
        lastSeenAt: r.lastSeenAt,
        lastDeliveryStatus: r.lastDeliveryStatus,
        lastDeliveryError: r.lastDeliveryError,
        updatedAt: r.updatedAt,
      };
    });
  }

  // ============================================================================
  // NOTIFICATION CENTRE
  // ============================================================================
  listNotifications(
    userId: number,
    pagination: { limit: number; offset: number },
    filters?: { category?: string; unreadOnly?: boolean; eventType?: string }
  ) {
    const conditions: string[] = ['user_id = ?'];
    const params: unknown[] = [userId];

    if (filters?.category && filters.category !== 'ALL') {
      conditions.push('category = ?');
      params.push(filters.category);
    }
    if (filters?.unreadOnly) {
      conditions.push('is_read = 0');
    }
    if (filters?.eventType) {
      conditions.push('event_type = ?');
      params.push(filters.eventType);
    }

    const whereClause = conditions.join(' AND ');

    const countRow = this.db
      .prepare(`SELECT COUNT(*) as cnt FROM notifications WHERE ${whereClause}`)
      .get(...params) as { cnt: number };

    const unreadRow = this.db
      .prepare('SELECT COUNT(*) as cnt FROM notifications WHERE user_id = ? AND is_read = 0')
      .get(userId) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT public_id AS publicId, channel, category, event_type AS eventType,
               title, body, reference_type AS referenceType, reference_id AS referenceId,
               deep_link AS deepLink, metadata_json AS metadataJson,
               is_read AS isRead, read_at AS readAt, created_at AS createdAt
        FROM notifications
        WHERE ${whereClause}
        ORDER BY id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset) as Array<Record<string, unknown>>;

    const mapped = items.map((row) => ({
      publicId: row.publicId,
      channel: row.channel,
      category: row.category,
      eventType: row.eventType,
      title: row.title,
      body: row.body,
      referenceType: row.referenceType,
      referenceId: row.referenceId,
      deepLink:
        row.deepLink ||
        resolveDeepLink(
          (row.eventType as NotificationEventType) || 'ORDER_CREATED',
          row.referenceType ? String(row.referenceType) : undefined,
          row.referenceId ? String(row.referenceId) : undefined
        ),
      isRead: Number(row.isRead) === 1,
      readAt: row.readAt,
      createdAt: row.createdAt,
    }));

    return { items: mapped, total: countRow.cnt, unreadCount: unreadRow.cnt };
  }

  markNotificationRead(userId: number, notificationPublicId: string) {
    const res = this.db
      .prepare("UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, datetime('now')) WHERE public_id = ? AND user_id = ?")
      .run(notificationPublicId, userId);
    if (res.changes === 0) {
      throw new ApiError(404, 'NOTIFICATION_NOT_FOUND', 'Notification not found');
    }
    return { publicId: notificationPublicId, isRead: true };
  }

  markAllNotificationsRead(userId: number, category?: string) {
    if (category && category !== 'ALL') {
      const res = this.db
        .prepare("UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE user_id = ? AND is_read = 0 AND category = ?")
        .run(userId, category);
      return { markedCount: res.changes, category };
    }
    const res = this.db
      .prepare("UPDATE notifications SET is_read = 1, read_at = datetime('now') WHERE user_id = ? AND is_read = 0")
      .run(userId);
    return { markedCount: res.changes };
  }

  getProviderStatusSafe() {
    return {
      inApp: {
        configured: true,
        enabled: this.settings.getBoolean('notifications.in_app_enabled', true),
        provider: 'INTERNAL_NOTIFICATION_CENTER',
      },
      push: {
        ...this.pushProvider.getSafeStatus(),
        enabled: this.settings.getBoolean('notifications.push_enabled', true),
      },
      email: {
        ...this.emailProvider.getSafeStatus(),
        enabled: this.settings.getBoolean('notifications.email_enabled', true),
      },
      sms: {
        ...this.smsProvider.getSafeStatus(),
        enabled: this.settings.getBoolean('notifications.sms_enabled', true),
      },
    };
  }

  listDeliveryLogs(
    pagination: { limit: number; offset: number },
    filters?: { channel?: string; status?: string; eventType?: string; userPublicId?: string }
  ) {
    const conditions: string[] = ['1=1'];
    const params: unknown[] = [];

    if (filters?.channel && filters.channel !== 'ALL') {
      conditions.push('nd.channel = ?');
      params.push(filters.channel);
    }
    if (filters?.status && filters.status !== 'ALL') {
      conditions.push('nd.delivery_status = ?');
      params.push(filters.status);
    }
    if (filters?.eventType) {
      conditions.push('nd.event_type = ?');
      params.push(filters.eventType);
    }
    if (filters?.userPublicId) {
      conditions.push('u.public_id = ?');
      params.push(filters.userPublicId);
    }

    const whereClause = conditions.join(' AND ');

    const countRow = this.db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM notification_deliveries nd
        LEFT JOIN users u ON u.id = nd.user_id
        WHERE ${whereClause}
      `)
      .get(...params) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT nd.public_id AS publicId, nd.event_type AS eventType, nd.channel,
               nd.provider_name AS providerName, nd.recipient_masked AS recipientMasked,
               nd.delivery_status AS deliveryStatus, nd.provider_message_id AS providerMessageId,
               nd.http_status AS httpStatus, nd.error_code AS errorCode, nd.error_message AS errorMessage,
               nd.attempted_at AS attemptedAt, nd.delivered_at AS deliveredAt,
               u.public_id AS userPublicId, u.user_type AS userType,
               n.public_id AS notificationPublicId, n.title AS notificationTitle
        FROM notification_deliveries nd
        LEFT JOIN users u ON u.id = nd.user_id
        LEFT JOIN notifications n ON n.id = nd.notification_id
        WHERE ${whereClause}
        ORDER BY nd.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(...params, pagination.limit, pagination.offset);

    const summaryRows = this.db
      .prepare(`
        SELECT delivery_status AS status, COUNT(*) AS cnt
        FROM notification_deliveries
        GROUP BY delivery_status
      `)
      .all() as Array<{ status: string; cnt: number }>;

    const summary = {
      DELIVERED: 0,
      FAILED: 0,
      SKIPPED_UNCONFIGURED: 0,
      REJECTED_INVALID_TOKEN: 0,
    };
    for (const r of summaryRows) {
      if (r.status in summary) {
        summary[r.status as keyof typeof summary] = r.cnt;
      }
    }

    return { items, total: countRow.cnt, summary };
  }

  async sendAdminTestNotification(
    adminUserId: number,
    input: {
      targetUserPublicId?: string;
      title: string;
      body: string;
      channels?: Array<'PUSH' | 'EMAIL' | 'SMS'>;
    }
  ) {
    let targetUserId = adminUserId;
    if (input.targetUserPublicId) {
      const targetUser = this.db
        .prepare('SELECT id FROM users WHERE public_id = ? AND deleted_at IS NULL')
        .get(input.targetUserPublicId) as { id: number } | undefined;
      if (!targetUser) {
        throw new ApiError(404, 'USER_NOT_FOUND', 'Target user not found');
      }
      targetUserId = targetUser.id;
    }

    const channels = input.channels?.length ? input.channels : ['PUSH', 'EMAIL', 'SMS'];
    const result = await this.dispatchEventAndAwait(
      {
        userId: targetUserId,
        eventType: 'ADMIN_TEST_DISPATCH',
        category: 'SYSTEM',
        title: input.title,
        body: input.body,
        deepLink: '/notifications',
        forceCritical: true,
        includePush: channels.includes('PUSH'),
        includeEmail: channels.includes('EMAIL'),
        includeSms: channels.includes('SMS'),
      },
      true
    );

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'NOTIFICATION_TEST_DISPATCHED',
      entityType: 'notifications',
      entityId: result.publicId || 'none',
      after: { targetUserId, deliveries: result.deliveries },
    });

    return result;
  }

  // ============================================================================
  // SUPPORT TICKET & CONTROLLED SELLER-STAFF COMMUNICATION SYSTEM
  // ============================================================================
  private resolveAndLinkAttachments(
    ticketId: number,
    messageId: number | null,
    actorUserId: number,
    isAdmin: boolean,
    attachmentFileIds?: string[]
  ) {
    if (!attachmentFileIds || attachmentFileIds.length === 0) return [];
    const linked: Array<{ publicId: string; filePublicId: string; filename: string; mimeType: string; sizeBytes: number }> = [];

    for (const filePubId of attachmentFileIds) {
      const file = this.db
        .prepare(`
          SELECT id, public_id, owner_user_id, original_filename, detected_mime_type, file_size_bytes
          FROM stored_files WHERE public_id = ? AND deleted_at IS NULL
        `)
        .get(filePubId) as
        | {
            id: number;
            public_id: string;
            owner_user_id: number;
            original_filename: string;
            detected_mime_type: string;
            file_size_bytes: number;
          }
        | undefined;

      if (!file) {
        throw new ApiError(404, 'ATTACHMENT_FILE_NOT_FOUND', `Attachment file ${filePubId} not found`);
      }
      if (!isAdmin && file.owner_user_id !== actorUserId) {
        throw new ApiError(403, 'FORBIDDEN_ATTACHMENT', 'You cannot attach a file you do not own');
      }

      const attPublicId = generatePublicId('att');
      this.db
        .prepare(`
          INSERT INTO support_attachments (public_id, ticket_id, message_id, stored_file_id, uploaded_by)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(attPublicId, ticketId, messageId, file.id, actorUserId);

      linked.push({
        publicId: attPublicId,
        filePublicId: file.public_id,
        filename: file.original_filename,
        mimeType: file.detected_mime_type,
        sizeBytes: file.file_size_bytes,
      });
    }
    return linked;
  }

  createSupportTicket(
    userId: number,
    sellerId: number | undefined,
    input: {
      subject: string;
      category: SupportTicketCategory;
      priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
      orderPublicId?: string;
      message: string;
      attachmentFileIds?: string[];
    }
  ) {
    let sellOrderId: number | null = null;
    let resolvedOrderNumber: string | null = null;
    if (input.orderPublicId) {
      const order = this.db
        .prepare('SELECT id, seller_id, order_number FROM sell_orders WHERE public_id = ? AND deleted_at IS NULL')
        .get(input.orderPublicId) as { id: number; seller_id: number; order_number: string } | undefined;
      if (!order) throw new ApiError(404, 'ORDER_NOT_FOUND', 'Linked sell order not found');
      if (sellerId !== undefined && order.seller_id !== sellerId) {
        throw new ApiError(403, 'ORDER_ACCESS_DENIED', 'You can only link support tickets to your own sell orders');
      }
      sellOrderId = order.id;
      resolvedOrderNumber = order.order_number;
    }

    const ticketPublicId = generatePublicId('tkt');
    const ticketNumber = generateImmutableRef('TKT');

    const created = this.db.transaction(() => {
      const res = this.db
        .prepare(`
          INSERT INTO support_tickets (
            public_id, ticket_number, user_id, seller_id, sell_order_id,
            subject, category, priority, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')
        `)
        .run(
          ticketPublicId,
          ticketNumber,
          userId,
          sellerId ?? null,
          sellOrderId,
          input.subject.trim(),
          input.category,
          input.priority || 'MEDIUM'
        );

      const ticketId = Number(res.lastInsertRowid);
      const firstFileId =
        input.attachmentFileIds && input.attachmentFileIds.length > 0
          ? ((this.db.prepare('SELECT id FROM stored_files WHERE public_id = ?').get(input.attachmentFileIds[0]) as { id: number } | undefined)?.id ?? null)
          : null;

      const msgRes = this.db
        .prepare(`
          INSERT INTO support_messages (ticket_id, sender_user_id, message_body, attachment_file_id, is_internal_note)
          VALUES (?, ?, ?, ?, 0)
        `)
        .run(ticketId, userId, input.message.trim(), firstFileId);

      const messageId = Number(msgRes.lastInsertRowid);
      const attachments = this.resolveAndLinkAttachments(
        ticketId,
        messageId,
        userId,
        false,
        input.attachmentFileIds
      );

      return { ticketId, attachments };
    })();

    this.notifyEvent({
      userId,
      eventType: 'SUPPORT_TICKET_UPDATE',
      category: 'SUPPORT',
      title: `Support Ticket Created: ${ticketNumber}`,
      body: `We received your ${input.category.replaceAll('_', ' ')} request${resolvedOrderNumber ? ` for order ${resolvedOrderNumber}` : ''}.`,
      referenceType: 'support_tickets',
      referenceId: ticketPublicId,
    });

    this.notifyActiveAdmins({
      eventType: 'SUPPORT_TICKET_UPDATE',
      category: 'SUPPORT',
      title: `New Support Ticket ${ticketNumber}`,
      body: `${input.category}: ${input.subject.trim()} (${input.priority || 'MEDIUM'})`,
      referenceType: 'support_tickets',
      referenceId: ticketPublicId,
    });

    return {
      publicId: ticketPublicId,
      ticketNumber,
      category: input.category,
      priority: input.priority || 'MEDIUM',
      status: 'OPEN',
      orderPublicId: input.orderPublicId ?? null,
      orderNumber: resolvedOrderNumber,
      attachments: created.attachments,
    };
  }

  listSupportTickets(
    userId: number | undefined,
    pagination: { limit: number; offset: number },
    filters?: {
      status?: string;
      category?: string;
      priority?: string;
      assignedAdminPublicId?: string;
      orderPublicId?: string;
      search?: string;
    }
  ) {
    const conditions: string[] = ['1=1'];
    const params: unknown[] = [];

    if (userId !== undefined) {
      conditions.push('st.user_id = ?');
      params.push(userId);
    }
    if (filters?.status && filters.status !== 'ALL') {
      conditions.push('st.status = ?');
      params.push(filters.status);
    }
    if (filters?.category && filters.category !== 'ALL') {
      conditions.push('st.category = ?');
      params.push(filters.category);
    }
    if (filters?.priority && filters.priority !== 'ALL') {
      conditions.push('st.priority = ?');
      params.push(filters.priority);
    }
    if (filters?.assignedAdminPublicId) {
      if (filters.assignedAdminPublicId === 'UNASSIGNED') {
        conditions.push('st.assigned_to IS NULL');
      } else {
        conditions.push('au.public_id = ?');
        params.push(filters.assignedAdminPublicId);
      }
    }
    if (filters?.orderPublicId) {
      conditions.push('so.public_id = ?');
      params.push(filters.orderPublicId);
    }
    if (filters?.search) {
      const term = `%${filters.search.trim()}%`;
      conditions.push('(st.ticket_number LIKE ? OR st.subject LIKE ? OR COALESCE(sp.full_name, \'\') LIKE ? OR COALESCE(so.order_number, \'\') LIKE ?)');
      params.push(term, term, term, term);
    }

    const whereClause = conditions.join(' AND ');

    const countRow = this.db
      .prepare(`
        SELECT COUNT(*) as cnt
        FROM support_tickets st
        LEFT JOIN seller_profiles sp ON sp.id = st.seller_id
        LEFT JOIN sell_orders so ON so.id = st.sell_order_id
        LEFT JOIN admin_users au ON au.user_id = st.assigned_to
        WHERE ${whereClause}
      `)
      .get(...params) as { cnt: number };

    const items = this.db
      .prepare(`
        SELECT st.public_id AS publicId, st.ticket_number AS ticketNumber, st.subject,
               st.category, st.priority, st.status,
               st.resolution_notes AS resolutionNotes, st.resolved_at AS resolvedAt,
               st.closed_at AS closedAt, st.assigned_at AS assignedAt,
               st.created_at AS createdAt, st.updated_at AS updatedAt,
               so.public_id AS orderPublicId, so.order_number AS orderNumber,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName,
               u.mobile_number AS requesterMobile, u.email AS requesterEmail,
               au.public_id AS assignedAdminPublicId, au.employee_code AS assignedEmployeeCode,
               au.designation AS assignedDesignation,
               (SELECT COUNT(*) FROM support_messages sm WHERE sm.ticket_id = st.id AND (? IS NOT NULL OR sm.is_internal_note = 0)) AS messageCount,
               (SELECT COUNT(*) FROM support_attachments sa WHERE sa.ticket_id = st.id) AS attachmentCount
        FROM support_tickets st
        JOIN users u ON u.id = st.user_id
        LEFT JOIN seller_profiles sp ON sp.id = st.seller_id
        LEFT JOIN sell_orders so ON so.id = st.sell_order_id
        LEFT JOIN admin_users au ON au.user_id = st.assigned_to
        WHERE ${whereClause}
        ORDER BY
          CASE st.priority WHEN 'URGENT' THEN 1 WHEN 'HIGH' THEN 2 WHEN 'MEDIUM' THEN 3 ELSE 4 END ASC,
          st.updated_at DESC,
          st.id DESC
        LIMIT ? OFFSET ?
      `)
      .all(userId === undefined ? 1 : null, ...params, pagination.limit, pagination.offset) as Array<Record<string, unknown>>;

    return { items, total: countRow.cnt };
  }

  getSupportTicketDetail(ticketPublicId: string, actor: { userId: number; isAdmin: boolean }) {
    const ticket = this.db
      .prepare(`
        SELECT st.id, st.public_id AS publicId, st.ticket_number AS ticketNumber,
               st.user_id AS userId, st.subject, st.category, st.priority, st.status,
               st.resolution_notes AS resolutionNotes, st.resolved_at AS resolvedAt,
               st.closed_at AS closedAt, st.assigned_at AS assignedAt,
               st.created_at AS createdAt, st.updated_at AS updatedAt,
               so.public_id AS orderPublicId, so.order_number AS orderNumber, so.status AS orderStatus,
               sp.public_id AS sellerPublicId, sp.full_name AS sellerName,
               u.mobile_number AS requesterMobile, u.email AS requesterEmail,
               au.public_id AS assignedAdminPublicId, au.employee_code AS assignedEmployeeCode,
               au.department AS assignedDepartment, au.designation AS assignedDesignation
        FROM support_tickets st
        JOIN users u ON u.id = st.user_id
        LEFT JOIN seller_profiles sp ON sp.id = st.seller_id
        LEFT JOIN sell_orders so ON so.id = st.sell_order_id
        LEFT JOIN admin_users au ON au.user_id = st.assigned_to
        WHERE st.public_id = ?
      `)
      .get(ticketPublicId) as Record<string, unknown> | undefined;

    if (!ticket) {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Support ticket not found');
    }
    if (!actor.isAdmin && Number(ticket.userId) !== actor.userId) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this support ticket');
    }

    const messages = this.db
      .prepare(`
        SELECT sm.id AS messageId, sm.message_body AS messageBody, sm.is_internal_note AS isInternalNote,
               sm.created_at AS createdAt, u.user_type AS senderType,
               CASE
                 WHEN u.user_type = 'ADMIN' THEN COALESCE(au.designation, au.employee_code, 'Support Team')
                 WHEN ? = 1 THEN COALESCE(sp.full_name, u.mobile_number, 'Seller')
                 ELSE 'You'
               END AS senderLabel
        FROM support_messages sm
        JOIN users u ON u.id = sm.sender_user_id
        LEFT JOIN admin_users au ON au.user_id = u.id
        LEFT JOIN seller_profiles sp ON sp.user_id = u.id
        WHERE sm.ticket_id = ? ${actor.isAdmin ? '' : 'AND sm.is_internal_note = 0'}
        ORDER BY sm.id ASC
      `)
      .all(actor.isAdmin ? 1 : 0, Number(ticket.id)) as Array<Record<string, unknown>>;

    const attachmentRows = this.db
      .prepare(`
        SELECT sa.public_id AS publicId, sa.message_id AS messageId,
               sf.public_id AS filePublicId, sf.original_filename AS filename,
               sf.detected_mime_type AS mimeType, sf.file_size_bytes AS sizeBytes,
               sa.created_at AS createdAt
        FROM support_attachments sa
        JOIN stored_files sf ON sf.id = sa.stored_file_id
        LEFT JOIN support_messages sm ON sm.id = sa.message_id
        WHERE sa.ticket_id = ? ${actor.isAdmin ? '' : 'AND COALESCE(sm.is_internal_note, 0) = 0'}
        ORDER BY sa.id ASC
      `)
      .all(Number(ticket.id)) as Array<Record<string, unknown>>;

    const attachmentsByMessage = new Map<number, Array<Record<string, unknown>>>();
    for (const att of attachmentRows) {
      const mid = att.messageId !== null ? Number(att.messageId) : -1;
      if (!attachmentsByMessage.has(mid)) attachmentsByMessage.set(mid, []);
      attachmentsByMessage.get(mid)!.push({
        publicId: att.publicId,
        filePublicId: att.filePublicId,
        filename: att.filename,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        createdAt: att.createdAt,
      });
    }

    const enrichedMessages = messages.map((m) => ({
      messageBody: m.messageBody,
      isInternalNote: Number(m.isInternalNote) === 1,
      senderType: m.senderType,
      senderLabel: m.senderLabel,
      createdAt: m.createdAt,
      attachments: attachmentsByMessage.get(Number(m.messageId)) || [],
    }));

    const { id: _id, userId: _uid, ...publicTicket } = ticket;
    return {
      ...publicTicket,
      ticket: publicTicket,
      attachments: attachmentRows.map((a) => ({
        publicId: a.publicId,
        filePublicId: a.filePublicId,
        filename: a.filename,
        mimeType: a.mimeType,
        sizeBytes: a.sizeBytes,
        createdAt: a.createdAt,
      })),
      messages: enrichedMessages,
    };
  }

  replySupportTicket(
    actor: { userId: number; isAdmin: boolean },
    ticketPublicId: string,
    input: {
      messageBody: string;
      isInternalNote?: boolean;
      nextStatus?: 'OPEN' | 'IN_PROGRESS' | 'WAITING_SELLER' | 'RESOLVED' | 'CLOSED';
      priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
      resolutionNotes?: string;
      attachmentFileIds?: string[];
    }
  ) {
    const ticket = this.db
      .prepare('SELECT id, ticket_number, user_id AS userId, status, assigned_to AS assignedTo FROM support_tickets WHERE public_id = ?')
      .get(ticketPublicId) as
      | { id: number; ticket_number: string; userId: number; status: string; assignedTo: number | null }
      | undefined;

    if (!ticket) {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Support ticket not found');
    }

    if (!actor.isAdmin) {
      if (ticket.userId !== actor.userId) {
        throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this support ticket');
      }
      if (ticket.status === 'CLOSED') {
        throw new ApiError(400, 'TICKET_CLOSED', 'Cannot reply to a closed support ticket');
      }
    }

    const isInternalNote = actor.isAdmin ? Boolean(input.isInternalNote) : false;

    const firstFileId =
      input.attachmentFileIds && input.attachmentFileIds.length > 0
        ? ((this.db.prepare('SELECT id FROM stored_files WHERE public_id = ?').get(input.attachmentFileIds[0]) as { id: number } | undefined)?.id ?? null)
        : null;

    this.db.transaction(() => {
      const msgRes = this.db
        .prepare(`
          INSERT INTO support_messages (ticket_id, sender_user_id, message_body, attachment_file_id, is_internal_note)
          VALUES (?, ?, ?, ?, ?)
        `)
        .run(ticket.id, actor.userId, input.messageBody.trim(), firstFileId, isInternalNote ? 1 : 0);

      const messageId = Number(msgRes.lastInsertRowid);
      this.resolveAndLinkAttachments(ticket.id, messageId, actor.userId, actor.isAdmin, input.attachmentFileIds);

      if (actor.isAdmin) {
        const nextStatus = input.nextStatus || (isInternalNote ? ticket.status : ticket.status === 'OPEN' ? 'IN_PROGRESS' : ticket.status);
        this.db
          .prepare(`
            UPDATE support_tickets
            SET status = ?,
                priority = COALESCE(?, priority),
                assigned_to = COALESCE(assigned_to, ?),
                assigned_at = COALESCE(assigned_at, datetime('now')),
                resolution_notes = COALESCE(?, resolution_notes),
                resolved_at = CASE WHEN ? = 'RESOLVED' THEN COALESCE(resolved_at, datetime('now')) ELSE resolved_at END,
                resolved_by = CASE WHEN ? = 'RESOLVED' THEN COALESCE(resolved_by, ?) ELSE resolved_by END,
                closed_at = CASE WHEN ? = 'CLOSED' THEN COALESCE(closed_at, datetime('now')) ELSE closed_at END,
                updated_at = datetime('now')
            WHERE id = ?
          `)
          .run(
            nextStatus,
            input.priority ?? null,
            actor.userId,
            input.resolutionNotes?.trim() ?? null,
            nextStatus,
            nextStatus,
            actor.userId,
            nextStatus,
            ticket.id
          );
      } else {
        const nextStatus = ticket.status === 'WAITING_SELLER' || ticket.status === 'RESOLVED' ? 'OPEN' : ticket.status;
        this.db
          .prepare("UPDATE support_tickets SET status = ?, updated_at = datetime('now') WHERE id = ?")
          .run(nextStatus, ticket.id);
      }
    })();

    if (actor.isAdmin && !isInternalNote) {
      this.notifyEvent({
        userId: ticket.userId,
        eventType: 'SUPPORT_TICKET_UPDATE',
        category: 'SUPPORT',
        title: `Support Reply: ${ticket.ticket_number}`,
        body: input.messageBody.trim().slice(0, 180),
        referenceType: 'support_tickets',
        referenceId: ticketPublicId,
      });
    } else if (!actor.isAdmin) {
      if (ticket.assignedTo) {
        this.notifyEvent({
          userId: ticket.assignedTo,
          eventType: 'SUPPORT_TICKET_UPDATE',
          category: 'SUPPORT',
          title: `Seller Replied on ${ticket.ticket_number}`,
          body: input.messageBody.trim().slice(0, 180),
          referenceType: 'support_tickets',
          referenceId: ticketPublicId,
          includeSms: false,
        });
      } else {
        this.notifyActiveAdmins({
          eventType: 'SUPPORT_TICKET_UPDATE',
          category: 'SUPPORT',
          title: `Seller Replied on ${ticket.ticket_number}`,
          body: input.messageBody.trim().slice(0, 180),
          referenceType: 'support_tickets',
          referenceId: ticketPublicId,
        });
      }
    }

    return this.getSupportTicketDetail(ticketPublicId, actor);
  }

  assignSupportTicket(adminUserId: number, ticketPublicId: string, assignedAdminPublicId: string | null) {
    const ticket = this.db
      .prepare('SELECT id, ticket_number, user_id, status, assigned_to FROM support_tickets WHERE public_id = ?')
      .get(ticketPublicId) as
      | { id: number; ticket_number: string; user_id: number; status: string; assigned_to: number | null }
      | undefined;

    if (!ticket) {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Support ticket not found');
    }

    let targetAdminUserId: number | null = null;
    let targetLabel = 'Unassigned';
    if (assignedAdminPublicId) {
      const staff = this.db
        .prepare('SELECT user_id, employee_code, designation FROM admin_users WHERE public_id = ? AND is_active = 1')
        .get(assignedAdminPublicId) as { user_id: number; employee_code: string; designation: string } | undefined;
      if (!staff) {
        throw new ApiError(404, 'ADMIN_STAFF_NOT_FOUND', 'Active admin staff member not found');
      }
      targetAdminUserId = staff.user_id;
      targetLabel = `${staff.employee_code} (${staff.designation})`;
    }

    const nextStatus = targetAdminUserId && ticket.status === 'OPEN' ? 'IN_PROGRESS' : ticket.status;
    this.db
      .prepare(`
        UPDATE support_tickets
        SET assigned_to = ?,
            assigned_at = CASE WHEN ? IS NOT NULL THEN datetime('now') ELSE NULL END,
            status = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(targetAdminUserId, targetAdminUserId, nextStatus, ticket.id);

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'SUPPORT_TICKET_ASSIGNED',
      entityType: 'support_tickets',
      entityId: ticketPublicId,
      before: { assignedTo: ticket.assigned_to },
      after: { assignedAdminPublicId, assignedTo: targetAdminUserId },
    });

    if (targetAdminUserId) {
      this.notifyEvent({
        userId: targetAdminUserId,
        eventType: 'SUPPORT_TICKET_UPDATE',
        category: 'SUPPORT',
        title: `Ticket Assigned: ${ticket.ticket_number}`,
        body: `You were assigned support ticket ${ticket.ticket_number}.`,
        referenceType: 'support_tickets',
        referenceId: ticketPublicId,
        includeSms: false,
      });
    }

    return {
      ticketPublicId,
      assignedAdminPublicId,
      assignedLabel: targetLabel,
      status: nextStatus,
    };
  }

  updateSupportTicket(
    adminUserId: number,
    ticketPublicId: string,
    input: {
      status?: 'OPEN' | 'IN_PROGRESS' | 'WAITING_SELLER' | 'RESOLVED' | 'CLOSED';
      priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
      resolutionNotes?: string;
    }
  ) {
    const ticket = this.db
      .prepare('SELECT id, ticket_number, user_id, status, priority, resolution_notes FROM support_tickets WHERE public_id = ?')
      .get(ticketPublicId) as
      | { id: number; ticket_number: string; user_id: number; status: string; priority: string; resolution_notes: string | null }
      | undefined;

    if (!ticket) {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Support ticket not found');
    }

    const nextStatus = input.status || ticket.status;
    this.db
      .prepare(`
        UPDATE support_tickets
        SET status = ?,
            priority = COALESCE(?, priority),
            resolution_notes = COALESCE(?, resolution_notes),
            resolved_at = CASE WHEN ? = 'RESOLVED' THEN COALESCE(resolved_at, datetime('now')) ELSE resolved_at END,
            resolved_by = CASE WHEN ? = 'RESOLVED' THEN COALESCE(resolved_by, ?) ELSE resolved_by END,
            closed_at = CASE WHEN ? = 'CLOSED' THEN COALESCE(closed_at, datetime('now')) ELSE closed_at END,
            updated_at = datetime('now')
        WHERE id = ?
      `)
      .run(
        nextStatus,
        input.priority ?? null,
        input.resolutionNotes?.trim() ?? null,
        nextStatus,
        nextStatus,
        adminUserId,
        nextStatus,
        ticket.id
      );

    this.audit.record({
      actorUserId: adminUserId,
      actorType: 'ADMIN',
      action: 'SUPPORT_TICKET_UPDATED',
      entityType: 'support_tickets',
      entityId: ticketPublicId,
      before: { status: ticket.status, priority: ticket.priority },
      after: { status: nextStatus, priority: input.priority ?? ticket.priority, resolutionNotes: input.resolutionNotes },
    });

    if (input.status && input.status !== ticket.status) {
      this.notifyEvent({
        userId: ticket.user_id,
        eventType: 'SUPPORT_TICKET_UPDATE',
        category: 'SUPPORT',
        title: `Ticket ${ticket.ticket_number} is now ${nextStatus.replaceAll('_', ' ')}`,
        body: input.resolutionNotes?.trim() || `Your support ticket status changed to ${nextStatus.replaceAll('_', ' ')}.`,
        referenceType: 'support_tickets',
        referenceId: ticketPublicId,
      });
    }

    return this.getSupportTicketDetail(ticketPublicId, { userId: adminUserId, isAdmin: true });
  }

  uploadTicketAttachment(
    storage: StorageService,
    actor: { userId: number; isAdmin: boolean },
    ticketPublicId: string,
    file: { originalname: string; buffer: Buffer }
  ) {
    const ticket = this.db
      .prepare('SELECT id, user_id, status FROM support_tickets WHERE public_id = ?')
      .get(ticketPublicId) as { id: number; user_id: number; status: string } | undefined;

    if (!ticket) {
      throw new ApiError(404, 'TICKET_NOT_FOUND', 'Support ticket not found');
    }
    if (!actor.isAdmin && ticket.user_id !== actor.userId) {
      throw new ApiError(403, 'FORBIDDEN', 'You do not have access to this support ticket');
    }
    if (!actor.isAdmin && ticket.status === 'CLOSED') {
      throw new ApiError(400, 'TICKET_CLOSED', 'Cannot upload attachments to a closed support ticket');
    }

    const stored = storage.savePrivateFile({
      ownerUserId: actor.userId,
      createdByUserId: actor.userId,
      category: 'SUPPORT_ATTACHMENT',
      originalFilename: file.originalname,
      buffer: file.buffer,
    });

    const attPublicId = generatePublicId('att');
    this.db
      .prepare(`
        INSERT INTO support_attachments (public_id, ticket_id, message_id, stored_file_id, uploaded_by)
        VALUES (?, ?, NULL, ?, ?)
      `)
      .run(attPublicId, ticket.id, stored.id, actor.userId);

    this.db.prepare("UPDATE support_tickets SET updated_at = datetime('now') WHERE id = ?").run(ticket.id);

    return {
      attachmentPublicId: attPublicId,
      filePublicId: stored.publicId,
      filename: stored.originalFilename,
      mimeType: stored.mimeType,
      sizeBytes: stored.sizeBytes,
    };
  }

  getAuthorizedAttachmentDownload(
    storage: StorageService,
    ticketPublicId: string,
    filePublicId: string,
    actor: { userId: number; isAdmin: boolean }
  ) {
    const row = this.db
      .prepare(`
        SELECT st.user_id AS ticketUserId,
               sf.original_filename AS filename,
               sf.detected_mime_type AS mimeType,
               sf.relative_storage_path AS storagePath,
               COALESCE(sm.is_internal_note, 0) AS isInternalNote
        FROM support_attachments sa
        JOIN support_tickets st ON st.id = sa.ticket_id
        JOIN stored_files sf ON sf.id = sa.stored_file_id
        LEFT JOIN support_messages sm ON sm.id = sa.message_id
        WHERE st.public_id = ? AND sf.public_id = ? AND sf.deleted_at IS NULL
        LIMIT 1
      `)
      .get(ticketPublicId, filePublicId) as
      | {
          ticketUserId: number;
          filename: string;
          mimeType: string;
          storagePath: string;
          isInternalNote: number;
        }
      | undefined;

    if (!row) {
      throw new ApiError(404, 'ATTACHMENT_NOT_FOUND', 'Support ticket attachment not found');
    }
    if (!actor.isAdmin) {
      if (row.ticketUserId !== actor.userId || row.isInternalNote === 1) {
        throw new ApiError(403, 'FORBIDDEN', 'You do not have permission to download this attachment');
      }
    }

    const buffer = storage.readPrivateFileBuffer(row.storagePath);
    return {
      filename: row.filename,
      mimeType: row.mimeType,
      buffer,
    };
  }
}
