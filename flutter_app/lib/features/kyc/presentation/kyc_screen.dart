import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/utils/date_formatter.dart';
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
import '../../seller_profile/presentation/seller_provider.dart';
import '../data/kyc_models.dart';
import '../data/kyc_repository.dart';

class KycScreen extends ConsumerStatefulWidget {
  const KycScreen({super.key});

  @override
  ConsumerState<KycScreen> createState() => _KycScreenState();
}

class _KycScreenState extends ConsumerState<KycScreen> {
  final _formKey = GlobalKey<FormState>();
  final _digilockerCodeCtrl = TextEditingController();
  final _last4Ctrl = TextEditingController();
  final _panCtrl = TextEditingController();
  final _gstinCtrl = TextEditingController();

  String _kycMethod = 'DIGILOCKER';
  String _selectedDocType = 'PAN_CARD';
  bool _consentAccepted = false;
  bool _submitting = false;
  bool _requestingFallback = false;
  bool _uploadingDoc = false;
  KycInitiateResultModel? _lastInitiateResult;

  @override
  void dispose() {
    _digilockerCodeCtrl.dispose();
    _last4Ctrl.dispose();
    _panCtrl.dispose();
    _gstinCtrl.dispose();
    super.dispose();
  }

  Future<void> _initiateKyc(SellerKycDetailsModel data) async {
    if (!(_formKey.currentState?.validate() ?? false)) return;
    if (!_consentAccepted) {
      AppFeedback.showError(
        context,
        'Please accept the KYC verification consent before initiating verification.',
      );
      return;
    }
    if (_kycMethod == 'MANUAL_DOCUMENT_REVIEW' && data.documents.isEmpty) {
      AppFeedback.showError(
        context,
        'Upload at least one supporting document above before submitting for manual review.',
      );
      return;
    }

    setState(() => _submitting = true);
    try {
      final result = await ref
          .read(kycRepositoryProvider)
          .initiateAuthorizedKyc(
            kycMethod: _kycMethod,
            digilockerAuthCode: _digilockerCodeCtrl.text.trim().isEmpty
                ? null
                : _digilockerCodeCtrl.text.trim(),
            aadhaarLast4: _last4Ctrl.text.trim().isEmpty
                ? null
                : _last4Ctrl.text.trim(),
            panNumber:
                _panCtrl.text.trim().isEmpty ? null : _panCtrl.text.trim(),
            gstinVerified: _gstinCtrl.text.trim().isEmpty
                ? null
                : _gstinCtrl.text.trim(),
            consentAccepted: true,
            consentText:
                'I authorize ReCom Procurement to verify my masked KYC extract via an authorized provider or compliance document review strictly for seller onboarding without storing full Aadhaar numbers or OTPs.',
          );
      setState(() => _lastInitiateResult = result);
      ref.invalidate(sellerKycProvider);
      ref.invalidate(sellerProfileProvider);
      ref.invalidate(sellerDashboardProvider);
      if (mounted) {
        if (result.providerSuccess) {
          AppFeedback.showSuccess(
            context,
            'Identity verification submitted (${result.verificationReference}).',
          );
        } else {
          AppFeedback.showError(
            context,
            result.failureReason ??
                'Authorized KYC check failed. You may retry or switch to Manual Compliance Review.',
          );
        }
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _submitting = false);
    }
  }

  Future<void> _triggerManualFallback() async {
    setState(() => _requestingFallback = true);
    try {
      await ref.read(kycRepositoryProvider).requestManualFallback(
            remarks:
                'Seller requested manual compliance document review after automated verification check.',
          );
      setState(() => _lastInitiateResult = null);
      ref.invalidate(sellerKycProvider);
      ref.invalidate(sellerProfileProvider);
      ref.invalidate(sellerDashboardProvider);
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Switched to Manual Compliance Review. Our team will verify your uploaded documents.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _requestingFallback = false);
    }
  }

  Future<void> _uploadDocument({required bool fromCamera}) async {
    setState(() => _uploadingDoc = true);
    try {
      File? file;
      bool isImage = true;
      if (fromCamera) {
        final picked = await ImagePicker().pickImage(
          source: ImageSource.camera,
          imageQuality: 85,
        );
        if (picked != null) file = File(picked.path);
      } else {
        final result = await FilePicker.platform.pickFiles(
          type: FileType.custom,
          allowedExtensions: ['jpg', 'jpeg', 'png', 'pdf'],
        );
        if (result != null && result.files.single.path != null) {
          file = File(result.files.single.path!);
          final ext = result.files.single.extension?.toLowerCase();
          isImage = ext != 'pdf';
        }
      }

      if (file == null) return;

      await ref.read(kycRepositoryProvider).uploadAndAttachKycDocument(
            file: file,
            documentType: _selectedDocType,
            isImage: isImage,
          );
      ref.invalidate(sellerKycProvider);
      ref.invalidate(sellerProfileProvider);
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Document uploaded. Submit or update verification below when ready.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _uploadingDoc = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final kycAsync = ref.watch(sellerKycProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.kycVerificationTitle)),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(sellerKycProvider.future),
        child: kycAsync.when(
          loading: () => const ListSkeleton(itemCount: 4),
          error: (err, _) => ErrorRetryView(
            error: err,
            onRetry: () => ref.invalidate(sellerKycProvider),
          ),
          data: (data) => _buildContent(context, data),
        ),
      ),
    );
  }

  Widget _buildContent(BuildContext context, SellerKycDetailsModel data) {
    final l10n = AppLocalizations.of(context);
    final latest = data.latestSubmission;
    final tracker = data.progressTracker;
    final stage = tracker?.currentStage ?? data.kycProgressStage;

    final providerFailed = (_lastInitiateResult != null &&
            !_lastInitiateResult!.providerSuccess) ||
        (latest != null &&
            ['FAILED', 'MISMATCH', 'UNAVAILABLE']
                .contains(latest.providerStatus) &&
            !latest.manualFallbackUsed);

    final canSubmit = stage == 'NOT_STARTED' ||
        stage == 'INCOMPLETE' ||
        stage == 'ADDITIONAL_INFO_REQUESTED' ||
        stage == 'REJECTED';

    return ListView(
      padding: const EdgeInsets.all(16),
      physics: const AlwaysScrollableScrollPhysics(),
      children: [
        // 7-State Progress Tracker Card
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      l10n.kycProgressTitle,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  StatusBadge(status: stage),
                ],
              ),
              const SizedBox(height: 6),
              Text(
                'Category: ${data.sellerCategory} • Onboarding: ${data.onboardingStatus.replaceAll('_', ' ')}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              if (tracker != null && tracker.steps.isNotEmpty) ...[
                const SizedBox(height: 14),
                ...tracker.steps.asMap().entries.map((entry) {
                  final idx = entry.key;
                  final step = entry.value;
                  final isRejected = step.key == 'REJECTED';
                  final dotColor = isRejected
                      ? AppColors.danger
                      : step.completed
                          ? AppColors.success
                          : step.active
                              ? Theme.of(context).colorScheme.primary
                              : Theme.of(context).dividerColor;

                  return Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.center,
                      children: [
                        Container(
                          width: 24,
                          height: 24,
                          decoration: BoxDecoration(
                            color: dotColor.withValues(alpha: 0.14),
                            shape: BoxShape.circle,
                            border: Border.all(color: dotColor, width: 1.5),
                          ),
                          child: Center(
                            child: step.completed
                                ? Icon(Icons.check, size: 14, color: dotColor)
                                : Text(
                                    '${idx + 1}',
                                    style: TextStyle(
                                      fontSize: 11,
                                      fontWeight: FontWeight.w700,
                                      color: dotColor,
                                    ),
                                  ),
                          ),
                        ),
                        const SizedBox(width: 10),
                        Expanded(
                          child: Text(
                            step.label,
                            style: Theme.of(context)
                                .textTheme
                                .bodyMedium
                                ?.copyWith(
                                  fontWeight: step.active
                                      ? FontWeight.w700
                                      : FontWeight.w500,
                                ),
                          ),
                        ),
                        if (step.active)
                          Text(
                            'Current',
                            style: Theme.of(context)
                                .textTheme
                                .labelSmall
                                ?.copyWith(color: dotColor),
                          ),
                      ],
                    ),
                  );
                }),
              ],
              if (tracker != null && tracker.actionInstructions.isNotEmpty) ...[
                const SizedBox(height: 6),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: (stage == 'REJECTED'
                            ? AppColors.danger
                            : stage == 'ADDITIONAL_INFO_REQUESTED' ||
                                    providerFailed
                                ? AppColors.warning
                                : Theme.of(context).colorScheme.primary)
                        .withValues(alpha: 0.08),
                    borderRadius: BorderRadius.circular(8),
                  ),
                  child: Text(
                    tracker.actionInstructions,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
              ],
              if (tracker != null &&
                  tracker.missingRequirements.isNotEmpty) ...[
                const SizedBox(height: 12),
                Text(
                  'Pending Checklist',
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                const SizedBox(height: 6),
                ...tracker.missingRequirements.map(
                  (item) => Padding(
                    padding: const EdgeInsets.only(bottom: 4),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(
                          Icons.radio_button_unchecked_rounded,
                          size: 14,
                          color: AppColors.warning,
                        ),
                        const SizedBox(width: 6),
                        Expanded(
                          child: Text(
                            item,
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  children: [
                    TextButton.icon(
                      onPressed: () => context.push('/profile/edit'),
                      icon: const Icon(Icons.person_outline_rounded, size: 16),
                      label: const Text('Update Profile'),
                    ),
                    TextButton.icon(
                      onPressed: () => context.push('/profile/banks'),
                      icon: const Icon(Icons.account_balance_outlined, size: 16),
                      label: const Text('Add Bank / UPI'),
                    ),
                  ],
                ),
              ],
              if (latest != null) ...[
                const SizedBox(height: 10),
                const Divider(height: 1),
                const SizedBox(height: 10),
                Wrap(
                  spacing: 8,
                  runSpacing: 6,
                  crossAxisAlignment: WrapCrossAlignment.center,
                  children: [
                    Text(
                      'Method: ${latest.kycMethod.replaceAll('_', ' ')}',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                    if (latest.providerStatus != null)
                      StatusBadge(status: latest.providerStatus!),
                    if (latest.manualFallbackUsed)
                      const StatusBadge(status: 'MANUAL_FALLBACK'),
                  ],
                ),
                const SizedBox(height: 4),
                Text(
                  'Ref: ${latest.verificationReference}',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ],
            ],
          ),
        ),

        // Manual Fallback Banner on Provider Failure
        if (providerFailed && (tracker?.manualFallbackEligible ?? false)) ...[
          const SizedBox(height: 12),
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Manual Compliance Review Available',
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                const SizedBox(height: 4),
                Text(
                  'Since automated verification could not finish, you can submit your uploaded KYC documents directly for human compliance review.',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 10),
                AppButton(
                  label: l10n.manualFallbackBtn,
                  variant: AppButtonVariant.secondary,
                  isLoading: _requestingFallback,
                  onPressed: _triggerManualFallback,
                ),
              ],
            ),
          ),
        ],

        const SizedBox(height: 16),

        // Document Upload Section
        const SectionHeader(title: 'Verification Documents'),
        const SizedBox(height: 8),
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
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
                child: Text(
                  l10n.uploadNoteDisclaimer,
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                initialValue: _selectedDocType,
                decoration: const InputDecoration(labelText: 'Document Type'),
                items: const [
                  DropdownMenuItem(value: 'PAN_CARD', child: Text('PAN Card')),
                  DropdownMenuItem(
                    value: 'AUTHORIZED_KYC_EXTRACT',
                    child: Text('DigiLocker / Authorized KYC Extract'),
                  ),
                  DropdownMenuItem(
                    value: 'SHOP_LICENSE',
                    child: Text('Shop Act / Trade License'),
                  ),
                  DropdownMenuItem(
                    value: 'GST_CERTIFICATE',
                    child: Text('GST Registration Certificate'),
                  ),
                  DropdownMenuItem(
                    value: 'CANCELLED_CHEQUE',
                    child: Text('Cancelled Cheque'),
                  ),
                  DropdownMenuItem(
                    value: 'ADDRESS_PROOF',
                    child: Text('Address Proof'),
                  ),
                ],
                onChanged: (v) {
                  if (v != null) setState(() => _selectedDocType = v);
                },
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: AppButton(
                      label: 'Camera',
                      variant: AppButtonVariant.secondary,
                      icon: Icons.camera_alt_outlined,
                      isLoading: _uploadingDoc,
                      onPressed: () => _uploadDocument(fromCamera: true),
                    ),
                  ),
                  const SizedBox(width: 10),
                  Expanded(
                    child: AppButton(
                      label: 'Upload File',
                      icon: Icons.upload_file_outlined,
                      isLoading: _uploadingDoc,
                      onPressed: () => _uploadDocument(fromCamera: false),
                    ),
                  ),
                ],
              ),
              if (data.documents.isNotEmpty) ...[
                const SizedBox(height: 14),
                const Divider(height: 1),
                const SizedBox(height: 10),
                ...data.documents.map(
                  (doc) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Icon(Icons.insert_drive_file_outlined, size: 18),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                doc.documentType.replaceAll('_', ' '),
                                style: Theme.of(context).textTheme.titleSmall,
                              ),
                              Text(
                                doc.originalFilename,
                                style: Theme.of(context).textTheme.bodySmall,
                                overflow: TextOverflow.ellipsis,
                              ),
                              if (doc.remarks != null &&
                                  doc.remarks!.isNotEmpty)
                                Text(
                                  doc.remarks!,
                                  style: Theme.of(context)
                                      .textTheme
                                      .bodySmall
                                      ?.copyWith(color: AppColors.danger),
                                ),
                            ],
                          ),
                        ),
                        StatusBadge(status: doc.verificationStatus),
                      ],
                    ),
                  ),
                ),
              ],
            ],
          ),
        ),

        // Authorized KYC Verification Initiation Form
        if (canSubmit) ...[
          const SizedBox(height: 16),
          const SectionHeader(title: 'Authorized Identity Verification'),
          const SizedBox(height: 8),
          AppCard(
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  DropdownButtonFormField<String>(
                    initialValue: _kycMethod,
                    decoration: const InputDecoration(
                      labelText: 'Verification Provider Method',
                    ),
                    items: const [
                      DropdownMenuItem(
                        value: 'DIGILOCKER',
                        child: Text('DigiLocker Authorized Verification'),
                      ),
                      DropdownMenuItem(
                        value: 'PAN_GST_VERIFICATION',
                        child: Text('PAN / Business GST Verification'),
                      ),
                      DropdownMenuItem(
                        value: 'UIDAI_AUTHORIZED_GATEWAY',
                        child: Text('Authorized KYC Gateway'),
                      ),
                      DropdownMenuItem(
                        value: 'MANUAL_DOCUMENT_REVIEW',
                        child: Text('Manual Compliance Document Review'),
                      ),
                    ],
                    onChanged: (v) {
                      if (v != null) setState(() => _kycMethod = v);
                    },
                  ),
                  if (_kycMethod == 'DIGILOCKER') ...[
                    const SizedBox(height: 12),
                    AppTextField(
                      controller: _digilockerCodeCtrl,
                      label: 'DigiLocker Consent / Session Token (Optional)',
                      hint: 'Provided by DigiLocker authorization redirect',
                    ),
                  ],
                  const SizedBox(height: 12),
                  AppTextField(
                    controller: _panCtrl,
                    label: data.panMasked != null
                        ? 'PAN (Saved: ${data.panMasked})'
                        : 'PAN Number',
                    hint: 'ABCDE1234F',
                    textCapitalization: TextCapitalization.characters,
                    maxLength: 10,
                    validator: (v) => AppValidators.validatePan(
                      v,
                      required: _kycMethod == 'PAN_GST_VERIFICATION' &&
                          data.panMasked == null,
                    ),
                  ),
                  const SizedBox(height: 12),
                  AppTextField(
                    controller: _last4Ctrl,
                    label: 'Aadhaar Last 4 Digits Only (Optional)',
                    hint: 'Last 4 digits only — never full 12-digit Aadhaar',
                    keyboardType: TextInputType.number,
                    maxLength: 4,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    validator: (v) {
                      final val = v?.trim() ?? '';
                      if (val.isEmpty) return null;
                      if (val.length != 4) {
                        return 'Enter exactly the last 4 digits only';
                      }
                      return null;
                    },
                  ),
                  if (data.sellerCategory != 'INDIVIDUAL' &&
                      (data.gstApplicable || _gstinCtrl.text.isNotEmpty)) ...[
                    const SizedBox(height: 12),
                    AppTextField(
                      controller: _gstinCtrl,
                      label: data.gstApplicable
                          ? 'GSTIN (Applicable to your business)'
                          : 'GSTIN (Optional)',
                      hint: data.gstinOnProfile ?? '24ABCDE1234F1Z5',
                      textCapitalization: TextCapitalization.characters,
                      maxLength: 15,
                      validator: (v) => AppValidators.validateGstin(
                        v,
                        required: data.gstApplicable &&
                            (data.gstinOnProfile == null ||
                                data.gstinOnProfile!.isEmpty),
                      ),
                    ),
                  ],
                  const SizedBox(height: 10),
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: _consentAccepted,
                    onChanged: (v) =>
                        setState(() => _consentAccepted = v ?? false),
                    controlAffinity: ListTileControlAffinity.leading,
                    title: Text(
                      'I give explicit consent to verify my identity through an authorized KYC provider or document compliance review.',
                      style: Theme.of(context).textTheme.bodySmall,
                    ),
                  ),
                  const SizedBox(height: 12),
                  AppButton(
                    label: l10n.initiateVerificationBtn,
                    isLoading: _submitting,
                    onPressed: () => _initiateKyc(data),
                  ),
                ],
              ),
            ),
          ),
        ],

        if (data.history.isNotEmpty) ...[
          const SizedBox(height: 16),
          const SectionHeader(title: 'KYC Audit History'),
          const SizedBox(height: 8),
          AppCard(
            child: Column(
              children: data.history
                  .map(
                    (h) => Padding(
                      padding: const EdgeInsets.only(bottom: 10),
                      child: Row(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Icon(Icons.history_rounded, size: 18),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  '${h.action} → ${h.newStatus.replaceAll('_', ' ')}',
                                  style: Theme.of(context).textTheme.titleSmall,
                                ),
                                if (h.remarks != null && h.remarks!.isNotEmpty)
                                  Text(
                                    h.remarks!,
                                    style:
                                        Theme.of(context).textTheme.bodySmall,
                                  ),
                                Text(
                                  DateFormatter.formatDateTime(h.createdAt),
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                              ],
                            ),
                          ),
                        ],
                      ),
                    ),
                  )
                  .toList(),
            ),
          ),
        ],
        const SizedBox(height: 24),
      ],
    );
  }
}
