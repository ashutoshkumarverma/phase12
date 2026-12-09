import 'dart:async';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import '../config/app_config.dart';
import '../constants/api_endpoints.dart';
import '../storage/secure_token_storage.dart';
import 'api_exception.dart';
import 'api_response.dart';

class ApiClient {
  ApiClient({
    required SecureTokenStorage tokenStorage,
    VoidCallback? onSessionExpired,
    Dio? dio,
  })  : _tokenStorage = tokenStorage,
        _onSessionExpired = onSessionExpired,
        _dio = dio ??
            Dio(
              BaseOptions(
                baseUrl: AppConfig.apiBaseUrl,
                connectTimeout: AppConfig.connectTimeout,
                receiveTimeout: AppConfig.receiveTimeout,
                headers: const {
                  'Accept': 'application/json',
                  'Content-Type': 'application/json',
                },
              ),
            ) {
    _dio.interceptors.add(_AuthInterceptor(this));
  }

  final SecureTokenStorage _tokenStorage;
  final VoidCallback? _onSessionExpired;
  final Dio _dio;
  Completer<String?>? _refreshCompleter;

  Future<String?> _refreshAccessToken() async {
    if (_refreshCompleter != null) {
      return _refreshCompleter!.future;
    }

    _refreshCompleter = Completer<String?>();
    try {
      final tokens = await _tokenStorage.readTokens();
      if (tokens == null || tokens.refreshToken.isEmpty) {
        await _tokenStorage.clearTokens();
        _onSessionExpired?.call();
        _refreshCompleter!.complete(null);
        return null;
      }

      final refreshDio = Dio(
        BaseOptions(
          baseUrl: AppConfig.apiBaseUrl,
          connectTimeout: AppConfig.connectTimeout,
          receiveTimeout: AppConfig.receiveTimeout,
          headers: const {'Content-Type': 'application/json'},
        ),
      );

      final response = await refreshDio.post<Map<String, dynamic>>(
        ApiEndpoints.refresh,
        data: {'refreshToken': tokens.refreshToken},
      );

      final data = response.data?['data'] as Map<String, dynamic>?;
      final newAccess = data?['accessToken'] as String?;
      final newRefresh = data?['refreshToken'] as String?;
      final newSession = data?['sessionId'] as String?;

      if (newAccess == null || newRefresh == null) {
        await _tokenStorage.clearTokens();
        _onSessionExpired?.call();
        _refreshCompleter!.complete(null);
        return null;
      }

      await _tokenStorage.saveTokens(
        AuthTokens(
          accessToken: newAccess,
          refreshToken: newRefresh,
          sessionId: newSession ?? tokens.sessionId,
        ),
      );
      _refreshCompleter!.complete(newAccess);
      return newAccess;
    } catch (_) {
      await _tokenStorage.clearTokens();
      _onSessionExpired?.call();
      _refreshCompleter!.complete(null);
      return null;
    } finally {
      _refreshCompleter = null;
    }
  }

  Future<T> get<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    T Function(dynamic data)? parser,
    bool skipAuth = false,
  }) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        path,
        queryParameters: queryParameters,
        options: Options(extra: {'skipAuth': skipAuth}),
      );
      final data = res.data?['data'];
      return parser != null ? parser(data) : data as T;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<PaginatedResult<T>> getPaginated<T>(
    String path, {
    Map<String, dynamic>? queryParameters,
    required T Function(Map<String, dynamic> json) itemParser,
  }) async {
    try {
      final res = await _dio.get<Map<String, dynamic>>(
        path,
        queryParameters: queryParameters,
      );
      final rawList = (res.data?['data'] as List<dynamic>?) ?? const [];
      final rawMeta = res.data?['meta'] as Map<String, dynamic>?;
      final items = rawList
          .whereType<Map<String, dynamic>>()
          .map(itemParser)
          .toList(growable: false);

      return PaginatedResult<T>(
        items: items,
        meta: PaginationMeta.fromJson(rawMeta),
        extraMeta: rawMeta ?? const {},
      );
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<T> post<T>(
    String path, {
    Object? data,
    T Function(dynamic data)? parser,
    bool skipAuth = false,
  }) async {
    try {
      final res = await _dio.post<Map<String, dynamic>>(
        path,
        data: data,
        options: Options(extra: {'skipAuth': skipAuth}),
      );
      final bodyData = res.data?['data'];
      return parser != null ? parser(bodyData) : bodyData as T;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<T> patch<T>(
    String path, {
    Object? data,
    T Function(dynamic data)? parser,
  }) async {
    try {
      final res = await _dio.patch<Map<String, dynamic>>(path, data: data);
      final bodyData = res.data?['data'];
      return parser != null ? parser(bodyData) : bodyData as T;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<T> put<T>(
    String path, {
    Object? data,
    T Function(dynamic data)? parser,
  }) async {
    try {
      final res = await _dio.put<Map<String, dynamic>>(path, data: data);
      final bodyData = res.data?['data'];
      return parser != null ? parser(bodyData) : bodyData as T;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<T> delete<T>(
    String path, {
    T Function(dynamic data)? parser,
  }) async {
    try {
      final res = await _dio.delete<Map<String, dynamic>>(path);
      final bodyData = res.data?['data'];
      return parser != null ? parser(bodyData) : bodyData as T;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<Map<String, dynamic>> uploadFile({
    required String filePath,
    required String filename,
    required String category,
    void Function(double progress)? onProgress,
  }) async {
    try {
      final formData = FormData.fromMap({
        'category': category,
        'file': await MultipartFile.fromFile(filePath, filename: filename),
      });
      final res = await _dio.post<Map<String, dynamic>>(
        ApiEndpoints.uploadFile,
        data: formData,
        options: Options(contentType: 'multipart/form-data'),
        onSendProgress: onProgress == null
            ? null
            : (sent, total) {
                if (total > 0) {
                  onProgress((sent / total).clamp(0.0, 1.0));
                }
              },
      );
      return (res.data?['data'] as Map<String, dynamic>?) ?? const {};
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<T> postMultipart<T>(
    String path, {
    required String filePath,
    required String filename,
    Map<String, dynamic>? fields,
    void Function(double progress)? onProgress,
    T Function(dynamic data)? parser,
  }) async {
    try {
      final map = <String, dynamic>{
        if (fields != null) ...fields,
        'file': await MultipartFile.fromFile(filePath, filename: filename),
      };
      final formData = FormData.fromMap(map);
      final res = await _dio.post<Map<String, dynamic>>(
        path,
        data: formData,
        options: Options(contentType: 'multipart/form-data'),
        onSendProgress: onProgress == null
            ? null
            : (sent, total) {
                if (total > 0) {
                  onProgress((sent / total).clamp(0.0, 1.0));
                }
              },
      );
      final bodyData = res.data?['data'];
      return parser != null ? parser(bodyData) : bodyData as T;
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  Future<Uint8List> downloadBytes(
    String path, {
    Map<String, dynamic>? queryParameters,
  }) async {
    try {
      final res = await _dio.get<List<int>>(
        path,
        queryParameters: queryParameters,
        options: Options(responseType: ResponseType.bytes),
      );
      return Uint8List.fromList(res.data ?? const []);
    } on DioException catch (e) {
      throw _mapDioError(e);
    }
  }

  ApiException _mapDioError(DioException e) {
    if (e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        e.type == DioExceptionType.sendTimeout ||
        e.type == DioExceptionType.connectionError) {
      return const ApiException(
        message: 'Unable to reach ReCom servers. Check your internet connection and retry.',
        code: 'NETWORK_UNREACHABLE',
        isNetworkError: true,
      );
    }

    final statusCode = e.response?.statusCode;
    final body = e.response?.data;
    if (body is Map<String, dynamic>) {
      final err = body['error'];
      if (err is Map<String, dynamic>) {
        final code = err['code'] as String? ?? 'API_ERROR';
        final msg = err['message'] as String? ?? 'Request failed';
        return ApiException(
          message: msg,
          code: code,
          statusCode: statusCode,
          isSessionExpired: statusCode == 401,
        );
      }
    }

    return ApiException(
      message: e.message ?? 'Unexpected server error',
      code: 'HTTP_${statusCode ?? 'ERR'}',
      statusCode: statusCode,
      isSessionExpired: statusCode == 401,
    );
  }
}

class _AuthInterceptor extends Interceptor {
  _AuthInterceptor(this._client);

  final ApiClient _client;

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    final skipAuth = options.extra['skipAuth'] == true;
    if (!skipAuth) {
      final tokens = await _client._tokenStorage.readTokens();
      if (tokens != null && tokens.accessToken.isNotEmpty) {
        options.headers['Authorization'] = 'Bearer ${tokens.accessToken}';
      }
    }
    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    final statusCode = err.response?.statusCode;
    final reqOptions = err.requestOptions;
    final alreadyRetried = reqOptions.extra['retried'] == true;
    final skipAuth = reqOptions.extra['skipAuth'] == true;

    if (statusCode == 401 && !alreadyRetried && !skipAuth) {
      final newAccessToken = await _client._refreshAccessToken();
      if (newAccessToken != null) {
        reqOptions.extra['retried'] = true;
        reqOptions.headers['Authorization'] = 'Bearer $newAccessToken';
        try {
          final response = await _client._dio.fetch<dynamic>(reqOptions);
          handler.resolve(response);
          return;
        } on DioException catch (retryErr) {
          handler.next(retryErr);
          return;
        }
      }
    }
    handler.next(err);
  }
}
