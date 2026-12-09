import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/app_enums.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/storage/secure_token_storage.dart';
import '../data/auth_models.dart';
import '../data/auth_repository.dart';

enum AuthStatus { unknown, unauthenticated, authenticated }

class AuthState {
  const AuthState({
    required this.status,
    required this.onboardingCompleted,
    this.user,
    this.sessionExpiredNotice = false,
  });

  final AuthStatus status;
  final bool onboardingCompleted;
  final AuthUser? user;
  final bool sessionExpiredNotice;

  AuthState copyWith({
    AuthStatus? status,
    bool? onboardingCompleted,
    AuthUser? user,
    bool? sessionExpiredNotice,
  }) {
    return AuthState(
      status: status ?? this.status,
      onboardingCompleted: onboardingCompleted ?? this.onboardingCompleted,
      user: user ?? this.user,
      sessionExpiredNotice: sessionExpiredNotice ?? this.sessionExpiredNotice,
    );
  }
}

final authRepositoryProvider = Provider<AuthRepository>((ref) {
  return AuthRepository(
    apiClient: ref.watch(apiClientProvider),
    tokenStorage: ref.watch(secureStorageProvider),
  );
});

class AuthController extends StateNotifier<AuthState> {
  AuthController({
    required AuthRepository repository,
    required SecureTokenStorage storage,
  })  : _repo = repository,
        _storage = storage,
        super(
          const AuthState(
            status: AuthStatus.unknown,
            onboardingCompleted: false,
          ),
        );

  final AuthRepository _repo;
  final SecureTokenStorage _storage;

  Future<void> initialize() async {
    final onboarded = await _storage.isOnboardingCompleted();
    final user = await _repo.restoreSession();
    if (user != null && user.userType == 'SELLER') {
      state = AuthState(
        status: AuthStatus.authenticated,
        onboardingCompleted: true,
        user: user,
      );
    } else {
      if (user != null && user.userType != 'SELLER') {
        await _storage.clearTokens();
      }
      state = AuthState(
        status: AuthStatus.unauthenticated,
        onboardingCompleted: onboarded,
      );
    }
  }

  Future<void> completeOnboarding() async {
    await _storage.setOnboardingCompleted(true);
    state = state.copyWith(onboardingCompleted: true);
  }

  Future<void> loginWithPassword({
    required String mobileNumber,
    required String password,
  }) async {
    final user = await _repo.loginWithPassword(
      mobileNumber: mobileNumber,
      password: password,
    );
    _assertSellerAccount(user);
    await _storage.setOnboardingCompleted(true);
    state = AuthState(
      status: AuthStatus.authenticated,
      onboardingCompleted: true,
      user: user,
    );
  }

  Future<void> loginWithOtp({
    required String mobileNumber,
    required String otpCode,
  }) async {
    final user = await _repo.loginWithOtp(
      mobileNumber: mobileNumber,
      otpCode: otpCode,
    );
    _assertSellerAccount(user);
    await _storage.setOnboardingCompleted(true);
    state = AuthState(
      status: AuthStatus.authenticated,
      onboardingCompleted: true,
      user: user,
    );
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
  }) {
    return _repo.registerSeller(
      mobileNumber: mobileNumber,
      fullName: fullName,
      sellerCategory: sellerCategory,
      email: email,
      password: password,
      addressLine1: addressLine1,
      addressLine2: addressLine2,
      city: city,
      state: state,
      pincode: pincode,
    );
  }

  Future<void> verifyRegistrationOtp({
    required String mobileNumber,
    required String otpCode,
  }) async {
    final user = await _repo.verifyRegistrationOtp(
      mobileNumber: mobileNumber,
      otpCode: otpCode,
    );
    _assertSellerAccount(user);
    await _storage.setOnboardingCompleted(true);
    state = AuthState(
      status: AuthStatus.authenticated,
      onboardingCompleted: true,
      user: user,
    );
  }

  Future<void> logout({bool allDevices = false}) async {
    await _repo.logout(allDevices: allDevices);
    state = AuthState(
      status: AuthStatus.unauthenticated,
      onboardingCompleted: state.onboardingCompleted,
    );
  }

  void handleSessionExpired() {
    if (state.status == AuthStatus.authenticated) {
      state = AuthState(
        status: AuthStatus.unauthenticated,
        onboardingCompleted: state.onboardingCompleted,
        sessionExpiredNotice: true,
      );
    }
  }

  void clearSessionExpiredNotice() {
    if (state.sessionExpiredNotice) {
      state = state.copyWith(sessionExpiredNotice: false);
    }
  }

  void _assertSellerAccount(AuthUser user) {
    if (user.userType != 'SELLER') {
      throw const ApiException(
        message: 'Admin accounts must sign in using the Web Admin Panel.',
        code: 'SELLER_ONLY_APP',
      );
    }
  }
}

final authControllerProvider =
    StateNotifierProvider<AuthController, AuthState>((ref) {
  final controller = AuthController(
    repository: ref.watch(authRepositoryProvider),
    storage: ref.watch(secureStorageProvider),
  );
  ref.listen<int>(sessionExpiredSignalProvider, (prev, next) {
    if (prev != next) {
      controller.handleSessionExpired();
    }
  });
  return controller;
});
