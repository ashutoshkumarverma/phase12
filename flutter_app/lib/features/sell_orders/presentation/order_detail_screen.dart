import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/currency_formatter.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/section_header.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../../devices/data/device_models.dart';
import '../../devices/data/device_repository.dart';
import '../../shipments/presentation/dispatch_shipment_sheet.dart';
import '../data/order_models.dart';
import '../data/orders_repository.dart';

class OrderDetailScreen extends ConsumerWidget {
  const OrderDetailScreen({super.key, required this.orderPublicId});

  final String orderPublicId;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final detailAsync = ref.watch(orderDetailProvider(orderPublicId));

    return Scaffold(
      appBar: AppBar(title: Text(l10n.orderDetailsTitle)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(orderDetailProvider(orderPublicId).future),
        child: detailAsync.when(
          loading: () => const SingleChildScrollView(
            physics: AlwaysScrollableScrollPhysics(),
            child: ListSkeleton(itemCount: 4),
          ),
          error: (err, _) => ErrorRetryView(
            error: err,
            onRetry: () => ref.invalidate(orderDetailProvider(orderPublicId)),
          ),
          data: (order) => _OrderDetailBody(order: order),
        ),
      ),
    );
  }
}

class _OrderDetailBody extends ConsumerStatefulWidget {
  const _OrderDetailBody({required this.order});

  final OrderDetailModel order;

  @override
  ConsumerState<_OrderDetailBody> createState() => _OrderDetailBodyState();
}

class _OrderDetailBodyState extends ConsumerState<_OrderDetailBody> {
  bool _actionLoading = false;

  Future<void> _handleCancelOrder() async {
    final reasonCtrl = TextEditingController();
    final reason = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Cancel Sell Order'),
        content: TextField(
          controller: reasonCtrl,
          minLines: 2,
          maxLines: 4,
          decoration: const InputDecoration(
            labelText: 'Cancellation reason',
            hintText: 'Explain why you are cancelling this sell order',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Keep Order'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: AppColors.danger,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.of(ctx).pop(reasonCtrl.text.trim()),
            child: const Text('Cancel Order'),
          ),
        ],
      ),
    );
    reasonCtrl.dispose();

    if (reason == null) return;
    if (reason.length < 4) {
      if (mounted) {
        AppFeedback.showError(
          context,
          'Please enter a cancellation reason (at least 4 characters).',
        );
      }
      return;
    }

    setState(() => _actionLoading = true);
    try {
      await ref.read(ordersRepositoryProvider).cancelOrder(
            orderPublicId: widget.order.publicId,
            reason: reason,
            expectedVersion: widget.order.version,
          );
      ref.invalidate(orderDetailProvider(widget.order.publicId));
      ref.invalidate(ordersListProvider(null));
      ref.invalidate(sellerDashboardProvider);
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Order cancelled and IMEI locks released.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _actionLoading = false);
    }
  }

  Future<void> _handleRaiseDispute() async {
    String disputeType = 'PRICING_MISMATCH';
    String? selectedItemId;
    final reasonCtrl = TextEditingController();

    final submitted = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: const Text('Raise Order Dispute'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                DropdownButtonFormField<String>(
                  initialValue: disputeType,
                  decoration: const InputDecoration(labelText: 'Dispute Type'),
                  items: const [
                    DropdownMenuItem(
                      value: 'PRICING_MISMATCH',
                      child: Text('Pricing Mismatch'),
                    ),
                    DropdownMenuItem(
                      value: 'INSPECTION_DISPUTE',
                      child: Text('Inspection Findings Dispute'),
                    ),
                    DropdownMenuItem(
                      value: 'REJECTION_DISPUTE',
                      child: Text('Device Rejection Dispute'),
                    ),
                    DropdownMenuItem(
                      value: 'RETURN_ISSUE',
                      child: Text('Return Delivery Issue'),
                    ),
                    DropdownMenuItem(
                      value: 'PAYMENT_DISPUTE',
                      child: Text('Payment Settlement Issue'),
                    ),
                    DropdownMenuItem(
                      value: 'OTHER',
                      child: Text('Other'),
                    ),
                  ],
                  onChanged: (v) {
                    if (v != null) setDialogState(() => disputeType = v);
                  },
                ),
                const SizedBox(height: 12),
                DropdownButtonFormField<String?>(
                  initialValue: selectedItemId,
                  decoration: const InputDecoration(
                    labelText: 'Affected Device (Optional)',
                  ),
                  items: [
                    const DropdownMenuItem<String?>(
                      value: null,
                      child: Text('Entire Order'),
                    ),
                    ...widget.order.items.map(
                      (i) => DropdownMenuItem<String?>(
                        value: i.itemPublicId,
                        child: Text(
                          '${i.title} (${i.imei1})',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ),
                  ],
                  onChanged: (v) => setDialogState(() => selectedItemId = v),
                ),
                const SizedBox(height: 12),
                TextField(
                  controller: reasonCtrl,
                  minLines: 3,
                  maxLines: 5,
                  decoration: const InputDecoration(
                    labelText: 'Dispute Details',
                    hintText: 'Describe the issue clearly for our review team',
                  ),
                ),
              ],
            ),
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Cancel'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Submit Dispute'),
            ),
          ],
        ),
      ),
    );

    final reason = reasonCtrl.text.trim();
    reasonCtrl.dispose();
    if (submitted != true || !mounted) return;
    if (reason.length < 5) {
      AppFeedback.showError(
        context,
        'Please describe your dispute in at least 5 characters.',
      );
      return;
    }

    setState(() => _actionLoading = true);
    try {
      final res = await ref.read(ordersRepositoryProvider).raiseDispute(
            orderPublicId: widget.order.publicId,
            itemPublicId: selectedItemId,
            disputeType: disputeType,
            reason: reason,
          );
      ref.invalidate(orderDetailProvider(widget.order.publicId));
      if (mounted) {
        final ticketNo = res['ticketNumber'] as String? ?? '';
        AppFeedback.showSuccess(
          context,
          'Dispute submitted${ticketNo.isNotEmpty ? ' (Ticket $ticketNo)' : ''}.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _actionLoading = false);
    }
  }

  Future<void> _handleRepeatOrder() async {
    setState(() => _actionLoading = true);
    List<SellerDeviceDetailModel> draftDevices = const [];
    try {
      final res =
          await ref.read(deviceRepositoryProvider).listMyDevices(limit: 50);
      draftDevices = res.items
          .where((d) => d.status == 'DRAFT')
          .toList(growable: false);
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
      if (mounted) setState(() => _actionLoading = false);
      return;
    } finally {
      if (mounted) setState(() => _actionLoading = false);
    }

    if (!mounted) return;

    if (draftDevices.isEmpty) {
      final registerNow = await showDialog<bool>(
        context: context,
        builder: (ctx) => AlertDialog(
          title: const Text('No Draft Devices Ready'),
          content: const Text(
            'Repeat orders let you reuse this order\'s fulfillment setup with newly registered draft devices. Register a phone first to include it in a repeat order.',
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: const Text('Close'),
            ),
            ElevatedButton(
              onPressed: () => Navigator.of(ctx).pop(true),
              child: const Text('Register Phone'),
            ),
          ],
        ),
      );
      if (registerNow == true && mounted) {
        context.go('/sell');
      }
      return;
    }

    final selectedIds = <String>{draftDevices.first.publicId};
    String fulfillmentMode = widget.order.fulfillmentMode;
    final notesCtrl = TextEditingController();

    final confirmed = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setSheetState) => SafeArea(
          child: Padding(
            padding: EdgeInsets.fromLTRB(
              16,
              16,
              16,
              MediaQuery.of(ctx).viewInsets.bottom + 16,
            ),
            child: SingleChildScrollView(
              child: Column(
                mainAxisSize: MainAxisSize.min,
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Create Repeat Order from ${widget.order.orderNumber}',
                    style: Theme.of(ctx).textTheme.titleLarge,
                  ),
                  const SizedBox(height: 6),
                  Text(
                    'Select draft device(s) to bundle into a repeat order.',
                    style: Theme.of(ctx).textTheme.bodySmall,
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: fulfillmentMode,
                    decoration: const InputDecoration(
                      labelText: 'Fulfillment Mode',
                    ),
                    items: const [
                      DropdownMenuItem(
                        value: 'CHECKPOINT_DROP',
                        child: Text('Checkpoint Drop'),
                      ),
                      DropdownMenuItem(
                        value: 'COURIER_PICKUP',
                        child: Text('Courier Pickup'),
                      ),
                      DropdownMenuItem(
                        value: 'SELF_SHIP',
                        child: Text('Self Ship'),
                      ),
                    ],
                    onChanged: (val) {
                      if (val != null) {
                        setSheetState(() => fulfillmentMode = val);
                      }
                    },
                  ),
                  const SizedBox(height: 10),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxHeight: 220),
                    child: ListView(
                      shrinkWrap: true,
                      children: draftDevices
                          .map(
                            (d) => CheckboxListTile(
                              contentPadding: EdgeInsets.zero,
                              value: selectedIds.contains(d.publicId),
                              onChanged: (checked) {
                                setSheetState(() {
                                  if (checked == true) {
                                    selectedIds.add(d.publicId);
                                  } else {
                                    selectedIds.remove(d.publicId);
                                  }
                                });
                              },
                              title: Text(d.displayLabel),
                              subtitle: Text('IMEI: ${d.imei1}'),
                            ),
                          )
                          .toList(),
                    ),
                  ),
                  const SizedBox(height: 10),
                  TextField(
                    controller: notesCtrl,
                    decoration: const InputDecoration(
                      labelText: 'Seller Remarks (Optional)',
                    ),
                  ),
                  const SizedBox(height: 14),
                  AppButton(
                    label: 'Create Repeat Order (${selectedIds.length})',
                    onPressed: selectedIds.isEmpty
                        ? null
                        : () => Navigator.of(ctx).pop(true),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );

    final notes = notesCtrl.text.trim();
    notesCtrl.dispose();
    if (confirmed != true || selectedIds.isEmpty || !mounted) return;

    setState(() => _actionLoading = true);
    try {
      final created = await ref.read(ordersRepositoryProvider).createRepeatOrder(
            sourceOrderPublicId: widget.order.publicId,
            devicePublicIds: selectedIds.toList(growable: false),
            fulfillmentMode: fulfillmentMode,
            pickupAddressPublicId: widget.order.pickupAddress?.publicId,
            assignedCheckpointPublicId:
                widget.order.assignedCheckpoint?.publicId,
            sellerNotes: notes,
          );
      ref.invalidate(ordersListProvider);
      ref.invalidate(sellerDashboardProvider);
      ref.invalidate(bulkDashboardProvider);
      if (!mounted) return;
      final newPublicId = created['publicId'] as String? ?? '';
      final newOrderNumber = created['orderNumber'] as String? ?? '';
      AppFeedback.showSuccess(
        context,
        'Repeat order ${newOrderNumber.isNotEmpty ? newOrderNumber : ''} created!',
      );
      if (newPublicId.isNotEmpty) {
        context.push('/orders/$newPublicId');
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _actionLoading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final order = widget.order;
    final l10n = AppLocalizations.of(context);

    return ListView(
      padding: const EdgeInsets.all(16),
      physics: const AlwaysScrollableScrollPhysics(),
      children: [
        // Order Summary Card
        AppCard(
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
                        Theme.of(context).textTheme.titleLarge!,
                      ),
                    ),
                  ),
                  StatusBadge(status: order.status),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                '${order.orderType.replaceAll('_', ' ')} • ${order.fulfillmentMode.replaceAll('_', ' ')} • v${order.version}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              if (order.dispatchAuthorizedAt != null) ...[
                const SizedBox(height: 4),
                Text(
                  'Dispatch authorized: ${DateFormatter.formatDateTime(order.dispatchAuthorizedAt!)}',
                  style: Theme.of(context)
                      .textTheme
                      .bodySmall
                      ?.copyWith(color: AppColors.success),
                ),
              ],
              if (order.cancelledAt != null) ...[
                const SizedBox(height: 4),
                Text(
                  'Cancelled: ${order.cancellationReason ?? 'Cancelled by seller'}',
                  style: Theme.of(context)
                      .textTheme
                      .bodySmall
                      ?.copyWith(color: AppColors.danger),
                ),
              ],
              const SizedBox(height: 12),
              const Divider(height: 1),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: _PriceStat(
                      label: l10n.expectedPriceLabel,
                      amountPaise: order.expectedTotalPaise,
                    ),
                  ),
                  if (order.sellerExpectedTotalPaise != null)
                    Expanded(
                      child: _PriceStat(
                        label: 'Your Expected',
                        amountPaise: order.sellerExpectedTotalPaise,
                      ),
                    ),
                  Expanded(
                    child: _PriceStat(
                      label: l10n.finalPriceLabel,
                      amountPaise: order.finalApprovedTotalPaise > 0
                          ? order.finalApprovedTotalPaise
                          : null,
                    ),
                  ),
                ],
              ),
              if (order.priceDisclaimer != null &&
                  order.priceDisclaimer!.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  order.priceDisclaimer!,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ],
          ),
        ),
        const SizedBox(height: 12),

        // Action Banners
        if (order.hasPendingOffers)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: AppCard(
              color: AppColors.warning.withValues(alpha: 0.08),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(
                        Icons.local_offer_outlined,
                        color: AppColors.warning,
                      ),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          'Price Offer Available for Review',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  AppButton(
                    label: 'Review, Clarify & Respond to Offers',
                    onPressed: () async {
                      await context.push('/offers/${order.publicId}');
                      ref.invalidate(orderDetailProvider(order.publicId));
                    },
                  ),
                ],
              ),
            ),
          ),

        if (order.offers.isNotEmpty && !order.hasPendingOffers)
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: AppButton(
              label: 'View Offer & Pricing History (${order.offers.length})',
              variant: AppButtonVariant.secondary,
              icon: Icons.receipt_long_outlined,
              onPressed: () => context.push('/offers/${order.publicId}'),
            ),
          ),

        if (order.unshippedAcceptedItems.isNotEmpty &&
            order.status != 'CANCELLED' &&
            order.status != 'REJECTED')
          Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: AppButton(
              label: order.shipments.isEmpty
                  ? l10n.dispatchDevicesBtn
                  : 'Create Another Shipment (${order.unshippedAcceptedItems.length} left)',
              icon: Icons.local_shipping_outlined,
              onPressed: () async {
                final created = await showDispatchShipmentSheet(
                  context: context,
                  order: order,
                );
                if (created == true) {
                  ref.invalidate(orderDetailProvider(order.publicId));
                }
              },
            ),
          ),

        // Assigned Checkpoint or Pickup Address
        if (order.assignedCheckpoint != null) ...[
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text(
                      l10n.checkpointTitle,
                      style: Theme.of(context).textTheme.labelMedium,
                    ),
                    StatusBadge(
                      status: order.assignedCheckpoint!.confirmedAt != null
                          ? 'CONFIRMED'
                          : 'PENDING',
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  '${order.assignedCheckpoint!.name} (${order.assignedCheckpoint!.code})',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 4),
                Text(
                  order.assignedCheckpoint!.fullAddress,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 4),
                Text(
                  'Order Ref: ${order.orderNumber} • Hours: ${order.assignedCheckpoint!.operatingHours} • Phone: ${order.assignedCheckpoint!.phone}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                if (order.assignedCheckpoint!.geoDistanceKm != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    'Distance: ~${order.assignedCheckpoint!.geoDistanceKm!.toStringAsFixed(1)} km from pickup PIN',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
                if (order.assignedCheckpoint!.instructions != null &&
                    order.assignedCheckpoint!.instructions!.isNotEmpty) ...[
                  const SizedBox(height: 8),
                  Container(
                    width: double.infinity,
                    padding: const EdgeInsets.all(8),
                    decoration: BoxDecoration(
                      color: Theme.of(context)
                          .colorScheme
                          .surfaceContainerHighest
                          .withValues(alpha: 0.4),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      'Submission Instructions: ${order.assignedCheckpoint!.instructions!}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ),
                ],
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: AppButton(
                        label: 'Map Location',
                        variant: AppButtonVariant.secondary,
                        icon: Icons.map_outlined,
                        onPressed: () async {
                          final rawUrl = order.assignedCheckpoint!.mapUrl ??
                              'https://www.openstreetmap.org/search?query=${Uri.encodeComponent('${order.assignedCheckpoint!.name}, ${order.assignedCheckpoint!.fullAddress}')}';
                          await launchUrl(
                            Uri.parse(rawUrl),
                            mode: LaunchMode.externalApplication,
                          );
                        },
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: AppButton(
                        label: order.assignedCheckpoint!.confirmedAt != null
                            ? 'Change Hub'
                            : 'Confirm Hub',
                        icon: Icons.verified_outlined,
                        onPressed: () async {
                          final pin = order.pickupAddress?.pincode ??
                              order.assignedCheckpoint!.pincode;
                          final updated = await context.push(
                            '/checkpoints?orderId=${order.publicId}&pincode=$pin',
                          );
                          if (updated == true) {
                            ref.invalidate(orderDetailProvider(order.publicId));
                          }
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
        ] else if (order.pickupAddress != null) ...[
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.selectAddressLabel,
                  style: Theme.of(context).textTheme.labelMedium,
                ),
                const SizedBox(height: 4),
                Text(
                  order.pickupAddress!.singleLine,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 10),
                AppButton(
                  label: 'Find & Confirm Nearest Checkpoint',
                  variant: AppButtonVariant.secondary,
                  icon: Icons.location_searching_rounded,
                  onPressed: () async {
                    final updated = await context.push(
                      '/checkpoints?orderId=${order.publicId}&pincode=${order.pickupAddress!.pincode}',
                    );
                    if (updated == true) {
                      ref.invalidate(orderDetailProvider(order.publicId));
                    }
                  },
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),
        ],

        // Devices in Order
        SectionHeader(title: l10n.devicesInOrderTitle),
        const SizedBox(height: 8),
        ...order.items.map((item) {
          final itemInspections = order.inspections
              .where((i) => i.itemPublicId == item.itemPublicId)
              .toList(growable: false);
          final itemRejection = order.deviceRejections
              .where((r) => r.itemPublicId == item.itemPublicId)
              .toList(growable: false);
          final itemOffers = order.offers
              .where((o) => o.itemPublicId == item.itemPublicId)
              .toList(growable: false);
          final latestOffer = itemOffers.isNotEmpty ? itemOffers.first : null;

          return Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: AppCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          item.title,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                      ),
                      StatusBadge(status: item.itemStatus),
                    ],
                  ),
                  if (item.reviewStatus != null) ...[
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        Text(
                          'Initial Review: ',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        StatusBadge(status: item.reviewStatus!),
                      ],
                    ),
                  ],
                  const SizedBox(height: 4),
                  Text(
                    '${item.specs} • Declared Grade ${item.declaredConditionGrade.replaceAll('_', ' ')}'
                    '${item.networkCompatibility != null ? ' • ${item.networkCompatibility}' : ''}',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    'IMEI: ${item.imei1}'
                    '${item.imei2 != null ? ' • IMEI 2: ${item.imei2}' : ''}'
                    '${item.serialNumber != null ? ' • SN: ${item.serialNumber}' : ''}',
                    style: AppTypography.tabular(
                      Theme.of(context).textTheme.bodySmall!,
                    ),
                  ),
                  if (item.investigationReason != null &&
                      item.investigationReason!.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.warning.withValues(alpha: 0.1),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        'Under Further Investigation: ${item.investigationReason!}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                  ],
                  if (item.isSuspicious) ...[
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.danger.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        'Verification Hold: ${item.suspiciousReason ?? "Flagged for additional review"}',
                        style: Theme.of(context)
                            .textTheme
                            .bodySmall
                            ?.copyWith(color: AppColors.danger),
                      ),
                    ),
                  ],
                  if (item.reviewRemarks != null &&
                      item.reviewRemarks!.isNotEmpty) ...[
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.warning.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        'Reviewer Note: ${item.reviewRemarks!}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                  ],
                  if (item.reviewStatus == 'ADDITIONAL_INFO_REQUESTED') ...[
                    const SizedBox(height: 10),
                    AppButton(
                      label: 'Update Info / Upload Photos',
                      icon: Icons.edit_note_rounded,
                      onPressed: () async {
                        final updated = await context.push(
                          '/sell?editDeviceId=${item.devicePublicId}',
                        );
                        if (updated == true) {
                          ref.invalidate(orderDetailProvider(order.publicId));
                        }
                      },
                    ),
                  ],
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
                            '${l10n.initialOfferLabel}: ${CurrencyFormatter.formatPaise(item.initialQuotePaise)}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          if (item.sellerExpectedPricePaise != null)
                            Text(
                              'Your Expected: ${CurrencyFormatter.formatPaise(item.sellerExpectedPricePaise!)}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                        ],
                      ),
                      Text(
                        'Current: ${CurrencyFormatter.formatPaise(item.approvedPricePaise > 0 ? item.approvedPricePaise : item.currentOfferPaise)}',
                        style: AppTypography.tabular(
                          Theme.of(context).textTheme.titleSmall!,
                        ),
                      ),
                    ],
                  ),
                  if (latestOffer != null &&
                      (latestOffer.remarks != null ||
                          latestOffer.pricingBreakdown != null)) ...[
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: Theme.of(context)
                            .colorScheme
                            .surfaceContainerHighest
                            .withValues(alpha: 0.35),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Latest Offer Explanation (${latestOffer.offerStage.replaceAll('_', ' ')})',
                            style: Theme.of(context).textTheme.labelSmall,
                          ),
                          if (latestOffer.remarks != null &&
                              latestOffer.remarks!.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 2),
                              child: Text(
                                latestOffer.remarks!,
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ),
                          if (latestOffer.pricingBreakdown != null &&
                              latestOffer
                                  .pricingBreakdown!.deductions.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Wrap(
                                spacing: 6,
                                runSpacing: 4,
                                children: latestOffer
                                    .pricingBreakdown!.deductions
                                    .map(
                                      (d) => Container(
                                        padding: const EdgeInsets.symmetric(
                                          horizontal: 6,
                                          vertical: 2,
                                        ),
                                        decoration: BoxDecoration(
                                          color: AppColors.danger
                                              .withValues(alpha: 0.1),
                                          borderRadius:
                                              BorderRadius.circular(4),
                                        ),
                                        child: Text(
                                          '${d.label}: -${CurrencyFormatter.formatPaise(d.amountPaise)}',
                                          style: Theme.of(context)
                                              .textTheme
                                              .bodySmall
                                              ?.copyWith(fontSize: 11),
                                        ),
                                      ),
                                    )
                                    .toList(),
                              ),
                            ),
                        ],
                      ),
                    ),
                  ],
                  if (item.purchaseNumber != null) ...[
                    const SizedBox(height: 8),
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(8),
                      decoration: BoxDecoration(
                        color: AppColors.success.withValues(alpha: 0.08),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                'Purchase ${item.purchaseNumber}',
                                style: Theme.of(context).textTheme.labelMedium,
                              ),
                              Text(
                                'Net Payable: ${CurrencyFormatter.formatPaise(item.purchasedNetPayablePaise ?? item.purchasedFinalPricePaise ?? 0)}',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                            ],
                          ),
                          Text(
                            'Paid: ${CurrencyFormatter.formatPaise(item.paidAmountPaise)}',
                            style: AppTypography.tabular(
                              Theme.of(context)
                                  .textTheme
                                  .labelLarge!
                                  .copyWith(color: AppColors.success),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  if (itemInspections.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    _InspectionResultCard(
                      item: item,
                      inspection: itemInspections.first,
                    ),
                  ],
                  if (itemRejection.isNotEmpty) ...[
                    const SizedBox(height: 10),
                    _DeviceRejectionCard(rejection: itemRejection.first),
                  ],
                ],
              ),
            ),
          );
        }),

        // Disputes Section
        if (order.disputes.isNotEmpty) ...[
          const SizedBox(height: 12),
          const SectionHeader(title: 'Disputes & Escalations'),
          const SizedBox(height: 8),
          ...order.disputes.map(
            (d) => Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: AppCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          d.disputeType.replaceAll('_', ' '),
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        StatusBadge(status: d.status),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      d.reason,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    if (d.ticketNumber != null) ...[
                      const SizedBox(height: 4),
                      Text(
                        'Support Ticket: ${d.ticketNumber}',
                        style: AppTypography.tabular(
                          Theme.of(context).textTheme.bodySmall!,
                        ),
                      ),
                    ],
                    if (d.resolutionNotes != null &&
                        d.resolutionNotes!.isNotEmpty) ...[
                      const SizedBox(height: 6),
                      Text(
                        'Resolution: ${d.resolutionNotes!}',
                        style: Theme.of(context).textTheme.bodySmall?.copyWith(
                              color: AppColors.success,
                              fontWeight: FontWeight.w600,
                            ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ],

        // Shipments Section
        if (order.shipments.isNotEmpty) ...[
          const SizedBox(height: 12),
          SectionHeader(
              title: 'Shipments & Dispatch (${order.shipments.length})'),
          const SizedBox(height: 8),
          ...order.shipments.map(
            (s) => Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: AppCard(
                onTap: () => context.push('/shipments'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Expanded(
                          child: Text(
                            s.shipmentNumber,
                            style: AppTypography.tabular(
                              Theme.of(context).textTheme.titleSmall!,
                            ),
                          ),
                        ),
                        StatusBadge(status: s.status),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${s.shipmentMode.replaceAll('_', ' ')}'
                      '${s.courierName != null ? ' • ${s.courierName}' : ''}'
                      '${s.awbNumber != null ? ' • AWB ${s.awbNumber}' : ''}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    if (s.originLabel != null && s.destinationLabel != null)
                      Text(
                        'Route: ${s.originLabel} → ${s.destinationLabel} • ${s.packageCount} pkg(s), ${s.deviceCount} device(s)',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                  ],
                ),
              ),
            ),
          ),
        ],

        // Timeline
        const SizedBox(height: 12),
        SectionHeader(title: l10n.orderTimelineTitle),
        const SizedBox(height: 8),
        AppCard(
          child: Column(
            children: List.generate(order.timeline.length, (i) {
              final step = order.timeline[i];
              final isLast = i == order.timeline.length - 1;
              return Padding(
                padding: EdgeInsets.only(bottom: isLast ? 0 : 12),
                child: Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Column(
                      children: [
                        Container(
                          width: 10,
                          height: 10,
                          margin: const EdgeInsets.only(top: 4),
                          decoration: BoxDecoration(
                            color: isLast
                                ? Theme.of(context).colorScheme.primary
                                : AppColors.success,
                            shape: BoxShape.circle,
                          ),
                        ),
                        if (!isLast)
                          Container(
                            width: 1.5,
                            height: 26,
                            color: Theme.of(context).colorScheme.outline,
                          ),
                      ],
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            step.toStatus.replaceAll('_', ' '),
                            style: Theme.of(context).textTheme.titleSmall,
                          ),
                          if (step.changeReason != null)
                            Text(
                              step.changeReason!,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          Text(
                            DateFormatter.formatDateTime(step.createdAt),
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              );
            }),
          ),
        ),
        const SizedBox(height: 16),
        Row(
          children: [
            Expanded(
              child: AppButton(
                label: 'Raise Dispute',
                variant: AppButtonVariant.secondary,
                icon: Icons.gavel_outlined,
                isLoading: _actionLoading,
                onPressed: _handleRaiseDispute,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: AppButton(
                label: 'Support Help',
                variant: AppButtonVariant.secondary,
                icon: Icons.support_agent_outlined,
                onPressed: () =>
                    context.push('/support?orderId=${order.publicId}'),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        AppButton(
          label: 'Create Repeat Order',
          variant: AppButtonVariant.secondary,
          icon: Icons.repeat_rounded,
          isLoading: _actionLoading,
          onPressed: _handleRepeatOrder,
        ),
        if (order.canCancel) ...[
          const SizedBox(height: 10),
          AppButton(
            label: 'Cancel Sell Order',
            variant: AppButtonVariant.danger,
            icon: Icons.cancel_outlined,
            isLoading: _actionLoading,
            onPressed: _handleCancelOrder,
          ),
        ],
        const SizedBox(height: 24),
      ],
    );
  }
}

class _InspectionResultCard extends StatelessWidget {
  const _InspectionResultCard({required this.item, required this.inspection});

  final OrderItemModel item;
  final InspectionModel inspection;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: Theme.of(context).colorScheme.primary.withValues(alpha: 0.05),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                '${l10n.inspectionReportTitle} (${inspection.inspectionStage.replaceAll('_', ' ')})',
                style: Theme.of(context).textTheme.labelMedium,
              ),
              StatusBadge(status: inspection.status),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            'QC Grade: ${inspection.physicalGrade.replaceAll('_', ' ')} (Declared: ${item.declaredConditionGrade.replaceAll('_', ' ')})',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          Text(
            'Display: ${inspection.displayStatus}'
            '${inspection.cameraStatus != null ? ' • Camera: ${inspection.cameraStatus}' : ''}'
            '${inspection.networkStatus != null ? ' • Network: ${inspection.networkStatus}' : ''}'
            '${inspection.batteryHealthPct != null ? ' • Battery: ${inspection.batteryHealthPct}%' : ''}',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          Text(
            'IMEI Match: ${inspection.imeiMatched ? "Verified Match" : "Mismatch"}'
            '${inspection.verifiedImei1 != null ? ' (${inspection.verifiedImei1})' : ''}'
            ' • Lock Clear: ${inspection.lockCheckPassed ? "Yes" : "No"}',
            style: AppTypography.tabular(
              Theme.of(context).textTheme.bodySmall!,
            ),
          ),
          if (inspection.componentResults.isNotEmpty) ...[
            const SizedBox(height: 6),
            Wrap(
              spacing: 6,
              runSpacing: 4,
              children: inspection.componentResults.entries.map((entry) {
                final val = entry.value.toString().toUpperCase();
                final isFault = val.contains('FAIL') ||
                    val.contains('FAULT') ||
                    val.contains('DAMAG');
                return Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 6, vertical: 2),
                  decoration: BoxDecoration(
                    color: (isFault ? AppColors.danger : AppColors.success)
                        .withValues(alpha: 0.1),
                    borderRadius: BorderRadius.circular(4),
                  ),
                  child: Text(
                    '${entry.key}: $val',
                    style: Theme.of(context).textTheme.bodySmall?.copyWith(
                          fontSize: 11,
                          color: isFault ? AppColors.danger : AppColors.success,
                        ),
                  ),
                );
              }).toList(),
            ),
          ],
          if (inspection.notes != null && inspection.notes!.isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              'Inspector Remarks: ${inspection.notes!}',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
          if (inspection.photos.isNotEmpty) ...[
            const SizedBox(height: 8),
            SizedBox(
              height: 56,
              child: ListView.separated(
                scrollDirection: Axis.horizontal,
                itemCount: inspection.photos.length,
                separatorBuilder: (_, __) => const SizedBox(width: 8),
                itemBuilder: (_, idx) {
                  final p = inspection.photos[idx];
                  if (p.signedUrl == null) return const SizedBox.shrink();
                  return ClipRRect(
                    borderRadius: BorderRadius.circular(6),
                    child: Image.network(
                      p.signedUrl!,
                      width: 56,
                      height: 56,
                      fit: BoxFit.cover,
                      errorBuilder: (_, __, ___) => Container(
                        width: 56,
                        height: 56,
                        color: Colors.black12,
                        child: const Icon(Icons.broken_image_outlined, size: 18),
                      ),
                    ),
                  );
                },
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _DeviceRejectionCard extends StatelessWidget {
  const _DeviceRejectionCard({required this.rejection});

  final DeviceRejectionModel rejection;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: AppColors.danger.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(8),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Text(
                'Device Rejected & Return Status',
                style: Theme.of(context)
                    .textTheme
                    .labelMedium
                    ?.copyWith(color: AppColors.danger),
              ),
              StatusBadge(status: rejection.returnStatus),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            'Reason: ${rejection.rejectionReason}',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          Text(
            'Return Required: ${rejection.returnRequired ? "Yes" : "No"} • Closure: ${rejection.closureStatus}',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          if (rejection.returnCourierName != null ||
              rejection.returnAwbNumber != null)
            Text(
              'Return Shipment: ${rejection.returnCourierName ?? 'Courier'} • AWB ${rejection.returnAwbNumber ?? 'Pending'}',
              style: AppTypography.tabular(
                Theme.of(context).textTheme.bodySmall!,
              ),
            ),
        ],
      ),
    );
  }
}

class _PriceStat extends StatelessWidget {
  const _PriceStat({required this.label, required this.amountPaise});

  final String label;
  final int? amountPaise;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(label, style: Theme.of(context).textTheme.bodySmall),
        const SizedBox(height: 4),
        Text(
          amountPaise != null
              ? CurrencyFormatter.formatPaise(amountPaise)
              : 'Pending QC',
          style: AppTypography.tabular(
            Theme.of(context).textTheme.titleLarge!,
          ),
        ),
      ],
    );
  }
}
