import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/date_formatter.dart';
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
import '../data/support_repository.dart';

class SupportScreen extends ConsumerStatefulWidget {
  const SupportScreen({super.key, this.prefilledOrderPublicId});

  final String? prefilledOrderPublicId;

  @override
  ConsumerState<SupportScreen> createState() => _SupportScreenState();
}

class _SupportScreenState extends ConsumerState<SupportScreen> {
  @override
  void initState() {
    super.initState();
    if (widget.prefilledOrderPublicId != null &&
        widget.prefilledOrderPublicId!.isNotEmpty) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        _openCreateSheet(context, orderPublicId: widget.prefilledOrderPublicId);
      });
    }
  }

  Future<void> _openCreateSheet(
    BuildContext context, {
    String? orderPublicId,
  }) async {
    final formKey = GlobalKey<FormState>();
    final subjectCtrl = TextEditingController();
    final msgCtrl = TextEditingController();
    var category = orderPublicId != null ? 'ORDER' : 'OTHER';
    var priority = 'MEDIUM';

    final created = await showModalBottomSheet<bool>(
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
                    'Raise Support Ticket',
                    style: Theme.of(ctx).textTheme.titleLarge,
                  ),
                  const SizedBox(height: 14),
                  DropdownButtonFormField<String>(
                    initialValue: category,
                    decoration: const InputDecoration(labelText: 'Category'),
                    items: const [
                      DropdownMenuItem(value: 'ORDER', child: Text('Sell Order')),
                      DropdownMenuItem(
                        value: 'INSPECTION',
                        child: Text('Inspection & Offer'),
                      ),
                      DropdownMenuItem(
                        value: 'PAYMENT',
                        child: Text('Payment & Payout'),
                      ),
                      DropdownMenuItem(value: 'KYC', child: Text('KYC Review')),
                      DropdownMenuItem(
                        value: 'LOGISTICS',
                        child: Text('Courier / Checkpoint'),
                      ),
                      DropdownMenuItem(value: 'ACCOUNT', child: Text('Account')),
                      DropdownMenuItem(value: 'OTHER', child: Text('Other')),
                    ],
                    onChanged: (v) {
                      if (v != null) setLocal(() => category = v);
                    },
                  ),
                  const SizedBox(height: 12),
                  DropdownButtonFormField<String>(
                    initialValue: priority,
                    decoration: const InputDecoration(labelText: 'Priority'),
                    items: const [
                      DropdownMenuItem(value: 'LOW', child: Text('Low')),
                      DropdownMenuItem(value: 'MEDIUM', child: Text('Medium')),
                      DropdownMenuItem(value: 'HIGH', child: Text('High')),
                      DropdownMenuItem(value: 'URGENT', child: Text('Urgent')),
                    ],
                    onChanged: (v) {
                      if (v != null) setLocal(() => priority = v);
                    },
                  ),
                  const SizedBox(height: 12),
                  AppTextField(
                    controller: subjectCtrl,
                    label: 'Subject',
                    validator: (v) =>
                        AppValidators.validateRequired(v, 'Subject', minLength: 4),
                  ),
                  const SizedBox(height: 12),
                  AppTextField(
                    controller: msgCtrl,
                    label: 'Message Details',
                    maxLines: 4,
                    validator: (v) => AppValidators.validateRequired(
                      v,
                      'Message',
                      minLength: 5,
                    ),
                  ),
                  const SizedBox(height: 16),
                  AppButton(
                    label: AppLocalizations.of(ctx).submitBtn,
                    onPressed: () async {
                      if (!(formKey.currentState?.validate() ?? false)) return;
                      try {
                        await ref.read(supportRepositoryProvider).createTicket(
                              subject: subjectCtrl.text,
                              category: category,
                              priority: priority,
                              orderPublicId: orderPublicId,
                              message: msgCtrl.text,
                            );
                        ref.invalidate(supportTicketsProvider);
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
      ),
    );

    subjectCtrl.dispose();
    msgCtrl.dispose();

    if (created == true && context.mounted) {
      AppFeedback.showSuccess(context, 'Support ticket created.');
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final ticketsAsync = ref.watch(supportTicketsProvider);

    return Scaffold(
      appBar: AppBar(title: Text(l10n.supportTitle)),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: () => _openCreateSheet(context),
        icon: const Icon(Icons.add_comment_outlined),
        label: const Text('New Ticket'),
      ),
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(supportTicketsProvider.future),
        child: ticketsAsync.when(
          loading: () => const ListSkeleton(itemCount: 4),
          error: (err, _) => ErrorRetryView(
            error: err,
            onRetry: () => ref.invalidate(supportTicketsProvider),
          ),
          data: (res) {
            if (res.items.isEmpty) {
              return ListView(
                children: [
                  EmptyStateView(
                    icon: Icons.support_agent_outlined,
                    title: 'No Support Tickets',
                    description:
                        'Need help with an order, inspection, KYC, or payout? Raise a ticket for our operations desk.',
                    actionLabel: 'Create Support Ticket',
                    onAction: () => _openCreateSheet(context),
                  ),
                ],
              );
            }

            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: res.items.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, index) {
                final t = res.items[index];
                return AppCard(
                  onTap: () => context.push('/support/${t.publicId}'),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            t.ticketNumber,
                            style: AppTypography.tabular(
                              Theme.of(context).textTheme.labelMedium!,
                            ),
                          ),
                          StatusBadge(status: t.status),
                        ],
                      ),
                      const SizedBox(height: 6),
                      Text(
                        t.subject,
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 6),
                      Text(
                        '${t.category} • Priority ${t.priority} • Updated ${DateFormatter.formatDateShort(t.updatedAt)}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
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
