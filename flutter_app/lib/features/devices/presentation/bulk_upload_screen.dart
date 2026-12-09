import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_enums.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/currency_formatter.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../checkpoints/data/checkpoint_models.dart';
import '../../checkpoints/data/checkpoint_repository.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../../sell_orders/data/orders_repository.dart';
import '../../seller_profile/data/seller_models.dart';
import '../../seller_profile/presentation/seller_provider.dart';
import '../data/device_models.dart';
import '../data/device_repository.dart';

class BulkUploadScreen extends ConsumerStatefulWidget {
  const BulkUploadScreen({super.key});

  @override
  ConsumerState<BulkUploadScreen> createState() => _BulkUploadScreenState();
}

class _BulkUploadScreenState extends ConsumerState<BulkUploadScreen> {
  bool _downloadingTemplate = false;
  bool _previewing = false;
  bool _downloadingErrorReport = false;
  bool _committing = false;

  BulkPreviewResult? _preview;
  String _rowFilter = 'ALL'; // ALL, VALID, INVALID
  bool _importValidOnly = false;
  bool _ownershipDeclared = false;
  FulfillmentMode _fulfillmentMode = FulfillmentMode.checkpointDrop;
  CheckpointModel? _selectedCheckpoint;
  SellerAddressModel? _selectedAddress;
  final _notesCtrl = TextEditingController();

  @override
  void dispose() {
    _notesCtrl.dispose();
    super.dispose();
  }

  Future<void> _downloadTemplate(String format) async {
    setState(() => _downloadingTemplate = true);
    try {
      await ref
          .read(deviceRepositoryProvider)
          .downloadBulkTemplate(format: format);
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Bulk template ($format) downloaded and opened.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _downloadingTemplate = false);
    }
  }

  Future<void> _pickAndPreviewSpreadsheet() async {
    final picked = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['xlsx', 'csv'],
      withData: false,
    );
    if (picked == null || picked.files.single.path == null) return;

    setState(() {
      _previewing = true;
      _importValidOnly = false;
    });
    try {
      final result = await ref
          .read(deviceRepositoryProvider)
          .previewBulkSpreadsheet(File(picked.files.single.path!));
      if (mounted) {
        setState(() {
          _preview = result;
          _rowFilter = 'ALL';
        });
        if (result.summary.invalidRows > 0) {
          AppFeedback.showError(
            context,
            '${result.summary.invalidRows} row(s) have validation errors. Review below or download the error report.',
          );
        } else {
          AppFeedback.showSuccess(
            context,
            'All ${result.summary.validRows} rows validated successfully.',
          );
        }
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _previewing = false);
    }
  }

  Future<void> _downloadErrorReport(String format) async {
    if (_preview == null) return;
    setState(() => _downloadingErrorReport = true);
    try {
      await ref.read(deviceRepositoryProvider).downloadBulkErrorReport(
            batchPublicId: _preview!.batchPublicId,
            format: format,
          );
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Error report ($format) saved and opened.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _downloadingErrorReport = false);
    }
  }

  Future<void> _commitBatch() async {
    final preview = _preview;
    if (preview == null) return;

    if (preview.summary.validRows == 0) {
      AppFeedback.showError(
        context,
        'No valid rows available to import. Fix your spreadsheet and re-upload.',
      );
      return;
    }
    if (preview.summary.invalidRows > 0 && !_importValidOnly) {
      AppFeedback.showError(
        context,
        'Spreadsheet has ${preview.summary.invalidRows} invalid row(s). Confirm "Import only valid rows" or upload a corrected sheet.',
      );
      return;
    }
    if (!_ownershipDeclared) {
      AppFeedback.showError(
        context,
        'Please confirm lawful ownership for all devices in this batch.',
      );
      return;
    }
    if (_fulfillmentMode == FulfillmentMode.courierPickup &&
        _selectedAddress == null) {
      AppFeedback.showError(
        context,
        'Please select a pickup address for courier pickup.',
      );
      return;
    }

    setState(() => _committing = true);
    try {
      final result = await ref.read(deviceRepositoryProvider).commitBulkBatch(
            batchPublicId: preview.batchPublicId,
            fulfillmentMode: _fulfillmentMode.apiValue,
            pickupAddressPublicId: _selectedAddress?.publicId,
            assignedCheckpointPublicId: _selectedCheckpoint?.publicId,
            sellerNotes: _notesCtrl.text.trim(),
            ownershipDeclaration: _ownershipDeclared,
            importValidOnly: _importValidOnly,
          );
      ref.invalidate(sellerDashboardProvider);
      ref.invalidate(ordersListProvider);
      ref.invalidate(bulkDashboardProvider);
      if (!mounted) return;
      AppFeedback.showSuccess(
        context,
        'Bulk order ${result.orderNumber} created with ${result.importedCount} device(s)!',
      );
      context.pushReplacement('/orders/${result.publicId}');
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _committing = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final checkpointsAsync = ref.watch(checkpointsProvider(null));
    final profileAsync = ref.watch(sellerProfileProvider);

    final preview = _preview;
    final filteredRows = preview == null
        ? const <BulkPreviewRow>[]
        : preview.rows.where((r) {
            if (_rowFilter == 'VALID') return r.isValid;
            if (_rowFilter == 'INVALID') return !r.isValid;
            return true;
          }).toList(growable: false);

    return Scaffold(
      appBar: AppBar(
        title: const Text('Bulk Excel Inventory Upload'),
        actions: [
          IconButton(
            tooltip: 'Bulk Seller Dashboard',
            onPressed: () => context.push('/sell/bulk-dashboard'),
            icon: const Icon(Icons.analytics_outlined),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // Step 1: Template Download
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '1. Download Bulk Excel / CSV Template',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 6),
                Text(
                  'Columns: Brand, Model, Variant, IMEI 1, IMEI 2, Serial number, Colour, Condition (A_MINT / B_GOOD / C_FAIR / D_DAMAGED), Expected price (INR).',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: AppButton(
                        label: 'Excel (.xlsx)',
                        icon: Icons.table_view_outlined,
                        variant: AppButtonVariant.secondary,
                        isLoading: _downloadingTemplate,
                        onPressed: () => _downloadTemplate('xlsx'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: AppButton(
                        label: 'CSV (.csv)',
                        icon: Icons.description_outlined,
                        variant: AppButtonVariant.secondary,
                        isLoading: _downloadingTemplate,
                        onPressed: () => _downloadTemplate('csv'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SizedBox(height: 14),

          // Step 2: Upload & Validate Preview
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '2. Upload & Validate Spreadsheet',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 6),
                Text(
                  'All rows are validated before import — invalid rows are never silently discarded.',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 12),
                AppButton(
                  label: preview == null
                      ? 'Choose .xlsx or .csv File'
                      : 'Upload Corrected Spreadsheet',
                  icon: Icons.upload_file_rounded,
                  isLoading: _previewing,
                  onPressed: _pickAndPreviewSpreadsheet,
                ),
              ],
            ),
          ),

          if (preview != null) ...[
            const SizedBox(height: 14),

            // Validation Summary Card
            AppCard(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Text(
                          'Preview: ${preview.originalFilename}',
                          style: Theme.of(context).textTheme.titleMedium,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                      Text(
                        '${preview.summary.totalRows} rows',
                        style: Theme.of(context).textTheme.labelMedium,
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      _SummaryBadge(
                        label: 'Valid',
                        count: preview.summary.validRows,
                        color: AppColors.success,
                      ),
                      _SummaryBadge(
                        label: 'Invalid',
                        count: preview.summary.invalidRows,
                        color: preview.summary.invalidRows > 0
                            ? AppColors.danger
                            : AppColors.success,
                      ),
                      _SummaryBadge(
                        label: 'Duplicate IMEIs',
                        count: preview.summary.duplicateImeiRows,
                        color: preview.summary.duplicateImeiRows > 0
                            ? AppColors.danger
                            : AppColors.info,
                      ),
                      _SummaryBadge(
                        label: 'Invalid IMEIs',
                        count: preview.summary.invalidImeiRows,
                        color: preview.summary.invalidImeiRows > 0
                            ? AppColors.warning
                            : AppColors.info,
                      ),
                      _SummaryBadge(
                        label: 'Missing Data',
                        count: preview.summary.missingDataRows,
                        color: preview.summary.missingDataRows > 0
                            ? AppColors.warning
                            : AppColors.info,
                      ),
                      _SummaryBadge(
                        label: 'Unsupported Model',
                        count: preview.summary.unsupportedModelRows,
                        color: preview.summary.unsupportedModelRows > 0
                            ? AppColors.warning
                            : AppColors.info,
                      ),
                    ],
                  ),
                  if (preview.summary.invalidRows > 0) ...[
                    const SizedBox(height: 12),
                    Row(
                      children: [
                        Expanded(
                          child: AppButton(
                            label: 'Error Report (.xlsx)',
                            icon: Icons.download_rounded,
                            variant: AppButtonVariant.danger,
                            isLoading: _downloadingErrorReport,
                            onPressed: () => _downloadErrorReport('xlsx'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: AppButton(
                            label: 'Error Report (.csv)',
                            icon: Icons.download_rounded,
                            variant: AppButtonVariant.secondary,
                            isLoading: _downloadingErrorReport,
                            onPressed: () => _downloadErrorReport('csv'),
                          ),
                        ),
                      ],
                    ),
                  ],
                ],
              ),
            ),
            const SizedBox(height: 12),

            // Disclaimers
            Container(
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: AppColors.warning.withValues(alpha: 0.08),
                borderRadius: BorderRadius.circular(10),
                border: Border.all(
                  color: AppColors.warning.withValues(alpha: 0.35),
                ),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    preview.imeiDisclaimer,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    preview.priceDisclaimer,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),

            // Row filter tabs
            Row(
              children: [
                ChoiceChip(
                  label: Text('All (${preview.rows.length})'),
                  selected: _rowFilter == 'ALL',
                  onSelected: (_) => setState(() => _rowFilter = 'ALL'),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  label: Text('Valid (${preview.summary.validRows})'),
                  selected: _rowFilter == 'VALID',
                  onSelected: (_) => setState(() => _rowFilter = 'VALID'),
                ),
                const SizedBox(width: 8),
                ChoiceChip(
                  label: Text('Invalid (${preview.summary.invalidRows})'),
                  selected: _rowFilter == 'INVALID',
                  onSelected: (_) => setState(() => _rowFilter = 'INVALID'),
                ),
              ],
            ),
            const SizedBox(height: 10),

            ...filteredRows.map(
              (r) => Padding(
                padding: const EdgeInsets.only(bottom: 8),
                child: AppCard(
                  padding: const EdgeInsets.all(12),
                  color: r.isValid
                      ? null
                      : AppColors.danger.withValues(alpha: 0.04),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              'Row ${r.rowNumber}: ${r.brand} ${r.model} (${r.variant})',
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ),
                          StatusBadge(status: r.status),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'IMEI 1: ${r.imei1.isEmpty ? "—" : r.imei1}'
                        '${r.imei2.isNotEmpty ? " • IMEI 2: ${r.imei2}" : ""}'
                        '${r.serialNumber.isNotEmpty ? " • SN: ${r.serialNumber}" : ""}',
                        style: AppTypography.tabular(
                          Theme.of(context).textTheme.bodySmall!,
                        ),
                      ),
                      const SizedBox(height: 4),
                      Text(
                        'Condition: ${r.condition.isEmpty ? "—" : r.condition}'
                        ' • Colour: ${r.colour.isEmpty ? "—" : r.colour}'
                        ' • Expected: ${r.expectedPrice.isEmpty ? "Not set" : "₹${r.expectedPrice}"}'
                        '${r.systemEstimatePaise != null ? " • System Est: ${CurrencyFormatter.formatPaise(r.systemEstimatePaise!)}" : ""}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (r.errors.isNotEmpty) ...[
                        const SizedBox(height: 6),
                        ...r.errors.map(
                          (err) => Padding(
                            padding: const EdgeInsets.only(top: 2),
                            child: Text(
                              '• [${err.category}] ${err.message}',
                              style: Theme.of(context)
                                  .textTheme
                                  .bodySmall
                                  ?.copyWith(color: AppColors.danger),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),

            const SizedBox(height: 16),

            // Step 3: Commit Section
            if (preview.summary.validRows > 0)
              AppCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      '3. Confirm Fulfillment & Import Valid Devices',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<FulfillmentMode>(
                      value: _fulfillmentMode,
                      decoration: InputDecoration(
                        labelText: l10n.fulfillmentModeLabel,
                      ),
                      items: [
                        DropdownMenuItem(
                          value: FulfillmentMode.checkpointDrop,
                          child: Text(l10n.modeCheckpointDrop),
                        ),
                        DropdownMenuItem(
                          value: FulfillmentMode.courierPickup,
                          child: Text(l10n.modeCourierPickup),
                        ),
                        DropdownMenuItem(
                          value: FulfillmentMode.selfShip,
                          child: Text(l10n.modeSelfShip),
                        ),
                      ],
                      onChanged: (v) {
                        if (v != null) setState(() => _fulfillmentMode = v);
                      },
                    ),
                    const SizedBox(height: 12),
                    checkpointsAsync.when(
                      loading: () => const LinearProgressIndicator(),
                      error: (e, _) => Text('Unable to load checkpoints: $e'),
                      data: (cps) => DropdownButtonFormField<CheckpointModel>(
                        value: _selectedCheckpoint,
                        decoration: InputDecoration(
                          labelText: l10n.selectCheckpointLabel,
                        ),
                        items: cps
                            .map((c) => DropdownMenuItem(
                                  value: c,
                                  child: Text('${c.name} (${c.city})'),
                                ))
                            .toList(),
                        onChanged: (v) =>
                            setState(() => _selectedCheckpoint = v),
                      ),
                    ),
                    if (_fulfillmentMode == FulfillmentMode.courierPickup) ...[
                      const SizedBox(height: 12),
                      profileAsync.when(
                        loading: () => const LinearProgressIndicator(),
                        error: (e, _) => Text('Unable to load addresses: $e'),
                        data: (p) => p.addresses.isEmpty
                            ? TextButton(
                                onPressed: () =>
                                    context.push('/profile/addresses'),
                                child: const Text('Add Pickup Address First'),
                              )
                            : DropdownButtonFormField<SellerAddressModel>(
                                value: _selectedAddress,
                                decoration: InputDecoration(
                                  labelText: l10n.selectAddressLabel,
                                ),
                                items: p.addresses
                                    .map((a) => DropdownMenuItem(
                                          value: a,
                                          child: Text(
                                            a.singleLine,
                                            overflow: TextOverflow.ellipsis,
                                          ),
                                        ))
                                    .toList(),
                                onChanged: (v) =>
                                    setState(() => _selectedAddress = v),
                              ),
                      ),
                    ],
                    const SizedBox(height: 12),
                    AppTextField(
                      controller: _notesCtrl,
                      label: 'Batch Remarks (Optional)',
                      maxLines: 2,
                    ),
                    const SizedBox(height: 10),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      controlAffinity: ListTileControlAffinity.leading,
                      value: _ownershipDeclared,
                      onChanged: (v) =>
                          setState(() => _ownershipDeclared = v ?? false),
                      title: Text(
                        l10n.ownershipDeclText,
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                    ),
                    if (preview.summary.invalidRows > 0)
                      CheckboxListTile(
                        contentPadding: EdgeInsets.zero,
                        controlAffinity: ListTileControlAffinity.leading,
                        value: _importValidOnly,
                        onChanged: (v) =>
                            setState(() => _importValidOnly = v ?? false),
                        title: Text(
                          'Import ONLY the ${preview.summary.validRows} valid row(s) and leave out ${preview.summary.invalidRows} invalid row(s)',
                          style:
                              Theme.of(context).textTheme.bodySmall?.copyWith(
                                    fontWeight: FontWeight.w600,
                                  ),
                        ),
                      ),
                    const SizedBox(height: 14),
                    AppButton(
                      label:
                          'Create Sell Order (${preview.summary.validRows} Devices)',
                      isLoading: _committing,
                      onPressed: _commitBatch,
                    ),
                  ],
                ),
              ),
          ],
          const SizedBox(height: 30),
        ],
      ),
    );
  }
}

class _SummaryBadge extends StatelessWidget {
  const _SummaryBadge({
    required this.label,
    required this.count,
    required this.color,
  });

  final String label;
  final int count;
  final Color color;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: color.withValues(alpha: 0.1),
        borderRadius: BorderRadius.circular(8),
        border: Border.all(color: color.withValues(alpha: 0.3)),
      ),
      child: Text(
        '$label: $count',
        style: Theme.of(context)
            .textTheme
            .labelMedium
            ?.copyWith(color: color, fontWeight: FontWeight.w600),
      ),
    );
  }
}
