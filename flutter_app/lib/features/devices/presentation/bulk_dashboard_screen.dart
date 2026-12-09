import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/currency_formatter.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/section_header.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/device_repository.dart';

class BulkDashboardScreen extends ConsumerStatefulWidget {
  const BulkDashboardScreen({super.key});

  @override
  ConsumerState<BulkDashboardScreen> createState() =>
      _BulkDashboardScreenState();
}

class _BulkDashboardScreenState extends ConsumerState<BulkDashboardScreen> {
  bool _exportingCsv = false;

  Future<void> _exportCsv() async {
    setState(() => _exportingCsv = true);
    try {
      await ref.read(deviceRepositoryProvider).exportSellerReportCsv();
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Seller procurement CSV report downloaded.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _exportingCsv = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final bulkAsync = ref.watch(bulkDashboardProvider);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Bulk Seller Dashboard'),
        actions: [
          IconButton(
            tooltip: 'Export CSV Report',
            onPressed: _exportingCsv ? null : _exportCsv,
            icon: _exportingCsv
                ? const SizedBox(
                    width: 18,
                    height: 18,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  )
                : const Icon(Icons.download_outlined),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(bulkDashboardProvider.future),
        child: bulkAsync.when(
          loading: () => const SingleChildScrollView(
            physics: AlwaysScrollableScrollPhysics(),
            child: ListSkeleton(itemCount: 4),
          ),
          error: (err, _) => LayoutBuilder(
            builder: (ctx, constraints) => SingleChildScrollView(
              physics: const AlwaysScrollableScrollPhysics(),
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: constraints.maxHeight),
                child: ErrorRetryView(
                  error: err,
                  onRetry: () => ref.invalidate(bulkDashboardProvider),
                ),
              ),
            ),
          ),
          data: (data) {
            final m = data.metrics;
            final b = data.deviceBreakdown;

            return ListView(
              padding: const EdgeInsets.all(16),
              physics: const AlwaysScrollableScrollPhysics(),
              children: [
                // Quick Actions Row
                Row(
                  children: [
                    Expanded(
                      child: AppButton(
                        label: 'New Bulk Excel Upload',
                        icon: Icons.upload_file_outlined,
                        onPressed: () => context.push('/sell/bulk'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: AppButton(
                        label: 'Export CSV',
                        icon: Icons.file_download_outlined,
                        variant: AppButtonVariant.secondary,
                        isLoading: _exportingCsv,
                        onPressed: _exportCsv,
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 16),

                // Bulk Metrics Grid
                GridView.count(
                  crossAxisCount: 2,
                  shrinkWrap: true,
                  physics: const NeverScrollableScrollPhysics(),
                  crossAxisSpacing: 12,
                  mainAxisSpacing: 12,
                  childAspectRatio: 1.6,
                  children: [
                    _MetricCard(
                      label: 'Total / Bulk Orders',
                      value: '${m.totalOrders} (${m.bulkOrders} bulk)',
                      subtitle: '${m.repeatOrders} repeat order(s)',
                    ),
                    _MetricCard(
                      label: 'Submitted Devices',
                      value: '${m.totalSubmittedDevices}',
                      subtitle: '${b.acceptedItems} accepted',
                    ),
                    _MetricCard(
                      label: 'Total Quoted Value',
                      value: CurrencyFormatter.formatPaise(m.totalQuotedPaise),
                      subtitle:
                          '${b.pendingOfferReviewItems} offer(s) pending',
                    ),
                    _MetricCard(
                      label: 'Total Approved Value',
                      value:
                          CurrencyFormatter.formatPaise(m.totalApprovedPaise),
                      valueColor: AppColors.success,
                      subtitle: '${b.rejectedItems} rejected',
                    ),
                  ],
                ),
                const SizedBox(height: 16),

                // Device Breakdown Strip
                AppCard(
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.spaceAround,
                    children: [
                      _BreakdownStat(
                        label: 'Total',
                        value: '${b.totalItems}',
                      ),
                      _BreakdownStat(
                        label: 'Accepted',
                        value: '${b.acceptedItems}',
                        color: AppColors.success,
                      ),
                      _BreakdownStat(
                        label: 'Offer Review',
                        value: '${b.pendingOfferReviewItems}',
                        color: AppColors.warning,
                      ),
                      _BreakdownStat(
                        label: 'Rejected',
                        value: '${b.rejectedItems}',
                        color: AppColors.danger,
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),

                // Pending Bulk Offers
                SectionHeader(
                  title: 'Pending Bulk Offers (${data.pendingOffers.length})',
                ),
                const SizedBox(height: 8),
                if (data.pendingOffers.isEmpty)
                  const AppCard(
                    child: EmptyStateView(
                      icon: Icons.local_offer_outlined,
                      title: 'No Pending Offers',
                      description:
                          'Bulk and revised offers awaiting your review will appear here.',
                    ),
                  )
                else
                  ...data.pendingOffers.map(
                    (offer) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: AppCard(
                        onTap: () =>
                            context.push('/offers/${offer.orderPublicId}'),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    '${offer.brandName} ${offer.modelName}',
                                    style:
                                        Theme.of(context).textTheme.titleSmall,
                                  ),
                                ),
                                StatusBadge(status: offer.offerStage),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              'Order ${offer.orderNumber} • IMEI ${offer.imei1}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                            const SizedBox(height: 6),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  CurrencyFormatter.formatPaise(
                                    offer.offeredAmountPaise,
                                  ),
                                  style: AppTypography.tabular(
                                    Theme.of(context)
                                        .textTheme
                                        .titleMedium!
                                        .copyWith(color: AppColors.success),
                                  ),
                                ),
                                Text(
                                  'Valid until ${DateFormatter.formatDateShort(offer.validUntil)}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),

                const SizedBox(height: 16),
                SectionHeader(
                  title:
                      'Recent Upload Batches (${data.recentBulkBatches.length})',
                ),
                const SizedBox(height: 8),
                if (data.recentBulkBatches.isEmpty)
                  const AppCard(
                    child: EmptyStateView(
                      icon: Icons.table_chart_outlined,
                      title: 'No Upload Batches',
                      description:
                          'Upload a bulk Excel or CSV sheet to see batch history.',
                    ),
                  )
                else
                  ...data.recentBulkBatches.map(
                    (batch) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: AppCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    batch.filename,
                                    style:
                                        Theme.of(context).textTheme.titleSmall,
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                                StatusBadge(status: batch.status),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${batch.validRows}/${batch.totalRows} valid • ${batch.errorRows} error(s) • ${DateFormatter.formatDateTime(batch.createdAt)}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),

                const SizedBox(height: 16),
                SectionHeader(
                  title: 'Recent Orders (${data.recentOrders.length})',
                ),
                const SizedBox(height: 8),
                if (data.recentOrders.isEmpty)
                  const AppCard(
                    child: EmptyStateView(
                      icon: Icons.inventory_2_outlined,
                      title: 'No Orders Yet',
                      description: 'Bulk and repeat sell orders appear here.',
                    ),
                  )
                else
                  ...data.recentOrders.map(
                    (o) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: AppCard(
                        onTap: () => context.push('/orders/${o.publicId}'),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    o.orderNumber,
                                    style: AppTypography.tabular(
                                      Theme.of(context).textTheme.titleMedium!,
                                    ),
                                  ),
                                ),
                                if (o.isRepeatOrder) ...[
                                  const StatusBadge(status: 'REPEAT'),
                                  const SizedBox(width: 6),
                                ],
                                StatusBadge(status: o.status),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  '${o.totalDevices} devices • ${o.submissionType} • ${o.fulfillmentMode.replaceAll('_', ' ')}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                                Text(
                                  CurrencyFormatter.formatPaise(
                                    o.finalApprovedTotalPaise > 0
                                        ? o.finalApprovedTotalPaise
                                        : o.totalInitialQuotePaise,
                                  ),
                                  style: AppTypography.tabular(
                                    Theme.of(context).textTheme.titleSmall!,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 4),
                            Text(
                              DateFormatter.formatDateTime(o.createdAt),
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ),
                    ),
                  ),
                const SizedBox(height: 24),
              ],
            );
          },
        ),
      ),
    );
  }
}

class _MetricCard extends StatelessWidget {
  const _MetricCard({
    required this.label,
    required this.value,
    this.subtitle,
    this.valueColor,
  });

  final String label;
  final String value;
  final String? subtitle;
  final Color? valueColor;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      padding: const EdgeInsets.all(14),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Text(
            label,
            style: Theme.of(context).textTheme.bodySmall,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                value,
                style: AppTypography.tabular(
                  Theme.of(context)
                      .textTheme
                      .titleMedium!
                      .copyWith(color: valueColor),
                ),
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
              ),
              if (subtitle != null)
                Text(
                  subtitle!,
                  style: Theme.of(context).textTheme.bodySmall,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _BreakdownStat extends StatelessWidget {
  const _BreakdownStat({
    required this.label,
    required this.value,
    this.color,
  });

  final String label;
  final String value;
  final Color? color;

  @override
  Widget build(BuildContext context) {
    return Column(
      children: [
        Text(
          value,
          style: AppTypography.tabular(
            Theme.of(context).textTheme.titleLarge!.copyWith(color: color),
          ),
        ),
        const SizedBox(height: 2),
        Text(label, style: Theme.of(context).textTheme.bodySmall),
      ],
    );
  }
}
