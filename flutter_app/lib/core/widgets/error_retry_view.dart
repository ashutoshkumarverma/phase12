import 'package:flutter/material.dart';
import '../../l10n/app_localizations.dart';
import '../network/api_exception.dart';
import '../theme/app_colors.dart';
import 'app_button.dart';

class ErrorRetryView extends StatelessWidget {
  const ErrorRetryView({
    super.key,
    required this.error,
    required this.onRetry,
  });

  final Object error;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final isOffline = error is ApiException && (error as ApiException).isNetworkError;
    final message = isOffline ? l10n.offlineErrorMsg : error.toString();

    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 36),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 60,
              height: 60,
              decoration: BoxDecoration(
                color: AppColors.danger.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Icon(
                isOffline
                    ? Icons.wifi_off_rounded
                    : Icons.error_outline_rounded,
                size: 28,
                color: AppColors.danger,
              ),
            ),
            const SizedBox(height: 16),
            Text(
              message,
              textAlign: TextAlign.center,
              style: Theme.of(context).textTheme.bodyLarge,
            ),
            const SizedBox(height: 20),
            AppButton(
              label: l10n.retryBtn,
              icon: Icons.refresh_rounded,
              onPressed: onRetry,
              expand: false,
              variant: AppButtonVariant.secondary,
            ),
          ],
        ),
      ),
    );
  }
}
