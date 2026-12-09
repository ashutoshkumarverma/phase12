import '../../../core/constants/api_endpoints.dart';
import '../../../core/constants/app_enums.dart';
import '../../../core/network/api_client.dart';
import 'seller_models.dart';

class SellerRepository {
  SellerRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<SellerProfileModel> getMyProfile() async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.sellerProfile,
    );
    return SellerProfileModel.fromJson(data);
  }

  Future<void> updateProfile({
    String? fullName,
    String? displayName,
    String? alternatePhone,
    String? dateOfBirth,
    String? panNumber,
    bool? declarationsAccepted,
    Map<String, dynamic>? business,
  }) async {
    await _apiClient.put<dynamic>(
      ApiEndpoints.sellerProfile,
      data: {
        if (fullName != null && fullName.isNotEmpty) 'fullName': fullName,
        if (displayName != null && displayName.isNotEmpty)
          'displayName': displayName,
        if (alternatePhone != null && alternatePhone.isNotEmpty)
          'alternatePhone': alternatePhone,
        if (dateOfBirth != null && dateOfBirth.isNotEmpty)
          'dateOfBirth': dateOfBirth,
        if (panNumber != null && panNumber.isNotEmpty)
          'panNumber': panNumber.toUpperCase(),
        if (declarationsAccepted != null)
          'declarationsAccepted': declarationsAccepted,
        if (business != null) 'business': business,
      },
    );
  }

  Future<void> requestCategoryChange({
    required SellerCategory requestedCategory,
    required String reason,
  }) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.sellerCategoryChange,
      data: {
        'requestedCategory': requestedCategory.apiValue,
        'reason': reason,
      },
    );
  }

  Future<void> addAddress({
    required String addressType,
    required String line1,
    String? line2,
    String? landmark,
    required String city,
    String? district,
    required String state,
    required String pincode,
    bool isPrimary = true,
  }) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.sellerAddresses,
      data: {
        'addressType': addressType,
        'line1': line1,
        if (line2 != null && line2.isNotEmpty) 'line2': line2,
        if (landmark != null && landmark.isNotEmpty) 'landmark': landmark,
        'city': city,
        if (district != null && district.isNotEmpty) 'district': district,
        'state': state,
        'pincode': pincode,
        'isPrimary': isPrimary,
      },
    );
  }

  Future<List<BankAccountModel>> listBankAccounts() async {
    final raw = await _apiClient.get<List<dynamic>>(
      ApiEndpoints.sellerBankAccounts,
    );
    return raw
        .whereType<Map<String, dynamic>>()
        .map(BankAccountModel.fromJson)
        .toList(growable: false);
  }

  Future<void> addBankAccount({
    required String payoutMethod,
    required String accountHolderName,
    String? accountNumber,
    String? ifscCode,
    String? bankName,
    String? branchName,
    String accountType = 'SAVINGS',
    String? upiId,
    bool isPrimary = true,
  }) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.sellerBankAccounts,
      data: {
        'payoutMethod': payoutMethod,
        'accountHolderName': accountHolderName,
        if (payoutMethod == 'UPI') ...{
          if (upiId != null && upiId.isNotEmpty) 'upiId': upiId,
        } else ...{
          if (accountNumber != null && accountNumber.isNotEmpty)
            'accountNumber': accountNumber,
          if (ifscCode != null && ifscCode.isNotEmpty)
            'ifscCode': ifscCode.toUpperCase(),
          if (bankName != null && bankName.isNotEmpty) 'bankName': bankName,
          if (branchName != null && branchName.isNotEmpty)
            'branchName': branchName,
          'accountType': accountType,
        },
        'isPrimary': isPrimary,
      },
    );
  }

  Future<NotificationPreferencesModel> getPreferences() async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.sellerPreferences,
    );
    return NotificationPreferencesModel.fromJson(data);
  }

  Future<NotificationPreferencesModel> updatePreferences(
    NotificationPreferencesModel next,
  ) async {
    final data = await _apiClient.put<Map<String, dynamic>>(
      ApiEndpoints.sellerPreferences,
      data: next.toJson(),
    );
    return NotificationPreferencesModel.fromJson(data);
  }
}
