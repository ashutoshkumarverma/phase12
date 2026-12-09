import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { apiRequest, formatDateTime, formatInrFromPaise } from '../lib/api.ts';
import { Button, Card, DatePicker, Input, Select, StatusBadge, SvgBarChart } from '../components/ui.tsx';
import type { AdminRouteId } from '../components/AdminLayout.tsx';

interface DashboardData {
  kpis: {
    totalSellers: number;
    individualSellers: number;
    shopSellers: number;
    bulkSellers: number;
    pendingKyc: number;
    approvedSellers: number;
    newSellOrders: number;
    ordersUnderInspection: number;
    devicesReceived: number;
    devicesAwaitingApproval: number;
    completedPurchases: number;
    pendingPayments: number;
    totalPurchaseValuePaise: number;
  };
  charts: {
    dailyPurchases: Array<{ label: string; count: number; amountPaise: number }>;
    monthlyPurchases: Array<{ label: string; count: number; amountPaise: number }>;
    sellerRegistrationTrends: Array<{ label: string; count: number }>;
    orderStatusDistribution: Array<{ status: string; count: number }>;
    topSellingModels: Array<{ brandName: string; modelName: string; count: number; valuePaise: number }>;
    geographicDistribution: Array<{ state: string; city: string; sellerCount: number }>;
  };
  feeds: {
    recentOrders: Array<{
      publicId: string;
      orderNumber: string;
      sellerName: string;
      sellerCategory: string;
      totalDeclaredDevices: number;
      expectedTotalPaise: number;
      status: string;
      priority: string;
      submittedAt: string;
    }>;
    recentActivity: Array<{
      publicId: string;
      actorType: string;
      action: string;
      entityType: string;
      entityId: string;
      createdAt: string;
    }>;
    pendingTasks: {
      pendingKycReviews: number;
      pendingCategoryUpgrades: number;
      ordersAwaitingInitialOffer: number;
      devicesAwaitingPurchaseApproval: number;
      pendingPayouts: number;
    };
    alertsAndExceptions: Array<{
      type: string;
      ref: string;
      message: string;
      occurredAt: string;
    }>;
  };
}

export function DashboardPage({
  onNavigate,
  onOpenOrder,
}: {
  onNavigate: (route: AdminRouteId) => void;
  onOpenOrder: (orderPublicId: string) => void;
}) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [filters, setFilters] = useState({
    dateFrom: '',
    dateTo: '',
    state: '',
    city: '',
    sellerCategory: '',
    orderStatus: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (filters.dateFrom) qs.set('dateFrom', filters.dateFrom);
      if (filters.dateTo) qs.set('dateTo', filters.dateTo);
      if (filters.state) qs.set('state', filters.state);
      if (filters.city) qs.set('city', filters.city);
      if (filters.sellerCategory) qs.set('sellerCategory', filters.sellerCategory);
      if (filters.orderStatus) qs.set('orderStatus', filters.orderStatus);
      const res = await apiRequest<DashboardData>(`/api/v1/admin/ops/dashboard?${qs.toString()}`);
      setData(res.data);
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const k = data?.kpis;

  const kpiCards = [
    { label: 'Total Sellers', value: k?.totalSellers ?? 0 },
    { label: 'Individual Sellers', value: k?.individualSellers ?? 0 },
    { label: 'Shop Sellers', value: k?.shopSellers ?? 0 },
    { label: 'Bulk Sellers', value: k?.bulkSellers ?? 0 },
    { label: 'Pending KYC', value: k?.pendingKyc ?? 0 },
    { label: 'Approved Sellers', value: k?.approvedSellers ?? 0 },
    { label: 'New Sell Orders', value: k?.newSellOrders ?? 0 },
    { label: 'Under Inspection', value: k?.ordersUnderInspection ?? 0 },
    { label: 'Devices Received', value: k?.devicesReceived ?? 0 },
    { label: 'Awaiting Approval', value: k?.devicesAwaitingApproval ?? 0 },
    { label: 'Completed Purchases', value: k?.completedPurchases ?? 0 },
    { label: 'Pending Payments', value: k?.pendingPayments ?? 0 },
    {
      label: 'Total Purchase Value',
      value: formatInrFromPaise(k?.totalPurchaseValuePaise ?? 0),
      mono: true,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Procurement Operations Dashboard</h1>
          <p className="text-xs text-slate-500">
            Live SQL metrics across seller onboarding, QC inspections, purchase approvals, and payouts
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={load} loading={loading}>
          <RefreshCw className="h-3.5 w-3.5" />
          Refresh
        </Button>
      </div>

      {/* Filters */}
      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          <DatePicker
            label="From Date"
            value={filters.dateFrom}
            onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
          />
          <DatePicker
            label="To Date"
            value={filters.dateTo}
            onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
          />
          <Input
            label="State"
            placeholder="e.g. Karnataka"
            value={filters.state}
            onChange={(e) => setFilters((f) => ({ ...f, state: e.target.value }))}
          />
          <Input
            label="City"
            placeholder="e.g. Bengaluru"
            value={filters.city}
            onChange={(e) => setFilters((f) => ({ ...f, city: e.target.value }))}
          />
          <Select
            label="Seller Type"
            value={filters.sellerCategory}
            onChange={(e) => setFilters((f) => ({ ...f, sellerCategory: e.target.value }))}
            options={[
              { value: '', label: 'All Categories' },
              { value: 'INDIVIDUAL', label: 'Individual' },
              { value: 'SHOP', label: 'Mobile Shop' },
              { value: 'BULK', label: 'Bulk / Wholesaler' },
            ]}
          />
          <Select
            label="Order Status"
            value={filters.orderStatus}
            onChange={(e) => setFilters((f) => ({ ...f, orderStatus: e.target.value }))}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'SUBMITTED', label: 'Submitted' },
              { value: 'OFFER_SENT', label: 'Offer Sent' },
              { value: 'ACCEPTED', label: 'Accepted' },
              { value: 'PARTIALLY_ACCEPTED', label: 'Partially Accepted' },
              { value: 'DISPATCHED', label: 'Dispatched' },
              { value: 'RECEIVED_AT_CHECKPOINT', label: 'Received' },
              { value: 'INSPECTION_IN_PROGRESS', label: 'Inspection In Progress' },
              { value: 'APPROVED_FOR_PURCHASE', label: 'Approved For Purchase' },
              { value: 'COMPLETED', label: 'Completed' },
            ]}
          />
        </div>
      </Card>

      {/* 13 KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {kpiCards.map((item) => (
          <div key={item.label} className="rounded-lg border border-slate-200 bg-white px-4 py-3.5">
            <p className="text-xs font-medium text-slate-500">{item.label}</p>
            <p className={`mt-1.5 text-lg font-semibold text-slate-900 tabular-nums ${item.mono ? 'font-mono text-base' : ''}`}>
              {item.value}
            </p>
          </div>
        ))}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Card title="Daily Purchase Value" subtitle="Approved and paid purchases grouped by day">
          <SvgBarChart
            data={(data?.charts.dailyPurchases || []).map((d) => ({
              label: d.label,
              value: d.amountPaise,
              secondary: `${d.count} orders`,
            }))}
            valueFormatter={(v) => formatInrFromPaise(v)}
          />
        </Card>

        <Card title="Monthly Purchase Volume" subtitle="Monthly procurement spend in INR">
          <SvgBarChart
            data={(data?.charts.monthlyPurchases || []).map((m) => ({
              label: m.label,
              value: m.amountPaise,
              secondary: `${m.count} orders`,
            }))}
            valueFormatter={(v) => formatInrFromPaise(v)}
          />
        </Card>

        <Card title="Seller Registration Trends" subtitle="New seller onboarding per day">
          <SvgBarChart
            data={(data?.charts.sellerRegistrationTrends || []).map((s) => ({
              label: s.label,
              value: s.count,
            }))}
          />
        </Card>

        <Card title="Order Status Distribution" subtitle="Current pipeline distribution">
          <SvgBarChart
            data={(data?.charts.orderStatusDistribution || []).map((o) => ({
              label: o.status.replaceAll('_', ' '),
              value: o.count,
            }))}
          />
        </Card>

        <Card title="Top Selling Models" subtitle="Most submitted device models by item count">
          <SvgBarChart
            data={(data?.charts.topSellingModels || []).map((m) => ({
              label: `${m.brandName} ${m.modelName}`,
              value: m.count,
              secondary: formatInrFromPaise(m.valuePaise),
            }))}
          />
        </Card>

        <Card title="Geographic Seller Distribution" subtitle="Active sellers by city & state">
          <SvgBarChart
            data={(data?.charts.geographicDistribution || []).map((g) => ({
              label: `${g.city}, ${g.state}`,
              value: g.sellerCount,
            }))}
          />
        </Card>
      </div>

      {/* Operational Feeds */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <Card title="Pending Action Queue" subtitle="Operational bottlenecks requiring staff action">
          <div className="divide-y divide-slate-100 text-sm">
            {[
              { label: 'Pending KYC Reviews', count: data?.feeds.pendingTasks.pendingKycReviews ?? 0, route: 'kyc' as AdminRouteId },
              { label: 'Category Upgrade Requests', count: data?.feeds.pendingTasks.pendingCategoryUpgrades ?? 0, route: 'sellers' as AdminRouteId },
              { label: 'Orders Awaiting Initial Offer', count: data?.feeds.pendingTasks.ordersAwaitingInitialOffer ?? 0, route: 'orders' as AdminRouteId },
              { label: 'Devices Awaiting Purchase Approval', count: data?.feeds.pendingTasks.devicesAwaitingPurchaseApproval ?? 0, route: 'purchases' as AdminRouteId },
              { label: 'Pending Payouts', count: data?.feeds.pendingTasks.pendingPayouts ?? 0, route: 'payments' as AdminRouteId },
            ].map((t) => (
              <button
                key={t.label}
                type="button"
                onClick={() => onNavigate(t.route)}
                className="flex w-full items-center justify-between py-2.5 text-left hover:text-blue-700 cursor-pointer"
              >
                <span className="text-xs font-medium text-slate-700">{t.label}</span>
                <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">{t.count}</span>
              </button>
            ))}
          </div>
        </Card>

        <Card title="Recent Sell Orders" subtitle="Latest submissions across seller categories">
          {!data?.feeds.recentOrders.length ? (
            <p className="py-6 text-center text-xs text-slate-500">No sell orders match the active filters.</p>
          ) : (
            <div className="divide-y divide-slate-100 text-xs">
              {data.feeds.recentOrders.map((o) => (
                <button
                  key={o.publicId}
                  type="button"
                  onClick={() => onOpenOrder(o.publicId)}
                  className="flex w-full items-center justify-between gap-2 py-2.5 text-left hover:bg-slate-50 cursor-pointer"
                >
                  <div>
                    <p className="font-mono font-semibold text-slate-900">{o.orderNumber}</p>
                    <p className="text-slate-500">
                      {o.sellerName} · {o.totalDeclaredDevices} devices
                    </p>
                  </div>
                  <div className="text-right">
                    <StatusBadge status={o.status} />
                    <p className="mt-1 font-mono text-slate-600 tabular-nums">
                      {formatInrFromPaise(o.expectedTotalPaise)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card title="Alerts & Recent Activity" subtitle="Exceptions and audit trail">
          <div className="space-y-3 text-xs">
            {(data?.feeds.alertsAndExceptions || []).map((a, idx) => (
              <div key={`${a.ref}-${idx}`} className="rounded border border-red-200 bg-red-50 p-2.5 text-red-800">
                <p className="font-semibold">{a.type.replaceAll('_', ' ')} · {a.ref}</p>
                <p className="mt-0.5">{a.message}</p>
              </div>
            ))}
            <div className="divide-y divide-slate-100">
              {(data?.feeds.recentActivity || []).slice(0, 5).map((act) => (
                <div key={act.publicId} className="py-2">
                  <p className="font-medium text-slate-800">{act.action.replaceAll('_', ' ')}</p>
                  <p className="text-slate-500">
                    {act.entityType} · <span className="font-mono">{act.entityId}</span> · {formatDateTime(act.createdAt)}
                  </p>
                </div>
              ))}
              {!data?.feeds.recentActivity.length && (
                <p className="py-4 text-center text-slate-500">No recent audit activity.</p>
              )}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
