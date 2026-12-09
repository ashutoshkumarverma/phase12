class SellerDocumentModel {
  const SellerDocumentModel({
    required this.publicId,
    required this.documentNumber,
    required this.documentType,
    required this.status,
    required this.templateTitle,
    required this.contentHash,
    this.orderPublicId,
    this.orderNumber,
    required this.generatedAt,
    required this.requiresSellerSignature,
  });

  final String publicId;
  final String documentNumber;
  final String documentType;
  final String status;
  final String templateTitle;
  final String contentHash;
  final String? orderPublicId;
  final String? orderNumber;
  final String generatedAt;
  final bool requiresSellerSignature;

  bool get needsSellerSignature =>
      status == 'PENDING_SIGNATURE' && requiresSellerSignature;

  factory SellerDocumentModel.fromJson(Map<String, dynamic> json) {
    final status = json['status'] as String? ?? 'GENERATED';
    final rawReq = json['requiresSellerSignature'];
    final requiresSig = rawReq == null
        ? status == 'PENDING_SIGNATURE'
        : (rawReq == true || rawReq == 1);

    return SellerDocumentModel(
      publicId: json['publicId'] as String? ?? '',
      documentNumber: json['documentNumber'] as String? ?? '',
      documentType: json['documentType'] as String? ?? 'DOCUMENT',
      status: status,
      templateTitle: json['templateTitle'] as String? ?? 'Document',
      contentHash: json['contentHash'] as String? ?? '',
      orderPublicId: json['orderPublicId'] as String?,
      orderNumber: json['orderNumber'] as String?,
      generatedAt: json['generatedAt'] as String? ?? '',
      requiresSellerSignature: requiresSig,
    );
  }
}

class DocumentContentModel {
  const DocumentContentModel({
    required this.templateTitle,
    required this.documentNumber,
    required this.contentHash,
    required this.renderedBody,
  });

  final String templateTitle;
  final String documentNumber;
  final String contentHash;
  final String renderedBody;

  factory DocumentContentModel.fromJson(Map<String, dynamic> json) {
    return DocumentContentModel(
      templateTitle: json['templateTitle'] as String? ?? 'Document',
      documentNumber: json['documentNumber'] as String? ?? '',
      contentHash: json['contentHash'] as String? ?? '',
      renderedBody: json['renderedBody'] as String? ?? '',
    );
  }
}
