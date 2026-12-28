import { createClient } from '@supabase/supabase-js';

// Supabase client for the browser — uses the PUBLIC anon key only.
// RLS blocks all table access for this key; it is used exclusively for
// Supabase Auth (email/password login). All data flows through the Express API.

// Public values (safe to ship in the browser bundle). Hardcoded fallbacks so
// builds without a local .env — e.g. Cloudflare Workers Builds pulling from
// GitHub, where .env is gitignored — still get a working auth client.
const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://lppxhobggledxazorlhr.supabase.co';
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'sb_publishable_stuTS1lr969t4aqXAqKddQ_zL57RxoC';

// Check if Supabase credentials are provided
export const isSupabaseConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase = createClient(
  supabaseUrl || 'https://placeholder.supabase.co',
  supabaseAnonKey || 'placeholder-anon-key',
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true
    }
  }
);
