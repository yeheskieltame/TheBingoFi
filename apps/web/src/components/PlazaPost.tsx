"use client";

import { useState } from "react";
import type { PlazaAttachment, PlazaMessage } from "@thebingofi/protocol";
import { LuMessageCircle } from "react-icons/lu";

import PlazaAttachmentCard from "@/components/PlazaAttachmentCard";
import PlazaAvatar from "@/components/PlazaAvatar";
import PlazaComposer from "@/components/PlazaComposer";
import PlazaReply from "@/components/PlazaReply";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import { relativeTime } from "@/lib/relativeTime";
import type { SkillTier } from "@/lib/skillTier";
import PlayerLink from "@/components/PlayerLink";
import MessageActions, { type Moderation } from "@/components/clubhouse/MessageActions";

/** "Top 2 replies" before collapsing the rest behind "See N more replies". */
const VISIBLE_REPLIES = 2;

export interface PlazaPostProps {
  readonly post: PlazaMessage;
  /** Oldest -> newest, from lib/plazaThreads.ts's groupPlazaThreads. */
  readonly replies: readonly PlazaMessage[];
  readonly skillName: (skillId: number) => string;
  readonly skillTier: (skillId: number) => SkillTier | undefined;
  /** GET /metadata/:id.json's `image` per skillId - see app/clubhouse/page.tsx's `skillImage`, PlazaAttachmentCard. */
  readonly skillImage: (skillId: number) => string | undefined;
  /** Current visitor's nickname - empty string when none is set yet (guest who hasn't filled the field, see app/clubhouse/page.tsx point 4: the feed itself still renders, only composing is gated). */
  readonly nickname: string;
  /** hooks/usePlaza.ts's `sending` - passed through to the inline reply composer. */
  readonly sending: boolean;
  /** Fires with the reply's (trimmed text, attachment?) - the caller already knows which post this is (closed over `post.id` in app/clubhouse/page.tsx) and calls usePlaza's `reply`; resolves whether the server took it. */
  readonly onReply: (text: string, attachment?: PlazaAttachment) => Promise<boolean>;
  readonly moderation: Moderation;
}

/**
 * One top-level Clubhouse (née Plaza) post card (docs/social-growth.mdx) - X-style: avatar,
 * nickname, relative time, text, optional attachment card (skill/result/
 * board, see PlazaAttachmentCard), then a "Balas" action row with the reply
 * count. Clicking Balas opens an inline PlazaComposer (no navigation)
 * rather than a separate page - replies render below, indented with a
 * single continuous connector line down the whole thread. The inline reply
 * composer never gets an attach menu (see PlazaComposer's doc) - only the
 * top-of-feed composer can attach.
 */
export default function PlazaPost({
  post,
  replies,
  skillName,
  skillTier,
  skillImage,
  nickname,
  sending,
  onReply,
  moderation,
}: PlazaPostProps) {
  const locale = useLocale();
  const t = strings[locale].clubhouse;
  const [replying, setReplying] = useState(false);
  const [expanded, setExpanded] = useState(false);

  const visibleReplies = expanded ? replies : replies.slice(0, VISIBLE_REPLIES);
  const hiddenCount = replies.length - visibleReplies.length;

  async function handleReplySubmit(text: string, attachment?: PlazaAttachment): Promise<boolean> {
    const ok = await onReply(text, attachment);
    if (ok) setReplying(false);
    return ok;
  }

  // A reply whose post is gone (hidden, or aged out of history) shows on its own; it can't take replies.
  const canReply = post.replyTo === undefined;

  return (
    <li className="px-4 py-5 sm:px-6">
      <div className="flex gap-3">
        <PlazaAvatar nickname={post.nickname} className="size-9 shrink-0 text-xs sm:size-10 sm:text-sm" />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <PlayerLink nickname={post.nickname} wallet={post.wallet} className="font-display font-bold text-cream" />
            <span className="text-xs text-cream-muted">
              {relativeTime(post.at, {
                justNow: t.timeJustNow,
                minuteSuffix: t.timeMinuteSuffix,
                hourSuffix: t.timeHourSuffix,
                yesterday: t.timeYesterday,
                daySuffix: t.timeDaySuffix,
              })}
            </span>
          </div>

          <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-cream/85">{post.text}</p>

          {post.attachment && (
            <PlazaAttachmentCard
              attachment={post.attachment}
              skillName={skillName}
              skillTier={skillTier}
              skillImage={skillImage}
            />
          )}

          <div className="mt-3 flex items-center gap-4 text-xs text-cream-muted">
            {canReply && (
              <button
                type="button"
                onClick={() => setReplying((value) => !value)}
                aria-expanded={replying}
                className="inline-flex items-center gap-1.5 transition-colors hover:text-cream"
              >
                <LuMessageCircle aria-hidden className="size-4" />
                {t.replyAction}
                {replies.length > 0 && <span className="tabular-nums">{replies.length}</span>}
              </button>
            )}
            <MessageActions message={post} moderation={moderation} />
          </div>

          {replying &&
            (nickname ? (
              <div className="mt-3">
                <PlazaComposer
                  nickname={nickname}
                  placeholder={t.replyPlaceholder}
                  submitLabel={t.send}
                  sending={sending}
                  onSubmit={handleReplySubmit}
                  compact
                  autoFocus
                  onCancel={() => setReplying(false)}
                  cancelLabel={t.cancelReply}
                />
              </div>
            ) : (
              <p className="mt-3 text-xs text-cream-muted">{t.replyNicknamePrompt}</p>
            ))}

          {visibleReplies.length > 0 && (
            <ul className="mt-3 space-y-3 border-l border-cream/15 pl-3.5">
              {visibleReplies.map((reply) => (
                <PlazaReply
                  key={reply.id}
                  reply={reply}
                  moderation={moderation}
                  skillName={skillName}
                  skillTier={skillTier}
                  skillImage={skillImage}
                />
              ))}
            </ul>
          )}

          {hiddenCount > 0 && (
            <button
              type="button"
              onClick={() => setExpanded(true)}
              className="mt-2 text-xs font-semibold text-gold transition-colors hover:text-cream"
            >
              {t.viewMoreRepliesPrefix}
              {hiddenCount}
              {t.viewMoreRepliesSuffix}
            </button>
          )}

          {expanded && replies.length > VISIBLE_REPLIES && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              className="mt-2 block text-xs font-semibold text-cream-muted transition-colors hover:text-cream"
            >
              {t.hideReplies}
            </button>
          )}
        </div>
      </div>
    </li>
  );
}
