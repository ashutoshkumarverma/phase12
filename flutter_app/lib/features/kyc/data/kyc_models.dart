bool _parseBoolFlag(dynamic value) => value == true || value == 1;

class KycProgressStepModel {
  const KycProgressStepModel({
    required this.key,
    required this.label,
    required this.completed,
    required this.active,
  });

  final String key;
  final String label;
  final bool completed;
  final bool active;

  factory KycProgressStepModel.fromJson(Map<String, dynamic> json) {
    return KycProgressStepModel(
      key: json['key'] as String? ?? '',
      label: json['label'] as String? ?? '',
      completed: _parseBoolFlag(json['completed']),
      active: _parseBoolFlag(json['active']),
    );
  }
}

class KycProgressTrackerModel {
  const KycProgressTrackerModel({
    required this.currentStage,
    required this.stageLabel,
    required this.actionInstructions,
    required this.manualFallbackEligible,
    required this.dobRequired,
    required this.declarationsAccepted,
    required this.steps,
    required this.missingRequirements,
  });

  final String currentStage;
  final String stageLabel;
  final String actionInstructions;
  final bool manualFallbackEligible;
  final bool dobRequired;
  final bool declarationsAccepted;
  final List<KycProgressStepModel> steps;
  final List<String> missingRequirements;

  factory KycProgressTrackerModel.fromJson(Map<String, dynamic> json) {
    final stepsRaw = (json['steps'] as List<dynamic>?) ?? const [];
    final missingRaw =
        (json['missingRequirements'] as List<dynamic>?) ?? const [];
    return KycProgressTrackerModel(
      currentStage: json['currentStage'] as String? ?? 'NOT_STARTED',
      stageLabel: json['stageLabel'] as String? ?? 'Not Started',
      actionInstructions: json['actionInstructions'] as String? ?? '',
      manualFallbackEligible: _parseBoolFlag(json['manualFallbackEligible']),
      dobRequired: _parseBoolFlag(json['dobRequired']),
      declarationsAccepted: _parseBoolFlag(json['declarationsAccepted']),
      steps: stepsRaw
          .whereType<Map<String, dynamic>>()
          .map(KycProgressStepModel.fromJson)
          .toList(growable: false),
      missingRequirements: missingRaw.map((e) => e.toString()).toList(),
    );
  }
}

class KycSubmissionSummaryModel {
  const KycSubmissionSummaryModel({
    required this.publicId,
    required this.kycMethod,
    required this.verificationReference,
    this.aadhaarLast4Masked,
    this.panNumberMasked,
    this.gstinVerified,
    required this.status,
    this.providerName,
    this.providerStatus,
    this.providerFailureReason,
    required this.manualFallbackUsed,
    this.rejectionReason,
    this.additionalInfoMessage,
  });

  final String publicId;
  final String kycMethod;
  final String verificationReference;
  final String? aadhaarLast4Masked;
  final String? panNumberMasked;
  final String? gstinVerified;
  final String status;
  final String? providerName;
  final String? providerStatus;
  final String? providerFailureReason;
  final bool manualFallbackUsed;
  final String? rejectionReason;
  final String? additionalInfoMessage;

  factory KycSubmissionSummaryModel.fromJson(Map<String, dynamic> json) {
    return KycSubmissionSummaryModel(
      publicId: json['publicId'] as String? ?? '',
      kycMethod: json['kycMethod'] as String? ?? 'MANUAL_DOCUMENT_REVIEW',
      verificationReference: json['verificationReference'] as String? ?? '',
      aadhaarLast4Masked: json['aadhaarLast4Masked'] as String?,
      panNumberMasked: json['panNumberMasked'] as String?,
      gstinVerified: json['gstinVerified'] as String?,
      status: json['status'] as String? ?? 'NOT_STARTED',
      providerName: json['providerName'] as String?,
      providerStatus: json['providerStatus'] as String?,
      providerFailureReason: json['providerFailureReason'] as String?,
      manualFallbackUsed: _parseBoolFlag(json['manualFallbackUsed']),
      rejectionReason: json['rejectionReason'] as String?,
      additionalInfoMessage: json['additionalInfoMessage'] as String?,
    );
  }
}

class KycUploadedDocModel {
  const KycUploadedDocModel({
    required this.publicId,
    required this.documentType,
    required this.verificationStatus,
    this.remarks,
    required this.originalFilename,
    required this.filePublicId,
    this.mimeType,
  });

  final String publicId;
  final String documentType;
  final String verificationStatus;
  final String? remarks;
  final String originalFilename;
  final String filePublicId;
  final String? mimeType;

  factory KycUploadedDocModel.fromJson(Map<String, dynamic> json) {
    return KycUploadedDocModel(
      publicId: json['publicId'] as String? ?? '',
      documentType: json['documentType'] as String? ?? '',
      verificationStatus: json['verificationStatus'] as String? ?? 'PENDING',
      remarks: json['remarks'] as String?,
      originalFilename: json['originalFilename'] as String? ?? '',
      filePublicId: json['filePublicId'] as String? ?? '',
      mimeType: json['mimeType'] as String?,
    );
  }
}

class KycHistoryEntryModel {
  const KycHistoryEntryModel({
    required this.publicId,
    required this.action,
    this.previousStatus,
    required this.newStatus,
    this.remarks,
    required this.createdAt,
  });

  final String publicId;
  final String action;
  final String? previousStatus;
  final String newStatus;
  final String? remarks;
  final String createdAt;

  factory KycHistoryEntryModel.fromJson(Map<String, dynamic> json) {
    return KycHistoryEntryModel(
      publicId: json['publicId'] as String? ?? '',
      action: json['action'] as String? ?? '',
      previousStatus: json['previousStatus'] as String?,
      newStatus: json['newStatus'] as String? ?? '',
      remarks: json['remarks'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class SellerKycDetailsModel {
  const SellerKycDetailsModel({
    required this.kycStatus,
    required this.onboardingStatus,
    required this.sellerCategory,
    this.panMasked,
    this.dateOfBirth,
    required this.declarationsAccepted,
    required this.gstApplicable,
    this.gstinOnProfile,
    required this.kycProgressStage,
    this.progressTracker,
    this.latestSubmission,
    required this.documents,
    required this.history,
  });

  final String kycStatus;
  final String onboardingStatus;
  final String sellerCategory;
  final String? panMasked;
  final String? dateOfBirth;
  final bool declarationsAccepted;
  final bool gstApplicable;
  final String? gstinOnProfile;
  final String kycProgressStage;
  final KycProgressTrackerModel? progressTracker;
  final KycSubmissionSummaryModel? latestSubmission;
  final List<KycUploadedDocModel> documents;
  final List<KycHistoryEntryModel> history;

  factory SellerKycDetailsModel.fromJson(Map<String, dynamic> json) {
    final trackerJson = json['progressTracker'] as Map<String, dynamic>?;
    final latestJson = json['latestSubmission'] as Map<String, dynamic>?;
    final docsRaw = (json['documents'] as List<dynamic>?) ?? const [];
    final historyRaw = (json['history'] as List<dynamic>?) ?? const [];

    return SellerKycDetailsModel(
      kycStatus: json['kycStatus'] as String? ?? 'NOT_STARTED',
      onboardingStatus: json['onboardingStatus'] as String? ?? 'DRAFT',
      sellerCategory: json['sellerCategory'] as String? ?? 'INDIVIDUAL',
      panMasked: json['panMasked'] as String?,
      dateOfBirth: json['dateOfBirth'] as String?,
      declarationsAccepted: _parseBoolFlag(json['declarationsAccepted']),
      gstApplicable: _parseBoolFlag(json['gstApplicable']),
      gstinOnProfile: json['gstinOnProfile'] as String?,
      kycProgressStage: json['kycProgressStage'] as String? ?? 'NOT_STARTED',
      progressTracker: trackerJson != null
          ? KycProgressTrackerModel.fromJson(trackerJson)
          : null,
      latestSubmission: latestJson != null
          ? KycSubmissionSummaryModel.fromJson(latestJson)
          : null,
      documents: docsRaw
          .whereType<Map<String, dynamic>>()
          .map(KycUploadedDocModel.fromJson)
          .toList(growable: false),
      history: historyRaw
          .whereType<Map<String, dynamic>>()
          .map(KycHistoryEntryModel.fromJson)
          .toList(growable: false),
    );
  }
}

class KycInitiateResultModel {
  const KycInitiateResultModel({
    required this.kycPublicId,
    required this.kycMethod,
    required this.verificationReference,
    required this.providerName,
    required this.providerStatus,
    required this.providerSuccess,
    this.failureCode,
    this.failureReason,
    required this.manualFallbackUsed,
    required this.manualFallbackEligible,
    required this.status,
    required this.kycProgressStage,
  });

  final String kycPublicId;
  final String kycMethod;
  final String verificationReference;
  final String providerName;
  final String providerStatus;
  final bool providerSuccess;
  final String? failureCode;
  final String? failureReason;
  final bool manualFallbackUsed;
  final bool manualFallbackEligible;
  final String status;
  final String kycProgressStage;

  factory KycInitiateResultModel.fromJson(Map<String, dynamic> json) {
    return KycInitiateResultModel(
      kycPublicId: json['kycPublicId'] as String? ?? '',
      kycMethod: json['kycMethod'] as String? ?? '',
      verificationReference: json['verificationReference'] as String? ?? '',
      providerName: json['providerName'] as String? ?? '',
      providerStatus: json['providerStatus'] as String? ?? '',
      providerSuccess: _parseBoolFlag(json['providerSuccess']),
      failureCode: json['failureCode'] as String?,
      failureReason: json['failureReason'] as String?,
      manualFallbackUsed: _parseBoolFlag(json['manualFallbackUsed']),
      manualFallbackEligible: _parseBoolFlag(json['manualFallbackEligible']),
      status: json['status'] as String? ?? '',
      kycProgressStage: json['kycProgressStage'] as String? ?? '',
    );
  }
}
