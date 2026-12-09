import 'package:flutter_test/flutter_test.dart';
import 'package:recom_seller/core/utils/validators.dart';

void main() {
  group('AppValidators', () {
    test('validates Indian 10-digit and +91 mobile numbers', () {
      expect(AppValidators.validateMobile('9876543210'), isNull);
      expect(AppValidators.validateMobile('+919876543210'), isNull);
      expect(AppValidators.validateMobile('5876543210'), isNotNull);
      expect(AppValidators.validateMobile('12345'), isNotNull);
    });

    test('validates Luhn 15-digit IMEI checksums', () {
      // 35391510123456 + check digit
      const validImei = '353915101234565';
      expect(AppValidators.isValidLuhnImei(validImei), isTrue);
      expect(AppValidators.validateImei(validImei), isNull);
      expect(AppValidators.validateImei('353915101234560'), isNotNull);
      expect(AppValidators.validateImei('12345'), isNotNull);
      expect(AppValidators.validateImei('', required: false), isNull);
    });

    test('validates PAN, GSTIN, IFSC, Bank Account, and Pincode', () {
      expect(AppValidators.validatePan('ABCDE1234F', required: true), isNull);
      expect(AppValidators.validatePan('INVALID123', required: true), isNotNull);

      expect(
        AppValidators.validateGstin('24ABCDE1234F1Z5', required: true),
        isNull,
      );
      expect(AppValidators.validateGstin('BADGSTIN', required: true), isNotNull);

      expect(AppValidators.validateIfsc('HDFC0001234'), isNull);
      expect(AppValidators.validateIfsc('HDFC1001234'), isNotNull);

      expect(AppValidators.validateBankAccount('123456789012'), isNull);
      expect(AppValidators.validateBankAccount('12345'), isNotNull);

      expect(AppValidators.validatePincode('380009'), isNull);
      expect(AppValidators.validatePincode('3800'), isNotNull);

      expect(AppValidators.validateUpiId('seller@okicici'), isNull);
      expect(AppValidators.validateUpiId('bad-upi'), isNotNull);

      expect(AppValidators.validateDobOptional('', required: false), isNull);
      expect(AppValidators.validateDobOptional('', required: true), isNotNull);
      expect(AppValidators.validateDobOptional('1995-08-15'), isNull);
      expect(AppValidators.validateDobOptional('15-08-1995'), isNotNull);

      expect(AppValidators.validateSerialOptional(''), isNull);
      expect(AppValidators.validateSerialOptional('SN123456'), isNull);
      expect(AppValidators.validateSerialOptional('12'), isNotNull);

      expect(AppValidators.validatePurchaseDateOptional(''), isNull);
      expect(AppValidators.validatePurchaseDateOptional('2024-06-01'), isNull);
      expect(AppValidators.validatePurchaseDateOptional('2099-01-01'), isNotNull);

      expect(AppValidators.validateOptionalPriceInr(''), isNull);
      expect(AppValidators.validateOptionalPriceInr('45000'), isNull);
      expect(AppValidators.validateOptionalPriceInr('0'), isNotNull);
    });
  });
}
