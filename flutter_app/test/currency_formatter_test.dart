import 'package:flutter_test/flutter_test.dart';
import 'package:recom_seller/core/utils/currency_formatter.dart';

void main() {
  group('CurrencyFormatter', () {
    test('formats paise into Indian Rupee notation', () {
      expect(CurrencyFormatter.formatPaise(0), '₹0');
      expect(CurrencyFormatter.formatPaise(4500000), '₹45,000');
      expect(CurrencyFormatter.formatPaise(12500000), '₹1,25,000');
      expect(
        CurrencyFormatter.formatPaise(199950, showDecimals: true),
        '₹1,999.50',
      );
    });
  });
}
