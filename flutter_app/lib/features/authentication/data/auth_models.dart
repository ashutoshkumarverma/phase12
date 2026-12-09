class AuthUser {
  const AuthUser({
    required this.publicId,
    required this.mobileNumber,
    this.email,
    required this.userType,
    required this.accountStatus,
  });

  final String publicId;
  final String mobileNumber;
  final String? email;
  final String userType;
  final String accountStatus;

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    return AuthUser(
      publicId: json['publicId'] as String? ?? '',
      mobileNumber: json['mobileNumber'] as String? ?? '',
      email: json['email'] as String?,
      userType: json['userType'] as String? ?? 'SELLER',
      accountStatus: json['accountStatus'] as String? ?? 'ACTIVE',
    );
  }
}

class OtpRequestResult {
  const OtpRequestResult({
    required this.resendCooldownSeconds,
    this.destination,
    this.expiresInSeconds,
    this.purpose,
  });

  final int resendCooldownSeconds;
  final String? destination;
  final int? expiresInSeconds;
  final String? purpose;

  factory OtpRequestResult.fromJson(Map<String, dynamic> json) {
    return OtpRequestResult(
      resendCooldownSeconds:
          (json['resendCooldownSeconds'] as num?)?.toInt() ?? 45,
      destination: json['destination'] as String?,
      expiresInSeconds: (json['expiresInSeconds'] as num?)?.toInt(),
      purpose: json['purpose'] as String?,
    );
  }
}

class RegisterResult {
  const RegisterResult({
    required this.userPublicId,
    required this.sellerPublicId,
    required this.accountStatus,
    required this.otp,
  });

  final String userPublicId;
  final String sellerPublicId;
  final String accountStatus;
  final OtpRequestResult otp;

  factory RegisterResult.fromJson(Map<String, dynamic> json) {
    final otpMeta = (json['otpMeta'] as Map<String, dynamic>?) ??
        (json['otp'] as Map<String, dynamic>?) ??
        const <String, dynamic>{};
    return RegisterResult(
      userPublicId: json['userPublicId'] as String? ?? '',
      sellerPublicId: json['sellerPublicId'] as String? ?? '',
      accountStatus: json['accountStatus'] as String? ?? 'PENDING_VERIFICATION',
      otp: OtpRequestResult.fromJson(otpMeta),
    );
  }
}

class ActiveSessionModel {
  const ActiveSessionModel({
    required this.sessionId,
    this.deviceId,
    this.deviceName,
    this.ipAddress,
    this.lastUsedAt,
    required this.expiresAt,
    required this.createdAt,
  });

  final String sessionId;
  final String? deviceId;
  final String? deviceName;
  final String? ipAddress;
  final String? lastUsedAt;
  final String expiresAt;
  final String createdAt;

  factory ActiveSessionModel.fromJson(Map<String, dynamic> json) {
    return ActiveSessionModel(
      sessionId: json['sessionId'] as String? ?? '',
      deviceId: json['deviceId'] as String?,
      deviceName: json['deviceName'] as String?,
      ipAddress: json['ipAddress'] as String?,
      lastUsedAt: json['lastUsedAt'] as String?,
      expiresAt: json['expiresAt'] as String? ?? '',
      createdAt: json['createdAt'] as String? ?? '',
    );
  }
}
