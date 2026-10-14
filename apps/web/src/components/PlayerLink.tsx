import Link from "next/link";

/** A player's name: a link to their public profile when they linked a wallet, plain text for a guest. */
export default function PlayerLink({
  nickname,
  wallet,
  className = "",
}: {
  readonly nickname: string;
  readonly wallet?: string;
  readonly className?: string;
}) {
  if (!wallet) return <span className={className}>{nickname}</span>;
  return (
    <Link href={`/profile/${wallet}`} className={`${className} hover:text-gold-bright hover:underline`}>
      {nickname}
    </Link>
  );
}
