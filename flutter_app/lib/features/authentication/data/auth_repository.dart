import 'dart:io';
import 'package:flutter/foundation.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/constants/app_enums.dart';
import '../../../core/network/api_client.dart';
import '../../../core/storage/secure_token_storage.dart';
import 'auth_models.dart';

class AuthRepository {
  AuthRepository({
    required ApiClient apiClient,
    required SecureTokenStorage tokenStorage,
  })  : _apiClient = apiClient,
        _tokenStorage = tokenStorage;

  final ApiClient _apiClient;
  final SecureTokenStorage _tokenStorage;

  String get _deviceName {
    if (kIsWeb) return 'ReCom Seller Web';
    if (Platform.isAndroid) return 'ReCom Seller Android';
    if (Platform.isIOS) return 'ReCom Seller iOS';
    return 'ReCom Seller App';
  }

  Future<AuthUser?> restoreSession() async {
    final tokens = await _tokenStorage.readTokens();
    if (tokens == null) return null;
    try {
      final data = await _apiClient.get<Map<String, dynamic>>(ApiEndpoints.me);
      return AuthUser.fromJson(data);
    } catch (_) {
      await _tokenStorage.clearTokens();
      return null;
    }
  }

  Future<OtpRequestResult> requestOtp({
    required String mobileNumber,
    required String purpose,
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.requestOtp,
      data: {
        'mobileNumber': mobileNumber,
        'purpose': purpose,
      },
      skipAuth: true,
    );
    return OtpRequestResult.fromJson(data);
  }

  Future<AuthUser> loginWithPassword({
    required String mobileNumber,
    required String password,
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.loginPassword,
      data: {
        'mobileNumber': mobileNumber,
        'password': password,
        'deviceName': _deviceName,
      },
      skipAuth: true,
    );
    return _persistAndReturnUser(data);
  }

  Future<AuthUser> loginWithOtp({
    required String mobileNumber,
    required String otpCode,
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.loginOtp,
      data: {
        'mobileNumber': mobileNumber,
        'otpCode': otpCode,
        'deviceName': _deviceName,
      },
      skipAuth: true,
    );
    return _persistAndReturnUser(data);
  }

  Future<RegisterResult> registerSeller({
    required String mobileNumber,
    required String fullName,
    required SellerCategory sellerCategory,
    String? email,
    String? password,
    String? addressLine1,
    String? addressLine2,
    String? city,
    String? state,
    String? pincode,
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.register,
      data: {
        'mobileNumber': mobileNumber,
        'fullName': fullName,
        'sellerCategory': sellerCategory.apiValue,
        if (email != null && email.isNotEmpty) 'email': email,
        if (password != null && password.isNotEmpty) 'password': password,
        if (addressLine1 != null && addressLine1.isNotEmpty)
          'addressLine1': addressLine1,
        if (addressLine2 != null && addressLine2.isNotEmpty)
          'addressLine2': addressLine2,
        if (city != null && city.isNotEmpty) 'city': city,
        if (state != null && state.isNotEmpty) 'state': state,
        if (pincode != null && pincode.isNotEmpty) 'pincode': pincode,
      },
      skipAuth: true,
    );
    return RegisterResult.fromJson(data);
  }

  Future<AuthUser> verifyRegistrationOtp({
    required String mobileNumber,
    required String otpCode,
  }) async {
    final data = await _apiClient.post<Map<String, dynamic>>(
      ApiEndpoints.verifyRegistrationOtp,
      data: {
        'mobileNumber': mobileNumber,
        'otpCode': otpCode,
        'deviceName': _deviceName,
      },
      skipAuth: true,
    );
    return _persistAndReturnUser(data);
  }

  Future<void> resetPasswordConfirm({
    required String mobileNumber,
    required String otpCode,
    required String newPassword,
  }) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.resetPasswordConfirm,
      data: {
        'mobileNumber': mobileNumber,
        'otpCode': otpCode,
        'newPassword': newPassword,
      },
      skipAuth: true,
    );
  }

  Future<void> logout({bool allDevices = false}) async {
    try {
      await _apiClient.post<dynamic>(
        allDevices ? ApiEndpoints.logoutAll : ApiEndpoints.logout,
      );
    } finally {
      await _tokenStorage.clearTokens();
    }
  }

  Future<List<ActiveSessionModel>> listSessions() async {
    final raw = await _apiClient.get<List<dynamic>>(ApiEndpoints.sessions);
    return raw
        .whereType<Map<String, dynamic>>()
        .map(ActiveSessionModel.fromJson)
        .toList(growable: false);
  }

  Future<void> revokeSession(String sessionId) async {
    await _apiClient.post<dynamic>(ApiEndpoints.revokeSession(sessionId));
  }

  Future<AuthUser> _persistAndReturnUser(Map<String, dynamic> data) async {
    final accessToken = data['accessToken'] as String? ?? '';
    final refreshToken = data['refreshToken'] as String? ?? '';
    final sessionId = data['sessionId'] as String? ?? '';
    await _tokenStorage.saveTokens(
      AuthTokens(
        accessToken: accessToken,
        refreshToken: refreshToken,
        sessionId: sessionId,
      ),
    );
    final userJson = data['user'] as Map<String, dynamic>?;
    if (userJson != null) {
      return AuthUser.fromJson(userJson);
    }
    final meJson = await _apiClient.get<Map<String, dynamic>>(ApiEndpoints.me);
    return AuthUser.fromJson(meJson);
  }
}
