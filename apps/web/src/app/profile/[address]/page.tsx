import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isAddress } from "viem";

import ProfileView from "@/components/ProfileView";
import { truncateAddress } from "@/lib/chain";

interface ProfilePageProps {
  readonly params: Promise<{ readonly address: string }>;
}

/**
 * Public shareable profile (docs/social-growth.mdx: "/profile/<address> — on-chain
 * skill collection ... every share is free acquisition (K-factor)"). Kept as
 * a Server Component (async, awaits `params`) so `generateMetadata` can run -
 * the Metadata API only works from Server Components (see Next's
 * generateMetadata docs). The actual on-chain reads + share buttons need
 * browser APIs (viem hooks, `window`/`navigator`), so they live in the
 * Client Component below, per Next's recommended "Server Component page +
 * Client Component body" split.
 */
export async function generateMetadata({ params }: ProfilePageProps): Promise<Metadata> {
  const { address } = await params;
  if (!isAddress(address)) {
    return { title: "Profile not found · TheBingoFi" };
  }

  // Metadata is rendered on the server without access to the player's locale,
  // so it uses the app's default language (EN) — this is also what shows up
  // as the preview when shared.
  const short = truncateAddress(address);
  const title = `${short}'s collection · TheBingoFi`;
  const description = `${short}'s Skill & Skin NFT collection on TheBingoFi. Strategic bingo — web2 gameplay, web3 ownership.`;

  return {
    title,
    description,
    openGraph: { title, description, type: "profile" },
    twitter: { card: "summary", title, description },
  };
}

export default async function ProfilePage({ params }: ProfilePageProps) {
  const { address } = await params;
  if (!isAddress(address)) notFound();

  return <ProfileView address={address} />;
}
