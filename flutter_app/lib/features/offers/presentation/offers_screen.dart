import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/currency_formatter.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/confirmation_dialog.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../../sell_orders/data/order_models.dart';
import '../../sell_orders/data/orders_repository.dart';

class OffersScreen extends ConsumerStatefulWidget {
  const OffersScreen({super.key, required this.orderPublicId});

  final String orderPublicId;

  @override
  ConsumerState<OffersScreen> createState() => _OffersScreenState();
}

class _OffersScreenState extends ConsumerState<OffersScreen> {
  final Map<String, String> _decisions = {};
  bool _submitting = false;

  Future<void> _submitDecisions(List<PriceOfferModel> pendingOffers) async {
    final l10n = AppLocalizations.of(context);
    final payload = pendingOffers
        .where((o) => _decisions.containsKey(o.offerPublicId))
        .map((o) => {
              'offerPublicId': o.offerPublicId,
              'decision': _decisions[o.offerPublicId]!,
            })
        .toList();

    if (payload.isEmpty) {
      AppFeedback.showError(
        context,
        'Select Accept or Reject for at least one pending offer.',
      );
      return;
    }

    final hasRejections = payload.any((p) => p['decision'] == 'REJECTED');
    final confirmed = await showConfirmationDialog(
      context: context,
      title: 'Confirm Offer Decision',
      message: hasRejections
          ? 'Are you sure? Rejected devices will be held from purchase and scheduled for return if already shipped.'
          : 'Confirm acceptance of selected purchase price offer(s).',
      confirmLabel: l10n.confirmBtn,
      isDestructive: hasRejections,
    );
    if (!confirmed || !mounted) return;

    setState(() => _submitting = true);
    try {
      await ref.read(ordersRepositoryProvider).respondToOffers(
            orderPublicId: widget.orderPublicId,
            decisions: payload,
          );
      ref.invalidate(orderDetailProvider(widget.orderPublicId));
      ref.invalidate(ordersListProvider(null));
      ref.invalidate(sellerDashboardProvider);
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Offer decision recorded successfully.',
        );
        Navigator.of(context).pop();
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _askClarification(PriceOfferModel offer) async {
    final ctrl = TextEditingController();
    final message = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text('Ask Clarification (Round ${offer.offerRound})'),
        content: TextField(
          controller: ctrl,
          minLines: 3,
          maxLines: 5,
          decoration: const InputDecoration(
            labelText: 'Your question for procurement team',
            hintText:
                'e.g. Could you explain the battery health deduction or inspect again?',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            onPressed: () => Navigator.of(ctx).pop(ctrl.text.trim()),
            child: const Text('Send Question'),
          ),
        ],
      ),
    );
    ctrl.dispose();

    if (message == null || message.length < 4 || !mounted) {
      if (message != null && mounted) {
        AppFeedback.showError(
          context,
          'Please enter at least 4 characters for your question.',
        );
      }
      return;
    }

    setState(() => _submitting = true);
    try {
      await ref.read(ordersRepositoryProvider).clarifyOffer(
            orderPublicId: widget.orderPublicId,
            offerPublicId: offer.offerPublicId,
            message: message,
          );
      ref.invalidate(orderDetailProvider(widget.orderPublicId));
      ref.invalidate(ordersListProvider(null));
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Clarification request sent to procurement team.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final detailAsync = ref.watch(orderDetailProvider(widget.orderPublicId));

    return Scaffold(
      appBar: AppBar(title: Text(l10n.offersTitle)),
      body: detailAsync.when(
        loading: () => const ListSkeleton(itemCount: 3),
        error: (err, _) => ErrorRetryView(
          error: err,
          onRetry: () =>
              ref.invalidate(orderDetailProvider(widget.orderPublicId)),
        ),
        data: (order) {
          if (order.offers.isEmpty) {
            return const EmptyStateView(
              icon: Icons.local_offer_outlined,
              title: 'No Offers Issued Yet',
              description:
                  'Procurement offers for your submitted devices will appear here once reviewed.',
            );
          }

          final pending =
              order.offers.where((o) => o.isActionable).toList();

          return Column(
            children: [
              Expanded(
                child: ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: order.offers.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 12),
                  itemBuilder: (context, index) {
                    final offer = order.offers[index];
                    final item = order.items.firstWhere(
                      (i) => i.itemPublicId == offer.itemPublicId,
                      orElse: () => OrderItemModel(
                        itemPublicId: offer.itemPublicId,
                        devicePublicId: '',
                        brandName: 'Device',
                        modelName: '',
                        ramGb: 0,
                        storageGb: 0,
                        imei1: '',
                        itemStatus: '',
                        declaredConditionGrade: '',
                        initialQuotePaise: 0,
                        currentOfferPaise: offer.offeredAmountPaise,
                        approvedPricePaise: 0,
                      ),
                    );
                    final offerClarifications = order.clarifications
                        .where((c) => c.offerPublicId == offer.offerPublicId)
                        .toList(growable: false);
                    final isPending = offer.isActionable;
                    final choice = _decisions[offer.offerPublicId];
                    final isRevisedOrPostQc =
                        offer.offerStage != 'INITIAL' || offer.offerRound > 1;

                    return AppCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Expanded(
                                child: Text(
                                  '${item.title} (Round ${offer.offerRound})',
                                  style: Theme.of(context).textTheme.titleMedium,
                                ),
                              ),
                              StatusBadge(status: offer.status),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Stage: ${offer.offerStage.replaceAll('_', ' ')} • IMEI ${item.imei1}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: 12),
                          Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      l10n.initialOfferLabel,
                                      style:
                                          Theme.of(context).textTheme.bodySmall,
                                    ),
                                    Text(
                                      CurrencyFormatter.formatPaise(
                                        item.initialQuotePaise,
                                      ),
                                      style: AppTypography.tabular(
                                        Theme.of(context).textTheme.titleMedium!,
                                      ),
                                    ),
                                    if (item.sellerExpectedPricePaise != null)
                                      Text(
                                        'Expected: ${CurrencyFormatter.formatPaise(item.sellerExpectedPricePaise!)}',
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall,
                                      ),
                                  ],
                                ),
                              ),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      isRevisedOrPostQc
                                          ? l10n.finalOfferLabel
                                          : 'Offered Price',
                                      style:
                                          Theme.of(context).textTheme.bodySmall,
                                    ),
                                    Text(
                                      CurrencyFormatter.formatPaise(
                                        offer.offeredAmountPaise,
                                      ),
                                      style: AppTypography.tabular(
                                        Theme.of(context)
                                            .textTheme
                                            .titleLarge!
                                            .copyWith(
                                              color: Theme.of(context)
                                                  .colorScheme
                                                  .primary,
                                            ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ],
                          ),
                          if (offer.pricingBreakdown != null) ...[
                            const SizedBox(height: 10),
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: Theme.of(context)
                                    .colorScheme
                                    .surfaceContainerHighest
                                    .withValues(alpha: 0.45),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Pricing Calculation Breakdown',
                                    style:
                                        Theme.of(context).textTheme.labelMedium,
                                  ),
                                  const SizedBox(height: 4),
                                  Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        'Catalog Base Valuation',
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall,
                                      ),
                                      Text(
                                        CurrencyFormatter.formatPaise(
                                          offer.pricingBreakdown!.basePricePaise,
                                        ),
                                        style: AppTypography.tabular(
                                          Theme.of(context)
                                              .textTheme
                                              .bodySmall!,
                                        ),
                                      ),
                                    ],
                                  ),
                                  ...offer.pricingBreakdown!.deductions.map(
                                    (d) => Padding(
                                      padding: const EdgeInsets.only(top: 3),
                                      child: Row(
                                        mainAxisAlignment:
                                            MainAxisAlignment.spaceBetween,
                                        children: [
                                          Expanded(
                                            child: Text(
                                              '• ${d.label}',
                                              style: Theme.of(context)
                                                  .textTheme
                                                  .bodySmall,
                                            ),
                                          ),
                                          Text(
                                            '-${CurrencyFormatter.formatPaise(d.amountPaise)}',
                                            style: AppTypography.tabular(
                                              Theme.of(context)
                                                  .textTheme
                                                  .bodySmall!
                                                  .copyWith(
                                                    color: AppColors.danger,
                                                  ),
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                  const Divider(height: 10),
                                  Row(
                                    mainAxisAlignment:
                                        MainAxisAlignment.spaceBetween,
                                    children: [
                                      Text(
                                        'Rule Recommendation',
                                        style: Theme.of(context)
                                            .textTheme
                                            .labelSmall,
                                      ),
                                      Text(
                                        CurrencyFormatter.formatPaise(
                                          offer.pricingBreakdown!
                                              .recommendedFinalOfferPaise,
                                        ),
                                        style: AppTypography.tabular(
                                          Theme.of(context)
                                              .textTheme
                                              .labelLarge!,
                                        ),
                                      ),
                                    ],
                                  ),
                                ],
                              ),
                            ),
                          ],
                          if (offer.remarks != null &&
                              offer.remarks!.isNotEmpty) ...[
                            const SizedBox(height: 10),
                            Container(
                              width: double.infinity,
                              padding: const EdgeInsets.all(10),
                              decoration: BoxDecoration(
                                color: Theme.of(context)
                                    .colorScheme
                                    .primary
                                    .withValues(alpha: 0.05),
                                borderRadius: BorderRadius.circular(8),
                              ),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    l10n.priceRevisionNote,
                                    style:
                                        Theme.of(context).textTheme.labelMedium,
                                  ),
                                  const SizedBox(height: 2),
                                  Text(
                                    offer.remarks!,
                                    style:
                                        Theme.of(context).textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ),
                          ],
                          if (offerClarifications.isNotEmpty) ...[
                            const SizedBox(height: 10),
                            ...offerClarifications.map(
                              (c) => Container(
                                width: double.infinity,
                                margin: const EdgeInsets.only(bottom: 6),
                                padding: const EdgeInsets.all(10),
                                decoration: BoxDecoration(
                                  color: AppColors.warning
                                      .withValues(alpha: 0.08),
                                  borderRadius: BorderRadius.circular(8),
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Row(
                                      mainAxisAlignment:
                                          MainAxisAlignment.spaceBetween,
                                      children: [
                                        Text(
                                          'Clarification Request',
                                          style: Theme.of(context)
                                              .textTheme
                                              .labelMedium,
                                        ),
                                        StatusBadge(status: c.status),
                                      ],
                                    ),
                                    const SizedBox(height: 4),
                                    Text(
                                      'Q: ${c.question}',
                                      style:
                                          Theme.of(context).textTheme.bodySmall,
                                    ),
                                    if (c.responseText != null &&
                                        c.responseText!.isNotEmpty) ...[
                                      const SizedBox(height: 4),
                                      Text(
                                        'Admin Reply: ${c.responseText!}',
                                        style: Theme.of(context)
                                            .textTheme
                                            .bodySmall
                                            ?.copyWith(
                                              fontWeight: FontWeight.w600,
                                            ),
                                      ),
                                    ],
                                  ],
                                ),
                              ),
                            ),
                          ],
                          const SizedBox(height: 8),
                          Text(
                            'Valid until: ${DateFormatter.formatDateTime(offer.validUntil)}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          if (isPending) ...[
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                  child: OutlinedButton.icon(
                                    onPressed: () => setState(() {
                                      _decisions[offer.offerPublicId] =
                                          'REJECTED';
                                    }),
                                    style: OutlinedButton.styleFrom(
                                      backgroundColor: choice == 'REJECTED'
                                          ? AppColors.danger
                                              .withValues(alpha: 0.12)
                                          : null,
                                      side: BorderSide(
                                        color: choice == 'REJECTED'
                                            ? AppColors.danger
                                            : Theme.of(context)
                                                .colorScheme
                                                .outline,
                                      ),
                                    ),
                                    icon: Icon(
                                      Icons.close_rounded,
                                      color: choice == 'REJECTED'
                                          ? AppColors.danger
                                          : null,
                                    ),
                                    label: Text(l10n.rejectOfferBtn),
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: OutlinedButton.icon(
                                    onPressed: () => setState(() {
                                      _decisions[offer.offerPublicId] =
                                          'ACCEPTED';
                                    }),
                                    style: OutlinedButton.styleFrom(
                                      backgroundColor: choice == 'ACCEPTED'
                                          ? AppColors.success
                                              .withValues(alpha: 0.12)
                                          : null,
                                      side: BorderSide(
                                        color: choice == 'ACCEPTED'
                                            ? AppColors.success
                                            : Theme.of(context)
                                                .colorScheme
                                                .outline,
                                      ),
                                    ),
                                    icon: Icon(
                                      Icons.check_rounded,
                                      color: choice == 'ACCEPTED'
                                          ? AppColors.success
                                          : null,
                                    ),
                                    label: Text(l10n.acceptOfferBtn),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            SizedBox(
                              width: double.infinity,
                              child: TextButton.icon(
                                onPressed: _submitting
                                    ? null
                                    : () => _askClarification(offer),
                                icon: const Icon(
                                  Icons.help_outline_rounded,
                                  size: 18,
                                ),
                                label: const Text('Ask Clarification on Price'),
                              ),
                            ),
                          ],
                        ],
                      ),
                    );
                  },
                ),
              ),
              if (pending.isNotEmpty)
                SafeArea(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: AppButton(
                      label:
                          'Submit Offer Decision (${_decisions.length}/${pending.length})',
                      isLoading: _submitting,
                      onPressed: () => _submitDecisions(pending),
                    ),
                  ),
                ),
            ],
          );
        },
      ),
    );
  }
}
