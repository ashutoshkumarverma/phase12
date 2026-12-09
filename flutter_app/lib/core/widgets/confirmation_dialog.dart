import 'package:flutter/material.dart';
import '../../l10n/app_localizations.dart';
import '../theme/app_colors.dart';

Future<bool> showConfirmationDialog({
  required BuildContext context,
  required String title,
  required String message,
  String? confirmLabel,
  bool isDestructive = false,
}) async {
  final l10n = AppLocalizations.of(context);
  final result = await showDialog<bool>(
    context: context,
    builder: (ctx) {
      return AlertDialog(
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
        title: Text(title),
        content: Text(message),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: Text(l10n.cancelBtn),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              minimumSize: const Size(0, 42),
              backgroundColor:
                  isDestructive ? AppColors.danger : Theme.of(ctx).colorScheme.primary,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: Text(confirmLabel ?? l10n.confirmBtn),
          ),
        ],
      );
    },
  );
  return result ?? false;
}
