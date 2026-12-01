import { LoginFormular } from "./formular";

export const dynamic = "force-dynamic";

export default async function LoginSeite({ searchParams }: { searchParams: Promise<{ weiter?: string }> }) {
  const { weiter } = await searchParams;
  const ohnePasswort = !process.env.LOGIN_PASSWORD;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-4">
      <h1 className="text-2xl font-semibold">Lager-Hub</h1>
      {ohnePasswort ? (
        <p className="karte text-lw-rot">LOGIN_PASSWORD ist nicht gesetzt. Bitte in der .env eintragen und den Hub neu starten.</p>
      ) : (
        <LoginFormular weiter={weiter && weiter.startsWith("/") && !weiter.startsWith("//") ? weiter : "/"} />
      )}
    </main>
  );
}
