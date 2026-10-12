"use client";

import { explorerTxUrl, skillFactoryAbi } from "@thebingofi/chain";
import { useQueryClient } from "@tanstack/react-query";
import { useId, useState } from "react";
import { keccak256, parseEther, parseEventLogs, stringToHex, toHex } from "viem";
import {
  useConnect,
  useConnection,
  useConnectors,
  useReadContract,
  useSwitchChain,
  useWaitForTransactionReceipt,
  useWriteContract,
} from "wagmi";

import { ErrorNotice, Field, Mono } from "@/components/ui";
import { deployment } from "@/hooks/useChainCatalog";
import { giwaSepolia } from "@/lib/chain";

/** Effects the game server implements (apps/server chain/reader.ts IMPLEMENTED_EFFECT_TYPES). A new effect needs engine code first. */
const EFFECTS = ["WILD_DAUB", "DOUBLE_CALL", "GHOST_CALL", "CELL_SWAP", "NULLIFY"] as const;
const CREATOR_ROLE = keccak256(toHex("CREATOR_ROLE"));

interface Draft {
  effectType: (typeof EFFECTS)[number];
  kind: "0" | "1";
  charges: string;
  maxPerLoadout: string;
  rarity: string;
  maxSupply: string;
  soulbound: boolean;
  priceEth: string;
  maxPerTx: string;
  maxPerWallet: string;
}

const INITIAL: Draft = {
  effectType: "WILD_DAUB",
  kind: "0",
  charges: "1",
  maxPerLoadout: "1",
  rarity: "1",
  maxSupply: "100",
  soulbound: false,
  priceEth: "0.002",
  maxPerTx: "2",
  maxPerWallet: "3",
};

/** The one release path on chain: SkillFactory.createSkill from a CREATOR_ROLE wallet, signed in the operator's browser wallet. */
export function ReleaseSkillForm({ onReleased }: { readonly onReleased: (skillId: number) => void }) {
  const id = useId();
  const queryClient = useQueryClient();
  const { address, chainId } = useConnection();
  const connect = useConnect();
  const [connector] = useConnectors();
  const [d, setD] = useState(INITIAL);
  const [invalid, setInvalid] = useState<string | null>(null);
  const factory = deployment.contracts.SkillFactory;

  const role = useReadContract({
    address: factory,
    abi: skillFactoryAbi,
    functionName: "hasRole",
    args: address ? [CREATOR_ROLE, address] : undefined,
    query: { enabled: address !== undefined },
  });
  const write = useWriteContract();
  const switchChain = useSwitchChain();
  const receipt = useWaitForTransactionReceipt({ hash: write.data, query: { enabled: write.data !== undefined } });

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setD((prev) => ({ ...prev, [key]: value }));
  const num = (key: keyof Draft, label: string, hint?: string) => (
    <Field label={label} htmlFor={`${id}-${key}`} hint={hint}>
      <input
        id={`${id}-${key}`}
        className="input"
        inputMode="decimal"
        value={String(d[key])}
        onChange={(e) => set(key, e.target.value as never)}
      />
    </Field>
  );

  const releasedId = (() => {
    if (!receipt.data) return null;
    const [event] = parseEventLogs({ abi: skillFactoryAbi, eventName: "SkillCreated", logs: receipt.data.logs });
    return event ? Number(event.args.id) : null;
  })();

  async function submit() {
    const ints = (["charges", "maxPerLoadout", "rarity", "maxSupply", "maxPerTx", "maxPerWallet"] as const).map(
      (k) => [k, Number(d[k])] as const,
    );
    const bad = ints.find(([, n]) => !Number.isInteger(n) || n < 0);
    if (bad) return setInvalid(`${bad[0]}: whole number`);
    const values = Object.fromEntries(ints) as Record<(typeof ints)[number][0], number>;
    if (values.charges < 1 || values.maxPerLoadout < 1) return setInvalid("Charges and per-loadout must be at least 1");
    if (values.maxSupply < 1) return setInvalid("Max supply must be at least 1");
    let basePrice: bigint;
    try {
      basePrice = parseEther(d.priceEth.trim() || "0");
    } catch {
      return setInvalid("Price: a number in ETH, e.g. 0.002");
    }
    if (basePrice > 0n && values.maxPerTx < 1) return setInvalid("A priced sale needs max per tx of at least 1");
    setInvalid(null);
    if (chainId !== giwaSepolia.id) {
      try {
        await switchChain.mutateAsync({ chainId: giwaSepolia.id });
      } catch {
        return setInvalid("Switch your wallet to GIWA Sepolia to release");
      }
    }
    write.mutate(
      {
        address: factory,
        abi: skillFactoryAbi,
        functionName: "createSkill",
        chainId: giwaSepolia.id,
        args: [
          {
            effectType: stringToHex(d.effectType, { size: 32 }),
            kind: Number(d.kind),
            charges: values.charges,
            maxPerLoadout: values.maxPerLoadout,
            rarity: values.rarity,
            active: true,
          },
          BigInt(values.maxSupply),
          d.soulbound,
          basePrice,
          values.maxPerTx,
          values.maxPerWallet,
        ],
      },
      { onSuccess: () => void queryClient.invalidateQueries({ queryKey: ["chain-catalog"] }) },
    );
  }

  if (!address) {
    return (
      <div className="card space-y-2">
        <p>Releasing writes to GIWA Sepolia from your browser wallet, which needs CREATOR_ROLE on the factory.</p>
        <button
          type="button"
          className="btn btn-primary"
          disabled={!connector || connect.isPending}
          onClick={() => connector && connect.mutate({ connector })}
        >
          Connect wallet
        </button>
      </div>
    );
  }

  return (
    <form
      className="card space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <p className="text-neutral-600">
        Wallet <Mono>{address}</Mono>{" "}
        {role.data === true ? (
          <span className="font-semibold text-green-800">can release</span>
        ) : role.data === false ? (
          <span className="font-semibold text-red-700">has no CREATOR_ROLE — use the deployer wallet</span>
        ) : (
          "checking role…"
        )}
        {chainId !== giwaSepolia.id ? " · your wallet will be asked to switch to GIWA Sepolia" : ""}
      </p>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Effect" htmlFor={`${id}-effect`} hint="Same rules as the existing skill with this effect">
          <select
            id={`${id}-effect`}
            className="input"
            value={d.effectType}
            onChange={(e) => set("effectType", e.target.value as Draft["effectType"])}
          >
            {EFFECTS.map((effect) => (
              <option key={effect}>{effect}</option>
            ))}
          </select>
        </Field>
        <Field label="Kind" htmlFor={`${id}-kind`}>
          <select
            id={`${id}-kind`}
            className="input"
            value={d.kind}
            onChange={(e) => set("kind", e.target.value as Draft["kind"])}
          >
            <option value="0">Skill</option>
            <option value="1">Skin</option>
          </select>
        </Field>
        {num("charges", "Charges per match")}
        {num("maxPerLoadout", "Max per loadout")}
        {num("rarity", "Rarity", "Display tier, 1 = base")}
        {num("maxSupply", "Max supply", "≤10 Super Rare · ≤100 Rare · ≤500 Uncommon")}
        {num("priceEth", "Base price (ETH)", "0 = no sale (voucher only)")}
        {num("maxPerTx", "Max per purchase")}
        {num("maxPerWallet", "Max per wallet", "0 = unlimited")}
        <label className="flex items-center gap-2 self-end pb-1 font-medium">
          <input type="checkbox" checked={d.soulbound} onChange={(e) => set("soulbound", e.target.checked)} />
          Soulbound (can&apos;t be transferred)
        </label>
      </div>

      {invalid ? <p className="text-red-700">{invalid}</p> : null}
      <ErrorNotice error={write.error ?? receipt.error} />
      {write.data ? (
        <p>
          Transaction{" "}
          <a className="underline" href={explorerTxUrl(write.data)} target="_blank" rel="noreferrer">
            {write.data.slice(0, 10)}…
          </a>{" "}
          {receipt.isPending ? "confirming…" : releasedId ? `confirmed: skill #${releasedId} is live.` : "confirmed."}
          {releasedId ? (
            <>
              {" "}
              <button type="button" className="btn" onClick={() => onReleased(releasedId)}>
                Set its name &amp; art
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      <button type="submit" className="btn btn-primary" disabled={role.data !== true || write.isPending}>
        {write.isPending ? "Confirm in your wallet…" : "Release on chain"}
      </button>
    </form>
  );
}
