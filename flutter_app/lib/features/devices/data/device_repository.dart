import 'dart:io';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:open_filex/open_filex.dart';
import 'package:path_provider/path_provider.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/services/image_compression_service.dart';
import 'bulk_dashboard_models.dart';
import 'device_models.dart';

final deviceRepositoryProvider = Provider<DeviceRepository>((ref) {
  return DeviceRepository(
    ref.watch(apiClientProvider),
    ref.watch(imageCompressionProvider),
  );
});

final brandsProvider = FutureProvider<List<BrandModel>>((ref) {
  return ref.watch(deviceRepositoryProvider).listBrands();
});

final photoRequirementsProvider =
    FutureProvider<PhotoRequirementsConfig>((ref) {
  return ref.watch(deviceRepositoryProvider).getPhotoRequirements();
});

final ocrConfiguredProvider = FutureProvider<bool>((ref) {
  return ref.watch(deviceRepositoryProvider).isOcrConfigured();
});

final bulkDashboardProvider = FutureProvider<SellerBulkDashboardModel>((ref) {
  return ref.watch(deviceRepositoryProvider).getBulkDashboard();
});

class DeviceRepository {
  DeviceRepository(this._apiClient, this._compression);

  final ApiClient _apiClient;
  final ImageCompressionService _compression;

  Future<List<BrandModel>> listBrands({String? query}) async {
    final list = await _apiClient.get<List<dynamic>>(
      ApiEndpoints.catalogBrands,
      queryParameters:
          query != null && query.trim().isNotEmpty ? {'q': query.trim()} : null,
      skipAuth: true,
    );
    return list
        .whereType<Map<String, dynamic>>()
        .map(BrandModel.fromJson)
        .toList(growable: false);
  }

  Future<List<DeviceModelEntry>> listModels(
    String brandPublicId, {
    String? query,
  }) async {
    final list = await _apiClient.get<List<dynamic>>(
      ApiEndpoints.brandModels(brandPublicId),
      queryParameters:
          query != null && query.trim().isNotEmpty ? {'q': query.trim()} : null,
      skipAuth: true,
    );
    return list
        .whereType<Map<String, dynamic>>()
        .map(DeviceModelEntry.fromJson)
        .toList(growable: false);
  }

  Future<List<DeviceVariantModel>> listVariants(
    String modelPublicId, {
    String? query,
  }) async {
    final list = await _apiClient.get<List<dynamic>>(
      ApiEndpoints.modelVariants(modelPublicId),
      queryParameters:
          query != null && query.trim().isNotEmpty ? {'q': query.trim()} : null,
      skipAuth: true,
    );
    return list
        .whereType<Map<String, dynamic>>()
        .map(DeviceVariantModel.fromJson)
        .toList(growable: false);
  }

  Future<List<CatalogSearchHit>> searchCatalog(String query) async {
    if (query.trim().isEmpty) return const [];
    final list = await _apiClient.get<List<dynamic>>(
      ApiEndpoints.catalogSearch,
      queryParameters: {'q': query.trim()},
      skipAuth: true,
    );
    return list
        .whereType<Map<String, dynamic>>()
        .map(CatalogSearchHit.fromJson)
        .toList(growable: false);
  }

  Future<PhotoRequirementsConfig> getPhotoRequirements() async {
    try {
      final data = await _apiClient.get<Map<String, dynamic>>(
        ApiEndpoints.photoRequirements,
        skipAuth: true,
      );
      return PhotoRequirementsConfig.fromJson(data);
    } catch (_) {
      return PhotoRequirementsConfig.fallback;
    }
  }

  Future<bool> isOcrConfigured() async {
    try {
      final data = await _apiClient.get<Map<String, dynamic>>(
        ApiEndpoints.ocrStatus,
      );
      return data['configured'] == true;
    } catch (_) {
      return false;
    }
  }

  Future<ImeiCheckResult> checkImeiAvailability({
    required String imei1,
    String? imei2,
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.checkImei,
      data: {
        'imei1': imei1.trim(),
        if (imei2 != null && imei2.trim().isNotEmpty) 'imei2': imei2.trim(),
      },
    );
    return ImeiCheckResult.fromJson(data);
  }

  Future<ImeiOcrResult> extractImeiWithOcr(File imageFile) async {
    final compressed = await _compression.compressForUpload(imageFile);
    final filename = compressed.path.split(Platform.pathSeparator).last;
    final data = await _apiClient.postMultipart<Map<String, dynamic>>(
      ApiEndpoints.imeiOcr,
      filePath: compressed.path,
      filename: filename,
    );
    return ImeiOcrResult.fromJson(data);
  }

  Future<QuoteEstimateModel> estimateQuote({
    required String variantPublicId,
    required String declaredConditionGrade,
    required String screenCondition,
    required String bodyCondition,
    required int batteryHealthPct,
    String? displayCondition,
    String? repairHistory,
    bool? waterDamage,
    List<String> functionalIssues = const [],
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.catalogEstimate,
      data: {
        'variantPublicId': variantPublicId,
        'declaredConditionGrade': declaredConditionGrade,
        'screenCondition': screenCondition,
        'bodyCondition': bodyCondition,
        'batteryHealthPct': batteryHealthPct,
        if (displayCondition != null) 'displayCondition': displayCondition,
        if (repairHistory != null && repairHistory.trim().isNotEmpty)
          'repairHistory': repairHistory.trim(),
        if (waterDamage != null) 'waterDamage': waterDamage,
        'functionalIssues': functionalIssues,
      },
      skipAuth: true,
    );
    return QuoteEstimateModel.fromJson(data);
  }

  Future<String> registerDevice({
    required String brandPublicId,
    required String modelPublicId,
    required String variantPublicId,
    required String imei1,
    String? imei2,
    String? serialNumber,
    String? networkCompatibility,
    String? purchaseDate,
    int? originalPurchasePricePaise,
    String? originalInvoiceFileId,
    int? expectedPricePaise,
    String? ocrExtractedImei1,
    String? ocrExtractedImei2,
    String? ocrExtractedSerialNumber,
    String? ocrExtractedModel,
    String? ocrConfidence,
    String? ocrProvider,
    bool ocrConfirmedBySeller = false,
    String submissionSource = 'SINGLE_SUBMISSION',
    required String declaredConditionGrade,
    required bool ownershipDeclaration,
    bool boxAvailable = false,
    bool billAvailable = false,
    bool chargerAvailable = false,
    required String screenCondition,
    required String bodyCondition,
    String? displayCondition,
    String? touchCondition,
    String? batteryCondition,
    required int batteryHealthPct,
    String? bodyGrade,
    String? backGlassCondition,
    ComponentChecksModel? componentChecks,
    bool waterDamage = false,
    String? repairHistory,
    String? additionalRemarks,
    required bool powerOn,
    required bool icloudFrpClear,
    List<String> functionalIssues = const [],
  }) async {
    final payload = <String, dynamic>{
      'brandPublicId': brandPublicId,
      'modelPublicId': modelPublicId,
      'variantPublicId': variantPublicId,
      'imei1': imei1.trim(),
      if (imei2 != null && imei2.trim().isNotEmpty) 'imei2': imei2.trim(),
      if (serialNumber != null && serialNumber.trim().isNotEmpty)
        'serialNumber': serialNumber.trim(),
      if (networkCompatibility != null && networkCompatibility.trim().isNotEmpty)
        'networkCompatibility': networkCompatibility.trim(),
      if (purchaseDate != null && purchaseDate.trim().isNotEmpty)
        'purchaseDate': purchaseDate.trim(),
      if (originalPurchasePricePaise != null)
        'originalPurchasePricePaise': originalPurchasePricePaise,
      if (originalInvoiceFileId != null && originalInvoiceFileId.isNotEmpty)
        'originalInvoiceFileId': originalInvoiceFileId,
      if (expectedPricePaise != null) 'expectedPricePaise': expectedPricePaise,
      if (ocrExtractedImei1 != null && ocrExtractedImei1.isNotEmpty)
        'ocrExtractedImei1': ocrExtractedImei1,
      if (ocrExtractedImei2 != null && ocrExtractedImei2.isNotEmpty)
        'ocrExtractedImei2': ocrExtractedImei2,
      if (ocrExtractedSerialNumber != null &&
          ocrExtractedSerialNumber.isNotEmpty)
        'ocrExtractedSerialNumber': ocrExtractedSerialNumber,
      if (ocrExtractedModel != null && ocrExtractedModel.isNotEmpty)
        'ocrExtractedModel': ocrExtractedModel,
      if (ocrConfidence != null && ocrConfidence.isNotEmpty)
        'ocrConfidence': ocrConfidence,
      if (ocrProvider != null && ocrProvider.isNotEmpty)
        'ocrProvider': ocrProvider,
      if (ocrExtractedImei1 != null ||
          ocrExtractedImei2 != null ||
          ocrExtractedSerialNumber != null ||
          ocrExtractedModel != null)
        'ocrConfirmedBySeller': ocrConfirmedBySeller,
      'submissionSource': submissionSource,
      'declaredConditionGrade': declaredConditionGrade,
      'ownershipDeclaration': ownershipDeclaration,
      'boxAvailable': boxAvailable,
      'billAvailable': billAvailable,
      'chargerAvailable': chargerAvailable,
      'condition': {
        'screenCondition': screenCondition,
        'bodyCondition': bodyCondition,
        if (displayCondition != null) 'displayCondition': displayCondition,
        if (touchCondition != null) 'touchCondition': touchCondition,
        if (batteryCondition != null) 'batteryCondition': batteryCondition,
        'batteryHealthPct': batteryHealthPct,
        if (bodyGrade != null) 'bodyGrade': bodyGrade,
        if (backGlassCondition != null)
          'backGlassCondition': backGlassCondition,
        if (componentChecks != null)
          'componentChecks': componentChecks.toJson(),
        'waterDamage': waterDamage,
        if (repairHistory != null && repairHistory.trim().isNotEmpty)
          'repairHistory': repairHistory.trim(),
        if (additionalRemarks != null && additionalRemarks.trim().isNotEmpty)
          'additionalRemarks': additionalRemarks.trim(),
        'powerOn': powerOn,
        'icloudFrpClear': icloudFrpClear,
        'functionalIssues': functionalIssues,
      },
    };

    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.devices,
      data: payload,
    );
    return data['publicId'] as String;
  }

  Future<SellerDeviceDetailModel> getDeviceDetail(String devicePublicId) async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.deviceDetail(devicePublicId),
    );
    return SellerDeviceDetailModel.fromJson(data);
  }

  Future<SellerDeviceDetailModel> updateDevice({
    required String devicePublicId,
    String? serialNumber,
    String? networkCompatibility,
    String? purchaseDate,
    int? originalPurchasePricePaise,
    String? originalInvoiceFileId,
    int? expectedPricePaise,
    bool? boxAvailable,
    bool? billAvailable,
    bool? chargerAvailable,
    String? declaredConditionGrade,
    Map<String, dynamic>? condition,
  }) async {
    final data = await _apiClient.patch<Map<String, dynamic>>(
      ApiEndpoints.deviceDetail(devicePublicId),
      data: {
        if (serialNumber != null && serialNumber.trim().isNotEmpty)
          'serialNumber': serialNumber.trim(),
        if (networkCompatibility != null)
          'networkCompatibility': networkCompatibility,
        if (purchaseDate != null && purchaseDate.trim().isNotEmpty)
          'purchaseDate': purchaseDate.trim(),
        if (originalPurchasePricePaise != null)
          'originalPurchasePricePaise': originalPurchasePricePaise,
        if (originalInvoiceFileId != null)
          'originalInvoiceFileId': originalInvoiceFileId,
        if (expectedPricePaise != null) 'expectedPricePaise': expectedPricePaise,
        if (boxAvailable != null) 'boxAvailable': boxAvailable,
        if (billAvailable != null) 'billAvailable': billAvailable,
        if (chargerAvailable != null) 'chargerAvailable': chargerAvailable,
        if (declaredConditionGrade != null)
          'declaredConditionGrade': declaredConditionGrade,
        if (condition != null) 'condition': condition,
      },
    );
    return SellerDeviceDetailModel.fromJson(data);
  }

  Future<String> uploadInvoiceFile({
    required File file,
    void Function(double progress)? onProgress,
  }) async {
    final compressed = await _compression.compressForUpload(file);
    final filename = compressed.path.split(Platform.pathSeparator).last;
    final uploaded = await _apiClient.uploadFile(
      filePath: compressed.path,
      filename: filename,
      category: 'INVOICE',
      onProgress: onProgress,
    );
    return uploaded['publicId'] as String;
  }

  Future<DevicePhotoModel> uploadCompressedDevicePhoto({
    required File file,
    required String imageType,
    required String devicePublicId,
    String? notes,
    String? ocrExtractedText,
    void Function(double progress)? onProgress,
  }) async {
    final compressed = await _compression.compressForUpload(file);
    final filename = compressed.path.split(Platform.pathSeparator).last;
    final category =
        (imageType == 'IMEI' || imageType == 'IMEI_STICKER')
            ? 'IMEI_PHOTO'
            : 'DEVICE_PHOTO';

    final uploaded = await _apiClient.uploadFile(
      filePath: compressed.path,
      filename: filename,
      category: category,
      onProgress: onProgress,
    );

    final filePublicId = uploaded['publicId'] as String;
    final attached = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.attachDeviceImage(devicePublicId),
      data: {
        'imageType': imageType,
        'filePublicId': filePublicId,
        if (notes != null && notes.isNotEmpty) 'notes': notes,
        if (ocrExtractedText != null && ocrExtractedText.isNotEmpty)
          'ocrExtractedText': ocrExtractedText,
      },
    );

    return DevicePhotoModel.fromJson(attached);
  }

  Future<void> deleteDeviceImage({
    required String devicePublicId,
    required String imagePublicId,
  }) async {
    await _apiClient.delete<dynamic>(
      ApiEndpoints.deleteDeviceImage(devicePublicId, imagePublicId),
    );
  }

  Future<Map<String, dynamic>> createSellOrder({
    required List<String> devicePublicIds,
    required String fulfillmentMode,
    String? submissionType,
    String? pickupAddressPublicId,
    String? assignedCheckpointPublicId,
    String? sellerNotes,
    bool strictPhotoCheck = false,
  }) {
    return _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.orders,
      data: {
        'devicePublicIds': devicePublicIds,
        if (submissionType != null) 'submissionType': submissionType,
        'fulfillmentMode': fulfillmentMode,
        if (pickupAddressPublicId != null)
          'pickupAddressPublicId': pickupAddressPublicId,
        if (assignedCheckpointPublicId != null)
          'assignedCheckpointPublicId': assignedCheckpointPublicId,
        if (sellerNotes != null && sellerNotes.isNotEmpty)
          'sellerNotes': sellerNotes,
        if (strictPhotoCheck) 'strictPhotoCheck': true,
      },
    );
  }

  Future<File> downloadBulkTemplate({String format = 'xlsx'}) async {
    final bytes = await _apiClient.downloadBytes(
      ApiEndpoints.bulkTemplate,
      queryParameters: {'format': format},
    );
    final dir = await getApplicationDocumentsDirectory();
    final target = File('${dir.path}/recom_bulk_template.$format');
    await target.writeAsBytes(bytes, flush: true);
    await OpenFilex.open(target.path);
    return target;
  }

  Future<BulkPreviewResult> previewBulkSpreadsheet(File file) async {
    final filename = file.path.split(Platform.pathSeparator).last;
    final data = await _apiClient.postMultipart<Map<String, dynamic>>(
      ApiEndpoints.bulkPreview,
      filePath: file.path,
      filename: filename,
    );
    return BulkPreviewResult.fromJson(data);
  }

  Future<File> downloadBulkErrorReport({
    required String batchPublicId,
    String format = 'xlsx',
  }) async {
    final bytes = await _apiClient.downloadBytes(
      ApiEndpoints.bulkErrorReport(batchPublicId),
      queryParameters: {'format': format},
    );
    final dir = await getApplicationDocumentsDirectory();
    final target = File('${dir.path}/bulk_errors_$batchPublicId.$format');
    await target.writeAsBytes(bytes, flush: true);
    await OpenFilex.open(target.path);
    return target;
  }

  Future<BulkCommitResult> commitBulkBatch({
    required String batchPublicId,
    required String fulfillmentMode,
    String? pickupAddressPublicId,
    String? assignedCheckpointPublicId,
    String? sellerNotes,
    required bool ownershipDeclaration,
    bool importValidOnly = false,
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.bulkCommit,
      data: {
        'batchPublicId': batchPublicId,
        'fulfillmentMode': fulfillmentMode,
        if (pickupAddressPublicId != null)
          'pickupAddressPublicId': pickupAddressPublicId,
        if (assignedCheckpointPublicId != null)
          'assignedCheckpointPublicId': assignedCheckpointPublicId,
        if (sellerNotes != null && sellerNotes.isNotEmpty)
          'sellerNotes': sellerNotes,
        'ownershipDeclaration': ownershipDeclaration,
        'importValidOnly': importValidOnly,
      },
    );
    return BulkCommitResult.fromJson(data);
  }

  Future<PaginatedResult<SellerDeviceDetailModel>> listMyDevices({
    int page = 1,
    int limit = 50,
  }) {
    return _apiClient.getPaginated<SellerDeviceDetailModel>(
      ApiEndpoints.devices,
      queryParameters: {'page': page, 'limit': limit},
      itemParser: SellerDeviceDetailModel.fromJson,
    );
  }

  Future<SellerBulkDashboardModel> getBulkDashboard() async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.sellerBulkDashboard,
    );
    return SellerBulkDashboardModel.fromJson(data);
  }

  Future<File> exportSellerReportCsv() async {
    final bytes = await _apiClient.downloadBytes(
      ApiEndpoints.sellerReportExport,
    );
    final dir = await getApplicationDocumentsDirectory();
    final target = File('${dir.path}/seller_procurement_report.csv');
    await target.writeAsBytes(bytes, flush: true);
    await OpenFilex.open(target.path);
    return target;
  }
}
