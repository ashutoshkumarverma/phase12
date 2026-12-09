import React, { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { apiRequest } from '../lib/api.ts';
import { Button, Input, useToast } from './ui.tsx';

export function AdminAuthScreen({ onOpenApiExplorer }: { onOpenApiExplorer: () => void }) {
  const { loginWithPassword, bootstrapAdmin, loading } = useAuth();
  const { toast } = useToast();

  const [bootstrapStatus, setBootstrapStatus] = useState<{
    initialized: boolean;
    requiresSecret: boolean;
  } | null>(null);

  const [mobileNumber, setMobileNumber] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [employeeCode, setEmployeeCode] = useState('ADM-001');
  const [bootstrapSecret, setBootstrapSecret] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ initialized: boolean; requiresSecret: boolean }>('/api/v1/auth/admin/bootstrap-status')
      .then((res) => setBootstrapStatus(res.data))
      .catch(() => setBootstrapStatus({ initialized: true, requiresSecret: false }));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    try {
      if (bootstrapStatus && !bootstrapStatus.initialized) {
        await bootstrapAdmin({
          mobileNumber,
          email,
          password,
          employeeCode,
          bootstrapSecret: bootstrapSecret || undefined,
        });
        toast({ type: 'success', title: 'Super Administrator initialized', description: 'Welcome to ReCom Operations.' });
      } else {
        await loginWithPassword(mobileNumber, password);
        toast({ type: 'success', title: 'Signed in successfully' });
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Authentication failed');
    }
  };

  const isFirstRun = bootstrapStatus && !bootstrapStatus.initialized;

  return (
    <div className="flex min-h-screen flex-col justify-center bg-slate-50 px-4 py-12">
      <div className="mx-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-7">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-md bg-blue-700 text-white">
            <ShieldCheck className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-900">
              {isFirstRun ? 'Claim Super Admin Account' : 'ReCom Procurement Admin'}
            </h1>
            <p className="text-xs text-slate-500">
              {isFirstRun
                ? 'First-run setup: create the initial Super Administrator account.'
                : 'Sign in with your authorized staff credentials.'}
            </p>
          </div>
        </div>

        {errorMsg && (
          <div className="mt-4 rounded-md border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700">
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <Input
            label="Mobile Number"
            placeholder="+919876543210"
            value={mobileNumber}
            onChange={(e) => setMobileNumber(e.target.value)}
            required
          />

          {isFirstRun && (
            <>
              <Input
                label="Official Email"
                type="email"
                placeholder="admin@company.in"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
              <Input
                label="Employee Code"
                placeholder="ADM-001"
                value={employeeCode}
                onChange={(e) => setEmployeeCode(e.target.value)}
                required
              />
              {bootstrapStatus?.requiresSecret && (
                <Input
                  label="Bootstrap Secret"
                  type="password"
                  value={bootstrapSecret}
                  onChange={(e) => setBootstrapSecret(e.target.value)}
                  required
                />
              )}
            </>
          )}

          <Input
            label="Password"
            type="password"
            placeholder={isFirstRun ? 'Minimum 10 characters' : 'Enter your password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />

          <Button type="submit" loading={loading} className="w-full">
            {isFirstRun ? 'Initialize & Sign In' : 'Sign In to Console'}
          </Button>
        </form>

        <div className="mt-6 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
          <span>Protected by server-side RBAC</span>
          <button
            type="button"
            onClick={onOpenApiExplorer}
            className="font-medium text-blue-700 hover:underline cursor-pointer"
          >
            API Reference
          </button>
        </div>
      </div>
    </div>
  );
}
