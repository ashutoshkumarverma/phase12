import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/confirmation_dialog.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../authentication/presentation/auth_provider.dart';
import '../presentation/seller_provider.dart';

class ProfileScreen extends ConsumerWidget {
  const ProfileScreen({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final profileAsync = ref.watch(sellerProfileProvider);
    final currentLocale = ref.watch(localeProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.profileTitle)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(sellerProfileProvider.future),
        child: profileAsync.when(
          loading: () => const ListSkeleton(itemCount: 4),
          error: (err, _) => ErrorRetryView(
            error: err,
            onRetry: () => ref.invalidate(sellerProfileProvider),
          ),
          data: (profile) => ListView(
            padding: const EdgeInsets.all(16),
            physics: const AlwaysScrollableScrollPhysics(),
            children: [
              // Seller Header Card
              AppCard(
                child: Row(
                  children: [
                    CircleAvatar(
                      radius: 26,
                      backgroundColor: Theme.of(context)
                          .colorScheme
                          .primary
                          .withValues(alpha: 0.12),
                      child: Text(
                        profile.fullName.isNotEmpty
                            ? profile.fullName[0].toUpperCase()
                            : 'S',
                        style: TextStyle(
                          fontSize: 20,
                          fontWeight: FontWeight.w700,
                          color: Theme.of(context).colorScheme.primary,
                        ),
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            profile.fullName,
                            style: Theme.of(context).textTheme.titleLarge,
                          ),
                          const SizedBox(height: 2),
                          Text(
                            profile.mobileNumber,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                          const SizedBox(height: 8),
                          Wrap(
                            spacing: 8,
                            runSpacing: 6,
                            children: [
                              StatusBadge(status: profile.sellerCategory),
                              StatusBadge(status: profile.kycStatus),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 16),

              AppCard(
                padding: EdgeInsets.zero,
                child: Column(
                  children: [
                    _MenuTile(
                      icon: Icons.person_outline_rounded,
                      title: profile.sellerCategory == 'INDIVIDUAL'
                          ? l10n.personalInfoTitle
                          : '${l10n.personalInfoTitle} & ${l10n.businessInfoTitle}',
                      onTap: () => context.push('/profile/edit'),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.verified_user_outlined,
                      title: l10n.kycVerificationTitle,
                      trailing: StatusBadge(status: profile.kycStatus),
                      onTap: () => context.push('/kyc'),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.account_balance_outlined,
                      title: l10n.bankDetailsTitle,
                      onTap: () => context.push('/profile/banks'),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.location_on_outlined,
                      title: l10n.addressesTitle,
                      subtitle: '${profile.addresses.length} saved',
                      onTap: () => context.push('/profile/addresses'),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.payments_outlined,
                      title: l10n.paymentsTitle,
                      onTap: () => context.push('/payments'),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.card_giftcard_outlined,
                      title: 'Loyalty & Referrals',
                      onTap: () => context.push('/loyalty'),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.analytics_outlined,
                      title: 'Bulk Seller Dashboard',
                      onTap: () => context.push('/sell/bulk-dashboard'),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.upload_file_outlined,
                      title: 'Bulk Excel Upload',
                      onTap: () => context.push('/sell/bulk'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              AppCard(
                padding: EdgeInsets.zero,
                child: Column(
                  children: [
                    ListTile(
                      leading: const Icon(Icons.translate_rounded),
                      title: Text(l10n.languageTitle),
                      trailing: SegmentedButton<String>(
                        segments: const [
                          ButtonSegment(value: 'en', label: Text('EN')),
                          ButtonSegment(value: 'gu', label: Text('ગુજ')),
                        ],
                        selected: {currentLocale.languageCode},
                        onSelectionChanged: (sel) {
                          ref
                              .read(localeProvider.notifier)
                              .setLocale(sel.first);
                        },
                      ),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.settings_outlined,
                      title: l10n.settingsTitle,
                      subtitle: l10n.securityTitle,
                      onTap: () => context.push('/settings'),
                    ),
                    const Divider(height: 1),
                    _MenuTile(
                      icon: Icons.support_agent_outlined,
                      title: l10n.supportTitle,
                      onTap: () => context.push('/support'),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: 14),

              AppCard(
                padding: EdgeInsets.zero,
                child: ListTile(
                  leading: const Icon(
                    Icons.logout_rounded,
                    color: AppColors.danger,
                  ),
                  title: Text(
                    l10n.logoutBtn,
                    style: const TextStyle(
                      color: AppColors.danger,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                  onTap: () async {
                    final ok = await showConfirmationDialog(
                      context: context,
                      title: l10n.logoutConfirmTitle,
                      message: l10n.logoutConfirmBody,
                      confirmLabel: l10n.logoutBtn,
                      isDestructive: true,
                    );
                    if (ok) {
                      await ref.read(authControllerProvider.notifier).logout();
                    }
                  },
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

class _MenuTile extends StatelessWidget {
  const _MenuTile({
    required this.icon,
    required this.title,
    this.subtitle,
    this.trailing,
    required this.onTap,
  });

  final IconData icon;
  final String title;
  final String? subtitle;
  final Widget? trailing;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return ListTile(
      leading: Icon(icon),
      title: Text(title),
      subtitle: subtitle != null ? Text(subtitle!) : null,
      trailing: trailing ?? const Icon(Icons.chevron_right_rounded, size: 20),
      onTap: onTap,
    );
  }
}
