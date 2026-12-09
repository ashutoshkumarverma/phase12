import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/providers/core_providers.dart';
import '../data/seller_models.dart';
import '../data/seller_repository.dart';

final sellerRepositoryProvider = Provider<SellerRepository>((ref) {
  return SellerRepository(ref.watch(apiClientProvider));
});

final sellerProfileProvider = FutureProvider<SellerProfileModel>((ref) {
  return ref.watch(sellerRepositoryProvider).getMyProfile();
});

final bankAccountsProvider = FutureProvider<List<BankAccountModel>>((ref) {
  return ref.watch(sellerRepositoryProvider).listBankAccounts();
});

final notificationPreferencesProvider =
    FutureProvider<NotificationPreferencesModel>((ref) {
  return ref.watch(sellerRepositoryProvider).getPreferences();
});
