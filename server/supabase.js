// Supabase server client (service role) — the single DB entry point for the
// Express API. Replaces the old Firestore REST client (firestore-rest.js).
//
// The service-role key bypasses RLS: it MUST never be shipped to the browser.
// The frontend only receives the anon key (src/supabaseClient.js), which is
// blocked from all tables by RLS and used exclusively for Supabase Auth.

import { createClient } from '@supabase/supabase-js';

const SUPABASE_URL = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
  console.warn('⚠️ [supabase] SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY are not set — database calls will fail.');
}

export const supabase = createClient(
  SUPABASE_URL || 'https://placeholder.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY || 'placeholder-key',
  {
    auth: {
      // Server-side: never persist sessions
      persistSession: false,
      autoRefreshToken: false
    }
  }
);

// Public URL prefix for files stored in Supabase Storage (used to validate
// image URLs coming back from the admin UI).
export const STORAGE_PUBLIC_PREFIX = SUPABASE_URL
  ? `${SUPABASE_URL.replace(/\/$/, '')}/storage/v1/object/public/`
  : '';

// Unwrap a supabase-js { data, error } result with verbose logging on failure.
export async function unwrap(result, context) {
  const { data, error } = result;
  if (error) {
    console.error(`❌ [supabase] ${context}:`, error.message, error.details || '', error.hint || '');
    throw new Error(`Database error (${context}): ${error.message}`);
  }
  return data;
}
