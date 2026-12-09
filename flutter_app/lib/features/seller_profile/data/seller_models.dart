bool _sellerBool(dynamic value) => value == true || value == 1;

class SellerBusinessModel {
  const SellerBusinessModel({
    required this.businessName,
    this.legalEntityName,
    required this.businessType,
    required this.gstApplicable,
    this.gstin,
    this.shopLicenseNumber,
    this.tradeRegistrationNo,
    this.ownerName,
    this.authorizedRepName,
    this.authorizedRepDesignation,
    this.authorizedRepPhone,
    this.businessContactPhone,
    this.businessContactEmail,
  });

  final String businessName;
  final String? legalEntityName;
  final String businessType;
  final bool gstApplicable;
  final String? gstin;
  final String? shopLicenseNumber;
  final String? tradeRegistrationNo;
  final String? ownerName;
  final String? authorizedRepName;
  final String? authorizedRepDesignation;
  final String? authorizedRepPhone;
  final String? businessContactPhone;
  final String? businessContactEmail;

  factory SellerBusinessModel.fromJson(Map<String, dynamic> json) {
    return SellerBusinessModel(
      businessName: json['businessName'] as String? ?? '',
      legalEntityName: json['legalEntityName'] as String?,
      businessType: json['businessType'] as String? ?? 'PROPRIETORSHIP',
      gstApplicable: _sellerBool(json['gstApplicable']),
      gstin: json['gstin'] as String?,
      shopLicenseNumber: json['shopLicenseNumber'] as String?,
      tradeRegistrationNo: json['tradeRegistrationNo'] as String?,
      ownerName: json['ownerName'] as String?,
      authorizedRepName: json['authorizedRepName'] as String?,
      authorizedRepDesignation: json['authorizedRepDesignation'] as String?,
      authorizedRepPhone: json['authorizedRepPhone'] as String?,
      businessContactPhone: json['businessContactPhone'] as String?,
      businessContactEmail: json['businessContactEmail'] as String?,
    );
  }
}

class SellerAddressModel {
  const SellerAddressModel({
    required this.publicId,
    required this.addressType,
    required this.line1,
    this.line2,
    this.landmark,
    required this.city,
    this.district,
    required this.state,
    required this.pincode,
    required this.isPrimary,
  });

  final String publicId;
  final String addressType;
  final String line1;
  final String? line2;
  final String? landmark;
  final String city;
  final String? district;
  final String state;
  final String pincode;
  final bool isPrimary;

  String get singleLine {
    final parts = <String>[
      line1,
      if (line2 != null && line2!.trim().isNotEmpty) line2!.trim(),
      if (landmark != null && landmark!.trim().isNotEmpty) landmark!.trim(),
      city,
      state,
      pincode,
    ];
    return parts.join(', ');
  }

  factory SellerAddressModel.fromJson(Map<String, dynamic> json) {
    return SellerAddressModel(
      publicId: json['publicId'] as String? ?? '',
      addressType: json['addressType'] as String? ?? 'PICKUP',
      line1: json['line1'] as String? ?? '',
      line2: json['line2'] as String?,
      landmark: json['landmark'] as String?,
      city: json['city'] as String? ?? '',
      district: json['district'] as String?,
      state: json['state'] as String? ?? '',
      pincode: json['pincode'] as String? ?? '',
      isPrimary: _sellerBool(json['isPrimary']),
    );
  }
}

class SellerProfileModel {
  const SellerProfileModel({
    required this.publicId,
    required this.fullName,
    this.displayName,
    required this.mobileNumber,
    this.email,
    this.alternatePhone,
    required this.sellerCategory,
    required this.categoryChangeStatus,
    required this.kycStatus,
    required this.onboardingStatus,
    this.panMasked,
    this.dateOfBirth,
    required this.dobRequired,
    required this.declarationsAccepted,
    this.business,
    required this.addresses,
  });

  final String publicId;
  final String fullName;
  final String? displayName;
  final String mobileNumber;
  final String? email;
  final String? alternatePhone;
  final String sellerCategory;
  final String categoryChangeStatus;
  final String kycStatus;
  final String onboardingStatus;
  final String? panMasked;
  final String? dateOfBirth;
  final bool dobRequired;
  final bool declarationsAccepted;
  final SellerBusinessModel? business;
  final List<SellerAddressModel> addresses;

  factory SellerProfileModel.fromJson(Map<String, dynamic> json) {
    final bizJson = json['business'] as Map<String, dynamic>?;
    final addrsRaw = (json['addresses'] as List<dynamic>?) ?? const [];
    final cat = json['sellerCategory'] as String? ?? 'INDIVIDUAL';
    final dobReqRaw = json['dobRequired'];
    final declRaw = json['declarationsAccepted'];

    return SellerProfileModel(
      publicId: json['publicId'] as String? ?? '',
      fullName: json['fullName'] as String? ?? '',
      displayName: json['displayName'] as String?,
      mobileNumber: json['mobileNumber'] as String? ?? '',
      email: json['email'] as String?,
      alternatePhone: json['alternatePhone'] as String?,
      sellerCategory: cat,
      categoryChangeStatus: json['categoryChangeStatus'] as String? ?? 'NONE',
      kycStatus: json['kycStatus'] as String? ?? 'NOT_STARTED',
      onboardingStatus: json['onboardingStatus'] as String? ?? 'DRAFT',
      panMasked: json['panMasked'] as String?,
      dateOfBirth: json['dateOfBirth'] as String?,
      dobRequired: dobReqRaw == null
          ? cat == 'INDIVIDUAL'
          : _sellerBool(dobReqRaw),
      declarationsAccepted: declRaw == null
          ? json['declarationsAcceptedAt'] != null
          : _sellerBool(declRaw),
      business:
          bizJson != null ? SellerBusinessModel.fromJson(bizJson) : null,
      addresses: addrsRaw
          .whereType<Map<String, dynamic>>()
          .map(SellerAddressModel.fromJson)
          .toList(growable: false),
    );
  }
}

class BankAccountModel {
  const BankAccountModel({
    required this.publicId,
    required this.payoutMethod,
    this.upiIdMasked,
    required this.accountHolderName,
    required this.accountNumberMasked,
    required this.ifscCode,
    required this.bankName,
    this.branchName,
    required this.accountType,
    required this.isPrimary,
    required this.verificationStatus,
  });

  final String publicId;
  final String payoutMethod;
  final String? upiIdMasked;
  final String accountHolderName;
  final String accountNumberMasked;
  final String ifscCode;
  final String bankName;
  final String? branchName;
  final String accountType;
  final bool isPrimary;
  final String verificationStatus;

  bool get isUpi => payoutMethod == 'UPI';

  factory BankAccountModel.fromJson(Map<String, dynamic> json) {
    return BankAccountModel(
      publicId: json['publicId'] as String? ?? '',
      payoutMethod: json['payoutMethod'] as String? ?? 'BANK',
      upiIdMasked: json['upiIdMasked'] as String?,
      accountHolderName: json['accountHolderName'] as String? ?? '',
      accountNumberMasked: json['accountNumberMasked'] as String? ?? '',
      ifscCode: json['ifscCode'] as String? ?? '',
      bankName: json['bankName'] as String? ?? '',
      branchName: json['branchName'] as String?,
      accountType: json['accountType'] as String? ?? 'SAVINGS',
      isPrimary: _sellerBool(json['isPrimary']),
      verificationStatus: json['verificationStatus'] as String? ?? 'PENDING',
    );
  }
}

class NotificationPreferencesModel {
  const NotificationPreferencesModel({
    required this.smsEnabled,
    required this.emailEnabled,
    required this.pushEnabled,
    required this.whatsappEnabled,
  });

  final bool smsEnabled;
  final bool emailEnabled;
  final bool pushEnabled;
  final bool whatsappEnabled;

  Map<String, dynamic> toJson() => {
        'smsEnabled': smsEnabled,
        'emailEnabled': emailEnabled,
        'pushEnabled': pushEnabled,
        'whatsappEnabled': whatsappEnabled,
      };

  factory NotificationPreferencesModel.fromJson(Map<String, dynamic> json) {
    return NotificationPreferencesModel(
      smsEnabled: json['smsEnabled'] == null
          ? true
          : _sellerBool(json['smsEnabled']),
      emailEnabled: json['emailEnabled'] == null
          ? true
          : _sellerBool(json['emailEnabled']),
      pushEnabled: json['pushEnabled'] == null
          ? true
          : _sellerBool(json['pushEnabled']),
      whatsappEnabled: _sellerBool(json['whatsappEnabled']),
    );
  }
}
