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
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../data/dashboard_models.dart';
import '../data/dashboard_repository.dart';

class HomeDashboardScreen extends ConsumerWidget {
  const HomeDashboardScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final dashboardAsync = ref.watch(sellerDashboardProvider);

    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.appTitle),
        actions: [
          IconButton(
            tooltip: l10n.notificationsTitle,
            onPressed: () => context.push('/notifications'),
            icon: Stack(
              clipBehavior: Clip.none,
              children: [
                const Icon(Icons.notifications_none_rounded),
                if ((dashboardAsync.valueOrNull?.stats.unreadNotificationsCount ??
                        0) >
                    0)
                  Positioned(
                    right: -2,
                    top: -2,
                    child: Container(
                      width: 9,
                      height: 9,
                      decoration: const BoxDecoration(
                        color: AppColors.danger,
                        shape: BoxShape.circle,
                      ),
                    ),
                  ),
              ],
            ),
          ),
          IconButton(
            tooltip: l10n.supportTitle,
            onPressed: () => context.push('/support'),
            icon: const Icon(Icons.support_agent_outlined),
          ),
        ],
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(sellerDashboardProvider.future),
        child: dashboardAsync.when(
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
                  onRetry: () => ref.invalidate(sellerDashboardProvider),
                ),
              ),
            ),
          ),
          data: (data) => _DashboardBody(data: data),
        ),
      ),
    );
  }
}

class _DashboardBody extends StatelessWidget {
  const _DashboardBody({required this.data});

  final SellerDashboardModel data;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final stats = data.stats;
    final seller = data.seller;
    final needsKyc = seller.kycStatus != 'VERIFIED';

    return ListView(
      padding: const EdgeInsets.all(16),
      physics: const AlwaysScrollableScrollPhysics(),
      children: [
        // Welcome Header + Category & KYC Status
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          l10n.homeGreeting,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        const SizedBox(height: 2),
                        Text(
                          seller.fullName,
                          style: Theme.of(context).textTheme.headlineMedium,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ],
                    ),
                  ),
                  StatusBadge(status: seller.sellerCategory),
                ],
              ),
              const SizedBox(height: 14),
              const Divider(),
              const SizedBox(height: 12),
              InkWell(
                onTap: () => context.push('/kyc'),
                borderRadius: BorderRadius.circular(8),
                child: Row(
                  children: [
                    Icon(
                      needsKyc
                          ? Icons.verified_user_outlined
                          : Icons.verified_rounded,
                      size: 20,
                      color: needsKyc ? AppColors.warning : AppColors.success,
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            '${l10n.kycStatusLabel}: ${seller.kycStageLabel}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          if (needsKyc)
                            Text(
                              seller.kycActionInstructions ??
                                  l10n.completeKycCta,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: Theme.of(context)
                                  .textTheme
                                  .labelLarge
                                  ?.copyWith(fontSize: 12.5),
                            ),
                        ],
                      ),
                    ),
                    const SizedBox(width: 6),
                    StatusBadge(status: seller.kycProgressStage),
                    const SizedBox(width: 4),
                    const Icon(Icons.chevron_right_rounded, size: 18),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 14),

        // Quick Action Card
        AppCard(
          color: Theme.of(context).colorScheme.primary.withValues(alpha: 0.06),
          child: Row(
            children: [
              Container(
                width: 48,
                height: 48,
                decoration: BoxDecoration(
                  color: Theme.of(context).colorScheme.primary,
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(
                  Icons.add_to_home_screen_rounded,
                  color: Theme.of(context).colorScheme.onPrimary,
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      l10n.quickSellTitle,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      l10n.quickSellSubtitle,
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              AppButton(
                label: l10n.startSellingBtn,
                expand: false,
                onPressed: () => context.go('/sell'),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),

        // 2x2 Operational KPIs Grid
        GridView.count(
          crossAxisCount: 2,
          shrinkWrap: true,
          physics: const NeverScrollableScrollPhysics(),
          crossAxisSpacing: 12,
          mainAxisSpacing: 12,
          childAspectRatio: 1.55,
          children: [
            _StatTile(
              label: l10n.totalSubmittedLabel,
              value: '${stats.totalPhonesSubmitted}',
              icon: Icons.smartphone_outlined,
              onTap: () => context.go('/orders'),
            ),
            _StatTile(
              label: l10n.ordersInProgressLabel,
              value: '${stats.ordersInProgress}',
              icon: Icons.pending_actions_outlined,
              onTap: () => context.go('/orders'),
            ),
            _StatTile(
              label: l10n.completedPurchasesLabel,
              value: '${stats.completedPurchases}',
              subtitle: CurrencyFormatter.formatPaise(stats.totalEarnedPaise),
              icon: Icons.task_alt_outlined,
              onTap: () => context.push('/payments'),
            ),
            _StatTile(
              label: l10n.pendingPaymentsLabel,
              value: CurrencyFormatter.formatPaise(
                stats.pendingPaymentsTotalPaise,
              ),
              subtitle: '${stats.pendingPaymentsCount} payouts',
              icon: Icons.account_balance_wallet_outlined,
              onTap: () => context.push('/payments'),
            ),
          ],
        ),

        // Actionable alerts when offers or signatures await seller
        if (stats.pendingOffersCount > 0 || stats.pendingSignaturesCount > 0)
          Padding(
            padding: const EdgeInsets.only(top: 14),
            child: Row(
              children: [
                if (stats.pendingOffersCount > 0)
                  Expanded(
                    child: AppCard(
                      padding: const EdgeInsets.all(12),
                      onTap: () => context.go('/orders'),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.local_offer_outlined,
                            color: AppColors.warning,
                            size: 20,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              '${stats.pendingOffersCount} Pending Offer(s)',
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                if (stats.pendingOffersCount > 0 &&
                    stats.pendingSignaturesCount > 0)
                  const SizedBox(width: 10),
                if (stats.pendingSignaturesCount > 0)
                  Expanded(
                    child: AppCard(
                      padding: const EdgeInsets.all(12),
                      onTap: () => context.go('/documents'),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.draw_outlined,
                            color: AppColors.info,
                            size: 20,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              '${stats.pendingSignaturesCount} E-Sign Due',
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),

        const SizedBox(height: 20),

        // Quick Links Strip (Checkpoints, Payments, Support, Loyalty, Bulk)
        Row(
          children: [
            Expanded(
              child: _ShortcutTile(
                icon: Icons.location_on_outlined,
                label: l10n.checkpointTitle,
                onTap: () => context.push('/checkpoints'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _ShortcutTile(
                icon: Icons.payments_outlined,
                label: l10n.paymentsTitle,
                onTap: () => context.push('/payments'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _ShortcutTile(
                icon: Icons.headset_mic_outlined,
                label: l10n.supportTitle,
                onTap: () => context.push('/support'),
              ),
            ),
          ],
        ),
        const SizedBox(height: 10),
        Row(
          children: [
            Expanded(
              child: _ShortcutTile(
                icon: Icons.card_giftcard_outlined,
                label: 'Rewards & Referrals',
                onTap: () => context.push('/loyalty'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _ShortcutTile(
                icon: Icons.analytics_outlined,
                label: 'Bulk Dashboard',
                onTap: () => context.push('/sell/bulk-dashboard'),
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: _ShortcutTile(
                icon: Icons.upload_file_outlined,
                label: 'Bulk Excel',
                onTap: () => context.push('/sell/bulk'),
              ),
            ),
          ],
        ),

        const SizedBox(height: 22),
        SectionHeader(
          title: l10n.recentOrdersTitle,
          actionLabel: l10n.viewAllBtn,
          onAction: () => context.go('/orders'),
        ),
        const SizedBox(height: 10),

        if (data.recentOrders.isEmpty)
          AppCard(
            child: EmptyStateView(
              icon: Icons.inventory_2_outlined,
              title: l10n.noOrdersTitle,
              description: l10n.noOrdersDesc,
              actionLabel: l10n.startSellingBtn,
              onAction: () => context.go('/sell'),
            ),
          )
        else
          ...data.recentOrders.map(
            (order) => Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: AppCard(
                onTap: () => context.push('/orders/${order.publicId}'),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          order.orderNumber,
                          style: AppTypography.tabular(
                            Theme.of(context).textTheme.titleMedium!,
                          ),
                        ),
                        StatusBadge(status: order.status),
                      ],
                    ),
                    const SizedBox(height: 8),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          '${order.totalDeclaredDevices} ${l10n.phonesCountLabel} • ${order.fulfillmentMode.replaceAll('_', ' ')}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                        Text(
                          CurrencyFormatter.formatPaise(
                            order.finalApprovedTotalPaise > 0
                                ? order.finalApprovedTotalPaise
                                : order.expectedTotalPaise,
                          ),
                          style: AppTypography.tabular(
                            Theme.of(context).textTheme.titleMedium!,
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      DateFormatter.formatDateTime(
                        order.updatedAt ?? order.submittedAt,
                      ),
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ],
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _StatTile extends StatelessWidget {
  const _StatTile({
    required this.label,
    required this.value,
    required this.icon,
    this.subtitle,
    this.onTap,
  });

  final String label;
  final String value;
  final IconData icon;
  final String? subtitle;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      padding: const EdgeInsets.all(14),
      onTap: onTap,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: [
          Row(
            children: [
              Icon(
                icon,
                size: 18,
                color: Theme.of(context).colorScheme.primary,
              ),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  label,
                  style: Theme.of(context).textTheme.bodySmall,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
              ),
            ],
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                value,
                style: AppTypography.tabular(
                  Theme.of(context).textTheme.titleLarge!,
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

class _ShortcutTile extends StatelessWidget {
  const _ShortcutTile({
    required this.icon,
    required this.label,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return AppCard(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 12),
      onTap: onTap,
      child: Column(
        children: [
          Icon(icon, size: 22, color: Theme.of(context).colorScheme.primary),
          const SizedBox(height: 6),
          Text(
            label,
            textAlign: TextAlign.center,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.labelSmall,
          ),
        ],
      ),
    );
  }
}
