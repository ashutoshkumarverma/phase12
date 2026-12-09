import 'package:flutter/material.dart';
import '../theme/app_colors.dart';

class StatusBadge extends StatelessWidget {
  const StatusBadge({super.key, required this.status});

  final String status;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final style = _resolveStyle(status.toUpperCase(), isDark);

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: style.bgColor,
        borderRadius: BorderRadius.circular(6),
        border: Border.all(color: style.fgColor.withValues(alpha: 0.25)),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(style.icon, size: 12, color: style.fgColor),
          const SizedBox(width: 5),
          Text(
            _formatLabel(status),
            style: TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: style.fgColor,
              letterSpacing: 0.2,
            ),
          ),
        ],
      ),
    );
  }

  String _formatLabel(String raw) {
    return raw.replaceAll('_', ' ');
  }

  _BadgeStyle _resolveStyle(String s, bool isDark) {
    if (const {
      'VERIFIED',
      'VERIFIED_MATCH',
      'APPROVED',
      'INITIAL_APPROVED',
      'MATCHED',
      'CONFIRMED',
      'COMPLETED',
      'PAID',
      'ACCEPTED',
      'SELLER_ACCEPTED',
      'FINAL_APPROVED_BY_SELLER',
      'INSPECTION_PASSED',
      'PASSED',
      'SIGNED',
      'CLEAN',
      'ACTIVE',
      'RESOLVED',
      'RESOLVED_SELLER_FAVOR',
      'VALID',
      'PURCHASE_APPROVED',
      'PURCHASE_COMPLETED',
      'APPROVED_FOR_PURCHASE',
      'PURCHASED',
      'CLOSED',
      'DISPATCH_AUTHORIZED',
      'RECEIVED',
      'RECEIVED_AT_CHECKPOINT',
      'RECEIVED_AT_WAREHOUSE',
      'DELIVERED',
      'INTACT',
      'RETURNED',
      'RETURN_DELIVERED',
    }.contains(s)) {
      return _BadgeStyle(
        fgColor: AppColors.success,
        bgColor: isDark ? AppColors.successBgDark : AppColors.successBgLight,
        icon: Icons.check_circle_outline_rounded,
      );
    }
    if (const {
      'REJECTED',
      'SELLER_REJECTED',
      'FAILED',
      'FAILED_QC',
      'MISMATCH',
      'MISMATCHED',
      'IMEI_MISMATCH',
      'SHORTAGE_MISSING',
      'DAMAGED_IN_TRANSIT',
      'LOST_DAMAGED',
      'EXCEPTION',
      'TAMPERED',
      'WET_DAMAGED',
      'INACTIVE',
      'INSPECTION_FAILED',
      'CANCELLED',
      'SUSPENDED',
      'EXPIRED',
      'VOID',
      'FLAGGED',
      'FLAGGED_SUSPICIOUS',
      'INVALID',
      'DISPUTED',
      'RETURN_REQUIRED',
      'CLOSED_WITHOUT_RETURN',
    }.contains(s)) {
      return _BadgeStyle(
        fgColor: AppColors.danger,
        bgColor: isDark ? AppColors.dangerBgDark : AppColors.dangerBgLight,
        icon: Icons.cancel_outlined,
      );
    }
    if (const {
      'OFFER_SENT',
      'INITIAL_OFFER_GENERATED',
      'AWAITING_SELLER_ACCEPTANCE',
      'REVISED_OFFER_SENT',
      'FINAL_OFFER_PENDING',
      'FINAL_OFFER_GENERATED',
      'AWAITING_FINAL_SELLER_APPROVAL',
      'AWAITING_DISPATCH',
      'PICKED_UP',
      'OUT_FOR_DELIVERY',
      'MAINTENANCE',
      'MINOR_DAMAGE',
      'PENDING',
      'PENDING_REVIEW',
      'UNDER_INITIAL_REVIEW',
      'KYC_PENDING',
      'PENDING_SIGNATURE',
      'ADDITIONAL_INFO_REQUESTED',
      'ADDITIONAL_INFO_REQUIRED',
      'CLARIFICATION_REQUESTED',
      'UNDER_INVESTIGATION',
      'PAYMENT_PENDING',
      'RETURN_PENDING',
      'RETURN_IN_TRANSIT',
      'MANUAL_FALLBACK',
      'UNAVAILABLE',
      'INCOMPLETE',
      'INITIATED',
      'WAITING_SELLER',
      'OPEN',
    }.contains(s)) {
      return _BadgeStyle(
        fgColor: AppColors.warning,
        bgColor: isDark ? AppColors.warningBgDark : AppColors.warningBgLight,
        icon: Icons.schedule_rounded,
      );
    }
    return _BadgeStyle(
      fgColor: isDark ? AppColors.primaryDark : AppColors.info,
      bgColor: isDark ? AppColors.infoBgDark : AppColors.infoBgLight,
      icon: Icons.info_outline_rounded,
    );
  }
}

class _BadgeStyle {
  const _BadgeStyle({
    required this.fgColor,
    required this.bgColor,
    required this.icon,
  });

  final Color fgColor;
  final Color bgColor;
  final IconData icon;
}
