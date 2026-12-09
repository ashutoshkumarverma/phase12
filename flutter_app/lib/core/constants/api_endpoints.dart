class ApiEndpoints {
  const ApiEndpoints._();

  // Authentication & Sessions
  static const String register = '/auth/register';
  static const String verifyRegistrationOtp = '/auth/register/verify-otp';
  static const String requestOtp = '/auth/otp/request';
  static const String loginPassword = '/auth/login';
  static const String loginOtp = '/auth/otp/login';
  static const String refresh = '/auth/refresh';
  static const String resetPasswordConfirm = '/auth/password/reset-confirm';
  static const String logout = '/auth/logout';
  static const String logoutAll = '/auth/logout-all';
  static const String me = '/auth/me';
  static const String sessions = '/auth/sessions';
  static String revokeSession(String sessionId) =>
      '/auth/sessions/$sessionId/revoke';

  // Seller Profile, Dashboard, KYC, Banks, Preferences
  static const String sellerDashboard = '/sellers/me/dashboard';
  static const String sellerProfile = '/sellers/me';
  static const String sellerAddresses = '/sellers/me/addresses';
  static const String sellerCategoryChange = '/sellers/me/category-change';
  static const String sellerKyc = '/sellers/me/kyc';
  static const String initiateKyc = '/sellers/me/kyc/initiate';
  static const String manualKycFallback = '/sellers/me/kyc/manual-fallback';
  static const String sellerDeclarations = '/sellers/me/declarations';
  static const String sellerDocuments = '/sellers/me/documents';
  static const String sellerBankAccounts = '/sellers/me/bank-accounts';
  static const String sellerPreferences = '/sellers/me/preferences';
  static const String sellerLoyalty = '/sellers/me/loyalty';
  static const String applyReferral = '/sellers/me/referrals/apply';
  static const String sellerBulkDashboard = '/sellers/me/bulk-dashboard';
  static const String sellerReportExport = '/sellers/me/reports/export';

  // Catalog & Pricing Estimate
  static const String catalogBrands = '/catalog/brands';
  static String brandModels(String brandId) => '/catalog/brands/$brandId/models';
  static String modelVariants(String modelId) =>
      '/catalog/models/$modelId/variants';
  static const String catalogSearch = '/catalog/search';
  static const String photoRequirements = '/catalog/photo-requirements';
  static const String catalogEstimate = '/catalog/estimate';

  // Devices, IMEI, OCR & Files
  static const String devices = '/devices';
  static String deviceDetail(String deviceId) => '/devices/$deviceId';
  static const String checkImei = '/devices/check-imei';
  static const String imeiOcr = '/devices/imei-ocr';
  static const String ocrStatus = '/devices/ocr-status';
  static String attachDeviceImage(String deviceId) =>
      '/devices/$deviceId/images';
  static String deleteDeviceImage(String deviceId, String imageId) =>
      '/devices/$deviceId/images/$imageId';
  static const String uploadFile = '/files/upload';
  static String signedFileUrl(String fileId) => '/files/$fileId/signed-url';

  // Sell Orders, Bulk Excel & Offers
  static const String orders = '/orders';
  static const String bulkTemplate = '/orders/bulk/template';
  static const String bulkPreview = '/orders/bulk/preview';
  static String bulkErrorReport(String batchId) =>
      '/orders/bulk/$batchId/error-report';
  static const String bulkCommit = '/orders/bulk/commit';
  static String orderDetail(String orderId) => '/orders/$orderId';
  static String repeatOrder(String orderId) => '/orders/$orderId/repeat';
  static String respondOffers(String orderId) => '/orders/$orderId/offers/respond';
  static String clarifyOffer(String orderId, String offerId) =>
      '/orders/$orderId/offers/$offerId/clarify';
  static String cancelOrder(String orderId) => '/orders/$orderId/cancel';
  static String orderDisputes(String orderId) => '/orders/$orderId/disputes';
  static String selectOrderCheckpoint(String orderId) =>
      '/orders/$orderId/select-checkpoint';

  // Logistics, Checkpoints & Shipments
  static const String checkpoints = '/checkpoints';
  static const String checkpointAssign = '/checkpoints/assign';
  static const String couriers = '/checkpoints/couriers';
  static const String shipments = '/shipments';
  static const String myShipments = '/shipments/me';
  static String shipmentTimeline(String shipmentId) =>
      '/shipments/$shipmentId/timeline';
  static String syncShipmentTracking(String shipmentId) =>
      '/shipments/$shipmentId/sync-tracking';
  static const String mapsConfig = '/maps/config';

  // Documents & Payments
  static const String myDocuments = '/documents/me';
  static String documentContent(String docId) => '/documents/$docId/content';
  static String documentPdf(String docId) => '/documents/$docId/pdf';
  static String signDocument(String docId) => '/documents/$docId/sign';
  static const String myPayments = '/payments/me';

  // Notifications & Support
  static const String notifications = '/notifications';
  static String markNotificationRead(String id) => '/notifications/$id/read';
  static const String supportTickets = '/support/tickets';
  static String supportTicketDetail(String id) => '/support/tickets/$id';
  static String replySupportTicket(String id) => '/support/tickets/$id/reply';
}
