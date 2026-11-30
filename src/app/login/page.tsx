"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { createClient } from "@/lib/supabase/client";

const USERS = [
  {
    email: "tyonjohtaja@keikkajako.demo",
    role: "supervisor" as const,
    label: "Kirjaudu työnjohtajana",
    hint: "Näkee kaikkien siivoojien päivän ja hoitaa sairastumiset",
    to: "/",
  },
  {
    email: "sanna@keikkajako.demo",
    role: "cleaner" as const,
    label: "Kirjaudu siivoojana (Sanna)",
    hint: "Puhelinnäkymä: omat keikat päivittyvät heti",
    to: "/siivooja",
  },
];
const PASSWORD = "Keikkajako-demo-2026";

export default function LoginPage() {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function login(email: string, to: string, role: "supervisor" | "cleaner") {
    setBusy(email);
    setError(null);
    const { error } = await createClient(role).auth.signInWithPassword({ email, password: PASSWORD });
    if (error) {
      setError(
        "Kirjautuminen epäonnistui. Jos demo on juuri asennettu, aja ensin npm run seed.",
      );
      setBusy(null);
      return;
    }
    router.push(to);
    router.refresh();
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6 py-16">
      <h1 className="text-5xl font-bold leading-none sm:text-6xl">Keikkajako</h1>
      <p className="mt-4 max-w-md text-lg text-muted">
        Kun siivooja sairastuu aamulla, työnjohtaja näkee yhdellä painalluksella, kuka hoitaa minkäkin
        keikan, mitä se maksaa ja mitkä keikat pitää siirtää.
      </p>

      <div className="mt-12 space-y-3">
        {USERS.map((u) => (
          <button
            key={u.email}
            onClick={() => login(u.email, u.to, u.role)}
            disabled={busy !== null}
            className="press block w-full border-2 border-ink bg-white px-5 py-4 text-left hover:bg-ink hover:text-paper disabled:opacity-60"
          >
            <span className="block text-lg font-semibold">
              {busy === u.email ? "Kirjaudutaan…" : u.label}
            </span>
            <span className="block text-sm">{u.hint}</span>
          </button>
        ))}
      </div>
      {error && (
        <p role="alert" className="mt-4 text-signal">
          {error}
        </p>
      )}

      <dl className="mt-12 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm text-muted">
        <dt>Työnjohtaja</dt>
        <dd>tyonjohtaja@keikkajako.demo</dd>
        <dt>Siivooja</dt>
        <dd>sanna@keikkajako.demo</dd>
        <dt>Salasana</dt>
        <dd>{PASSWORD}</dd>
      </dl>
      <p className="mt-6 text-sm text-muted">
        Työnjohtajan ja siivoojan voi avata vierekkäisiin välilehtiin: kummallakin roolilla on oma
        istuntonsa. Kaikki tiedot ovat kuvitteellisia. Viestejä ei lähetetä oikeasti.
      </p>
    </main>
  );
}
