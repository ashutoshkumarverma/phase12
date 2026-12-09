class ShipmentTrackingEventModel {
  const ShipmentTrackingEventModel({
    required this.eventCode,
    required this.eventDescription,
    this.location,
    this.confirmationSource,
    this.externalEventCode,
    required this.occurredAt,
    this.confirmedAt,
  });

  final String eventCode;
  final String eventDescription;
  final String? location;
  final String? confirmationSource;
  final String? externalEventCode;
  final String occurredAt;
  final String? confirmedAt;

  factory ShipmentTrackingEventModel.fromJson(Map<String, dynamic> json) {
    return ShipmentTrackingEventModel(
      eventCode: json['eventCode'] as String? ?? '',
      eventDescription: json['eventDescription'] as String? ?? '',
      location: json['location'] as String?,
      confirmationSource: json['confirmationSource'] as String?,
      externalEventCode: json['externalEventCode'] as String?,
      occurredAt: json['occurredAt'] as String? ?? '',
      confirmedAt: json['confirmedAt'] as String?,
    );
  }
}

class ShipmentModel {
  const ShipmentModel({
    required this.publicId,
    required this.shipmentNumber,
    required this.shipmentMode,
    this.awbNumber,
    this.trackingUrl,
    required this.status,
    this.originLabel,
    this.originPincode,
    this.destinationLabel,
    this.destinationPincode,
    this.packageCount = 1,
    this.deviceCount = 1,
    this.selfDispatchCourierName,
    this.dispatchedAt,
    this.expectedDeliveryAt,
    this.deliveredAt,
    this.actualDeliveryAt,
    this.createdAt,
    this.orderPublicId,
    this.orderNumber,
    this.checkpointPublicId,
    this.checkpointCode,
    this.checkpointName,
    this.checkpointAddress,
    this.checkpointCity,
    this.checkpointState,
    this.checkpointPincode,
    this.checkpointPhone,
    this.checkpointOperatingHours,
    this.checkpointInstructions,
    this.courierName,
    this.courierCode,
    this.itemCount,
    this.itemPublicIdsCsv,
    this.trackingEvents = const [],
  });

  final String publicId;
  final String shipmentNumber;
  final String shipmentMode;
  final String? awbNumber;
  final String? trackingUrl;
  final String status;
  final String? originLabel;
  final String? originPincode;
  final String? destinationLabel;
  final String? destinationPincode;
  final int packageCount;
  final int deviceCount;
  final String? selfDispatchCourierName;
  final String? dispatchedAt;
  final String? expectedDeliveryAt;
  final String? deliveredAt;
  final String? actualDeliveryAt;
  final String? createdAt;
  final String? orderPublicId;
  final String? orderNumber;
  final String? checkpointPublicId;
  final String? checkpointCode;
  final String? checkpointName;
  final String? checkpointAddress;
  final String? checkpointCity;
  final String? checkpointState;
  final String? checkpointPincode;
  final String? checkpointPhone;
  final String? checkpointOperatingHours;
  final String? checkpointInstructions;
  final String? courierName;
  final String? courierCode;
  final int? itemCount;
  final String? itemPublicIdsCsv;
  final List<ShipmentTrackingEventModel> trackingEvents;

  factory ShipmentModel.fromJson(Map<String, dynamic> json) {
    return ShipmentModel(
      publicId: json['publicId'] as String? ?? '',
      shipmentNumber: json['shipmentNumber'] as String? ?? '',
      shipmentMode: json['shipmentMode'] as String? ?? 'CHECKPOINT_DROP',
      awbNumber: json['awbNumber'] as String?,
      trackingUrl: json['trackingUrl'] as String?,
      status: json['status'] as String? ?? 'AWAITING_DISPATCH',
      originLabel: json['originLabel'] as String?,
      originPincode: json['originPincode'] as String?,
      destinationLabel: json['destinationLabel'] as String?,
      destinationPincode: json['destinationPincode'] as String?,
      packageCount: (json['packageCount'] as num?)?.toInt() ?? 1,
      deviceCount: (json['deviceCount'] as num?)?.toInt() ?? 1,
      selfDispatchCourierName: json['selfDispatchCourierName'] as String?,
      dispatchedAt: json['dispatchedAt'] as String?,
      expectedDeliveryAt: json['expectedDeliveryAt'] as String?,
      deliveredAt: json['deliveredAt'] as String?,
      actualDeliveryAt: json['actualDeliveryAt'] as String?,
      createdAt: json['createdAt'] as String?,
      orderPublicId: json['orderPublicId'] as String?,
      orderNumber: json['orderNumber'] as String?,
      checkpointPublicId: json['checkpointPublicId'] as String?,
      checkpointCode: json['checkpointCode'] as String?,
      checkpointName: json['checkpointName'] as String?,
      checkpointAddress: json['checkpointAddress'] as String?,
      checkpointCity: json['checkpointCity'] as String?,
      checkpointState: json['checkpointState'] as String?,
      checkpointPincode: json['checkpointPincode'] as String?,
      checkpointPhone: json['checkpointPhone'] as String?,
      checkpointOperatingHours: json['checkpointOperatingHours'] as String?,
      checkpointInstructions: json['checkpointInstructions'] as String?,
      courierName: json['courierName'] as String?,
      courierCode: json['courierCode'] as String?,
      itemCount: (json['itemCount'] as num?)?.toInt(),
      itemPublicIdsCsv: json['itemPublicIdsCsv'] as String?,
      trackingEvents: (json['trackingEvents'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ShipmentTrackingEventModel.fromJson)
          .toList(growable: false),
    );
  }
}

class ShipmentTimelineDetailModel {
  const ShipmentTimelineDetailModel({
    required this.publicId,
    required this.shipmentNumber,
    this.orderPublicId,
    this.orderNumber,
    required this.shipmentMode,
    this.awbNumber,
    this.trackingUrl,
    required this.status,
    this.originLabel,
    this.destinationLabel,
    this.packageCount = 1,
    this.deviceCount = 1,
    this.courierName,
    this.checkpointName,
    this.expectedDeliveryAt,
    this.actualDeliveryAt,
    this.lastTrackingSyncAt,
    this.trackingEvents = const [],
  });

  final String publicId;
  final String shipmentNumber;
  final String? orderPublicId;
  final String? orderNumber;
  final String shipmentMode;
  final String? awbNumber;
  final String? trackingUrl;
  final String status;
  final String? originLabel;
  final String? destinationLabel;
  final int packageCount;
  final int deviceCount;
  final String? courierName;
  final String? checkpointName;
  final String? expectedDeliveryAt;
  final String? actualDeliveryAt;
  final String? lastTrackingSyncAt;
  final List<ShipmentTrackingEventModel> trackingEvents;

  factory ShipmentTimelineDetailModel.fromJson(Map<String, dynamic> json) {
    return ShipmentTimelineDetailModel(
      publicId: json['publicId'] as String? ?? '',
      shipmentNumber: json['shipmentNumber'] as String? ?? '',
      orderPublicId: json['orderPublicId'] as String?,
      orderNumber: json['orderNumber'] as String?,
      shipmentMode: json['shipmentMode'] as String? ?? 'CHECKPOINT_DROP',
      awbNumber: json['awbNumber'] as String?,
      trackingUrl: json['trackingUrl'] as String?,
      status: json['status'] as String? ?? 'AWAITING_DISPATCH',
      originLabel: json['originLabel'] as String?,
      destinationLabel: json['destinationLabel'] as String?,
      packageCount: (json['packageCount'] as num?)?.toInt() ?? 1,
      deviceCount: (json['deviceCount'] as num?)?.toInt() ?? 1,
      courierName: json['courierName'] as String?,
      checkpointName: json['checkpointName'] as String?,
      expectedDeliveryAt: json['expectedDeliveryAt'] as String?,
      actualDeliveryAt: json['actualDeliveryAt'] as String?,
      lastTrackingSyncAt: json['lastTrackingSyncAt'] as String?,
      trackingEvents: (json['trackingEvents'] as List<dynamic>? ?? const [])
          .whereType<Map<String, dynamic>>()
          .map(ShipmentTrackingEventModel.fromJson)
          .toList(growable: false),
    );
  }
}
