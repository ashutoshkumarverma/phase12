class LoyaltyProgressModel {
  const LoyaltyProgressModel({
    required this.completedOrders,
    required this.acceptedDevices,
    required this.totalProcurementPaise,
  });

  final int completedOrders;
  final int acceptedDevices;
  final int totalProcurementPaise;

  factory LoyaltyProgressModel.fromJson(Map<String, dynamic> json) {
    return LoyaltyProgressModel(
      completedOrders: (json['completedOrders'] as num?)?.toInt() ?? 0,
      acceptedDevices: (json['acceptedDevices'] as num?)?.toInt() ?? 0,
      totalProcurementPaise:
          (json['totalProcurementPaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class LoyaltyTotalsModel {
  const LoyaltyTotalsModel({
    required this.earnedPendingPaise,
    required this.approvedPaise,
    required this.creditedPaise,
    required this.totalPoints,
  });

  final int earnedPendingPaise;
  final int approvedPaise;
  final int creditedPaise;
  final int totalPoints;

  factory LoyaltyTotalsModel.fromJson(Map<String, dynamic> json) {
    return LoyaltyTotalsModel(
      earnedPendingPaise: (json['earnedPendingPaise'] as num?)?.toInt() ?? 0,
      approvedPaise: (json['approvedPaise'] as num?)?.toInt() ?? 0,
      creditedPaise: (json['creditedPaise'] as num?)?.toInt() ?? 0,
      totalPoints: (json['totalPoints'] as num?)?.toInt() ?? 0,
    );
  }
}

class LoyaltyRewardModel {
  const LoyaltyRewardModel({
    required this.publicId,
    required this.rewardSource,
    this.milestoneKey,
    required this.amountPaise,
    required this.points,
    required this.status,
    this.notes,
    this.campaignTitle,
    this.orderNumber,
    this.creditedAt,
    required this.createdAt,
  });

  final String publicId;
  final String rewardSource;
  final String? milestoneKey;
  final int amountPaise;
  final int points;
  final String status;
  final String? notes;
  final String? campaignTitle;
  final String? orderNumber;
  final String? creditedAt;
  final String createdAt;

  factory LoyaltyRewardModel.fromJson(Map<String, dynamic> json) {
    return LoyaltyRewardModel(
      publicId: json['publicId'] as String? ?? '',
      rewardSource: json['rewardSource'] as String? ?? '',
      milestoneKey: json['milestoneKey'] as String?,
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
      points: (json['points'] as num?)?.toInt() ?? 0,
      status: json['status'] as String? ?? 'EARNED',
      notes: json['notes'] as String?,
      campaignTitle: json['campaignTitle'] as String?,
      orderNumber: json['orderNumber'] as String?,
      creditedAt: json['creditedAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class SellerReferralRecordModel {
  const SellerReferralRecordModel({
    required this.publicId,
    required this.referralCodeUsed,
    required this.status,
    this.fraudReason,
    required this.referrerRewardPaise,
    this.rewardedAt,
    required this.createdAt,
    required this.refereeSellerPublicId,
    required this.refereeName,
  });

  final String publicId;
  final String referralCodeUsed;
  final String status;
  final String? fraudReason;
  final int referrerRewardPaise;
  final String? rewardedAt;
  final String createdAt;
  final String refereeSellerPublicId;
  final String refereeName;

  factory SellerReferralRecordModel.fromJson(Map<String, dynamic> json) {
    return SellerReferralRecordModel(
      publicId: json['publicId'] as String? ?? '',
      referralCodeUsed: json['referralCodeUsed'] as String? ?? '',
      status: json['status'] as String? ?? 'REGISTERED',
      fraudReason: json['fraudReason'] as String?,
      referrerRewardPaise:
          (json['referrerRewardPaise'] as num?)?.toInt() ?? 0,
      rewardedAt: json['rewardedAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      refereeSellerPublicId: json['refereeSellerPublicId'] as String? ?? '',
      refereeName: json['refereeName'] as String? ?? 'Seller',
    );
  }
}

class LoyaltyCampaignModel {
  const LoyaltyCampaignModel({
    required this.publicId,
    required this.code,
    required this.title,
    this.description,
    required this.campaignType,
    required this.sellerCategoryScope,
    required this.minCompletedOrders,
    required this.minDevicesSold,
    required this.minOrderValuePaise,
    required this.rewardType,
    required this.rewardValue,
    this.maxRewardPaise,
    required this.referrerRewardPaise,
    required this.refereeRewardPaise,
    this.startsAt,
    this.endsAt,
  });

  final String publicId;
  final String code;
  final String title;
  final String? description;
  final String campaignType;
  final String sellerCategoryScope;
  final int minCompletedOrders;
  final int minDevicesSold;
  final int minOrderValuePaise;
  final String rewardType;
  final int rewardValue;
  final int? maxRewardPaise;
  final int referrerRewardPaise;
  final int refereeRewardPaise;
  final String? startsAt;
  final String? endsAt;

  factory LoyaltyCampaignModel.fromJson(Map<String, dynamic> json) {
    return LoyaltyCampaignModel(
      publicId: json['publicId'] as String? ?? '',
      code: json['code'] as String? ?? '',
      title: json['title'] as String? ?? '',
      description: json['description'] as String?,
      campaignType: json['campaignType'] as String? ?? 'MILESTONE',
      sellerCategoryScope: json['sellerCategoryScope'] as String? ?? 'ALL',
      minCompletedOrders: (json['minCompletedOrders'] as num?)?.toInt() ?? 1,
      minDevicesSold: (json['minDevicesSold'] as num?)?.toInt() ?? 0,
      minOrderValuePaise: (json['minOrderValuePaise'] as num?)?.toInt() ?? 0,
      rewardType: json['rewardType'] as String? ?? 'FLAT_BONUS_PAISE',
      rewardValue: (json['rewardValue'] as num?)?.toInt() ?? 0,
      maxRewardPaise: (json['maxRewardPaise'] as num?)?.toInt(),
      referrerRewardPaise:
          (json['referrerRewardPaise'] as num?)?.toInt() ?? 0,
      refereeRewardPaise: (json['refereeRewardPaise'] as num?)?.toInt() ?? 0,
      startsAt: json['startsAt'] as String?,
      endsAt: json['endsAt'] as String?,
    );
  }
}

class SellerLoyaltySummaryModel {
  const SellerLoyaltySummaryModel({
    required this.sellerPublicId,
    required this.referralCode,
    required this.progress,
    required this.totals,
    required this.rewards,
    required this.referralsMade,
    required this.activeCampaigns,
  });

  final String sellerPublicId;
  final String referralCode;
  final LoyaltyProgressModel progress;
  final LoyaltyTotalsModel totals;
  final List<LoyaltyRewardModel> rewards;
  final List<SellerReferralRecordModel> referralsMade;
  final List<LoyaltyCampaignModel> activeCampaigns;

  factory SellerLoyaltySummaryModel.fromJson(Map<String, dynamic> json) {
    final rewardsRaw = (json['rewards'] as List<dynamic>?) ?? const [];
    final referralsRaw =
        (json['referralsMade'] as List<dynamic>?) ?? const [];
    final campaignsRaw =
        (json['activeCampaigns'] as List<dynamic>?) ?? const [];
    return SellerLoyaltySummaryModel(
      sellerPublicId: json['sellerPublicId'] as String? ?? '',
      referralCode: json['referralCode'] as String? ?? '',
      progress: LoyaltyProgressModel.fromJson(
        (json['progress'] as Map<String, dynamic>?) ?? const {},
      ),
      totals: LoyaltyTotalsModel.fromJson(
        (json['totals'] as Map<String, dynamic>?) ?? const {},
      ),
      rewards: rewardsRaw
          .whereType<Map<String, dynamic>>()
          .map(LoyaltyRewardModel.fromJson)
          .toList(growable: false),
      referralsMade: referralsRaw
          .whereType<Map<String, dynamic>>()
          .map(SellerReferralRecordModel.fromJson)
          .toList(growable: false),
      activeCampaigns: campaignsRaw
          .whereType<Map<String, dynamic>>()
          .map(LoyaltyCampaignModel.fromJson)
          .toList(growable: false),
    );
  }
}
