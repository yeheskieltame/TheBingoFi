import { Mono } from "@/components/ui";

interface LoginViewProps {
  readonly apiUrl: string;
  readonly address: string | undefined;
  readonly hasConnector: boolean;
  readonly connecting: boolean;
  readonly signingIn: boolean;
  readonly error: string | null;
  readonly onConnect: () => void;
  readonly onSignIn: () => void;
  readonly onDisconnect: () => void;
}

export function LoginView({
  apiUrl,
  address,
  hasConnector,
  connecting,
  signingIn,
  error,
  onConnect,
  onSignIn,
  onDisconnect,
}: LoginViewProps) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-navy p-4">
      <div className="card w-full max-w-md p-6">
        <h1 className="mb-1 text-xl font-bold">
          TheBingo<span className="text-gold">Fi</span> back office
        </h1>
        <p className="mb-5 text-ink-2">
          Sign in with an admin wallet. Server: <Mono>{apiUrl}</Mono>
        </p>

        <ol className="mb-4 list-decimal space-y-3 pl-5">
          <li>
            <div className="mb-1 font-semibold">Connect wallet</div>
            {address ? (
              <div className="flex flex-wrap items-center gap-2">
                <Mono>{address}</Mono>
                <button type="button" className="btn btn-sm" onClick={onDisconnect} disabled={signingIn}>
                  Use another wallet
                </button>
              </div>
            ) : (
              <button type="button" className="btn" onClick={onConnect} disabled={!hasConnector || connecting}>
                {connecting ? "Connecting…" : "Connect browser wallet"}
              </button>
            )}
          </li>
          <li>
            <div className="mb-1 font-semibold">Sign the login message</div>
            <p className="mb-1 text-ink-2">A signature only; no transaction, no gas.</p>
            <button type="button" className="btn btn-primary" onClick={onSignIn} disabled={!address || signingIn}>
              {signingIn ? "Waiting for signature…" : "Sign in"}
            </button>
          </li>
        </ol>

        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-red-800">
            {error}
          </p>
        ) : null}
      </div>
    </main>
  );
}
