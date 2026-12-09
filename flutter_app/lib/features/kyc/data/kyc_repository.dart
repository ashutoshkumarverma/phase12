import 'dart:io';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:path/path.dart' as p;
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/services/image_compression_service.dart';
import 'kyc_models.dart';

class KycRepository {
  KycRepository({
    required ApiClient apiClient,
    required ImageCompressionService imageCompression,
  })  : _apiClient = apiClient,
        _imageCompression = imageCompression;

  final ApiClient _apiClient;
  final ImageCompressionService _imageCompression;

  Future<SellerKycDetailsModel> getKycDetails() async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.sellerKyc,
    );
    return SellerKycDetailsModel.fromJson(data);
  }

  Future<KycInitiateResultModel> initiateAuthorizedKyc({
    required String kycMethod,
    String? digilockerAuthCode,
    String? aadhaarLast4,
    String? panNumber,
    String? gstinVerified,
    required bool consentAccepted,
    required String consentText,
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.initiateKyc,
      data: {
        'kycMethod': kycMethod,
        if (digilockerAuthCode != null && digilockerAuthCode.isNotEmpty)
          'digilockerAuthCode': digilockerAuthCode,
        if (aadhaarLast4 != null && aadhaarLast4.isNotEmpty)
          'aadhaarLast4': aadhaarLast4,
        if (panNumber != null && panNumber.isNotEmpty) 'panNumber': panNumber,
        if (gstinVerified != null && gstinVerified.isNotEmpty)
          'gstinVerified': gstinVerified,
        'consentAccepted': consentAccepted,
        'consentText': consentText,
        'consentVersion': '1.0',
      },
    );
    return KycInitiateResultModel.fromJson(data);
  }

  Future<void> requestManualFallback({String? remarks}) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.manualKycFallback,
      data: {
        'consentVersion': '1.0',
        if (remarks != null && remarks.isNotEmpty) 'remarks': remarks,
      },
    );
  }

  Future<void> uploadAndAttachKycDocument({
    required File file,
    required String documentType,
    required bool isImage,
  }) async {
    File targetFile = file;
    if (isImage) {
      targetFile = await _imageCompression.compressImage(file);
    }
    final filename = p.basename(targetFile.path);
    final uploaded = await _apiClient.uploadFile(
      filePath: targetFile.path,
      filename: filename,
      category: 'KYC',
    );
    final filePublicId = uploaded['publicId'] as String? ?? '';
    await _apiClient.post<dynamic>(
      ApiEndpoints.sellerDocuments,
      data: {
        'documentType': documentType,
        'filePublicId': filePublicId,
      },
    );
  }
}

final kycRepositoryProvider = Provider<KycRepository>((ref) {
  return KycRepository(
    apiClient: ref.watch(apiClientProvider),
    imageCompression: ref.watch(imageCompressionProvider),
  );
});

final sellerKycProvider = FutureProvider<SellerKycDetailsModel>((ref) {
  return ref.watch(kycRepositoryProvider).getKycDetails();
});
