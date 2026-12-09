import '../../sell_orders/data/order_models.dart';

class DashboardSellerSummary {
  const DashboardSellerSummary({
    required this.publicId,
    required this.fullName,
    this.displayName,
    required this.sellerCategory,
    required this.kycStatus,
    required this.onboardingStatus,
    required this.mobileNumber,
    required this.accountStatus,
    required this.kycProgressStage,
    required this.kycStageLabel,
    this.kycActionInstructions,
  });

  final String publicId;
  final String fullName;
  final String? displayName;
  final String sellerCategory;
  final String kycStatus;
  final String onboardingStatus;
  final String mobileNumber;
  final String accountStatus;
  final String kycProgressStage;
  final String kycStageLabel;
  final String? kycActionInstructions;

  factory DashboardSellerSummary.fromJson(Map<String, dynamic> json) {
    return DashboardSellerSummary(
      publicId: json['publicId'] as String? ?? '',
      fullName: json['fullName'] as String? ?? '',
      displayName: json['displayName'] as String?,
      sellerCategory: json['sellerCategory'] as String? ?? 'INDIVIDUAL',
      kycStatus: json['kycStatus'] as String? ?? 'NOT_STARTED',
      onboardingStatus: json['onboardingStatus'] as String? ?? 'DRAFT',
      mobileNumber: json['mobileNumber'] as String? ?? '',
      accountStatus: json['accountStatus'] as String? ?? 'ACTIVE',
      kycProgressStage: json['kycProgressStage'] as String? ?? 'NOT_STARTED',
      kycStageLabel: json['kycStageLabel'] as String? ?? 'Not Started',
      kycActionInstructions: json['kycActionInstructions'] as String?,
    );
  }
}

class DashboardStatsModel {
  const DashboardStatsModel({
    required this.totalPhonesSubmitted,
    required this.ordersInProgress,
    required this.completedPurchases,
    required this.totalEarnedPaise,
    required this.pendingPaymentsCount,
    required this.pendingPaymentsTotalPaise,
    required this.pendingOffersCount,
    required this.pendingSignaturesCount,
    required this.unreadNotificationsCount,
    required this.openSupportTicketsCount,
  });

  final int totalPhonesSubmitted;
  final int ordersInProgress;
  final int completedPurchases;
  final int totalEarnedPaise;
  final int pendingPaymentsCount;
  final int pendingPaymentsTotalPaise;
  final int pendingOffersCount;
  final int pendingSignaturesCount;
  final int unreadNotificationsCount;
  final int openSupportTicketsCount;

  factory DashboardStatsModel.fromJson(Map<String, dynamic> json) {
    return DashboardStatsModel(
      totalPhonesSubmitted:
          (json['totalPhonesSubmitted'] as num?)?.toInt() ?? 0,
      ordersInProgress: (json['ordersInProgress'] as num?)?.toInt() ?? 0,
      completedPurchases: (json['completedPurchases'] as num?)?.toInt() ?? 0,
      totalEarnedPaise: (json['totalEarnedPaise'] as num?)?.toInt() ?? 0,
      pendingPaymentsCount:
          (json['pendingPaymentsCount'] as num?)?.toInt() ?? 0,
      pendingPaymentsTotalPaise:
          (json['pendingPaymentsTotalPaise'] as num?)?.toInt() ?? 0,
      pendingOffersCount: (json['pendingOffersCount'] as num?)?.toInt() ?? 0,
      pendingSignaturesCount:
          (json['pendingSignaturesCount'] as num?)?.toInt() ?? 0,
      unreadNotificationsCount:
          (json['unreadNotificationsCount'] as num?)?.toInt() ?? 0,
      openSupportTicketsCount:
          (json['openSupportTicketsCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class SellerDashboardModel {
  const SellerDashboardModel({
    required this.seller,
    required this.stats,
    required this.recentOrders,
  });

  final DashboardSellerSummary seller;
  final DashboardStatsModel stats;
  final List<OrderSummaryModel> recentOrders;

  factory SellerDashboardModel.fromJson(Map<String, dynamic> json) {
    final sellerJson =
        (json['seller'] as Map<String, dynamic>?) ?? const <String, dynamic>{};
    final statsJson =
        (json['stats'] as Map<String, dynamic>?) ?? const <String, dynamic>{};
    final ordersRaw = (json['recentOrders'] as List<dynamic>?) ?? const [];

    return SellerDashboardModel(
      seller: DashboardSellerSummary.fromJson(sellerJson),
      stats: DashboardStatsModel.fromJson(statsJson),
      recentOrders: ordersRaw
          .whereType<Map<String, dynamic>>()
          .map(OrderSummaryModel.fromJson)
          .toList(growable: false),
    );
  }
}
