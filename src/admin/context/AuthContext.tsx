import React, { createContext, useCallback, useContext, useState } from 'react';
import { apiRequest, clearAuthTokens, setAuthTokens } from '../lib/api.ts';

export interface AdminUserProfile {
  publicId: string;
  adminPublicId: string;
  mobileNumber: string;
  email: string;
  employeeCode: string;
  department: string;
  designation: string;
  isSuperAdmin: boolean;
  roles: Array<{ code: string; name: string }>;
  permissions: string[];
}

interface AuthContextValue {
  user: AdminUserProfile | null;
  loading: boolean;
  loginWithPassword: (mobileNumber: string, password: string) => Promise<void>;
  bootstrapAdmin: (payload: {
    mobileNumber: string;
    email: string;
    password: string;
    employeeCode: string;
    bootstrapSecret?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  hasPermission: (perm?: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AdminUserProfile | null>(null);
  const [loading, setLoading] = useState(false);

  const hydrateMe = useCallback(async () => {
    const res = await apiRequest<AdminUserProfile & { userType: string }>('/api/v1/auth/me');
    if (res.data.userType !== 'ADMIN') {
      clearAuthTokens();
      throw new Error('This console requires an administrator or authorized staff account.');
    }
    setUser(res.data);
  }, []);

  const loginWithPassword = useCallback(
    async (mobileNumber: string, password: string) => {
      setLoading(true);
      try {
        const res = await apiRequest<{ accessToken: string; refreshToken: string }>('/api/v1/auth/login', {
          method: 'POST',
          body: JSON.stringify({ mobileNumber, password, deviceName: 'Admin Web Console' }),
        });
        setAuthTokens(res.data.accessToken, res.data.refreshToken);
        await hydrateMe();
      } finally {
        setLoading(false);
      }
    },
    [hydrateMe]
  );

  const bootstrapAdmin = useCallback(
    async (payload: {
      mobileNumber: string;
      email: string;
      password: string;
      employeeCode: string;
      bootstrapSecret?: string;
    }) => {
      setLoading(true);
      try {
        const res = await apiRequest<{ accessToken: string; refreshToken: string }>('/api/v1/auth/admin/bootstrap', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setAuthTokens(res.data.accessToken, res.data.refreshToken);
        await hydrateMe();
      } finally {
        setLoading(false);
      }
    },
    [hydrateMe]
  );

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    } finally {
      clearAuthTokens();
      setUser(null);
    }
  }, []);

  const hasPermission = useCallback(
    (perm?: string) => {
      if (!user) return false;
      if (!perm) return true;
      if (user.isSuperAdmin) return true;
      return user.permissions.includes(perm);
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{ user, loading, loginWithPassword, bootstrapAdmin, logout, hasPermission }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
