import '../../../core/config/app_config.dart';

String? resolveBackendFileUrl(String? rawUrl) {
  if (rawUrl == null || rawUrl.trim().isEmpty) return null;
  final trimmed = rawUrl.trim();
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
    return trimmed;
  }
  final base = Uri.parse(AppConfig.apiBaseUrl);
  return base.resolve(trimmed).toString();
}

class OrderSummaryModel {
  const OrderSummaryModel({
    required this.publicId,
    required this.orderNumber,
    required this.orderType,
    required this.fulfillmentMode,
    required this.status,
    required this.totalDeclaredDevices,
    required this.expectedTotalPaise,
    this.sellerExpectedTotalPaise,
    required this.finalApprovedTotalPaise,
    this.version = 1,
    this.dispatchAuthorizedAt,
    this.closedAt,
    this.cancelledAt,
    this.submittedAt,
    this.updatedAt,
  });

  final String publicId;
  final String orderNumber;
  final String orderType;
  final String fulfillmentMode;
  final String status;
  final int totalDeclaredDevices;
  final int expectedTotalPaise;
  final int? sellerExpectedTotalPaise;
  final int finalApprovedTotalPaise;
  final int version;
  final String? dispatchAuthorizedAt;
  final String? closedAt;
  final String? cancelledAt;
  final String? submittedAt;
  final String? updatedAt;

  factory OrderSummaryModel.fromJson(Map<String, dynamic> json) {
    return OrderSummaryModel(
      publicId: json['publicId'] as String? ?? '',
      orderNumber: json['orderNumber'] as String? ?? '',
      orderType: json['orderType'] as String? ?? 'SINGLE',
      fulfillmentMode: json['fulfillmentMode'] as String? ?? 'CHECKPOINT_DROP',
      status: json['status'] as String? ?? 'SUBMITTED',
      totalDeclaredDevices:
          (json['totalDeclaredDevices'] as num?)?.toInt() ?? 0,
      expectedTotalPaise: (json['expectedTotalPaise'] as num?)?.toInt() ?? 0,
      sellerExpectedTotalPaise:
          (json['sellerExpectedTotalPaise'] as num?)?.toInt(),
      finalApprovedTotalPaise:
          (json['finalApprovedTotalPaise'] as num?)?.toInt() ?? 0,
      version: (json['version'] as num?)?.toInt() ?? 1,
      dispatchAuthorizedAt: json['dispatchAuthorizedAt'] as String?,
      closedAt: json['closedAt'] as String?,
      cancelledAt: json['cancelledAt'] as String?,
      submittedAt: json['submittedAt'] as String?,
      updatedAt: json['updatedAt'] as String?,
    );
  }
}

class OrderItemPhotoModel {
  const OrderItemPhotoModel({
    required this.publicId,
    required this.imageType,
    required this.filePublicId,
    this.originalFilename,
    this.signedUrl,
  });

  final String publicId;
  final String imageType;
  final String filePublicId;
  final String? originalFilename;
  final String? signedUrl;

  factory OrderItemPhotoModel.fromJson(Map<String, dynamic> json) {
    return OrderItemPhotoModel(
      publicId: json['publicId'] as String? ?? '',
      imageType: json['imageType'] as String? ?? 'OTHER',
      filePublicId: json['filePublicId'] as String? ?? '',
      originalFilename: json['originalFilename'] as String?,
      signedUrl: resolveBackendFileUrl(json['signedUrl'] as String?),
    );
  }
}

class OrderItemModel {
  const OrderItemModel({
    required this.itemPublicId,
    required this.devicePublicId,
    required this.brandName,
    required this.modelName,
    required this.ramGb,
    required this.storageGb,
    this.color,
    required this.imei1,
    this.imei2,
    this.serialNumber,
    this.networkCompatibility,
    this.purchaseDate,
    required this.itemStatus,
    this.version = 1,
    this.rejectionReason,
    this.investigationReason,
    required this.declaredConditionGrade,
    required this.initialQuotePaise,
    this.sellerExpectedPricePaise,
    required this.currentOfferPaise,
    required this.approvedPricePaise,
    this.purchasedFinalPricePaise,
    this.purchasedNetPayablePaise,
    this.purchaseNumber,
    this.purchaseStatus,
    this.paidAmountPaise = 0,
    this.displayCondition,
    this.touchCondition,
    this.batteryCondition,
    this.batteryHealthPct,
    this.bodyGrade,
    this.backGlassCondition,
    this.waterDamage = false,
    this.repairHistory,
    this.additionalRemarks,
    this.componentChecks = const {},
    this.reviewStatus,
    this.reviewRemarks,
    this.isSuspicious = false,
    this.suspiciousReason,
    this.photos = const [],
  });

  final String itemPublicId;
  final String devicePublicId;
  final String brandName;
  final String modelName;
  final int ramGb;
  final int storageGb;
  final String? color;
  final String imei1;
  final String? imei2;
  final String? serialNumber;
  final String? networkCompatibility;
  final String? purchaseDate;
  final String itemStatus;
  final int version;
  final String? rejectionReason;
  final String? investigationReason;
  final String declaredConditionGrade;
  final int initialQuotePaise;
  final int? sellerExpectedPricePaise;
  final int currentOfferPaise;
  final int approvedPricePaise;
  final int? purchasedFinalPricePaise;
  final int? purchasedNetPayablePaise;
  final String? purchaseNumber;
  final String? purchaseStatus;
  final int paidAmountPaise;
  final String? displayCondition;
  final String? touchCondition;
  final String? batteryCondition;
  final int? batteryHealthPct;
  final String? bodyGrade;
  final String? backGlassCondition;
  final bool waterDamage;
  final String? repairHistory;
  final String? additionalRemarks;
  final Map<String, dynamic> componentChecks;
  final String? reviewStatus;
  final String? reviewRemarks;
  final bool isSuspicious;
  final String? suspiciousReason;
  final List<OrderItemPhotoModel> photos;

  String get title => '$brandName $modelName'.trim();
  String get specs {
    final c = color?.trim();
    return '${ramGb}GB / ${storageGb}GB${c != null && c.isNotEmpty ? ' • $c' : ''}';
  }

  factory OrderItemModel.fromJson(Map<String, dynamic> json) {
    final rawPhotos = (json['photos'] as List<dynamic>? ?? const [])
        .whereType<Map<String, dynamic>>()
        .map(OrderItemPhotoModel.fromJson)
        .toList(growable: false);
    final rawChecks = json['componentChecks'];
    return OrderItemModel(
      itemPublicId: json['itemPublicId'] as String? ?? '',
      devicePublicId: json['devicePublicId'] as String? ?? '',
      brandName: json['brandName'] as String? ?? '',
      modelName: json['modelName'] as String? ?? '',
      ramGb: (json['ramGb'] as num?)?.toInt() ?? 0,
      storageGb: (json['storageGb'] as num?)?.toInt() ?? 0,
      color: json['color'] as String?,
      imei1: json['imei1'] as String? ?? '',
      imei2: json['imei2'] as String?,
      serialNumber: json['serialNumber'] as String?,
      networkCompatibility: json['networkCompatibility'] as String?,
      purchaseDate: json['purchaseDate'] as String?,
      itemStatus: json['itemStatus'] as String? ?? 'SUBMITTED',
      version: (json['version'] as num?)?.toInt() ?? 1,
      rejectionReason: json['rejectionReason'] as String?,
      investigationReason: json['investigationReason'] as String?,
      declaredConditionGrade:
          json['declaredConditionGrade'] as String? ?? 'B_GOOD',
      initialQuotePaise: (json['initialQuotePaise'] as num?)?.toInt() ?? 0,
      sellerExpectedPricePaise:
          (json['sellerExpectedPricePaise'] as num?)?.toInt(),
      currentOfferPaise: (json['currentOfferPaise'] as num?)?.toInt() ?? 0,
      approvedPricePaise: (json['approvedPricePaise'] as num?)?.toInt() ?? 0,
      purchasedFinalPricePaise:
          (json['purchasedFinalPricePaise'] as num?)?.toInt(),
      purchasedNetPayablePaise:
          (json['purchasedNetPayablePaise'] as num?)?.toInt(),
      purchaseNumber: json['purchaseNumber'] as String?,
      purchaseStatus: json['purchaseStatus'] as String?,
      paidAmountPaise: (json['paidAmountPaise'] as num?)?.toInt() ?? 0,
      displayCondition: json['displayCondition'] as String?,
      touchCondition: json['touchCondition'] as String?,
      batteryCondition: json['batteryCondition'] as String?,
      batteryHealthPct: (json['batteryHealthPct'] as num?)?.toInt(),
      bodyGrade: json['bodyGrade'] as String?,
      backGlassCondition: json['backGlassCondition'] as String?,
      waterDamage: json['waterDamage'] == true,
      repairHistory: json['repairHistory'] as String?,
      additionalRemarks: json['additionalRemarks'] as String?,
      componentChecks: rawChecks is Map<String, dynamic>
          ? rawChecks
          : const <String, dynamic>{},
      reviewStatus: json['reviewStatus'] as String?,
      reviewRemarks: json['reviewRemarks'] as String?,
      isSuspicious: json['isSuspicious'] == true,
      suspiciousReason: json['suspiciousReason'] as String?,
      photos: rawPhotos,
    );
  }
}

class PricingDeductionModel {
  const PricingDeductionModel({
    required this.ruleKey,
    required this.label,
    required this.amountPaise,
  });

  final String ruleKey;
  final String label;
  final int amountPaise;

  factory PricingDeductionModel.fromJson(Map<String, dynamic> json) {
    return PricingDeductionModel(
      ruleKey: json['ruleKey'] as String? ?? '',
      label: json['label'] as String? ?? '',
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class PricingBreakdownModel {
  const PricingBreakdownModel({
    required this.basePricePaise,
    required this.totalDeductionsPaise,
    required this.recommendedFinalOfferPaise,
    this.deductions = const [],
  });

  final int basePricePaise;
  final int totalDeductionsPaise;
  final int recommendedFinalOfferPaise;
  final List<PricingDeductionModel> deductions;

  factory PricingBreakdownModel.fromJson(Map<String, dynamic> json) {
    return PricingBreakdownModel(
      basePricePaise: (json['basePricePaise'] as num?)?.toInt() ?? 0,
      totalDeductionsPaise:
          (json['totalDeductionsPaise'] as num?)?.toInt() ?? 0,
      recommendedFinalOfferPaise:
          (json['recommendedFinalOfferPaise'] as num?)?.toInt() ?? 0,
      deductions: (json['deductions'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(PricingDeductionModel.fromJson)
          .toList(growable: false),
    );
  }
}

class PriceOfferModel {
  const PriceOfferModel({
    required this.offerPublicId,
    required this.itemPublicId,
    required this.offerRound,
    required this.offerStage,
    required this.offeredAmountPaise,
    required this.validUntil,
    required this.status,
    this.remarks,
    this.pricingBreakdown,
    this.createdAt,
  });

  final String offerPublicId;
  final String itemPublicId;
  final int offerRound;
  final String offerStage;
  final int offeredAmountPaise;
  final String validUntil;
  final String status;
  final String? remarks;
  final PricingBreakdownModel? pricingBreakdown;
  final String? createdAt;

  bool get isActionable =>
      status == 'PENDING' || status == 'CLARIFICATION_REQUESTED';

  factory PriceOfferModel.fromJson(Map<String, dynamic> json) {
    final rawBreakdown = json['pricingBreakdown'];
    return PriceOfferModel(
      offerPublicId: json['offerPublicId'] as String? ?? '',
      itemPublicId: json['itemPublicId'] as String? ?? '',
      offerRound: (json['offerRound'] as num?)?.toInt() ?? 1,
      offerStage: json['offerStage'] as String? ?? 'INITIAL',
      offeredAmountPaise: (json['offeredAmountPaise'] as num?)?.toInt() ?? 0,
      validUntil: json['validUntil'] as String? ?? '',
      status: json['status'] as String? ?? 'PENDING',
      remarks: json['remarks'] as String?,
      pricingBreakdown: rawBreakdown is Map<String, dynamic>
          ? PricingBreakdownModel.fromJson(rawBreakdown)
          : null,
      createdAt: json['createdAt'] as String?,
    );
  }
}

class OfferClarificationModel {
  const OfferClarificationModel({
    required this.publicId,
    required this.offerPublicId,
    required this.itemPublicId,
    required this.question,
    this.responseText,
    required this.status,
    this.respondedAt,
    required this.createdAt,
  });

  final String publicId;
  final String offerPublicId;
  final String itemPublicId;
  final String question;
  final String? responseText;
  final String status;
  final String? respondedAt;
  final String createdAt;

  factory OfferClarificationModel.fromJson(Map<String, dynamic> json) {
    return OfferClarificationModel(
      publicId: json['publicId'] as String? ?? '',
      offerPublicId: json['offerPublicId'] as String? ?? '',
      itemPublicId: json['itemPublicId'] as String? ?? '',
      question: json['question'] as String? ?? '',
      responseText: json['responseText'] as String?,
      status: json['status'] as String? ?? 'OPEN',
      respondedAt: json['respondedAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class InspectionPhotoModel {
  const InspectionPhotoModel({
    required this.filePublicId,
    this.signedUrl,
  });

  final String filePublicId;
  final String? signedUrl;

  factory InspectionPhotoModel.fromJson(Map<String, dynamic> json) {
    return InspectionPhotoModel(
      filePublicId: json['filePublicId'] as String? ?? '',
      signedUrl: resolveBackendFileUrl(json['signedUrl'] as String?),
    );
  }
}

class InspectionModel {
  const InspectionModel({
    required this.inspectionPublicId,
    required this.itemPublicId,
    this.inspectionStage = 'FINAL_QC',
    required this.physicalGrade,
    required this.displayStatus,
    this.cameraStatus,
    this.networkStatus,
    this.batteryHealthPct,
    this.repairHistoryNotes,
    this.verifiedImei1,
    this.verifiedImei2,
    this.imeiMatched = true,
    required this.lockCheckPassed,
    this.isSuspicious = false,
    this.suspiciousReason,
    this.recommendedDeductionPaise,
    this.recommendedPricePaise,
    required this.status,
    this.notes,
    this.inspectedAt,
    this.componentResults = const {},
    this.photos = const [],
  });

  final String inspectionPublicId;
  final String itemPublicId;
  final String inspectionStage;
  final String physicalGrade;
  final String displayStatus;
  final String? cameraStatus;
  final String? networkStatus;
  final int? batteryHealthPct;
  final String? repairHistoryNotes;
  final String? verifiedImei1;
  final String? verifiedImei2;
  final bool imeiMatched;
  final bool lockCheckPassed;
  final bool isSuspicious;
  final String? suspiciousReason;
  final int? recommendedDeductionPaise;
  final int? recommendedPricePaise;
  final String status;
  final String? notes;
  final String? inspectedAt;
  final Map<String, dynamic> componentResults;
  final List<InspectionPhotoModel> photos;

  factory InspectionModel.fromJson(Map<String, dynamic> json) {
    final lock = json['lockCheckPassed'];
    final imeiMatch = json['imeiMatched'];
    final rawComp = json['componentResults'];
    return InspectionModel(
      inspectionPublicId: json['inspectionPublicId'] as String? ?? '',
      itemPublicId: json['itemPublicId'] as String? ?? '',
      inspectionStage: json['inspectionStage'] as String? ?? 'FINAL_QC',
      physicalGrade: json['physicalGrade'] as String? ?? 'B_GOOD',
      displayStatus: json['displayStatus'] as String? ?? 'WORKING',
      cameraStatus: json['cameraStatus'] as String?,
      networkStatus: json['networkStatus'] as String?,
      batteryHealthPct: (json['batteryHealthPct'] as num?)?.toInt(),
      repairHistoryNotes: json['repairHistoryNotes'] as String?,
      verifiedImei1: json['verifiedImei1'] as String?,
      verifiedImei2: json['verifiedImei2'] as String?,
      imeiMatched: imeiMatch == null ? true : (imeiMatch == true || imeiMatch == 1),
      lockCheckPassed: lock == true || lock == 1,
      isSuspicious: json['isSuspicious'] == true || json['isSuspicious'] == 1,
      suspiciousReason: json['suspiciousReason'] as String?,
      recommendedDeductionPaise:
          (json['recommendedDeductionPaise'] as num?)?.toInt(),
      recommendedPricePaise: (json['recommendedPricePaise'] as num?)?.toInt(),
      status: json['status'] as String? ?? 'PENDING',
      notes: json['notes'] as String?,
      inspectedAt: json['inspectedAt'] as String?,
      componentResults:
          rawComp is Map<String, dynamic> ? rawComp : const <String, dynamic>{},
      photos: (json['photos'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(InspectionPhotoModel.fromJson)
          .toList(growable: false),
    );
  }
}

class DeviceRejectionModel {
  const DeviceRejectionModel({
    required this.publicId,
    required this.itemPublicId,
    required this.rejectionReason,
    required this.returnRequired,
    this.returnCourierName,
    this.returnAwbNumber,
    this.returnTrackingUrl,
    required this.returnStatus,
    required this.closureStatus,
    this.evidencePhotos = const [],
    this.notifiedAt,
    this.closedAt,
    this.createdAt,
  });

  final String publicId;
  final String itemPublicId;
  final String rejectionReason;
  final bool returnRequired;
  final String? returnCourierName;
  final String? returnAwbNumber;
  final String? returnTrackingUrl;
  final String returnStatus;
  final String closureStatus;
  final List<InspectionPhotoModel> evidencePhotos;
  final String? notifiedAt;
  final String? closedAt;
  final String? createdAt;

  factory DeviceRejectionModel.fromJson(Map<String, dynamic> json) {
    return DeviceRejectionModel(
      publicId: json['publicId'] as String? ?? '',
      itemPublicId: json['itemPublicId'] as String? ?? '',
      rejectionReason: json['rejectionReason'] as String? ?? '',
      returnRequired: json['returnRequired'] == true || json['returnRequired'] == 1,
      returnCourierName: json['returnCourierName'] as String?,
      returnAwbNumber: json['returnAwbNumber'] as String?,
      returnTrackingUrl: json['returnTrackingUrl'] as String?,
      returnStatus: json['returnStatus'] as String? ?? 'RETURN_PENDING',
      closureStatus: json['closureStatus'] as String? ?? 'OPEN',
      evidencePhotos: (json['evidencePhotos'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(InspectionPhotoModel.fromJson)
          .toList(growable: false),
      notifiedAt: json['notifiedAt'] as String?,
      closedAt: json['closedAt'] as String?,
      createdAt: json['createdAt'] as String?,
    );
  }
}

class OrderDisputeModel {
  const OrderDisputeModel({
    required this.publicId,
    this.itemPublicId,
    required this.disputeType,
    required this.reason,
    required this.status,
    this.resolutionNotes,
    this.ticketPublicId,
    this.ticketNumber,
    this.resolvedAt,
    required this.createdAt,
  });

  final String publicId;
  final String? itemPublicId;
  final String disputeType;
  final String reason;
  final String status;
  final String? resolutionNotes;
  final String? ticketPublicId;
  final String? ticketNumber;
  final String? resolvedAt;
  final String createdAt;

  factory OrderDisputeModel.fromJson(Map<String, dynamic> json) {
    return OrderDisputeModel(
      publicId: json['publicId'] as String? ?? '',
      itemPublicId: json['itemPublicId'] as String?,
      disputeType: json['disputeType'] as String? ?? 'OTHER',
      reason: json['reason'] as String? ?? '',
      status: json['status'] as String? ?? 'OPEN',
      resolutionNotes: json['resolutionNotes'] as String?,
      ticketPublicId: json['ticketPublicId'] as String?,
      ticketNumber: json['ticketNumber'] as String?,
      resolvedAt: json['resolvedAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class ItemStatusHistoryModel {
  const ItemStatusHistoryModel({
    required this.itemPublicId,
    this.fromStatus,
    required this.toStatus,
    this.changeReason,
    required this.createdAt,
  });

  final String itemPublicId;
  final String? fromStatus;
  final String toStatus;
  final String? changeReason;
  final String createdAt;

  factory ItemStatusHistoryModel.fromJson(Map<String, dynamic> json) {
    return ItemStatusHistoryModel(
      itemPublicId: json['itemPublicId'] as String? ?? '',
      fromStatus: json['fromStatus'] as String?,
      toStatus: json['toStatus'] as String? ?? '',
      changeReason: json['changeReason'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class OrderTimelineModel {
  const OrderTimelineModel({
    this.fromStatus,
    required this.toStatus,
    this.changeReason,
    required this.createdAt,
  });

  final String? fromStatus;
  final String toStatus;
  final String? changeReason;
  final String createdAt;

  factory OrderTimelineModel.fromJson(Map<String, dynamic> json) {
    return OrderTimelineModel(
      fromStatus: json['fromStatus'] as String?,
      toStatus: json['toStatus'] as String? ?? '',
      changeReason: json['changeReason'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class OrderShipmentModel {
  const OrderShipmentModel({
    required this.publicId,
    required this.shipmentNumber,
    required this.shipmentMode,
    this.awbNumber,
    this.trackingUrl,
    required this.status,
    this.originLabel,
    this.originPincode,
    this.destinationLabel,
    this.destinationPincode,
    this.packageCount = 1,
    this.deviceCount = 1,
    this.courierName,
    this.courierCode,
    this.expectedDeliveryAt,
    this.actualDeliveryAt,
    this.dispatchedAt,
    this.deliveredAt,
    this.itemPublicIdsCsv,
  });

  final String publicId;
  final String shipmentNumber;
  final String shipmentMode;
  final String? awbNumber;
  final String? trackingUrl;
  final String status;
  final String? originLabel;
  final String? originPincode;
  final String? destinationLabel;
  final String? destinationPincode;
  final int packageCount;
  final int deviceCount;
  final String? courierName;
  final String? courierCode;
  final String? expectedDeliveryAt;
  final String? actualDeliveryAt;
  final String? dispatchedAt;
  final String? deliveredAt;
  final String? itemPublicIdsCsv;

  List<String> get itemPublicIds => (itemPublicIdsCsv ?? '')
      .split(',')
      .map((s) => s.trim())
      .where((s) => s.isNotEmpty)
      .toList(growable: false);

  factory OrderShipmentModel.fromJson(Map<String, dynamic> json) {
    return OrderShipmentModel(
      publicId: json['publicId'] as String? ?? '',
      shipmentNumber: json['shipmentNumber'] as String? ?? '',
      shipmentMode: json['shipmentMode'] as String? ?? 'CHECKPOINT_DROP',
      awbNumber: json['awbNumber'] as String?,
      trackingUrl: json['trackingUrl'] as String?,
      status: json['status'] as String? ?? 'AWAITING_DISPATCH',
      originLabel: json['originLabel'] as String?,
      originPincode: json['originPincode'] as String?,
      destinationLabel: json['destinationLabel'] as String?,
      destinationPincode: json['destinationPincode'] as String?,
      packageCount: (json['packageCount'] as num?)?.toInt() ?? 1,
      deviceCount: (json['deviceCount'] as num?)?.toInt() ?? 1,
      courierName: json['courierName'] as String?,
      courierCode: json['courierCode'] as String?,
      expectedDeliveryAt: json['expectedDeliveryAt'] as String?,
      actualDeliveryAt: json['actualDeliveryAt'] as String?,
      dispatchedAt: json['dispatchedAt'] as String?,
      deliveredAt: json['deliveredAt'] as String?,
      itemPublicIdsCsv: json['itemPublicIdsCsv'] as String?,
    );
  }
}

class OrderCheckpointRef {
  const OrderCheckpointRef({
    required this.publicId,
    required this.code,
    required this.name,
    this.branchCompany,
    this.contactPerson,
    this.email,
    required this.addressLine1,
    this.addressLine2,
    required this.city,
    required this.state,
    this.country = 'India',
    required this.pincode,
    required this.phone,
    required this.operatingHours,
    this.operatingDays = const [],
    this.instructions,
    this.handlingChargePaise = 0,
    this.confirmedAt,
    this.geoDistanceKm,
    this.mapUrl,
  });

  final String publicId;
  final String code;
  final String name;
  final String? branchCompany;
  final String? contactPerson;
  final String? email;
  final String addressLine1;
  final String? addressLine2;
  final String city;
  final String state;
  final String country;
  final String pincode;
  final String phone;
  final String operatingHours;
  final List<String> operatingDays;
  final String? instructions;
  final int handlingChargePaise;
  final String? confirmedAt;
  final double? geoDistanceKm;
  final String? mapUrl;

  String get fullAddress =>
      [addressLine1, if (addressLine2 != null) addressLine2!, city, state, pincode]
          .where((s) => s.trim().isNotEmpty)
          .join(', ');

  factory OrderCheckpointRef.fromJson(Map<String, dynamic> json) {
    return OrderCheckpointRef(
      publicId: json['publicId'] as String? ?? '',
      code: json['code'] as String? ?? '',
      name: json['name'] as String? ?? '',
      branchCompany: json['branchCompany'] as String?,
      contactPerson: json['contactPerson'] as String?,
      email: json['email'] as String?,
      addressLine1: json['addressLine1'] as String? ?? '',
      addressLine2: json['addressLine2'] as String?,
      city: json['city'] as String? ?? '',
      state: json['state'] as String? ?? '',
      country: json['country'] as String? ?? 'India',
      pincode: json['pincode'] as String? ?? '',
      phone: json['phone'] as String? ?? '',
      operatingHours: json['operatingHours'] as String? ?? '',
      operatingDays: (json['operatingDays'] as List<dynamic>? ?? const [])
          .map((e) => e.toString())
          .toList(growable: false),
      instructions: json['instructions'] as String?,
      handlingChargePaise: (json['handlingChargePaise'] as num?)?.toInt() ?? 0,
      confirmedAt: json['confirmedAt'] as String?,
      geoDistanceKm: (json['geoDistanceKm'] as num?)?.toDouble(),
      mapUrl: json['mapUrl'] as String?,
    );
  }
}

class OrderPickupAddressRef {
  const OrderPickupAddressRef({
    required this.publicId,
    required this.line1,
    this.line2,
    required this.city,
    required this.state,
    required this.pincode,
  });

  final String publicId;
  final String line1;
  final String? line2;
  final String city;
  final String state;
  final String pincode;

  String get singleLine =>
      [line1, if (line2 != null) line2!, city, state, pincode]
          .where((s) => s.trim().isNotEmpty)
          .join(', ');

  factory OrderPickupAddressRef.fromJson(Map<String, dynamic> json) {
    return OrderPickupAddressRef(
      publicId: json['publicId'] as String? ?? '',
      line1: json['line1'] as String? ?? '',
      line2: json['line2'] as String?,
      city: json['city'] as String? ?? '',
      state: json['state'] as String? ?? '',
      pincode: json['pincode'] as String? ?? '',
    );
  }
}

class OrderDetailModel {
  const OrderDetailModel({
    required this.publicId,
    required this.orderNumber,
    required this.orderType,
    required this.fulfillmentMode,
    required this.status,
    this.version = 1,
    required this.expectedTotalPaise,
    this.sellerExpectedTotalPaise,
    required this.finalApprovedTotalPaise,
    this.priceDisclaimer,
    this.dispatchAuthorizedAt,
    this.closedAt,
    this.cancelledAt,
    this.cancellationReason,
    this.assignedCheckpoint,
    this.pickupAddress,
    required this.items,
    required this.offers,
    this.clarifications = const [],
    required this.inspections,
    this.deviceRejections = const [],
    this.disputes = const [],
    required this.shipments,
    required this.timeline,
    this.itemStatusHistory = const [],
  });

  final String publicId;
  final String orderNumber;
  final String orderType;
  final String fulfillmentMode;
  final String status;
  final int version;
  final int expectedTotalPaise;
  final int? sellerExpectedTotalPaise;
  final int finalApprovedTotalPaise;
  final String? priceDisclaimer;
  final String? dispatchAuthorizedAt;
  final String? closedAt;
  final String? cancelledAt;
  final String? cancellationReason;
  final OrderCheckpointRef? assignedCheckpoint;
  final OrderPickupAddressRef? pickupAddress;
  final List<OrderItemModel> items;
  final List<PriceOfferModel> offers;
  final List<OfferClarificationModel> clarifications;
  final List<InspectionModel> inspections;
  final List<DeviceRejectionModel> deviceRejections;
  final List<OrderDisputeModel> disputes;
  final List<OrderShipmentModel> shipments;
  final List<OrderTimelineModel> timeline;
  final List<ItemStatusHistoryModel> itemStatusHistory;

  bool get hasPendingOffers => offers.any((o) => o.isActionable);
  bool get hasAcceptedItems => items.any(
        (i) =>
            i.itemStatus == 'SELLER_ACCEPTED' ||
            i.itemStatus == 'DISPATCH_AUTHORIZED',
      );
  Set<String> get activeShippedItemIds {
    final ids = <String>{};
    for (final s in shipments) {
      if (s.status != 'CANCELLED' && s.status != 'RETURNED') {
        ids.addAll(s.itemPublicIds);
      }
    }
    return ids;
  }

  List<OrderItemModel> get unshippedAcceptedItems {
    final shipped = activeShippedItemIds;
    return items
        .where(
          (i) =>
              (i.itemStatus == 'SELLER_ACCEPTED' ||
                  i.itemStatus == 'DISPATCH_AUTHORIZED' ||
                  i.itemStatus == 'FINAL_APPROVED_BY_SELLER') &&
              !shipped.contains(i.itemPublicId),
        )
        .toList(growable: false);
  }

  bool get canCancel =>
      !const {
        'APPROVED_FOR_PURCHASE',
        'PURCHASE_APPROVED',
        'PURCHASE_COMPLETED',
        'PAYMENT_PENDING',
        'PAID',
        'COMPLETED',
        'CLOSED',
        'CANCELLED',
      }.contains(status) &&
      items.every((i) => i.purchaseNumber == null);

  factory OrderDetailModel.fromJson(Map<String, dynamic> json) {
    return OrderDetailModel(
      publicId: json['publicId'] as String? ?? '',
      orderNumber: json['orderNumber'] as String? ?? '',
      orderType: json['orderType'] as String? ?? 'SINGLE',
      fulfillmentMode: json['fulfillmentMode'] as String? ?? 'CHECKPOINT_DROP',
      status: json['status'] as String? ?? 'SUBMITTED',
      version: (json['version'] as num?)?.toInt() ?? 1,
      expectedTotalPaise: (json['expectedTotalPaise'] as num?)?.toInt() ?? 0,
      sellerExpectedTotalPaise:
          (json['sellerExpectedTotalPaise'] as num?)?.toInt(),
      finalApprovedTotalPaise:
          (json['finalApprovedTotalPaise'] as num?)?.toInt() ?? 0,
      priceDisclaimer: json['priceDisclaimer'] as String?,
      dispatchAuthorizedAt: json['dispatchAuthorizedAt'] as String?,
      closedAt: json['closedAt'] as String?,
      cancelledAt: json['cancelledAt'] as String?,
      cancellationReason: json['cancellationReason'] as String?,
      assignedCheckpoint: json['assignedCheckpoint'] is Map<String, dynamic>
          ? OrderCheckpointRef.fromJson(
              json['assignedCheckpoint'] as Map<String, dynamic>,
            )
          : null,
      pickupAddress: json['pickupAddress'] is Map<String, dynamic>
          ? OrderPickupAddressRef.fromJson(
              json['pickupAddress'] as Map<String, dynamic>,
            )
          : null,
      items: (json['items'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(OrderItemModel.fromJson)
          .toList(growable: false),
      offers: (json['offers'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(PriceOfferModel.fromJson)
          .toList(growable: false),
      clarifications: (json['clarifications'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(OfferClarificationModel.fromJson)
          .toList(growable: false),
      inspections: (json['inspections'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(InspectionModel.fromJson)
          .toList(growable: false),
      deviceRejections: (json['deviceRejections'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(DeviceRejectionModel.fromJson)
          .toList(growable: false),
      disputes: (json['disputes'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(OrderDisputeModel.fromJson)
          .toList(growable: false),
      shipments: (json['shipments'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(OrderShipmentModel.fromJson)
          .toList(growable: false),
      timeline: (json['timeline'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(OrderTimelineModel.fromJson)
          .toList(growable: false),
      itemStatusHistory: (json['itemStatusHistory'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ItemStatusHistoryModel.fromJson)
          .toList(growable: false),
    );
  }
}
