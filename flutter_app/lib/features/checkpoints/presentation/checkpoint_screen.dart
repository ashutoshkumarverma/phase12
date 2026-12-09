import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/empty_state_view.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/loading_skeleton.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../sell_orders/data/orders_repository.dart';
import '../data/checkpoint_models.dart';
import '../data/checkpoint_repository.dart';

class CheckpointScreen extends ConsumerStatefulWidget {
  const CheckpointScreen({
    super.key,
    this.initialPincode,
    this.orderPublicId,
  });

  final String? initialPincode;
  final String? orderPublicId;

  @override
  ConsumerState<CheckpointScreen> createState() => _CheckpointScreenState();
}

class _CheckpointScreenState extends ConsumerState<CheckpointScreen> {
  late final TextEditingController _pincodeCtrl;
  String? _activePincode;
  String? _confirmingId;

  @override
  void initState() {
    super.initState();
    _pincodeCtrl = TextEditingController(text: widget.initialPincode ?? '');
    if (widget.initialPincode != null &&
        widget.initialPincode!.trim().length == 6) {
      _activePincode = widget.initialPincode!.trim();
    }
  }

  @override
  void dispose() {
    _pincodeCtrl.dispose();
    super.dispose();
  }

  Future<void> _callNumber(String phone) async {
    final uri = Uri(scheme: 'tel', path: phone);
    if (!await launchUrl(uri)) {
      if (mounted) {
        AppFeedback.showError(context, 'Unable to open phone dialer.');
      }
    }
  }

  Future<void> _openMaps(CheckpointModel hub) async {
    final uri = hub.mapUrl != null && hub.mapUrl!.isNotEmpty
        ? Uri.parse(hub.mapUrl!)
        : Uri.parse(
            'https://www.openstreetmap.org/search?query=${Uri.encodeComponent('${hub.name}, ${hub.fullAddress}')}',
          );
    if (!await launchUrl(uri, mode: LaunchMode.externalApplication)) {
      if (mounted) {
        AppFeedback.showError(context, 'Unable to open maps application.');
      }
    }
  }

  Future<void> _confirmHubForOrder(CheckpointModel hub) async {
    if (widget.orderPublicId == null) return;
    setState(() => _confirmingId = hub.publicId);
    try {
      await ref.read(ordersRepositoryProvider).selectCheckpoint(
            orderPublicId: widget.orderPublicId!,
            checkpointPublicId: hub.publicId,
            pincode: _activePincode,
          );
      ref.invalidate(orderDetailProvider(widget.orderPublicId!));
      if (mounted) {
        AppFeedback.showSuccess(
          context,
          'Checkpoint ${hub.name} confirmed for order.',
        );
        Navigator.of(context).pop(true);
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _confirmingId = null);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final isAssignedLookup =
        _activePincode != null && _activePincode!.length == 6;

    return Scaffold(
      appBar: AppBar(
        title: Text(
          widget.orderPublicId != null
              ? 'Select Drop / QC Checkpoint'
              : l10n.checkpointTitle,
        ),
      ),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 8),
            child: Row(
              children: [
                Expanded(
                  child: AppTextField(
                    controller: _pincodeCtrl,
                    label: l10n.searchPincodeHint,
                    hint: 'Enter 6-digit PIN (e.g. 560034)',
                    keyboardType: TextInputType.number,
                    maxLength: 6,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    suffixIcon: _activePincode != null
                        ? IconButton(
                            onPressed: () {
                              _pincodeCtrl.clear();
                              setState(() => _activePincode = null);
                            },
                            icon: const Icon(Icons.clear_rounded),
                          )
                        : null,
                  ),
                ),
                const SizedBox(width: 10),
                SizedBox(
                  height: 50,
                  child: ElevatedButton(
                    style: ElevatedButton.styleFrom(
                      minimumSize: const Size(84, 50),
                    ),
                    onPressed: () {
                      final text = _pincodeCtrl.text.trim();
                      if (text.isNotEmpty && text.length != 6) {
                        AppFeedback.showError(
                          context,
                          'Please enter a valid 6-digit PIN code.',
                        );
                        return;
                      }
                      setState(() {
                        _activePincode = text.length == 6 ? text : null;
                      });
                    },
                    child: const Text('Find'),
                  ),
                ),
              ],
            ),
          ),
          Expanded(
            child: isAssignedLookup
                ? _buildRankedAssignmentList(l10n, _activePincode!)
                : _buildAllCheckpointsList(l10n),
          ),
        ],
      ),
    );
  }

  Widget _buildRankedAssignmentList(AppLocalizations l10n, String pincode) {
    final args = (pincode: pincode, fulfillmentMode: null, deviceCount: null);
    final assignAsync = ref.watch(checkpointAssignmentProvider(args));

    return RefreshIndicator(
      onRefresh: () => ref.refresh(checkpointAssignmentProvider(args).future),
      child: assignAsync.when(
        loading: () => const ListSkeleton(itemCount: 3),
        error: (err, _) => ErrorRetryView(
          error: err,
          onRetry: () => ref.invalidate(checkpointAssignmentProvider(args)),
        ),
        data: (result) {
          if (result.checkpoints.isEmpty) {
            return ListView(
              children: [
                EmptyStateView(
                  icon: Icons.location_off_outlined,
                  title: 'No Eligible Active Hub for $pincode',
                  description:
                      'No active, serviceable hub with available capacity matched PIN $pincode. Clear the PIN to view all active hubs.',
                  actionLabel: 'Show All Active Checkpoints',
                  onAction: () {
                    _pincodeCtrl.clear();
                    setState(() => _activePincode = null);
                  },
                ),
              ],
            );
          }

          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: result.checkpoints.length + 1,
            separatorBuilder: (_, __) => const SizedBox(height: 12),
            itemBuilder: (context, index) {
              if (index == 0) {
                final loc = result.pincodeLocation;
                return AppCard(
                  color: Theme.of(context)
                      .colorScheme
                      .primary
                      .withValues(alpha: 0.06),
                  child: Row(
                    children: [
                      const Icon(Icons.my_location_outlined, size: 20),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Text(
                          loc != null
                              ? 'PIN $pincode (${loc.city}, ${loc.state}) • ${result.totalEligible} ranked hub(s) available'
                              : 'PIN $pincode • ${result.totalEligible} ranked hub(s) available',
                          style: Theme.of(context).textTheme.bodyMedium,
                        ),
                      ),
                    ],
                  ),
                );
              }
              return _buildHubCard(l10n, result.checkpoints[index - 1]);
            },
          );
        },
      ),
    );
  }

  Widget _buildAllCheckpointsList(AppLocalizations l10n) {
    final hubsAsync = ref.watch(checkpointsProvider(null));
    return RefreshIndicator(
      onRefresh: () => ref.refresh(checkpointsProvider(null).future),
      child: hubsAsync.when(
        loading: () => const ListSkeleton(itemCount: 3),
        error: (err, _) => ErrorRetryView(
          error: err,
          onRetry: () => ref.invalidate(checkpointsProvider(null)),
        ),
        data: (hubs) {
          if (hubs.isEmpty) {
            return ListView(
              children: const [
                EmptyStateView(
                  icon: Icons.location_off_outlined,
                  title: 'No Active Checkpoints Available',
                  description: 'No active QC checkpoints are currently open.',
                ),
              ],
            );
          }
          return ListView.separated(
            padding: const EdgeInsets.all(16),
            itemCount: hubs.length,
            separatorBuilder: (_, __) => const SizedBox(height: 12),
            itemBuilder: (context, index) => _buildHubCard(l10n, hubs[index]),
          );
        },
      ),
    );
  }

  Widget _buildHubCard(AppLocalizations l10n, CheckpointModel hub) {
    return AppCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    if (hub.recommended || hub.rank != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 4),
                        child: Row(
                          children: [
                            if (hub.rank != null)
                              Container(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 6,
                                  vertical: 2,
                                ),
                                decoration: BoxDecoration(
                                  color: Theme.of(context)
                                      .colorScheme
                                      .primary
                                      .withValues(alpha: 0.12),
                                  borderRadius: BorderRadius.circular(4),
                                ),
                                child: Text(
                                  'Rank #${hub.rank}',
                                  style: Theme.of(context).textTheme.labelSmall,
                                ),
                              ),
                            if (hub.recommended) ...[
                              const SizedBox(width: 6),
                              const StatusBadge(status: 'ACTIVE'),
                            ],
                          ],
                        ),
                      ),
                    Text(
                      hub.name,
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ],
                ),
              ),
              Container(
                padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: Theme.of(context)
                      .colorScheme
                      .primary
                      .withValues(alpha: 0.1),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: Text(
                  hub.code,
                  style: Theme.of(context).textTheme.labelSmall,
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            hub.fullAddress,
            style: Theme.of(context).textTheme.bodyMedium,
          ),
          const SizedBox(height: 8),
          Row(
            children: [
              const Icon(Icons.schedule_outlined, size: 16),
              const SizedBox(width: 6),
              Expanded(
                child: Text(
                  '${l10n.operatingHoursLabel}: ${hub.operatingHours} (${hub.isOperatingNow ? 'Open now' : 'Closed now'})',
                  style: Theme.of(context).textTheme.bodySmall?.copyWith(
                        color: hub.isOperatingNow
                            ? AppColors.success
                            : AppColors.warning,
                      ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Row(
            children: [
              const Icon(Icons.phone_outlined, size: 16),
              const SizedBox(width: 6),
              Text(
                '${l10n.contactPhoneLabel}: ${hub.phone}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
          if (hub.geoDistanceKm != null || hub.roadDistanceKm != null) ...[
            const SizedBox(height: 4),
            Row(
              children: [
                const Icon(Icons.near_me_outlined, size: 16),
                const SizedBox(width: 6),
                Expanded(
                  child: Text(
                    [
                      if (hub.geoDistanceKm != null)
                        '~${hub.geoDistanceKm!.toStringAsFixed(1)} km aerial',
                      if (hub.roadDistanceKm != null)
                        '${hub.roadDistanceKm!.toStringAsFixed(1)} km road'
                            '${hub.roadDurationMinutes != null ? ' (~${hub.roadDurationMinutes} min)' : ''}',
                    ].join(' • '),
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
              ],
            ),
          ],
          const SizedBox(height: 4),
          Text(
            'Daily Capacity: ${hub.availableCapacityToday}/${hub.capacityPerDay} slots available',
            style: Theme.of(context).textTheme.bodySmall,
          ),
          if (hub.slaDays != null) ...[
            const SizedBox(height: 4),
            Text(
              'SLA: ${hub.slaDays} day(s) • Pickup: ${hub.pickupSupported == true ? "Yes" : "No"} • Drop: ${hub.dropSupported == true ? "Yes" : "No"}',
              style: Theme.of(context).textTheme.bodySmall,
            ),
          ],
          if (hub.instructions != null && hub.instructions!.isNotEmpty) ...[
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: Theme.of(context)
                    .colorScheme
                    .surfaceContainerHighest
                    .withValues(alpha: 0.4),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                'Submission Instructions: ${hub.instructions!}',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ),
          ],
          const SizedBox(height: 14),
          Row(
            children: [
              Expanded(
                child: AppButton(
                  label: l10n.callHubBtn,
                  variant: AppButtonVariant.secondary,
                  icon: Icons.call_outlined,
                  onPressed: () => _callNumber(hub.phone),
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: AppButton(
                  label: l10n.getDirectionsBtn,
                  variant: widget.orderPublicId != null
                      ? AppButtonVariant.secondary
                      : AppButtonVariant.primary,
                  icon: Icons.directions_outlined,
                  onPressed: () => _openMaps(hub),
                ),
              ),
            ],
          ),
          if (widget.orderPublicId != null) ...[
            const SizedBox(height: 10),
            AppButton(
              label: 'Confirm This Checkpoint for Order',
              icon: Icons.check_circle_outline_rounded,
              isLoading: _confirmingId == hub.publicId,
              onPressed: () => _confirmHubForOrder(hub),
            ),
          ],
        ],
      ),
    );
  }
}
