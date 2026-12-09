import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../l10n/app_localizations.dart';
import 'auth_provider.dart';

class ForgotPasswordScreen extends ConsumerStatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  ConsumerState<ForgotPasswordScreen> createState() =>
      _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends ConsumerState<ForgotPasswordScreen> {
  final _formKey = GlobalKey<FormState>();
  final _mobileCtrl = TextEditingController();
  final _otpCtrl = TextEditingController();
  final _newPassCtrl = TextEditingController();

  bool _otpSent = false;
  bool _loading = false;

  @override
  void dispose() {
    _mobileCtrl.dispose();
    _otpCtrl.dispose();
    _newPassCtrl.dispose();
    super.dispose();
  }

  Future<void> _sendOtp() async {
    final err = AppValidators.validateMobile(_mobileCtrl.text);
    if (err != null) {
      AppFeedback.showError(context, err);
      return;
    }
    setState(() => _loading = true);
    try {
      await ref.read(authRepositoryProvider).requestOtp(
            mobileNumber: _mobileCtrl.text.trim(),
            purpose: 'PASSWORD_RESET',
          );
      if (mounted) {
        setState(() => _otpSent = true);
        AppFeedback.showSuccess(context, 'Reset OTP sent to mobile.');
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _confirmReset() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _loading = true);
    try {
      await ref.read(authRepositoryProvider).resetPasswordConfirm(
            mobileNumber: _mobileCtrl.text.trim(),
            otpCode: _otpCtrl.text.trim(),
            newPassword: _newPassCtrl.text,
          );
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Password updated. Please sign in with your new password.',
        );
        context.pop();
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.resetPasswordTitle)),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(24),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.resetPasswordSubtitle,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 24),
                AppTextField(
                  controller: _mobileCtrl,
                  label: l10n.mobileLabel,
                  keyboardType: TextInputType.phone,
                  readOnly: _otpSent,
                  prefixIcon: const Icon(Icons.phone_android_rounded),
                  inputFormatters: [
                    FilteringTextInputFormatter.allow(RegExp(r'[0-9+]')),
                  ],
                  validator: AppValidators.validateMobile,
                ),
                if (!_otpSent) ...[
                  const SizedBox(height: 20),
                  AppButton(
                    label: l10n.requestOtpBtn,
                    isLoading: _loading,
                    onPressed: _sendOtp,
                  ),
                ] else ...[
                  const SizedBox(height: 16),
                  AppTextField(
                    controller: _otpCtrl,
                    label: '6-Digit OTP',
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    prefixIcon: const Icon(Icons.pin_outlined),
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    validator: AppValidators.validateOtp,
                  ),
                  const SizedBox(height: 16),
                  AppTextField(
                    controller: _newPassCtrl,
                    label: l10n.newPasswordLabel,
                    obscureText: true,
                    prefixIcon: const Icon(Icons.lock_reset_rounded),
                    validator: (v) =>
                        AppValidators.validatePassword(v, required: true),
                  ),
                  const SizedBox(height: 24),
                  AppButton(
                    label: l10n.saveBtn,
                    isLoading: _loading,
                    onPressed: _confirmReset,
                  ),
                ],
              ],
            ),
          ),
        ),
      ),
    );
  }
}
