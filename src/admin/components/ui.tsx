import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  Search,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

// 1. Toast Notification System
export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'warning' | 'info';
  title: string;
  description?: string;
}

const ToastContext = createContext<{
  toast: (msg: Omit<ToastMessage, 'id'>) => void;
}>({ toast: () => {} });

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastMessage[]>([]);

  const toast = useCallback((msg: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setItems((prev) => [...prev, { ...msg, id }]);
    setTimeout(() => {
      setItems((prev) => prev.filter((i) => i.id !== id));
    }, 4500);
  }, []);

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div className="fixed right-4 bottom-4 z-50 flex w-full max-w-sm flex-col gap-2" aria-live="polite">
        {items.map((item) => {
          const styles = {
            success: 'border-emerald-200 bg-white text-slate-900',
            error: 'border-red-200 bg-white text-slate-900',
            warning: 'border-amber-200 bg-white text-slate-900',
            info: 'border-slate-200 bg-white text-slate-900',
          }[item.type];
          const Icon = {
            success: CheckCircle2,
            error: XCircle,
            warning: AlertTriangle,
            info: Info,
          }[item.type];
          const iconColor = {
            success: 'text-emerald-600',
            error: 'text-red-600',
            warning: 'text-amber-600',
            info: 'text-blue-600',
          }[item.type];

          return (
            <div
              key={item.id}
              className={`flex items-start gap-3 rounded-lg border p-3.5 shadow-sm transition-all ${styles}`}
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium text-slate-900">{item.title}</p>
                {item.description && <p className="mt-0.5 text-xs text-slate-500">{item.description}</p>}
              </div>
              <button
                type="button"
                onClick={() => setItems((prev) => prev.filter((i) => i.id !== item.id))}
                className="text-slate-400 hover:text-slate-600"
                aria-label="Dismiss notification"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  return useContext(ToastContext);
}

// 2. Buttons
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
  loading?: boolean;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled,
  className = '',
  children,
  ...rest
}: ButtonProps) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-1 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
  const sizes = {
    sm: 'px-3 py-1.5 text-xs min-h-[34px]',
    md: 'px-4 py-2 text-sm min-h-[40px]',
  }[size];
  const variants = {
    primary: 'bg-blue-700 text-white hover:bg-blue-800',
    secondary: 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
    danger: 'bg-red-600 text-white hover:bg-red-700',
    ghost: 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
  }[variant];

  return (
    <button disabled={disabled || loading} className={`${base} ${sizes} ${variants} ${className}`} {...rest}>
      {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
      {children}
    </button>
  );
}

// 3. Inputs, Textareas, Selects, DatePicker
export function Input({
  label,
  error,
  hint,
  className = '',
  id,
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string; hint?: string }) {
  const inputId = id || label?.toLowerCase().replace(/\s+/g, '-');
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
          {label}
        </label>
      )}
      <input
        id={inputId}
        className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 disabled:bg-slate-50 disabled:text-slate-500 ${
          error ? 'border-red-300' : 'border-slate-200'
        } ${className}`}
        {...props}
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
      {!error && hint && <p className="text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function Textarea({
  label,
  error,
  className = '',
  id,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { label?: string; error?: string }) {
  const inputId = id || label?.toLowerCase().replace(/\s+/g, '-');
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={inputId} className="block text-xs font-medium text-slate-700">
          {label}
        </label>
      )}
      <textarea
        id={inputId}
        className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 ${
          error ? 'border-red-300' : 'border-slate-200'
        } ${className}`}
        {...props}
      />
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function Select({
  label,
  error,
  options,
  className = '',
  id,
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & {
  label?: string;
  error?: string;
  options: Array<{ value: string; label: string }>;
}) {
  const selectId = id || label?.toLowerCase().replace(/\s+/g, '-');
  return (
    <div className="space-y-1">
      {label && (
        <label htmlFor={selectId} className="block text-xs font-medium text-slate-700">
          {label}
        </label>
      )}
      <select
        id={selectId}
        className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600 ${
          error ? 'border-red-300' : 'border-slate-200'
        } ${className}`}
        {...props}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {error && <p className="text-xs text-red-600">{error}</p>}
    </div>
  );
}

export function DatePicker(props: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; error?: string }) {
  return <Input type="date" {...props} />;
}

// 4. Status Indicator (no pill capsules; paired icon + explicit label)
export function StatusBadge({ status }: { status: string | null | undefined }) {
  const raw = (status || 'UNKNOWN').toUpperCase();
  let tone = 'text-slate-700 bg-slate-100';
  let Icon = Clock;

  if (
    [
      'ACTIVE',
      'APPROVED',
      'INITIAL_APPROVED',
      'VERIFIED',
      'VERIFIED_MATCH',
      'MATCHED',
      'CONFIRMED',
      'REVIEWED',
      'COMPLETED',
      'PAID',
      'CLOSED',
      'PURCHASE_APPROVED',
      'PURCHASE_COMPLETED',
      'FINAL_APPROVED_BY_SELLER',
      'PASSED',
      'INSPECTION_PASSED',
      'SIGNED',
      'CLEAN',
      'DELIVERED',
      'RETURN_DELIVERED',
      'NO_RETURN_REQUIRED',
      'RESPONDED',
      'RESOLVED',
      'RECEIVED_AT_WAREHOUSE',
      'INTACT',
      'IN_STOCK',
      'REWARDED',
      'CREDITED',
      'CONFIRMED_CLEAN_WITH_EVIDENCE',
    ].includes(raw)
  ) {
    tone = 'text-emerald-700 bg-emerald-50';
    Icon = CheckCircle2;
  } else if (
    [
      'REJECTED',
      'SELLER_REJECTED',
      'FAILED',
      'MISMATCH',
      'MISMATCHED',
      'INSPECTION_FAILED',
      'SUSPENDED',
      'LOCKED',
      'CANCELLED',
      'VOID',
      'FLAGGED',
      'FLAGGED_SUSPICIOUS',
      'DISPUTED',
      'RETURN_REQUIRED',
      'DISMISSED',
      'EXPIRED',
      'URGENT',
      'EXCEPTION',
      'LOST_DAMAGED',
      'SHORTAGE_MISSING',
      'IMEI_MISMATCH',
      'DAMAGED_IN_TRANSIT',
      'TAMPERED',
      'WET_DAMAGED',
      'INACTIVE',
      'DAMAGED',
      'WRITTEN_OFF',
      'BLOCKED_FRAUD',
      'REVOKED',
      'BLACKLIST_CONFIRMED',
      'ERROR',
    ].includes(raw)
  ) {
    tone = 'text-red-700 bg-red-50';
    Icon = AlertCircle;
  } else if (
    [
      'OPEN',
      'KYC_PENDING',
      'PENDING_REVIEW',
      'ADDITIONAL_INFO_REQUIRED',
      'ADDITIONAL_INFO_REQUESTED',
      'AWAITING_SELLER_ACCEPTANCE',
      'AWAITING_FINAL_SELLER_APPROVAL',
      'FINAL_OFFER_GENERATED',
      'FINAL_OFFER_PENDING',
      'PAYMENT_PENDING',
      'UNDER_INVESTIGATION',
      'CLARIFICATION_REQUESTED',
      'PENDING_RETURN',
      'RETURN_DISPATCHED',
      'MANUAL_FALLBACK',
      'UNAVAILABLE',
      'INCOMPLETE',
      'REVISED_OFFER_SENT',
      'REVISED_OFFER_NEEDED',
      'PARTIALLY_ACCEPTED',
      'PAYMENT_INITIATED',
      'IN_TRANSIT',
      'AWAITING_DISPATCH',
      'OUT_FOR_DELIVERY',
      'PICKED_UP',
      'MAINTENANCE',
      'MINOR_DAMAGE',
      'OPENED',
      'HIGH',
      'REQUIRES_OFFICIAL_CHECK',
      'RETURNED',
    ].includes(raw)
  ) {
    tone = 'text-amber-700 bg-amber-50';
    Icon = AlertTriangle;
  } else if (
    [
      'SUBMITTED',
      'UNDER_REVIEW',
      'UNDER_INITIAL_REVIEW',
      'INITIAL_OFFER_GENERATED',
      'OFFER_SENT',
      'ACCEPTED',
      'SELLER_ACCEPTED',
      'DISPATCH_AUTHORIZED',
      'DISPATCHED',
      'RECEIVED',
      'RECEIVED_AT_CHECKPOINT',
      'UNDER_INSPECTION',
      'INSPECTION_IN_PROGRESS',
      'APPROVED_FOR_PURCHASE',
      'PARTIAL_PURCHASE',
      'PURCHASED',
      'IN_PROGRESS',
      'UPI',
      'UNDER_TESTING',
      'REFURBISHMENT',
      'READY_FOR_RESALE',
      'SOLD',
      'EARNED',
      'REGISTERED',
    ].includes(raw)
  ) {
    tone = 'text-blue-700 bg-blue-50';
    Icon = Info;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 rounded px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tone}`}>
      <Icon className="h-3 w-3 shrink-0" />
      <span>{raw.replaceAll('_', ' ')}</span>
    </span>
  );
}

// 5. Card & Search
export function Card({
  title,
  subtitle,
  actions,
  children,
  className = '',
  padding = true,
}: {
  title?: string;
  subtitle?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  padding?: boolean;
}) {
  return (
    <section className={`rounded-lg border border-slate-200 bg-white ${className}`}>
      {(title || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
          <div>
            {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          {actions && <div className="flex items-center gap-2">{actions}</div>}
        </div>
      )}
      <div className={padding ? 'p-5' : ''}>{children}</div>
    </section>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = 'Search...',
  className = '',
}: {
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-md border border-slate-200 bg-white py-2 pr-3 pl-9 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none focus:ring-1 focus:ring-blue-600"
      />
    </div>
  );
}

// 6. Tabs
export function Tabs({
  tabs,
  active,
  onChange,
}: {
  tabs: Array<{ id: string; label: string; count?: number }>;
  active: string;
  onChange: (id: string) => void;
}) {
  return (
    <div className="flex items-center gap-1 overflow-x-auto border-b border-slate-200">
      {tabs.map((t) => {
        const isActive = t.id === active;
        return (
          <button
            key={t.id}
            type="button"
            onClick={() => onChange(t.id)}
            className={`border-b-2 px-3.5 py-2.5 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              isActive
                ? 'border-blue-700 text-blue-700'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
            {typeof t.count === 'number' && (
              <span className="ml-1.5 font-mono text-xs text-slate-400">({t.count})</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

// 7. Data Table, Loading Skeleton, Empty State, Pagination
export interface ColumnDef<T> {
  key: string;
  header: string;
  sortable?: boolean;
  align?: 'left' | 'right';
  render: (row: T) => React.ReactNode;
}

export function TableSkeleton({ rows = 5, cols = 6 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-slate-100">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="flex items-center gap-4 px-4 py-3">
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div key={cIdx} className="h-4 flex-1 animate-pulse rounded bg-slate-100" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <p className="text-sm font-semibold text-slate-900">{title}</p>
      <p className="mt-1 max-w-md text-xs text-slate-500">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function DataTable<T>({
  columns,
  data,
  loading,
  rowKey,
  sortBy,
  sortDir,
  onSort,
  selectedKeys,
  onToggleSelect,
  onToggleSelectAll,
  emptyTitle = 'No records found',
  emptyDescription = 'Adjust your filters or create a new record.',
  emptyAction,
  onRowClick,
}: {
  columns: ColumnDef<T>[];
  data: T[];
  loading?: boolean;
  rowKey: (row: T) => string;
  sortBy?: string;
  sortDir?: 'asc' | 'desc';
  onSort?: (key: string) => void;
  selectedKeys?: Set<string>;
  onToggleSelect?: (key: string) => void;
  onToggleSelectAll?: () => void;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  onRowClick?: (row: T) => void;
}) {
  const selectable = Boolean(selectedKeys && onToggleSelect && onToggleSelectAll);
  const allSelected = selectable && data.length > 0 && data.every((r) => selectedKeys!.has(rowKey(r)));

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
            {selectable && (
              <th className="w-10 px-4 py-2.5">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={onToggleSelectAll}
                  aria-label="Select all rows"
                  className="h-4 w-4 rounded border-slate-300 text-blue-700"
                />
              </th>
            )}
            {columns.map((col) => (
              <th
                key={col.key}
                className={`px-4 py-2.5 whitespace-nowrap ${col.align === 'right' ? 'text-right' : 'text-left'}`}
              >
                {col.sortable && onSort ? (
                  <button
                    type="button"
                    onClick={() => onSort(col.key)}
                    className="inline-flex items-center gap-1 hover:text-slate-900 cursor-pointer"
                  >
                    {col.header}
                    {sortBy === col.key &&
                      (sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />)}
                  </button>
                ) : (
                  col.header
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 bg-white">
          {loading ? (
            <tr>
              <td colSpan={columns.length + (selectable ? 1 : 0)}>
                <TableSkeleton cols={columns.length} />
              </td>
            </tr>
          ) : data.length === 0 ? (
            <tr>
              <td colSpan={columns.length + (selectable ? 1 : 0)}>
                <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
              </td>
            </tr>
          ) : (
            data.map((row) => {
              const key = rowKey(row);
              return (
                <tr
                  key={key}
                  onClick={onRowClick ? () => onRowClick(row) : undefined}
                  className={`transition-colors ${onRowClick ? 'cursor-pointer hover:bg-slate-50' : 'hover:bg-slate-50/60'}`}
                >
                  {selectable && (
                    <td className="px-4 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        checked={selectedKeys!.has(key)}
                        onChange={() => onToggleSelect!(key)}
                        aria-label={`Select row ${key}`}
                        className="h-4 w-4 rounded border-slate-300 text-blue-700"
                      />
                    </td>
                  )}
                  {columns.map((col) => (
                    <td
                      key={col.key}
                      className={`px-4 py-2.5 text-slate-700 ${col.align === 'right' ? 'text-right tabular-nums' : ''}`}
                    >
                      {col.render(row)}
                    </td>
                  ))}
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );
}

export function Pagination({
  page,
  totalPages,
  total,
  limit,
  onPageChange,
}: {
  page: number;
  totalPages: number;
  total: number;
  limit: number;
  onPageChange: (nextPage: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
      <div className="tabular-nums">
        Showing page <span className="font-semibold text-slate-900">{page}</span> of{' '}
        <span className="font-semibold text-slate-900">{Math.max(1, totalPages)}</span> ·{' '}
        <span className="font-semibold text-slate-900">{total}</span> total records (limit {limit})
      </div>
      <div className="flex items-center gap-1.5">
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft className="h-3.5 w-3.5" />
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
        >
          Next
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}

// 8. Modal, Confirmation Dialog & Drawer
export function Modal({
  open,
  onClose,
  title,
  subtitle,
  children,
  maxWidth = 'max-w-xl',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
      <div className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-lg border border-slate-200 bg-white shadow-lg`}>
        <div className="flex items-start justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirm',
  danger = false,
  loading = false,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} maxWidth="max-w-md">
      <p className="text-sm text-slate-600">{message}</p>
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose}>
          Cancel
        </Button>
        <Button variant={danger ? 'danger' : 'primary'} loading={loading} onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  );
}

export function Drawer({
  open,
  onClose,
  title,
  subtitle,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/35">
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white shadow-xl">
        <div className="flex items-start justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h3 className="text-base font-semibold text-slate-900">{title}</h3>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            aria-label="Close drawer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto p-6">{children}</div>
      </div>
    </div>
  );
}

// 9. File Uploader (connected to /api/v1/files/upload)
export function FileUploader({
  category,
  label = 'Upload Evidence / Photo (JPEG, PNG, WEBP, PDF)',
  onUploaded,
}: {
  category: string;
  label?: string;
  onUploaded: (file: { publicId: string; originalFilename: string }) => void;
}) {
  const [uploading, setUploading] = useState(false);
  const { toast } = useToast();

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append('category', category);
      fd.append('file', file);
      const res = await apiRequest<{ publicId: string; originalFilename: string }>('/api/v1/files/upload', {
        method: 'POST',
        body: fd,
      });
      onUploaded(res.data);
      toast({ type: 'success', title: 'File uploaded privately', description: res.data.originalFilename });
    } catch (err) {
      toast({
        type: 'error',
        title: 'Upload failed',
        description: err instanceof Error ? err.message : 'Unable to upload file',
      });
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  return (
    <label className="flex cursor-pointer items-center justify-between rounded-md border border-dashed border-slate-300 bg-slate-50 px-4 py-3 text-xs text-slate-600 hover:border-blue-500 hover:bg-blue-50/40">
      <span className="flex items-center gap-2">
        <Upload className="h-4 w-4 text-slate-500" />
        <span>{uploading ? 'Validating & storing privately...' : label}</span>
      </span>
      <input type="file" className="hidden" onChange={handleFile} disabled={uploading} />
    </label>
  );
}

// 10. Clean SVG Bar Chart (driven strictly by real backend series)
export function SvgBarChart({
  data,
  valueFormatter,
  emptyLabel = 'No chart data in selected filter window',
}: {
  data: Array<{ label: string; value: number; secondary?: string }>;
  valueFormatter?: (v: number) => string;
  emptyLabel?: string;
}) {
  if (!data || data.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded border border-dashed border-slate-200 text-xs text-slate-400">
        {emptyLabel}
      </div>
    );
  }
  const maxVal = Math.max(...data.map((d) => d.value), 1);

  return (
    <div className="space-y-2.5">
      {data.map((d) => {
        const pct = Math.max(2, Math.round((d.value / maxVal) * 100));
        return (
          <div key={d.label} className="space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="truncate font-medium text-slate-700">{d.label}</span>
              <span className="font-mono text-slate-600 tabular-nums">
                {valueFormatter ? valueFormatter(d.value) : d.value}
                {d.secondary ? ` (${d.secondary})` : ''}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded bg-slate-100">
              <div className="h-full rounded bg-blue-700 transition-all" style={{ width: `${pct}%` }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
