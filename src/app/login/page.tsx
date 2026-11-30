"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Avatar, LogoMark } from "../ui";

const USERS = [
  {
    email: "tyonjohtaja@keikkajako.demo",
    role: "supervisor" as const,
    name: "Työnjohtaja",
    initials: "Työn johtaja",
    hint: "Koko päivän keikat, sairastumiset ja ehdotukset",
    to: "/",
  },
  {
    email: "sanna@keikkajako.demo",
    role: "cleaner" as const,
    name: "Sanna L., siivooja",
    initials: "Sanna L",
    hint: "Puhelinnäkymä: omat keikat päivittyvät heti",
    to: "/siivooja",
  },
];
const PASSWORD = "Keikkajako-demo-2026";

export default function LoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function login(u: (typeof USERS)[number]) {
    setBusy(u.email);
    setError(null);
    const { error } = await createClient(u.role).auth.signInWithPassword({ email: u.email, password: PASSWORD });
    if (error) {
      setError("Kirjautuminen epäonnistui. Jos demo on juuri asennettu, aja ensin npm run seed.");
      setBusy(null);
      return;
    }
    router.push(u.to);
    router.refresh();
  }

  return (
    <main className="grid min-h-screen lg:grid-cols-2">
      <section className="flex flex-col justify-between bg-ink px-8 py-10 text-white sm:px-14 sm:py-14">
        <div className="flex items-center gap-3">
          <LogoMark className="h-8 w-8 [&>rect:first-child]:fill-white [&>rect:not(:first-child)]:fill-ink" />
          <span className="text-lg font-semibold">Keikkajako</span>
        </div>
        <div className="my-16 max-w-lg">
          <h1 className="text-3xl leading-tight font-semibold text-balance sm:text-4xl">Klo 6.45 siivooja ilmoittaa sairastuneensa. Kuka hoitaa hänen keikkansa?</h1>
          <p className="mt-5 text-lg text-[#c9d4cf]">
            Keikkajako ehdottaa sijaisen jokaiselle keikalle, perustelee valinnan euroina ja kertoo, kenelle pitää soittaa.
            Työnjohtaja hyväksyy, ja viestit asiakkaille ja sijaisille ovat valmiina.
          </p>
        </div>
        <p className="text-sm text-[#9fb0a9]">
          Demo Kotova Oy:n ennakkotehtävään. Kaikki tiedot ovat kuvitteellisia, eikä viestejä lähetetä oikeasti.
        </p>
      </section>

      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-md">
          <h2 className="text-2xl font-semibold">Kirjaudu demoon</h2>
          <p className="mt-1 text-muted">Valitse rooli. Roolit voi avata vierekkäisiin välilehtiin.</p>

          <div className="mt-8 space-y-3">
            {USERS.map((u) => (
              <button
                key={u.email}
                onClick={() => login(u)}
                disabled={busy !== null}
                className="press flex w-full items-center gap-4 rounded-xl border border-line bg-surface p-4 text-left hover:border-primary disabled:opacity-60"
              >
                <Avatar name={u.initials} tone={u.role === "supervisor" ? "neutral" : "primary"} />
                <span className="flex-1">
                  <span className="block font-semibold">{busy === u.email ? "Kirjaudutaan…" : u.name}</span>
                  <span className="block text-sm text-muted">{u.hint}</span>
                </span>
              </button>
            ))}
          </div>
          {error && (
            <p role="alert" className="mt-4 rounded-lg bg-signal-soft px-4 py-3 text-sm text-signal">
              {error}
            </p>
          )}

          <details className="mt-8 text-sm">
            <summary className="cursor-pointer text-muted">Tunnukset käsin kirjautumiseen</summary>
            <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
              <dt className="text-muted">Työnjohtaja</dt>
              <dd>tyonjohtaja@keikkajako.demo</dd>
              <dt className="text-muted">Siivooja</dt>
              <dd>sanna@keikkajako.demo</dd>
              <dt className="text-muted">Salasana</dt>
              <dd>{PASSWORD}</dd>
            </dl>
          </details>
        </div>
      </section>
    </main>
  );
}
