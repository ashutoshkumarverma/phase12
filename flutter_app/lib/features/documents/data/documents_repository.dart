import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import 'document_models.dart';

class DocumentsRepository {
  DocumentsRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<List<SellerDocumentModel>> listMyDocuments({
    String? documentType,
  }) async {
    final res = await _apiClient.getPaginated<SellerDocumentModel>(
      ApiEndpoints.myDocuments,
      queryParameters: {
        'limit': 50,
        if (documentType != null && documentType.isNotEmpty)
          'documentType': documentType,
      },
      itemParser: SellerDocumentModel.fromJson,
    );
    return res.items;
  }

  Future<DocumentContentModel> getDocumentContent(String documentPublicId) async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.documentContent(documentPublicId),
    );
    return DocumentContentModel.fromJson(data);
  }

  Future<void> signDocument({
    required String documentPublicId,
    required String signatureReference,
    required String consentText,
  }) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.signDocument(documentPublicId),
      data: {
        'signatureMethod': 'ELECTRONIC_CONSENT',
        'signatureReference': signatureReference,
        'consentText': consentText,
      },
    );
  }
}

final documentsRepositoryProvider = Provider<DocumentsRepository>((ref) {
  return DocumentsRepository(ref.watch(apiClientProvider));
});

final myDocumentsProvider =
    FutureProvider.family<List<SellerDocumentModel>, String?>(
  (ref, documentType) {
    return ref
        .watch(documentsRepositoryProvider)
        .listMyDocuments(documentType: documentType);
  },
);
