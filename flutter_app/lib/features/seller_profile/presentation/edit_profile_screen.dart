import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/constants/app_enums.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/section_header.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../../kyc/data/kyc_repository.dart';
import '../data/seller_models.dart';
import 'seller_provider.dart';

class EditProfileScreen extends ConsumerStatefulWidget {
  const EditProfileScreen({super.key});

  @override
  ConsumerState<EditProfileScreen> createState() => _EditProfileScreenState();
}

class _EditProfileScreenState extends ConsumerState<EditProfileScreen> {
  final _formKey = GlobalKey<FormState>();
  final _fullNameCtrl = TextEditingController();
  final _displayNameCtrl = TextEditingController();
  final _altPhoneCtrl = TextEditingController();
  final _dobCtrl = TextEditingController();
  final _panCtrl = TextEditingController();
  final _bizNameCtrl = TextEditingController();
  final _ownerNameCtrl = TextEditingController();
  final _repNameCtrl = TextEditingController();
  final _repDesignationCtrl = TextEditingController();
  final _repPhoneCtrl = TextEditingController();
  final _bizPhoneCtrl = TextEditingController();
  final _bizEmailCtrl = TextEditingController();
  final _legalNameCtrl = TextEditingController();
  final _gstinCtrl = TextEditingController();
  final _shopLicenseCtrl = TextEditingController();
  final _tradeRegCtrl = TextEditingController();
  final _upgradeReasonCtrl = TextEditingController();

  String _businessType = 'PROPRIETORSHIP';
  bool _gstApplicable = false;
  bool _declarationsAccepted = false;
  SellerCategory _upgradeTarget = SellerCategory.shop;
  bool _hydrated = false;
  bool _saving = false;
  bool _requestingUpgrade = false;

  void _hydrate(SellerProfileModel p) {
    if (_hydrated) return;
    _hydrated = true;
    _fullNameCtrl.text = p.fullName;
    _displayNameCtrl.text = p.displayName ?? p.fullName;
    _altPhoneCtrl.text = p.alternatePhone ?? '';
    _dobCtrl.text = p.dateOfBirth ?? '';
    _declarationsAccepted = p.declarationsAccepted;
    if (p.business != null) {
      _bizNameCtrl.text = p.business!.businessName;
      _legalNameCtrl.text = p.business!.legalEntityName ?? '';
      _ownerNameCtrl.text = p.business!.ownerName ?? p.fullName;
      _repNameCtrl.text = p.business!.authorizedRepName ?? '';
      _repDesignationCtrl.text = p.business!.authorizedRepDesignation ?? '';
      _repPhoneCtrl.text = p.business!.authorizedRepPhone ?? '';
      _bizPhoneCtrl.text = p.business!.businessContactPhone ?? p.mobileNumber;
      _bizEmailCtrl.text = p.business!.businessContactEmail ?? (p.email ?? '');
      _gstApplicable = p.business!.gstApplicable;
      _gstinCtrl.text = p.business!.gstin ?? '';
      _shopLicenseCtrl.text = p.business!.shopLicenseNumber ?? '';
      _tradeRegCtrl.text = p.business!.tradeRegistrationNo ?? '';
      _businessType = p.business!.businessType;
    } else {
      _ownerNameCtrl.text = p.fullName;
      _bizPhoneCtrl.text = p.mobileNumber;
      _bizEmailCtrl.text = p.email ?? '';
    }
    _upgradeTarget = p.sellerCategory == 'SHOP'
        ? SellerCategory.bulk
        : SellerCategory.shop;
  }

  @override
  void dispose() {
    _fullNameCtrl.dispose();
    _displayNameCtrl.dispose();
    _altPhoneCtrl.dispose();
    _dobCtrl.dispose();
    _panCtrl.dispose();
    _bizNameCtrl.dispose();
    _ownerNameCtrl.dispose();
    _repNameCtrl.dispose();
    _repDesignationCtrl.dispose();
    _repPhoneCtrl.dispose();
    _bizPhoneCtrl.dispose();
    _bizEmailCtrl.dispose();
    _legalNameCtrl.dispose();
    _gstinCtrl.dispose();
    _shopLicenseCtrl.dispose();
    _tradeRegCtrl.dispose();
    _upgradeReasonCtrl.dispose();
    super.dispose();
  }

  Future<void> _saveProfile(SellerProfileModel profile) async {
    if (!(_formKey.currentState?.validate() ?? false)) return;

    final isBusinessSeller = profile.sellerCategory != 'INDIVIDUAL';
    if (isBusinessSeller &&
        _gstApplicable &&
        _gstinCtrl.text.trim().isEmpty) {
      AppFeedback.showError(
        context,
        'Enter your valid 15-character GSTIN because GST registration is marked applicable.',
      );
      return;
    }

    setState(() => _saving = true);
    try {
      await ref.read(sellerRepositoryProvider).updateProfile(
            fullName: _fullNameCtrl.text.trim(),
            displayName: _displayNameCtrl.text.trim(),
            alternatePhone: _altPhoneCtrl.text.trim().isEmpty
                ? null
                : _altPhoneCtrl.text.trim(),
            dateOfBirth:
                _dobCtrl.text.trim().isEmpty ? null : _dobCtrl.text.trim(),
            panNumber:
                _panCtrl.text.trim().isEmpty ? null : _panCtrl.text.trim(),
            declarationsAccepted: _declarationsAccepted ? true : null,
            business: isBusinessSeller
                ? {
                    'businessName': _bizNameCtrl.text.trim(),
                    if (_legalNameCtrl.text.trim().isNotEmpty)
                      'legalEntityName': _legalNameCtrl.text.trim(),
                    'businessType': _businessType,
                    'gstApplicable': _gstApplicable,
                    if (_gstApplicable && _gstinCtrl.text.trim().isNotEmpty)
                      'gstin': _gstinCtrl.text.trim().toUpperCase(),
                    if (_shopLicenseCtrl.text.trim().isNotEmpty)
                      'shopLicenseNumber': _shopLicenseCtrl.text.trim(),
                    if (_tradeRegCtrl.text.trim().isNotEmpty)
                      'tradeRegistrationNo': _tradeRegCtrl.text.trim(),
                    if (_ownerNameCtrl.text.trim().isNotEmpty)
                      'ownerName': _ownerNameCtrl.text.trim(),
                    if (_repNameCtrl.text.trim().isNotEmpty)
                      'authorizedRepName': _repNameCtrl.text.trim(),
                    if (_repDesignationCtrl.text.trim().isNotEmpty)
                      'authorizedRepDesignation':
                          _repDesignationCtrl.text.trim(),
                    if (_repPhoneCtrl.text.trim().isNotEmpty)
                      'authorizedRepPhone': _repPhoneCtrl.text.trim(),
                    if (_bizPhoneCtrl.text.trim().isNotEmpty)
                      'businessContactPhone': _bizPhoneCtrl.text.trim(),
                    if (_bizEmailCtrl.text.trim().isNotEmpty)
                      'businessContactEmail': _bizEmailCtrl.text.trim(),
                  }
                : null,
          );
      ref.invalidate(sellerProfileProvider);
      ref.invalidate(sellerDashboardProvider);
      ref.invalidate(sellerKycProvider);
      if (mounted) {
        AppFeedback.showSuccess(context, 'Profile updated successfully.');
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Future<void> _requestCategoryUpgrade() async {
    if (_upgradeReasonCtrl.text.trim().length < 5) {
      AppFeedback.showError(
        context,
        'Please describe your shop or monthly bulk volume (min 5 chars).',
      );
      return;
    }
    setState(() => _requestingUpgrade = true);
    try {
      await ref.read(sellerRepositoryProvider).requestCategoryChange(
            requestedCategory: _upgradeTarget,
            reason: _upgradeReasonCtrl.text.trim(),
          );
      ref.invalidate(sellerProfileProvider);
      if (mounted) {
        _upgradeReasonCtrl.clear();
        AppFeedback.showSuccess(
          context,
          'Category upgrade request submitted for admin approval.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _requestingUpgrade = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final profileAsync = ref.watch(sellerProfileProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.personalInfoTitle)),
      body: profileAsync.when(
        loading: () => const ListSkeleton(itemCount: 3),
        error: (err, _) => ErrorRetryView(
          error: err,
          onRetry: () => ref.invalidate(sellerProfileProvider),
        ),
        data: (profile) {
          _hydrate(profile);
          final isIndividual = profile.sellerCategory == 'INDIVIDUAL';
          final isShop = profile.sellerCategory == 'SHOP';
          final isBulk = profile.sellerCategory == 'BULK';

          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    AppCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            l10n.personalInfoTitle,
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const SizedBox(height: 14),
                          AppTextField(
                            controller: _fullNameCtrl,
                            label: l10n.fullNameLabel,
                            validator: (v) => AppValidators.validateRequired(
                              v,
                              'Full name',
                            ),
                          ),
                          const SizedBox(height: 12),
                          AppTextField(
                            controller: _displayNameCtrl,
                            label: 'Display Name',
                          ),
                          const SizedBox(height: 12),
                          AppTextField(
                            controller: _altPhoneCtrl,
                            label: 'Alternate Phone (Optional)',
                            keyboardType: TextInputType.phone,
                            maxLength: 13,
                            validator: (v) {
                              if (v == null || v.trim().isEmpty) return null;
                              return AppValidators.validateMobile(v);
                            },
                          ),
                          if (isIndividual) ...[
                            const SizedBox(height: 12),
                            AppTextField(
                              controller: _dobCtrl,
                              label: profile.dobRequired
                                  ? '${l10n.dobLabel} (Required)'
                                  : '${l10n.dobLabel} (Optional)',
                              hint: '1995-08-15',
                              validator: (v) =>
                                  AppValidators.validateDobOptional(
                                v,
                                required: profile.dobRequired,
                              ),
                            ),
                          ],
                          const SizedBox(height: 12),
                          AppTextField(
                            controller: _panCtrl,
                            label: profile.panMasked != null
                                ? 'Update PAN (Current: ${profile.panMasked})'
                                : 'PAN Number',
                            hint: 'ABCDE1234F',
                            textCapitalization: TextCapitalization.characters,
                            maxLength: 10,
                            validator: (v) => AppValidators.validatePan(
                              v,
                              required: profile.panMasked == null &&
                                  !isIndividual,
                            ),
                          ),
                        ],
                      ),
                    ),
                    if (!isIndividual) ...[
                      const SizedBox(height: 16),
                      AppCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              isShop
                                  ? 'Mobile Shop Details'
                                  : 'Bulk / Wholesaler Business Details',
                              style: Theme.of(context).textTheme.titleMedium,
                            ),
                            const SizedBox(height: 14),
                            AppTextField(
                              controller: _bizNameCtrl,
                              label: isShop ? 'Shop Name' : 'Business Name',
                              validator: (v) => AppValidators.validateRequired(
                                v,
                                isShop ? 'Shop name' : 'Business name',
                              ),
                            ),
                            if (isShop) ...[
                              const SizedBox(height: 12),
                              AppTextField(
                                controller: _ownerNameCtrl,
                                label: l10n.ownerNameLabel,
                                validator: (v) =>
                                    AppValidators.validateRequired(
                                  v,
                                  l10n.ownerNameLabel,
                                ),
                              ),
                            ],
                            const SizedBox(height: 12),
                            AppTextField(
                              controller: _repNameCtrl,
                              label: isBulk
                                  ? '${l10n.authorizedRepNameLabel} (Required)'
                                  : '${l10n.authorizedRepNameLabel} (Optional)',
                              validator: isBulk
                                  ? (v) => AppValidators.validateRequired(
                                        v,
                                        l10n.authorizedRepNameLabel,
                                      )
                                  : null,
                            ),
                            const SizedBox(height: 12),
                            Row(
                              children: [
                                Expanded(
                                  child: AppTextField(
                                    controller: _repDesignationCtrl,
                                    label: 'Rep Role (Optional)',
                                  ),
                                ),
                                const SizedBox(width: 10),
                                Expanded(
                                  child: AppTextField(
                                    controller: _repPhoneCtrl,
                                    label: l10n.authorizedRepPhoneLabel,
                                    keyboardType: TextInputType.phone,
                                    validator: (v) {
                                      if (v == null || v.trim().isEmpty) {
                                        return null;
                                      }
                                      return AppValidators.validateMobile(v);
                                    },
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 12),
                            AppTextField(
                              controller: _bizPhoneCtrl,
                              label: 'Business Contact Phone',
                              keyboardType: TextInputType.phone,
                              validator: (v) {
                                if (v == null || v.trim().isEmpty) return null;
                                return AppValidators.validateMobile(v);
                              },
                            ),
                            const SizedBox(height: 12),
                            AppTextField(
                              controller: _bizEmailCtrl,
                              label: 'Business Contact Email (Optional)',
                              keyboardType: TextInputType.emailAddress,
                              validator: AppValidators.validateEmailOptional,
                            ),
                            const SizedBox(height: 12),
                            AppTextField(
                              controller: _legalNameCtrl,
                              label: 'Registered Legal Entity (Optional)',
                            ),
                            const SizedBox(height: 12),
                            DropdownButtonFormField<String>(
                              initialValue: _businessType,
                              decoration: const InputDecoration(
                                labelText: 'Business Type',
                              ),
                              items: const [
                                DropdownMenuItem(
                                  value: 'PROPRIETORSHIP',
                                  child: Text('Proprietorship'),
                                ),
                                DropdownMenuItem(
                                  value: 'PARTNERSHIP',
                                  child: Text('Partnership'),
                                ),
                                DropdownMenuItem(
                                  value: 'LLP',
                                  child: Text('LLP'),
                                ),
                                DropdownMenuItem(
                                  value: 'PVT_LTD',
                                  child: Text('Private Limited'),
                                ),
                                DropdownMenuItem(
                                  value: 'UNREGISTERED_SHOP',
                                  child: Text('Unregistered Local Shop'),
                                ),
                              ],
                              onChanged: (v) {
                                if (v != null) {
                                  setState(() => _businessType = v);
                                }
                              },
                            ),
                            const SizedBox(height: 10),
                            SwitchListTile(
                              contentPadding: EdgeInsets.zero,
                              title: Text(l10n.gstRegisteredLabel),
                              subtitle: Text(
                                l10n.gstNotApplicableHint,
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                              value: _gstApplicable,
                              onChanged: (val) =>
                                  setState(() => _gstApplicable = val),
                            ),
                            if (_gstApplicable) ...[
                              const SizedBox(height: 8),
                              AppTextField(
                                controller: _gstinCtrl,
                                label: 'GSTIN (15 Characters)',
                                hint: '24ABCDE1234F1Z5',
                                textCapitalization:
                                    TextCapitalization.characters,
                                maxLength: 15,
                                validator: (v) => AppValidators.validateGstin(
                                  v,
                                  required: _gstApplicable,
                                ),
                              ),
                            ],
                            const SizedBox(height: 12),
                            AppTextField(
                              controller: _shopLicenseCtrl,
                              label: 'Shop Act / Municipal License (Optional)',
                            ),
                            const SizedBox(height: 12),
                            AppTextField(
                              controller: _tradeRegCtrl,
                              label: 'Trade / Udyam Registration No (Optional)',
                            ),
                          ],
                        ),
                      ),
                    ],
                    const SizedBox(height: 16),
                    AppCard(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            l10n.declarationsTitle,
                            style: Theme.of(context).textTheme.titleMedium,
                          ),
                          const SizedBox(height: 6),
                          CheckboxListTile(
                            contentPadding: EdgeInsets.zero,
                            controlAffinity: ListTileControlAffinity.leading,
                            value: _declarationsAccepted,
                            onChanged: (v) => setState(
                              () => _declarationsAccepted = v ?? false,
                            ),
                            title: Text(
                              l10n.declarationsConsentLabel,
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    AppButton(
                      label: l10n.saveBtn,
                      isLoading: _saving,
                      onPressed: () => _saveProfile(profile),
                    ),
                  ],
                ),
              ),
              if (profile.sellerCategory != 'BULK') ...[
                const SizedBox(height: 24),
                const SectionHeader(title: 'Seller Category Upgrade'),
                const SizedBox(height: 8),
                AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Current: ${profile.sellerCategory}',
                            style: Theme.of(context).textTheme.titleSmall,
                          ),
                          if (profile.categoryChangeStatus != 'NONE')
                            StatusBadge(status: profile.categoryChangeStatus),
                        ],
                      ),
                      const SizedBox(height: 12),
                      DropdownButtonFormField<SellerCategory>(
                        initialValue: _upgradeTarget,
                        decoration: const InputDecoration(
                          labelText: 'Request Category',
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: SellerCategory.shop,
                            child: Text('Mobile Shop Owner'),
                          ),
                          DropdownMenuItem(
                            value: SellerCategory.bulk,
                            child: Text('Bulk Seller / Wholesaler'),
                          ),
                        ],
                        onChanged: (v) {
                          if (v != null) setState(() => _upgradeTarget = v);
                        },
                      ),
                      const SizedBox(height: 12),
                      AppTextField(
                        controller: _upgradeReasonCtrl,
                        label: 'Reason / Monthly Phone Volume',
                        hint: 'e.g. Retail store averaging 25 devices/month',
                        maxLines: 2,
                      ),
                      const SizedBox(height: 12),
                      AppButton(
                        label: 'Request Upgrade',
                        variant: AppButtonVariant.secondary,
                        isLoading: _requestingUpgrade,
                        onPressed: _requestCategoryUpgrade,
                      ),
                    ],
                  ),
                ),
              ],
              const SizedBox(height: 24),
            ],
          );
        },
      ),
    );
  }
}
