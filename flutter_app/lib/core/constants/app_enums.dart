enum SellerCategory {
  individual('INDIVIDUAL'),
  shop('SHOP'),
  bulk('BULK');

  const SellerCategory(this.apiValue);
  final String apiValue;

  static SellerCategory fromApi(String? value) {
    return SellerCategory.values.firstWhere(
      (e) => e.apiValue == value,
      orElse: () => SellerCategory.individual,
    );
  }

  String get displayName => switch (this) {
        SellerCategory.individual => 'Individual',
        SellerCategory.shop => 'Shop Owner',
        SellerCategory.bulk => 'Bulk Seller',
      };
}

enum ConditionGrade {
  aMint('A_MINT', 'Grade A - Mint', 'Like new, spotless screen & body'),
  bGood('B_GOOD', 'Grade B - Good', 'Light signs of use, 100% functional'),
  cFair('C_FAIR', 'Grade C - Fair', 'Visible wear/scratches, working'),
  dDamaged('D_DAMAGED', 'Grade D - Damaged', 'Cracked glass, dent, or fault');

  const ConditionGrade(this.apiValue, this.label, this.description);
  final String apiValue;
  final String label;
  final String description;
}

enum ScreenCondition {
  flawless('FLAWLESS', 'Flawless'),
  minorScratches('MINOR_SCRATCHES', 'Minor Scratches'),
  cracked('CRACKED', 'Cracked Glass'),
  deadDisplay('DEAD_DISPLAY', 'Dead / Discolored Display');

  const ScreenCondition(this.apiValue, this.label);
  final String apiValue;
  final String label;
}

enum BodyCondition {
  flawless('FLAWLESS', 'Flawless'),
  minorDents('MINOR_DENTS', 'Minor Scuffs / Dents'),
  heavyWear('HEAVY_WEAR', 'Heavy Wear'),
  bentBroken('BENT_BROKEN', 'Bent / Broken Frame');

  const BodyCondition(this.apiValue, this.label);
  final String apiValue;
  final String label;
}

enum FulfillmentMode {
  checkpointDrop('CHECKPOINT_DROP'),
  courierPickup('COURIER_PICKUP'),
  selfShip('SELF_SHIP');

  const FulfillmentMode(this.apiValue);
  final String apiValue;
}

enum SubmissionMode {
  single('SINGLE', 'Single Phone'),
  multiDevice('MULTI_DEVICE', 'Multiple Phones'),
  bulkExcel('BULK', 'Bulk Inventory (Excel)');

  const SubmissionMode(this.apiValue, this.label);
  final String apiValue;
  final String label;
}

enum DisplayCondition {
  original('ORIGINAL', 'Original'),
  replaced('REPLACED', 'Replaced'),
  scratched('SCRATCHED', 'Scratched'),
  broken('BROKEN', 'Broken'),
  notWorking('NOT_WORKING', 'Not Working');

  const DisplayCondition(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static DisplayCondition fromApi(String? v) =>
      DisplayCondition.values.firstWhere(
        (e) => e.apiValue == v,
        orElse: () => DisplayCondition.original,
      );
}

enum TouchCondition {
  working('WORKING', 'Working'),
  partiallyWorking('PARTIALLY_WORKING', 'Partially Working'),
  notWorking('NOT_WORKING', 'Not Working');

  const TouchCondition(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static TouchCondition fromApi(String? v) => TouchCondition.values.firstWhere(
        (e) => e.apiValue == v,
        orElse: () => TouchCondition.working,
      );
}

enum BatteryCondition {
  good('GOOD', 'Good'),
  average('AVERAGE', 'Average'),
  poor('POOR', 'Poor');

  const BatteryCondition(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static BatteryCondition fromApi(String? v) =>
      BatteryCondition.values.firstWhere(
        (e) => e.apiValue == v,
        orElse: () => BatteryCondition.good,
      );
}

enum BodyGrade {
  excellent('EXCELLENT', 'Excellent'),
  good('GOOD', 'Good'),
  average('AVERAGE', 'Average'),
  damaged('DAMAGED', 'Damaged');

  const BodyGrade(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static BodyGrade fromApi(String? v) => BodyGrade.values.firstWhere(
        (e) => e.apiValue == v,
        orElse: () => BodyGrade.good,
      );
}

enum BackGlassCondition {
  excellent('EXCELLENT', 'Excellent'),
  good('GOOD', 'Good'),
  scratched('SCRATCHED', 'Scratched'),
  cracked('CRACKED', 'Cracked'),
  notApplicable('NOT_APPLICABLE', 'Not Applicable (Metal/Plastic)');

  const BackGlassCondition(this.apiValue, this.label);
  final String apiValue;
  final String label;

  static BackGlassCondition fromApi(String? v) =>
      BackGlassCondition.values.firstWhere(
        (e) => e.apiValue == v,
        orElse: () => BackGlassCondition.good,
      );
}

