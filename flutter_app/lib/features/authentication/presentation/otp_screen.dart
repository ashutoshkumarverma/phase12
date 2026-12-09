import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/config/app_config.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../l10n/app_localizations.dart';
import 'auth_provider.dart';

class OtpScreen extends ConsumerStatefulWidget {
  const OtpScreen({
    super.key,
    required this.mobileNumber,
    required this.purpose,
    this.initialCooldownSeconds = AppConfig.otpCooldownSeconds,
  });

  final String mobileNumber;
  final String purpose; // REGISTRATION | LOGIN
  final int initialCooldownSeconds;

  @override
  ConsumerState<OtpScreen> createState() => _OtpScreenState();
}

class _OtpScreenState extends ConsumerState<OtpScreen> {
  final _formKey = GlobalKey<FormState>();
  final _otpCtrl = TextEditingController();

  late int _secondsRemaining;
  Timer? _timer;
  bool _verifying = false;
  bool _resending = false;

  @override
  void initState() {
    super.initState();
    _startCountdown(widget.initialCooldownSeconds);
  }

  void _startCountdown(int seconds) {
    _timer?.cancel();
    setState(() => _secondsRemaining = seconds);
    _timer = Timer.periodic(const Duration(seconds: 1), (timer) {
      if (!mounted) {
        timer.cancel();
        return;
      }
      if (_secondsRemaining <= 1) {
        timer.cancel();
        setState(() => _secondsRemaining = 0);
      } else {
        setState(() => _secondsRemaining--);
      }
    });
  }

  @override
  void dispose() {
    _timer?.cancel();
    _otpCtrl.dispose();
    super.dispose();
  }

  Future<void> _verify() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    setState(() => _verifying = true);
    try {
      final notifier = ref.read(authControllerProvider.notifier);
      if (widget.purpose == 'REGISTRATION') {
        await notifier.verifyRegistrationOtp(
          mobileNumber: widget.mobileNumber,
          otpCode: _otpCtrl.text.trim(),
        );
      } else {
        await notifier.loginWithOtp(
          mobileNumber: widget.mobileNumber,
          otpCode: _otpCtrl.text.trim(),
        );
      }
      if (mounted) context.go('/home');
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _verifying = false);
    }
  }

  Future<void> _resend() async {
    setState(() => _resending = true);
    try {
      final res = await ref.read(authRepositoryProvider).requestOtp(
            mobileNumber: widget.mobileNumber,
            purpose: widget.purpose,
          );
      if (mounted) {
        AppFeedback.showSuccess(context, 'OTP sent to ${widget.mobileNumber}');
        _startCountdown(res.resendCooldownSeconds);
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _resending = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.otpTitle)),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${l10n.otpSubtitle}\n${widget.mobileNumber}',
                  style: Theme.of(context).textTheme.bodyLarge,
                ),
                const SizedBox(height: 24),
                AppTextField(
                  controller: _otpCtrl,
                  label: '6-Digit OTP',
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  prefixIcon: const Icon(Icons.pin_outlined),
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  validator: AppValidators.validateOtp,
                ),
                const SizedBox(height: 20),
                AppButton(
                  label: l10n.otpVerifyBtn,
                  isLoading: _verifying,
                  onPressed: _verify,
                ),
                const SizedBox(height: 18),
                Center(
                  child: _secondsRemaining > 0
                      ? Text(
                          '${l10n.otpResendIn} ${_secondsRemaining}s',
                          style: Theme.of(context).textTheme.bodyMedium,
                        )
                      : TextButton.icon(
                          onPressed: _resending ? null : _resend,
                          icon: const Icon(Icons.refresh_rounded, size: 18),
                          label: Text(l10n.otpResendBtn),
                        ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
