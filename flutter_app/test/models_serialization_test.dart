import 'package:flutter_test/flutter_test.dart';
import 'package:recom_seller/features/dashboard/data/dashboard_models.dart';
import 'package:recom_seller/features/documents/data/document_models.dart';
import 'package:recom_seller/features/kyc/data/kyc_models.dart';
import 'package:recom_seller/features/payments/data/payment_models.dart';
import 'package:recom_seller/features/sell_orders/data/order_models.dart';
import 'package:recom_seller/features/seller_profile/data/seller_models.dart';

void main() {
  group('Model JSON deserialization', () {
    test('parses SellerDashboardModel safely', () {
      final model = SellerDashboardModel.fromJson({
        'seller': {
          'publicId': 'slr_1',
          'fullName': 'Aarav Patel',
          'sellerCategory': 'SHOP',
          'kycStatus': 'VERIFIED',
          'kycProgressStage': 'APPROVED',
          'kycStageLabel': 'Approved',
          'onboardingStatus': 'APPROVED',
          'mobileNumber': '9876543210',
        },
        'stats': {
          'totalPhonesSubmitted': 12,
          'ordersInProgress': 2,
          'completedPurchases': 4,
          'totalEarnedPaise': 14200000,
          'pendingPaymentsCount': 1,
          'pendingPaymentsTotalPaise': 3100000,
          'pendingOffersCount': 1,
          'pendingSignaturesCount': 1,
          'unreadNotificationsCount': 3,
          'openSupportTicketsCount': 0,
        },
        'recentOrders': [
          {
            'publicId': 'ord_1',
            'orderNumber': 'ORD-2026-0001',
            'orderType': 'MULTI_DEVICE',
            'fulfillmentMode': 'CHECKPOINT_DROP',
            'status': 'OFFER_SENT',
            'totalDeclaredDevices': 2,
            'expectedTotalPaise': 4500000,
            'finalApprovedTotalPaise': 0,
            'submittedAt': '2026-04-01T10:00:00Z',
          },
        ],
      });

      expect(model.seller.fullName, 'Aarav Patel');
      expect(model.seller.kycProgressStage, 'APPROVED');
      expect(model.stats.totalEarnedPaise, 14200000);
      expect(model.recentOrders, hasLength(1));
      expect(model.recentOrders.first.status, 'OFFER_SENT');
    });

    test('parses OrderDetailModel with nested items, offers, and checkpoint', () {
      final order = OrderDetailModel.fromJson({
        'publicId': 'ord_1',
        'orderNumber': 'ORD-2026-0001',
        'orderType': 'SINGLE',
        'fulfillmentMode': 'CHECKPOINT_DROP',
        'status': 'OFFER_SENT',
        'totalDeclaredDevices': 1,
        'expectedTotalPaise': 4000000,
        'finalApprovedTotalPaise': 0,
        'submittedAt': '2026-04-01T10:00:00Z',
        'assignedCheckpoint': {
          'publicId': 'cp_ahm',
          'code': 'AHM-HUB-01',
          'name': 'Ahmedabad Navrangpura QC Hub',
          'addressLine1': 'CG Road',
          'city': 'Ahmedabad',
          'state': 'Gujarat',
          'pincode': '380009',
          'phone': '07940001122',
        },
        'items': [
          {
            'itemPublicId': 'oit_1',
            'devicePublicId': 'dev_1',
            'brandName': 'Apple',
            'modelName': 'iPhone 14',
            'ramGb': 6,
            'storageGb': 128,
            'imei1': '353915101234565',
            'itemStatus': 'OFFER_SENT',
            'declaredConditionGrade': 'B_GOOD',
            'initialQuotePaise': 4000000,
            'currentOfferPaise': 3900000,
            'approvedPricePaise': 0,
          },
        ],
        'offers': [
          {
            'offerPublicId': 'ofr_1',
            'itemPublicId': 'oit_1',
            'offerRound': 1,
            'offerStage': 'INITIAL',
            'offeredAmountPaise': 3900000,
            'validUntil': '2026-04-04T10:00:00Z',
            'status': 'PENDING',
            'createdAt': '2026-04-01T12:00:00Z',
          },
        ],
        'inspections': const [],
        'shipments': const [],
        'timeline': const [],
      });

      expect(order.hasPendingOffers, isTrue);
      expect(order.assignedCheckpoint?.code, 'AHM-HUB-01');
      expect(order.items.first.title, 'Apple iPhone 14');
    });

    test('parses SellerDocumentModel, SellerPaymentModel, SellerKycDetailsModel, and UPI BankAccountModel', () {
      final doc = SellerDocumentModel.fromJson({
        'publicId': 'doc_1',
        'documentNumber': 'DOC-2026-001',
        'documentType': 'SELLER_AGREEMENT',
        'status': 'PENDING_SIGNATURE',
        'contentHash': 'abc123def456',
        'generatedAt': '2026-04-01T10:00:00Z',
        'templateTitle': 'Seller Purchase Agreement',
        'signatures': const [],
      });
      expect(doc.needsSellerSignature, isTrue);

      final pay = SellerPaymentModel.fromJson({
        'publicId': 'pay_1',
        'paymentReference': 'PAY-2026-01',
        'paymentMode': 'IMPS',
        'amountPaise': 3900000,
        'status': 'COMPLETED',
        'utrNumber': 'UTR123456789',
        'createdAt': '2026-04-02T10:00:00Z',
      });
      expect(pay.utrNumber, 'UTR123456789');

      final kyc = SellerKycDetailsModel.fromJson({
        'kycStatus': 'PENDING_REVIEW',
        'onboardingStatus': 'PENDING_REVIEW',
        'sellerCategory': 'SHOP',
        'gstApplicable': false,
        'kycProgressStage': 'UNDER_REVIEW',
        'progressTracker': {
          'currentStage': 'UNDER_REVIEW',
          'stageLabel': 'Under review',
          'missingRequirements': const [],
          'actionInstructions': 'Compliance team reviewing documents.',
          'manualFallbackEligible': false,
          'dobRequired': false,
          'declarationsAccepted': true,
          'steps': [
            {
              'key': 'UNDER_REVIEW',
              'label': 'Under Review',
              'completed': false,
              'active': true,
            },
          ],
        },
        'documents': const [],
        'history': const [],
      });
      expect(kyc.kycStatus, 'PENDING_REVIEW');
      expect(kyc.gstApplicable, isFalse);
      expect(kyc.progressTracker?.currentStage, 'UNDER_REVIEW');
      expect(kyc.progressTracker?.steps, hasLength(1));

      final upi = BankAccountModel.fromJson({
        'publicId': 'bnk_1',
        'payoutMethod': 'UPI',
        'accountHolderName': 'Aarav Patel',
        'accountNumberMasked': 'aa***@okicici',
        'upiIdMasked': 'aa***@okicici',
        'ifscCode': 'UPI',
        'bankName': 'UPI Settlement',
        'accountType': 'SAVINGS',
        'isPrimary': 1,
        'verificationStatus': 'PENDING',
      });
      expect(upi.isUpi, isTrue);
      expect(upi.isPrimary, isTrue);
      expect(upi.upiIdMasked, 'aa***@okicici');
    });
  });
}
