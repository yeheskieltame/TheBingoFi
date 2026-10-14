"use client";

import { useLocale } from "@thebingofi/i18n/react";

import { useWallet } from "@/hooks/useWallet";
import { strings } from "@/i18n";

/**
 * Shown in a skills-on lobby or draft while no wallet is connected. A live
 * match route renders no shell (lib/shellNav.ts's `isImmersive`), so the
 * account chip that normally carries "Connect Wallet" is out of reach here:
 * the button lives right next to the hint instead. Guest play never needs it.
 */
export default function ConnectWalletPrompt() {
  const dict = strings[useLocale()];
  const wallet = useWallet();

  return (
    <div className="space-y-2">
      <p className="text-xs text-amber-200">{dict.play.lobby.connectFirst}</p>
      {wallet.hasConnector ? (
        <button
          type="button"
          onClick={wallet.connect}
          disabled={wallet.isConnecting}
          className="rounded-full border border-gold/50 bg-gold/10 px-5 py-2 font-display text-sm font-bold text-gold-bright transition-colors hover:border-gold hover:bg-gold/20 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {wallet.isConnecting ? dict.shell.connecting : dict.shell.connect}
        </button>
      ) : (
        <p className="text-xs text-cream-muted">{dict.shell.notInstalled}</p>
      )}
    </div>
  );
}
