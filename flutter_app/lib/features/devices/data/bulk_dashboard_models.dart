class BulkDashboardMetricsModel {
  const BulkDashboardMetricsModel({
    required this.totalOrders,
    required this.bulkOrders,
    required this.repeatOrders,
    required this.totalSubmittedDevices,
    required this.totalQuotedPaise,
    required this.totalApprovedPaise,
  });

  final int totalOrders;
  final int bulkOrders;
  final int repeatOrders;
  final int totalSubmittedDevices;
  final int totalQuotedPaise;
  final int totalApprovedPaise;

  factory BulkDashboardMetricsModel.fromJson(Map<String, dynamic> json) {
    return BulkDashboardMetricsModel(
      totalOrders: (json['totalOrders'] as num?)?.toInt() ?? 0,
      bulkOrders: (json['bulkOrders'] as num?)?.toInt() ?? 0,
      repeatOrders: (json['repeatOrders'] as num?)?.toInt() ?? 0,
      totalSubmittedDevices:
          (json['totalSubmittedDevices'] as num?)?.toInt() ?? 0,
      totalQuotedPaise: (json['totalQuotedPaise'] as num?)?.toInt() ?? 0,
      totalApprovedPaise: (json['totalApprovedPaise'] as num?)?.toInt() ?? 0,
    );
  }
}

class BulkDeviceBreakdownModel {
  const BulkDeviceBreakdownModel({
    required this.totalItems,
    required this.acceptedItems,
    required this.rejectedItems,
    required this.pendingOfferReviewItems,
  });

  final int totalItems;
  final int acceptedItems;
  final int rejectedItems;
  final int pendingOfferReviewItems;

  factory BulkDeviceBreakdownModel.fromJson(Map<String, dynamic> json) {
    return BulkDeviceBreakdownModel(
      totalItems: (json['totalItems'] as num?)?.toInt() ?? 0,
      acceptedItems: (json['acceptedItems'] as num?)?.toInt() ?? 0,
      rejectedItems: (json['rejectedItems'] as num?)?.toInt() ?? 0,
      pendingOfferReviewItems:
          (json['pendingOfferReviewItems'] as num?)?.toInt() ?? 0,
    );
  }
}

class BulkPendingOfferModel {
  const BulkPendingOfferModel({
    required this.offerPublicId,
    required this.offerStage,
    required this.offeredAmountPaise,
    required this.validUntil,
    required this.orderPublicId,
    required this.orderNumber,
    required this.itemPublicId,
    required this.brandName,
    required this.modelName,
    required this.imei1,
  });

  final String offerPublicId;
  final String offerStage;
  final int offeredAmountPaise;
  final String validUntil;
  final String orderPublicId;
  final String orderNumber;
  final String itemPublicId;
  final String brandName;
  final String modelName;
  final String imei1;

  factory BulkPendingOfferModel.fromJson(Map<String, dynamic> json) {
    return BulkPendingOfferModel(
      offerPublicId: json['offerPublicId'] as String? ?? '',
      offerStage: json['offerStage'] as String? ?? 'INITIAL',
      offeredAmountPaise:
          (json['offeredAmountPaise'] as num?)?.toInt() ?? 0,
      validUntil: json['validUntil'] as String? ?? '',
      orderPublicId: json['orderPublicId'] as String? ?? '',
      orderNumber: json['orderNumber'] as String? ?? '',
      itemPublicId: json['itemPublicId'] as String? ?? '',
      brandName: json['brandName'] as String? ?? '',
      modelName: json['modelName'] as String? ?? '',
      imei1: json['imei1'] as String? ?? '',
    );
  }
}

class BulkBatchRecordModel {
  const BulkBatchRecordModel({
    required this.publicId,
    required this.filename,
    required this.status,
    required this.totalRows,
    required this.validRows,
    required this.errorRows,
    required this.createdAt,
  });

  final String publicId;
  final String filename;
  final String status;
  final int totalRows;
  final int validRows;
  final int errorRows;
  final String createdAt;

  factory BulkBatchRecordModel.fromJson(Map<String, dynamic> json) {
    return BulkBatchRecordModel(
      publicId: json['publicId'] as String? ?? '',
      filename: json['filename'] as String? ?? '',
      status: json['status'] as String? ?? 'PARSED',
      totalRows: (json['totalRows'] as num?)?.toInt() ?? 0,
      validRows: (json['validRows'] as num?)?.toInt() ?? 0,
      errorRows: (json['errorRows'] as num?)?.toInt() ?? 0,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class BulkRecentOrderModel {
  const BulkRecentOrderModel({
    required this.publicId,
    required this.orderNumber,
    required this.submissionType,
    required this.fulfillmentMode,
    required this.isRepeatOrder,
    required this.status,
    required this.totalDevices,
    required this.totalInitialQuotePaise,
    required this.finalApprovedTotalPaise,
    required this.createdAt,
  });

  final String publicId;
  final String orderNumber;
  final String submissionType;
  final String fulfillmentMode;
  final bool isRepeatOrder;
  final String status;
  final int totalDevices;
  final int totalInitialQuotePaise;
  final int finalApprovedTotalPaise;
  final String createdAt;

  factory BulkRecentOrderModel.fromJson(Map<String, dynamic> json) {
    final rawRepeat = json['isRepeatOrder'];
    return BulkRecentOrderModel(
      publicId: json['publicId'] as String? ?? '',
      orderNumber: json['orderNumber'] as String? ?? '',
      submissionType: json['submissionType'] as String? ?? 'BULK',
      fulfillmentMode: json['fulfillmentMode'] as String? ?? 'CHECKPOINT_DROP',
      isRepeatOrder: rawRepeat == true || rawRepeat == 1,
      status: json['status'] as String? ?? 'SUBMITTED',
      totalDevices: (json['totalDevices'] as num?)?.toInt() ?? 0,
      totalInitialQuotePaise:
          (json['totalInitialQuotePaise'] as num?)?.toInt() ?? 0,
      finalApprovedTotalPaise:
          (json['finalApprovedTotalPaise'] as num?)?.toInt() ?? 0,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class SellerBulkDashboardModel {
  const SellerBulkDashboardModel({
    required this.metrics,
    required this.deviceBreakdown,
    required this.pendingOffers,
    required this.recentBulkBatches,
    required this.recentOrders,
  });

  final BulkDashboardMetricsModel metrics;
  final BulkDeviceBreakdownModel deviceBreakdown;
  final List<BulkPendingOfferModel> pendingOffers;
  final List<BulkBatchRecordModel> recentBulkBatches;
  final List<BulkRecentOrderModel> recentOrders;

  factory SellerBulkDashboardModel.fromJson(Map<String, dynamic> json) {
    final offersRaw = (json['pendingOffers'] as List<dynamic>?) ?? const [];
    final batchesRaw =
        (json['recentBulkBatches'] as List<dynamic>?) ?? const [];
    final ordersRaw = (json['recentOrders'] as List<dynamic>?) ?? const [];

    return SellerBulkDashboardModel(
      metrics: BulkDashboardMetricsModel.fromJson(
        (json['metrics'] as Map<String, dynamic>?) ?? const {},
      ),
      deviceBreakdown: BulkDeviceBreakdownModel.fromJson(
        (json['deviceBreakdown'] as Map<String, dynamic>?) ?? const {},
      ),
      pendingOffers: offersRaw
          .whereType<Map<String, dynamic>>()
          .map(BulkPendingOfferModel.fromJson)
          .toList(growable: false),
      recentBulkBatches: batchesRaw
          .whereType<Map<String, dynamic>>()
          .map(BulkBatchRecordModel.fromJson)
          .toList(growable: false),
      recentOrders: ordersRaw
          .whereType<Map<String, dynamic>>()
          .map(BulkRecentOrderModel.fromJson)
          .toList(growable: false),
    );
  }
}
