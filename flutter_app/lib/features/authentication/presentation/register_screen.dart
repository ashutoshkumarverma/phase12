import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_enums.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../l10n/app_localizations.dart';
import 'auth_provider.dart';

class RegisterScreen extends ConsumerStatefulWidget {
  const RegisterScreen({
    super.key,
    this.initialCategory = SellerCategory.individual,
  });

  final SellerCategory initialCategory;

  @override
  ConsumerState<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends ConsumerState<RegisterScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameCtrl = TextEditingController();
  final _mobileCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _addr1Ctrl = TextEditingController();
  final _addr2Ctrl = TextEditingController();
  final _cityCtrl = TextEditingController();
  final _stateCtrl = TextEditingController();
  final _pincodeCtrl = TextEditingController();

  late SellerCategory _category;
  bool _obscurePassword = true;
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _category = widget.initialCategory;
  }

  @override
  void dispose() {
    _nameCtrl.dispose();
    _mobileCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _addr1Ctrl.dispose();
    _addr2Ctrl.dispose();
    _cityCtrl.dispose();
    _stateCtrl.dispose();
    _pincodeCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (!(_formKey.currentState?.validate() ?? false)) return;

    setState(() => _submitting = true);
    try {
      final result = await ref
          .read(authControllerProvider.notifier)
          .registerSeller(
            mobileNumber: _mobileCtrl.text.trim(),
            fullName: _nameCtrl.text.trim(),
            sellerCategory: _category,
            email: _emailCtrl.text.trim().isEmpty
                ? null
                : _emailCtrl.text.trim(),
            password:
                _passwordCtrl.text.isEmpty ? null : _passwordCtrl.text,
            addressLine1: _addr1Ctrl.text.trim(),
            addressLine2: _addr2Ctrl.text.trim().isEmpty
                ? null
                : _addr2Ctrl.text.trim(),
            city: _cityCtrl.text.trim(),
            state: _stateCtrl.text.trim(),
            pincode: _pincodeCtrl.text.trim(),
          );
      if (!mounted) return;
      context.push(
        '/otp',
        extra: {
          'mobileNumber': _mobileCtrl.text.trim(),
          'purpose': 'REGISTRATION',
          'cooldownSeconds': result.otp.resendCooldownSeconds,
        },
      );
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.registerTitle)),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  l10n.registerSubtitle,
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 16),
                AppCard(
                  padding: const EdgeInsets.all(14),
                  child: Row(
                    children: [
                      Icon(
                        Icons.badge_outlined,
                        color: Theme.of(context).colorScheme.primary,
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              l10n.sellerCategoryTitle,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                            Text(
                              _category.displayName,
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                          ],
                        ),
                      ),
                      TextButton(
                        onPressed: () => context.pop(),
                        child: const Text('Change'),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 20),
                AppTextField(
                  controller: _nameCtrl,
                  label: l10n.fullNameLabel,
                  prefixIcon: const Icon(Icons.person_outline_rounded),
                  textCapitalization: TextCapitalization.words,
                  validator: (v) =>
                      AppValidators.validateRequired(v, l10n.fullNameLabel),
                ),
                const SizedBox(height: 14),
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
                const SizedBox(height: 14),
                AppTextField(
                  controller: _emailCtrl,
                  label: l10n.emailOptionalLabel,
                  keyboardType: TextInputType.emailAddress,
                  prefixIcon: const Icon(Icons.email_outlined),
                  validator: AppValidators.validateEmailOptional,
                ),
                const SizedBox(height: 14),
                AppTextField(
                  controller: _passwordCtrl,
                  label: l10n.passwordOptionalLabel,
                  obscureText: _obscurePassword,
                  prefixIcon: const Icon(Icons.lock_outline_rounded),
                  suffixIcon: IconButton(
                    icon: Icon(
                      _obscurePassword
                          ? Icons.visibility_off_outlined
                          : Icons.visibility_outlined,
                    ),
                    onPressed: () =>
                        setState(() => _obscurePassword = !_obscurePassword),
                  ),
                  validator: (v) =>
                      AppValidators.validatePassword(v, required: false),
                ),
                const SizedBox(height: 20),
                Text(
                  l10n.addressesTitle,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 12),
                AppTextField(
                  controller: _addr1Ctrl,
                  label: l10n.addressLine1Label,
                  prefixIcon: const Icon(Icons.location_on_outlined),
                  validator: (v) => AppValidators.validateRequired(
                    v,
                    l10n.addressLine1Label,
                    minLength: 3,
                  ),
                ),
                const SizedBox(height: 14),
                AppTextField(
                  controller: _addr2Ctrl,
                  label: l10n.addressLine2Label,
                ),
                const SizedBox(height: 14),
                Row(
                  children: [
                    Expanded(
                      child: AppTextField(
                        controller: _cityCtrl,
                        label: l10n.cityLabel,
                        validator: (v) =>
                            AppValidators.validateRequired(v, l10n.cityLabel),
                      ),
                    ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: AppTextField(
                        controller: _stateCtrl,
                        label: l10n.stateLabel,
                        validator: (v) =>
                            AppValidators.validateRequired(v, l10n.stateLabel),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 14),
                AppTextField(
                  controller: _pincodeCtrl,
                  label: l10n.pincodeLabel,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  validator: AppValidators.validatePincode,
                ),
                const SizedBox(height: 24),
                AppButton(
                  label: l10n.requestOtpBtn,
                  isLoading: _submitting,
                  onPressed: _submit,
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
