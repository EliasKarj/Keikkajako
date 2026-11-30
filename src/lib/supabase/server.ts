import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { AUTH_COOKIE, type Role } from "./cookie";

/** Client acting as the logged-in user: every query goes through RLS. */
export async function createUserClient(role: Role) {
  const cookieStore = await cookies();
  return createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: { name: AUTH_COOKIE[role] },
      cookies: {
        getAll: () => cookieStore.getAll(),
        setAll: (toSet) => {
          try {
            toSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // Called from a Server Component: cookies are read-only there; proxy.ts refreshes them.
          }
        },
      },
    },
  );
}

export type { Role };
export interface Session {
  userId: string;
  role: Role;
  cleanerId: string | null;
}

export async function getSession(role: Role): Promise<Session | null> {
  const supabase = await createUserClient(role);
  const { data, error } = await supabase.auth.getUser();
  if (!data.user) {
    // Logged to the server log (Vercel: Runtime Logs) so a failed login can be diagnosed
    if (error && error.name !== "AuthSessionMissingError") console.warn(`[auth:${role}] getUser failed: ${error.message}`);
    return null;
  }
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("role, cleaner_id")
    .eq("user_id", data.user.id)
    .single();
  if (!profile || profile.role !== role) {
    console.warn(`[auth:${role}] user ${data.user.id}: ${profileError?.message ?? `profile role ${profile?.role}`}`);
    return null;
  }
  return { userId: data.user.id, role: profile.role, cleanerId: profile.cleaner_id };
}
