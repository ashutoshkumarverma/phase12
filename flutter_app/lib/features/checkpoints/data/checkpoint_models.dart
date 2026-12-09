class CheckpointModel {
  const CheckpointModel({
    required this.publicId,
    required this.code,
    required this.name,
    this.branchCompany,
    this.contactPerson,
    this.email,
    required this.addressLine1,
    this.addressLine2,
    required this.city,
    required this.state,
    this.country = 'India',
    required this.pincode,
    required this.phone,
    this.latitude,
    this.longitude,
    required this.operatingHours,
    this.operatingDays = const [],
    this.capacityPerDay = 100,
    this.usedCapacityToday = 0,
    this.availableCapacityToday = 100,
    this.supportedDevices = const ['SMARTPHONE'],
    this.handlingChargePaise = 0,
    this.instructions,
    this.status = 'ACTIVE',
    this.isOperatingNow = true,
    this.availabilityStatus,
    this.mapUrl,
    this.pickupSupported,
    this.dropSupported,
    this.slaDays,
    this.rank,
    this.recommended = false,
    this.geoDistanceKm,
    this.roadDistanceKm,
    this.roadDurationMinutes,
    this.distanceSource,
  });

  final String publicId;
  final String code;
  final String name;
  final String? branchCompany;
  final String? contactPerson;
  final String? email;
  final String addressLine1;
  final String? addressLine2;
  final String city;
  final String state;
  final String country;
  final String pincode;
  final String phone;
  final double? latitude;
  final double? longitude;
  final String operatingHours;
  final List<String> operatingDays;
  final int capacityPerDay;
  final int usedCapacityToday;
  final int availableCapacityToday;
  final List<String> supportedDevices;
  final int handlingChargePaise;
  final String? instructions;
  final String status;
  final bool isOperatingNow;
  final String? availabilityStatus;
  final String? mapUrl;
  final bool? pickupSupported;
  final bool? dropSupported;
  final int? slaDays;
  final int? rank;
  final bool recommended;
  final double? geoDistanceKm;
  final double? roadDistanceKm;
  final int? roadDurationMinutes;
  final String? distanceSource;

  String get fullAddress => [
        addressLine1,
        if (addressLine2 != null && addressLine2!.trim().isNotEmpty)
          addressLine2!,
        city,
        state,
        pincode,
      ].where((s) => s.trim().isNotEmpty).join(', ');

  @override
  bool operator ==(Object other) =>
      identical(this, other) ||
      other is CheckpointModel &&
          runtimeType == other.runtimeType &&
          publicId == other.publicId;

  @override
  int get hashCode => publicId.hashCode;

  factory CheckpointModel.fromJson(Map<String, dynamic> json) {
    final pickupRaw = json['pickupSupported'];
    final dropRaw = json['dropSupported'];
    return CheckpointModel(
      publicId: json['publicId'] as String? ?? '',
      code: json['code'] as String? ?? '',
      name: json['name'] as String? ?? '',
      branchCompany: json['branchCompany'] as String?,
      contactPerson: json['contactPerson'] as String?,
      email: json['email'] as String?,
      addressLine1: json['addressLine1'] as String? ?? '',
      addressLine2: json['addressLine2'] as String?,
      city: json['city'] as String? ?? '',
      state: json['state'] as String? ?? '',
      country: json['country'] as String? ?? 'India',
      pincode: json['pincode'] as String? ?? '',
      phone: json['phone'] as String? ?? '',
      latitude: (json['latitude'] as num?)?.toDouble(),
      longitude: (json['longitude'] as num?)?.toDouble(),
      operatingHours: json['operatingHours'] as String? ?? '10:00-19:00',
      operatingDays: (json['operatingDays'] as List<dynamic>? ?? const [])
          .map((e) => e.toString())
          .toList(growable: false),
      capacityPerDay: (json['capacityPerDay'] as num?)?.toInt() ?? 100,
      usedCapacityToday: (json['usedCapacityToday'] as num?)?.toInt() ?? 0,
      availableCapacityToday:
          (json['availableCapacityToday'] as num?)?.toInt() ?? 100,
      supportedDevices: (json['supportedDevices'] as List<dynamic>? ?? const [])
          .map((e) => e.toString())
          .toList(growable: false),
      handlingChargePaise: (json['handlingChargePaise'] as num?)?.toInt() ?? 0,
      instructions: json['instructions'] as String?,
      status: json['status'] as String? ?? 'ACTIVE',
      isOperatingNow:
          json['isOperatingNow'] == null ? true : json['isOperatingNow'] == true,
      availabilityStatus: json['availabilityStatus'] as String?,
      mapUrl: json['mapUrl'] as String?,
      pickupSupported:
          pickupRaw == null ? null : (pickupRaw == true || pickupRaw == 1),
      dropSupported: dropRaw == null ? null : (dropRaw == true || dropRaw == 1),
      slaDays: (json['slaDays'] as num?)?.toInt(),
      rank: (json['rank'] as num?)?.toInt(),
      recommended: json['recommended'] == true,
      geoDistanceKm: (json['geoDistanceKm'] as num?)?.toDouble(),
      roadDistanceKm: (json['roadDistanceKm'] as num?)?.toDouble(),
      roadDurationMinutes: (json['roadDurationMinutes'] as num?)?.toInt(),
      distanceSource: json['distanceSource'] as String?,
    );
  }
}

class PincodeLocationRef {
  const PincodeLocationRef({
    required this.pincode,
    required this.city,
    required this.state,
    this.centroidLatitude,
    this.centroidLongitude,
    this.source,
  });

  final String pincode;
  final String city;
  final String state;
  final double? centroidLatitude;
  final double? centroidLongitude;
  final String? source;

  factory PincodeLocationRef.fromJson(Map<String, dynamic> json) {
    return PincodeLocationRef(
      pincode: json['pincode'] as String? ?? '',
      city: json['city'] as String? ?? '',
      state: json['state'] as String? ?? '',
      centroidLatitude: (json['centroidLatitude'] as num?)?.toDouble(),
      centroidLongitude: (json['centroidLongitude'] as num?)?.toDouble(),
      source: json['source'] as String?,
    );
  }
}

class CheckpointAssignmentResult {
  const CheckpointAssignmentResult({
    required this.pincode,
    this.pincodeLocation,
    required this.checkpoints,
    required this.totalEligible,
  });

  final String pincode;
  final PincodeLocationRef? pincodeLocation;
  final List<CheckpointModel> checkpoints;
  final int totalEligible;

  factory CheckpointAssignmentResult.fromJson(Map<String, dynamic> json) {
    final locRaw = json['pincodeLocation'];
    return CheckpointAssignmentResult(
      pincode: json['pincode'] as String? ?? '',
      pincodeLocation: locRaw is Map<String, dynamic>
          ? PincodeLocationRef.fromJson(locRaw)
          : null,
      checkpoints: (json['checkpoints'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(CheckpointModel.fromJson)
          .toList(growable: false),
      totalEligible: (json['totalEligible'] as num?)?.toInt() ?? 0,
    );
  }
}

class CourierPartnerModel {
  const CourierPartnerModel({
    required this.publicId,
    required this.name,
    required this.code,
    this.apiProvider,
    this.trackingUrlTemplate,
    this.contactPerson,
    this.contactPhone,
    this.contactEmail,
    this.supportUrl,
    this.supportsPickup = true,
    this.supportsSelfShip = true,
    this.supportsApiBooking = false,
    this.allowSellerSelfDispatch = true,
    this.pincodePickupSupported,
    this.pincodeDeliverySupported,
    this.estimatedDays,
  });

  final String publicId;
  final String name;
  final String code;
  final String? apiProvider;
  final String? trackingUrlTemplate;
  final String? contactPerson;
  final String? contactPhone;
  final String? contactEmail;
  final String? supportUrl;
  final bool supportsPickup;
  final bool supportsSelfShip;
  final bool supportsApiBooking;
  final bool allowSellerSelfDispatch;
  final bool? pincodePickupSupported;
  final bool? pincodeDeliverySupported;
  final int? estimatedDays;

  factory CourierPartnerModel.fromJson(Map<String, dynamic> json) {
    return CourierPartnerModel(
      publicId: json['publicId'] as String? ?? '',
      name: json['name'] as String? ?? '',
      code: json['code'] as String? ?? '',
      apiProvider: json['apiProvider'] as String?,
      trackingUrlTemplate: json['trackingUrlTemplate'] as String?,
      contactPerson: json['contactPerson'] as String?,
      contactPhone: json['contactPhone'] as String?,
      contactEmail: json['contactEmail'] as String?,
      supportUrl: json['supportUrl'] as String?,
      supportsPickup:
          json['supportsPickup'] == true || json['supportsPickup'] == 1,
      supportsSelfShip:
          json['supportsSelfShip'] == true || json['supportsSelfShip'] == 1,
      supportsApiBooking:
          json['supportsApiBooking'] == true || json['supportsApiBooking'] == 1,
      allowSellerSelfDispatch: json['allowSellerSelfDispatch'] == null
          ? true
          : json['allowSellerSelfDispatch'] == true,
      pincodePickupSupported: json['pincodePickupSupported'] == null
          ? null
          : (json['pincodePickupSupported'] == true ||
              json['pincodePickupSupported'] == 1),
      pincodeDeliverySupported: json['pincodeDeliverySupported'] == null
          ? null
          : (json['pincodeDeliverySupported'] == true ||
              json['pincodeDeliverySupported'] == 1),
      estimatedDays: (json['estimatedDays'] as num?)?.toInt(),
    );
  }
}
