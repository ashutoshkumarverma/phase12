import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/date_formatter.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../data/document_models.dart';
import '../data/documents_repository.dart';

class DocumentsScreen extends ConsumerStatefulWidget {
  const DocumentsScreen({super.key});

  @override
  ConsumerState<DocumentsScreen> createState() => _DocumentsScreenState();
}

class _DocumentsScreenState extends ConsumerState<DocumentsScreen> {
  String? _typeFilter;
  String? _downloadingId;

  static const _types = <(String?, String)>[
    (null, 'All'),
    ('SELLER_AGREEMENT', 'Agreements'),
    ('OWNERSHIP_DECLARATION', 'Declarations'),
    ('PURCHASE_RECEIPT', 'Receipts'),
    ('FINAL_SETTLEMENT', 'Settlements'),
  ];

  Future<void> _downloadPdf(SellerDocumentModel doc) async {
    setState(() => _downloadingId = doc.publicId);
    try {
      await ref.read(documentDownloadProvider).downloadAndOpenPdf(
            documentPublicId: doc.publicId,
            filename: '${doc.documentNumber}.pdf',
          );
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Saved ${doc.documentNumber}.pdf to documents folder.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _downloadingId = null);
    }
  }

  Future<void> _previewDocument(SellerDocumentModel doc) async {
    try {
      final content = await ref
          .read(documentsRepositoryProvider)
          .getDocumentContent(doc.publicId);
      if (!mounted) return;

      await showModalBottomSheet<void>(
        context: context,
        isScrollControlled: true,
        useSafeArea: true,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(18)),
        ),
        builder: (ctx) => DraggableScrollableSheet(
          initialChildSize: 0.8,
          minChildSize: 0.5,
          maxChildSize: 0.95,
          expand: false,
          builder: (_, controller) => Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Expanded(
                      child: Text(
                        content.templateTitle,
                        style: Theme.of(ctx).textTheme.titleLarge,
                      ),
                    ),
                    IconButton(
                      onPressed: () => Navigator.of(ctx).pop(),
                      icon: const Icon(Icons.close_rounded),
                    ),
                  ],
                ),
                Text(
                  '${content.documentNumber} • SHA-256 ${content.contentHash.substring(0, content.contentHash.length > 12 ? 12 : content.contentHash.length)}...',
                  style: Theme.of(ctx).textTheme.bodySmall,
                ),
                const SizedBox(height: 12),
                const Divider(height: 1),
                const SizedBox(height: 12),
                Expanded(
                  child: SingleChildScrollView(
                    controller: controller,
                    child: SelectableText(
                      content.renderedBody,
                      style: Theme.of(ctx).textTheme.bodyMedium?.copyWith(
                            height: 1.5,
                          ),
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: AppButton(
                        label: AppLocalizations.of(ctx).downloadPdfBtn,
                        icon: Icons.download_rounded,
                        onPressed: () {
                          Navigator.of(ctx).pop();
                          _downloadPdf(doc);
                        },
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      );
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    }
  }

  Future<void> _signDocument(SellerDocumentModel doc) async {
    final pinCtrl = TextEditingController();
    var consented = false;

    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setLocal) => AlertDialog(
          shape:
              RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
          title: const Text('Electronic Signature'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'Sign ${doc.templateTitle} (${doc.documentNumber}) electronically.',
                style: Theme.of(ctx).textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
              TextField(
                controller: pinCtrl,
                decoration: const InputDecoration(
                  labelText: 'Signer Confirmation Code / Reference',
                  hintText: 'e.g. ESIGN-2026 or OTP ref',
                ),
              ),
              const SizedBox(height: 10),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                value: consented,
                onChanged: (v) => setLocal(() => consented = v ?? false),
                controlAffinity: ListTileControlAffinity.leading,
                title: Text(
                  'I confirm I have read this legal document and consent to sign electronically.',
                  style: Theme.of(ctx).textTheme.bodySmall,
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.of(ctx).pop(false),
              child: Text(AppLocalizations.of(ctx).cancelBtn),
            ),
            ElevatedButton(
              style: ElevatedButton.styleFrom(minimumSize: const Size(0, 40)),
              onPressed: consented && pinCtrl.text.trim().length >= 4
                  ? () => Navigator.of(ctx).pop(true)
                  : null,
              child: Text(AppLocalizations.of(ctx).signDocumentBtn),
            ),
          ],
        ),
      ),
    );

    final refCode = pinCtrl.text.trim();
    pinCtrl.dispose();
    if (confirmed != true || !mounted) return;

    try {
      await ref.read(documentsRepositoryProvider).signDocument(
            documentPublicId: doc.publicId,
            signatureReference: refCode,
            consentText:
                'Seller confirmed review of ${doc.documentNumber} and authorized electronic signature.',
          );
      ref.invalidate(myDocumentsProvider(_typeFilter));
      ref.invalidate(sellerDashboardProvider);
      if (mounted) {
        AppFeedback.showSuccess(context, 'Document signed successfully.');
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final docsAsync = ref.watch(myDocumentsProvider(_typeFilter));

    return Scaffold(
      appBar: AppBar(title: Text(l10n.documentsTitle)),
      body: Column(
        children: [
          SizedBox(
            height: 48,
            child: ListView.separated(
              padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
              scrollDirection: Axis.horizontal,
              itemCount: _types.length,
              separatorBuilder: (_, __) => const SizedBox(width: 8),
              itemBuilder: (context, index) {
                final item = _types[index];
                return ChoiceChip(
                  label: Text(item.$2),
                  selected: _typeFilter == item.$1,
                  onSelected: (_) => setState(() => _typeFilter = item.$1),
                );
              },
            ),
          ),
          Expanded(
            child: RefreshIndicator(
              onRefresh: () =>
                  ref.refresh(myDocumentsProvider(_typeFilter).future),
              child: docsAsync.when(
                loading: () => const SingleChildScrollView(
                  physics: AlwaysScrollableScrollPhysics(),
                  child: ListSkeleton(itemCount: 4),
                ),
                error: (err, _) => ErrorRetryView(
                  error: err,
                  onRetry: () =>
                      ref.invalidate(myDocumentsProvider(_typeFilter)),
                ),
                data: (docs) {
                  if (docs.isEmpty) {
                    return ListView(
                      physics: const AlwaysScrollableScrollPhysics(),
                      children: [
                        EmptyStateView(
                          icon: Icons.description_outlined,
                          title: l10n.noDocumentsTitle,
                          description: l10n.noDocumentsDesc,
                        ),
                      ],
                    );
                  }

                  return ListView.separated(
                    padding: const EdgeInsets.all(16),
                    physics: const AlwaysScrollableScrollPhysics(),
                    itemCount: docs.length,
                    separatorBuilder: (_, __) => const SizedBox(height: 12),
                    itemBuilder: (context, index) {
                      final doc = docs[index];
                      final isDownloading = _downloadingId == doc.publicId;
                      return AppCard(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text(
                                    doc.templateTitle,
                                    style: Theme.of(context)
                                        .textTheme
                                        .titleMedium,
                                  ),
                                ),
                                StatusBadge(status: doc.status),
                              ],
                            ),
                            const SizedBox(height: 6),
                            Text(
                              doc.documentNumber,
                              style: AppTypography.tabular(
                                Theme.of(context).textTheme.bodySmall!,
                              ),
                            ),
                            const SizedBox(height: 4),
                            Text(
                              '${doc.orderNumber != null ? 'Order ${doc.orderNumber} • ' : ''}Issued ${DateFormatter.formatDateShort(doc.generatedAt)}',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                            const SizedBox(height: 12),
                            Wrap(
                              spacing: 8,
                              runSpacing: 8,
                              children: [
                                OutlinedButton.icon(
                                  onPressed: () => _previewDocument(doc),
                                  icon: const Icon(
                                    Icons.visibility_outlined,
                                    size: 16,
                                  ),
                                  label: Text(l10n.viewDocumentBtn),
                                ),
                                OutlinedButton.icon(
                                  onPressed: isDownloading
                                      ? null
                                      : () => _downloadPdf(doc),
                                  icon: isDownloading
                                      ? const SizedBox(
                                          width: 14,
                                          height: 14,
                                          child: CircularProgressIndicator(
                                            strokeWidth: 2,
                                          ),
                                        )
                                      : const Icon(
                                          Icons.download_rounded,
                                          size: 16,
                                        ),
                                  label: Text(l10n.downloadPdfBtn),
                                ),
                                if (doc.needsSellerSignature)
                                  ElevatedButton.icon(
                                    style: ElevatedButton.styleFrom(
                                      minimumSize: const Size(0, 40),
                                    ),
                                    onPressed: () => _signDocument(doc),
                                    icon: const Icon(
                                      Icons.draw_outlined,
                                      size: 16,
                                    ),
                                    label: Text(l10n.signDocumentBtn),
                                  ),
                              ],
                            ),
                          ],
                        ),
                      );
                    },
                  );
                },
              ),
            ),
          ),
        ],
      ),
    );
  }
}
