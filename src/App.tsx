import { useState } from 'react';
import { ToastProvider } from './admin/components/ui.tsx';
import { AuthProvider, useAuth } from './admin/context/AuthContext.tsx';
import { AdminAuthScreen } from './admin/components/AdminAuthScreen.tsx';
import { AdminLayout, type AdminRouteId } from './admin/components/AdminLayout.tsx';
import { ApiExplorerView } from './admin/components/ApiExplorerView.tsx';
import { DashboardPage } from './admin/pages/DashboardPage.tsx';
import { SellersPage } from './admin/pages/SellersPage.tsx';
import { KycPage } from './admin/pages/KycPage.tsx';
import { OrdersPage } from './admin/pages/OrdersPage.tsx';
import { InspectionsPage } from './admin/pages/InspectionsPage.tsx';
import { DevicesInventoryPage } from './admin/pages/DevicesInventoryPage.tsx';
import { PricingPage } from './admin/pages/PricingPage.tsx';
import { LogisticsFinancePage } from './admin/pages/LogisticsFinancePage.tsx';
import { GovernancePage } from './admin/pages/GovernancePage.tsx';
import { GrowthAutomationPage } from './admin/pages/GrowthAutomationPage.tsx';

const ROUTE_LABELS: Record<AdminRouteId, string> = {
  dashboard: 'Dashboard',
  sellers: 'Sellers',
  kyc: 'KYC Verification',
  orders: 'Sell Orders',
  devices: 'Device Management',
  imei: 'IMEI Verification',
  inspections: 'Inspections',
  pricing: 'Price Management',
  checkpoints: 'Checkpoints',
  shipments: 'Shipments',
  purchases: 'Purchases',
  payments: 'Payments',
  documents: 'Document Management',
  inventory: 'Inventory',
  reports: 'Reports',
  analytics: 'Growth Analytics',
  loyalty: 'Loyalty & Referrals',
  bulk_sellers: 'Bulk Seller Hub',
  branches: 'Multi-Branch Ops',
  notifications: 'Notifications',
  support: 'Support',
  staff: 'Staff & Permissions',
  settings: 'Settings',
};

function AdminShell() {
  const { user } = useAuth();
  const [showApiExplorer, setShowApiExplorer] = useState(false);
  const [activeRoute, setActiveRoute] = useState<AdminRouteId>('dashboard');
  const [selectedSellerId, setSelectedSellerId] = useState<string | null>(null);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);

  if (showApiExplorer) {
    return <ApiExplorerView onBack={() => setShowApiExplorer(false)} />;
  }

  if (!user) {
    return <AdminAuthScreen onOpenApiExplorer={() => setShowApiExplorer(true)} />;
  }

  const handleNavigate = (route: AdminRouteId) => {
    setActiveRoute(route);
    if (route !== 'sellers') setSelectedSellerId(null);
    if (route !== 'orders') setSelectedOrderId(null);
  };

  const handleOpenSeller = (sellerPublicId: string) => {
    setSelectedSellerId(sellerPublicId);
    setActiveRoute('sellers');
  };

  const handleOpenOrder = (orderPublicId: string) => {
    setSelectedOrderId(orderPublicId);
    setActiveRoute('orders');
  };

  const breadcrumbs = ['ReCom Admin', ROUTE_LABELS[activeRoute]];

  return (
    <AdminLayout
      activeRoute={activeRoute}
      breadcrumbs={breadcrumbs}
      onNavigate={handleNavigate}
      onOpenSeller={handleOpenSeller}
      onOpenOrder={handleOpenOrder}
      onOpenApiDocs={() => setShowApiExplorer(true)}
    >
      {activeRoute === 'dashboard' && (
        <DashboardPage onNavigate={handleNavigate} onOpenOrder={handleOpenOrder} />
      )}
      {activeRoute === 'sellers' && (
        <SellersPage
          selectedSellerId={selectedSellerId}
          onClearSelectedSeller={() => setSelectedSellerId(null)}
          onOpenOrder={handleOpenOrder}
        />
      )}
      {activeRoute === 'kyc' && <KycPage onOpenSeller={handleOpenSeller} />}
      {activeRoute === 'orders' && (
        <OrdersPage
          selectedOrderId={selectedOrderId}
          onClearSelectedOrder={() => setSelectedOrderId(null)}
          onOpenSeller={handleOpenSeller}
        />
      )}
      {activeRoute === 'inspections' && <InspectionsPage onOpenOrder={handleOpenOrder} />}
      {(activeRoute === 'devices' || activeRoute === 'imei' || activeRoute === 'inventory') && (
        <DevicesInventoryPage mode={activeRoute} onOpenSeller={handleOpenSeller} />
      )}
      {activeRoute === 'pricing' && <PricingPage />}
      {(activeRoute === 'checkpoints' ||
        activeRoute === 'shipments' ||
        activeRoute === 'purchases' ||
        activeRoute === 'payments' ||
        activeRoute === 'documents') && (
        <LogisticsFinancePage
          section={activeRoute}
          onOpenOrder={handleOpenOrder}
          onOpenSeller={handleOpenSeller}
        />
      )}
      {(activeRoute === 'analytics' ||
        activeRoute === 'loyalty' ||
        activeRoute === 'bulk_sellers' ||
        activeRoute === 'branches') && (
        <GrowthAutomationPage
          section={activeRoute}
          onOpenOrder={handleOpenOrder}
          onOpenSeller={handleOpenSeller}
        />
      )}
      {(activeRoute === 'reports' ||
        activeRoute === 'notifications' ||
        activeRoute === 'support' ||
        activeRoute === 'staff' ||
        activeRoute === 'settings') && (
        <GovernancePage
          section={activeRoute}
          onOpenOrder={handleOpenOrder}
          onOpenSeller={handleOpenSeller}
          onNavigate={handleNavigate}
        />
      )}
    </AdminLayout>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <AdminShell />
      </AuthProvider>
    </ToastProvider>
  );
}
