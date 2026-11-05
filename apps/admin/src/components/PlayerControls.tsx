"use client";

/** Player moderation forms: local form state + confirmations; the page owns the writes. */

import { useId, useState } from "react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { ErrorNotice, Field } from "@/components/ui";
import { formatNumber, formatSigned } from "@/lib/format";
import { MAX_NICKNAME_LENGTH, MAX_REASON_LENGTH, parseBpDelta, requiredText } from "@/lib/validate";

/** Runs `action`; resolves true on success (the caller's mutation state carries the error). */
async function attempt(action: () => Promise<unknown>): Promise<boolean> {
  try {
    await action();
    return true;
  } catch {
    return false;
  }
}

interface BanControlProps {
  readonly name: string;
  readonly banned: boolean;
  readonly banReason: string | null;
  readonly pending: boolean;
  readonly error: unknown;
  readonly onBan: (reason: string) => Promise<unknown>;
  readonly onUnban: () => Promise<unknown>;
  readonly onReset: () => void;
}

export function BanControl({ name, banned, banReason, pending, error, onBan, onUnban, onReset }: BanControlProps) {
  const id = useId();
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<"ban" | "unban" | null>(null);

  const close = () => {
    setConfirming(null);
    onReset();
  };

  return (
    <div className="space-y-2">
      {banned ? (
        <>
          <p>
            Banned. Reason: <span className="font-semibold">{banReason ?? "—"}</span>
          </p>
          <button type="button" className="btn" onClick={() => setConfirming("unban")}>
            Unban…
          </button>
        </>
      ) : (
        <form
          className="space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            const parsed = requiredText(reason, "Reason", MAX_REASON_LENGTH);
            setInvalid(parsed.ok ? null : parsed.error);
            if (parsed.ok) setConfirming("ban");
          }}
        >
          <Field label="Ban reason" htmlFor={`${id}-reason`} hint="Recorded in the audit log.">
            <textarea
              id={`${id}-reason`}
              className="input"
              rows={2}
              maxLength={MAX_REASON_LENGTH}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              aria-invalid={invalid !== null}
            />
          </Field>
          {invalid ? <p className="text-red-800">{invalid}</p> : null}
          <button type="submit" className="btn btn-danger">
            Ban…
          </button>
        </form>
      )}

      <ConfirmDialog
        open={confirming === "ban"}
        title={`Ban ${name}?`}
        confirmLabel="Ban player"
        destructive
        pending={pending}
        error={error}
        onCancel={close}
        onConfirm={async () => {
          if (await attempt(() => onBan(reason.trim()))) {
            setReason("");
            setConfirming(null);
          }
        }}
      >
        <p>They are blocked from playing and chatting until unbanned.</p>
        <p>
          Reason: <span className="font-semibold">{reason.trim()}</span>
        </p>
      </ConfirmDialog>
      <ConfirmDialog
        open={confirming === "unban"}
        title={`Unban ${name}?`}
        confirmLabel="Unban player"
        pending={pending}
        error={error}
        onCancel={close}
        onConfirm={async () => {
          if (await attempt(onUnban)) setConfirming(null);
        }}
      >
        <p>They can play again immediately.</p>
      </ConfirmDialog>
    </div>
  );
}

interface PointsControlProps {
  readonly name: string;
  readonly balance: number;
  readonly pending: boolean;
  readonly error: unknown;
  readonly onAdjust: (body: { delta: number; reason: string }) => Promise<unknown>;
  readonly onReset: () => void;
}

export function PointsControl({ name, balance, pending, error, onAdjust, onReset }: PointsControlProps) {
  const id = useId();
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [review, setReview] = useState<{ delta: number; reason: string } | null>(null);

  return (
    <>
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          const d = parseBpDelta(delta);
          const r = requiredText(reason, "Reason", MAX_REASON_LENGTH);
          if (!d.ok) return setInvalid(d.error);
          if (!r.ok) return setInvalid(r.error);
          setInvalid(null);
          setReview({ delta: d.value, reason: r.value });
        }}
      >
        <div className="grid grid-cols-[8rem_1fr] gap-2">
          <Field label="BP delta" htmlFor={`${id}-delta`} hint="e.g. +50 or -20">
            <input
              id={`${id}-delta`}
              className="input"
              inputMode="numeric"
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
            />
          </Field>
          <Field label="Reason" htmlFor={`${id}-reason`} hint="Required; stored on the ledger row.">
            <input
              id={`${id}-reason`}
              className="input"
              maxLength={MAX_REASON_LENGTH}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </Field>
        </div>
        {invalid ? <p className="text-red-800">{invalid}</p> : null}
        <button type="submit" className="btn">
          Review adjustment…
        </button>
      </form>

      <ConfirmDialog
        open={review !== null}
        title={`Adjust season BP for ${name}?`}
        confirmLabel={review ? `Apply ${formatSigned(review.delta)} BP` : "Apply"}
        destructive={review !== null && review.delta < 0}
        pending={pending}
        error={error}
        onCancel={() => {
          setReview(null);
          onReset();
        }}
        onConfirm={async () => {
          if (review && (await attempt(() => onAdjust(review)))) {
            setReview(null);
            setDelta("");
            setReason("");
          }
        }}
      >
        {review ? (
          <>
            <p>
              <span className="text-lg font-semibold">{formatSigned(review.delta)} BP</span> (balance{" "}
              {formatNumber(balance)} → {formatNumber(balance + review.delta)})
            </p>
            <p>
              Reason: <span className="font-semibold">{review.reason}</span>
            </p>
            <p className="text-ink-2">Ledger rows are append-only; undo with an opposite adjustment.</p>
          </>
        ) : null}
      </ConfirmDialog>
    </>
  );
}

interface RenameControlProps {
  readonly current: string | null;
  /** A back office rename pinned the name (the game shows it, not the player's own). */
  readonly pinned: boolean;
  readonly pending: boolean;
  readonly error: unknown;
  readonly onRename: (nickname: string) => Promise<unknown>;
  readonly onUnpin: () => Promise<unknown>;
}

export function RenameControl({ current, pinned, pending, error, onRename, onUnpin }: RenameControlProps) {
  const id = useId();
  const [nickname, setNickname] = useState(current ?? "");
  const [invalid, setInvalid] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  return (
    <form
      className="space-y-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setDone(false);
        const parsed = requiredText(nickname, "Nickname", MAX_NICKNAME_LENGTH);
        setInvalid(parsed.ok ? null : parsed.error);
        if (parsed.ok && (await attempt(() => onRename(parsed.value)))) setDone(true);
      }}
    >
      <Field label="Nickname" htmlFor={`${id}-nick`}>
        <input
          id={`${id}-nick`}
          className="input"
          maxLength={MAX_NICKNAME_LENGTH}
          value={nickname}
          onChange={(e) => setNickname(e.target.value)}
        />
      </Field>
      {invalid ? <p className="text-red-800">{invalid}</p> : null}
      <ErrorNotice error={error} />
      <div className="flex items-center gap-2">
        <button type="submit" className="btn" disabled={pending}>
          {pending ? "Renaming…" : "Rename"}
        </button>
        {pinned ? (
          <button
            type="button"
            className="btn"
            disabled={pending}
            title="The player's own name takes over again from their next match"
            onClick={async () => {
              setDone(false);
              await attempt(onUnpin);
            }}
          >
            Unpin name
          </button>
        ) : null}
        {done ? <span role="status">Renamed.</span> : null}
      </div>
    </form>
  );
}
