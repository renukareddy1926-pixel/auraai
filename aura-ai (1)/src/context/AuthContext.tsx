import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from '../lib/api';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  role: string;
  timezone: string;
}

export interface UserPreferences {
  theme: 'light' | 'dark' | 'system';
  timezone: string;
  email_notifications: number;
  reminder_notifications: number;
  ai_tone: 'concise' | 'balanced' | 'detailed';
  ai_memory_enabled: number;
}

interface AuthContextValue {
  user: UserProfile | null;
  preferences: UserPreferences | null;
  loading: boolean;
  resolvedTheme: 'light' | 'dark';
  setSessionUser: (user: UserProfile | null, preferences?: UserPreferences | null) => void;
  refreshMe: () => Promise<void>;
  logout: () => Promise<void>;
  applyTheme: (theme: 'light' | 'dark' | 'system', persist?: boolean) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function resolveThemeMode(mode: 'light' | 'dark' | 'system'): 'light' | 'dark' {
  if (mode === 'dark' || mode === 'light') return mode;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [preferences, setPreferences] = useState<UserPreferences | null>(null);
  const [loading, setLoading] = useState(true);
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>(() => {
    const stored = localStorage.getItem('aura_theme');
    if (stored === 'light' || stored === 'dark' || stored === 'system') return stored;
    return 'system';
  });

  const resolvedTheme = resolveThemeMode(themeMode);

  useEffect(() => {
    const root = document.documentElement;
    if (resolvedTheme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [resolvedTheme]);

  useEffect(() => {
    if (themeMode !== 'system') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = () => {
      const root = document.documentElement;
      if (mq.matches) root.classList.add('dark');
      else root.classList.remove('dark');
    };
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, [themeMode]);

  const refreshMe = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: UserProfile; preferences: UserPreferences }>('/api/auth/me');
      setUser(data.user);
      setPreferences(data.preferences);
      if (data.preferences?.theme) {
        setThemeMode(data.preferences.theme);
        localStorage.setItem('aura_theme', data.preferences.theme);
      }
    } catch {
      setUser(null);
      setPreferences(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshMe();
  }, [refreshMe]);

  const setSessionUser = useCallback(
    (nextUser: UserProfile | null, nextPrefs?: UserPreferences | null) => {
      setUser(nextUser);
      if (nextPrefs !== undefined) {
        setPreferences(nextPrefs);
        if (nextPrefs?.theme) {
          setThemeMode(nextPrefs.theme);
          localStorage.setItem('aura_theme', nextPrefs.theme);
        }
      }
      setLoading(false);
    },
    []
  );

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', skipAuthRefresh: true });
    } catch {
      // Ignore network error during logout
    }
    setUser(null);
    setPreferences(null);
  }, []);

  const applyTheme = useCallback(
    async (mode: 'light' | 'dark' | 'system', persist = true) => {
      setThemeMode(mode);
      localStorage.setItem('aura_theme', mode);
      if (persist && user) {
        try {
          const res = await apiFetch<{ preferences: UserPreferences }>('/api/settings/preferences', {
            method: 'PATCH',
            body: JSON.stringify({ theme: mode }),
          });
          setPreferences(res.preferences);
        } catch {
          // Theme remains applied locally even if API call fails
        }
      }
    },
    [user]
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        preferences,
        loading,
        resolvedTheme,
        setSessionUser,
        refreshMe,
        logout,
        applyTheme,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
