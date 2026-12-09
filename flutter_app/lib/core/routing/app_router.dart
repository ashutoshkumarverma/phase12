import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import '../../features/authentication/presentation/auth_provider.dart';
import '../../features/authentication/presentation/forgot_password_screen.dart';
import '../../features/authentication/presentation/login_screen.dart';
import '../../features/authentication/presentation/otp_screen.dart';
import '../../features/authentication/presentation/register_screen.dart';
import '../../features/authentication/presentation/splash_screen.dart';
import '../../features/checkpoints/presentation/checkpoint_screen.dart';
import '../../features/dashboard/presentation/home_dashboard_screen.dart';
import '../../features/devices/presentation/bulk_dashboard_screen.dart';
import '../../features/devices/presentation/bulk_upload_screen.dart';
import '../../features/devices/presentation/sell_phone_wizard_screen.dart';
import '../../features/documents/presentation/documents_screen.dart';
import '../../features/kyc/presentation/kyc_screen.dart';
import '../../features/loyalty/presentation/loyalty_screen.dart';
import '../../features/notifications/presentation/notifications_screen.dart';
import '../../features/offers/presentation/offers_screen.dart';
import '../../features/onboarding/presentation/onboarding_screen.dart';
import '../../features/payments/presentation/payments_screen.dart';
import '../../features/sell_orders/presentation/my_orders_screen.dart';
import '../../features/sell_orders/presentation/order_detail_screen.dart';
import '../../features/seller_profile/presentation/addresses_screen.dart';
import '../../features/seller_profile/presentation/bank_accounts_screen.dart';
import '../../features/seller_profile/presentation/edit_profile_screen.dart';
import '../../features/seller_profile/presentation/profile_screen.dart';
import '../../features/seller_profile/presentation/seller_type_selection_screen.dart';
import '../../features/settings/presentation/settings_screen.dart';
import '../../features/shipments/presentation/shipments_screen.dart';
import '../../features/support/presentation/support_screen.dart';
import '../../features/support/presentation/ticket_detail_screen.dart';
import '../../l10n/app_localizations.dart';
import '../constants/app_enums.dart';

final _rootNavigatorKey = GlobalKey<NavigatorState>();

class _RouterRefreshNotifier extends ChangeNotifier {
  _RouterRefreshNotifier(this._ref) {
    _sub = _ref.listen<AuthState>(authControllerProvider, (_, __) {
      notifyListeners();
    });
  }

  final Ref _ref;
  late final ProviderSubscription<AuthState> _sub;

  @override
  void dispose() {
    _sub.close();
    super.dispose();
  }
}

final routerProvider = Provider<GoRouter>((ref) {
  final refreshNotifier = _RouterRefreshNotifier(ref);
  ref.onDispose(refreshNotifier.dispose);

  return GoRouter(
    navigatorKey: _rootNavigatorKey,
    initialLocation: '/splash',
    refreshListenable: refreshNotifier,
    redirect: (context, state) {
      final authState = ref.read(authControllerProvider);
      final location = state.matchedLocation;

      const publicAuthRoutes = {
        '/splash',
        '/onboarding',
        '/login',
        '/seller-type',
        '/register',
        '/otp',
        '/forgot-password',
      };
      final isPublicRoute = publicAuthRoutes.contains(location);

      if (authState.status == AuthStatus.unknown) {
        return location == '/splash' ? null : '/splash';
      }

      if (authState.status == AuthStatus.unauthenticated) {
        if (!authState.onboardingCompleted) {
          return location == '/onboarding' ? null : '/onboarding';
        }
        if (location == '/splash' || location == '/onboarding' || !isPublicRoute) {
          return '/login';
        }
        return null;
      }

      // Authenticated
      if (isPublicRoute) {
        return '/home';
      }
      return null;
    },
    routes: [
      GoRoute(
        path: '/splash',
        builder: (context, state) => const SplashScreen(),
      ),
      GoRoute(
        path: '/onboarding',
        builder: (context, state) => const OnboardingScreen(),
      ),
      GoRoute(
        path: '/login',
        builder: (context, state) => const LoginScreen(),
      ),
      GoRoute(
        path: '/seller-type',
        builder: (context, state) {
          final isUpgrade = state.extra == true;
          return SellerTypeSelectionScreen(isUpgradeMode: isUpgrade);
        },
      ),
      GoRoute(
        path: '/register',
        builder: (context, state) {
          final category = state.extra is SellerCategory
              ? state.extra as SellerCategory
              : SellerCategory.individual;
          return RegisterScreen(initialCategory: category);
        },
      ),
      GoRoute(
        path: '/otp',
        builder: (context, state) {
          final extra = (state.extra as Map<String, dynamic>?) ?? const {};
          return OtpScreen(
            mobileNumber: extra['mobileNumber'] as String? ?? '',
            purpose: extra['purpose'] as String? ?? 'LOGIN',
            initialCooldownSeconds:
                (extra['cooldownSeconds'] as num?)?.toInt() ?? 60,
          );
        },
      ),
      GoRoute(
        path: '/forgot-password',
        builder: (context, state) => const ForgotPasswordScreen(),
      ),

      // Main 5-Tab Bottom Navigation Shell
      StatefulShellRoute.indexedStack(
        builder: (context, state, navigationShell) {
          return _SellerMainShell(navigationShell: navigationShell);
        },
        branches: [
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/home',
                builder: (context, state) => const HomeDashboardScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/sell',
                builder: (context, state) => SellPhoneWizardScreen(
                  editDevicePublicId: state.uri.queryParameters['editDeviceId'],
                ),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/orders',
                builder: (context, state) => const MyOrdersScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/documents',
                builder: (context, state) => const DocumentsScreen(),
              ),
            ],
          ),
          StatefulShellBranch(
            routes: [
              GoRoute(
                path: '/profile',
                builder: (context, state) => const ProfileScreen(),
              ),
            ],
          ),
        ],
      ),

      // Detail & Secondary Screens (pushed on root navigator)
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/sell/bulk',
        builder: (context, state) => const BulkUploadScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/sell/bulk-dashboard',
        builder: (context, state) => const BulkDashboardScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/loyalty',
        builder: (context, state) => const LoyaltyScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/orders/:id',
        builder: (context, state) => OrderDetailScreen(
          orderPublicId: state.pathParameters['id'] ?? '',
        ),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/offers/:id',
        builder: (context, state) => OffersScreen(
          orderPublicId: state.pathParameters['id'] ?? '',
        ),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/shipments',
        builder: (context, state) => const ShipmentsScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/checkpoints',
        builder: (context, state) => CheckpointScreen(
          initialPincode: state.uri.queryParameters['pincode'],
          orderPublicId: state.uri.queryParameters['orderId'],
        ),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/payments',
        builder: (context, state) => const PaymentsScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/kyc',
        builder: (context, state) => const KycScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/notifications',
        builder: (context, state) => const NotificationsScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/support',
        builder: (context, state) => SupportScreen(
          prefilledOrderPublicId: state.uri.queryParameters['orderId'],
        ),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/support/:id',
        builder: (context, state) => TicketDetailScreen(
          ticketPublicId: state.pathParameters['id'] ?? '',
        ),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/settings',
        builder: (context, state) => const SettingsScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/profile/edit',
        builder: (context, state) => const EditProfileScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/profile/addresses',
        builder: (context, state) => const AddressesScreen(),
      ),
      GoRoute(
        parentNavigatorKey: _rootNavigatorKey,
        path: '/profile/banks',
        builder: (context, state) => const BankAccountsScreen(),
      ),
    ],
  );
});

class _SellerMainShell extends StatelessWidget {
  const _SellerMainShell({required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);

    return Scaffold(
      body: navigationShell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: navigationShell.currentIndex,
        onDestinationSelected: (idx) {
          navigationShell.goBranch(
            idx,
            initialLocation: idx == navigationShell.currentIndex,
          );
        },
        destinations: [
          NavigationDestination(
            icon: const Icon(Icons.home_outlined),
            selectedIcon: const Icon(Icons.home_rounded),
            label: l10n.navHome,
          ),
          NavigationDestination(
            icon: const Icon(Icons.add_circle_outline_rounded),
            selectedIcon: const Icon(Icons.add_circle_rounded),
            label: l10n.navSellPhone,
          ),
          NavigationDestination(
            icon: const Icon(Icons.receipt_long_outlined),
            selectedIcon: const Icon(Icons.receipt_long_rounded),
            label: l10n.navOrders,
          ),
          NavigationDestination(
            icon: const Icon(Icons.description_outlined),
            selectedIcon: const Icon(Icons.description_rounded),
            label: l10n.navDocuments,
          ),
          NavigationDestination(
            icon: const Icon(Icons.person_outline_rounded),
            selectedIcon: const Icon(Icons.person_rounded),
            label: l10n.navProfile,
          ),
        ],
      ),
    );
  }
}
