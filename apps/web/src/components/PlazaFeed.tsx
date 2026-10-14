import type { PlazaAttachment } from "@thebingofi/protocol";
import Image from "next/image";

import GiltFrame from "@/components/ornament/GiltFrame";
import PlazaPost from "@/components/PlazaPost";
import { useLocale } from "@thebingofi/i18n/react";
import { strings } from "@/i18n";
import type { PlazaThread } from "@/lib/plazaThreads";
import type { SkillTier } from "@/lib/skillTier";
import type { Moderation } from "@/components/clubhouse/MessageActions";
import { muteKey } from "@/hooks/useMutedPlayers";

export interface PlazaFeedProps {
  /** lib/plazaThreads.ts's groupPlazaThreads(messages) - newest post first, replies oldest -> newest. */
  readonly threads: readonly PlazaThread[];
  /** Resolves a skillId (a `kind: "skill"` attachment's skillId) to a display name - falls back to "Skill #<id>" if the catalog hasn't loaded that id (yet). */
  readonly skillName: (skillId: number) => string;
  readonly skillTier: (skillId: number) => SkillTier | undefined;
  /** GET /metadata/:id.json's `image` per skillId - see app/clubhouse/page.tsx's `skillImage`. */
  readonly skillImage: (skillId: number) => string | undefined;
  /** Current visitor's nickname, "" when not set yet - threaded down to each PlazaPost so its inline reply composer can gate itself (see app/clubhouse/page.tsx point 4). */
  readonly nickname: string;
  readonly sending: boolean;
  readonly onReply: (parentId: string, text: string, attachment?: PlazaAttachment) => Promise<boolean>;
  readonly moderation: Moderation;
  /** muteKey()s of players this browser muted - their posts and replies are left out. */
  readonly muted: ReadonlySet<string>;
}

/**
 * X-style feed body for /clubhouse (docs/social-growth.mdx; née /plaza): one card per top-level
 * post (PlazaPost), each carrying its own replies. Replaces the old flat,
 * fixed-height auto-scrolled chat list (previously PlazaMessageList) -
 * newest post is first, so the feed is normal page flow (the page itself
 * scrolls), not a boxed chat window.
 */
export default function PlazaFeed({
  threads,
  skillName,
  skillTier,
  skillImage,
  nickname,
  sending,
  onReply,
  moderation,
  muted,
}: PlazaFeedProps) {
  const locale = useLocale();
  const t = strings[locale].clubhouse;

  const shown = threads
    .filter((thread) => !muted.has(muteKey(thread.post)))
    .map((thread) => ({ ...thread, replies: thread.replies.filter((reply) => !muted.has(muteKey(reply))) }));

  if (shown.length === 0) {
    return (
      <div className="relative flex flex-col items-center gap-3 rounded-3xl bg-card px-6 py-16 text-center card-lit">
        {/* An empty feed is ONE card, so it can carry the full frame - the
            populated feed below is a list, and gilds each post with the
            hairline instead (spec 2026-09-04 §2's pressure valve). */}
        <GiltFrame className="rounded-3xl" />
        <Image
          src="/images/mascot.webp"
          alt=""
          width={140}
          height={140}
          className="drop-shadow-[0_10px_24px_rgb(0_0_0/0.6)]"
        />
        <p className="font-display text-base font-bold text-cream">{t.emptyFeedTitle}</p>
        <p className="max-w-xs text-sm text-cream-muted">{t.emptyHistory}</p>
      </div>
    );
  }

  // One gilt-edged panel, posts parted by hairlines - a framed card per post
  // stacked down an endless scroll read as a pile of boxes.
  return (
    <div className="relative rounded-3xl bg-card card-lit">
      <GiltFrame corners={false} className="rounded-3xl" />
      <ul className="divide-y divide-gold/12">
        {shown.map((thread) => (
          <PlazaPost
            key={thread.post.id}
            post={thread.post}
            replies={thread.replies}
            skillName={skillName}
            skillTier={skillTier}
            skillImage={skillImage}
            nickname={nickname}
            sending={sending}
            onReply={(text, attachment) => onReply(thread.post.id, text, attachment)}
            moderation={moderation}
          />
        ))}
      </ul>
    </div>
  );
}
