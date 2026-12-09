import 'dart:io';
import 'package:file_picker/file_picker.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:image_picker/image_picker.dart';
import '../../../core/constants/app_enums.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/theme/app_typography.dart';
import '../../../core/utils/currency_formatter.dart';
import '../../../core/utils/validators.dart';
import '../../../core/widgets/app_button.dart';
import '../../../core/widgets/app_card.dart';
import '../../../core/widgets/app_text_field.dart';
import '../../../core/widgets/error_retry_view.dart';
import '../../../core/widgets/snackbar_helper.dart';
import '../../../core/widgets/status_badge.dart';
import '../../../l10n/app_localizations.dart';
import '../../checkpoints/data/checkpoint_models.dart';
import '../../checkpoints/data/checkpoint_repository.dart';
import '../../dashboard/data/dashboard_repository.dart';
import '../../sell_orders/data/orders_repository.dart';
import '../../seller_profile/data/seller_models.dart';
import '../../seller_profile/presentation/seller_provider.dart';
import '../data/device_models.dart';
import '../data/device_repository.dart';

class _PendingPhoto {
  const _PendingPhoto({required this.imageType, required this.file});

  final String imageType;
  final File file;
}

class SellPhoneWizardScreen extends ConsumerStatefulWidget {
  const SellPhoneWizardScreen({super.key, this.editDevicePublicId});

  final String? editDevicePublicId;

  @override
  ConsumerState<SellPhoneWizardScreen> createState() =>
      _SellPhoneWizardScreenState();
}

class _SellPhoneWizardScreenState extends ConsumerState<SellPhoneWizardScreen> {
  int _step = 0; // 0..4
  SubmissionMode _submissionMode = SubmissionMode.single;

  // Edit mode (when admin requested additional information)
  SellerDeviceDetailModel? _editingDevice;
  bool _loadingEditDevice = false;

  // Step 1: Searchable Catalog & Extended Device Information
  final _catalogSearchCtrl = TextEditingController();
  List<CatalogSearchHit> _searchHits = const [];
  bool _searchingCatalog = false;
  BrandModel? _brand;
  DeviceModelEntry? _model;
  DeviceVariantModel? _variant;
  List<DeviceModelEntry> _models = const [];
  List<DeviceVariantModel> _variants = const [];
  bool _loadingModels = false;
  bool _loadingVariants = false;

  final _specsFormKey = GlobalKey<FormState>();
  final _serialCtrl = TextEditingController();
  String _networkCompatibility = '5G';
  final _purchaseDateCtrl = TextEditingController();
  final _origPriceCtrl = TextEditingController();
  File? _invoiceFile;
  String? _uploadedInvoiceFileId;
  bool _uploadingInvoice = false;

  // Step 2: IMEI Management & Assisted OCR
  final _imeiFormKey = GlobalKey<FormState>();
  final _imei1Ctrl = TextEditingController();
  final _imei2Ctrl = TextEditingController();
  bool _ownershipDeclared = false;
  bool _checkingImei = false;
  ImeiCheckResult? _imeiCheckResult;
  bool _extractingOcr = false;
  ImeiOcrResult? _ocrResult;
  bool _ocrConfirmedBySeller = false;

  // Step 3: Full Condition Checklist & Expected Price
  ConditionGrade _grade = ConditionGrade.bGood;
  DisplayCondition _displayCondition = DisplayCondition.original;
  TouchCondition _touchCondition = TouchCondition.working;
  BatteryCondition _batteryCondition = BatteryCondition.good;
  int _batteryPct = 88;
  BodyGrade _bodyGrade = BodyGrade.good;
  BackGlassCondition _backGlassCondition = BackGlassCondition.good;
  bool _powerOn = true;
  bool _icloudClear = true;
  bool _waterDamage = false;
  ComponentChecksModel _componentChecks = const ComponentChecksModel();
  final _repairHistoryCtrl = TextEditingController();
  final _additionalRemarksCtrl = TextEditingController();
  final _expectedPriceCtrl = TextEditingController();
  QuoteEstimateModel? _estimate;
  bool _estimating = false;

  // Step 4: Accessories & Photos
  bool _boxAvailable = false;
  bool _billAvailable = false;
  bool _chargerAvailable = false;
  final List<_PendingPhoto> _photos = [];
  final ImagePicker _picker = ImagePicker();
  double? _uploadProgress;
  String? _uploadingLabel;

  // Multi-device batch registered in this wizard session
  final List<RegisteredDeviceResult> _batchDevices = [];
  bool _registeringDevice = false;

  // Step 5: Fulfillment & Order Submit
  FulfillmentMode _fulfillmentMode = FulfillmentMode.checkpointDrop;
  CheckpointModel? _selectedCheckpoint;
  SellerAddressModel? _selectedAddress;
  final _notesCtrl = TextEditingController();
  bool _submittingOrder = false;

  @override
  void initState() {
    super.initState();
    if (widget.editDevicePublicId != null &&
        widget.editDevicePublicId!.isNotEmpty) {
      _loadEditDevice(widget.editDevicePublicId!);
    }
  }

  Future<void> _loadEditDevice(String devicePublicId) async {
    setState(() => _loadingEditDevice = true);
    try {
      final d = await ref
          .read(deviceRepositoryProvider)
          .getDeviceDetail(devicePublicId);
      if (!mounted) return;
      final cond = d.condition ?? const <String, dynamic>{};
      setState(() {
        _editingDevice = d;
        _brand = BrandModel(
          publicId: d.brandPublicId,
          name: d.brandName,
          slug: d.brandName.toLowerCase(),
        );
        _model = DeviceModelEntry(
          publicId: d.modelPublicId,
          modelName: d.modelName,
        );
        _variant = DeviceVariantModel(
          publicId: d.variantPublicId,
          ramGb: d.ramGb,
          storageGb: d.storageGb,
          color: d.color,
          baseProcurementPricePaise: 0,
        );
        _imei1Ctrl.text = d.imei1;
        _imei2Ctrl.text = d.imei2 ?? '';
        _serialCtrl.text = d.serialNumber ?? '';
        _networkCompatibility = d.networkCompatibility ?? '5G';
        _purchaseDateCtrl.text = d.purchaseDate ?? '';
        if (d.originalPurchasePricePaise != null) {
          _origPriceCtrl.text =
              (d.originalPurchasePricePaise! / 100).round().toString();
        }
        if (d.expectedPricePaise != null) {
          _expectedPriceCtrl.text =
              (d.expectedPricePaise! / 100).round().toString();
        }
        _uploadedInvoiceFileId = d.originalInvoiceFileId;
        _grade = ConditionGrade.values.firstWhere(
          (g) => g.apiValue == d.declaredConditionGrade,
          orElse: () => ConditionGrade.bGood,
        );
        _displayCondition =
            DisplayCondition.fromApi(cond['displayCondition'] as String?);
        _touchCondition =
            TouchCondition.fromApi(cond['touchCondition'] as String?);
        _batteryCondition =
            BatteryCondition.fromApi(cond['batteryCondition'] as String?);
        _batteryPct = (cond['batteryHealthPct'] as num?)?.toInt() ?? 85;
        _bodyGrade = BodyGrade.fromApi(cond['bodyGrade'] as String?);
        _backGlassCondition = BackGlassCondition.fromApi(
          cond['backGlassCondition'] as String?,
        );
        _powerOn = cond['powerOn'] != false;
        _icloudClear = cond['icloudFrpClear'] != false;
        _waterDamage = cond['waterDamage'] == true;
        _componentChecks = ComponentChecksModel.fromJson(
          cond['componentChecks'] as Map<String, dynamic>?,
        );
        _repairHistoryCtrl.text = cond['repairHistory'] as String? ?? '';
        _additionalRemarksCtrl.text =
            cond['additionalRemarks'] as String? ?? '';
        _boxAvailable = d.boxAvailable;
        _billAvailable = d.billAvailable;
        _chargerAvailable = d.chargerAvailable;
        _ownershipDeclared = true;
        _step = 2; // Open directly on checklist/photos for quick update
      });
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _loadingEditDevice = false);
    }
  }

  @override
  void dispose() {
    _catalogSearchCtrl.dispose();
    _serialCtrl.dispose();
    _purchaseDateCtrl.dispose();
    _origPriceCtrl.dispose();
    _imei1Ctrl.dispose();
    _imei2Ctrl.dispose();
    _repairHistoryCtrl.dispose();
    _additionalRemarksCtrl.dispose();
    _expectedPriceCtrl.dispose();
    _notesCtrl.dispose();
    super.dispose();
  }

  ScreenCondition _mappedScreenCondition() {
    return switch (_displayCondition) {
      DisplayCondition.original => ScreenCondition.flawless,
      DisplayCondition.replaced ||
      DisplayCondition.scratched =>
        ScreenCondition.minorScratches,
      DisplayCondition.broken => ScreenCondition.cracked,
      DisplayCondition.notWorking => ScreenCondition.deadDisplay,
    };
  }

  BodyCondition _mappedBodyCondition() {
    return switch (_bodyGrade) {
      BodyGrade.excellent => BodyCondition.flawless,
      BodyGrade.good => BodyCondition.minorDents,
      BodyGrade.average => BodyCondition.heavyWear,
      BodyGrade.damaged => BodyCondition.bentBroken,
    };
  }

  List<String> _derivedIssues() {
    final issues = <String>{};
    if (!_componentChecks.frontCamera || !_componentChecks.rearCamera) {
      issues.add('CAMERA');
    }
    if (!_componentChecks.network ||
        !_componentChecks.wifi ||
        !_componentChecks.bluetooth) {
      issues.add('NETWORK');
    }
    if (!_componentChecks.speaker || !_componentChecks.microphone) {
      issues.add('SPEAKER');
    }
    if (!_componentChecks.fingerprint || _componentChecks.faceId == false) {
      issues.add('BIOMETRIC');
    }
    if (!_componentChecks.chargingPort) issues.add('CHARGING_PORT');
    if (!_componentChecks.buttons) issues.add('BUTTONS');
    if (_waterDamage) issues.add('WATER_DAMAGE');
    if (_touchCondition != TouchCondition.working) issues.add('TOUCH_ISSUE');
    return issues.toList();
  }

  Future<void> _searchCatalog(String q) async {
    if (q.trim().length < 2) {
      setState(() => _searchHits = const []);
      return;
    }
    setState(() => _searchingCatalog = true);
    try {
      final hits = await ref.read(deviceRepositoryProvider).searchCatalog(q);
      if (mounted) setState(() => _searchHits = hits);
    } catch (_) {
      // Ignore transient typeahead errors
    } finally {
      if (mounted) setState(() => _searchingCatalog = false);
    }
  }

  Future<void> _selectSearchHit(CatalogSearchHit hit) async {
    final brand = hit.toBrand();
    final model = hit.toModel();
    final variant = hit.toVariant();
    setState(() {
      _brand = brand;
      _model = model;
      _variant = variant;
      _models = [model];
      _variants = [variant];
      _searchHits = const [];
      _catalogSearchCtrl.clear();
      _networkCompatibility = model.is5g ? '5G' : '4G LTE';
    });
    // Hydrate full model/variant lists in background
    try {
      final repo = ref.read(deviceRepositoryProvider);
      final models = await repo.listModels(brand.publicId);
      final variants = await repo.listVariants(model.publicId);
      if (mounted) {
        setState(() {
          _models = models;
          _variants = variants;
        });
      }
    } catch (_) {}
  }

  Future<void> _onBrandChanged(BrandModel brand) async {
    setState(() {
      _brand = brand;
      _model = null;
      _variant = null;
      _models = const [];
      _variants = const [];
      _loadingModels = true;
    });
    try {
      final list =
          await ref.read(deviceRepositoryProvider).listModels(brand.publicId);
      if (mounted) setState(() => _models = list);
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _loadingModels = false);
    }
  }

  Future<void> _onModelChanged(DeviceModelEntry model) async {
    setState(() {
      _model = model;
      _variant = null;
      _variants = const [];
      _loadingVariants = true;
      _networkCompatibility = model.is5g ? '5G' : '4G LTE';
    });
    try {
      final list =
          await ref.read(deviceRepositoryProvider).listVariants(model.publicId);
      if (mounted) setState(() => _variants = list);
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _loadingVariants = false);
    }
  }

  Future<void> _pickPurchaseDate() async {
    final now = DateTime.now();
    final picked = await showDatePicker(
      context: context,
      initialDate: DateTime(now.year - 1, now.month, now.day),
      firstDate: DateTime(2015),
      lastDate: now,
    );
    if (picked != null) {
      final y = picked.year.toString().padLeft(4, '0');
      final m = picked.month.toString().padLeft(2, '0');
      final d = picked.day.toString().padLeft(2, '0');
      _purchaseDateCtrl.text = '$y-$m-$d';
    }
  }

  Future<void> _pickInvoiceFile() async {
    final picked = await FilePicker.platform.pickFiles(
      type: FileType.custom,
      allowedExtensions: const ['pdf', 'jpg', 'jpeg', 'png'],
    );
    if (picked == null || picked.files.single.path == null) return;
    final file = File(picked.files.single.path!);
    setState(() {
      _invoiceFile = file;
      _uploadingInvoice = true;
    });
    try {
      final fileId =
          await ref.read(deviceRepositoryProvider).uploadInvoiceFile(
                file: file,
                onProgress: (p) {
                  if (mounted) setState(() => _uploadProgress = p);
                },
              );
      if (mounted) {
        setState(() {
          _uploadedInvoiceFileId = fileId;
          _uploadProgress = null;
        });
        AppFeedback.showSuccess(context, 'Original invoice uploaded.');
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) {
        setState(() {
          _uploadingInvoice = false;
          _uploadProgress = null;
        });
      }
    }
  }

  Future<void> _checkImeiAvailability() async {
    if (!(_imeiFormKey.currentState?.validate() ?? false)) return;
    setState(() => _checkingImei = true);
    try {
      final res =
          await ref.read(deviceRepositoryProvider).checkImeiAvailability(
                imei1: _imei1Ctrl.text.trim(),
                imei2: _imei2Ctrl.text.trim().isEmpty
                    ? null
                    : _imei2Ctrl.text.trim(),
              );
      if (mounted) {
        setState(() => _imeiCheckResult = res);
        if (res.duplicateDetected) {
          AppFeedback.showError(
            context,
            'This IMEI is already locked on an active procurement device.',
          );
        } else if (res.availableForSubmission) {
          AppFeedback.showSuccess(
            context,
            'IMEI format valid and available (not duplicated in active orders).',
          );
        }
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _checkingImei = false);
    }
  }

  Future<void> _pickImeiPhotoAndRunOcr({required bool runOcr}) async {
    final source = await _showSourceSheet();
    if (source == null) return;
    final picked = await _picker.pickImage(source: source, imageQuality: 90);
    if (picked == null) return;

    final file = File(picked.path);
    setState(() {
      // Replace or append IMEI category photo
      _photos.add(_PendingPhoto(imageType: 'IMEI', file: file));
    });

    if (!runOcr) return;

    setState(() => _extractingOcr = true);
    try {
      final res =
          await ref.read(deviceRepositoryProvider).extractImeiWithOcr(file);
      if (!mounted) return;
      setState(() {
        _ocrResult = res;
        _ocrConfirmedBySeller = false;
        if (res.imei1 != null && res.imei1!.isNotEmpty) {
          _imei1Ctrl.text = res.imei1!;
        }
        if (res.imei2 != null && res.imei2!.isNotEmpty) {
          _imei2Ctrl.text = res.imei2!;
        }
        if (res.serialNumber != null &&
            res.serialNumber!.isNotEmpty &&
            _serialCtrl.text.trim().isEmpty) {
          _serialCtrl.text = res.serialNumber!;
        }
      });
      if (res.imei1 == null && res.imei2 == null) {
        AppFeedback.showError(
          context,
          'No 15-digit IMEI detected in photo. Please enter IMEI manually.',
        );
      } else {
        AppFeedback.showSuccess(
          context,
          'OCR extracted IMEI (${res.confidence} confidence). Please verify and confirm below.',
        );
      }
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _extractingOcr = false);
    }
  }

  Future<ImageSource?> _showSourceSheet() {
    return showModalBottomSheet<ImageSource>(
      context: context,
      builder: (ctx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.camera_alt_outlined),
              title: const Text('Take Photo (Camera)'),
              onTap: () => Navigator.of(ctx).pop(ImageSource.camera),
            ),
            ListTile(
              leading: const Icon(Icons.photo_library_outlined),
              title: const Text('Choose from Gallery'),
              onTap: () => Navigator.of(ctx).pop(ImageSource.gallery),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _refreshEstimate() async {
    if (_variant == null) return;
    setState(() => _estimating = true);
    try {
      final est = await ref.read(deviceRepositoryProvider).estimateQuote(
            variantPublicId: _variant!.publicId,
            declaredConditionGrade: _grade.apiValue,
            screenCondition: _mappedScreenCondition().apiValue,
            bodyCondition: _mappedBodyCondition().apiValue,
            batteryHealthPct: _batteryPct,
            displayCondition: _displayCondition.apiValue,
            repairHistory: _repairHistoryCtrl.text.trim().isEmpty
                ? null
                : _repairHistoryCtrl.text.trim(),
            waterDamage: _waterDamage,
            functionalIssues: _derivedIssues(),
          );
      if (mounted) setState(() => _estimate = est);
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _estimating = false);
    }
  }

  Future<void> _pickPhoto(String imageType, {int? replaceIndex}) async {
    final source = await _showSourceSheet();
    if (source == null) return;

    final picked = await _picker.pickImage(source: source, imageQuality: 88);
    if (picked == null) return;

    setState(() {
      final item = _PendingPhoto(imageType: imageType, file: File(picked.path));
      if (replaceIndex != null &&
          replaceIndex >= 0 &&
          replaceIndex < _photos.length) {
        _photos[replaceIndex] = item;
      } else {
        _photos.add(item);
      }
    });
  }

  void _previewPendingPhoto(int index) {
    final p = _photos[index];
    showDialog<void>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(p.imageType.replaceAll('_', ' ')),
        content: ClipRRect(
          borderRadius: BorderRadius.circular(8),
          child: Image.file(p.file, fit: BoxFit.contain),
        ),
        actions: [
          TextButton(
            onPressed: () {
              Navigator.of(ctx).pop();
              _pickPhoto(p.imageType, replaceIndex: index);
            },
            child: const Text('Retake'),
          ),
          TextButton(
            onPressed: () {
              setState(() => _photos.removeAt(index));
              Navigator.of(ctx).pop();
            },
            child: Text(
              'Remove',
              style: TextStyle(color: AppColors.danger),
            ),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(),
            child: const Text('Close'),
          ),
        ],
      ),
    );
  }

  int? _parseInrToPaise(String raw) {
    final v = raw.trim().replaceAll(',', '');
    if (v.isEmpty) return null;
    final parsed = double.tryParse(v);
    if (parsed == null || parsed <= 0) return null;
    return (parsed * 100).round();
  }

  Future<void> _saveEditDevice() async {
    final editing = _editingDevice;
    if (editing == null) return;

    setState(() => _registeringDevice = true);
    try {
      final repo = ref.read(deviceRepositoryProvider);
      await repo.updateDevice(
        devicePublicId: editing.publicId,
        serialNumber: _serialCtrl.text.trim(),
        networkCompatibility: _networkCompatibility,
        purchaseDate: _purchaseDateCtrl.text.trim(),
        originalPurchasePricePaise: _parseInrToPaise(_origPriceCtrl.text),
        originalInvoiceFileId: _uploadedInvoiceFileId,
        expectedPricePaise: _parseInrToPaise(_expectedPriceCtrl.text),
        boxAvailable: _boxAvailable,
        billAvailable: _billAvailable,
        chargerAvailable: _chargerAvailable,
        declaredConditionGrade: _grade.apiValue,
        condition: {
          'screenCondition': _mappedScreenCondition().apiValue,
          'bodyCondition': _mappedBodyCondition().apiValue,
          'displayCondition': _displayCondition.apiValue,
          'touchCondition': _touchCondition.apiValue,
          'batteryCondition': _batteryCondition.apiValue,
          'batteryHealthPct': _batteryPct,
          'bodyGrade': _bodyGrade.apiValue,
          'backGlassCondition': _backGlassCondition.apiValue,
          'componentChecks': _componentChecks.toJson(),
          'waterDamage': _waterDamage,
          'repairHistory': _repairHistoryCtrl.text.trim(),
          'additionalRemarks': _additionalRemarksCtrl.text.trim(),
          'powerOn': _powerOn,
          'icloudFrpClear': _icloudClear,
          'functionalIssues': _derivedIssues(),
        },
      );

      for (var i = 0; i < _photos.length; i++) {
        final p = _photos[i];
        if (mounted) {
          setState(() {
            _uploadingLabel =
                'Uploading ${p.imageType.replaceAll('_', ' ')} (${i + 1}/${_photos.length})';
            _uploadProgress = 0;
          });
        }
        await repo.uploadCompressedDevicePhoto(
          file: p.file,
          imageType: p.imageType,
          devicePublicId: editing.publicId,
          onProgress: (prog) {
            if (mounted) setState(() => _uploadProgress = prog);
          },
        );
      }

      if (!mounted) return;
      AppFeedback.showSuccess(
        context,
        'Device details & photographs updated and re-submitted for review.',
      );
      context.pop(true);
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) {
        setState(() {
          _registeringDevice = false;
          _uploadProgress = null;
          _uploadingLabel = null;
        });
      }
    }
  }

  Future<bool> _registerCurrentDevice({required bool resetForAnother}) async {
    if (_brand == null || _model == null || _variant == null) {
      AppFeedback.showError(context, 'Please complete device model selection.');
      return false;
    }
    if (AppValidators.validateImei(_imei1Ctrl.text) != null ||
        !_ownershipDeclared) {
      AppFeedback.showError(
        context,
        'Valid 15-digit IMEI and lawful ownership declaration are required.',
      );
      return false;
    }
    if (_ocrResult != null && !_ocrConfirmedBySeller) {
      AppFeedback.showError(
        context,
        'Please confirm the OCR-extracted IMEI digits match your device.',
      );
      return false;
    }

    final reqConfig =
        ref.read(photoRequirementsProvider).valueOrNull ??
            PhotoRequirementsConfig.fallback;
    if (reqConfig.enforceOnSubmit) {
      final uploadedCats = _photos.map((p) => p.imageType).toSet();
      final missing = reqConfig.requiredCategories
          .where((c) => !uploadedCats.contains(c.code))
          .map((c) => c.label)
          .toList();
      if (missing.isNotEmpty) {
        AppFeedback.showError(
          context,
          'Missing required photos: ${missing.join(', ')}',
        );
        return false;
      }
    }

    setState(() => _registeringDevice = true);
    try {
      final repo = ref.read(deviceRepositoryProvider);
      final expectedPaise = _parseInrToPaise(_expectedPriceCtrl.text);
      final origPricePaise = _parseInrToPaise(_origPriceCtrl.text);

      final deviceId = await repo.registerDevice(
        brandPublicId: _brand!.publicId,
        modelPublicId: _model!.publicId,
        variantPublicId: _variant!.publicId,
        imei1: _imei1Ctrl.text.trim(),
        imei2: _imei2Ctrl.text.trim().isEmpty ? null : _imei2Ctrl.text.trim(),
        serialNumber:
            _serialCtrl.text.trim().isEmpty ? null : _serialCtrl.text.trim(),
        networkCompatibility: _networkCompatibility,
        purchaseDate: _purchaseDateCtrl.text.trim().isEmpty
            ? null
            : _purchaseDateCtrl.text.trim(),
        originalPurchasePricePaise: origPricePaise,
        originalInvoiceFileId: _uploadedInvoiceFileId,
        expectedPricePaise: expectedPaise,
        ocrExtractedImei1: _ocrResult?.imei1,
        ocrExtractedImei2: _ocrResult?.imei2,
        ocrExtractedSerialNumber: _ocrResult?.serialNumber,
        ocrExtractedModel: _ocrResult?.deviceModel,
        ocrConfidence: _ocrResult?.confidence,
        ocrProvider: _ocrResult?.provider,
        ocrConfirmedBySeller: _ocrConfirmedBySeller,
        submissionSource: _submissionMode == SubmissionMode.multiDevice
            ? 'MULTI_DEVICE'
            : 'SINGLE_SUBMISSION',
        declaredConditionGrade: _grade.apiValue,
        ownershipDeclaration: _ownershipDeclared,
        boxAvailable: _boxAvailable,
        billAvailable: _billAvailable,
        chargerAvailable: _chargerAvailable,
        screenCondition: _mappedScreenCondition().apiValue,
        bodyCondition: _mappedBodyCondition().apiValue,
        displayCondition: _displayCondition.apiValue,
        touchCondition: _touchCondition.apiValue,
        batteryCondition: _batteryCondition.apiValue,
        batteryHealthPct: _batteryPct,
        bodyGrade: _bodyGrade.apiValue,
        backGlassCondition: _backGlassCondition.apiValue,
        componentChecks: _componentChecks,
        waterDamage: _waterDamage,
        repairHistory: _repairHistoryCtrl.text.trim(),
        additionalRemarks: _additionalRemarksCtrl.text.trim(),
        powerOn: _powerOn,
        icloudFrpClear: _icloudClear,
        functionalIssues: _derivedIssues(),
      );

      for (var i = 0; i < _photos.length; i++) {
        final p = _photos[i];
        if (mounted) {
          setState(() {
            _uploadingLabel =
                'Uploading ${p.imageType.replaceAll('_', ' ')} (${i + 1}/${_photos.length})';
            _uploadProgress = 0;
          });
        }
        await repo.uploadCompressedDevicePhoto(
          file: p.file,
          imageType: p.imageType,
          devicePublicId: deviceId,
          ocrExtractedText:
              p.imageType == 'IMEI' ? _ocrResult?.rawText : null,
          onProgress: (prog) {
            if (mounted) setState(() => _uploadProgress = prog);
          },
        );
      }

      final quotePaise =
          _estimate?.estimatedPricePaise ?? _variant!.baseProcurementPricePaise;

      setState(() {
        _batchDevices.add(
          RegisteredDeviceResult(
            publicId: deviceId,
            imei1: _imei1Ctrl.text.trim(),
            imei2:
                _imei2Ctrl.text.trim().isEmpty ? null : _imei2Ctrl.text.trim(),
            declaredConditionGrade: _grade.label,
            estimatedBasePricePaise: _variant!.baseProcurementPricePaise,
            displayLabel:
                '${_brand!.name} ${_model!.modelName} (${_variant!.displayLabel})',
            estimatedQuotePaise: quotePaise,
            expectedPricePaise: expectedPaise,
            serialNumber: _serialCtrl.text.trim().isEmpty
                ? null
                : _serialCtrl.text.trim(),
            networkCompatibility: _networkCompatibility,
            purchaseDate: _purchaseDateCtrl.text.trim().isEmpty
                ? null
                : _purchaseDateCtrl.text.trim(),
          ),
        );
        if (resetForAnother) {
          _submissionMode = SubmissionMode.multiDevice;
          _imei1Ctrl.clear();
          _imei2Ctrl.clear();
          _serialCtrl.clear();
          _purchaseDateCtrl.clear();
          _origPriceCtrl.clear();
          _expectedPriceCtrl.clear();
          _repairHistoryCtrl.clear();
          _additionalRemarksCtrl.clear();
          _invoiceFile = null;
          _uploadedInvoiceFileId = null;
          _ocrResult = null;
          _ocrConfirmedBySeller = false;
          _imeiCheckResult = null;
          _ownershipDeclared = false;
          _photos.clear();
          _estimate = null;
          _step = 0;
        } else {
          _step = 4;
        }
      });

      if (mounted) {
        AppFeedback.showSuccess(
          context,
          resetForAnother
              ? 'Device added to order batch (${_batchDevices.length} ready)'
              : 'Device registered and ready for order submission',
        );
      }
      return true;
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
      return false;
    } finally {
      if (mounted) {
        setState(() {
          _registeringDevice = false;
          _uploadProgress = null;
          _uploadingLabel = null;
        });
      }
    }
  }

  Future<void> _submitOrder() async {
    if (_batchDevices.isEmpty) {
      AppFeedback.showError(context, 'Add at least one device before submitting.');
      return;
    }
    if (_fulfillmentMode == FulfillmentMode.courierPickup &&
        _selectedAddress == null) {
      AppFeedback.showError(
        context,
        'Please select or add a pickup address in your profile first.',
      );
      return;
    }

    setState(() => _submittingOrder = true);
    try {
      final result = await ref.read(deviceRepositoryProvider).createSellOrder(
            devicePublicIds: _batchDevices.map((d) => d.publicId).toList(),
            submissionType: _batchDevices.length > 1 ||
                    _submissionMode == SubmissionMode.multiDevice
                ? 'MULTI_DEVICE'
                : 'SINGLE',
            fulfillmentMode: _fulfillmentMode.apiValue,
            pickupAddressPublicId: _selectedAddress?.publicId,
            assignedCheckpointPublicId: _selectedCheckpoint?.publicId,
            sellerNotes: _notesCtrl.text.trim(),
          );
      ref.invalidate(sellerDashboardProvider);
      ref.invalidate(ordersListProvider);

      if (!mounted) return;
      final orderPublicId = result['publicId'] as String;
      final orderNumber = result['orderNumber'] as String;
      AppFeedback.showSuccess(context, 'Order $orderNumber submitted!');
      setState(() {
        _batchDevices.clear();
        _imei1Ctrl.clear();
        _imei2Ctrl.clear();
        _serialCtrl.clear();
        _expectedPriceCtrl.clear();
        _photos.clear();
        _notesCtrl.clear();
        _step = 0;
      });
      context.push('/orders/$orderPublicId');
    } catch (e) {
      if (mounted) AppFeedback.showError(context, e);
    } finally {
      if (mounted) setState(() => _submittingOrder = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final isEditMode = _editingDevice != null;
    final stepTitles = [
      l10n.sellStep1Title,
      l10n.sellStep2Title,
      l10n.sellStep3Title,
      l10n.sellStep4Title,
      l10n.sellStep5Title,
    ];

    return Scaffold(
      appBar: AppBar(
        title: Text(
          isEditMode ? 'Update Requested Info' : l10n.navSellPhone,
        ),
        actions: [
          if (!isEditMode)
            TextButton.icon(
              onPressed: () => context.push('/sell/bulk'),
              icon: const Icon(Icons.upload_file_rounded, size: 18),
              label: const Text('Bulk Excel'),
            ),
          if (!isEditMode && _batchDevices.isNotEmpty)
            TextButton.icon(
              onPressed: () => setState(() => _step = 4),
              icon: const Icon(Icons.shopping_bag_outlined, size: 18),
              label: Text('${_batchDevices.length}'),
            ),
        ],
      ),
      body: _loadingEditDevice
          ? const Center(child: CircularProgressIndicator())
          : Column(
              children: [
                if (!isEditMode)
                  Padding(
                    padding: const EdgeInsets.fromLTRB(16, 10, 16, 0),
                    child: SegmentedButton<SubmissionMode>(
                      segments: const [
                        ButtonSegment(
                          value: SubmissionMode.single,
                          label: Text('Single Phone'),
                          icon: Icon(Icons.smartphone_rounded, size: 16),
                        ),
                        ButtonSegment(
                          value: SubmissionMode.multiDevice,
                          label: Text('Multiple'),
                          icon: Icon(Icons.devices_other_rounded, size: 16),
                        ),
                        ButtonSegment(
                          value: SubmissionMode.bulkExcel,
                          label: Text('Bulk Excel'),
                          icon: Icon(Icons.table_chart_outlined, size: 16),
                        ),
                      ],
                      selected: {_submissionMode},
                      onSelectionChanged: (sel) {
                        final mode = sel.first;
                        if (mode == SubmissionMode.bulkExcel) {
                          context.push('/sell/bulk');
                          return;
                        }
                        setState(() => _submissionMode = mode);
                      },
                    ),
                  ),
                Container(
                  color: Theme.of(context).appBarTheme.backgroundColor,
                  padding: const EdgeInsets.fromLTRB(16, 10, 16, 12),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      if (isEditMode && _editingDevice!.reviewRemarks != null)
                        Container(
                          margin: const EdgeInsets.only(bottom: 10),
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: AppColors.warning.withValues(alpha: 0.1),
                            borderRadius: BorderRadius.circular(8),
                            border: Border.all(
                              color: AppColors.warning.withValues(alpha: 0.4),
                            ),
                          ),
                          child: Text(
                            'Admin Request: ${_editingDevice!.reviewRemarks!}',
                            style: Theme.of(context).textTheme.bodySmall,
                          ),
                        ),
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Text(
                            'Step ${_step + 1} of ${isEditMode ? 4 : 5} • ${stepTitles[_step]}',
                            style: Theme.of(context).textTheme.titleSmall,
                          ),
                          Text(
                            '${((_step + 1) * (isEditMode ? 25 : 20))}%',
                            style: AppTypography.tabular(
                              Theme.of(context).textTheme.labelSmall!,
                            ),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      ClipRRect(
                        borderRadius: BorderRadius.circular(4),
                        child: LinearProgressIndicator(
                          value: (_step + 1) / (isEditMode ? 4.0 : 5.0),
                          minHeight: 5,
                        ),
                      ),
                    ],
                  ),
                ),
                const Divider(height: 1),
                Expanded(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.all(16),
                    child: switch (_step) {
                      0 => _buildStep1Catalog(l10n),
                      1 => _buildStep2Imei(l10n),
                      2 => _buildStep3Condition(l10n),
                      3 => _buildStep4Photos(l10n),
                      _ => _buildStep5Review(l10n),
                    },
                  ),
                ),
              ],
            ),
    );
  }

  Widget _buildStep1Catalog(AppLocalizations l10n) {
    final brandsAsync = ref.watch(brandsProvider);

    return brandsAsync.when(
      loading: () => const Center(
        child: Padding(
          padding: EdgeInsets.all(40),
          child: CircularProgressIndicator(),
        ),
      ),
      error: (err, _) => ErrorRetryView(
        error: err,
        onRetry: () => ref.invalidate(brandsProvider),
      ),
      data: (brands) {
        return Form(
          key: _specsFormKey,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // Quick Searchable Catalog
              AppTextField(
                controller: _catalogSearchCtrl,
                label: 'Quick Search Brand or Model',
                hint: 'e.g. iPhone 15, Galaxy S24, OnePlus 12...',
                prefixIcon: const Icon(Icons.search_rounded),
                suffixIcon: _searchingCatalog
                    ? const Padding(
                        padding: EdgeInsets.all(12),
                        child: SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        ),
                      )
                    : null,
                onChanged: _searchCatalog,
              ),
              if (_searchHits.isNotEmpty) ...[
                const SizedBox(height: 8),
                AppCard(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    children: _searchHits
                        .take(6)
                        .map(
                          (hit) => ListTile(
                            dense: true,
                            title: Text('${hit.title} (${hit.variantLabel})'),
                            subtitle: Text(
                              'Up to ${CurrencyFormatter.formatPaise(hit.baseProcurementPricePaise)}',
                            ),
                            trailing: const Icon(Icons.north_west_rounded, size: 16),
                            onTap: () => _selectSearchHit(hit),
                          ),
                        )
                        .toList(),
                  ),
                ),
              ],
              const SizedBox(height: 16),

              Text(
                l10n.brandLabel,
                style: Theme.of(context).textTheme.titleMedium,
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 10,
                runSpacing: 10,
                children: brands.map((b) {
                  final selected = _brand?.publicId == b.publicId;
                  return ChoiceChip(
                    label: Text(b.name),
                    selected: selected,
                    onSelected: (_) => _onBrandChanged(b),
                  );
                }).toList(),
              ),
              if (_brand != null) ...[
                const SizedBox(height: 20),
                Text(
                  l10n.modelLabel,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 10),
                if (_loadingModels)
                  const LinearProgressIndicator()
                else
                  ..._models.map((m) {
                    final selected = _model?.publicId == m.publicId;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: AppCard(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 12,
                        ),
                        color: selected
                            ? Theme.of(context)
                                .colorScheme
                                .primary
                                .withValues(alpha: 0.06)
                            : null,
                        onTap: () => _onModelChanged(m),
                        child: Row(
                          children: [
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    m.modelName,
                                    style:
                                        Theme.of(context).textTheme.titleMedium,
                                  ),
                                  Text(
                                    '${m.modelCode ?? ''} ${m.releaseYear ?? ''} ${m.is5g ? '• 5G' : ''}',
                                    style:
                                        Theme.of(context).textTheme.bodySmall,
                                  ),
                                ],
                              ),
                            ),
                            Icon(
                              selected
                                  ? Icons.check_circle_rounded
                                  : Icons.chevron_right_rounded,
                              color: selected
                                  ? Theme.of(context).colorScheme.primary
                                  : null,
                            ),
                          ],
                        ),
                      ),
                    );
                  }),
              ],
              if (_model != null) ...[
                const SizedBox(height: 16),
                Text(
                  l10n.variantLabel,
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 10),
                if (_loadingVariants)
                  const LinearProgressIndicator()
                else
                  ..._variants.map((v) {
                    final selected = _variant?.publicId == v.publicId;
                    return Padding(
                      padding: const EdgeInsets.only(bottom: 8),
                      child: AppCard(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 14,
                          vertical: 12,
                        ),
                        color: selected
                            ? Theme.of(context)
                                .colorScheme
                                .primary
                                .withValues(alpha: 0.06)
                            : null,
                        onTap: () => setState(() => _variant = v),
                        child: Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Expanded(
                              child: Text(
                                v.displayLabel,
                                style: Theme.of(context).textTheme.titleMedium,
                              ),
                            ),
                            Text(
                              'Up to ${CurrencyFormatter.formatPaise(v.baseProcurementPricePaise)}',
                              style: AppTypography.tabular(
                                Theme.of(context)
                                    .textTheme
                                    .titleSmall!
                                    .copyWith(color: AppColors.success),
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  }),
              ],

              if (_variant != null) ...[
                const SizedBox(height: 18),
                AppCard(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        'Additional Device Details (Recommended)',
                        style: Theme.of(context).textTheme.titleMedium,
                      ),
                      const SizedBox(height: 12),
                      AppTextField(
                        controller: _serialCtrl,
                        label: 'Serial Number (Optional)',
                        hint: 'e.g. C02YN1ABCDEF',
                        textCapitalization: TextCapitalization.characters,
                        validator: AppValidators.validateSerialOptional,
                      ),
                      const SizedBox(height: 12),
                      DropdownButtonFormField<String>(
                        value: _networkCompatibility,
                        decoration: const InputDecoration(
                          labelText: 'Network Compatibility',
                        ),
                        items: const ['5G', '4G LTE', 'Dual 5G', 'Global Unlocked']
                            .map((n) =>
                                DropdownMenuItem(value: n, child: Text(n)))
                            .toList(),
                        onChanged: (v) {
                          if (v != null) {
                            setState(() => _networkCompatibility = v);
                          }
                        },
                      ),
                      const SizedBox(height: 12),
                      AppTextField(
                        controller: _purchaseDateCtrl,
                        label: 'Purchase Date (Optional)',
                        hint: 'YYYY-MM-DD',
                        readOnly: true,
                        validator: AppValidators.validatePurchaseDateOptional,
                        suffixIcon: IconButton(
                          icon: const Icon(Icons.calendar_today_outlined),
                          onPressed: _pickPurchaseDate,
                        ),
                      ),
                      const SizedBox(height: 12),
                      AppTextField(
                        controller: _origPriceCtrl,
                        label: 'Original Purchase Price INR (Optional)',
                        hint: 'e.g. 79900',
                        keyboardType: TextInputType.number,
                        inputFormatters: [
                          FilteringTextInputFormatter.digitsOnly,
                        ],
                        validator: AppValidators.validateOptionalPriceInr,
                      ),
                      const SizedBox(height: 12),
                      Row(
                        children: [
                          Expanded(
                            child: OutlinedButton.icon(
                              onPressed:
                                  _uploadingInvoice ? null : _pickInvoiceFile,
                              icon: const Icon(Icons.receipt_long_outlined),
                              label: Text(
                                _uploadedInvoiceFileId != null
                                    ? 'Invoice Attached ✓'
                                    : 'Upload Original Invoice (Optional)',
                              ),
                            ),
                          ),
                        ],
                      ),
                      if (_uploadingInvoice) ...[
                        const SizedBox(height: 8),
                        LinearProgressIndicator(value: _uploadProgress),
                      ] else if (_invoiceFile != null) ...[
                        const SizedBox(height: 4),
                        Text(
                          'File: ${_invoiceFile!.path.split(Platform.pathSeparator).last}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ],
                  ),
                ),
              ],

              const SizedBox(height: 22),
              AppButton(
                label: l10n.continueBtn,
                onPressed: _variant == null
                    ? null
                    : () {
                        if (!(_specsFormKey.currentState?.validate() ?? true)) {
                          return;
                        }
                        setState(() => _step = 1);
                      },
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _buildStep2Imei(AppLocalizations l10n) {
    final ocrAvailable = ref.watch(ocrConfiguredProvider).valueOrNull ?? false;

    return Form(
      key: _imeiFormKey,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Dial *#06# on the phone to view exact 15-digit IMEI numbers.',
                  style: Theme.of(context).textTheme.bodyMedium,
                ),
                const SizedBox(height: 12),
                AppTextField(
                  controller: _imei1Ctrl,
                  label: l10n.imei1Label,
                  hint: '15-digit IMEI',
                  keyboardType: TextInputType.number,
                  maxLength: 15,
                  prefixIcon: const Icon(Icons.qr_code_2_rounded),
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  onChanged: (_) => setState(() => _imeiCheckResult = null),
                  validator: (v) =>
                      AppValidators.validateImei(v, required: true),
                ),
                const SizedBox(height: 12),
                AppTextField(
                  controller: _imei2Ctrl,
                  label: l10n.imei2Label,
                  hint: 'Optional second SIM slot IMEI',
                  keyboardType: TextInputType.number,
                  maxLength: 15,
                  prefixIcon: const Icon(Icons.sim_card_outlined),
                  inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                  onChanged: (_) => setState(() => _imeiCheckResult = null),
                  validator: (v) =>
                      AppValidators.validateImei(v, required: false),
                ),
                const SizedBox(height: 12),
                Row(
                  children: [
                    Expanded(
                      child: AppButton(
                        label: 'Check IMEI & Duplicates',
                        variant: AppButtonVariant.secondary,
                        icon: Icons.fact_check_outlined,
                        isLoading: _checkingImei,
                        onPressed: _checkImeiAvailability,
                      ),
                    ),
                  ],
                ),
                if (_imeiCheckResult != null) ...[
                  const SizedBox(height: 10),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: (_imeiCheckResult!.duplicateDetected ||
                              !_imeiCheckResult!.availableForSubmission
                          ? AppColors.danger
                          : AppColors.success)
                          .withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          _imeiCheckResult!.duplicateDetected
                              ? 'Duplicate IMEI detected in active procurement!'
                              : _imeiCheckResult!.slotsIdentical
                                  ? 'IMEI 1 and IMEI 2 cannot be identical.'
                                  : _imeiCheckResult!.availableForSubmission
                                      ? 'IMEI syntax valid and available for submission.'
                                      : 'Invalid IMEI format.',
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        const SizedBox(height: 4),
                        Text(
                          _imeiCheckResult!.disclaimer,
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 14),

          // IMEI Photo Capture + Optional Assisted OCR
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'IMEI Label Photo & Optional OCR Assistance',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 6),
                Text(
                  'Capture or upload a clear photo of the *#06# screen or box IMEI sticker. Admin visually compares your photo before purchase approval.',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: [
                    OutlinedButton.icon(
                      onPressed: _extractingOcr
                          ? null
                          : () => _pickImeiPhotoAndRunOcr(runOcr: false),
                      icon: const Icon(Icons.add_a_photo_outlined, size: 17),
                      label: const Text('Upload IMEI Photo'),
                    ),
                    if (ocrAvailable)
                      ElevatedButton.icon(
                        onPressed: _extractingOcr
                            ? null
                            : () => _pickImeiPhotoAndRunOcr(runOcr: true),
                        icon: _extractingOcr
                            ? const SizedBox(
                                width: 15,
                                height: 15,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Icon(Icons.document_scanner_outlined,
                                size: 17),
                        label: const Text('Extract IMEI with OCR'),
                      )
                    else
                      Text(
                        'Assisted OCR is currently offline — please upload IMEI photo and enter digits manually.',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                  ],
                ),
                if (_ocrResult != null) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: AppColors.info.withValues(alpha: 0.08),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          'OCR Result (${_ocrResult!.confidence} confidence)',
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        if (_ocrResult!.imei1 != null)
                          Text('Extracted IMEI 1: ${_ocrResult!.imei1}'),
                        if (_ocrResult!.imei2 != null)
                          Text('Extracted IMEI 2: ${_ocrResult!.imei2}'),
                        if (_ocrResult!.serialNumber != null)
                          Text('Extracted Serial: ${_ocrResult!.serialNumber}'),
                        if (_ocrResult!.deviceModel != null)
                          Text('Detected Model: ${_ocrResult!.deviceModel}'),
                        const SizedBox(height: 6),
                        Text(
                          _ocrResult!.disclaimer.isNotEmpty
                              ? _ocrResult!.disclaimer
                              : 'OCR output is assisted extraction only and is NOT official verification.',
                          style: Theme.of(context)
                              .textTheme
                              .bodySmall
                              ?.copyWith(color: AppColors.warning),
                        ),
                        CheckboxListTile(
                          contentPadding: EdgeInsets.zero,
                          controlAffinity: ListTileControlAffinity.leading,
                          value: _ocrConfirmedBySeller,
                          onChanged: (v) => setState(
                            () => _ocrConfirmedBySeller = v ?? false,
                          ),
                          title: const Text(
                            'I confirm the OCR-extracted details match *#06# and Settings on my phone',
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
          const SizedBox(height: 12),

          // Mandatory Luhn non-authenticity notice
          Container(
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: AppColors.warning.withValues(alpha: 0.08),
              borderRadius: BorderRadius.circular(10),
              border: Border.all(
                color: AppColors.warning.withValues(alpha: 0.35),
              ),
            ),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Icon(Icons.info_outline_rounded,
                    size: 18, color: AppColors.warning),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    'IMEI format and Luhn validation confirms number syntax only — it does NOT certify that the device is genuine, clean, or legally owned.',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),

          AppCard(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            child: CheckboxListTile(
              value: _ownershipDeclared,
              onChanged: (v) => setState(() => _ownershipDeclared = v ?? false),
              title: Text(
                l10n.ownershipDeclText,
                style: Theme.of(context).textTheme.bodyMedium,
              ),
              controlAffinity: ListTileControlAffinity.leading,
              contentPadding: EdgeInsets.zero,
            ),
          ),
          const SizedBox(height: 22),
          Row(
            children: [
              Expanded(
                child: AppButton(
                  label: l10n.backBtn,
                  variant: AppButtonVariant.secondary,
                  onPressed: () => setState(() => _step = 0),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                flex: 2,
                child: AppButton(
                  label: l10n.continueBtn,
                  onPressed: () {
                    if (!(_imeiFormKey.currentState?.validate() ?? false)) {
                      return;
                    }
                    if (_imei2Ctrl.text.trim().isNotEmpty &&
                        _imei2Ctrl.text.trim() == _imei1Ctrl.text.trim()) {
                      AppFeedback.showError(
                        context,
                        'IMEI 1 and IMEI 2 cannot be identical.',
                      );
                      return;
                    }
                    if (_ocrResult != null && !_ocrConfirmedBySeller) {
                      AppFeedback.showError(
                        context,
                        'Please confirm the OCR-extracted IMEI digits before continuing.',
                      );
                      return;
                    }
                    if (!_ownershipDeclared) {
                      AppFeedback.showError(
                        context,
                        'Please confirm the lawful ownership declaration.',
                      );
                      return;
                    }
                    setState(() => _step = 2);
                    _refreshEstimate();
                  },
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Widget _buildStep3Condition(AppLocalizations l10n) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (_estimating)
          const Padding(
            padding: EdgeInsets.only(bottom: 12),
            child: LinearProgressIndicator(),
          )
        else if (_estimate != null)
          Padding(
            padding: const EdgeInsets.only(bottom: 14),
            child: AppCard(
              color: Theme.of(context)
                  .colorScheme
                  .primary
                  .withValues(alpha: 0.06),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              '${l10n.estimatedOfferLabel} (Indicative)',
                              style: Theme.of(context).textTheme.bodySmall,
                            ),
                            const SizedBox(height: 2),
                            Text(
                              _estimate!.deviceLabel,
                              style: Theme.of(context).textTheme.titleSmall,
                            ),
                          ],
                        ),
                      ),
                      Text(
                        CurrencyFormatter.formatPaise(
                          _estimate!.estimatedPricePaise,
                        ),
                        style: AppTypography.tabular(
                          Theme.of(context)
                              .textTheme
                              .headlineMedium!
                              .copyWith(color: AppColors.success),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Wrap(
                    spacing: 10,
                    runSpacing: 4,
                    children: [
                      Text(
                        'Base: ${CurrencyFormatter.formatPaise(_estimate!.basePricePaise)}',
                        style: Theme.of(context).textTheme.bodySmall,
                      ),
                      if (_estimate!.gradeDeductionPaise != 0)
                        Text(
                          'Grade: -${CurrencyFormatter.formatPaise(_estimate!.gradeDeductionPaise.abs())}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      if (_estimate!.displayDeductionPaise != 0)
                        Text(
                          'Display: -${CurrencyFormatter.formatPaise(_estimate!.displayDeductionPaise.abs())}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      if (_estimate!.batteryDeductionPaise != 0)
                        Text(
                          'Battery: -${CurrencyFormatter.formatPaise(_estimate!.batteryDeductionPaise.abs())}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      if (_estimate!.repairDeductionPaise != 0)
                        Text(
                          'Repair: -${CurrencyFormatter.formatPaise(_estimate!.repairDeductionPaise.abs())}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      if (_estimate!.marketAdjustmentPaise != 0)
                        Text(
                          'Market: ${_estimate!.marketAdjustmentPaise > 0 ? '+' : ''}${CurrencyFormatter.formatPaise(_estimate!.marketAdjustmentPaise)}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                      if (_estimate!.adminAdjustmentPaise != 0)
                        Text(
                          'Admin Adj: ${_estimate!.adminAdjustmentPaise > 0 ? '+' : ''}${CurrencyFormatter.formatPaise(_estimate!.adminAdjustmentPaise)}',
                          style: Theme.of(context).textTheme.bodySmall,
                        ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    _estimate!.disclaimer,
                    style: Theme.of(context)
                        .textTheme
                        .bodySmall
                        ?.copyWith(color: AppColors.warning),
                  ),
                ],
              ),
            ),
          ),

        // Seller Expected Price with explicit non-final disclaimer
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              AppTextField(
                controller: _expectedPriceCtrl,
                label: 'Your Expected Selling Price INR (Optional)',
                hint: 'e.g. 42000',
                keyboardType: TextInputType.number,
                inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                validator: AppValidators.validateOptionalPriceInr,
              ),
              const SizedBox(height: 8),
              Container(
                padding: const EdgeInsets.all(10),
                decoration: BoxDecoration(
                  color: AppColors.warning.withValues(alpha: 0.08),
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  'Important: Your expected selling price is indicative only and is NOT the final confirmed purchase price. Final pricing is determined after QC inspection and verification.',
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),

        Text(l10n.gradeLabel, style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 8),
        ...ConditionGrade.values.map((g) {
          final selected = g == _grade;
          return Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: AppCard(
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
              color: selected
                  ? Theme.of(context).colorScheme.primary.withValues(alpha: 0.06)
                  : null,
              onTap: () {
                setState(() => _grade = g);
                _refreshEstimate();
              },
              child: Row(
                children: [
                  Expanded(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(g.label,
                            style: Theme.of(context).textTheme.titleSmall),
                        Text(g.description,
                            style: Theme.of(context).textTheme.bodySmall),
                      ],
                    ),
                  ),
                  Radio<ConditionGrade>(
                    value: g,
                    groupValue: _grade,
                    onChanged: (val) {
                      if (val != null) {
                        setState(() => _grade = val);
                        _refreshEstimate();
                      }
                    },
                  ),
                ],
              ),
            ),
          );
        }),

        const SizedBox(height: 12),
        DropdownButtonFormField<DisplayCondition>(
          value: _displayCondition,
          decoration: const InputDecoration(labelText: 'Display Condition'),
          items: DisplayCondition.values
              .map((d) => DropdownMenuItem(value: d, child: Text(d.label)))
              .toList(),
          onChanged: (v) {
            if (v != null) {
              setState(() => _displayCondition = v);
              _refreshEstimate();
            }
          },
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<TouchCondition>(
          value: _touchCondition,
          decoration: const InputDecoration(labelText: 'Touchscreen Response'),
          items: TouchCondition.values
              .map((t) => DropdownMenuItem(value: t, child: Text(t.label)))
              .toList(),
          onChanged: (v) {
            if (v != null) {
              setState(() => _touchCondition = v);
              _refreshEstimate();
            }
          },
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<BatteryCondition>(
          value: _batteryCondition,
          decoration: const InputDecoration(labelText: 'Battery Condition'),
          items: BatteryCondition.values
              .map((b) => DropdownMenuItem(value: b, child: Text(b.label)))
              .toList(),
          onChanged: (v) {
            if (v != null) setState(() => _batteryCondition = v);
          },
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<BodyGrade>(
          value: _bodyGrade,
          decoration: const InputDecoration(labelText: 'Body / Frame Grade'),
          items: BodyGrade.values
              .map((b) => DropdownMenuItem(value: b, child: Text(b.label)))
              .toList(),
          onChanged: (v) {
            if (v != null) {
              setState(() => _bodyGrade = v);
              _refreshEstimate();
            }
          },
        ),
        const SizedBox(height: 12),
        DropdownButtonFormField<BackGlassCondition>(
          value: _backGlassCondition,
          decoration: const InputDecoration(labelText: 'Back Glass Condition'),
          items: BackGlassCondition.values
              .map((b) => DropdownMenuItem(value: b, child: Text(b.label)))
              .toList(),
          onChanged: (v) {
            if (v != null) setState(() => _backGlassCondition = v);
          },
        ),
        const SizedBox(height: 16),

        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('${l10n.batteryHealthLabel} (if available)',
                      style: Theme.of(context).textTheme.titleSmall),
                  Text('$_batteryPct%',
                      style: AppTypography.tabular(
                          Theme.of(context).textTheme.titleMedium!)),
                ],
              ),
              Slider(
                value: _batteryPct.toDouble(),
                min: 30,
                max: 100,
                divisions: 70,
                onChanged: (v) => setState(() => _batteryPct = v.round()),
                onChangeEnd: (_) => _refreshEstimate(),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.powerOnLabel),
                value: _powerOn,
                onChanged: (v) => setState(() => _powerOn = v),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.icloudClearLabel),
                value: _icloudClear,
                onChanged: (v) => setState(() => _icloudClear = v),
              ),
              SwitchListTile(
                contentPadding: EdgeInsets.zero,
                title: const Text('Any Water / Liquid Damage?'),
                value: _waterDamage,
                onChanged: (v) {
                  setState(() => _waterDamage = v);
                  _refreshEstimate();
                },
              ),
              const Divider(),
              const SizedBox(height: 6),
              Text(
                'Hardware & Component Checklist (Tap components that are WORKING):',
                style: Theme.of(context).textTheme.titleSmall,
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                runSpacing: 6,
                children: [
                  _componentChip('Front Camera', _componentChecks.frontCamera,
                      (v) => _componentChecks = _componentChecks.copyWith(frontCamera: v)),
                  _componentChip('Rear Camera', _componentChecks.rearCamera,
                      (v) => _componentChecks = _componentChecks.copyWith(rearCamera: v)),
                  _componentChip('Speaker', _componentChecks.speaker,
                      (v) => _componentChecks = _componentChecks.copyWith(speaker: v)),
                  _componentChip('Microphone', _componentChecks.microphone,
                      (v) => _componentChecks = _componentChecks.copyWith(microphone: v)),
                  _componentChip('Charging Port', _componentChecks.chargingPort,
                      (v) => _componentChecks = _componentChecks.copyWith(chargingPort: v)),
                  _componentChip('Cellular Network', _componentChecks.network,
                      (v) => _componentChecks = _componentChecks.copyWith(network: v)),
                  _componentChip('Wi-Fi', _componentChecks.wifi,
                      (v) => _componentChecks = _componentChecks.copyWith(wifi: v)),
                  _componentChip('Bluetooth', _componentChecks.bluetooth,
                      (v) => _componentChecks = _componentChecks.copyWith(bluetooth: v)),
                  _componentChip('Buttons', _componentChecks.buttons,
                      (v) => _componentChecks = _componentChecks.copyWith(buttons: v)),
                  _componentChip('Fingerprint', _componentChecks.fingerprint,
                      (v) => _componentChecks = _componentChecks.copyWith(fingerprint: v)),
                ],
              ),
              const SizedBox(height: 10),
              DropdownButtonFormField<bool?>(
                value: _componentChecks.faceId,
                decoration: const InputDecoration(
                  labelText: 'Face ID (where applicable)',
                ),
                items: const [
                  DropdownMenuItem(value: true, child: Text('Working')),
                  DropdownMenuItem(value: false, child: Text('Not Working')),
                  DropdownMenuItem(
                      value: null, child: Text('Not Applicable on Model')),
                ],
                onChanged: (val) {
                  setState(() {
                    _componentChecks = val == null
                        ? _componentChecks.copyWith(setFaceIdNull: true)
                        : _componentChecks.copyWith(faceId: val);
                  });
                  _refreshEstimate();
                },
              ),
              const SizedBox(height: 12),
              AppTextField(
                controller: _repairHistoryCtrl,
                label: 'Repair / Service History (Optional)',
                hint: 'e.g. Battery replaced at authorized center',
                maxLines: 2,
                suffixIcon: IconButton(
                  tooltip: 'Recalculate indicative quote',
                  icon: const Icon(Icons.refresh_rounded),
                  onPressed: _refreshEstimate,
                ),
              ),
              const SizedBox(height: 12),
              AppTextField(
                controller: _additionalRemarksCtrl,
                label: 'Additional Remarks (Optional)',
                hint: 'Any dents, screen burn-in, or accessories note',
                maxLines: 2,
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        Row(
          children: [
            Expanded(
              child: AppButton(
                label: l10n.backBtn,
                variant: AppButtonVariant.secondary,
                onPressed: () =>
                    setState(() => _step = _editingDevice != null ? 2 : 1),
              ),
            ),
            const SizedBox(width: 12),
            Expanded(
              flex: 2,
              child: AppButton(
                label: l10n.continueBtn,
                onPressed: () => setState(() => _step = 3),
              ),
            ),
          ],
        ),
      ],
    );
  }

  Widget _componentChip(
    String label,
    bool value,
    ComponentChecksModel Function(bool) updater,
  ) {
    return FilterChip(
      label: Text(label),
      selected: value,
      onSelected: (sel) {
        setState(() => _componentChecks = updater(sel));
        _refreshEstimate();
      },
    );
  }

  Widget _buildStep4Photos(AppLocalizations l10n) {
    final photoConfig =
        ref.watch(photoRequirementsProvider).valueOrNull ??
            PhotoRequirementsConfig.fallback;
    final isEditMode = _editingDevice != null;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Included Accessories',
                  style: Theme.of(context).textTheme.titleMedium),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.boxAvailLabel),
                value: _boxAvailable,
                onChanged: (v) => setState(() => _boxAvailable = v ?? false),
              ),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.billAvailLabel),
                value: _billAvailable,
                onChanged: (v) => setState(() => _billAvailable = v ?? false),
              ),
              CheckboxListTile(
                contentPadding: EdgeInsets.zero,
                title: Text(l10n.chargerAvailLabel),
                value: _chargerAvailable,
                onChanged: (v) =>
                    setState(() => _chargerAvailable = v ?? false),
              ),
            ],
          ),
        ),
        const SizedBox(height: 16),

        if (isEditMode && _editingDevice!.images.isNotEmpty) ...[
          AppCard(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  'Existing Uploaded Photos (${_editingDevice!.images.length})',
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                const SizedBox(height: 8),
                Wrap(
                  spacing: 8,
                  runSpacing: 8,
                  children: _editingDevice!.images
                      .map(
                        (img) => Chip(
                          label: Text(img.imageType.replaceAll('_', ' ')),
                          onDeleted: () async {
                            try {
                              await ref
                                  .read(deviceRepositoryProvider)
                                  .deleteDeviceImage(
                                    devicePublicId: _editingDevice!.publicId,
                                    imagePublicId: img.publicId,
                                  );
                              await _loadEditDevice(_editingDevice!.publicId);
                            } catch (e) {
                              if (mounted) AppFeedback.showError(context, e);
                            }
                          },
                        ),
                      )
                      .toList(),
                ),
              ],
            ),
          ),
          const SizedBox(height: 12),
        ],

        AppCard(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Expanded(
                    child: Text(
                      'Photographs (Configurable Categories)',
                      style: Theme.of(context).textTheme.titleMedium,
                    ),
                  ),
                  Text(
                    '${_photos.length} selected',
                    style: Theme.of(context).textTheme.labelSmall,
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                photoConfig.enforceOnSubmit
                    ? 'Required categories must have at least one photo before submission.'
                    : 'Tap any category to capture via camera or upload from gallery. Tap thumbnails to preview or retake.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: photoConfig.allCategories.map((cat) {
                  final count =
                      _photos.where((p) => p.imageType == cat.code).length;
                  return OutlinedButton.icon(
                    onPressed: () => _pickPhoto(cat.code),
                    style: OutlinedButton.styleFrom(
                      side: BorderSide(
                        color: count > 0
                            ? AppColors.success
                            : cat.required && photoConfig.enforceOnSubmit
                                ? AppColors.warning
                                : Theme.of(context).colorScheme.outline,
                      ),
                    ),
                    icon: Icon(
                      count > 0
                          ? Icons.check_circle_outline_rounded
                          : Icons.add_a_photo_outlined,
                      size: 16,
                      color: count > 0 ? AppColors.success : null,
                    ),
                    label: Text(
                      '${cat.label}${cat.required ? ' *' : ''}${count > 0 ? ' ($count)' : ''}',
                    ),
                  );
                }).toList(),
              ),
              if (_photos.isNotEmpty) ...[
                const SizedBox(height: 14),
                SizedBox(
                  height: 98,
                  child: ListView.separated(
                    scrollDirection: Axis.horizontal,
                    itemCount: _photos.length,
                    separatorBuilder: (_, __) => const SizedBox(width: 8),
                    itemBuilder: (_, idx) {
                      final p = _photos[idx];
                      return InkWell(
                        onTap: () => _previewPendingPhoto(idx),
                        child: Column(
                          children: [
                            Stack(
                              children: [
                                ClipRRect(
                                  borderRadius: BorderRadius.circular(8),
                                  child: Image.file(
                                    p.file,
                                    width: 78,
                                    height: 78,
                                    fit: BoxFit.cover,
                                  ),
                                ),
                                Positioned(
                                  top: 2,
                                  right: 2,
                                  child: InkWell(
                                    onTap: () =>
                                        setState(() => _photos.removeAt(idx)),
                                    child: const CircleAvatar(
                                      radius: 11,
                                      backgroundColor: Colors.black87,
                                      child: Icon(
                                        Icons.close_rounded,
                                        size: 13,
                                        color: Colors.white,
                                      ),
                                    ),
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 2),
                            SizedBox(
                              width: 78,
                              child: Text(
                                p.imageType.replaceAll('_', ' '),
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                textAlign: TextAlign.center,
                                style: const TextStyle(fontSize: 10),
                              ),
                            ),
                          ],
                        ),
                      );
                    },
                  ),
                ),
              ],
              if (_uploadProgress != null) ...[
                const SizedBox(height: 14),
                if (_uploadingLabel != null)
                  Text(
                    _uploadingLabel!,
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                const SizedBox(height: 6),
                LinearProgressIndicator(value: _uploadProgress),
              ],
            ],
          ),
        ),
        const SizedBox(height: 20),

        if (isEditMode) ...[
          AppButton(
            label: 'Save Updated Info & Photos',
            isLoading: _registeringDevice,
            onPressed: _saveEditDevice,
          ),
        ] else ...[
          AppButton(
            label: 'Save Device & Proceed to Order',
            isLoading: _registeringDevice,
            onPressed: () => _registerCurrentDevice(resetForAnother: false),
          ),
          const SizedBox(height: 10),
          AppButton(
            label: l10n.addToBatchBtn,
            variant: AppButtonVariant.secondary,
            isLoading: _registeringDevice,
            onPressed: () => _registerCurrentDevice(resetForAnother: true),
          ),
        ],
      ],
    );
  }

  Widget _buildStep5Review(AppLocalizations l10n) {
    final checkpointsAsync = ref.watch(checkpointsProvider(null));
    final profileAsync = ref.watch(sellerProfileProvider);
    final totalPaise = _batchDevices.fold<int>(
      0,
      (sum, d) => sum + d.estimatedQuotePaise,
    );
    final sellerExpectedSum = _batchDevices.fold<int>(
      0,
      (sum, d) => sum + (d.expectedPricePaise ?? d.estimatedQuotePaise),
    );
    final hasAnySellerExpected =
        _batchDevices.any((d) => d.expectedPricePaise != null);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          '${l10n.batchDevicesTitle} (${_batchDevices.length})',
          style: Theme.of(context).textTheme.titleMedium,
        ),
        const SizedBox(height: 10),
        ..._batchDevices.asMap().entries.map(
          (entry) {
            final idx = entry.key;
            final d = entry.value;
            return Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: AppCard(
                padding: const EdgeInsets.all(14),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(d.displayLabel,
                                  style: Theme.of(context).textTheme.titleSmall),
                              Text(
                                'IMEI: ${d.imei1} • ${d.declaredConditionGrade}',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                              if (d.serialNumber != null ||
                                  d.networkCompatibility != null)
                                Text(
                                  '${d.networkCompatibility ?? '5G'}${d.serialNumber != null ? ' • SN: ${d.serialNumber}' : ''}',
                                  style: Theme.of(context).textTheme.bodySmall,
                                ),
                            ],
                          ),
                        ),
                        Column(
                          crossAxisAlignment: CrossAxisAlignment.end,
                          children: [
                            Text(
                              CurrencyFormatter.formatPaise(
                                  d.estimatedQuotePaise),
                              style: AppTypography.tabular(
                                Theme.of(context).textTheme.titleMedium!,
                              ),
                            ),
                            if (d.expectedPricePaise != null)
                              Text(
                                'Expected: ${CurrencyFormatter.formatPaise(d.expectedPricePaise!)}',
                                style: Theme.of(context).textTheme.bodySmall,
                              ),
                          ],
                        ),
                        IconButton(
                          tooltip: 'Remove from order batch',
                          icon: const Icon(Icons.delete_outline_rounded, size: 19),
                          onPressed: () {
                            setState(() => _batchDevices.removeAt(idx));
                          },
                        ),
                      ],
                    ),
                  ],
                ),
              ),
            );
          },
        ),
        Row(
          children: [
            TextButton.icon(
              onPressed: () => setState(() {
                _submissionMode = SubmissionMode.multiDevice;
                _step = 0;
              }),
              icon: const Icon(Icons.add_circle_outline_rounded),
              label: const Text('Add Another Phone to Order'),
            ),
          ],
        ),
        const SizedBox(height: 12),

        Text(l10n.fulfillmentModeLabel,
            style: Theme.of(context).textTheme.titleMedium),
        const SizedBox(height: 8),
        DropdownButtonFormField<FulfillmentMode>(
          value: _fulfillmentMode,
          items: [
            DropdownMenuItem(
              value: FulfillmentMode.checkpointDrop,
              child: Text(l10n.modeCheckpointDrop),
            ),
            DropdownMenuItem(
              value: FulfillmentMode.courierPickup,
              child: Text(l10n.modeCourierPickup),
            ),
            DropdownMenuItem(
              value: FulfillmentMode.selfShip,
              child: Text(l10n.modeSelfShip),
            ),
          ],
          onChanged: (v) {
            if (v != null) setState(() => _fulfillmentMode = v);
          },
        ),
        const SizedBox(height: 14),

        checkpointsAsync.when(
          loading: () => const LinearProgressIndicator(),
          error: (e, _) => Text('Unable to load checkpoints: $e'),
          data: (cps) => DropdownButtonFormField<CheckpointModel>(
            value: _selectedCheckpoint,
            decoration: InputDecoration(labelText: l10n.selectCheckpointLabel),
            items: cps
                .map((c) => DropdownMenuItem(
                      value: c,
                      child: Text('${c.name} (${c.city})'),
                    ))
                .toList(),
            onChanged: (v) => setState(() => _selectedCheckpoint = v),
          ),
        ),

        if (_fulfillmentMode == FulfillmentMode.courierPickup) ...[
          const SizedBox(height: 14),
          profileAsync.when(
            loading: () => const LinearProgressIndicator(),
            error: (e, _) => Text('Unable to load addresses: $e'),
            data: (p) {
              if (p.addresses.isEmpty) {
                return AppCard(
                  child: Row(
                    children: [
                      const Expanded(
                        child: Text('No pickup address saved in profile.'),
                      ),
                      TextButton(
                        onPressed: () => context.push('/profile/addresses'),
                        child: const Text('Add Address'),
                      ),
                    ],
                  ),
                );
              }
              return DropdownButtonFormField<SellerAddressModel>(
                value: _selectedAddress,
                decoration: InputDecoration(labelText: l10n.selectAddressLabel),
                items: p.addresses
                    .map((a) => DropdownMenuItem(
                          value: a,
                          child: Text(
                            a.singleLine,
                            overflow: TextOverflow.ellipsis,
                          ),
                        ))
                    .toList(),
                onChanged: (v) => setState(() => _selectedAddress = v),
              );
            },
          ),
        ],

        const SizedBox(height: 14),
        AppTextField(
          controller: _notesCtrl,
          label: 'Seller Remarks (Optional)',
          maxLines: 2,
        ),
        const SizedBox(height: 16),
        AppCard(
          color: Theme.of(context).colorScheme.primary.withValues(alpha: 0.06),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  Text('Estimated System Value',
                      style: Theme.of(context).textTheme.titleMedium),
                  Text(
                    CurrencyFormatter.formatPaise(totalPaise),
                    style: AppTypography.tabular(
                      Theme.of(context).textTheme.headlineMedium!,
                    ),
                  ),
                ],
              ),
              if (hasAnySellerExpected) ...[
                const SizedBox(height: 6),
                Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    Text('Your Indicative Expected Total',
                        style: Theme.of(context).textTheme.bodyMedium),
                    Text(
                      CurrencyFormatter.formatPaise(sellerExpectedSum),
                      style: AppTypography.tabular(
                        Theme.of(context).textTheme.titleMedium!,
                      ),
                    ),
                  ],
                ),
              ],
              const SizedBox(height: 6),
              Text(
                'Indicative only — not the final confirmed purchase price.',
                style: Theme.of(context).textTheme.bodySmall,
              ),
            ],
          ),
        ),
        const SizedBox(height: 20),
        AppButton(
          label: l10n.submitOrderBtn,
          isLoading: _submittingOrder,
          onPressed: _submitOrder,
        ),
      ],
    );
  }
}
