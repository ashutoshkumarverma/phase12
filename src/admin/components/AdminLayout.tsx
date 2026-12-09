import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BadgeIndianRupee,
  Bell,
  Boxes,
  Building2,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  LogOut,
  MapPin,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Receipt,
  Search,
  Settings,
  Shield,
  Smartphone,
  Tag,
  TrendingUp,
  Truck,
  UserCheck,
  Users,
  BarChart3,
  ScanBarcode,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest, formatInrFromPaise } from '../lib/api.ts';
import { StatusBadge } from './ui.tsx';

export type AdminRouteId =
  | 'dashboard'
  | 'sellers'
  | 'kyc'
  | 'orders'
  | 'devices'
  | 'imei'
  | 'inspections'
  | 'pricing'
  | 'checkpoints'
  | 'shipments'
  | 'purchases'
  | 'payments'
  | 'documents'
  | 'inventory'
  | 'reports'
  | 'analytics'
  | 'loyalty'
  | 'bulk_sellers'
  | 'branches'
  | 'notifications'
  | 'support'
  | 'staff'
  | 'settings';

interface NavGroup {
  id: string;
  label: string;
  items: Array<{
    id: AdminRouteId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    permission?: string;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: 'overview',
    label: 'Overview',
    items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { id: 'reports', label: 'Reports', icon: BarChart3, permission: 'reports:read' },
    ],
  },
  {
    id: 'sellers_kyc',
    label: 'Seller Operations',
    items: [
      { id: 'sellers', label: 'Sellers', icon: Users, permission: 'sellers:read' },
      { id: 'kyc', label: 'KYC Verification', icon: UserCheck, permission: 'kyc:read' },
    ],
  },
  {
    id: 'procurement',
    label: 'Procurement & QC',
    items: [
      { id: 'orders', label: 'Sell Orders', icon: ClipboardCheck, permission: 'orders:read' },
      { id: 'devices', label: 'Device Management', icon: Smartphone, permission: 'devices:read' },
      { id: 'imei', label: 'IMEI Verification', icon: ScanBarcode, permission: 'devices:read' },
      { id: 'inspections', label: 'Inspections', icon: CheckSquare, permission: 'inspections:read' },
      { id: 'pricing', label: 'Price Management', icon: Tag, permission: 'pricing:read' },
    ],
  },
  {
    id: 'logistics_finance',
    label: 'Logistics & Finance',
    items: [
      { id: 'checkpoints', label: 'Checkpoints', icon: MapPin, permission: 'checkpoints:read' },
      { id: 'shipments', label: 'Shipments', icon: Truck, permission: 'shipments:read' },
      { id: 'purchases', label: 'Purchases', icon: Receipt, permission: 'purchases:read' },
      { id: 'payments', label: 'Payments', icon: BadgeIndianRupee, permission: 'payments:read' },
      { id: 'documents', label: 'Document Management', icon: FileText, permission: 'documents:read' },
      { id: 'inventory', label: 'Inventory', icon: Boxes, permission: 'inventory:read' },
    ],
  },
  {
    id: 'growth_branch',
    label: 'Growth & Multi-Branch',
    items: [
      { id: 'analytics', label: 'Growth Analytics', icon: TrendingUp, permission: 'reports:read' },
      { id: 'loyalty', label: 'Loyalty & Referrals', icon: Award, permission: 'loyalty:read' },
      { id: 'bulk_sellers', label: 'Bulk Seller Hub', icon: Layers, permission: 'orders:read' },
      { id: 'branches', label: 'Multi-Branch Ops', icon: Building2, permission: 'branches:read' },
    ],
  },
  {
    id: 'system',
    label: 'Communication & Admin',
    items: [
      { id: 'notifications', label: 'Notifications', icon: Bell },
      { id: 'support', label: 'Support', icon: LifeBuoy, permission: 'support:read' },
      { id: 'staff', label: 'Staff & Permissions', icon: Shield, permission: 'admin:roles' },
      { id: 'settings', label: 'Settings', icon: Settings, permission: 'admin:settings' },
    ],
  },
];

interface GlobalSearchResult {
  sellers: Array<{ publicId: string; fullName: string; sellerCategory: string; mobileNumber: string }>;
  orders: Array<{ publicId: string; orderNumber: string; status: string; sellerName: string }>;
  imeis: Array<{ devicePublicId: string; imei1: string; brandName: string; modelName: string; status: string }>;
  payments: Array<{ publicId: string; paymentReference: string; amountPaise: number; status: string; utrNumber?: string }>;
}

export function AdminLayout({
  activeRoute,
  breadcrumbs,
  onNavigate,
  onOpenSeller,
  onOpenOrder,
  onOpenApiDocs,
  children,
}: {
  activeRoute: AdminRouteId;
  breadcrumbs: string[];
  onNavigate: (route: AdminRouteId) => void;
  onOpenSeller: (sellerPublicId: string) => void;
  onOpenOrder: (orderPublicId: string) => void;
  onOpenApiDocs: () => void;
  children: React.ReactNode;
}) {
  const { user, logout, hasPermission } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    overview: true,
    sellers_kyc: true,
    procurement: true,
    logistics_finance: true,
    growth_branch: true,
    system: true,
  });

  const [globalQuery, setGlobalQuery] = useState('');
  const [searchResults, setSearchResults] = useState<GlobalSearchResult | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);

  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<
    Array<{ publicId: string; title: string; body: string; isRead: number; createdAt: string }>
  >([]);

  const [quickOpen, setQuickOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const visibleGroups = useMemo(() => {
    return NAV_GROUPS.map((g) => ({
      ...g,
      items: g.items.filter((i) => hasPermission(i.permission)),
    })).filter((g) => g.items.length > 0);
  }, [hasPermission]);

  useEffect(() => {
    const q = globalQuery.trim();
    if (q.length < 2) {
      setSearchResults(null);
      return;
    }
    const timer = setTimeout(() => {
      apiRequest<GlobalSearchResult>(`/api/v1/admin/ops/search?q=${encodeURIComponent(q)}`)
        .then((res) => {
          setSearchResults(res.data);
          setSearchOpen(true);
        })
        .catch(() => {});
    }, 220);
    return () => clearTimeout(timer);
  }, [globalQuery]);

  const loadNotifications = () => {
    apiRequest<Array<{ publicId: string; title: string; body: string; isRead: number; createdAt: string }>>(
      '/api/v1/notifications?page=1&limit=8'
    )
      .then((res) => setNotifications(res.data))
      .catch(() => {});
  };

  useEffect(() => {
    loadNotifications();
  }, [activeRoute]);

  const unreadCount = notifications.filter((n) => n.isRead === 0).length;

  const sidebarContent = (
    <div className="flex h-full flex-col border-r border-slate-200 bg-white">
      <div className="flex h-14 items-center justify-between border-b border-slate-200 px-4">
        {!collapsed && (
          <span className="text-sm font-bold tracking-tight text-slate-900 whitespace-nowrap">
            ReCom Admin
          </span>
        )}
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="hidden rounded p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 lg:inline-flex cursor-pointer"
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
        </button>
        <button
          type="button"
          onClick={() => setMobileOpen(false)}
          className="rounded p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden"
          aria-label="Close navigation menu"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 space-y-4 overflow-y-auto px-2.5 py-4">
        {visibleGroups.map((group) => {
          const isGroupOpen = openGroups[group.id] !== false;
          return (
            <div key={group.id}>
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => setOpenGroups((prev) => ({ ...prev, [group.id]: !isGroupOpen }))}
                  className="mb-1 flex w-full items-center justify-between px-2 py-1 text-[11px] font-semibold tracking-wide text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <span>{group.label}</span>
                  {isGroupOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                </button>
              )}
              {(collapsed || isGroupOpen) && (
                <div className="space-y-0.5">
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    const active = activeRoute === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          onNavigate(item.id);
                          setMobileOpen(false);
                        }}
                        title={collapsed ? item.label : undefined}
                        className={`flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-sm font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-blue-50 text-blue-700'
                            : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                        } ${collapsed ? 'justify-center' : ''}`}
                      >
                        <Icon className="h-4 w-4 shrink-0" />
                        {!collapsed && <span className="truncate">{item.label}</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {!collapsed && (
        <div className="border-t border-slate-200 p-3">
          <button
            type="button"
            onClick={onOpenApiDocs}
            className="w-full rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-left text-xs font-medium text-slate-600 hover:bg-slate-100 cursor-pointer"
          >
            OpenAPI Docs & Schema
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900">
      {/* Desktop Sidebar */}
      <aside className={`hidden shrink-0 transition-all lg:block ${collapsed ? 'w-[68px]' : 'w-[248px]'}`}>
        <div className="sticky top-0 h-screen">{sidebarContent}</div>
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileOpen(false)} />
          <div className="relative z-10 w-64">{sidebarContent}</div>
        </div>
      )}

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Topbar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white px-4 lg:px-6 no-print">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>

            <nav aria-label="Breadcrumb" className="hidden items-center gap-1.5 text-xs text-slate-500 sm:flex">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={`${crumb}-${idx}`}>
                  {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-slate-300" />}
                  <span className={idx === breadcrumbs.length - 1 ? 'font-semibold text-slate-900' : ''}>
                    {crumb}
                  </span>
                </React.Fragment>
              ))}
            </nav>
          </div>

          {/* Global Search */}
          <div className="relative max-w-md flex-1">
            <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
            <input
              type="search"
              value={globalQuery}
              onFocus={() => searchResults && setSearchOpen(true)}
              onChange={(e) => setGlobalQuery(e.target.value)}
              placeholder="Global search: Seller ID, Order No, IMEI, Payment Ref..."
              className="w-full rounded-md border border-slate-200 bg-slate-50 py-1.5 pr-3 pl-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none"
            />
            {searchOpen && searchResults && (
              <div className="absolute top-10 right-0 left-0 z-40 max-h-96 overflow-y-auto rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
                <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5 text-xs text-slate-500">
                  <span>Search Results</span>
                  <button
                    type="button"
                    onClick={() => setSearchOpen(false)}
                    className="text-slate-400 hover:text-slate-700"
                  >
                    Close
                  </button>
                </div>
                {searchResults.sellers.length === 0 &&
                searchResults.orders.length === 0 &&
                searchResults.imeis.length === 0 &&
                searchResults.payments.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-500">No matching records found.</p>
                ) : (
                  <div className="space-y-3 text-xs">
                    {searchResults.sellers.length > 0 && (
                      <div>
                        <p className="mb-1 font-semibold text-slate-500">Sellers</p>
                        {searchResults.sellers.map((s) => (
                          <button
                            key={s.publicId}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onOpenSeller(s.publicId);
                            }}
                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-slate-50 cursor-pointer"
                          >
                            <span className="font-medium text-slate-900">{s.fullName}</span>
                            <span className="font-mono text-slate-500">{s.mobileNumber}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.orders.length > 0 && (
                      <div>
                        <p className="mb-1 font-semibold text-slate-500">Sell Orders</p>
                        {searchResults.orders.map((o) => (
                          <button
                            key={o.publicId}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onOpenOrder(o.publicId);
                            }}
                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-slate-50 cursor-pointer"
                          >
                            <span className="font-mono font-medium text-slate-900">{o.orderNumber}</span>
                            <StatusBadge status={o.status} />
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.imeis.length > 0 && (
                      <div>
                        <p className="mb-1 font-semibold text-slate-500">Devices & IMEIs</p>
                        {searchResults.imeis.map((d) => (
                          <button
                            key={d.devicePublicId}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onNavigate('imei');
                            }}
                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-slate-50 cursor-pointer"
                          >
                            <span className="font-mono text-slate-900">{d.imei1}</span>
                            <span className="text-slate-500">{d.brandName} {d.modelName}</span>
                          </button>
                        ))}
                      </div>
                    )}
                    {searchResults.payments.length > 0 && (
                      <div>
                        <p className="mb-1 font-semibold text-slate-500">Payments</p>
                        {searchResults.payments.map((p) => (
                          <button
                            key={p.publicId}
                            type="button"
                            onClick={() => {
                              setSearchOpen(false);
                              onNavigate('payments');
                            }}
                            className="flex w-full items-center justify-between rounded px-2 py-1.5 text-left hover:bg-slate-50 cursor-pointer"
                          >
                            <span className="font-mono text-slate-900">{p.paymentReference}</span>
                            <span className="font-mono text-slate-600">{formatInrFromPaise(p.amountPaise)}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Controls: Quick Actions, Notifications, Profile */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setQuickOpen((v) => !v);
                  setNotifOpen(false);
                  setProfileOpen(false);
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Quick Actions</span>
              </button>
              {quickOpen && (
                <div className="absolute right-0 mt-2 w-52 rounded-lg border border-slate-200 bg-white py-1.5 shadow-lg text-xs">
                  {hasPermission('kyc:review') && (
                    <button
                      type="button"
                      onClick={() => { setQuickOpen(false); onNavigate('kyc'); }}
                      className="block w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Review Pending KYC Queue
                    </button>
                  )}
                  {hasPermission('inspections:write') && (
                    <button
                      type="button"
                      onClick={() => { setQuickOpen(false); onNavigate('inspections'); }}
                      className="block w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Open QC Inspection Bench
                    </button>
                  )}
                  {hasPermission('purchases:approve') && (
                    <button
                      type="button"
                      onClick={() => { setQuickOpen(false); onNavigate('purchases'); }}
                      className="block w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Approve Ready Purchases
                    </button>
                  )}
                  {hasPermission('payments:manage') && (
                    <button
                      type="button"
                      onClick={() => { setQuickOpen(false); onNavigate('payments'); }}
                      className="block w-full px-3.5 py-2 text-left text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      Process Payment Queue
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setQuickOpen(false);
                  setProfileOpen(false);
                  loadNotifications();
                }}
                className="relative rounded-md border border-slate-200 bg-white p-1.5 text-slate-600 hover:bg-slate-50 cursor-pointer"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded bg-blue-700 px-1 font-mono text-[10px] font-semibold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-3 shadow-lg">
                  <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-2 text-xs">
                    <span className="font-semibold text-slate-900">Notifications</span>
                    <button
                      type="button"
                      onClick={() => { setNotifOpen(false); onNavigate('notifications'); }}
                      className="text-blue-700 hover:underline cursor-pointer"
                    >
                      View all
                    </button>
                  </div>
                  {notifications.length === 0 ? (
                    <p className="py-4 text-center text-xs text-slate-500">No notifications yet.</p>
                  ) : (
                    <div className="space-y-2 max-h-64 overflow-y-auto">
                      {notifications.map((n) => (
                        <div key={n.publicId} className="rounded border border-slate-100 p-2 text-xs">
                          <p className="font-medium text-slate-900">{n.title}</p>
                          <p className="mt-0.5 text-slate-500">{n.body}</p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                  setQuickOpen(false);
                }}
                className="flex items-center gap-2 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-left hover:bg-slate-50 cursor-pointer"
              >
                <div className="hidden text-right sm:block">
                  <p className="text-xs font-semibold text-slate-900 leading-tight">{user?.employeeCode}</p>
                  <p className="text-[11px] text-slate-500 leading-tight">
                    {user?.roles.map((r) => r.code).join(', ') || user?.designation}
                  </p>
                </div>
                <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
              </button>

              {profileOpen && (
                <div className="absolute right-0 mt-2 w-60 rounded-lg border border-slate-200 bg-white p-3 shadow-lg text-xs">
                  <div className="border-b border-slate-100 pb-2.5">
                    <p className="font-semibold text-slate-900">{user?.email}</p>
                    <p className="mt-0.5 text-slate-500">
                      {user?.department} · {user?.designation}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-slate-500">
                      Roles: {user?.roles.map((r) => r.name).join(', ')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={logout}
                    className="mt-2 flex w-full items-center gap-2 rounded px-2 py-1.5 text-left font-medium text-red-600 hover:bg-red-50 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    Sign Out
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] flex-1 p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
