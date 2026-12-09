# ReCom Seller — Flutter Mobile Application

Commercial Flutter mobile application for India's **ReCom Used Mobile Phone Procurement & Seller Management Platform**, supporting **Individual Sellers**, **Mobile Shop Owners**, and **Bulk Sellers / Wholesalers**.

## Architecture

Feature-based layered architecture with Riverpod state management, GoRouter route guards, Dio interceptors with single-flight JWT refresh rotation, encrypted token storage (`flutter_secure_storage`), Light/Dark Material 3 themes, and English + Gujarati (`en` / `gu`) localization:

```
lib/
  core/
    config/         # Build-time API base URL (--dart-define=API_BASE_URL=...)
    constants/      # REST endpoint paths & domain enums
    network/        # Dio client, AuthInterceptor, typed ApiException & PaginatedResult
    providers/      # Shared Riverpod providers (storage, Dio, theme, locale)
    routing/        # GoRouter route guards + 5-tab StatefulShellRoute navigation
    services/       # Image compression before upload & authenticated PDF downloader
    storage/        # FlutterSecureStorage (tokens) + SharedPreferences (UI prefs)
    theme/          # Light & Dark Material 3 themes + tabular figures typography
    utils/          # INR currency formatting, IST date formatting, Luhn IMEI / PAN / GSTIN / IFSC validators
    widgets/        # Reusable buttons, inputs, cards, badges, skeletons, empty/error states, dialogs
  features/
    authentication/ # Splash session restore, OTP/password login, registration, OTP timer, password reset
    onboarding/     # 5-step illustrated onboarding walkthrough
    seller_profile/ # Category selection, profile + business editor, category upgrade, addresses, bank accounts
    kyc/            # Masked KYC submission, camera/file upload, admin review feedback & audit history
    dashboard/      # Seller home dashboard KPIs, KYC banner, quick sell CTA, recent orders
    devices/        # 5-step Sell Phone & Multi-Device Batch Wizard with live backend quote estimator
    sell_orders/    # Order list with status tabs, order detail timeline, QC findings & checkpoint info
    offers/         # Initial vs revised offer comparison with remarks and accept/reject confirmation
    shipments/      # Create dispatch sheet & shipment tracking milestones
    checkpoints/    # QC checkpoint directory with pincode serviceability, tel: dialer & Google Maps directions
    documents/      # Legal agreements/receipts list, inline content preview, e-signature & PDF download
    payments/       # Completed / Pending / Failed payouts, UTR references, bank settlement summaries
    notifications/  # In-app notifications with unread state & deep linking
    support/        # Support ticket creation & real-time message thread replies
    settings/       # Light/Dark/System theme, EN/GU language switch, notification prefs, active session revoke
  l10n/             # ARB files (app_en.arb, app_gu.arb) + AppLocalizations runtime delegate
```

## Running Locally

1. Ensure Flutter (`>=3.22.0`, Dart `>=3.4.0`) and dependencies are installed:
   ```bash
   cd flutter_app
   flutter pub get
   ```
2. Run against the ReCom Procurement backend (defaults to the deployed preview URL, or override for local testing):
   ```bash
   flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000/api/v1
   ```
3. Run static analysis and unit/widget tests:
   ```bash
   flutter analyze
   flutter test
   ```
