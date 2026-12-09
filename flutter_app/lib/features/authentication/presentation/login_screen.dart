import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../l10n/app_localizations.dart';
import 'auth_provider.dart';

class LoginScreen extends ConsumerStatefulWidget {
  const LoginScreen({super.key});

  @override
  ConsumerState<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends ConsumerState<LoginScreen> {
  final _formKey = GlobalKey<FormState>();
  final _mobileCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();

  bool _otpMode = true;
  bool _obscurePassword = true;
  bool _submitting = false;

  @override
  void dispose() {
    _mobileCtrl.dispose();
    _passwordCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;

    final mobile = _mobileCtrl.text.trim();
    setState(() => _submitting = true);
    try {
      ref.read(authControllerProvider.notifier).clearSessionExpiredNotice();
      if (_otpMode) {
        final otpResult = await ref
            .read(authRepositoryProvider)
            .requestOtp(mobileNumber: mobile, purpose: 'LOGIN');
        if (!mounted) return;
        context.push(
          '/otp',
          extra: {
            'mobileNumber': mobile,
            'purpose': 'LOGIN',
            'cooldownSeconds': otpResult.resendCooldownSeconds,
          },
        );
      } else {
        await ref.read(authControllerProvider.notifier).loginWithPassword(
              mobileNumber: mobile,
              password: _passwordCtrl.text,
            );
        if (mounted) context.go('/home');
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
    final authState = ref.watch(authControllerProvider);

    return Scaffold(
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 460),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SizedBox(height: 16),
                    Row(
                      children: [
                        Container(
                          width: 44,
                          height: 44,
                          decoration: BoxDecoration(
                            color: Theme.of(context)
                                .colorScheme
                                .primary
                                .withValues(alpha: 0.1),
                            borderRadius: BorderRadius.circular(12),
                          ),
                          child: Icon(
                            Icons.smartphone_rounded,
                            color: Theme.of(context).colorScheme.primary,
                          ),
                        ),
                        const SizedBox(width: 12),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              l10n.appTitle,
                              style: Theme.of(context).textTheme.titleLarge,
                            ),
                            Text(
                              l10n.tagline,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ],
                        ),
                      ],
                    ),
                    const SizedBox(height: 28),
                    if (authState.sessionExpiredNotice) ...[
                      AppCard(
                        color: AppColors.warningBgLight,
                        padding: const EdgeInsets.all(12),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.lock_clock_outlined,
                              color: AppColors.warning,
                              size: 20,
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: Text(
                                l10n.sessionExpiredMsg,
                                style: const TextStyle(
                                  color: AppColors.lightTextPrimary,
                                  fontSize: 13,
                                  fontWeight: FontWeight.w500,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                      const SizedBox(height: 18),
                    ],
                    Text(
                      l10n.loginTitle,
                      style: Theme.of(context).textTheme.headlineMedium,
                    ),
                    const SizedBox(height: 6),
                    Text(
                      l10n.loginSubtitle,
                      style: Theme.of(context).textTheme.bodyMedium,
                    ),
                    const SizedBox(height: 24),
                    SegmentedButton<bool>(
                      segments: [
                        ButtonSegment<bool>(
                          value: true,
                          label: Text(l10n.useOtpLogin),
                          icon: const Icon(Icons.sms_outlined, size: 17),
                        ),
                        ButtonSegment<bool>(
                          value: false,
                          label: Text(l10n.usePasswordLogin),
                          icon: const Icon(Icons.password_outlined, size: 17),
                        ),
                      ],
                      selected: {_otpMode},
                      onSelectionChanged: (s) {
                        setState(() => _otpMode = s.first);
                      },
                    ),
                    const SizedBox(height: 20),
                    AppTextField(
                      controller: _mobileCtrl,
                      label: l10n.mobileLabel,
                      hint: l10n.mobileHint,
                      keyboardType: TextInputType.phone,
                      maxLength: 13,
                      prefixIcon: const Icon(Icons.phone_android_rounded),
                      inputFormatters: [
                        FilteringTextInputFormatter.allow(RegExp(r'[0-9+]')),
                      ],
                      validator: AppValidators.validateMobile,
                    ),
                    if (!_otpMode) ...[
                      const SizedBox(height: 16),
                      AppTextField(
                        controller: _passwordCtrl,
                        label: l10n.passwordLabel,
                        obscureText: _obscurePassword,
                        prefixIcon: const Icon(Icons.lock_outline_rounded),
                        suffixIcon: IconButton(
                          icon: Icon(
                            _obscurePassword
                                ? Icons.visibility_off_outlined
                                : Icons.visibility_outlined,
                          ),
                          onPressed: () => setState(
                            () => _obscurePassword = !_obscurePassword,
                          ),
                        ),
                        validator: (v) =>
                            AppValidators.validatePassword(v, required: true),
                      ),
                      Align(
                        alignment: Alignment.centerRight,
                        child: TextButton(
                          onPressed: () => context.push('/forgot-password'),
                          child: Text(l10n.forgotPasswordLink),
                        ),
                      ),
                    ] else
                      const SizedBox(height: 20),
                    AppButton(
                      label: _otpMode ? l10n.requestOtpBtn : l10n.loginBtn,
                      isLoading: _submitting,
                      onPressed: _submit,
                    ),
                    const SizedBox(height: 24),
                    const Divider(),
                    const SizedBox(height: 18),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.center,
                      children: [
                        Text(
                          l10n.newSellerPrompt,
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                        TextButton(
                          onPressed: () => context.push('/seller-type'),
                          child: Text(l10n.registerLink),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
