import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../network/api_client.dart';
import '../services/document_download_service.dart';
import '../services/image_compression_service.dart';
import '../storage/secure_token_storage.dart';

final secureStorageProvider = Provider<SecureTokenStorage>((ref) {
  return SecureTokenStorage();
});

final sessionExpiredSignalProvider = StateProvider<int>((ref) => 0);

final apiClientProvider = Provider<ApiClient>((ref) {
  final storage = ref.watch(secureStorageProvider);
  return ApiClient(
    tokenStorage: storage,
    onSessionExpired: () {
      ref.read(sessionExpiredSignalProvider.notifier).state++;
    },
  );
});

final imageCompressionProvider = Provider<ImageCompressionService>((ref) {
  return const ImageCompressionService();
});

final documentDownloadProvider = Provider<DocumentDownloadService>((ref) {
  return DocumentDownloadService(ref.watch(apiClientProvider));
});

class ThemeModeNotifier extends StateNotifier<ThemeMode> {
  ThemeModeNotifier(this._storage) : super(ThemeMode.system) {
    _hydrate();
  }

  final SecureTokenStorage _storage;

  Future<void> _hydrate() async {
    final saved = await _storage.getSavedThemeMode();
    state = switch (saved) {
      'light' => ThemeMode.light,
      'dark' => ThemeMode.dark,
      _ => ThemeMode.system,
    };
  }

  Future<void> setThemeMode(ThemeMode mode) async {
    state = mode;
    final serialized = switch (mode) {
      ThemeMode.light => 'light',
      ThemeMode.dark => 'dark',
      ThemeMode.system => 'system',
    };
    await _storage.setSavedThemeMode(serialized);
  }
}

final themeModeProvider =
    StateNotifierProvider<ThemeModeNotifier, ThemeMode>((ref) {
  return ThemeModeNotifier(ref.watch(secureStorageProvider));
});

class LocaleNotifier extends StateNotifier<Locale> {
  LocaleNotifier(this._storage) : super(const Locale('en')) {
    _hydrate();
  }

  final SecureTokenStorage _storage;

  Future<void> _hydrate() async {
    final code = await _storage.getSavedLocaleCode();
    state = Locale(code == 'gu' ? 'gu' : 'en');
  }

  Future<void> setLocale(String languageCode) async {
    final normalized = languageCode == 'gu' ? 'gu' : 'en';
    state = Locale(normalized);
    await _storage.setSavedLocaleCode(normalized);
  }
}

final localeProvider = StateNotifierProvider<LocaleNotifier, Locale>((ref) {
  return LocaleNotifier(ref.watch(secureStorageProvider));
});
