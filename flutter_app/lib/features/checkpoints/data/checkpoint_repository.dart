import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import 'checkpoint_models.dart';

final checkpointsRepositoryProvider = Provider<CheckpointRepository>((ref) {
  return CheckpointRepository(ref.watch(apiClientProvider));
});

final checkpointsProvider =
    FutureProvider.family<List<CheckpointModel>, String?>((ref, pincode) {
  return ref
      .watch(checkpointsRepositoryProvider)
      .listCheckpoints(pincode: pincode);
});

final checkpointAssignmentProvider = FutureProvider.family<
    CheckpointAssignmentResult,
    ({String pincode, String? fulfillmentMode, int? deviceCount})>((ref, args) {
  return ref.watch(checkpointsRepositoryProvider).assignByPincode(
        pincode: args.pincode,
        fulfillmentMode: args.fulfillmentMode,
        deviceCount: args.deviceCount,
      );
});

final couriersProvider = FutureProvider<List<CourierPartnerModel>>((ref) {
  return ref.watch(checkpointsRepositoryProvider).listCouriers();
});

final couriersByPincodeProvider =
    FutureProvider.family<List<CourierPartnerModel>, String?>((ref, pincode) {
  return ref
      .watch(checkpointsRepositoryProvider)
      .listCouriers(pincode: pincode);
});

class CheckpointRepository {
  CheckpointRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<List<CheckpointModel>> listCheckpoints({String? pincode}) async {
    final rows = await _apiClient.get<List<dynamic>>(
      ApiEndpoints.checkpoints,
      queryParameters: {
        if (pincode != null && pincode.trim().isNotEmpty)
          'pincode': pincode.trim(),
      },
    );
    return rows
        .whereType<Map<String, dynamic>>()
        .map(CheckpointModel.fromJson)
        .toList(growable: false);
  }

  Future<CheckpointAssignmentResult> assignByPincode({
    required String pincode,
    String? fulfillmentMode,
    int? deviceCount,
  }) async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.checkpointAssign,
      queryParameters: {
        'pincode': pincode.trim(),
        if (fulfillmentMode != null && fulfillmentMode.isNotEmpty)
          'fulfillmentMode': fulfillmentMode,
        if (deviceCount != null && deviceCount > 0) 'deviceCount': deviceCount,
      },
    );
    return CheckpointAssignmentResult.fromJson(data);
  }

  Future<List<CourierPartnerModel>> listCouriers({String? pincode}) async {
    final rows = await _apiClient.get<List<dynamic>>(
      ApiEndpoints.couriers,
      queryParameters: {
        if (pincode != null && pincode.trim().isNotEmpty)
          'pincode': pincode.trim(),
      },
    );
    return rows
        .whereType<Map<String, dynamic>>()
        .map(CourierPartnerModel.fromJson)
        .toList(growable: false);
  }
}
