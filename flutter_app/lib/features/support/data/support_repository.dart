import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/api_endpoints.dart';
import '../../../core/network/api_client.dart';
import '../../../core/network/api_response.dart';
import '../../../core/providers/core_providers.dart';

class SupportTicketModel {
  const SupportTicketModel({
    required this.publicId,
    required this.ticketNumber,
    required this.subject,
    required this.category,
    required this.priority,
    required this.status,
    this.orderPublicId,
    this.orderNumber,
    required this.updatedAt,
    required this.createdAt,
  });

  final String publicId;
  final String ticketNumber;
  final String subject;
  final String category;
  final String priority;
  final String status;
  final String? orderPublicId;
  final String? orderNumber;
  final String updatedAt;
  final String createdAt;

  factory SupportTicketModel.fromJson(Map<String, dynamic> json) {
    return SupportTicketModel(
      publicId: json['publicId'] as String? ?? '',
      ticketNumber: json['ticketNumber'] as String? ?? '',
      subject: json['subject'] as String? ?? '',
      category: json['category'] as String? ?? 'OTHER',
      priority: json['priority'] as String? ?? 'MEDIUM',
      status: json['status'] as String? ?? 'OPEN',
      orderPublicId: json['orderPublicId'] as String?,
      orderNumber: json['orderNumber'] as String?,
      updatedAt: json['updatedAt'] as String? ?? '',
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class SupportMessageModel {
  const SupportMessageModel({
    required this.senderType,
    required this.senderLabel,
    required this.messageBody,
    required this.createdAt,
  });

  final String senderType;
  final String senderLabel;
  final String messageBody;
  final String createdAt;

  factory SupportMessageModel.fromJson(Map<String, dynamic> json) {
    return SupportMessageModel(
      senderType: json['senderType'] as String? ?? 'SELLER',
      senderLabel: json['senderLabel'] as String? ?? 'Seller',
      messageBody: json['messageBody'] as String? ?? '',
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}

class SupportTicketDetailModel {
  const SupportTicketDetailModel({
    required this.ticket,
    required this.messages,
  });

  final SupportTicketModel ticket;
  final List<SupportMessageModel> messages;

  factory SupportTicketDetailModel.fromJson(Map<String, dynamic> json) {
    final ticketMap = (json['ticket'] as Map<String, dynamic>?) ?? json;
    final msgsRaw = (json['messages'] as List<dynamic>?) ?? const [];
    return SupportTicketDetailModel(
      ticket: SupportTicketModel.fromJson(ticketMap),
      messages: msgsRaw
          .whereType<Map<String, dynamic>>()
          .map(SupportMessageModel.fromJson)
          .toList(growable: false),
    );
  }
}

class SupportRepository {
  SupportRepository(this._apiClient);

  final ApiClient _apiClient;

  Future<PaginatedResult<SupportTicketModel>> listTickets({
    int page = 1,
    int limit = 25,
  }) {
    return _apiClient.getPaginated<SupportTicketModel>(
      ApiEndpoints.supportTickets,
      queryParameters: {'page': page, 'limit': limit},
      itemParser: SupportTicketModel.fromJson,
    );
  }

  Future<SupportTicketDetailModel> getTicketDetail(String ticketPublicId) async {
    final data = await _apiClient.get<Map<String, dynamic>>(
      ApiEndpoints.supportTicketDetail(ticketPublicId),
    );
    return SupportTicketDetailModel.fromJson(data);
  }

  Future<void> createTicket({
    required String subject,
    required String category,
    required String priority,
    String? orderPublicId,
    required String message,
  }) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.supportTickets,
      data: {
        'subject': subject.trim(),
        'category': category,
        'priority': priority,
        if (orderPublicId != null && orderPublicId.isNotEmpty)
          'orderPublicId': orderPublicId,
        'message': message.trim(),
      },
    );
  }

  Future<void> replyTicket({
    required String ticketPublicId,
    required String messageBody,
  }) async {
    await _apiClient.post<dynamic>(
      ApiEndpoints.replySupportTicket(ticketPublicId),
      data: {'messageBody': messageBody.trim()},
    );
  }
}

final supportRepositoryProvider = Provider<SupportRepository>((ref) {
  return SupportRepository(ref.watch(apiClientProvider));
});

final supportTicketsProvider =
    FutureProvider<PaginatedResult<SupportTicketModel>>((ref) {
  return ref.watch(supportRepositoryProvider).listTickets();
});

final supportTicketDetailProvider =
    FutureProvider.family<SupportTicketDetailModel, String>(
  (ref, ticketPublicId) {
    return ref.watch(supportRepositoryProvider).getTicketDetail(ticketPublicId);
  },
);
