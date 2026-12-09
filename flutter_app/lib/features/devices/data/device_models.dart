class BrandModel {
  const BrandModel({
    required this.publicId,
    required this.name,
    required this.slug,
    this.sortOrder = 0,
  });

  final String publicId;
  final String name;
  final String slug;
  final int sortOrder;

  factory BrandModel.fromJson(Map<String, dynamic> json) {
    return BrandModel(
      publicId: json['publicId'] as String? ?? '',
      name: json['name'] as String? ?? '',
      slug: json['slug'] as String? ?? '',
      sortOrder: (json['sortOrder'] as num?)?.toInt() ?? 0,
    );
  }
}

class DeviceModelEntry {
  const DeviceModelEntry({
    required this.publicId,
    required this.modelName,
    this.modelCode,
    this.releaseYear,
    this.is5g = true,
  });

  final String publicId;
  final String modelName;
  final String? modelCode;
  final int? releaseYear;
  final bool is5g;

  factory DeviceModelEntry.fromJson(Map<String, dynamic> json) {
    final raw5g = json['is5g'];
    return DeviceModelEntry(
      publicId: json['publicId'] as String? ?? '',
      modelName: json['modelName'] as String? ?? '',
      modelCode: json['modelCode'] as String?,
      releaseYear: (json['releaseYear'] as num?)?.toInt(),
      is5g: raw5g == true || raw5g == 1,
    );
  }
}

class DeviceVariantModel {
  const DeviceVariantModel({
    required this.publicId,
    required this.ramGb,
    required this.storageGb,
    this.color,
    required this.baseProcurementPricePaise,
  });

  final String publicId;
  final int ramGb;
  final int storageGb;
  final String? color;
  final int baseProcurementPricePaise;

  String get displayLabel {
    final c = color?.trim();
    return '${ramGb}GB / ${storageGb}GB${c != null && c.isNotEmpty ? ' • $c' : ''}';
  }

  factory DeviceVariantModel.fromJson(Map<String, dynamic> json) {
    return DeviceVariantModel(
      publicId: json['publicId'] as String? ?? '',
      ramGb: (json['ramGb'] as num?)?.toInt() ?? 0,
      storageGb: (json['storageGb'] as num?)?.toInt() ?? 0,
      color: json['color'] as String?,
      baseProcurementPricePaise:
          (json['baseProcurementPricePaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class CatalogSearchHit {
  const CatalogSearchHit({
    required this.brandPublicId,
    required this.brandName,
    required this.modelPublicId,
    required this.modelName,
    this.modelCode,
    this.releaseYear,
    this.is5g = true,
    required this.variantPublicId,
    required this.ramGb,
    required this.storageGb,
    this.color,
    required this.baseProcurementPricePaise,
  });

  final String brandPublicId;
  final String brandName;
  final String modelPublicId;
  final String modelName;
  final String? modelCode;
  final int? releaseYear;
  final bool is5g;
  final String variantPublicId;
  final int ramGb;
  final int storageGb;
  final String? color;
  final int baseProcurementPricePaise;

  String get title => '$brandName $modelName';
  String get variantLabel {
    final c = color?.trim();
    return '${ramGb}GB / ${storageGb}GB${c != null && c.isNotEmpty ? ' • $c' : ''}';
  }

  BrandModel toBrand() => BrandModel(
        publicId: brandPublicId,
        name: brandName,
        slug: brandName.toLowerCase(),
      );

  DeviceModelEntry toModel() => DeviceModelEntry(
        publicId: modelPublicId,
        modelName: modelName,
        modelCode: modelCode,
        releaseYear: releaseYear,
        is5g: is5g,
      );

  DeviceVariantModel toVariant() => DeviceVariantModel(
        publicId: variantPublicId,
        ramGb: ramGb,
        storageGb: storageGb,
        color: color,
        baseProcurementPricePaise: baseProcurementPricePaise,
      );

  factory CatalogSearchHit.fromJson(Map<String, dynamic> json) {
    final raw5g = json['is5g'];
    return CatalogSearchHit(
      brandPublicId: json['brandPublicId'] as String? ?? '',
      brandName: json['brandName'] as String? ?? '',
      modelPublicId: json['modelPublicId'] as String? ?? '',
      modelName: json['modelName'] as String? ?? '',
      modelCode: json['modelCode'] as String?,
      releaseYear: (json['releaseYear'] as num?)?.toInt(),
      is5g: raw5g == true || raw5g == 1,
      variantPublicId: json['variantPublicId'] as String? ?? '',
      ramGb: (json['ramGb'] as num?)?.toInt() ?? 0,
      storageGb: (json['storageGb'] as num?)?.toInt() ?? 0,
      color: json['color'] as String?,
      baseProcurementPricePaise:
          (json['baseProcurementPricePaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class PhotoCategoryRequirement {
  const PhotoCategoryRequirement({
    required this.code,
    required this.label,
    required this.required,
  });

  final String code;
  final String label;
  final bool required;

  factory PhotoCategoryRequirement.fromJson(Map<String, dynamic> json) {
    return PhotoCategoryRequirement(
      code: json['code'] as String? ?? 'OTHER',
      label: json['label'] as String? ?? (json['code'] as String? ?? 'Photo'),
      required: json['required'] == true,
    );
  }
}

class PhotoRequirementsConfig {
  const PhotoRequirementsConfig({
    required this.enforceOnSubmit,
    required this.requiredCategories,
    required this.optionalCategories,
    required this.allCategories,
  });

  final bool enforceOnSubmit;
  final List<PhotoCategoryRequirement> requiredCategories;
  final List<PhotoCategoryRequirement> optionalCategories;
  final List<PhotoCategoryRequirement> allCategories;

  static const PhotoRequirementsConfig fallback = PhotoRequirementsConfig(
    enforceOnSubmit: false,
    requiredCategories: [
      PhotoCategoryRequirement(code: 'FRONT', label: 'Front', required: true),
      PhotoCategoryRequirement(code: 'BACK', label: 'Back', required: true),
      PhotoCategoryRequirement(
          code: 'LEFT_SIDE', label: 'Left side', required: true),
      PhotoCategoryRequirement(
          code: 'RIGHT_SIDE', label: 'Right side', required: true),
      PhotoCategoryRequirement(
          code: 'SCREEN_CONDITION', label: 'Screen condition', required: true),
      PhotoCategoryRequirement(code: 'IMEI', label: 'IMEI', required: true),
    ],
    optionalCategories: [
      PhotoCategoryRequirement(
          code: 'BOX_LABEL', label: 'Box label', required: false),
      PhotoCategoryRequirement(
          code: 'OTHER_DEFECTS', label: 'Other defects', required: false),
    ],
    allCategories: [
      PhotoCategoryRequirement(code: 'FRONT', label: 'Front', required: true),
      PhotoCategoryRequirement(code: 'BACK', label: 'Back', required: true),
      PhotoCategoryRequirement(
          code: 'LEFT_SIDE', label: 'Left side', required: true),
      PhotoCategoryRequirement(
          code: 'RIGHT_SIDE', label: 'Right side', required: true),
      PhotoCategoryRequirement(
          code: 'SCREEN_CONDITION', label: 'Screen condition', required: true),
      PhotoCategoryRequirement(code: 'IMEI', label: 'IMEI', required: true),
      PhotoCategoryRequirement(
          code: 'BOX_LABEL', label: 'Box label', required: false),
      PhotoCategoryRequirement(
          code: 'OTHER_DEFECTS', label: 'Other defects', required: false),
    ],
  );

  factory PhotoRequirementsConfig.fromJson(Map<String, dynamic> json) {
    List<PhotoCategoryRequirement> parseList(String key) {
      final raw = json[key] as List<dynamic>? ?? const [];
      return raw
          .whereType<Map<String, dynamic>>()
          .map(PhotoCategoryRequirement.fromJson)
          .toList(growable: false);
    }

    return PhotoRequirementsConfig(
      enforceOnSubmit: json['enforceOnSubmit'] == true,
      requiredCategories: parseList('requiredCategories'),
      optionalCategories: parseList('optionalCategories'),
      allCategories: parseList('allCategories'),
    );
  }
}

class ComponentChecksModel {
  const ComponentChecksModel({
    this.frontCamera = true,
    this.rearCamera = true,
    this.speaker = true,
    this.microphone = true,
    this.chargingPort = true,
    this.network = true,
    this.wifi = true,
    this.bluetooth = true,
    this.buttons = true,
    this.fingerprint = true,
    this.faceId = true,
  });

  final bool frontCamera;
  final bool rearCamera;
  final bool speaker;
  final bool microphone;
  final bool chargingPort;
  final bool network;
  final bool wifi;
  final bool bluetooth;
  final bool buttons;
  final bool fingerprint;
  final bool? faceId;

  Map<String, dynamic> toJson() => {
        'frontCamera': frontCamera,
        'rearCamera': rearCamera,
        'speaker': speaker,
        'microphone': microphone,
        'chargingPort': chargingPort,
        'network': network,
        'wifi': wifi,
        'bluetooth': bluetooth,
        'buttons': buttons,
        'fingerprint': fingerprint,
        'faceId': faceId,
      };

  ComponentChecksModel copyWith({
    bool? frontCamera,
    bool? rearCamera,
    bool? speaker,
    bool? microphone,
    bool? chargingPort,
    bool? network,
    bool? wifi,
    bool? bluetooth,
    bool? buttons,
    bool? fingerprint,
    bool? faceId,
    bool setFaceIdNull = false,
  }) {
    return ComponentChecksModel(
      frontCamera: frontCamera ?? this.frontCamera,
      rearCamera: rearCamera ?? this.rearCamera,
      speaker: speaker ?? this.speaker,
      microphone: microphone ?? this.microphone,
      chargingPort: chargingPort ?? this.chargingPort,
      network: network ?? this.network,
      wifi: wifi ?? this.wifi,
      bluetooth: bluetooth ?? this.bluetooth,
      buttons: buttons ?? this.buttons,
      fingerprint: fingerprint ?? this.fingerprint,
      faceId: setFaceIdNull ? null : (faceId ?? this.faceId),
    );
  }

  factory ComponentChecksModel.fromJson(Map<String, dynamic>? json) {
    if (json == null) return const ComponentChecksModel();
    return ComponentChecksModel(
      frontCamera: json['frontCamera'] != false,
      rearCamera: json['rearCamera'] != false,
      speaker: json['speaker'] != false,
      microphone: json['microphone'] != false,
      chargingPort: json['chargingPort'] != false,
      network: json['network'] != false,
      wifi: json['wifi'] != false,
      bluetooth: json['bluetooth'] != false,
      buttons: json['buttons'] != false,
      fingerprint: json['fingerprint'] != false,
      faceId: json.containsKey('faceId') ? json['faceId'] as bool? : true,
    );
  }
}

class ImeiCheckResult {
  const ImeiCheckResult({
    required this.imei1,
    this.imei2,
    required this.imei1FormatValid,
    this.imei2FormatValid,
    required this.slotsIdentical,
    required this.duplicateDetected,
    required this.availableForSubmission,
    required this.disclaimer,
  });

  final String imei1;
  final String? imei2;
  final bool imei1FormatValid;
  final bool? imei2FormatValid;
  final bool slotsIdentical;
  final bool duplicateDetected;
  final bool availableForSubmission;
  final String disclaimer;

  factory ImeiCheckResult.fromJson(Map<String, dynamic> json) {
    return ImeiCheckResult(
      imei1: json['imei1'] as String? ?? '',
      imei2: json['imei2'] as String?,
      imei1FormatValid: json['imei1FormatValid'] == true,
      imei2FormatValid: json['imei2FormatValid'] as bool?,
      slotsIdentical: json['slotsIdentical'] == true,
      duplicateDetected: json['duplicateDetected'] == true,
      availableForSubmission: json['availableForSubmission'] == true,
      disclaimer: json['disclaimer'] as String? ?? '',
    );
  }
}

class ImeiOcrResult {
  const ImeiOcrResult({
    this.imei1,
    this.imei2,
    this.serialNumber,
    this.deviceModel,
    required this.confidence,
    this.rawText,
    required this.provider,
    required this.requiresSellerConfirmation,
    this.isOfficialVerification = false,
    required this.disclaimer,
  });

  final String? imei1;
  final String? imei2;
  final String? serialNumber;
  final String? deviceModel;
  final String confidence;
  final String? rawText;
  final String provider;
  final bool requiresSellerConfirmation;
  final bool isOfficialVerification;
  final String disclaimer;

  factory ImeiOcrResult.fromJson(Map<String, dynamic> json) {
    return ImeiOcrResult(
      imei1: json['imei1'] as String?,
      imei2: json['imei2'] as String?,
      serialNumber: json['serialNumber'] as String?,
      deviceModel: json['deviceModel'] as String?,
      confidence: json['confidence'] as String? ?? 'LOW',
      rawText: json['rawText'] as String?,
      provider: json['provider'] as String? ?? 'GEMINI_OCR',
      requiresSellerConfirmation: json['requiresSellerConfirmation'] != false,
      isOfficialVerification: json['isOfficialVerification'] == true,
      disclaimer: json['disclaimer'] as String? ??
          'OCR output is assisted extraction only and is NOT official verification.',
    );
  }
}

class QuoteEstimateModel {
  const QuoteEstimateModel({
    required this.deviceLabel,
    required this.baseProcurementPricePaise,
    required this.estimatedPricePaise,
    this.basePricePaise = 0,
    this.marketReferencePaise = 0,
    this.gradeDeductionPaise = 0,
    this.displayDeductionPaise = 0,
    this.batteryDeductionPaise = 0,
    this.repairDeductionPaise = 0,
    this.brandModelStorageVariantDeltaPaise = 0,
    this.marketAdjustmentPaise = 0,
    this.adminAdjustmentPaise = 0,
    this.isIndicative = true,
    this.guaranteedPurchasePrice = false,
    this.disclaimer =
        'Indicative estimate only — not a guaranteed purchase price. Final offer follows QC inspection.',
  });

  final String deviceLabel;
  final int baseProcurementPricePaise;
  final int estimatedPricePaise;
  final int basePricePaise;
  final int marketReferencePaise;
  final int gradeDeductionPaise;
  final int displayDeductionPaise;
  final int batteryDeductionPaise;
  final int repairDeductionPaise;
  final int brandModelStorageVariantDeltaPaise;
  final int marketAdjustmentPaise;
  final int adminAdjustmentPaise;
  final bool isIndicative;
  final bool guaranteedPurchasePrice;
  final String disclaimer;

  factory QuoteEstimateModel.fromJson(Map<String, dynamic> json) {
    final basePaise = (json['baseProcurementPricePaise'] as num?)?.toInt() ??
        (json['basePricePaise'] as num?)?.toInt() ??
        0;
    return QuoteEstimateModel(
      deviceLabel: json['deviceLabel'] as String? ?? '',
      baseProcurementPricePaise: basePaise,
      basePricePaise: (json['basePricePaise'] as num?)?.toInt() ?? basePaise,
      marketReferencePaise:
          (json['marketReferencePaise'] as num?)?.toInt() ?? 0,
      gradeDeductionPaise:
          (json['gradeDeductionPaise'] as num?)?.toInt() ?? 0,
      displayDeductionPaise:
          (json['displayDeductionPaise'] as num?)?.toInt() ?? 0,
      batteryDeductionPaise:
          (json['batteryDeductionPaise'] as num?)?.toInt() ?? 0,
      repairDeductionPaise:
          (json['repairDeductionPaise'] as num?)?.toInt() ?? 0,
      brandModelStorageVariantDeltaPaise:
          (json['brandModelStorageVariantDeltaPaise'] as num?)?.toInt() ?? 0,
      marketAdjustmentPaise:
          (json['marketAdjustmentPaise'] as num?)?.toInt() ?? 0,
      adminAdjustmentPaise:
          (json['adminAdjustmentPaise'] as num?)?.toInt() ?? 0,
      estimatedPricePaise: (json['estimatedPricePaise'] as num?)?.toInt() ?? 0,
      isIndicative: json['isIndicative'] != false,
      guaranteedPurchasePrice: json['guaranteedPurchasePrice'] == true,
      disclaimer: json['disclaimer'] as String? ??
          'Indicative estimate only — not a guaranteed purchase price. Final offer follows QC inspection.',
    );
  }
}

class RegisteredDeviceResult {
  const RegisteredDeviceResult({
    required this.publicId,
    required this.imei1,
    this.imei2,
    required this.declaredConditionGrade,
    required this.estimatedBasePricePaise,
    required this.displayLabel,
    required this.estimatedQuotePaise,
    this.expectedPricePaise,
    this.serialNumber,
    this.networkCompatibility,
    this.purchaseDate,
  });

  final String publicId;
  final String imei1;
  final String? imei2;
  final String declaredConditionGrade;
  final int estimatedBasePricePaise;
  final String displayLabel;
  final int estimatedQuotePaise;
  final int? expectedPricePaise;
  final String? serialNumber;
  final String? networkCompatibility;
  final String? purchaseDate;
}

class DevicePhotoModel {
  const DevicePhotoModel({
    required this.publicId,
    required this.imageType,
    required this.filePublicId,
    this.originalFilename,
    this.signedUrl,
    this.notes,
  });

  final String publicId;
  final String imageType;
  final String filePublicId;
  final String? originalFilename;
  final String? signedUrl;
  final String? notes;

  factory DevicePhotoModel.fromJson(Map<String, dynamic> json) {
    return DevicePhotoModel(
      publicId: json['publicId'] as String? ?? '',
      imageType: json['imageType'] as String? ?? 'OTHER',
      filePublicId: json['filePublicId'] as String? ?? '',
      originalFilename: json['originalFilename'] as String?,
      signedUrl: json['signedUrl'] as String?,
      notes: json['notes'] as String?,
    );
  }
}

class DeviceVerificationRecordModel {
  const DeviceVerificationRecordModel({
    required this.publicId,
    required this.imeiNumber,
    required this.verificationSource,
    required this.checkType,
    required this.resultStatus,
    this.notes,
    this.verifiedAt,
  });

  final String publicId;
  final String imeiNumber;
  final String verificationSource;
  final String checkType;
  final String resultStatus;
  final String? notes;
  final String? verifiedAt;

  factory DeviceVerificationRecordModel.fromJson(Map<String, dynamic> json) {
    return DeviceVerificationRecordModel(
      publicId: json['publicId'] as String? ?? '',
      imeiNumber: json['imeiNumber'] as String? ?? '',
      verificationSource: json['verificationSource'] as String? ?? '',
      checkType: json['checkType'] as String? ?? '',
      resultStatus: json['resultStatus'] as String? ?? 'PENDING',
      notes: json['notes'] as String?,
      verifiedAt: json['verifiedAt'] as String?,
    );
  }
}

class SellerDeviceDetailModel {
  const SellerDeviceDetailModel({
    required this.publicId,
    required this.brandPublicId,
    required this.brandName,
    required this.modelPublicId,
    required this.modelName,
    required this.variantPublicId,
    required this.ramGb,
    required this.storageGb,
    this.color,
    required this.imei1,
    this.imei2,
    this.serialNumber,
    this.networkCompatibility,
    this.purchaseDate,
    this.originalPurchasePricePaise,
    this.originalInvoiceFileId,
    this.expectedPricePaise,
    required this.declaredConditionGrade,
    required this.status,
    required this.reviewStatus,
    this.reviewRemarks,
    required this.isSuspicious,
    this.suspiciousReason,
    required this.boxAvailable,
    required this.billAvailable,
    required this.chargerAvailable,
    this.condition,
    required this.images,
    required this.verifications,
  });

  final String publicId;
  final String brandPublicId;
  final String brandName;
  final String modelPublicId;
  final String modelName;
  final String variantPublicId;
  final int ramGb;
  final int storageGb;
  final String? color;
  final String imei1;
  final String? imei2;
  final String? serialNumber;
  final String? networkCompatibility;
  final String? purchaseDate;
  final int? originalPurchasePricePaise;
  final String? originalInvoiceFileId;
  final int? expectedPricePaise;
  final String declaredConditionGrade;
  final String status;
  final String reviewStatus;
  final String? reviewRemarks;
  final bool isSuspicious;
  final String? suspiciousReason;
  final bool boxAvailable;
  final bool billAvailable;
  final bool chargerAvailable;
  final Map<String, dynamic>? condition;
  final List<DevicePhotoModel> images;
  final List<DeviceVerificationRecordModel> verifications;

  String get displayLabel => '$brandName $modelName (${ramGb}GB / ${storageGb}GB)';

  factory SellerDeviceDetailModel.fromJson(Map<String, dynamic> json) {
    final imgs = (json['images'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(DevicePhotoModel.fromJson)
        .toList(growable: false);
    final vers = (json['verifications'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(DeviceVerificationRecordModel.fromJson)
        .toList(growable: false);
    return SellerDeviceDetailModel(
      publicId: json['publicId'] as String? ?? '',
      brandPublicId: json['brandPublicId'] as String? ?? '',
      brandName: json['brandName'] as String? ?? '',
      modelPublicId: json['modelPublicId'] as String? ?? '',
      modelName: json['modelName'] as String? ?? '',
      variantPublicId: json['variantPublicId'] as String? ?? '',
      ramGb: (json['ramGb'] as num?)?.toInt() ?? 0,
      storageGb: (json['storageGb'] as num?)?.toInt() ?? 0,
      color: json['color'] as String?,
      imei1: json['imei1'] as String? ?? '',
      imei2: json['imei2'] as String?,
      serialNumber: json['serialNumber'] as String?,
      networkCompatibility: json['networkCompatibility'] as String?,
      purchaseDate: json['purchaseDate'] as String?,
      originalPurchasePricePaise:
          (json['originalPurchasePricePaise'] as num?)?.toInt(),
      originalInvoiceFileId: json['originalInvoiceFileId'] as String?,
      expectedPricePaise: (json['expectedPricePaise'] as num?)?.toInt(),
      declaredConditionGrade:
          json['declaredConditionGrade'] as String? ?? 'B_GOOD',
      status: json['status'] as String? ?? 'DRAFT',
      reviewStatus: json['reviewStatus'] as String? ?? 'PENDING_REVIEW',
      reviewRemarks: json['reviewRemarks'] as String?,
      isSuspicious: json['isSuspicious'] == true,
      suspiciousReason: json['suspiciousReason'] as String?,
      boxAvailable: json['boxAvailable'] == true,
      billAvailable: json['billAvailable'] == true,
      chargerAvailable: json['chargerAvailable'] == true,
      condition: json['condition'] as Map<String, dynamic>?,
      images: imgs,
      verifications: vers,
    );
  }
}

class BulkRowError {
  const BulkRowError({
    required this.code,
    required this.category,
    required this.message,
  });

  final String code;
  final String category;
  final String message;

  factory BulkRowError.fromJson(Map<String, dynamic> json) {
    return BulkRowError(
      code: json['code'] as String? ?? 'ERROR',
      category: json['category'] as String? ?? 'INVALID_VALUE',
      message: json['message'] as String? ?? '',
    );
  }
}

class BulkPreviewRow {
  const BulkPreviewRow({
    required this.rowNumber,
    required this.brand,
    required this.model,
    required this.variant,
    required this.imei1,
    required this.imei2,
    required this.serialNumber,
    required this.colour,
    required this.condition,
    required this.expectedPrice,
    required this.status,
    required this.errors,
    this.systemEstimatePaise,
  });

  final int rowNumber;
  final String brand;
  final String model;
  final String variant;
  final String imei1;
  final String imei2;
  final String serialNumber;
  final String colour;
  final String condition;
  final String expectedPrice;
  final String status;
  final List<BulkRowError> errors;
  final int? systemEstimatePaise;

  bool get isValid => status == 'VALID';

  factory BulkPreviewRow.fromJson(Map<String, dynamic> json) {
    final raw = (json['raw'] as Map<String, dynamic>?) ?? const {};
    final norm = json['normalized'] as Map<String, dynamic>?;
    final errs = (json['errors'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(BulkRowError.fromJson)
        .toList(growable: false);
    return BulkPreviewRow(
      rowNumber: (json['rowNumber'] as num?)?.toInt() ?? 0,
      brand: raw['brand'] as String? ?? '',
      model: raw['model'] as String? ?? '',
      variant: raw['variant'] as String? ?? '',
      imei1: raw['imei1'] as String? ?? '',
      imei2: raw['imei2'] as String? ?? '',
      serialNumber: raw['serialNumber'] as String? ?? '',
      colour: raw['colour'] as String? ?? '',
      condition: raw['condition'] as String? ?? '',
      expectedPrice: raw['expectedPrice'] as String? ?? '',
      status: json['status'] as String? ?? 'INVALID',
      errors: errs,
      systemEstimatePaise: (norm?['systemEstimatePaise'] as num?)?.toInt(),
    );
  }
}

class BulkPreviewSummary {
  const BulkPreviewSummary({
    required this.totalRows,
    required this.validRows,
    required this.invalidRows,
    required this.duplicateImeiRows,
    required this.missingDataRows,
    required this.unsupportedModelRows,
    required this.invalidImeiRows,
  });

  final int totalRows;
  final int validRows;
  final int invalidRows;
  final int duplicateImeiRows;
  final int missingDataRows;
  final int unsupportedModelRows;
  final int invalidImeiRows;

  factory BulkPreviewSummary.fromJson(Map<String, dynamic> json) {
    return BulkPreviewSummary(
      totalRows: (json['totalRows'] as num?)?.toInt() ?? 0,
      validRows: (json['validRows'] as num?)?.toInt() ?? 0,
      invalidRows: (json['invalidRows'] as num?)?.toInt() ?? 0,
      duplicateImeiRows: (json['duplicateImeiRows'] as num?)?.toInt() ?? 0,
      missingDataRows: (json['missingDataRows'] as num?)?.toInt() ?? 0,
      unsupportedModelRows: (json['unsupportedModelRows'] as num?)?.toInt() ?? 0,
      invalidImeiRows: (json['invalidImeiRows'] as num?)?.toInt() ?? 0,
    );
  }
}

class BulkPreviewResult {
  const BulkPreviewResult({
    required this.batchPublicId,
    required this.originalFilename,
    required this.summary,
    required this.rows,
    required this.imeiDisclaimer,
    required this.priceDisclaimer,
  });

  final String batchPublicId;
  final String originalFilename;
  final BulkPreviewSummary summary;
  final List<BulkPreviewRow> rows;
  final String imeiDisclaimer;
  final String priceDisclaimer;

  factory BulkPreviewResult.fromJson(Map<String, dynamic> json) {
    final rawRows = (json['rows'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(BulkPreviewRow.fromJson)
        .toList(growable: false);
    return BulkPreviewResult(
      batchPublicId: json['batchPublicId'] as String? ?? '',
      originalFilename: json['originalFilename'] as String? ?? '',
      summary: BulkPreviewSummary.fromJson(
        (json['summary'] as Map<String, dynamic>?) ?? const {},
      ),
      rows: rawRows,
      imeiDisclaimer: json['imeiDisclaimer'] as String? ?? '',
      priceDisclaimer: json['priceDisclaimer'] as String? ?? '',
    );
  }
}

class BulkCommitResult {
  const BulkCommitResult({
    required this.publicId,
    required this.orderNumber,
    required this.orderType,
    required this.importedCount,
    required this.skippedInvalidCount,
  });

  final String publicId;
  final String orderNumber;
  final String orderType;
  final int importedCount;
  final int skippedInvalidCount;

  factory BulkCommitResult.fromJson(Map<String, dynamic> json) {
    return BulkCommitResult(
      publicId: json['publicId'] as String? ?? '',
      orderNumber: json['orderNumber'] as String? ?? '',
      orderType: json['orderType'] as String? ?? 'BULK',
      importedCount: (json['importedCount'] as num?)?.toInt() ?? 0,
      skippedInvalidCount: (json['skippedInvalidCount'] as num?)?.toInt() ?? 0,
    );
  }
}
