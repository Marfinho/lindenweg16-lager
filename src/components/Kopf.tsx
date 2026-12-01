import Link from "next/link";

const LINKS = [
  ["/", "Regal"],
  ["/einlagern", "Einlagern"],
  ["/picken", "Picken"],
  ["/inventur", "Inventur"],
  ["/etiketten", "Etiketten"],
  ["/boeden", "Böden"],
  ["/sync", "Sync"],
  ["/station", "Station"],
] as const;

export function Kopf({ titel, aktiv }: { titel: string; aktiv?: string }) {
  return (
    <header className="sticky top-0 z-10 border-b border-stone-200 bg-stone-50/95 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95">
      <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 pt-3">
        <span className="font-semibold">Lager</span>
        <h1 className="truncate text-stone-500">{titel}</h1>
      </div>
      <nav className="mx-auto flex max-w-3xl gap-1 overflow-x-auto px-2 pb-2 pt-2 text-sm">
        {LINKS.map(([href, name]) => (
          <Link
            key={href}
            href={href}
            className={`shrink-0 rounded-full px-3 py-1.5 ${aktiv === href ? "bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900" : "text-stone-600 dark:text-stone-400"}`}
          >
            {name}
          </Link>
        ))}
      </nav>
    </header>
  );
}

export function Seite({ titel, aktiv, children }: { titel: string; aktiv?: string; children: React.ReactNode }) {
  return (
    <>
      <Kopf titel={titel} aktiv={aktiv} />
      <main className="mx-auto flex max-w-3xl flex-col gap-4 p-4 pb-24">{children}</main>
    </>
  );
}
