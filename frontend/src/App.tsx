import { useCallback, useEffect, useMemo, useState } from 'react';
import { api, ApiError } from './api';
import AppShell, { isSuperAdminPath } from './components/AppShell';
import HomePage from './components/home/HomePage';
import { DeletionPage, PrivacyPage, TermsPage } from './components/LegalPages';
import { SessionContext, type Session } from './components/ui';
import AnalyticsPage from './pages/AnalyticsPage';
import AutomationsPage from './pages/AutomationsPage';
import BillingPage from './pages/BillingPage';
import ContactsPage from './pages/ContactsPage';
import OverviewPage from './pages/OverviewPage';
import SettingsPage from './pages/SettingsPage';
import SuperAdminPage from './pages/SuperAdminPage';
import { navigate, usePath } from './router';
import type { Me } from './types';
import './app.css';

type Flash = { kind: 'error' | 'warning'; text: string } | null;

function readFlash(): Flash {
  const params = new URLSearchParams(window.location.search);
  const error = params.get('error');
  const warning = params.get('warning');
  if (error || warning) window.history.replaceState(null, '', window.location.pathname);
  if (error) return { kind: 'error', text: error };
  if (warning) return { kind: 'warning', text: warning };
  return null;
}

// Pages anyone can open, logged in or not
const PUBLIC_HOME = new Set(['/home', '/pricing']);

export default function App() {
  const path = usePath();
  if (path === '/privacy') return <PrivacyPage />;
  if (path === '/terms') return <TermsPage />;
  if (path === '/deletion') return <DeletionPage />;
  return <Root path={path} />;
}

function Root({ path }: { path: string }) {
  const [flash, setFlash] = useState<Flash>(readFlash);
  const [me, setMe] = useState<Me | null>(null);
  const [state, setState] = useState<'loading' | 'in' | 'out'>('loading');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .me()
      .then((m) => {
        setMe(m);
        setState('in');
      })
      .catch((err) => {
        if (!(err instanceof ApiError && err.status === 401)) {
          setFlash({ kind: 'error', text: `Could not reach the server: ${err.message}` });
        }
        setState('out');
      });
  }, []);

  const reloadMe = useCallback(async () => {
    setMe(await api.me());
  }, []);
  const showError = useCallback((message: string) => setError(message), []);
  const loggedOut = useCallback(() => {
    setMe(null);
    setState('out');
    navigate('/');
  }, []);

  const session = useMemo<Session | null>(
    () => (me ? { me, reloadMe, setMe, showError } : null),
    [me, reloadMe, showError],
  );

  const banner = flash && (
    <div className={`banner banner-${flash.kind} banner-floating`} role="alert">
      <span>{flash.text}</span>
      <button className="banner-close" aria-label="Dismiss" onClick={() => setFlash(null)}>
        ×
      </button>
    </div>
  );

  if (state === 'loading') {
    return <div className="center muted" aria-busy="true">Loading…</div>;
  }
  if (PUBLIC_HOME.has(path) || state === 'out' || !session) {
    return (
      <>
        {banner}
        <HomePage loggedIn={state === 'in'} />
      </>
    );
  }

  return (
    <SessionContext.Provider value={session}>
      <AppShell
        me={session.me}
        path={path}
        error={error ?? (flash?.kind === 'error' ? flash.text : null)}
        onDismissError={() => {
          setError(null);
          setFlash(null);
        }}
        onResubscribe={async () => {
          try {
            setMe(await api.resubscribe());
          } catch (e) {
            setError((e as Error).message);
          }
        }}
        onLogout={async () => {
          await api.logout();
          loggedOut();
        }}
      >
        {flash?.kind === 'warning' && banner}
        <Page path={path} onLoggedOut={loggedOut} />
      </AppShell>
    </SessionContext.Provider>
  );
}

function Page({ path, onLoggedOut }: { path: string; onLoggedOut: () => void }) {
  if (path.startsWith('/app/automations')) return <AutomationsPage />;
  if (path.startsWith('/app/analytics')) return <AnalyticsPage />;
  if (path.startsWith('/app/contacts')) return <ContactsPage />;
  if (path.startsWith('/app/billing')) return <BillingPage />;
  if (path.startsWith('/app/settings')) return <SettingsPage onLoggedOut={onLoggedOut} />;
  if (isSuperAdminPath(path)) return <SuperAdminPage />;
  return <OverviewPage />;
}
