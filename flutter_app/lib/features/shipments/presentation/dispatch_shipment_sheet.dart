import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../l10n/app_localizations.dart';
import '../../checkpoints/data/checkpoint_repository.dart';
import '../../sell_orders/data/order_models.dart';
import '../data/shipment_repository.dart';

Future<bool?> showDispatchShipmentSheet({
  required BuildContext context,
  required OrderDetailModel order,
}) {
  return showModalBottomSheet<bool>(
    context: context,
    isScrollControlled: true,
    useSafeArea: true,
    shape: const RoundedRectangleBorder(
      borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
    ),
    builder: (_) => _DispatchShipmentSheet(order: order),
  );
}

class _DispatchShipmentSheet extends ConsumerStatefulWidget {
  const _DispatchShipmentSheet({required this.order});

  final OrderDetailModel order;

  @override
  ConsumerState<_DispatchShipmentSheet> createState() =>
      _DispatchShipmentSheetState();
}

class _DispatchShipmentSheetState
    extends ConsumerState<_DispatchShipmentSheet> {
  String _shipmentMode = 'CHECKPOINT_DROP';
  String? _selectedCheckpointId;
  String? _selectedCourierId;
  late Set<String> _selectedItemIds;
  int _packageCount = 1;
  final _originPincodeCtrl = TextEditingController();
  final _selfCourierNameCtrl = TextEditingController();
  final _awbCtrl = TextEditingController();
  final _notesCtrl = TextEditingController();
  bool _submitting = false;

  @override
  void initState() {
    super.initState();
    _shipmentMode = switch (widget.order.fulfillmentMode) {
      'COURIER_PICKUP' => 'COURIER_PICKUP',
      'SELF_SHIP' => 'SELLER_SELF_SHIP',
      _ => 'CHECKPOINT_DROP',
    };
    _selectedCheckpointId = widget.order.assignedCheckpoint?.publicId;
    _originPincodeCtrl.text = widget.order.pickupAddress?.pincode ?? '';
    _selectedItemIds = widget.order.unshippedAcceptedItems
        .map((i) => i.itemPublicId)
        .toSet();
  }

  @override
  void dispose() {
    _originPincodeCtrl.dispose();
    _selfCourierNameCtrl.dispose();
    _awbCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_selectedItemIds.isEmpty) {
      AppFeedback.showError(
        context,
        'Select at least one unshipped accepted device for this shipment.',
      );
      return;
    }

    if (_shipmentMode == 'CHECKPOINT_DROP' &&
        (_selectedCheckpointId == null || _selectedCheckpointId!.isEmpty)) {
      AppFeedback.showError(context, 'Please select a QC checkpoint hub.');
      return;
    }

    final useSelfName = _shipmentMode == 'SELLER_SELF_SHIP' &&
        (_selectedCourierId == null || _selectedCourierId!.isEmpty);
    if (useSelfName && _selfCourierNameCtrl.text.trim().isEmpty) {
      AppFeedback.showError(
        context,
        'Select a courier partner or enter your self-dispatch courier name.',
      );
      return;
    }

    setState(() => _submitting = true);
    try {
      await ref.read(shipmentRepositoryProvider).createShipment(
            orderPublicId: widget.order.publicId,
            itemPublicIds: _selectedItemIds.toList(growable: false),
            shipmentMode: _shipmentMode,
            checkpointPublicId: _selectedCheckpointId,
            courierPartnerPublicId:
                _shipmentMode == 'CHECKPOINT_DROP' ? null : _selectedCourierId,
            selfDispatchCourierName:
                useSelfName ? _selfCourierNameCtrl.text.trim() : null,
            awbNumber:
                _shipmentMode == 'SELLER_SELF_SHIP' ? _awbCtrl.text : null,
            packageCount: _packageCount,
            originPincode: _originPincodeCtrl.text.trim().length == 6
                ? _originPincodeCtrl.text.trim()
                : null,
            notes: _notesCtrl.text,
          );
      ref.invalidate(myShipmentsProvider);
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Shipment created successfully.',
        );
        Navigator.of(context).pop(true);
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
    final checkpointsAsync = ref.watch(checkpointsProvider(null));
    final originPin = _originPincodeCtrl.text.trim();
    final couriersAsync = ref.watch(
      couriersByPincodeProvider(originPin.length == 6 ? originPin : null),
    );
    final availableItems = widget.order.unshippedAcceptedItems;

    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 20,
        bottom: MediaQuery.of(context).viewInsets.bottom + 20,
      ),
      child: SingleChildScrollView(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              l10n.dispatchDevicesBtn,
              style: Theme.of(context).textTheme.titleLarge,
            ),
            const SizedBox(height: 6),
            Text(
              'Order ${widget.order.orderNumber} • ${availableItems.length} accepted unshipped device(s)',
              style: Theme.of(context).textTheme.bodySmall,
            ),
            const SizedBox(height: 12),
            if (availableItems.length > 1) ...[
              Text(
                'Select Devices for This Shipment',
                style: Theme.of(context).textTheme.labelMedium,
              ),
              const SizedBox(height: 6),
              ...availableItems.map(
                (item) => CheckboxListTile(
                  dense: true,
                  contentPadding: EdgeInsets.zero,
                  value: _selectedItemIds.contains(item.itemPublicId),
                  title: Text('${item.title} (${item.imei1})'),
                  onChanged: (checked) {
                    setState(() {
                      if (checked == true) {
                        _selectedItemIds.add(item.itemPublicId);
                      } else {
                        _selectedItemIds.remove(item.itemPublicId);
                      }
                    });
                  },
                ),
              ),
              const SizedBox(height: 10),
            ],
            DropdownButtonFormField<String>(
              initialValue: _shipmentMode,
              decoration: InputDecoration(labelText: l10n.fulfillmentModeLabel),
              items: [
                DropdownMenuItem(
                  value: 'CHECKPOINT_DROP',
                  child: Text(l10n.modeCheckpointDrop),
                ),
                DropdownMenuItem(
                  value: 'COURIER_PICKUP',
                  child: Text(l10n.modeCourierPickup),
                ),
                DropdownMenuItem(
                  value: 'SELLER_SELF_SHIP',
                  child: Text(l10n.modeSelfShip),
                ),
              ],
              onChanged: (v) {
                if (v != null) setState(() => _shipmentMode = v);
              },
            ),
            const SizedBox(height: 12),
            checkpointsAsync.when(
              loading: () => const LinearProgressIndicator(),
              error: (err, _) => Text(err.toString()),
              data: (hubs) => DropdownButtonFormField<String>(
                initialValue:
                    hubs.any((h) => h.publicId == _selectedCheckpointId)
                        ? _selectedCheckpointId
                        : null,
                decoration: InputDecoration(
                  labelText: l10n.selectCheckpointLabel,
                ),
                items: hubs
                    .map(
                      (h) => DropdownMenuItem(
                        value: h.publicId,
                        child: Text(
                          '${h.name} (${h.city} - ${h.pincode})',
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    )
                    .toList(),
                onChanged: (v) => setState(() => _selectedCheckpointId = v),
              ),
            ),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<int>(
                    initialValue: _packageCount,
                    decoration: const InputDecoration(
                      labelText: 'Package Count',
                    ),
                    items: List.generate(10, (i) => i + 1)
                        .map(
                          (cnt) => DropdownMenuItem(
                            value: cnt,
                            child: Text('$cnt pkg${cnt > 1 ? 's' : ''}'),
                          ),
                        )
                        .toList(),
                    onChanged: (v) {
                      if (v != null) setState(() => _packageCount = v);
                    },
                  ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: AppTextField(
                    controller: _originPincodeCtrl,
                    label: 'Origin PIN (Optional)',
                    hint: '6 digits',
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    onChanged: (_) => setState(() {}),
                  ),
                ),
              ],
            ),
            if (_shipmentMode != 'CHECKPOINT_DROP') ...[
              const SizedBox(height: 12),
              couriersAsync.when(
                loading: () => const LinearProgressIndicator(),
                error: (err, _) => Text(err.toString()),
                data: (couriers) {
                  final selfDispatchEnabled = couriers.isEmpty
                      ? true
                      : couriers.first.allowSellerSelfDispatch;
                  return Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      DropdownButtonFormField<String?>(
                        initialValue: couriers
                                .any((c) => c.publicId == _selectedCourierId)
                            ? _selectedCourierId
                            : null,
                        decoration: const InputDecoration(
                          labelText: 'Courier Partner',
                        ),
                        items: [
                          if (_shipmentMode == 'SELLER_SELF_SHIP' &&
                              selfDispatchEnabled)
                            const DropdownMenuItem<String?>(
                              value: null,
                              child: Text('Other / Enter Courier Name'),
                            ),
                          ...couriers.map(
                            (c) => DropdownMenuItem<String?>(
                              value: c.publicId,
                              child: Text(
                                '${c.name}${c.estimatedDays != null ? ' (~${c.estimatedDays}d)' : ''}',
                              ),
                            ),
                          ),
                        ],
                        onChanged: (v) =>
                            setState(() => _selectedCourierId = v),
                      ),
                      if (_shipmentMode == 'SELLER_SELF_SHIP' &&
                          selfDispatchEnabled &&
                          _selectedCourierId == null) ...[
                        const SizedBox(height: 12),
                        AppTextField(
                          controller: _selfCourierNameCtrl,
                          label: 'Self-Dispatch Courier Name',
                          hint: 'e.g. DTDC Express, India Post',
                        ),
                      ],
                    ],
                  );
                },
              ),
            ],
            if (_shipmentMode == 'SELLER_SELF_SHIP') ...[
              const SizedBox(height: 12),
              AppTextField(
                controller: _awbCtrl,
                label: 'AWB / Waybill Number',
                hint: 'Enter courier tracking number',
              ),
            ],
            const SizedBox(height: 12),
            AppTextField(
              controller: _notesCtrl,
              label: 'Dispatch Notes (Optional)',
              hint: 'e.g. Bubble-wrapped box, handle with care',
            ),
            const SizedBox(height: 18),
            AppButton(
              label: l10n.confirmBtn,
              isLoading: _submitting,
              onPressed: _submit,
            ),
          ],
        ),
      ),
    );
  }
}
