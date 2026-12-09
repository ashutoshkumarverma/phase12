import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/currency_formatter.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../data/payment_models.dart';
import '../data/payments_repository.dart';

class PaymentsScreen extends ConsumerWidget {
  const PaymentsScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final allPaymentsAsync = ref.watch(sellerPaymentsProvider(null));

    return DefaultTabController(
      length: 3,
      child: Scaffold(
        appBar: AppBar(
          title: Text(l10n.paymentsTitle),
          bottom: TabBar(
            tabs: [
              Tab(text: l10n.completedTab),
              Tab(text: l10n.pendingTab),
              Tab(text: l10n.failedTab),
            ],
          ),
        ),
        body: allPaymentsAsync.when(
          loading: () => const ListSkeleton(itemCount: 4),
          error: (err, _) => ErrorRetryView(
            error: err,
            onRetry: () => ref.invalidate(sellerPaymentsProvider(null)),
          ),
          data: (data) {
            final completed =
                data.items.where((p) => p.status == 'COMPLETED').toList();
            final pending = data.items
                .where((p) => const {'PENDING', 'INITIATED', 'PROCESSING'}
                    .contains(p.status))
                .toList();
            final failed =
                data.items.where((p) => p.status == 'FAILED').toList();

            return Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
                  child: Row(
                    children: [
                      Expanded(
                        child: AppCard(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                l10n.totalEarnedLabel,
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                              const SizedBox(height: 4),
                              Text(
                                CurrencyFormatter.formatPaise(
                                  data.summary.completedTotalPaise,
                                ),
                                style: AppTypography.tabular(
                                  Theme.of(context)
                                      .textTheme
                                      .titleLarge!
                                      .copyWith(color: AppColors.success),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: AppCard(
                          padding: const EdgeInsets.all(14),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                l10n.pendingPaymentsLabel,
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                              const SizedBox(height: 4),
                              Text(
                                CurrencyFormatter.formatPaise(
                                  data.summary.pendingTotalPaise,
                                ),
                                style: AppTypography.tabular(
                                  Theme.of(context)
                                      .textTheme
                                      .titleLarge!
                                      .copyWith(color: AppColors.warning),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
                Expanded(
                  child: TabBarView(
                    children: [
                      _PaymentsList(items: completed),
                      _PaymentsList(items: pending),
                      _PaymentsList(items: failed),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _PaymentsList extends ConsumerWidget {
  const _PaymentsList({required this.items});

  final List<SellerPaymentModel> items;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    return RefreshIndicator(
      onRefresh: () => ref.refresh(sellerPaymentsProvider(null).future),
      child: items.isEmpty
          ? ListView(
              physics: const AlwaysScrollableScrollPhysics(),
              children: const [
                EmptyStateView(
                  icon: Icons.account_balance_wallet_outlined,
                  title: 'No Transactions in This Category',
                  description:
                      'Payouts and UTR settlement confirmations will appear here.',
                ),
              ],
            )
          : ListView.separated(
              padding: const EdgeInsets.all(16),
              physics: const AlwaysScrollableScrollPhysics(),
              itemCount: items.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final pay = items[index];
                return AppCard(
                  onTap: pay.orderPublicId != null
                      ? () => context.push('/orders/${pay.orderPublicId}')
                      : null,
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            CurrencyFormatter.formatPaise(pay.amountPaise),
                            style: AppTypography.tabular(
                              Theme.of(context).textTheme.titleLarge!,
                            ),
                          ),
                          StatusBadge(status: pay.status),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '${pay.paymentMode} • ${pay.paymentReference}'
                        '${pay.orderNumber != null ? ' • ${pay.orderNumber}' : ''}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (pay.bankName != null) ...[
                        const SizedBox(height: 4),
                        Text(
                          '${pay.bankName} (${pay.bankAccountMasked ?? ''})',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                      if (pay.utrNumber != null &&
                          pay.utrNumber!.isNotEmpty) ...[
                        const SizedBox(height: 4),
                        Text(
                          '${l10n.utrLabel}: ${pay.utrNumber}',
                          style: AppTypography.tabular(
                            Theme.of(context).textTheme.labelMedium!,
                          ),
                        ),
                      ],
                      if (pay.failureReason != null &&
                          pay.failureReason!.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Text(
                          pay.failureReason!,
                          style: Theme.of(context)
                              .textTheme
                              .bodySmall
                              ?.copyWith(color: AppColors.danger),
                        ),
                      ],
                      const SizedBox(height: 4),
                      Text(
                        DateFormatter.formatDateTime(
                          pay.paidAt ?? pay.createdAt,
                        ),
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ],
                  ),
                );
              },
            ),
    );
  }
}
