import crypto from 'node:crypto';
import path from 'node:path';

const runtimeFallbackAuthSecret = crypto.randomBytes(32).toString('hex');
const runtimeFallbackFileSecret = crypto.randomBytes(32).toString('hex');
const runtimeFallbackEncKey = crypto.randomBytes(32).toString('hex');

export interface AppConfig {
  nodeEnv: string;
  port: number;
  databasePath: string;
  storageRoot: string;
  authTokenSecret: string;
  fileUrlSecret: string;
  dataEncryptionKey: string;
  accessTokenTtlSeconds: number;
  refreshTokenTtlSeconds: number;
  otpProvider: 'console' | 'webhook';
  otpProviderUrl: string;
  otpProviderApiKey: string;
  adminBootstrapSecret: string;
  kycGatewayUrl: string;
  kycGatewayApiKey: string;
  imeiCheckApiUrl: string;
  imeiCheckApiKey: string;
  imeiCheckProviderName: string;
  imeiVerifyApiUrl?: string;
  imeiVerifyApiKey?: string;
  ocrApiUrl: string;
  ocrApiKey: string;
  payoutGatewayUrl: string;
  payoutGatewayApiKey: string;
  googleMapsApiKey: string;
  osrmBaseUrl: string;
  courierWebhookSecret: string;
  fcmProjectId: string;
  fcmClientEmail: string;
  fcmPrivateKey: string;
  emailProvider: 'disabled' | 'webhook' | 'resend' | 'sendgrid';
  emailApiUrl: string;
  emailApiKey: string;
  emailFrom: string;
  emailFromName: string;
  smsProvider: 'disabled' | 'webhook' | 'twilio' | 'msg91';
  smsApiUrl: string;
  smsApiKey: string;
  smsSenderId: string;
  smsAccountSid: string;
  smsAuthToken: string;
  smsFromNumber: string;
  maxUploadBytes: number;
  appUrl: string;
}

export function getConfig(): AppConfig {
  const rootDir = process.cwd();
  const rawEmailProvider = (process.env.EMAIL_PROVIDER || 'disabled').toLowerCase();
  const emailProvider: AppConfig['emailProvider'] =
    rawEmailProvider === 'webhook' || rawEmailProvider === 'resend' || rawEmailProvider === 'sendgrid'
      ? rawEmailProvider
      : 'disabled';
  const rawSmsProvider = (process.env.SMS_PROVIDER || 'disabled').toLowerCase();
  const smsProvider: AppConfig['smsProvider'] =
    rawSmsProvider === 'webhook' || rawSmsProvider === 'twilio' || rawSmsProvider === 'msg91'
      ? rawSmsProvider
      : 'disabled';

  return {
    nodeEnv: process.env.NODE_ENV || 'development',
    port: Number(process.env.PORT || 3000),
    databasePath: process.env.DATABASE_PATH
      ? path.resolve(rootDir, process.env.DATABASE_PATH)
      : path.resolve(rootDir, 'data', 'procurement.db'),
    storageRoot: process.env.STORAGE_ROOT
      ? path.resolve(rootDir, process.env.STORAGE_ROOT)
      : path.resolve(rootDir, 'storage', 'private'),
    authTokenSecret: process.env.AUTH_TOKEN_SECRET || runtimeFallbackAuthSecret,
    fileUrlSecret: process.env.FILE_URL_SECRET || runtimeFallbackFileSecret,
    dataEncryptionKey: process.env.DATA_ENCRYPTION_KEY || runtimeFallbackEncKey,
    accessTokenTtlSeconds: Number(process.env.ACCESS_TOKEN_TTL_SECONDS || 900),
    refreshTokenTtlSeconds: Number(process.env.REFRESH_TOKEN_TTL_SECONDS || 60 * 60 * 24 * 30),
    otpProvider: (process.env.OTP_PROVIDER === 'webhook' ? 'webhook' : 'console'),
    otpProviderUrl: process.env.OTP_PROVIDER_URL || '',
    otpProviderApiKey: process.env.OTP_PROVIDER_API_KEY || '',
    adminBootstrapSecret: process.env.ADMIN_BOOTSTRAP_SECRET || '',
    kycGatewayUrl: process.env.KYC_GATEWAY_URL || '',
    kycGatewayApiKey: process.env.KYC_GATEWAY_API_KEY || '',
    imeiCheckApiUrl: process.env.IMEI_CHECK_API_URL || '',
    imeiCheckApiKey: process.env.IMEI_CHECK_API_KEY || '',
    imeiCheckProviderName: process.env.IMEI_CHECK_PROVIDER_NAME || 'AUTHORIZED_IMEI_REGISTRY',
    imeiVerifyApiUrl: process.env.IMEI_VERIFY_API_URL || '',
    imeiVerifyApiKey: process.env.IMEI_VERIFY_API_KEY || '',
    ocrApiUrl: process.env.OCR_API_URL || '',
    ocrApiKey: process.env.OCR_API_KEY || '',
    payoutGatewayUrl: process.env.PAYOUT_GATEWAY_URL || '',
    payoutGatewayApiKey: process.env.PAYOUT_GATEWAY_API_KEY || '',
    googleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY || '',
    osrmBaseUrl: process.env.OSRM_API_URL || '',
    courierWebhookSecret: process.env.COURIER_WEBHOOK_SECRET || '',
    fcmProjectId: process.env.FCM_PROJECT_ID || '',
    fcmClientEmail: process.env.FCM_CLIENT_EMAIL || '',
    fcmPrivateKey: (process.env.FCM_PRIVATE_KEY || '').replace(/\\n/g, '\n'),
    emailProvider,
    emailApiUrl: process.env.EMAIL_API_URL || '',
    emailApiKey: process.env.EMAIL_API_KEY || '',
    emailFrom: process.env.EMAIL_FROM || '',
    emailFromName: process.env.EMAIL_FROM_NAME || 'ReCom Procurement',
    smsProvider,
    smsApiUrl: process.env.SMS_API_URL || '',
    smsApiKey: process.env.SMS_API_KEY || '',
    smsSenderId: process.env.SMS_SENDER_ID || '',
    smsAccountSid: process.env.SMS_ACCOUNT_SID || '',
    smsAuthToken: process.env.SMS_AUTH_TOKEN || '',
    smsFromNumber: process.env.SMS_FROM_NUMBER || '',
    maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 10 * 1024 * 1024),
    appUrl: process.env.APP_URL || 'http://localhost:3000',
  };
}
