// Supabase Edge Function "deepseek": see handler.ts. Deployed with
//   npx supabase functions deploy deepseek
// Keys live in public.ai_keys, which only this function (service role) can read.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { handle } from './handler.ts';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const PROVIDER = 'deepseek';

Deno.serve((req) =>
  handle(req, {
    async getUser(token) {
      const { data, error } = await admin.auth.getUser(token);
      return error || !data.user ? null : { id: data.user.id };
    },
    async getKey(userId) {
      const { data, error } = await admin.from('ai_keys').select('api_key').eq('user_id', userId).eq('provider', PROVIDER).maybeSingle();
      if (error) throw error;
      return data?.api_key ?? null;
    },
    async keyInfo(userId) {
      const { data, error } = await admin.from('ai_keys').select('key_hint, updated_at').eq('user_id', userId).eq('provider', PROVIDER).maybeSingle();
      if (error) throw error;
      return data ? { hint: data.key_hint, updatedAt: data.updated_at } : null;
    },
    async saveKey(userId, key, hint) {
      const { error } = await admin
        .from('ai_keys')
        .upsert({ user_id: userId, provider: PROVIDER, api_key: key, key_hint: hint, updated_at: new Date().toISOString() }, { onConflict: 'user_id,provider' });
      if (error) throw error;
    },
    async removeKey(userId) {
      const { error } = await admin.from('ai_keys').delete().eq('user_id', userId).eq('provider', PROVIDER);
      if (error) throw error;
    },
    fetch,
    model: Deno.env.get('DEEPSEEK_MODEL') ?? 'deepseek-chat',
  }),
);
