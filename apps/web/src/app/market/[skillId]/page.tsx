import { notFound } from "next/navigation";

import SkillCodexView from "@/components/SkillCodexView";
import { parseSkillIdParam } from "@/lib/skillIdParam";

interface Props {
  readonly params: Promise<{ skillId: string }>;
}

/**
 * A skill's own page - its "codex entry" (spec 2026-09-05 §1), deep-linkable
 * and shareable at `/market/<on-chain skill id>`.
 *
 * Kept a Server Component (async, awaits `params` - Next 16) purely so
 * `generateMetadata` can run: the Metadata API only works from Server
 * Components. Everything the page actually shows is on-chain/off-chain data
 * read in the browser, so the body is the Client Component below - the same
 * "Server Component page + Client Component body" split
 * `app/profile/[address]/page.tsx` uses.
 *
 * There is deliberately no `generateStaticParams`: skill ids grow with every
 * drop (spec §5), so the route stays dynamic and a brand-new id gets a
 * working page the moment it is registered on chain.
 */
export async function generateMetadata({ params }: Props) {
  const { skillId } = await params;
  const id = parseSkillIdParam(skillId);
  // Metadata renders on the server without the player's locale, so it uses
  // the app's default language (EN) - the same rule the public profile
  // page's title follows.
  return { title: id === null ? "Skill Codex" : `Skill #${id} — Codex` };
}

export default async function SkillCodexPage({ params }: Props) {
  const { skillId } = await params;
  const id = parseSkillIdParam(skillId);
  if (id === null) notFound();
  return <SkillCodexView skillId={id} />;
}
