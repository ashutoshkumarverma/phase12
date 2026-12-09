import 'package:flutter/material.dart';
import 'package:go_router/go_router.dart';
import '../../../core/constants/app_enums.dart';
import '../../../core/theme/app_colors.dart';
import '../../../core/widgets/app_button.dart';
import '../../../l10n/app_localizations.dart';

class SellerTypeSelectionScreen extends StatefulWidget {
  const SellerTypeSelectionScreen({
    super.key,
    this.isUpgradeMode = false,
  });

  final bool isUpgradeMode;

  @override
  State<SellerTypeSelectionScreen> createState() =>
      _SellerTypeSelectionScreenState();
}

class _SellerTypeSelectionScreenState extends State<SellerTypeSelectionScreen> {
  SellerCategory _selected = SellerCategory.individual;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final cards = [
      _CategoryOption(
        category: SellerCategory.individual,
        icon: Icons.person_outline_rounded,
        title: l10n.categoryIndividualTitle,
        description: l10n.categoryIndividualDesc,
        highlights: const [
          'Quick Aadhaar / PAN KYC',
          'Single or up to 4 phones per order',
          'Direct IMPS / UPI bank payout',
        ],
      ),
      _CategoryOption(
        category: SellerCategory.shop,
        icon: Icons.storefront_outlined,
        title: l10n.categoryShopTitle,
        description: l10n.categoryShopDesc,
        highlights: const [
          'Multi-device batch submissions',
          'Shop license or GSTIN business profile',
          'Dedicated checkpoint priority',
        ],
      ),
      _CategoryOption(
        category: SellerCategory.bulk,
        icon: Icons.inventory_2_outlined,
        title: l10n.categoryBulkTitle,
        description: l10n.categoryBulkDesc,
        highlights: const [
          'Up to 250 devices in one bulk order',
          'Mandatory GSTIN commercial settlement',
          'Custom commercial documentation',
        ],
      ),
    ];

    return Scaffold(
      appBar: AppBar(title: Text(l10n.sellerCategoryTitle)),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: ListView.separated(
                padding: const EdgeInsets.all(20),
                itemCount: cards.length,
                separatorBuilder: (_, __) => const SizedBox(height: 14),
                itemBuilder: (context, idx) {
                  final item = cards[idx];
                  final selected = item.category == _selected;
                  final primary = Theme.of(context).colorScheme.primary;
                  return InkWell(
                    borderRadius: BorderRadius.circular(14),
                    onTap: () => setState(() => _selected = item.category),
                    child: AnimatedContainer(
                      duration: const Duration(milliseconds: 180),
                      padding: const EdgeInsets.all(18),
                      decoration: BoxDecoration(
                        color: selected
                            ? primary.withValues(alpha: 0.05)
                            : Theme.of(context).cardTheme.color,
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: selected
                              ? primary
                              : Theme.of(context).colorScheme.outline,
                          width: selected ? 1.8 : 1,
                        ),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Container(
                                width: 44,
                                height: 44,
                                decoration: BoxDecoration(
                                  color: primary.withValues(alpha: 0.1),
                                  borderRadius: BorderRadius.circular(10),
                                ),
                                child: Icon(item.icon, color: primary),
                              ),
                              const SizedBox(width: 14),
                              Expanded(
                                child: Text(
                                  item.title,
                                  style: Theme.of(context).textTheme.titleLarge,
                                ),
                              ),
                              Icon(
                                selected
                                    ? Icons.check_circle_rounded
                                    : Icons.radio_button_unchecked_rounded,
                                color: selected
                                    ? primary
                                    : Theme.of(context).colorScheme.outline,
                              ),
                            ],
                          ),
                          const SizedBox(height: 12),
                          Text(
                            item.description,
                            style: Theme.of(context).textTheme.bodyMedium,
                          ),
                          const SizedBox(height: 12),
                          for (final h in item.highlights)
                            Padding(
                              padding: const EdgeInsets.only(bottom: 4),
                              child: Row(
                                children: [
                                  const Icon(
                                    Icons.check_rounded,
                                    size: 16,
                                    color: AppColors.success,
                                  ),
                                  const SizedBox(width: 8),
                                  Expanded(
                                    child: Text(
                                      h,
                                      style: Theme.of(context)
                                          .textTheme
                                          .bodySmall,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 8, 20, 20),
              child: AppButton(
                label: l10n.continueBtn,
                onPressed: () {
                  if (widget.isUpgradeMode) {
                    context.pop(_selected);
                  } else {
                    context.push('/register', extra: _selected);
                  }
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _CategoryOption {
  const _CategoryOption({
    required this.category,
    required this.icon,
    required this.title,
    required this.description,
    required this.highlights,
  });

  final SellerCategory category;
  final IconData icon;
  final String title;
  final String description;
  final List<String> highlights;
}
