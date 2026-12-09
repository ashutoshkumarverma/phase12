import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';
import '../../../core/providers/core_providers.dart';
import 'order_models.dart';

final ordersRepositoryProvider = Provider<OrdersRepository>((ref) {
  return OrdersRepository(ref.watch(apiClientProvider));
});

final ordersListProvider =
    FutureProvider.family<PaginatedResult<OrderSummaryModel>, String?>(
        (ref, statusFilter) {
  return ref.watch(ordersRepositoryProvider).listOrders(status: statusFilter);
});

final orderDetailProvider =
    FutureProvider.family<OrderDetailModel, String>((ref, orderPublicId) {
  return ref.watch(ordersRepositoryProvider).getOrderDetail(orderPublicId);
});

class OrdersRepository {
  OrdersRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<PaginatedResult<OrderSummaryModel>> listOrders({
    String? status,
    int page = 1,
    int limit = 25,
  }) {
    return _apiClient.getPaginated<OrderSummaryModel>(
      ApiEndpoints.orders,
      queryParameters: {
        'page': page,
        'limit': limit,
        if (status != null && status.isNotEmpty) 'status': status,
      },
      itemParser: OrderSummaryModel.fromJson,
    );
  }

  Future<OrderDetailModel> getOrderDetail(String orderPublicId) async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.orderDetail(orderPublicId),
    );
    return OrderDetailModel.fromJson(data);
  }

  Future<Map<String, dynamic>> respondToOffers({
    required String orderPublicId,
    required List<Map<String, String>> decisions,
  }) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.respondOffers(orderPublicId),
      data: {'decisions': decisions},
    );
  }

  Future<Map<String, dynamic>> clarifyOffer({
    required String orderPublicId,
    required String offerPublicId,
    required String message,
  }) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.clarifyOffer(orderPublicId, offerPublicId),
      data: {'message': message},
    );
  }

  Future<Map<String, dynamic>> cancelOrder({
    required String orderPublicId,
    required String reason,
    int? expectedVersion,
  }) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.cancelOrder(orderPublicId),
      data: {
        'reason': reason,
        if (expectedVersion != null) 'expectedVersion': expectedVersion,
      },
    );
  }

  Future<Map<String, dynamic>> raiseDispute({
    required String orderPublicId,
    String? itemPublicId,
    required String disputeType,
    required String reason,
  }) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.orderDisputes(orderPublicId),
      data: {
        if (itemPublicId != null && itemPublicId.isNotEmpty)
          'itemPublicId': itemPublicId,
        'disputeType': disputeType,
        'reason': reason,
      },
    );
  }

  Future<Map<String, dynamic>> selectCheckpoint({
    required String orderPublicId,
    required String checkpointPublicId,
    String? pincode,
    String? notes,
  }) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.selectOrderCheckpoint(orderPublicId),
      data: {
        'checkpointPublicId': checkpointPublicId,
        if (pincode != null && pincode.trim().isNotEmpty)
          'pincode': pincode.trim(),
        if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
      },
    );
  }

  Future<Map<String, dynamic>> createRepeatOrder({
    required String sourceOrderPublicId,
    required List<String> devicePublicIds,
    String? fulfillmentMode,
    String? pickupAddressPublicId,
    String? assignedCheckpointPublicId,
    String? sellerNotes,
  }) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.repeatOrder(sourceOrderPublicId),
      data: {
        'devicePublicIds': devicePublicIds,
        if (fulfillmentMode != null && fulfillmentMode.isNotEmpty)
          'fulfillmentMode': fulfillmentMode,
        if (pickupAddressPublicId != null && pickupAddressPublicId.isNotEmpty)
          'pickupAddressPublicId': pickupAddressPublicId,
        if (assignedCheckpointPublicId != null &&
            assignedCheckpointPublicId.isNotEmpty)
          'assignedCheckpointPublicId': assignedCheckpointPublicId,
        if (sellerNotes != null && sellerNotes.trim().isNotEmpty)
          'sellerNotes': sellerNotes.trim(),
      },
    );
  }
}
