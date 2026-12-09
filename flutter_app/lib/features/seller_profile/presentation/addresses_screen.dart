import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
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
import 'seller_provider.dart';

class AddressesScreen extends ConsumerWidget {
  const AddressesScreen({super.key});

  Future<void> _openAddDialog(BuildContext context, WidgetRef ref) async {
    final formKey = GlobalKey<FormState>();
    final line1Ctrl = TextEditingController();
    final line2Ctrl = TextEditingController();
    final cityCtrl = TextEditingController();
    final stateCtrl = TextEditingController(text: 'Gujarat');
    final pinCtrl = TextEditingController();
    var addrType = 'PICKUP';
    var isPrimary = true;

    final saved = await showModalBottomSheet<bool>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
      ),
      builder: (ctx) => StatefulBuilder(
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
                    'Add Pickup / Business Address',
                    style: Theme.of(ctx).textTheme.titleLarge,
                  ),
                  const SizedBox(height: 14),
                  DropdownButtonFormField<String>(
                    initialValue: addrType,
                    decoration:
                        const InputDecoration(labelText: 'Address Type'),
                    items: const [
                      DropdownMenuItem(value: 'PICKUP', child: Text('Pickup')),
                      DropdownMenuItem(
                        value: 'RESIDENTIAL',
                        child: Text('Residential'),
                      ),
                      DropdownMenuItem(value: 'SHOP', child: Text('Shop')),
                      DropdownMenuItem(
                        value: 'WAREHOUSE',
                        child: Text('Warehouse'),
                      ),
                    ],
                    onChanged: (v) {
                      if (v != null) setLocal(() => addrType = v);
                    },
                  ),
                  const SizedBox(height: 12),
                  AppTextField(
                    controller: line1Ctrl,
                    label: 'Address Line 1',
                    validator: (v) =>
                        AppValidators.validateRequired(v, 'Address Line 1'),
                  ),
                  const SizedBox(height: 12),
                  AppTextField(
                    controller: line2Ctrl,
                    label: 'Landmark / Area (Optional)',
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: AppTextField(
                          controller: cityCtrl,
                          label: 'City',
                          validator: (v) =>
                              AppValidators.validateRequired(v, 'City'),
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: AppTextField(
                          controller: stateCtrl,
                          label: 'State',
                          validator: (v) =>
                              AppValidators.validateRequired(v, 'State'),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  AppTextField(
                    controller: pinCtrl,
                    label: '6-Digit Pincode',
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    validator: AppValidators.validatePincode,
                  ),
                  CheckboxListTile(
                    contentPadding: EdgeInsets.zero,
                    value: isPrimary,
                    onChanged: (v) => setLocal(() => isPrimary = v ?? true),
                    controlAffinity: ListTileControlAffinity.leading,
                    title: const Text('Set as primary address'),
                  ),
                  const SizedBox(height: 10),
                  AppButton(
                    label: AppLocalizations.of(ctx).saveBtn,
                    onPressed: () async {
                      if (!(formKey.currentState?.validate() ?? false)) return;
                      try {
                        await ref.read(sellerRepositoryProvider).addAddress(
                              addressType: addrType,
                              line1: line1Ctrl.text.trim(),
                              line2: line2Ctrl.text.trim(),
                              city: cityCtrl.text.trim(),
                              state: stateCtrl.text.trim(),
                              pincode: pinCtrl.text.trim(),
                              isPrimary: isPrimary,
                            );
                        ref.invalidate(sellerProfileProvider);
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
      ),
    );

    line1Ctrl.dispose();
    line2Ctrl.dispose();
    cityCtrl.dispose();
    stateCtrl.dispose();
    pinCtrl.dispose();
    if (saved == true && context.mounted) {
      AppFeedback.showSuccess(context, 'Address added successfully.');
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final l10n = AppLocalizations.of(context);
    final profileAsync = ref.watch(sellerProfileProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.addressesTitle)),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _openAddDialog(context, ref),
        icon: const Icon(Icons.add_location_alt_outlined),
        label: const Text('Add Address'),
      ),
      body: profileAsync.when(
        loading: () => const ListSkeleton(itemCount: 3),
        error: (err, _) => ErrorRetryView(
          error: err,
          onRetry: () => ref.invalidate(sellerProfileProvider),
        ),
        data: (profile) {
          if (profile.addresses.isEmpty) {
            return EmptyStateView(
              icon: Icons.location_off_outlined,
              title: 'No Saved Addresses',
              description:
                  'Add a pickup or business address for doorstep courier collection.',
              actionLabel: 'Add Address',
              onAction: () => _openAddDialog(context, ref),
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: profile.addresses.length,
            separatorBuilder: (_, __) => const SizedBox(height: 10),
            itemBuilder: (context, index) {
              final addr = profile.addresses[index];
              return AppCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Text(
                          addr.addressType,
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        if (addr.isPrimary) const StatusBadge(status: 'ACTIVE'),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      addr.singleLine,
                      style: Theme.of(context).textTheme.bodyMedium,
                    ),
                  ],
                ),
              );
            },
          );
        },
      ),
    );
  }
}
