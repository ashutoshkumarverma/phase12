import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';
import '../../../core/providers/core_providers.dart';

class NotificationItemModel {
  const NotificationItemModel({
    required this.publicId,
    required this.channel,
    required this.category,
    required this.eventType,
    required this.title,
    required this.body,
    this.referenceType,
    this.referenceId,
    this.deepLink,
    required this.isRead,
    this.readAt,
    required this.createdAt,
  });

  final String publicId;
  final String channel;
  final String category;
  final String eventType;
  final String title;
  final String body;
  final String? referenceType;
  final String? referenceId;
  final String? deepLink;
  final bool isRead;
  final String? readAt;
  final String createdAt;

  factory NotificationItemModel.fromJson(Map<String, dynamic> json) {
    final rawRead = json['isRead'];
    return NotificationItemModel(
      publicId: json['publicId'] as String? ?? '',
      channel: json['channel'] as String? ?? 'IN_APP',
      category: json['category'] as String? ?? 'SYSTEM',
      eventType: json['eventType'] as String? ?? '',
      title: json['title'] as String? ?? '',
      body: json['body'] as String? ?? '',
      referenceType: json['referenceType'] as String?,
      referenceId: json['referenceId'] as String?,
      deepLink: json['deepLink'] as String?,
      isRead: rawRead == true || rawRead == 1,
      readAt: json['readAt'] as String?,
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class NotificationsRepository {
  NotificationsRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<PaginatedResult<NotificationItemModel>> listNotifications({
    int page = 1,
    int limit = 30,
  }) {
    return _apiClient.getPaginated<NotificationItemModel>(
      ApiEndpoints.notifications,
      queryParameters: {'page': page, 'limit': limit},
      itemParser: NotificationItemModel.fromJson,
    );
  }

  Future<void> markAsRead(String publicId) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.markNotificationRead(publicId),
    );
  }
}

final notificationsRepositoryProvider = Provider<NotificationsRepository>((ref) {
  return NotificationsRepository(ref.watch(apiClientProvider));
});

final notificationsListProvider =
    FutureProvider<PaginatedResult<NotificationItemModel>>((ref) {
  return ref.watch(notificationsRepositoryProvider).listNotifications();
});
