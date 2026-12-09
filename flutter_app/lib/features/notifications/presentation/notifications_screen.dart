import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../l10n/app_localizations.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../data/notifications_repository.dart';

class NotificationsScreen extends ConsumerWidget {
  const NotificationsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final notifsAsync = ref.watch(notificationsListProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.notificationsTitle)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(notificationsListProvider.future),
        child: notifsAsync.when(
          loading: () => const ListSkeleton(itemCount: 4),
          error: (err, _) => ErrorRetryView(
            error: err,
            onRetry: () => ref.invalidate(notificationsListProvider),
          ),
          data: (res) {
            if (res.items.isEmpty) {
              return ListView(
                children: const [
                  EmptyStateView(
                    icon: Icons.notifications_none_rounded,
                    title: 'All Caught Up',
                    description:
                        'Notifications about order updates, price offers, KYC review, and payouts will appear here.',
                  ),
                ],
              );
            }

            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: res.items.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final item = res.items[index];
                return AppCard(
                  color: item.isRead
                      ? null
                      : Theme.of(context)
                          .colorScheme
                          .primary
                          .withValues(alpha: 0.05),
                  onTap: () async {
                    if (!item.isRead) {
                      try {
                        await ref
                            .read(notificationsRepositoryProvider)
                            .markAsRead(item.publicId);
                        ref.invalidate(notificationsListProvider);
                        ref.invalidate(sellerDashboardProvider);
                      } catch (e) {
                        if (context.mounted) AppFeedback.showError(context, e);
                      }
                    }
                    if (!context.mounted) return;
                    if (item.referenceType == 'SELL_ORDER' &&
                        item.referenceId != null) {
                      context.push('/orders/${item.referenceId}');
                    } else if (item.referenceType == 'KYC') {
                      context.push('/kyc');
                    } else if (item.referenceType == 'DOCUMENT') {
                      context.go('/documents');
                    } else if (item.referenceType == 'PAYMENT') {
                      context.push('/payments');
                    }
                  },
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Container(
                        width: 10,
                        height: 10,
                        margin: const EdgeInsets.only(top: 5),
                        decoration: BoxDecoration(
                          shape: BoxShape.circle,
                          color: item.isRead
                              ? Colors.transparent
                              : Theme.of(context).colorScheme.primary,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              item.title,
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                            const SizedBox(height: 4),
                            Text(
                              item.body,
                              style: Theme.of(context).textTheme.bodyMedium,
                            ),
                            const SizedBox(height: 6),
                            Text(
                              DateFormatter.formatDateTime(item.createdAt),
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                );
              },
            );
          },
        ),
      ),
    );
  }
}
