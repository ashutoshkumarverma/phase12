import 'package:flutter/material.dart';

class AppLocalizations {
  AppLocalizations(this.locale);

  final Locale locale;

  static const supportedLocales = [Locale('en'), Locale('gu')];

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  static AppLocalizations of(BuildContext context) {
    final result =
        Localizations.of<AppLocalizations>(context, AppLocalizations);
    return result ?? AppLocalizations(const Locale('en'));
  }

  String t(String key) {
    final map = locale.languageCode == 'gu' ? _gu : _en;
    return map[key] ?? _en[key] ?? key;
  }

  // Typed accessors synced with app_en.arb & app_gu.arb
  String get appTitle => t('appTitle');
  String get tagline => t('tagline');
  String get navHome => t('navHome');
  String get navSellPhone => t('navSellPhone');
  String get navOrders => t('navOrders');
  String get navDocuments => t('navDocuments');
  String get navProfile => t('navProfile');
  String get continueBtn => t('continueBtn');
  String get skipBtn => t('skipBtn');
  String get getStartedBtn => t('getStartedBtn');
  String get retryBtn => t('retryBtn');
  String get cancelBtn => t('cancelBtn');
  String get confirmBtn => t('confirmBtn');
  String get saveBtn => t('saveBtn');
  String get submitBtn => t('submitBtn');
  String get doneBtn => t('doneBtn');
  String get closeBtn => t('closeBtn');
  String get refreshBtn => t('refreshBtn');
  String get backBtn => t('backBtn');

  String get onboardTitle1 => t('onboardTitle1');
  String get onboardDesc1 => t('onboardDesc1');
  String get onboardTitle2 => t('onboardTitle2');
  String get onboardDesc2 => t('onboardDesc2');
  String get onboardTitle3 => t('onboardTitle3');
  String get onboardDesc3 => t('onboardDesc3');
  String get onboardTitle4 => t('onboardTitle4');
  String get onboardDesc4 => t('onboardDesc4');
  String get onboardTitle5 => t('onboardTitle5');
  String get onboardDesc5 => t('onboardDesc5');

  String get loginTitle => t('loginTitle');
  String get loginSubtitle => t('loginSubtitle');
  String get mobileLabel => t('mobileLabel');
  String get mobileHint => t('mobileHint');
  String get passwordLabel => t('passwordLabel');
  String get useOtpLogin => t('useOtpLogin');
  String get usePasswordLogin => t('usePasswordLogin');
  String get requestOtpBtn => t('requestOtpBtn');
  String get loginBtn => t('loginBtn');
  String get forgotPasswordLink => t('forgotPasswordLink');
  String get newSellerPrompt => t('newSellerPrompt');
  String get registerLink => t('registerLink');
  String get registerTitle => t('registerTitle');
  String get registerSubtitle => t('registerSubtitle');
  String get fullNameLabel => t('fullNameLabel');
  String get emailOptionalLabel => t('emailOptionalLabel');
  String get passwordOptionalLabel => t('passwordOptionalLabel');

  String get sellerCategoryTitle => t('sellerCategoryTitle');
  String get categoryIndividualTitle => t('categoryIndividualTitle');
  String get categoryIndividualDesc => t('categoryIndividualDesc');
  String get categoryShopTitle => t('categoryShopTitle');
  String get categoryShopDesc => t('categoryShopDesc');
  String get categoryBulkTitle => t('categoryBulkTitle');
  String get categoryBulkDesc => t('categoryBulkDesc');

  String get otpTitle => t('otpTitle');
  String get otpSubtitle => t('otpSubtitle');
  String get otpResendIn => t('otpResendIn');
  String get otpResendBtn => t('otpResendBtn');
  String get otpVerifyBtn => t('otpVerifyBtn');
  String get resetPasswordTitle => t('resetPasswordTitle');
  String get resetPasswordSubtitle => t('resetPasswordSubtitle');
  String get newPasswordLabel => t('newPasswordLabel');

  String get homeGreeting => t('homeGreeting');
  String get kycStatusLabel => t('kycStatusLabel');
  String get completeKycCta => t('completeKycCta');
  String get totalSubmittedLabel => t('totalSubmittedLabel');
  String get ordersInProgressLabel => t('ordersInProgressLabel');
  String get completedPurchasesLabel => t('completedPurchasesLabel');
  String get pendingPaymentsLabel => t('pendingPaymentsLabel');
  String get quickSellTitle => t('quickSellTitle');
  String get quickSellSubtitle => t('quickSellSubtitle');
  String get startSellingBtn => t('startSellingBtn');
  String get recentOrdersTitle => t('recentOrdersTitle');
  String get viewAllBtn => t('viewAllBtn');
  String get noOrdersTitle => t('noOrdersTitle');
  String get noOrdersDesc => t('noOrdersDesc');
  String get notificationsTitle => t('notificationsTitle');
  String get supportTitle => t('supportTitle');

  String get sellStep1Title => t('sellStep1Title');
  String get sellStep2Title => t('sellStep2Title');
  String get sellStep3Title => t('sellStep3Title');
  String get sellStep4Title => t('sellStep4Title');
  String get sellStep5Title => t('sellStep5Title');
  String get brandLabel => t('brandLabel');
  String get modelLabel => t('modelLabel');
  String get variantLabel => t('variantLabel');
  String get imei1Label => t('imei1Label');
  String get imei2Label => t('imei2Label');
  String get ownershipDeclText => t('ownershipDeclText');
  String get gradeLabel => t('gradeLabel');
  String get screenConditionLabel => t('screenConditionLabel');
  String get bodyConditionLabel => t('bodyConditionLabel');
  String get batteryHealthLabel => t('batteryHealthLabel');
  String get powerOnLabel => t('powerOnLabel');
  String get icloudClearLabel => t('icloudClearLabel');
  String get boxAvailLabel => t('boxAvailLabel');
  String get billAvailLabel => t('billAvailLabel');
  String get chargerAvailLabel => t('chargerAvailLabel');
  String get addPhotoBtn => t('addPhotoBtn');
  String get addToBatchBtn => t('addToBatchBtn');
  String get batchDevicesTitle => t('batchDevicesTitle');
  String get estimatedOfferLabel => t('estimatedOfferLabel');
  String get fulfillmentModeLabel => t('fulfillmentModeLabel');
  String get modeCheckpointDrop => t('modeCheckpointDrop');
  String get modeCourierPickup => t('modeCourierPickup');
  String get modeSelfShip => t('modeSelfShip');
  String get selectCheckpointLabel => t('selectCheckpointLabel');
  String get selectAddressLabel => t('selectAddressLabel');
  String get submitOrderBtn => t('submitOrderBtn');

  String get ordersTitle => t('ordersTitle');
  String get orderIdLabel => t('orderIdLabel');
  String get phonesCountLabel => t('phonesCountLabel');
  String get expectedPriceLabel => t('expectedPriceLabel');
  String get finalPriceLabel => t('finalPriceLabel');
  String get lastUpdatedLabel => t('lastUpdatedLabel');
  String get orderDetailsTitle => t('orderDetailsTitle');
  String get orderTimelineTitle => t('orderTimelineTitle');
  String get devicesInOrderTitle => t('devicesInOrderTitle');
  String get inspectionReportTitle => t('inspectionReportTitle');
  String get offersTitle => t('offersTitle');
  String get initialOfferLabel => t('initialOfferLabel');
  String get finalOfferLabel => t('finalOfferLabel');
  String get priceRevisionNote => t('priceRevisionNote');
  String get acceptOfferBtn => t('acceptOfferBtn');
  String get rejectOfferBtn => t('rejectOfferBtn');
  String get dispatchDevicesBtn => t('dispatchDevicesBtn');

  String get checkpointTitle => t('checkpointTitle');
  String get operatingHoursLabel => t('operatingHoursLabel');
  String get contactPhoneLabel => t('contactPhoneLabel');
  String get getDirectionsBtn => t('getDirectionsBtn');
  String get callHubBtn => t('callHubBtn');
  String get searchPincodeHint => t('searchPincodeHint');

  String get documentsTitle => t('documentsTitle');
  String get noDocumentsTitle => t('noDocumentsTitle');
  String get noDocumentsDesc => t('noDocumentsDesc');
  String get downloadPdfBtn => t('downloadPdfBtn');
  String get signDocumentBtn => t('signDocumentBtn');
  String get viewDocumentBtn => t('viewDocumentBtn');

  String get paymentsTitle => t('paymentsTitle');
  String get completedTab => t('completedTab');
  String get pendingTab => t('pendingTab');
  String get failedTab => t('failedTab');
  String get totalEarnedLabel => t('totalEarnedLabel');
  String get utrLabel => t('utrLabel');

  String get profileTitle => t('profileTitle');
  String get personalInfoTitle => t('personalInfoTitle');
  String get businessInfoTitle => t('businessInfoTitle');
  String get kycVerificationTitle => t('kycVerificationTitle');
  String get bankDetailsTitle => t('bankDetailsTitle');
  String get addressesTitle => t('addressesTitle');
  String get languageTitle => t('languageTitle');
  String get securityTitle => t('securityTitle');
  String get settingsTitle => t('settingsTitle');
  String get darkModeLabel => t('darkModeLabel');
  String get logoutBtn => t('logoutBtn');
  String get logoutConfirmTitle => t('logoutConfirmTitle');
  String get logoutConfirmBody => t('logoutConfirmBody');
  String get offlineErrorMsg => t('offlineErrorMsg');
  String get sessionExpiredMsg => t('sessionExpiredMsg');
  String get addressLine1Label => t('addressLine1Label');
  String get addressLine2Label => t('addressLine2Label');
  String get cityLabel => t('cityLabel');
  String get stateLabel => t('stateLabel');
  String get pincodeLabel => t('pincodeLabel');
  String get dobLabel => t('dobLabel');
  String get gstRegisteredLabel => t('gstRegisteredLabel');
  String get gstNotApplicableHint => t('gstNotApplicableHint');
  String get ownerNameLabel => t('ownerNameLabel');
  String get authorizedRepNameLabel => t('authorizedRepNameLabel');
  String get authorizedRepPhoneLabel => t('authorizedRepPhoneLabel');
  String get declarationsTitle => t('declarationsTitle');
  String get declarationsConsentLabel => t('declarationsConsentLabel');
  String get kycProgressTitle => t('kycProgressTitle');
  String get kycTrackerSubtitle => t('kycTrackerSubtitle');
  String get upiPayoutMethod => t('upiPayoutMethod');
  String get bankPayoutMethod => t('bankPayoutMethod');
  String get upiIdLabel => t('upiIdLabel');
  String get uploadNoteDisclaimer => t('uploadNoteDisclaimer');
  String get manualFallbackBtn => t('manualFallbackBtn');
  String get initiateVerificationBtn => t('initiateVerificationBtn');

  static const Map<String, String> _en = {
    'appTitle': 'ReCom Seller',
    'tagline': 'Enterprise Mobile Procurement',
    'navHome': 'Home',
    'navSellPhone': 'Sell Phone',
    'navOrders': 'My Orders',
    'navDocuments': 'Documents',
    'navProfile': 'Profile',
    'continueBtn': 'Continue',
    'skipBtn': 'Skip',
    'getStartedBtn': 'Get Started',
    'retryBtn': 'Retry',
    'cancelBtn': 'Cancel',
    'confirmBtn': 'Confirm',
    'saveBtn': 'Save',
    'submitBtn': 'Submit',
    'doneBtn': 'Done',
    'closeBtn': 'Close',
    'refreshBtn': 'Refresh',
    'backBtn': 'Back',
    'onboardTitle1': 'Register Your Seller Account',
    'onboardDesc1':
        'Sign up in seconds as an Individual, Mobile Shop Owner, or Bulk Wholesaler across India.',
    'onboardTitle2': 'Complete Identity Verification',
    'onboardDesc2':
        'Fast, compliant DigiLocker, PAN, and GSTIN verification with encrypted bank settlement.',
    'onboardTitle3': 'Submit Phones & IMEI Details',
    'onboardDesc3':
        'Add single or multiple phones with instant Luhn IMEI validation and backend price estimates.',
    'onboardTitle4': 'Review Transparent Price Offers',
    'onboardDesc4':
        'Receive clear device-level offers and inspection breakdowns before approving any sale.',
    'onboardTitle5': 'Receive Direct Bank Payouts',
    'onboardDesc5':
        'Get fast IMPS, NEFT, or UPI settlements with downloadable purchase receipts and agreements.',
    'loginTitle': 'Seller Sign In',
    'loginSubtitle':
        'Sign in to manage phone submissions, offers, and payouts.',
    'mobileLabel': 'Mobile Number',
    'mobileHint': '10-digit Indian mobile number',
    'passwordLabel': 'Password',
    'useOtpLogin': 'Sign in with OTP',
    'usePasswordLogin': 'Sign in with Password',
    'requestOtpBtn': 'Send Verification OTP',
    'loginBtn': 'Sign In',
    'forgotPasswordLink': 'Forgot Password?',
    'newSellerPrompt': 'New to ReCom?',
    'registerLink': 'Create Seller Account',
    'registerTitle': 'Register Seller Account',
    'registerSubtitle':
        'Select your seller category and verify your mobile number.',
    'fullNameLabel': 'Full Name / Primary Contact',
    'emailOptionalLabel': 'Email Address (Optional)',
    'passwordOptionalLabel': 'Password (Min 8 characters)',
    'sellerCategoryTitle': 'Select Seller Category',
    'categoryIndividualTitle': 'Individual Seller',
    'categoryIndividualDesc':
        'Sell your personal or family used smartphones directly with instant offers.',
    'categoryShopTitle': 'Mobile Shop Owner',
    'categoryShopDesc':
        'Trade-in inventory from your retail store with multi-device batch submissions.',
    'categoryBulkTitle': 'Bulk Seller / Wholesaler',
    'categoryBulkDesc':
        'High-volume procurement batches (5+ phones) with GSTIN compliance and priority QC.',
    'otpTitle': 'Verify Mobile Number',
    'otpSubtitle': 'Enter the 6-digit OTP sent to your mobile number',
    'otpResendIn': 'Resend OTP in',
    'otpResendBtn': 'Resend OTP',
    'otpVerifyBtn': 'Verify & Continue',
    'resetPasswordTitle': 'Reset Password',
    'resetPasswordSubtitle':
        'Verify your mobile via OTP to set a new account password.',
    'newPasswordLabel': 'New Password',
    'homeGreeting': 'Welcome back',
    'kycStatusLabel': 'KYC Status',
    'completeKycCta': 'Complete KYC to unlock payouts',
    'totalSubmittedLabel': 'Phones Submitted',
    'ordersInProgressLabel': 'In Progress',
    'completedPurchasesLabel': 'Completed',
    'pendingPaymentsLabel': 'Pending Payouts',
    'quickSellTitle': 'Submit a Phone for Sale',
    'quickSellSubtitle':
        'Single device or multi-device batch with instant backend valuation',
    'startSellingBtn': 'Start Submission',
    'recentOrdersTitle': 'Recent Orders',
    'viewAllBtn': 'View All',
    'noOrdersTitle': 'No Sell Orders Yet',
    'noOrdersDesc':
        'Submit your first used mobile phone to receive a transparent purchase offer.',
    'notificationsTitle': 'Notifications',
    'supportTitle': 'Seller Support',
    'sellStep1Title': 'Select Device Model',
    'sellStep2Title': 'IMEI & Ownership',
    'sellStep3Title': 'Condition & Diagnostics',
    'sellStep4Title': 'Photos & Accessories',
    'sellStep5Title': 'Fulfillment & Review',
    'brandLabel': 'Brand',
    'modelLabel': 'Model',
    'variantLabel': 'RAM / Storage / Color',
    'imei1Label': 'Primary IMEI (15 digits)',
    'imei2Label': 'Secondary IMEI (Optional)',
    'ownershipDeclText':
        'I legally own this device, and it is free from theft, loss, EMI lock, or encumbrance.',
    'gradeLabel': 'Declared Condition Grade',
    'screenConditionLabel': 'Screen Condition',
    'bodyConditionLabel': 'Body & Frame Condition',
    'batteryHealthLabel': 'Battery Health %',
    'powerOnLabel': 'Device powers on normally',
    'icloudClearLabel': 'iCloud / Google FRP lock is removed',
    'boxAvailLabel': 'Original Box',
    'billAvailLabel': 'Purchase Invoice / Bill',
    'chargerAvailLabel': 'Original Charger',
    'addPhotoBtn': 'Add Device Photo',
    'addToBatchBtn': 'Add Device to Order Batch',
    'batchDevicesTitle': 'Devices in This Order',
    'estimatedOfferLabel': 'Backend Estimated Value',
    'fulfillmentModeLabel': 'Dispatch / Fulfillment Mode',
    'modeCheckpointDrop': 'Drop at QC Checkpoint',
    'modeCourierPickup': 'Doorstep Courier Pickup',
    'modeSelfShip': 'Self-Ship via Courier',
    'selectCheckpointLabel': 'Select Assigned Checkpoint',
    'selectAddressLabel': 'Select Pickup Address',
    'submitOrderBtn': 'Submit Sell Order',
    'ordersTitle': 'My Sell Orders',
    'orderIdLabel': 'Order Ref',
    'phonesCountLabel': 'Phones',
    'expectedPriceLabel': 'Expected',
    'finalPriceLabel': 'Final Price',
    'lastUpdatedLabel': 'Updated',
    'orderDetailsTitle': 'Order Details',
    'orderTimelineTitle': 'Order Progress Timeline',
    'devicesInOrderTitle': 'Device-Level Breakdown',
    'inspectionReportTitle': 'QC Inspection Findings',
    'offersTitle': 'Price Offers',
    'initialOfferLabel': 'Initial Offer',
    'finalOfferLabel': 'Revised / Final Offer',
    'priceRevisionNote': 'Revision Explanation',
    'acceptOfferBtn': 'Accept Offer',
    'rejectOfferBtn': 'Reject Offer',
    'dispatchDevicesBtn': 'Create Dispatch / Shipment',
    'checkpointTitle': 'QC Checkpoint Hub',
    'operatingHoursLabel': 'Operating Hours',
    'contactPhoneLabel': 'Contact Number',
    'getDirectionsBtn': 'Open Directions',
    'callHubBtn': 'Call Hub',
    'searchPincodeHint': 'Check serviceability by 6-digit pincode',
    'documentsTitle': 'Legal Documents',
    'noDocumentsTitle': 'No Documents Generated',
    'noDocumentsDesc':
        'Agreements, ownership declarations, and receipts will appear here once issued.',
    'downloadPdfBtn': 'Download PDF',
    'signDocumentBtn': 'Sign Electronically',
    'viewDocumentBtn': 'Preview',
    'paymentsTitle': 'Payments & Settlements',
    'completedTab': 'Completed',
    'pendingTab': 'Pending',
    'failedTab': 'Failed',
    'totalEarnedLabel': 'Total Settled',
    'utrLabel': 'UTR / Ref',
    'profileTitle': 'Seller Profile',
    'personalInfoTitle': 'Personal Information',
    'businessInfoTitle': 'Business Details',
    'kycVerificationTitle': 'KYC Verification',
    'bankDetailsTitle': 'Bank Accounts',
    'addressesTitle': 'Saved Addresses',
    'languageTitle': 'App Language',
    'securityTitle': 'Security & Active Sessions',
    'settingsTitle': 'Settings & Preferences',
    'darkModeLabel': 'Theme Appearance',
    'logoutBtn': 'Log Out',
    'logoutConfirmTitle': 'Sign out of ReCom Seller?',
    'logoutConfirmBody':
        'Your active session on this device will be closed securely.',
    'offlineErrorMsg':
        'No internet connection detected. Please check your network and retry.',
    'sessionExpiredMsg': 'Your session has expired. Please sign in again.',
    'addressLine1Label': 'Address Line 1',
    'addressLine2Label': 'Address Line 2 (Optional)',
    'cityLabel': 'City',
    'stateLabel': 'State',
    'pincodeLabel': '6-Digit PIN Code',
    'dobLabel': 'Date of Birth (YYYY-MM-DD)',
    'gstRegisteredLabel': 'GST Registered / Applicable',
    'gstNotApplicableHint':
        'Leave off if your turnover or business is exempt from GST registration.',
    'ownerNameLabel': 'Owner Full Name',
    'authorizedRepNameLabel': 'Authorized Representative Name',
    'authorizedRepPhoneLabel': 'Representative Contact Phone',
    'declarationsTitle': 'Required Seller Declarations',
    'declarationsConsentLabel':
        'I confirm that all devices sold belong to me or my authorized business and accept payout & compliance terms.',
    'kycProgressTitle': 'KYC Verification Progress',
    'kycTrackerSubtitle':
        'Follow each step below to complete compliance verification',
    'upiPayoutMethod': 'UPI ID',
    'bankPayoutMethod': 'Bank Account',
    'upiIdLabel': 'UPI ID (e.g. name@okicici)',
    'uploadNoteDisclaimer':
        'Uploading documents attaches evidence for compliance review and does not automatically verify identity.',
    'manualFallbackBtn': 'Switch to Manual Compliance Review',
    'initiateVerificationBtn': 'Verify & Submit with Consent',
  };

  static const Map<String, String> _gu = {
    'appTitle': 'ReCom વિક્રેતા',
    'tagline': 'એન્ટરપ્રાઇઝ મોબાઇલ ખરીદી પ્લેટફોર્મ',
    'navHome': 'હોમ',
    'navSellPhone': 'ફોન વેચો',
    'navOrders': 'મારા ઓર્ડર',
    'navDocuments': 'દસ્તાવેજો',
    'navProfile': 'પ્રોફાઇલ',
    'continueBtn': 'આગળ વધો',
    'skipBtn': 'છોડો',
    'getStartedBtn': 'શરૂ કરો',
    'retryBtn': 'ફરી પ્રયાસ કરો',
    'cancelBtn': 'રદ કરો',
    'confirmBtn': 'પુષ્ટિ કરો',
    'saveBtn': 'સાચવો',
    'submitBtn': 'સબમિટ કરો',
    'doneBtn': 'પૂર્ણ',
    'closeBtn': 'બંધ કરો',
    'refreshBtn': 'તાજું કરો',
    'backBtn': 'પાછળ',
    'onboardTitle1': 'તમારું વિક્રેતા ખાતું બનાવો',
    'onboardDesc1':
        'ભારતભરમાં વ્યક્તિગત વિક્રેતા, મોબાઇલ શોપ માલિક અથવા બલ્ક હોલસેલર તરીકે સરળતાથી જોડાઓ.',
    'onboardTitle2': 'ઓળખ ચકાસણી (KYC) પૂર્ણ કરો',
    'onboardDesc2':
        'ડિજિલૉકર, PAN અને GSTIN ચકાસણી સાથે સુરક્ષિત બેંક ચુકવણી મેળવો.',
    'onboardTitle3': 'ફોન અને IMEI વિગતો સબમિટ કરો',
    'onboardDesc3':
        'તાત્કાલિક IMEI ચકાસણી અને અંદાજિત કિંમત સાથે એક અથવા વધુ ફોન ઉમેરો.',
    'onboardTitle4': 'પારદર્શક ભાવ ઓફર જુઓ',
    'onboardDesc4':
        'મંજૂરી આપતા પહેલા દરેક ઉપકરણની ઓફર અને તપાસ વિગતો સ્પષ્ટ રીતે જુઓ.',
    'onboardTitle5': 'સીધી બેંક ચુકવણી મેળવો',
    'onboardDesc5':
        'ઝડપી IMPS, NEFT અથવા UPI ચુકવણી અને કાયદેસર ખરીદ રસીદો ડાઉનલોડ કરો.',
    'loginTitle': 'વિક્રેતા લોગિન',
    'loginSubtitle':
        'તમારા ફોન ઓર્ડર, ઓફર અને ચુકવણીનું સંચાલન કરવા માટે લોગિન કરો.',
    'mobileLabel': 'મોબાઇલ નંબર',
    'mobileHint': '10 અંકનો ભારતીય મોબાઇલ નંબર',
    'passwordLabel': 'પાસવર્ડ',
    'useOtpLogin': 'OTP વડે લોગિન કરો',
    'usePasswordLogin': 'પાસવર્ડ વડે લોગિન કરો',
    'requestOtpBtn': 'ચકાસણી OTP મોકલો',
    'loginBtn': 'લોગિન કરો',
    'forgotPasswordLink': 'પાસવર્ડ ભૂલી ગયા છો?',
    'newSellerPrompt': 'ReCom પર નવા છો?',
    'registerLink': 'નવું વિક્રેતા ખાતું બનાવો',
    'registerTitle': 'વિક્રેતા નોંધણી',
    'registerSubtitle':
        'તમારી વિક્રેતા શ્રેણી પસંદ કરો અને મોબાઇલ નંબર ચકાસો.',
    'fullNameLabel': 'પૂરું નામ / મુખ્ય સંપર્ક',
    'emailOptionalLabel': 'ઈમેલ સરનામું (વૈકલ્પિક)',
    'passwordOptionalLabel': 'પાસવર્ડ (ઓછામાં ઓછા 8 અક્ષરો)',
    'sellerCategoryTitle': 'વિક્રેતા શ્રેણી પસંદ કરો',
    'categoryIndividualTitle': 'વ્યક્તિગત વિક્રેતા',
    'categoryIndividualDesc':
        'તમારા વ્યક્તિગત અથવા પરિવારના જૂના સ્માર્ટફોન સીધા વેચો.',
    'categoryShopTitle': 'મોબાઇલ શોપ માલિક',
    'categoryShopDesc':
        'તમારી દુકાનના એક્સચેન્જ અને ટ્રેડ-ઇન ફોન એકસાથે વેચો.',
    'categoryBulkTitle': 'બલ્ક વિક્રેતા / હોલસેલર',
    'categoryBulkDesc':
        'GSTIN સુસંગતતા અને પ્રાથમિકતા તપાસ સાથે 5+ ઉપકરણોનો બલ્ક સપ્લાય.',
    'otpTitle': 'મોબાઇલ નંબર ચકાસો',
    'otpSubtitle': 'તમારા મોબાઇલ નંબર પર મોકલેલ 6-અંકનો OTP દાખલ કરો',
    'otpResendIn': 'OTP ફરી મોકલો:',
    'otpResendBtn': 'ફરી OTP મોકલો',
    'otpVerifyBtn': 'ચકાસો અને આગળ વધો',
    'resetPasswordTitle': 'પાસવર્ડ રીસેટ કરો',
    'resetPasswordSubtitle': 'નવો પાસવર્ડ સેટ કરવા માટે OTP દ્વારા ચકાસણી કરો.',
    'newPasswordLabel': 'નવો પાસવર્ડ',
    'homeGreeting': 'સ્વાગત છે',
    'kycStatusLabel': 'KYC સ્થિતિ',
    'completeKycCta': 'ચુકવણી શરૂ કરવા KYC પૂર્ણ કરો',
    'totalSubmittedLabel': 'સબમિટ કરેલા ફોન',
    'ordersInProgressLabel': 'પ્રગતિમાં ઓર્ડર',
    'completedPurchasesLabel': 'પૂર્ણ ખરીદી',
    'pendingPaymentsLabel': 'બાકી ચુકવણી',
    'quickSellTitle': 'વેચાણ માટે ફોન સબમિટ કરો',
    'quickSellSubtitle':
        'એક અથવા બહુવિધ ફોન માટે તાત્કાલિક અંદાજિત ભાવ મેળવો',
    'startSellingBtn': 'સબમિશન શરૂ કરો',
    'recentOrdersTitle': 'તાજેતરના ઓર્ડર',
    'viewAllBtn': 'બધા જુઓ',
    'noOrdersTitle': 'હજુ સુધી કોઈ ઓર્ડર નથી',
    'noOrdersDesc':
        'ઓફર મેળવવા માટે તમારો પ્રથમ જૂનો મોબાઇલ ફોન સબમિટ કરો.',
    'notificationsTitle': 'સૂચનાઓ',
    'supportTitle': 'વિક્રેતા સહાય',
    'sellStep1Title': 'ઉપકરણ મોડેલ પસંદ કરો',
    'sellStep2Title': 'IMEI અને માલિકી',
    'sellStep3Title': 'સ્થિતિ અને તપાસ',
    'sellStep4Title': 'ફોટા અને એક્સેસરીઝ',
    'sellStep5Title': 'ડિસ્પેચ અને સમીક્ષા',
    'brandLabel': 'બ્રાન્ડ',
    'modelLabel': 'મોડેલ',
    'variantLabel': 'RAM / સ્ટોરેજ / રંગ',
    'imei1Label': 'પ્રાથમિક IMEI (15 અંક)',
    'imei2Label': 'બીજો IMEI (વૈકલ્પિક)',
    'ownershipDeclText':
        'હું આ ઉપકરણનો કાયદેસર માલિક છું અને તે ચોરી, EMI લોક કે બોજાથી મુક્ત છે.',
    'gradeLabel': 'જાહેર કરેલ સ્થિતિ ગ્રેડ',
    'screenConditionLabel': 'સ્ક્રીનની સ્થિતિ',
    'bodyConditionLabel': 'બોડી અને ફ્રેમ સ્થિતિ',
    'batteryHealthLabel': 'બેટરી હેલ્થ %',
    'powerOnLabel': 'ઉપકરણ સામાન્ય રીતે ચાલુ થાય છે',
    'icloudClearLabel': 'iCloud / Google FRP લોક દૂર કરેલ છે',
    'boxAvailLabel': 'મૂળ બોક્સ',
    'billAvailLabel': 'ખરીદીનું બિલ',
    'chargerAvailLabel': 'મૂળ ચાર્જર',
    'addPhotoBtn': 'ઉપકરણનો ફોટો ઉમેરો',
    'addToBatchBtn': 'ઓર્ડરમાં ઉપકરણ ઉમેરો',
    'batchDevicesTitle': 'આ ઓર્ડરના ઉપકરણો',
    'estimatedOfferLabel': 'અંદાજિત ખરીદ મૂલ્ય',
    'fulfillmentModeLabel': 'મોકલવાની રીત',
    'modeCheckpointDrop': 'QC ચેકપોઇન્ટ પર આપો',
    'modeCourierPickup': 'કુરિયર પિકઅપ',
    'modeSelfShip': 'જાતે કુરિયર મોકલો',
    'selectCheckpointLabel': 'ચેકપોઇન્ટ પસંદ કરો',
    'selectAddressLabel': 'પિકઅપ સરનામું પસંદ કરો',
    'submitOrderBtn': 'સેલ ઓર્ડર સબમિટ કરો',
    'ordersTitle': 'મારા સેલ ઓર્ડર',
    'orderIdLabel': 'ઓર્ડર નંબર',
    'phonesCountLabel': 'ફોન',
    'expectedPriceLabel': 'અંદાજિત',
    'finalPriceLabel': 'અંતિમ કિંમત',
    'lastUpdatedLabel': 'અપડેટ',
    'orderDetailsTitle': 'ઓર્ડર વિગતો',
    'orderTimelineTitle': 'ઓર્ડર પ્રગતિ સમયરેખા',
    'devicesInOrderTitle': 'ઉપકરણ મુજબ વિગત',
    'inspectionReportTitle': 'QC તપાસ અહેવાલ',
    'offersTitle': 'કિંમત ઓફર્સ',
    'initialOfferLabel': 'પ્રારંભિક ઓફર',
    'finalOfferLabel': 'સુધારેલી / અંતિમ ઓફર',
    'priceRevisionNote': 'કિંમત ફેરફારની સમજૂતી',
    'acceptOfferBtn': 'ઓફર સ્વીકારો',
    'rejectOfferBtn': 'ઓફર નકારો',
    'dispatchDevicesBtn': 'શિપમેન્ટ / ડિસ્પેચ બનાવો',
    'checkpointTitle': 'QC ચેકપોઇન્ટ કેન્દ્ર',
    'operatingHoursLabel': 'કાર્ય સમય',
    'contactPhoneLabel': 'સંપર્ક નંબર',
    'getDirectionsBtn': 'નકશામાં રસ્તો જુઓ',
    'callHubBtn': 'કેન્દ્રને કોલ કરો',
    'searchPincodeHint': '6-અંકના પિનકોડ દ્વારા સેવા તપાસો',
    'documentsTitle': 'કાયદેસર દસ્તાવેજો',
    'noDocumentsTitle': 'કોઈ દસ્તાવેજ ઉપલબ્ધ નથી',
    'noDocumentsDesc': 'કરાર, માલિકી ઘોષણા અને ખરીદ રસીદો અહીં દેખાશે.',
    'downloadPdfBtn': 'PDF ડાઉનલોડ',
    'signDocumentBtn': 'ઇ-સહી કરો',
    'viewDocumentBtn': 'જુઓ',
    'paymentsTitle': 'ચુકવણી અને હિસાબ',
    'completedTab': 'પૂર્ણ',
    'pendingTab': 'બાકી',
    'failedTab': 'નિષ્ફળ',
    'totalEarnedLabel': 'કુલ મળેલી રકમ',
    'utrLabel': 'UTR / સંદર્ભ',
    'profileTitle': 'વિક્રેતા પ્રોફાઇલ',
    'personalInfoTitle': 'વ્યક્તિગત માહિતી',
    'businessInfoTitle': 'વ્યવસાયની માહિતી',
    'kycVerificationTitle': 'KYC ચકાસણી',
    'bankDetailsTitle': 'બેંક ખાતાઓ',
    'addressesTitle': 'સરનામાં',
    'languageTitle': 'એપ્લિકેશન ભાષા',
    'securityTitle': 'સુરક્ષા અને સક્રિય સત્રો',
    'settingsTitle': 'સેટિંગ્સ અને પસંદગીઓ',
    'darkModeLabel': 'થીમ દેખાવ',
    'logoutBtn': 'લોગ આઉટ',
    'logoutConfirmTitle': 'શું તમે લોગ આઉટ કરવા માંગો છો?',
    'logoutConfirmBody':
        'આ ઉપકરણ પરનું તમારું સત્ર સુરક્ષિત રીતે બંધ થઈ જશે.',
    'offlineErrorMsg':
        'ઇન્ટરનેટ કનેક્શન નથી. કૃપા કરીને નેટવર્ક તપાસી ફરી પ્રયાસ કરો.',
    'sessionExpiredMsg':
        'તમારું સત્ર સમાપ્ત થઈ ગયું છે. કૃપા કરીને ફરી લોગિન કરો.',
    'addressLine1Label': 'સરનામું લાઇન 1',
    'addressLine2Label': 'સરનામું લાઇન 2 (વૈકલ્પિક)',
    'cityLabel': 'શહેર',
    'stateLabel': 'રાજ્ય',
    'pincodeLabel': '6-અંકનો પિનકોડ',
    'dobLabel': 'જન્મ તારીખ (YYYY-MM-DD)',
    'gstRegisteredLabel': 'GST નોંધાયેલ / લાગુ પડે છે',
    'gstNotApplicableHint':
        'જો તમારા વ્યવસાયને GST લાગુ ન પડતું હોય તો આ બંધ રાખો.',
    'ownerNameLabel': 'માલિકનું પૂરું નામ',
    'authorizedRepNameLabel': 'અધિકૃત પ્રતિનિધિનું નામ',
    'authorizedRepPhoneLabel': 'પ્રતિનિધિ સંપર્ક નંબર',
    'declarationsTitle': 'જરૂરી વિક્રેતા ઘોષણાઓ',
    'declarationsConsentLabel':
        'હું પુષ્ટિ કરું છું કે વેચાતા તમામ ઉપકરણો મારી અથવા મારા અધિકૃત વ્યવસાયની માલિકીના છે અને હું ચુકવણી નિયમો સ્વીકારું છું.',
    'kycProgressTitle': 'KYC ચકાસણી પ્રગતિ',
    'kycTrackerSubtitle': 'ચકાસણી પૂર્ણ કરવા નીચેના દરેક પગલાં પૂર્ણ કરો',
    'upiPayoutMethod': 'UPI ID',
    'bankPayoutMethod': 'બેંક ખાતું',
    'upiIdLabel': 'UPI ID (ઉદા. name@okicici)',
    'uploadNoteDisclaimer':
        'દસ્તાવેજ અપલોડ કરવાથી માત્ર ચકાસણી માટે ફાઇલ જોડાય છે; તે આપમેળે ઓળખ ચકાસતું નથી.',
    'manualFallbackBtn': 'મેન્યુઅલ કમ્પ્લાયન્સ સમીક્ષા પસંદ કરો',
    'initiateVerificationBtn': 'સંમતિ સાથે ચકાસો અને સબમિટ કરો',
  };
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  bool isSupported(Locale locale) =>
      ['en', 'gu'].contains(locale.languageCode);

  @override
  Future<AppLocalizations> load(Locale locale) async =>
      AppLocalizations(locale);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}
