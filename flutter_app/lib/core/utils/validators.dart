class AppValidators {
  AppValidators._();

  static final RegExp _mobileRegExp = RegExp(r'^(\+91)?[6-9]\d{9}$');
  static final RegExp _otpRegExp = RegExp(r'^\d{6}$');
  static final RegExp _panRegExp = RegExp(r'^[A-Z]{5}\d{4}[A-Z]$');
  static final RegExp _gstinRegExp =
      RegExp(r'^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$');
  static final RegExp _ifscRegExp = RegExp(r'^[A-Z]{4}0[A-Z0-9]{6}$');
  static final RegExp _bankAcctRegExp = RegExp(r'^\d{9,18}$');
  static final RegExp _pincodeRegExp = RegExp(r'^\d{6}$');
  static final RegExp _emailRegExp =
      RegExp(r'^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$');
  static final RegExp _upiRegExp =
      RegExp(r'^[a-zA-Z0-9._-]{2,256}@[a-zA-Z]{2,64}$');
  static final RegExp _dobRegExp = RegExp(r'^\d{4}-\d{2}-\d{2}$');

  static String? validateMobile(String? value) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return 'Mobile number is required';
    if (!_mobileRegExp.hasMatch(v)) {
      return 'Enter a valid 10-digit Indian mobile number';
    }
    return null;
  }

  static String? validatePassword(String? value, {bool required = true}) {
    final v = value ?? '';
    if (v.isEmpty) return required ? 'Password is required' : null;
    if (v.length < 8) return 'Password must be at least 8 characters';
    return null;
  }

  static String? validateOtp(String? value) {
    final v = value?.trim() ?? '';
    if (!_otpRegExp.hasMatch(v)) return 'Enter the 6-digit numeric OTP';
    return null;
  }

  static String? validateRequired(String? value, String label,
      {int minLength = 2}) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return '$label is required';
    if (v.length < minLength) {
      return '$label must be at least $minLength characters';
    }
    return null;
  }

  static String? validateEmailOptional(String? value) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return null;
    if (!_emailRegExp.hasMatch(v)) return 'Enter a valid email address';
    return null;
  }

  static bool isValidLuhnImei(String raw) {
    final v = raw.trim();
    if (!RegExp(r'^\d{15}$').hasMatch(v)) return false;
    var sum = 0;
    for (var i = 0; i < 14; i++) {
      var digit = int.parse(v[i]);
      if (i.isOdd) {
        digit *= 2;
        if (digit > 9) digit -= 9;
      }
      sum += digit;
    }
    final checkDigit = (10 - (sum % 10)) % 10;
    return checkDigit == int.parse(v[14]);
  }

  static String? validateImei(String? value, {bool required = true}) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return required ? 'IMEI is required' : null;
    if (!RegExp(r'^\d{15}$').hasMatch(v)) {
      return 'IMEI must be exactly 15 digits';
    }
    if (!isValidLuhnImei(v)) {
      return 'Invalid IMEI format/Luhn checksum — verify with *#06#';
    }
    return null;
  }

  static String? validateSerialOptional(String? value) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return null;
    if (v.length < 4 || v.length > 80) {
      return 'Serial number must be 4 to 80 characters';
    }
    return null;
  }

  static String? validatePurchaseDateOptional(String? value) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return null;
    if (!_dobRegExp.hasMatch(v)) {
      return 'Enter purchase date in YYYY-MM-DD format';
    }
    final parsed = DateTime.tryParse(v);
    if (parsed == null || parsed.isAfter(DateTime.now())) {
      return 'Purchase date cannot be in the future';
    }
    return null;
  }

  static String? validateOptionalPriceInr(String? value) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return null;
    final parsed = double.tryParse(v.replaceAll(',', ''));
    if (parsed == null || parsed <= 0 || parsed > 1000000) {
      return 'Enter a valid amount in INR';
    }
    return null;
  }

  static String? validatePan(String? value, {bool required = false}) {
    final v = (value?.trim() ?? '').toUpperCase();
    if (v.isEmpty) return required ? 'PAN is required' : null;
    if (!_panRegExp.hasMatch(v)) return 'Invalid PAN format (e.g. ABCDE1234F)';
    return null;
  }

  static String? validateGstin(String? value, {bool required = false}) {
    final v = (value?.trim() ?? '').toUpperCase();
    if (v.isEmpty) return required ? 'GSTIN is required' : null;
    if (!_gstinRegExp.hasMatch(v)) return 'Invalid 15-character GSTIN format';
    return null;
  }

  static String? validateIfsc(String? value) {
    final v = (value?.trim() ?? '').toUpperCase();
    if (v.isEmpty) return 'IFSC code is required';
    if (!_ifscRegExp.hasMatch(v)) {
      return 'Invalid IFSC format (e.g. HDFC0001234)';
    }
    return null;
  }

  static String? validateBankAccount(String? value) {
    final v = value?.trim() ?? '';
    if (!_bankAcctRegExp.hasMatch(v)) {
      return 'Account number must be 9 to 18 digits';
    }
    return null;
  }

  static String? validatePincode(String? value) {
    final v = value?.trim() ?? '';
    if (!_pincodeRegExp.hasMatch(v)) {
      return 'Enter a valid 6-digit Indian pincode';
    }
    return null;
  }

  static String? validateUpiId(String? value, {bool required = true}) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return required ? 'UPI ID is required' : null;
    if (!_upiRegExp.hasMatch(v)) {
      return 'Enter a valid UPI ID (e.g. name@okaxis)';
    }
    return null;
  }

  static String? validateDobOptional(String? value, {bool required = false}) {
    final v = value?.trim() ?? '';
    if (v.isEmpty) return required ? 'Date of birth is required' : null;
    if (!_dobRegExp.hasMatch(v)) {
      return 'Enter date in YYYY-MM-DD format';
    }
    final parsed = DateTime.tryParse(v);
    if (parsed == null || parsed.isAfter(DateTime.now())) {
      return 'Enter a valid past date of birth';
    }
    return null;
  }
}
