"use client";

/** Settings forms: local form state + confirmations; the page owns the writes. */

import type { AdminAdminAddRequest, AdminAnnouncementRequest, AnnouncementView } from "@thebingofi/protocol";
import { useId, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ErrorNotice, Field, Time } from "@/components/ui";
import { isWalletAddress, MAX_ANNOUNCEMENT_LENGTH, requiredText } from "@/lib/validate";

interface AddAdminFormProps {
  readonly pending: boolean;
  readonly error: unknown;
  readonly onAdd: (body: AdminAdminAddRequest) => Promise<unknown>;
}

export function AddAdminForm({ pending, error, onAdd }: AddAdminFormProps) {
  const id = useId();
  const [wallet, setWallet] = useState("");
  const [role, setRole] = useState<AdminAdminAddRequest["role"]>("viewer");
  const [invalid, setInvalid] = useState<string | null>(null);

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!isWalletAddress(wallet)) return setInvalid("Enter a 0x wallet address (40 hex characters).");
        setInvalid(null);
        try {
          await onAdd({ wallet: wallet.trim(), role });
          setWallet("");
        } catch {
          // Shown through `error`.
        }
      }}
    >
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Wallet" htmlFor={`${id}-wallet`}>
          <input
            id={`${id}-wallet`}
            className="input w-[26rem] max-w-full font-mono"
            value={wallet}
            placeholder="0x…"
            onChange={(e) => setWallet(e.target.value)}
          />
        </Field>
        <Field label="Role" htmlFor={`${id}-role`}>
          <select
            id={`${id}-role`}
            className="input"
            value={role}
            onChange={(e) => setRole(e.target.value === "admin" ? "admin" : "viewer")}
          >
            <option value="viewer">viewer (read only)</option>
            <option value="admin">admin (moderation)</option>
          </select>
        </Field>
        <button type="submit" className="btn btn-primary" disabled={pending}>
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
      {invalid ? <p className="text-red-800">{invalid}</p> : null}
      <ErrorNotice error={error} />
    </form>
  );
}

interface AnnouncementFormProps {
  readonly current: AnnouncementView | null;
  readonly canEdit: boolean;
  readonly pending: boolean;
  readonly error: unknown;
  readonly onSet: (body: AdminAnnouncementRequest) => Promise<unknown>;
  readonly onClear: () => Promise<unknown>;
  readonly onReset: () => void;
}

export function AnnouncementForm({ current, canEdit, pending, error, onSet, onClear, onReset }: AnnouncementFormProps) {
  const id = useId();
  const [textEn, setTextEn] = useState(current?.text.en ?? "");
  const [textKo, setTextKo] = useState(current?.text.ko ?? "");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"set" | "clear" | null>(null);

  const close = () => {
    setConfirming(null);
    onReset();
  };
  const run = async (action: () => Promise<unknown>) => {
    try {
      await action();
      setConfirming(null);
    } catch {
      // Shown through `error`.
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <div className="label">Live now</div>
        {current ? (
          <div className="border border-neutral-400 p-2">
            <p>
              <span className="font-semibold">EN</span> {current.text.en}
            </p>
            <p>
              <span className="font-semibold">KO</span> {current.text.ko}
            </p>
            <p className="text-ink-2">
              Since <Time at={current.createdAt} />
            </p>
          </div>
        ) : (
          <p className="text-ink-2">No announcement is shown in the game.</p>
        )}
      </div>

      {canEdit ? (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const en = requiredText(textEn, "English text", MAX_ANNOUNCEMENT_LENGTH);
            const ko = requiredText(textKo, "Korean text", MAX_ANNOUNCEMENT_LENGTH);
            if (!en.ok) return setInvalid(en.error);
            if (!ko.ok) return setInvalid(ko.error);
            setInvalid(null);
            setConfirming("set");
          }}
        >
          <div className="grid gap-2 md:grid-cols-2">
            <Field label="English" htmlFor={`${id}-en`}>
              <textarea
                id={`${id}-en`}
                className="input"
                rows={3}
                maxLength={MAX_ANNOUNCEMENT_LENGTH}
                value={textEn}
                onChange={(e) => setTextEn(e.target.value)}
              />
            </Field>
            <Field label="Korean" htmlFor={`${id}-ko`}>
              <textarea
                id={`${id}-ko`}
                className="input"
                rows={3}
                lang="ko"
                maxLength={MAX_ANNOUNCEMENT_LENGTH}
                value={textKo}
                onChange={(e) => setTextKo(e.target.value)}
              />
            </Field>
          </div>
          {invalid ? <p className="text-red-800">{invalid}</p> : null}
          <div className="flex gap-2">
            <button type="submit" className="btn btn-primary">
              {current ? "Replace announcement…" : "Publish announcement…"}
            </button>
            {current ? (
              <button type="button" className="btn" onClick={() => setConfirming("clear")}>
                Clear…
              </button>
            ) : null}
          </div>
        </form>
      ) : null}

      <ConfirmDialog
        open={confirming === "set"}
        title="Publish to every player?"
        confirmLabel="Publish"
        pending={pending}
        error={error}
        onCancel={close}
        onConfirm={() => run(() => onSet({ textEn: textEn.trim(), textKo: textKo.trim() }))}
      >
        <p>
          <span className="font-semibold">EN</span> {textEn.trim()}
        </p>
        <p>
          <span className="font-semibold">KO</span> {textKo.trim()}
        </p>
        {current ? <p className="text-ink-2">It replaces the live announcement.</p> : null}
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming === "clear"}
        title="Clear the announcement?"
        confirmLabel="Clear announcement"
        destructive
        pending={pending}
        error={error}
        onCancel={close}
        onConfirm={() => run(onClear)}
      >
        <p>The game stops showing it immediately.</p>
      </ConfirmDialog>
    </div>
  );
}
