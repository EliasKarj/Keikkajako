// Small shared UI pieces. Kept in one file: the demo has few of them.
import type { ReactNode } from "react";

export function LogoMark({ className = "" }: { className?: string }) {
  // Three visit blocks on a day line: the product in one glyph
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <rect width="24" height="24" rx="6" fill="var(--ink)" />
      <rect x="5" y="7" width="6" height="3" rx="1" fill="#fff" />
      <rect x="12.5" y="7" width="6.5" height="3" rx="1" fill="#fff" opacity="0.55" />
      <rect x="5" y="12" width="9" height="3" rx="1" fill="var(--primary-soft)" />
      <rect x="15.5" y="12" width="3.5" height="3" rx="1" fill="#fff" />
      <rect x="5" y="17" width="4" height="1.5" rx="0.75" fill="#fff" opacity="0.55" />
    </svg>
  );
}

export function Avatar({ name, tone = "neutral" }: { name: string; tone?: "neutral" | "signal" | "primary" }) {
  const initials = name
    .replace(".", "")
    .split(" ")
    .map((p) => p[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();
  const tones = {
    neutral: "bg-bg text-ink",
    signal: "bg-signal-soft text-signal",
    primary: "bg-primary-soft text-primary",
  };
  return (
    <span
      aria-hidden
      className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${tones[tone]}`}
    >
      {initials}
    </span>
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-xl border border-line bg-surface ${className}`}>{children}</section>;
}

export function CardHeader({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-4">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        {sub && <p className="text-sm text-muted">{sub}</p>}
      </div>
      {children}
    </div>
  );
}

const BUTTON = {
  primary: "bg-primary text-white hover:bg-[#175747]",
  dark: "bg-ink text-white hover:bg-[#25332f]",
  secondary: "border border-line bg-surface text-ink hover:border-[#aebbb5]",
  ghost: "text-muted hover:text-ink",
};

export function buttonClass(variant: keyof typeof BUTTON = "secondary", size: "md" | "lg" = "md") {
  const sizes = { md: "min-h-10 px-3.5 text-sm", lg: "min-h-11 px-5 text-base" };
  return `press inline-flex items-center justify-center gap-2 rounded-lg font-semibold whitespace-nowrap disabled:cursor-not-allowed disabled:opacity-60 ${sizes[size]} ${BUTTON[variant]}`;
}

export function IconSms() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M4 4h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H8l-4 3v-3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" strokeLinejoin="round" />
    </svg>
  );
}
export function IconMail() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
      <rect x="3" y="5" width="14" height="10" rx="1.5" />
      <path d="m3.5 5.5 6.5 5 6.5-5" strokeLinejoin="round" />
    </svg>
  );
}
export function IconUser() {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.6">
      <circle cx="10" cy="7" r="3" />
      <path d="M4 17c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5" strokeLinecap="round" />
    </svg>
  );
}
export function IconCheck({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden className={className} fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m5 10.5 3 3 7-7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
