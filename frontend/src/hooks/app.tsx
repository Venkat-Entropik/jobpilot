import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useColorMode, useToast } from '@chakra-ui/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiError, get, put } from '../lib/api';
import type { AppSettings } from '../lib/types';

// ---- auth
export function useMe() {
  return useQuery({
    queryKey: ['me'],
    retry: false,
    staleTime: 60_000,
    queryFn: async () => {
      try { return (await get<{ user: { id: string; email: string } }>('/auth/me')).user; }
      catch (e) { if (e instanceof ApiError && e.status === 401) return null; throw e; }
    },
  });
}

// ---- demo-data toggle (the only thing kept in localStorage; not sensitive)
const DemoCtx = createContext<{ showDemo: boolean; setShowDemo: (v: boolean) => void }>({ showDemo: false, setShowDemo: () => {} });
const KEY = 'jobpilot.showDemo';
export function DemoProvider({ children }: { children: ReactNode }) {
  const [showDemo, set] = useState(() => { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } });
  const setShowDemo = (v: boolean) => { set(v); try { localStorage.setItem(KEY, v ? '1' : '0'); } catch { /* ignore */ } };
  return <DemoCtx.Provider value={{ showDemo, setShowDemo }}>{children}</DemoCtx.Provider>;
}
export const useDemo = () => useContext(DemoCtx);

// ---- app settings
export function useSettings() {
  return useQuery({ queryKey: ['settings'], queryFn: () => get<AppSettings>('/settings') });
}

export function useSaveSettings() {
  const qc = useQueryClient();
  const toast = useToast();
  return useMutation({
    mutationFn: (s: Pick<AppSettings, 'theme' | 'itemsPerPage' | 'compactMode'>) => put('/settings', s),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['settings'] }),
    onError: (e: Error) => toast({ status: 'error', title: 'Could not save settings', description: e.message }),
  });
}

/** Apply the saved theme preference once settings load. */
export function useThemeSync() {
  const { data } = useSettings();
  const { setColorMode } = useColorMode();
  useEffect(() => { if (data?.theme) setColorMode(data.theme); }, [data?.theme, setColorMode]);
}
