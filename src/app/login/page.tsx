"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { createClient } from "@/lib/supabase/client";
import { LogoMark, buttonClass } from "../ui";

const DEMO_PASSWORD = "Keikkajako-demo-2026";
const DEMO_ACCOUNTS = [
  { label: "Työnjohtaja", email: "tyonjohtaja@keikkajako.demo" },
  { label: "Siivooja (Sanna)", email: "sanna@keikkajako.demo" },
];

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /**
   * Each role has its own session cookie (see lib/supabase/cookie.ts), so we first sign in as a
   * supervisor-side session, read the role from the profile, and move cleaners to their own cookie.
   */
  async function signIn(mail: string, pass: string) {
    setBusy(true);
    setError(null);
    try {
      const supervisor = createClient("supervisor");
      const { data, error } = await supervisor.auth.signInWithPassword({ email: mail, password: pass });
      if (error || !data.user) {
        setError("Sähköposti tai salasana on väärin.");
        return;
      }
      const { data: profile } = await supervisor.from("profiles").select("role").eq("user_id", data.user.id).single();
      if (profile?.role === "cleaner") {
        await supervisor.auth.signOut({ scope: "local" });
        await createClient("cleaner").auth.signInWithPassword({ email: mail, password: pass });
        router.push("/siivooja");
      } else if (profile?.role === "supervisor") {
        router.push("/");
      } else {
        await supervisor.auth.signOut({ scope: "local" });
        setError("Tunnuksella ei ole käyttöoikeutta. Ota yhteyttä työnjohtoon.");
        return;
      }
      router.refresh();
    } catch {
      setError("Kirjautuminen ei onnistunut. Tarkista verkkoyhteys ja yritä uudelleen.");
    } finally {
      setBusy(false);
    }
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    signIn(email.trim(), password);
  }

  function signInAsDemo(mail: string) {
    setEmail(mail);
    setPassword(DEMO_PASSWORD);
    signIn(mail, DEMO_PASSWORD);
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-[1fr_1fr]">
      <section className="flex flex-col justify-between bg-ink px-8 py-10 text-white sm:px-14 sm:py-14">
        <div className="flex items-center gap-3">
          <LogoMark className="h-8 w-8 [&>rect:first-child]:fill-white [&>rect:not(:first-child)]:fill-ink" />
          <span className="text-lg font-semibold">Keikkajako</span>
        </div>
        <div className="my-10 max-w-md sm:my-16">
          <h1 className="text-3xl leading-tight font-semibold text-balance sm:text-4xl">
            Päivän keikat, sijaiset ja asiakasviestit yhdessä paikassa
          </h1>
          <p className="mt-4 text-[#c9d4cf]">Työnjohdon ja siivoojien yhteinen työkalu.</p>
        </div>
        <p className="text-sm text-[#9fb0a9]">Demoympäristö. Kaikki tiedot ovat kuvitteellisia.</p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <h2 className="text-2xl font-semibold">Kirjaudu sisään</h2>

          <form onSubmit={submit} className="mt-8 space-y-4" noValidate>
            <div>
              <label htmlFor="email" className="block text-sm font-medium">
                Sähköposti
              </label>
              <input
                id="email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-surface px-3"
              />
            </div>
            <div>
              <label htmlFor="password" className="block text-sm font-medium">
                Salasana
              </label>
              <input
                id="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 block min-h-11 w-full rounded-lg border border-line bg-surface px-3"
              />
            </div>
            {error && (
              <p role="alert" className="rounded-lg bg-signal-soft px-3 py-2 text-sm text-signal">
                {error}
              </p>
            )}
            <button type="submit" disabled={busy || !email || !password} className={`${buttonClass("primary", "lg")} w-full`}>
              {busy ? "Kirjaudutaan…" : "Kirjaudu"}
            </button>
            <p className="text-sm text-muted">Unohtuiko salasana? Ota yhteyttä työnjohtoon.</p>
          </form>

          <div className="mt-10 border-t border-line pt-6">
            <p className="text-sm font-medium">Demotunnukset</p>
            <div className="mt-3 flex flex-wrap gap-2">
              {DEMO_ACCOUNTS.map((a) => (
                <button key={a.email} type="button" onClick={() => signInAsDemo(a.email)} disabled={busy} className={buttonClass("secondary")}>
                  {a.label}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>
    </main>
  );
}
