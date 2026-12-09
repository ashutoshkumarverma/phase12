import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/confirmation_dialog.dart';
import '../../../core/widgets/section_header.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../l10n/app_localizations.dart';
import '../../authentication/data/auth_models.dart';
import '../../authentication/presentation/auth_provider.dart';
import '../../seller_profile/data/seller_models.dart';
import '../../seller_profile/presentation/seller_provider.dart';

final activeSessionsProvider = FutureProvider<List<ActiveSessionModel>>((ref) {
  return ref.watch(authRepositoryProvider).listSessions();
});

class SettingsScreen extends ConsumerStatefulWidget {
  const SettingsScreen({super.key});

  @override
  ConsumerState<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends ConsumerState<SettingsScreen> {
  NotificationPreferencesModel? _draftPrefs;
  bool _savingPrefs = false;

  Future<void> _updatePref(NotificationPreferencesModel next) async {
    setState(() {
      _draftPrefs = next;
      _savingPrefs = true;
    });
    try {
      final saved =
          await ref.read(sellerRepositoryProvider).updatePreferences(next);
      setState(() => _draftPrefs = saved);
      ref.invalidate(notificationPreferencesProvider);
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _savingPrefs = false);
    }
  }

  Future<void> _revokeSession(ActiveSessionModel s) async {
    final confirmed = await showConfirmationDialog(
      context: context,
      title: 'Revoke Device Session',
      message:
          'Sign out ${s.deviceName ?? 'this device'}? Any refresh token on that session will be invalidated.',
      confirmLabel: 'Revoke',
      isDestructive: true,
    );
    if (!confirmed || !mounted) return;
    try {
      await ref.read(authRepositoryProvider).revokeSession(s.sessionId);
      ref.invalidate(activeSessionsProvider);
      if (mounted) {
        AppFeedback.showSuccess(context, 'Session revoked.');
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final themeMode = ref.watch(themeModeProvider);
    final locale = ref.watch(localeProvider);
    final prefsAsync = ref.watch(notificationPreferencesProvider);
    final sessionsAsync = ref.watch(activeSessionsProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.settingsTitle)),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          SectionHeader(title: l10n.darkModeLabel),
          const SizedBox(height: 8),
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SegmentedButton<ThemeMode>(
                  segments: const [
                    ButtonSegment(
                      value: ThemeMode.system,
                      label: Text('System'),
                    ),
                    ButtonSegment(
                      value: ThemeMode.light,
                      label: Text('Light'),
                    ),
                    ButtonSegment(
                      value: ThemeMode.dark,
                      label: Text('Dark'),
                    ),
                  ],
                  selected: {themeMode},
                  onSelectionChanged: (sel) {
                    ref.read(themeModeProvider.notifier).setThemeMode(sel.first);
                  },
                ),
                const SizedBox(height: 16),
                Text(
                  l10n.languageTitle,
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                const SizedBox(height: 8),
                SegmentedButton<String>(
                  segments: const [
                    ButtonSegment(value: 'en', label: Text('English')),
                    ButtonSegment(value: 'gu', label: Text('ગુજરાતી (Gujarati)')),
                  ],
                  selected: {locale.languageCode},
                  onSelectionChanged: (sel) {
                    ref.read(localeProvider.notifier).setLocale(sel.first);
                  },
                ),
              ],
            ),
          ),
          const SizedBox(height: 18),

          SectionHeader(title: l10n.notificationsTitle),
          const SizedBox(height: 8),
          AppCard(
            padding: EdgeInsets.zero,
            child: prefsAsync.when(
              loading: () => const Padding(
                padding: EdgeInsets.all(16),
                child: LinearProgressIndicator(),
              ),
              error: (err, _) => Padding(
                padding: const EdgeInsets.all(16),
                child: Text(err.toString()),
              ),
              data: (loaded) {
                final prefs = _draftPrefs ?? loaded;
                return Column(
                  children: [
                    SwitchListTile(
                      title: const Text('Push Notifications'),
                      value: prefs.pushEnabled,
                      onChanged: _savingPrefs
                          ? null
                          : (v) => _updatePref(
                                NotificationPreferencesModel(
                                  smsEnabled: prefs.smsEnabled,
                                  emailEnabled: prefs.emailEnabled,
                                  pushEnabled: v,
                                  whatsappEnabled: prefs.whatsappEnabled,
                                ),
                              ),
                    ),
                    const Divider(height: 1),
                    SwitchListTile(
                      title: const Text('SMS Alerts'),
                      value: prefs.smsEnabled,
                      onChanged: _savingPrefs
                          ? null
                          : (v) => _updatePref(
                                NotificationPreferencesModel(
                                  smsEnabled: v,
                                  emailEnabled: prefs.emailEnabled,
                                  pushEnabled: prefs.pushEnabled,
                                  whatsappEnabled: prefs.whatsappEnabled,
                                ),
                              ),
                    ),
                    const Divider(height: 1),
                    SwitchListTile(
                      title: const Text('Email Updates'),
                      value: prefs.emailEnabled,
                      onChanged: _savingPrefs
                          ? null
                          : (v) => _updatePref(
                                NotificationPreferencesModel(
                                  smsEnabled: prefs.smsEnabled,
                                  emailEnabled: v,
                                  pushEnabled: prefs.pushEnabled,
                                  whatsappEnabled: prefs.whatsappEnabled,
                                ),
                              ),
                    ),
                    const Divider(height: 1),
                    SwitchListTile(
                      title: const Text('WhatsApp Order Updates'),
                      value: prefs.whatsappEnabled,
                      onChanged: _savingPrefs
                          ? null
                          : (v) => _updatePref(
                                NotificationPreferencesModel(
                                  smsEnabled: prefs.smsEnabled,
                                  emailEnabled: prefs.emailEnabled,
                                  pushEnabled: prefs.pushEnabled,
                                  whatsappEnabled: v,
                                ),
                              ),
                    ),
                  ],
                );
              },
            ),
          ),
          const SizedBox(height: 18),

          SectionHeader(title: l10n.securityTitle),
          const SizedBox(height: 8),
          sessionsAsync.when(
            loading: () => const LinearProgressIndicator(),
            error: (err, _) => Text(err.toString()),
            data: (sessions) => Column(
              children: [
                ...sessions.map(
                  (s) => Padding(
                    padding: const EdgeInsets.only(bottom: 8),
                    child: AppCard(
                      padding: const EdgeInsets.all(14),
                      child: Row(
                        children: [
                          const Icon(Icons.devices_outlined, size: 22),
                          const SizedBox(width: 12),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  s.deviceName ?? 'Seller Device Session',
                                  style: Theme.of(context).textTheme.titleSmall,
                                ),
                                Text(
                                  'Last active: ${DateFormatter.formatDateTime(s.lastUsedAt ?? s.createdAt)}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                                if (s.ipAddress != null)
                                  Text(
                                    'IP: ${s.ipAddress}',
                                    style:
                                        Theme.of(context).textTheme.bodySmall,
                                  ),
                              ],
                            ),
                          ),
                          TextButton(
                            onPressed: () => _revokeSession(s),
                            child: const Text('Revoke'),
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                AppButton(
                  label: 'Log Out All Devices',
                  variant: AppButtonVariant.danger,
                  icon: Icons.phonelink_erase_outlined,
                  onPressed: () async {
                    final ok = await showConfirmationDialog(
                      context: context,
                      title: 'Sign out everywhere?',
                      message:
                          'This will revoke every active session across all mobile devices.',
                      confirmLabel: 'Sign Out All',
                      isDestructive: true,
                    );
                    if (ok) {
                      await ref
                          .read(authControllerProvider.notifier)
                          .logout(allDevices: true);
                    }
                  },
                ),
              ],
            ),
          ),
          const SizedBox(height: 24),
        ],
      ),
    );
  }
}
