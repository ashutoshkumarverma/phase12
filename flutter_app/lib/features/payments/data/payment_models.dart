class PaymentSummaryModel {
  const PaymentSummaryModel({
    required this.completedTotalPaise,
    required this.pendingTotalPaise,
    required this.failedCount,
    required this.totalCount,
  });

  final int completedTotalPaise;
  final int pendingTotalPaise;
  final int failedCount;
  final int totalCount;

  factory PaymentSummaryModel.fromJson(Map<String, dynamic> json) {
    return PaymentSummaryModel(
      completedTotalPaise:
          (json['completedTotalPaise'] as num?)?.toInt() ?? 0,
      pendingTotalPaise: (json['pendingTotalPaise'] as num?)?.toInt() ?? 0,
      failedCount: (json['failedCount'] as num?)?.toInt() ?? 0,
      totalCount: (json['totalCount'] as num?)?.toInt() ?? 0,
    );
  }
}

class SellerPaymentModel {
  const SellerPaymentModel({
    required this.publicId,
    required this.paymentReference,
    required this.paymentMode,
    required this.amountPaise,
    required this.status,
    this.failureReason,
    this.paidAt,
    required this.createdAt,
    this.purchasePublicId,
    this.purchaseNumber,
    this.orderPublicId,
    this.orderNumber,
    this.bankName,
    this.bankAccountMasked,
    this.ifscCode,
    this.utrNumber,
    this.providerName,
  });

  final String publicId;
  final String paymentReference;
  final String paymentMode;
  final int amountPaise;
  final String status;
  final String? failureReason;
  final String? paidAt;
  final String createdAt;
  final String? purchasePublicId;
  final String? purchaseNumber;
  final String? orderPublicId;
  final String? orderNumber;
  final String? bankName;
  final String? bankAccountMasked;
  final String? ifscCode;
  final String? utrNumber;
  final String? providerName;

  factory SellerPaymentModel.fromJson(Map<String, dynamic> json) {
    return SellerPaymentModel(
      publicId: json['publicId'] as String? ?? '',
      paymentReference: json['paymentReference'] as String? ?? '',
      paymentMode: json['paymentMode'] as String? ?? 'IMPS',
      amountPaise: (json['amountPaise'] as num?)?.toInt() ?? 0,
      status: json['status'] as String? ?? 'PENDING',
      failureReason: json['failureReason'] as String?,
      paidAt: json['paidAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
      purchasePublicId: json['purchasePublicId'] as String?,
      purchaseNumber: json['purchaseNumber'] as String?,
      orderPublicId: json['orderPublicId'] as String?,
      orderNumber: json['orderNumber'] as String?,
      bankName: json['bankName'] as String?,
      bankAccountMasked: json['bankAccountMasked'] as String?,
      ifscCode: json['ifscCode'] as String?,
      utrNumber: json['utrNumber'] as String?,
      providerName: json['providerName'] as String?,
    );
  }
}

class SellerPaymentsResponse {
  const SellerPaymentsResponse({
    required this.items,
    required this.total,
    required this.summary,
  });

  final List<SellerPaymentModel> items;
  final int total;
  final PaymentSummaryModel summary;
}
