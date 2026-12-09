import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:recom_seller/core/theme/app_theme.dart';
import 'package:recom_seller/core/widgets/app_button.dart';
import 'package:recom_seller/core/widgets/empty_state_view.dart';
import 'package:recom_seller/core/widgets/status_badge.dart';
import 'package:recom_seller/l10n/app_localizations.dart';

void main() {
  Widget wrapWithApp(Widget child, {Locale locale = const Locale('en')}) {
    return MaterialApp(
      theme: AppTheme.light(),
      darkTheme: AppTheme.dark(),
      locale: locale,
      supportedLocales: AppLocalizations.supportedLocales,
      localizationsDelegates: const [
        AppLocalizations.delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
      ],
      home: Scaffold(body: child),
    );
  }

  testWidgets('renders StatusBadge, AppButton, and EmptyStateView', (tester) async {
    var tapped = false;
    await tester.pumpWidget(
      wrapWithApp(
        Column(
          children: [
            const StatusBadge(status: 'VERIFIED'),
            EmptyStateView(
              icon: Icons.inventory_2_outlined,
              title: 'Empty Orders',
              description: 'Submit your first phone.',
              actionLabel: 'Start',
              onAction: () => tapped = true,
            ),
            AppButton(
              label: 'Continue',
              onPressed: () => tapped = true,
            ),
          ],
        ),
      ),
    );

    expect(find.text('VERIFIED'), findsOneWidget);
    expect(find.text('Empty Orders'), findsOneWidget);
    await tester.tap(find.text('Continue'));
    expect(tapped, isTrue);
  });

  testWidgets('supports Gujarati localization strings', (tester) async {
    await tester.pumpWidget(
      wrapWithApp(
        Builder(
          builder: (ctx) => Text(AppLocalizations.of(ctx).navHome),
        ),
        locale: const Locale('gu'),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.text('હોમ'), findsOneWidget);
  });
}
