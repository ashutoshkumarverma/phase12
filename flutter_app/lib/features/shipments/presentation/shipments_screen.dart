import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/shipment_models.dart';
import '../data/shipment_repository.dart';

class ShipmentsScreen extends ConsumerWidget {
  const ShipmentsScreen({super.key});

  Future<void> _openTrackingUrl(BuildContext context, String url) async {
    final uri = Uri.parse(url);
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
      if (context.mounted) {
        AppFeedback.showError(context, 'Unable to open courier tracking URL.');
      }
    }
  }

  void _showTimelineSheet(BuildContext context, ShipmentModel shipment) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (_) => _ShipmentTimelineSheet(
        shipmentPublicId: shipment.publicId,
        shipmentNumber: shipment.shipmentNumber,
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final shipmentsAsync = ref.watch(myShipmentsProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('My Shipments & Dispatches')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(myShipmentsProvider.future),
        child: shipmentsAsync.when(
          loading: () => const SingleChildScrollView(
            physics: AlwaysScrollableScrollPhysics(),
            child: ListSkeleton(itemCount: 4),
          ),
          error: (err, _) => ErrorRetryView(
            error: err,
            onRetry: () => ref.invalidate(myShipmentsProvider),
          ),
          data: (res) {
            if (res.items.isEmpty) {
              return ListView(
                physics: const AlwaysScrollableScrollPhysics(),
                children: const [
                  EmptyStateView(
                    icon: Icons.local_shipping_outlined,
                    title: 'No Shipments Yet',
                    description:
                        'Once you accept a price offer and create a dispatch, tracking milestones appear here.',
                  ),
                ],
              );
            }

            return ListView.separated(
              padding: const EdgeInsets.all(16),
              physics: const AlwaysScrollableScrollPhysics(),
              itemCount: res.items.length,
              separatorBuilder: (_, __) => const SizedBox(height: 12),
              itemBuilder: (context, index) {
                final s = res.items[index];
                return AppCard(
                  onTap: () => _showTimelineSheet(context, s),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            s.shipmentNumber,
                            style: AppTypography.tabular(
                              Theme.of(context).textTheme.titleMedium!,
                            ),
                          ),
                          StatusBadge(status: s.status),
                        ],
                      ),
                      const SizedBox(height: 6),
                      if (s.orderNumber != null)
                        Text(
                          'Order ${s.orderNumber} • ${s.packageCount} pkg(s) • ${s.deviceCount} device(s)',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      const SizedBox(height: 4),
                      Text(
                        '${s.shipmentMode.replaceAll('_', ' ')}'
                        '${s.courierName != null ? ' • ${s.courierName}' : ''}'
                        '${s.awbNumber != null ? ' • AWB ${s.awbNumber}' : ''}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (s.originLabel != null && s.destinationLabel != null)
                        Padding(
                          padding: const EdgeInsets.only(top: 4),
                          child: Text(
                            'Route: ${s.originLabel} → ${s.destinationLabel}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                      if (s.expectedDeliveryAt != null) ...[
                        const SizedBox(height: 4),
                        Text(
                          'Expected Delivery: ${DateFormatter.formatDateTime(s.expectedDeliveryAt!)}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                      if (s.trackingEvents.isNotEmpty) ...[
                        const SizedBox(height: 10),
                        const Divider(height: 1),
                        const SizedBox(height: 8),
                        ...s.trackingEvents.take(3).map(
                              (ev) => Padding(
                                padding: const EdgeInsets.only(bottom: 4),
                                child: Row(
                                  children: [
                                    const Icon(
                                      Icons.fiber_manual_record,
                                      size: 8,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        '${ev.eventDescription} (${DateFormatter.formatDateTime(ev.occurredAt)})',
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                      ],
                      const SizedBox(height: 10),
                      Row(
                        children: [
                          Expanded(
                            child: AppButton(
                              label: 'Timeline & Sync',
                              variant: AppButtonVariant.secondary,
                              icon: Icons.timeline_rounded,
                              onPressed: () => _showTimelineSheet(context, s),
                            ),
                          ),
                          if (s.trackingUrl != null &&
                              s.trackingUrl!.isNotEmpty) ...[
                            const SizedBox(width: 8),
                            Expanded(
                              child: AppButton(
                                label: 'Track Carrier',
                                variant: AppButtonVariant.secondary,
                                icon: Icons.open_in_new_rounded,
                                onPressed: () =>
                                    _openTrackingUrl(context, s.trackingUrl!),
                              ),
                            ),
                          ] else if (s.orderPublicId != null) ...[
                            const SizedBox(width: 8),
                            Expanded(
                              child: AppButton(
                                label: 'View Order',
                                variant: AppButtonVariant.secondary,
                                icon: Icons.receipt_long_outlined,
                                onPressed: () =>
                                    context.push('/orders/${s.orderPublicId}'),
                              ),
                            ),
                          ],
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
    );
  }
}

class _ShipmentTimelineSheet extends ConsumerStatefulWidget {
  const _ShipmentTimelineSheet({
    required this.shipmentPublicId,
    required this.shipmentNumber,
  });

  final String shipmentPublicId;
  final String shipmentNumber;

  @override
  ConsumerState<_ShipmentTimelineSheet> createState() =>
      _ShipmentTimelineSheetState();
}

class _ShipmentTimelineSheetState
    extends ConsumerState<_ShipmentTimelineSheet> {
  bool _syncing = false;

  Future<void> _sync() async {
    setState(() => _syncing = true);
    try {
      final res = await ref
          .read(shipmentRepositoryProvider)
          .syncTracking(widget.shipmentPublicId);
      ref.invalidate(shipmentTimelineProvider(widget.shipmentPublicId));
      ref.invalidate(myShipmentsProvider);
      if (mounted) {
        final msg = res['message'] as String? ?? 'Tracking check completed.';
        AppFeedback.showSuccess(context, msg);
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _syncing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final timelineAsync =
        ref.watch(shipmentTimelineProvider(widget.shipmentPublicId));

    return DraggableScrollableSheet(
      expand: false,
      initialChildSize: 0.72,
      minChildSize: 0.45,
      maxChildSize: 0.92,
      builder: (_, scrollCtrl) => Padding(
        padding: const EdgeInsets.all(20),
        child: timelineAsync.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => ErrorRetryView(
            error: e,
            onRetry: () => ref
                .invalidate(shipmentTimelineProvider(widget.shipmentPublicId)),
          ),
          data: (detail) => ListView(
            controller: scrollCtrl,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text(
                    detail.shipmentNumber,
                    style: AppTypography.tabular(
                      Theme.of(context).textTheme.titleLarge!,
                    ),
                  ),
                  StatusBadge(status: detail.status),
                ],
              ),
              const SizedBox(height: 6),
              if (detail.originLabel != null && detail.destinationLabel != null)
                Text(
                  '${detail.originLabel} → ${detail.destinationLabel}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              Text(
                '${detail.packageCount} pkg(s) • ${detail.deviceCount} device(s)'
                '${detail.courierName != null ? ' • ${detail.courierName}' : ''}'
                '${detail.awbNumber != null ? ' • AWB ${detail.awbNumber}' : ''}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
              AppButton(
                label: 'Sync Carrier Tracking',
                icon: Icons.sync_rounded,
                variant: AppButtonVariant.secondary,
                isLoading: _syncing,
                onPressed: _sync,
              ),
              const SizedBox(height: 16),
              Text(
                'Shipment Status Timeline',
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 10),
              if (detail.trackingEvents.isEmpty)
                const Text('No tracking milestones recorded yet.')
              else
                ...detail.trackingEvents.asMap().entries.map((entry) {
                  final i = entry.key;
                  final ev = entry.value;
                  final isFirst = i == 0;
                  return Padding(
                    padding: const EdgeInsets.only(bottom: 12),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Container(
                          width: 10,
                          height: 10,
                          margin: const EdgeInsets.only(top: 5),
                          decoration: BoxDecoration(
                            color: isFirst
                                ? Theme.of(context).colorScheme.primary
                                : AppColors.success,
                            shape: BoxShape.circle,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '${ev.eventCode.replaceAll('_', ' ')} — ${ev.eventDescription}',
                                style: Theme.of(context).textTheme.titleSmall,
                              ),
                              if (ev.location != null)
                                Text(
                                  ev.location!,
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              Text(
                                '${DateFormatter.formatDateTime(ev.occurredAt)}${ev.confirmationSource != null ? ' • ${ev.confirmationSource!.replaceAll('_', ' ')}' : ''}',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  );
                }),
            ],
          ),
        ),
      ),
    );
  }
}
