import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../../kyc/data/kyc_repository.dart';
import 'seller_provider.dart';

class BankAccountsScreen extends ConsumerWidget {
  const BankAccountsScreen({super.key});

  Future<void> _openAddSheet(BuildContext context, WidgetRef ref) async {
    final formKey = GlobalKey<FormState>();
    final holderCtrl = TextEditingController();
    final acctCtrl = TextEditingController();
    final ifscCtrl = TextEditingController();
    final bankCtrl = TextEditingController();
    final branchCtrl = TextEditingController();
    final upiCtrl = TextEditingController();
    var payoutMethod = 'BANK';
    var accountType = 'SAVINGS';
    var isPrimary = true;

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) {
        final l10n = AppLocalizations.of(ctx);
        return StatefulBuilder(
          builder: (ctx, setLocal) => Padding(
            padding: EdgeInsets.only(
              left: 20,
              right: 20,
              top: 20,
              bottom: MediaQuery.of(ctx).viewInsets.bottom + 20,
            ),
            child: SingleChildScrollView(
              child: Form(
                key: formKey,
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Add Settlement Method',
                      style: Theme.of(ctx).textTheme.titleLarge,
                    ),
                    const SizedBox(height: 12),
                    SegmentedButton<String>(
                      segments: [
                        ButtonSegment(
                          value: 'BANK',
                          label: Text(l10n.bankPayoutMethod),
                          icon: const Icon(Icons.account_balance_outlined),
                        ),
                        ButtonSegment(
                          value: 'UPI',
                          label: Text(l10n.upiPayoutMethod),
                          icon: const Icon(Icons.qr_code_2_outlined),
                        ),
                      ],
                      selected: {payoutMethod},
                      onSelectionChanged: (s) {
                        setLocal(() => payoutMethod = s.first);
                      },
                    ),
                    const SizedBox(height: 14),
                    AppTextField(
                      controller: holderCtrl,
                      label: 'Account / UPI Holder Name',
                      validator: (v) =>
                          AppValidators.validateRequired(v, 'Holder name'),
                    ),
                    const SizedBox(height: 12),
                    if (payoutMethod == 'UPI') ...[
                      AppTextField(
                        controller: upiCtrl,
                        label: l10n.upiIdLabel,
                        hint: 'seller@okicici',
                        keyboardType: TextInputType.emailAddress,
                        validator: (v) => AppValidators.validateUpiId(v),
                      ),
                    ] else ...[
                      AppTextField(
                        controller: acctCtrl,
                        label: 'Bank Account Number',
                        keyboardType: TextInputType.number,
                        maxLength: 18,
                        inputFormatters: [
                          FilteringTextInputFormatter.digitsOnly,
                        ],
                        validator: AppValidators.validateBankAccount,
                      ),
                      const SizedBox(height: 12),
                      AppTextField(
                        controller: ifscCtrl,
                        label: 'IFSC Code',
                        hint: 'HDFC0001234',
                        textCapitalization: TextCapitalization.characters,
                        maxLength: 11,
                        validator: AppValidators.validateIfsc,
                      ),
                      const SizedBox(height: 12),
                      AppTextField(
                        controller: bankCtrl,
                        label: 'Bank Name',
                        validator: (v) =>
                            AppValidators.validateRequired(v, 'Bank name'),
                      ),
                      const SizedBox(height: 12),
                      AppTextField(
                        controller: branchCtrl,
                        label: 'Branch Name (Optional)',
                      ),
                      const SizedBox(height: 12),
                      DropdownButtonFormField<String>(
                        initialValue: accountType,
                        decoration: const InputDecoration(
                          labelText: 'Account Type',
                        ),
                        items: const [
                          DropdownMenuItem(
                            value: 'SAVINGS',
                            child: Text('Savings'),
                          ),
                          DropdownMenuItem(
                            value: 'CURRENT',
                            child: Text('Current'),
                          ),
                        ],
                        onChanged: (v) {
                          if (v != null) setLocal(() => accountType = v);
                        },
                      ),
                    ],
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: isPrimary,
                      onChanged: (v) => setLocal(() => isPrimary = v ?? true),
                      controlAffinity: ListTileControlAffinity.leading,
                      title: const Text('Use as primary settlement method'),
                    ),
                    const SizedBox(height: 10),
                    AppButton(
                      label: l10n.saveBtn,
                      onPressed: () async {
                        if (!(formKey.currentState?.validate() ?? false)) return;
                        try {
                          await ref.read(sellerRepositoryProvider).addBankAccount(
                                payoutMethod: payoutMethod,
                                accountHolderName: holderCtrl.text.trim(),
                                accountNumber: payoutMethod == 'BANK'
                                    ? acctCtrl.text.trim()
                                    : null,
                                ifscCode: payoutMethod == 'BANK'
                                    ? ifscCtrl.text.trim()
                                    : null,
                                bankName: payoutMethod == 'BANK'
                                    ? bankCtrl.text.trim()
                                    : null,
                                branchName: payoutMethod == 'BANK'
                                    ? branchCtrl.text.trim()
                                    : null,
                                accountType: accountType,
                                upiId: payoutMethod == 'UPI'
                                    ? upiCtrl.text.trim()
                                    : null,
                                isPrimary: isPrimary,
                              );
                          ref.invalidate(bankAccountsProvider);
                          ref.invalidate(sellerKycProvider);
                          ref.invalidate(sellerDashboardProvider);
                          if (ctx.mounted) Navigator.of(ctx).pop(true);
                        } catch (e) {
                          if (ctx.mounted) AppFeedback.showError(ctx, e);
                        }
                      },
                    ),
                  ],
                ),
              ),
            ),
          ),
        );
      },
    );

    holderCtrl.dispose();
    acctCtrl.dispose();
    ifscCtrl.dispose();
    bankCtrl.dispose();
    branchCtrl.dispose();
    upiCtrl.dispose();

    if (saved == true && context.mounted) {
      AppFeedback.showSuccess(
        context,
        'Payout method saved with encrypted storage.',
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final banksAsync = ref.watch(bankAccountsProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.bankDetailsTitle)),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _openAddSheet(context, ref),
        icon: const Icon(Icons.account_balance_outlined),
        label: const Text('Add Bank / UPI'),
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(bankAccountsProvider.future),
        child: banksAsync.when(
          loading: () => const ListSkeleton(itemCount: 3),
          error: (err, _) => ErrorRetryView(
            error: err,
            onRetry: () => ref.invalidate(bankAccountsProvider),
          ),
          data: (accounts) {
            if (accounts.isEmpty) {
              return ListView(
                children: [
                  EmptyStateView(
                    icon: Icons.account_balance_outlined,
                    title: 'No Settlement Method Linked',
                    description:
                        'Add a bank account or UPI ID to receive fast IMPS, NEFT, or UPI purchase payouts.',
                    actionLabel: 'Add Bank / UPI',
                    onAction: () => _openAddSheet(context, ref),
                  ),
                ],
              );
            }

            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: accounts.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final bank = accounts[index];
                return AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Row(
                              children: [
                                Flexible(
                                  child: Text(
                                    bank.isUpi ? 'UPI Settlement' : bank.bankName,
                                    style:
                                        Theme.of(context).textTheme.titleMedium,
                                  ),
                                ),
                                if (bank.isUpi) ...[
                                  const SizedBox(width: 8),
                                  const StatusBadge(status: 'UPI'),
                                ],
                              ],
                            ),
                          ),
                          StatusBadge(status: bank.verificationStatus),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        bank.accountHolderName,
                        style: Theme.of(context).textTheme.bodyMedium,
                      ),
                      const SizedBox(height: 4),
                      Text(
                        bank.isUpi
                            ? (bank.upiIdMasked ?? bank.accountNumberMasked)
                            : '${bank.accountNumberMasked} • IFSC ${bank.ifscCode} • ${bank.accountType}',
                        style: AppTypography.tabular(
                          Theme.of(context).textTheme.bodySmall!,
                        ),
                      ),
                      if (bank.isPrimary) ...[
                        const SizedBox(height: 6),
                        Text(
                          'Primary Settlement Method',
                          style: Theme.of(context)
                              .textTheme
                              .labelSmall
                              ?.copyWith(
                                color: Theme.of(context).colorScheme.primary,
                              ),
                        ),
                      ],
                    ],
                  ),
                );
              },
            );
          },
        ),
      ),
    );
  }
}
