import { createClient } from '@supabase/supabase-js';

// These are safe to ship in a client bundle: the URL is public and the anon
// key is a publishable key gated by row-level security on the database.
const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ?? 'https://jwxnnjuwwvyqrhfrzcgf.supabase.co';
const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imp3eG5uanV3d3Z5cXJoZnJ6Y2dmIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzI5MTIwMTMsImV4cCI6MjA4ODQ4ODAxM30.aUOG3H3oGsJxsHAvrS-Hgn2ICuAV-SVRg-__hrr6PvY';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
  },
});
