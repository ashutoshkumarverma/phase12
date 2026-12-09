import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/currency_formatter.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../data/orders_repository.dart';

class MyOrdersScreen extends ConsumerStatefulWidget {
  const MyOrdersScreen({super.key});

  @override
  ConsumerState<MyOrdersScreen> createState() => _MyOrdersScreenState();
}

class _MyOrdersScreenState extends ConsumerState<MyOrdersScreen> {
  String? _statusFilter;

  static const _filters = <(String?, String)>[
    (null, 'All'),
    ('SUBMITTED', 'Submitted'),
    ('UNDER_INITIAL_REVIEW', 'In Review'),
    ('OFFER_SENT', 'Offers'),
    ('DISPATCH_AUTHORIZED', 'Dispatch Ready'),
    ('IN_TRANSIT', 'In Transit'),
    ('UNDER_INSPECTION', 'In QC'),
    ('FINAL_OFFER_PENDING', 'Final Offer'),
    ('PURCHASE_APPROVED', 'Approved'),
    ('PAID', 'Paid'),
    ('DISPUTED', 'Disputed'),
    ('COMPLETED', 'Completed'),
    ('CANCELLED', 'Cancelled'),
  ];

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final ordersAsync = ref.watch(ordersListProvider(_statusFilter));

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.ordersTitle),
        actions: [
          IconButton(
            tooltip: 'My Shipments',
            onPressed: () => context.push('/shipments'),
            icon: const Icon(Icons.local_shipping_outlined),
          ),
        ],
      ),
      body: Column(
        children: [
          SizedBox(
            height: 48,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              scrollDirection: Axis.horizontal,
              itemCount: _filters.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, index) {
                final item = _filters[index];
                final selected = _statusFilter == item.$1;
                return ChoiceChip(
                  label: Text(item.$2),
                  selected: selected,
                  onSelected: (_) {
                    setState(() => _statusFilter = item.$1);
                  },
                );
              },
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () =>
                  ref.refresh(ordersListProvider(_statusFilter).future),
              child: ordersAsync.when(
                loading: () => const SingleChildScrollView(
                  physics: AlwaysScrollableScrollPhysics(),
                  child: ListSkeleton(itemCount: 5),
                ),
                error: (err, _) => ErrorRetryView(
                  error: err,
                  onRetry: () =>
                      ref.invalidate(ordersListProvider(_statusFilter)),
                ),
                data: (res) {
                  if (res.items.isEmpty) {
                    return ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      children: [
                        EmptyStateView(
                          icon: Icons.inventory_2_outlined,
                          title: l10n.noOrdersTitle,
                          description: l10n.noOrdersDesc,
                          actionLabel: l10n.startSellingBtn,
                          onAction: () => context.go('/sell'),
                        ),
                      ],
                    );
                  }

                  return ListView.separated(
                    padding: const EdgeInsets.all(16),
                    physics: const AlwaysScrollableScrollPhysics(),
                    itemCount: res.items.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 10),
                    itemBuilder: (context, index) {
                      final order = res.items[index];
                      final hasFinal = order.finalApprovedTotalPaise > 0;
                      return AppCard(
                        onTap: () =>
                            context.push('/orders/${order.publicId}'),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    order.orderNumber,
                                    style: AppTypography.tabular(
                                      Theme.of(context).textTheme.titleMedium!,
                                    ),
                                  ),
                                ),
                                StatusBadge(status: order.status),
                              ],
                            ),
                            const SizedBox(height: 10),
                            Row(
                              children: [
                                Icon(
                                  Icons.smartphone_outlined,
                                  size: 16,
                                  color: Theme.of(context)
                                      .textTheme
                                      .bodySmall
                                      ?.color,
                                ),
                                const SizedBox(width: 6),
                                Text(
                                  '${order.totalDeclaredDevices} ${l10n.phonesCountLabel} • ${order.orderType.replaceAll('_', ' ')}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ],
                            ),
                            const SizedBox(height: 10),
                            const Divider(height: 1),
                            const SizedBox(height: 10),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      hasFinal
                                          ? l10n.finalPriceLabel
                                          : l10n.expectedPriceLabel,
                                      style:
                                          Theme.of(context).textTheme.bodySmall,
                                    ),
                                    Text(
                                      CurrencyFormatter.formatPaise(
                                        hasFinal
                                            ? order.finalApprovedTotalPaise
                                            : order.expectedTotalPaise,
                                      ),
                                      style: AppTypography.tabular(
                                        Theme.of(context)
                                            .textTheme
                                            .titleMedium!,
                                      ),
                                    ),
                                  ],
                                ),
                                Column(
                                  crossAxisAlignment: CrossAxisAlignment.end,
                                  children: [
                                    Text(
                                      l10n.lastUpdatedLabel,
                                      style:
                                          Theme.of(context).textTheme.bodySmall,
                                    ),
                                    Text(
                                      DateFormatter.formatDateShort(
                                        order.updatedAt ?? order.submittedAt,
                                      ),
                                      style:
                                          Theme.of(context).textTheme.bodySmall,
                                    ),
                                  ],
                                ),
                              ],
                            ),
                          ],
                        ),
                      );
                    },
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}
