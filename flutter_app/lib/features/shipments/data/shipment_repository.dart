import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';
import '../../../core/providers/core_providers.dart';
import 'shipment_models.dart';

final shipmentRepositoryProvider = Provider<ShipmentRepository>((ref) {
  return ShipmentRepository(ref.watch(apiClientProvider));
});

final myShipmentsProvider =
    FutureProvider<PaginatedResult<ShipmentModel>>((ref) {
  return ref.watch(shipmentRepositoryProvider).listMyShipments();
});

final shipmentTimelineProvider =
    FutureProvider.family<ShipmentTimelineDetailModel, String>(
        (ref, shipmentPublicId) {
  return ref.watch(shipmentRepositoryProvider).getTimeline(shipmentPublicId);
});

class ShipmentRepository {
  ShipmentRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<PaginatedResult<ShipmentModel>> listMyShipments({
    int page = 1,
    int limit = 30,
  }) {
    return _apiClient.getPaginated<ShipmentModel>(
      ApiEndpoints.myShipments,
      queryParameters: {'page': page, 'limit': limit},
      itemParser: ShipmentModel.fromJson,
    );
  }

  Future<Map<String, dynamic>> createShipment({
    required String orderPublicId,
    required List<String> itemPublicIds,
    required String shipmentMode,
    String? checkpointPublicId,
    String? courierPartnerPublicId,
    String? selfDispatchCourierName,
    String? awbNumber,
    int packageCount = 1,
    String? originPincode,
    String? notes,
  }) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.shipments,
      data: {
        'orderPublicId': orderPublicId,
        'itemPublicIds': itemPublicIds,
        'shipmentMode': shipmentMode,
        'packageCount': packageCount,
        if (checkpointPublicId != null && checkpointPublicId.isNotEmpty)
          'checkpointPublicId': checkpointPublicId,
        if (courierPartnerPublicId != null && courierPartnerPublicId.isNotEmpty)
          'courierPartnerPublicId': courierPartnerPublicId,
        if (selfDispatchCourierName != null &&
            selfDispatchCourierName.trim().isNotEmpty)
          'selfDispatchCourierName': selfDispatchCourierName.trim(),
        if (awbNumber != null && awbNumber.trim().isNotEmpty)
          'awbNumber': awbNumber.trim(),
        if (originPincode != null && originPincode.trim().isNotEmpty)
          'originPincode': originPincode.trim(),
        if (notes != null && notes.trim().isNotEmpty) 'notes': notes.trim(),
      },
    );
  }

  Future<ShipmentTimelineDetailModel> getTimeline(
      String shipmentPublicId) async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.shipmentTimeline(shipmentPublicId),
    );
    return ShipmentTimelineDetailModel.fromJson(data);
  }

  Future<Map<String, dynamic>> syncTracking(String shipmentPublicId) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.syncShipmentTracking(shipmentPublicId),
      data: const {},
    );
  }
}
