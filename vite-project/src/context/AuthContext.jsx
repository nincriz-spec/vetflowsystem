import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { clearOfflineData, offlineState } from '../utils/offline.js';
import { supabase } from '../supabase.js';

const AuthContext = createContext(null);

// `forUser` records whose details these are, so a stale account is never
// used for routing in the moment between sign-in and the next load.
const empty = { forUser: null, profile: null, isPlatformAdmin: false, memberships: [] };

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [sessionReady, setSessionReady] = useState(false);
  const [account, setAccount] = useState(empty);
  const [accountError, setAccountError] = useState(null);

  // 1. Track the Supabase session. Only set state inside the listener:
  //    calling Supabase from inside it can deadlock the auth client.
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setSessionReady(true);
    });
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);

  const userId = session?.user?.id ?? null;

  // 2. Load who this person is: profile, platform admin flag, clinic memberships.
  const loadAccount = useCallback(async () => {
    if (!userId) {
      setAccount(empty);
      return;
    }
    setAccountError(null);
    const [profile, admin, memberships, username] = await Promise.all([
      supabase.from('profiles').select('id, full_name, email, phone, avatar').eq('id', userId).maybeSingle(),
      supabase.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle(),
      supabase.rpc('my_memberships'),
      supabase.rpc('my_username'), // may not exist yet if the username SQL hasn't been run
    ]);
    const error = profile.error ?? admin.error ?? memberships.error;
    if (error) setAccountError(error.message);
    setAccount({
      forUser: userId,
      profile: profile.data ? { ...profile.data, username: username.data ?? null } : null,
      isPlatformAdmin: Boolean(admin.data),
      memberships: memberships.data ?? [],
    });
  }, [userId]);

  useEffect(() => {
    if (sessionReady) loadAccount();
  }, [sessionReady, loadAccount]);

  const loading = !sessionReady || account.forUser !== userId;

  const value = useMemo(
    () => ({
      session,
      user: session?.user ?? null,
      profile: account.profile,
      isPlatformAdmin: account.isPlatformAdmin,
      memberships: account.memberships,
      loading,
      error: accountError,
      refresh: loadAccount,
      signIn: (email, password) => supabase.auth.signInWithPassword({ email, password }),
      signUp: (email, password, metadata, redirectPath = '/app') =>
        supabase.auth.signUp({
          email,
          password,
          options: { data: metadata, emailRedirectTo: `${window.location.origin}${redirectPath}` },
        }),
      signOut: async () => {
        const waiting = offlineState().waiting;
        if (waiting && !window.confirm(`${waiting} change${waiting === 1 ? '' : 's'} made offline ${waiting === 1 ? 'has' : 'have'} not been sent yet. Log out anyway and lose ${waiting === 1 ? 'it' : 'them'}?`)) return { error: null, cancelled: true };
        await clearOfflineData();
        return supabase.auth.signOut();
      },
      sendPasswordReset: (email, redirectPath = '/update-password') =>
        supabase.auth.resetPasswordForEmail(email, {
          redirectTo: `${window.location.origin}${redirectPath}`,
        }),
      updatePassword: (password) => supabase.auth.updateUser({ password }),
    }),
    [session, account, loading, accountError, loadAccount],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}

// Where a signed-in person belongs by default.
export function homePathFor({ isPlatformAdmin, memberships }) {
  if (isPlatformAdmin) return '/admin';
  if (memberships.length > 0) return '/clinic';
  return '/portal';
}
