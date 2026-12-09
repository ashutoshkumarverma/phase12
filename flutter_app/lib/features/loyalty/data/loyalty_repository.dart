import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import 'loyalty_models.dart';

class LoyaltyRepository {
  LoyaltyRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<SellerLoyaltySummaryModel> getMyLoyalty() async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.sellerLoyalty,
    );
    return SellerLoyaltySummaryModel.fromJson(data);
  }

  Future<Map<String, dynamic>> applyReferralCode(String referralCode) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.applyReferral,
      data: {'referralCode': referralCode.trim().toUpperCase()},
    );
  }
}

final loyaltyRepositoryProvider = Provider<LoyaltyRepository>((ref) {
  return LoyaltyRepository(ref.watch(apiClientProvider));
});

final sellerLoyaltyProvider = FutureProvider<SellerLoyaltySummaryModel>((ref) {
  return ref.watch(loyaltyRepositoryProvider).getMyLoyalty();
});
