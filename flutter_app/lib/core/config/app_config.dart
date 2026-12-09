class AppConfig {
  const AppConfig._();

  /// Override at build time using:
  /// flutter run --dart-define=API_BASE_URL=https://your-host/api/v1
  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://ais-dev-emhjmxzu2qjxedx2efpuqn-1027756169192.asia-east1.run.app/api/v1',
  );

  static const Duration connectTimeout = Duration(seconds: 15);
  static const Duration receiveTimeout = Duration(seconds: 25);
  static const int otpCooldownSeconds = 60;
  static const int defaultPageSize = 20;
  static const int maxImageDimension = 1600;
  static const int imageCompressQuality = 78;
}
