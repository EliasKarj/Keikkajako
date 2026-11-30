import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AUTH_COOKIE, type Role } from "./cookie";

const clients = new Map<Role, SupabaseClient>();

/** One browser client per role, each with its own session cookie. */
export function createClient(role: Role) {
  let client = clients.get(role);
  if (!client) {
    client = createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
      isSingleton: false,
      cookieOptions: { name: AUTH_COOKIE[role] },
    });
    clients.set(role, client);
  }
  return client;
}
