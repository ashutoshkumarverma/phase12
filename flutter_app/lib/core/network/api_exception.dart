class ApiException implements Exception {
  const ApiException({
    required this.message,
    this.code = 'UNKNOWN_ERROR',
    this.statusCode,
    this.isNetworkError = false,
    this.isSessionExpired = false,
  });

  final String message;
  final String code;
  final int? statusCode;
  final bool isNetworkError;
  final bool isSessionExpired;

  @override
  String toString() => message;
}
