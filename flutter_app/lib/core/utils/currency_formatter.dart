import 'package:intl/intl.dart';

class CurrencyFormatter {
  CurrencyFormatter._();

  static final NumberFormat _inrFormat = NumberFormat.currency(
    locale: 'en_IN',
    symbol: '₹',
    decimalDigits: 0,
  );

  static final NumberFormat _inrDecimalFormat = NumberFormat.currency(
    locale: 'en_IN',
    symbol: '₹',
    decimalDigits: 2,
  );

  static String formatPaise(int? paise, {bool showDecimals = false}) {
    final rupees = (paise ?? 0) / 100.0;
    return showDecimals
        ? _inrDecimalFormat.format(rupees)
        : _inrFormat.format(rupees.round());
  }
}
