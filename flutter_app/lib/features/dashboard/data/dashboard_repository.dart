import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import 'dashboard_models.dart';

class DashboardRepository {
  DashboardRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<SellerDashboardModel> getDashboard() async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.sellerDashboard,
    );
    return SellerDashboardModel.fromJson(data);
  }
}

final dashboardRepositoryProvider = Provider<DashboardRepository>((ref) {
  return DashboardRepository(ref.watch(apiClientProvider));
});

final sellerDashboardProvider = FutureProvider<SellerDashboardModel>((ref) {
  return ref.watch(dashboardRepositoryProvider).getDashboard();
});
