import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/currency_formatter.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/section_header.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../data/loyalty_models.dart';
import '../data/loyalty_repository.dart';

class LoyaltyScreen extends ConsumerStatefulWidget {
  const LoyaltyScreen({super.key});

  @override
  ConsumerState<LoyaltyScreen> createState() => _LoyaltyScreenState();
}

class _LoyaltyScreenState extends ConsumerState<LoyaltyScreen> {
  final _referralCtrl = TextEditingController();
  bool _applyingReferral = false;

  @override
  void dispose() {
    _referralCtrl.dispose();
    super.dispose();
  }

  Future<void> _copyReferralCode(String code) async {
    await Clipboard.setData(ClipboardData(text: code));
    if (mounted) {
      AppFeedback.showSuccess(context, 'Referral code "$code" copied.');
    }
  }

  Future<void> _applyReferralCode() async {
    final code = _referralCtrl.text.trim();
    if (code.length < 4) {
      AppFeedback.showError(
        context,
        'Please enter a valid referral code.',
      );
      return;
    }

    setState(() => _applyingReferral = true);
    try {
      await ref.read(loyaltyRepositoryProvider).applyReferralCode(code);
      _referralCtrl.clear();
      ref.invalidate(sellerLoyaltyProvider);
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Referral code applied! Rewards unlock once your order completes.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _applyingReferral = false);
    }
  }

  String _formatCampaignReward(LoyaltyCampaignModel campaign) {
    if (campaign.rewardType == 'PERCENT_OF_ORDER') {
      return '${campaign.rewardValue}% bonus';
    }
    return '${CurrencyFormatter.formatPaise(campaign.rewardValue)} bonus';
  }

  @override
  Widget build(BuildContext context) {
    final loyaltyAsync = ref.watch(sellerLoyaltyProvider);

    return Scaffold(
      appBar: AppBar(title: const Text('Loyalty & Referrals')),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(sellerLoyaltyProvider.future),
        child: loyaltyAsync.when(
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
                  onRetry: () => ref.invalidate(sellerLoyaltyProvider),
                ),
              ),
            ),
          ),
          data: (data) => ListView(
            padding: const EdgeInsets.all(16),
            physics: const AlwaysScrollableScrollPhysics(),
            children: [
              // Referral Code Hero Card
              AppCard(
                color: Theme.of(context)
                    .colorScheme
                    .primary
                    .withValues(alpha: 0.06),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Your Seller Referral Code',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            data.referralCode.isNotEmpty
                                ? data.referralCode
                                : '-',
                            style: AppTypography.tabular(
                              Theme.of(context).textTheme.headlineMedium!,
                            ),
                          ),
                        ),
                        AppButton(
                          label: 'Copy Code',
                          icon: Icons.copy_rounded,
                          expand: false,
                          variant: AppButtonVariant.secondary,
                          onPressed: data.referralCode.isEmpty
                              ? null
                              : () => _copyReferralCode(data.referralCode),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Text(
                      'Share your code with other sellers or bulk suppliers. Self-referrals and duplicate household/device accounts are automatically blocked.',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              // Milestone & Points KPIs
              GridView.count(
                crossAxisCount: 2,
                shrinkWrap: true,
                physics: const NeverScrollableScrollPhysics(),
                crossAxisSpacing: 12,
                mainAxisSpacing: 12,
                childAspectRatio: 1.65,
                children: [
                  _LoyaltyStatCard(
                    label: 'Completed Orders',
                    value: '${data.progress.completedOrders}',
                    subtitle: '${data.progress.acceptedDevices} accepted devices',
                  ),
                  _LoyaltyStatCard(
                    label: 'Loyalty Points',
                    value: '${data.totals.totalPoints}',
                    subtitle: CurrencyFormatter.formatPaise(
                      data.progress.totalProcurementPaise,
                    ),
                  ),
                  _LoyaltyStatCard(
                    label: 'Earned / Approved',
                    value: CurrencyFormatter.formatPaise(
                      data.totals.earnedPendingPaise +
                          data.totals.approvedPaise,
                    ),
                    subtitle:
                        'Pending payout: ${CurrencyFormatter.formatPaise(data.totals.earnedPendingPaise)}',
                  ),
                  _LoyaltyStatCard(
                    label: 'Credited Bonus',
                    value: CurrencyFormatter.formatPaise(
                      data.totals.creditedPaise,
                    ),
                    valueColor: AppColors.success,
                    subtitle: '${data.referralsMade.length} referrals made',
                  ),
                ],
              ),
              const SizedBox(height: 16),

              // Apply Referral Code Form
              AppCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Have a Referral Code?',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 4),
                    Text(
                      'Apply a valid partner referral code once on your account. Self-referrals are strictly prohibited.',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    const SizedBox(height: 12),
                    Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Expanded(
                          child: AppTextField(
                            controller: _referralCtrl,
                            label: 'Referral Code',
                            hint: 'e.g. RECOM1234',
                            textCapitalization: TextCapitalization.characters,
                          ),
                        ),
                        const SizedBox(width: 10),
                        AppButton(
                          label: 'Apply',
                          expand: false,
                          isLoading: _applyingReferral,
                          onPressed: _applyReferralCode,
                        ),
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 20),

              // Active Promotional & Milestone Campaigns
              const SectionHeader(title: 'Active Milestone & Promo Campaigns'),
              const SizedBox(height: 8),
              if (data.activeCampaigns.isEmpty)
                const AppCard(
                  child: EmptyStateView(
                    icon: Icons.campaign_outlined,
                    title: 'No Active Campaigns',
                    description:
                        'Check back later for milestone bonuses and promotional seller offers.',
                  ),
                )
              else
                ...data.activeCampaigns.map(
                  (c) => Padding(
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
                                  c.title,
                                  style: Theme.of(context).textTheme.titleSmall,
                                ),
                              ),
                              StatusBadge(status: c.campaignType),
                            ],
                          ),
                          if (c.description != null &&
                              c.description!.isNotEmpty) ...[
                            const SizedBox(height: 4),
                            Text(
                              c.description!,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                          const SizedBox(height: 8),
                          Text(
                            'Reward: ${_formatCampaignReward(c)}'
                            '${c.minCompletedOrders > 0 ? ' • Min ${c.minCompletedOrders} order(s)' : ''}'
                            '${c.minDevicesSold > 0 ? ' • Min ${c.minDevicesSold} device(s)' : ''}',
                            style: Theme.of(context).textTheme.labelMedium,
                          ),
                          if (c.referrerRewardPaise > 0 ||
                              c.refereeRewardPaise > 0) ...[
                            const SizedBox(height: 4),
                            Text(
                              'Referral bonus: ${CurrencyFormatter.formatPaise(c.referrerRewardPaise)} referrer / ${CurrencyFormatter.formatPaise(c.refereeRewardPaise)} referee',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),

              const SizedBox(height: 16),
              const SectionHeader(title: 'Rewards Ledger'),
              const SizedBox(height: 8),
              if (data.rewards.isEmpty)
                const AppCard(
                  child: EmptyStateView(
                    icon: Icons.card_giftcard_outlined,
                    title: 'No Rewards Yet',
                    description:
                        'Complete sell orders or refer verified sellers to earn milestone and referral rewards.',
                  ),
                )
              else
                ...data.rewards.map(
                  (r) => Padding(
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
                                  r.campaignTitle ??
                                      r.rewardSource.replaceAll('_', ' '),
                                  style: Theme.of(context).textTheme.titleSmall,
                                ),
                              ),
                              StatusBadge(status: r.status),
                            ],
                          ),
                          const SizedBox(height: 6),
                          Row(
                            mainAxisAlignment: MainAxisAlignment.spaceBetween,
                            children: [
                              Text(
                                CurrencyFormatter.formatPaise(r.amountPaise),
                                style: AppTypography.tabular(
                                  Theme.of(context)
                                      .textTheme
                                      .titleMedium!
                                      .copyWith(color: AppColors.success),
                                ),
                              ),
                              Text(
                                '+${r.points} pts',
                                style: Theme.of(context).textTheme.labelMedium,
                              ),
                            ],
                          ),
                          if (r.orderNumber != null ||
                              (r.notes != null && r.notes!.isNotEmpty)) ...[
                            const SizedBox(height: 4),
                            Text(
                              '${r.orderNumber != null ? 'Order ${r.orderNumber} • ' : ''}${r.notes ?? ''}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                          const SizedBox(height: 4),
                          Text(
                            DateFormatter.formatDateTime(
                              r.creditedAt ?? r.createdAt,
                            ),
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),

              const SizedBox(height: 16),
              const SectionHeader(title: 'Referral History'),
              const SizedBox(height: 8),
              if (data.referralsMade.isEmpty)
                const AppCard(
                  child: EmptyStateView(
                    icon: Icons.group_add_outlined,
                    title: 'No Referrals Yet',
                    description:
                        'Referred sellers and their bonus statuses will appear here.',
                  ),
                )
              else
                ...data.referralsMade.map(
                  (refItem) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: AppCard(
                      child: Row(
                        children: [
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  refItem.refereeName,
                                  style: Theme.of(context).textTheme.titleSmall,
                                ),
                                const SizedBox(height: 2),
                                Text(
                                  'Code: ${refItem.referralCodeUsed} • ${DateFormatter.formatDateShort(refItem.createdAt)}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                                if (refItem.fraudReason != null &&
                                    refItem.fraudReason!.isNotEmpty) ...[
                                  const SizedBox(height: 4),
                                  Text(
                                    refItem.fraudReason!,
                                    style: Theme.of(context)
                                        .textTheme
                                        .bodySmall
                                        ?.copyWith(color: AppColors.danger),
                                  ),
                                ],
                              ],
                            ),
                          ),
                          const SizedBox(width: 8),
                          Column(
                            crossAxisAlignment: CrossAxisAlignment.end,
                            children: [
                              StatusBadge(status: refItem.status),
                              if (refItem.referrerRewardPaise > 0) ...[
                                const SizedBox(height: 4),
                                Text(
                                  CurrencyFormatter.formatPaise(
                                    refItem.referrerRewardPaise,
                                  ),
                                  style: AppTypography.tabular(
                                    Theme.of(context).textTheme.labelMedium!,
                                  ),
                                ),
                              ],
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              const SizedBox(height: 24),
            ],
          ),
        ),
      ),
    );
  }
}

class _LoyaltyStatCard extends StatelessWidget {
  const _LoyaltyStatCard({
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
                      .titleLarge!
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
