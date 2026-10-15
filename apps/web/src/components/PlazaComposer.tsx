"use client";

import { useId, useState, type FormEvent, type KeyboardEvent } from "react";
import type { PlazaAttachment } from "@thebingofi/protocol";
import { LuX } from "react-icons/lu";

import GiltButton from "@/components/ornament/GiltButton";
import GiltFrame from "@/components/ornament/GiltFrame";
import PlazaAvatar from "@/components/PlazaAvatar";
import PlazaBoardAttachment from "@/components/PlazaBoardAttachment";
import PlazaSkillAttachment from "@/components/PlazaSkillAttachment";
import type { SkillTier } from "@/lib/skillTier";

const MAX_LENGTH = 280;

export interface PlazaComposerSkillOption {
  readonly skillId: number;
  /** Select-option text, e.g. "Wild Daub (#3)". */
  readonly label: string;
  /** Clean display name for the live preview card - see PlazaSkillAttachment. */
  readonly name: string;
  readonly imageUrl?: string;
  readonly tier?: SkillTier;
}

export interface PlazaComposerProps {
  /** Whose avatar/initials to show while drafting - the composer itself never touches storage/identity, that's resolved by the caller (app/clubhouse/page.tsx). */
  readonly nickname: string;
  readonly placeholder: string;
  readonly submitLabel: string;
  /** True while a send is in flight (hooks/usePlaza.ts's `sending`) - disables the submit button so a double-click can't fire two posts. */
  readonly sending: boolean;
  /** Called with the trimmed text (and the attachment, if any) on submit; resolves whether the server took it - the composer clears its own draft only then. */
  readonly onSubmit: (text: string, attachment?: PlazaAttachment) => Promise<boolean>;
  /**
   * Renders the "attach a skill" dropdown when present - the main
   * top-of-feed composer passes this (docs/social-growth.mdx "Show off your skills"),
   * inline reply composers omit it to stay lightweight, matching a normal
   * X-style reply box.
   */
  readonly skillPicker?: {
    readonly label: string;
    readonly noneLabel: string;
    readonly options: readonly PlazaComposerSkillOption[];
  };
  /**
   * Renders the "attach my last board" toggle when present - the player's
   * own board from lib/storage.ts's getStoredLastBoard (saved by /play/match once
   * a match finishes, see lib/matchShare.ts). Only ever ONE candidate board
   * (the last one played), so this is a toggle, not a picker like skills.
   */
  readonly boardOption?: {
    readonly label: string;
    readonly activeLabel: string;
    readonly numbers: readonly number[];
    readonly marked: readonly number[];
  };
  /** Label for the small remove-attachment button on the preview - required whenever `skillPicker` or `boardOption` is passed. */
  readonly removeAttachmentLabel?: string;
  /** Smaller avatar/padding, no outer card chrome - used for inline replies nested inside a PlazaPost. */
  readonly compact?: boolean;
  /** Present only for the inline reply composer (PlazaPost) - the main composer never cancels itself away. */
  readonly onCancel?: () => void;
  readonly cancelLabel?: string;
  readonly autoFocus?: boolean;
  /** One-tap starters ("GG!", "Nice board!") that fill the box - quick to say, easy to keep friendly. */
  readonly quickPhrases?: readonly string[];
}

/**
 * Post/reply composer for the Clubhouse feed (docs/social-growth.mdx; née Plaza). Owns its own
 * unsent draft (`text`/`attachment`) as local, UI-only state - the same
 * carve-out web/README.md documents for Lobby's "copied" button and
 * SkillPanel's Nullify countdown: nothing here touches a socket directly,
 * it just collects input and hands the final value to `onSubmit`, which the
 * caller wires to `usePlaza`'s `send`/`reply`. This is what lets the same
 * component serve both the single top-of-feed composer AND N independent
 * inline reply composers (one per open thread) without the page having to
 * track a draft-per-thread map itself.
 *
 * `attachment` is a single discriminated-union value (skill XOR board -
 * matches the wire shape's `PlazaAttachment`, one field, never both):
 * picking a skill clears a previously-toggled board and vice versa. The
 * preview below the textarea renders with the SAME components the feed
 * uses (PlazaSkillAttachment/PlazaBoardAttachment) so what's shown before
 * sending is exactly what the post will look like after.
 */
export default function PlazaComposer({
  nickname,
  placeholder,
  submitLabel,
  sending,
  onSubmit,
  skillPicker,
  boardOption,
  removeAttachmentLabel,
  compact = false,
  onCancel,
  cancelLabel,
  autoFocus = false,
  quickPhrases,
}: PlazaComposerProps) {
  const [text, setText] = useState("");
  const [attachment, setAttachment] = useState<PlazaAttachment | undefined>(undefined);
  const textId = useId();
  const skillSelectId = useId();

  const trimmed = text.trim();
  const remaining = MAX_LENGTH - text.length;
  const selectedSkillOption =
    attachment?.kind === "skill"
      ? skillPicker?.options.find((option) => option.skillId === attachment.skillId)
      : undefined;

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || sending) return;
    // Keep the draft until the server takes it (RATE_LIMITED, PLAY_FIRST... must not lose it),
    // and don't wipe anything typed while the send was in flight.
    void onSubmit(trimmed, attachment).then((ok) => {
      if (!ok) return;
      setText((current) => (current.trim() === trimmed ? "" : current));
      setAttachment(undefined);
    });
  }

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      event.currentTarget.form?.requestSubmit();
    }
  }

  function handleInput(event: FormEvent<HTMLTextAreaElement>) {
    const el = event.currentTarget;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  }

  return (
    <form
      onSubmit={handleSubmit}
      className={compact ? "flex gap-2.5" : "relative flex gap-3 rounded-3xl bg-card p-4 card-lit sm:p-5"}
    >
      {/* GILT (spec 2026-09-04 §4): the top-of-feed composer is /clubhouse's
          primary card, so it takes the full ornate frame. The INLINE reply
          composer (`compact`) takes none - it already sits inside a framed
          post, and a frame per open reply box is exactly the "mustard" the
          spec's Risks warn about. */}
      {!compact && <GiltFrame className="rounded-3xl" />}
      <PlazaAvatar
        nickname={nickname}
        className={compact ? "size-7 text-[10px]" : "size-9 text-xs sm:size-10 sm:text-sm"}
      />

      <div className="min-w-0 flex-1 space-y-2">
        <label htmlFor={textId} className="sr-only">
          {placeholder}
        </label>
        {quickPhrases && quickPhrases.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {quickPhrases.map((phrase) => (
              <button
                key={phrase}
                type="button"
                onClick={() => setText(phrase)}
                className="rounded-full bg-hall-deep px-3 py-1 font-display text-xs font-bold text-cream-muted transition-colors hover:bg-card-raised hover:text-cream"
              >
                {phrase}
              </button>
            ))}
          </div>
        )}
        <textarea
          id={textId}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onInput={handleInput}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          maxLength={MAX_LENGTH}
          rows={compact ? 1 : 2}
          // Ref-based focus (not the `autoFocus` attribute) - same pattern as
          // Dialog.tsx's panel focus, and avoids jsx-a11y/no-autofocus.
          ref={(node) => {
            if (autoFocus) node?.focus();
          }}
          // A WELL, not a bordered box (spec 2026-09-04 §1): `bg-hall-deep`
          // sits below whatever surface the composer is on, and focus is a
          // gold ring rather than a brightened hairline.
          className="max-h-40 w-full resize-none overflow-hidden rounded-2xl bg-hall-deep px-4 py-2.5 text-sm text-cream placeholder:text-cream-muted/70 focus:outline-none focus-visible:ring-2 focus-visible:ring-gold/60"
        />

        {(skillPicker || boardOption) && (
          <div className="flex flex-wrap items-center gap-2 text-xs text-cream-muted">
            {skillPicker && (
              <>
                <label htmlFor={skillSelectId}>{skillPicker.label}</label>
                <select
                  id={skillSelectId}
                  value={attachment?.kind === "skill" ? attachment.skillId : ""}
                  onChange={(event) => {
                    const value = event.target.value;
                    setAttachment(value === "" ? undefined : { kind: "skill", skillId: Number(value) });
                  }}
                  className="rounded-full bg-hall-deep px-3 py-1 font-display text-cream"
                >
                  <option value="">{skillPicker.noneLabel}</option>
                  {skillPicker.options.map((option) => (
                    <option key={option.skillId} value={option.skillId}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </>
            )}

            {boardOption && (
              <button
                type="button"
                aria-pressed={attachment?.kind === "board"}
                onClick={() =>
                  setAttachment((prev) =>
                    prev?.kind === "board"
                      ? undefined
                      : { kind: "board", numbers: [...boardOption.numbers], marked: [...boardOption.marked] },
                  )
                }
                className={`rounded-full px-3 py-1 font-display transition-colors ${
                  attachment?.kind === "board"
                    ? // Gold, not arctic: gold flags the attached/selected state,
                      // arctic stays reserved for actions (spec 2026-09-04 §1).
                      // Cream-on-arctic now clears AA-normal (4.86:1) too, so this
                      // is a role distinction, not a contrast one.
                      "bg-gold text-hall-deep"
                    : "bg-hall-deep text-cream-muted hover:text-cream"
                }`}
              >
                {attachment?.kind === "board" ? boardOption.activeLabel : boardOption.label}
              </button>
            )}
          </div>
        )}

        {attachment && (
          <div className="relative w-fit max-w-full">
            <button
              type="button"
              onClick={() => setAttachment(undefined)}
              aria-label={removeAttachmentLabel}
              // Removing an attachment IS the destructive action here, which is
              // exactly what arctic is reserved for (spec 2026-09-04 §2).
              className="absolute right-1.5 top-1.5 z-10 grid size-6 place-items-center rounded-full bg-hall-deep/90 text-cream transition-colors hover:bg-arctic"
            >
              <LuX aria-hidden className="size-3.5" />
            </button>
            {attachment.kind === "skill" && (
              <PlazaSkillAttachment
                skillId={attachment.skillId}
                name={selectedSkillOption?.name ?? `Skill #${attachment.skillId}`}
                imageUrl={selectedSkillOption?.imageUrl}
                tier={selectedSkillOption?.tier}
              />
            )}
            {attachment.kind === "board" && (
              <PlazaBoardAttachment numbers={attachment.numbers} marked={attachment.marked} />
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-3">
          {/* Running out of characters is a nudge, not an alarm: gold, the
              same nudge tone NicknameField's hint uses. */}
          <span className={`text-[11px] tabular-nums ${remaining < 20 ? "text-gold" : "text-cream-muted"}`}>
            {remaining}
          </span>
          {onCancel && (
            <button
              type="button"
              onClick={onCancel}
              className="rounded-full px-3 py-1.5 font-display text-xs font-semibold text-cream-muted transition-colors hover:text-cream"
            >
              {cancelLabel}
            </button>
          )}
          {/* Send is the surface's primary action, so the main composer wears
              the plaque; the compact reply box keeps the quiet arctic pill so
              a thread with several open replies stays calm. Both are the same
              `<button type="submit">` with the same disabled gate - GiltButton
              forwards every prop it is given. */}
          {compact ? (
            <button
              type="submit"
              disabled={sending || !trimmed || remaining < 0}
              className="rounded-full bg-arctic px-5 py-1.5 font-display text-sm font-bold text-cream transition-colors hover:bg-arctic-deep disabled:cursor-not-allowed disabled:opacity-30 sm:px-6 sm:py-2"
            >
              {submitLabel}
            </button>
          ) : (
            <GiltButton type="submit" disabled={sending || !trimmed || remaining < 0}>
              {submitLabel}
            </GiltButton>
          )}
        </div>
      </div>
    </form>
  );
}
