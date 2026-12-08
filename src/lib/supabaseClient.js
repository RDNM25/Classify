import { createClient } from '@supabase/supabase-js';

// These are public client values. Keep production functional even if a Vercel
// build is missing its VITE_* variables; local development still uses .env.local.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || (import.meta.env.PROD ? 'https://dfgtgyzuxzbfctnuirnx.supabase.co' : '');
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || (import.meta.env.PROD ? 'sb_publishable_ep6lJAFAow7CfqMDJEkddA_8ReHDX2q' : '');

export const supabase = supabaseUrl && publishableKey
  ? createClient(supabaseUrl, publishableKey, {
      auth: {
        autoRefreshToken: true,
        detectSessionInUrl: true,
        persistSession: true,
        flowType: 'implicit',
      },
    })
  : null;

export const auth = { client: supabase };

function requireClient() {
  if (!supabase) {
    const error = new Error('Konfigurasi Supabase belum tersedia. Tambahkan VITE_SUPABASE_URL dan VITE_SUPABASE_PUBLISHABLE_KEY.');
    error.code = 'supabase_config_missing';
    throw error;
  }
  return supabase;
}

function mapUser(user) {
  return user ? {
    ...user,
    uid: user.id,
    displayName: user.user_metadata?.full_name || user.user_metadata?.display_name || '',
    getIdToken: async () => getAccessToken(),
  } : null;
}

export function onAuthStateChanged(_auth, callback) {
  if (!supabase) {
    queueMicrotask(() => callback(null, 'INITIAL_SESSION'));
    return () => {};
  }

  const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
    callback(mapUser(session?.user), event);
  });
  return () => subscription.unsubscribe();
}

export async function signInWithEmailAndPassword(_auth, email, password) {
  const { data, error } = await requireClient().auth.signInWithPassword({ email, password });
  if (error) throw error;
  return { user: mapUser(data.user) };
}

export async function requestPasswordReset(email) {
  const redirectTo = `${window.location.origin}/`;
  const { error } = await requireClient().auth.resetPasswordForEmail(email, { redirectTo });
  if (error) throw error;
}

export async function updatePassword(password) {
  const { error } = await requireClient().auth.updateUser({ password });
  if (error) throw error;
}

export async function signOut() {
  if (!supabase) return;
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

export async function getAccessToken() {
  if (!supabase) return null;
  const { data, error } = await supabase.auth.getSession();
  if (error) return null;
  return data.session?.access_token || null;
}
