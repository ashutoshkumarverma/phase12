import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import 'payment_models.dart';

class PaymentsRepository {
  PaymentsRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<SellerPaymentsResponse> listPayments({
    String? status,
    int page = 1,
    int limit = 50,
  }) async {
    final res = await _apiClient.getPaginated<SellerPaymentModel>(
      ApiEndpoints.myPayments,
      queryParameters: {
        'page': page,
        'limit': limit,
        if (status != null && status.isNotEmpty) 'status': status,
      },
      itemParser: SellerPaymentModel.fromJson,
    );
    final rawSummary =
        (res.extraMeta['summary'] as Map<String, dynamic>?) ?? const {};
    return SellerPaymentsResponse(
      items: res.items,
      total: res.meta.total,
      summary: PaymentSummaryModel.fromJson(rawSummary),
    );
  }
}

final paymentsRepositoryProvider = Provider<PaymentsRepository>((ref) {
  return PaymentsRepository(ref.watch(apiClientProvider));
});

final sellerPaymentsProvider =
    FutureProvider.family<SellerPaymentsResponse, String?>((ref, status) {
  return ref.watch(paymentsRepositoryProvider).listPayments(status: status);
});
