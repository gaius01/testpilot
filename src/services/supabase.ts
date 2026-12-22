import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

/** Address of a Supabase Edge Function (when Supabase is configured). */
export const functionUrl = (name: string) => (url ? `${url.replace(/\/$/, '')}/functions/v1/${name}` : '');
export const publicKey = key ?? '';

/**
 * The Supabase client, or null when the app is built without Supabase settings
 * (it then runs entirely in the browser, as before).
 * The key is the public "publishable/anon" key: access is enforced by row level security.
 */
export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
      })
    : null;

/** Where Supabase email links (confirm sign-up, reset password) send the user back to. */
export const appUrl = () => `${window.location.origin}${window.location.pathname}`;
