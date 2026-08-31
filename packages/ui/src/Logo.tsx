import Image from "next/image";

import logo from "../assets/logo.svg";

export interface LogoProps {
  /** Rendered width and height in CSS pixels. */
  readonly size?: number;
  readonly className?: string;
}

/** Decorative brand mark. Pair it with visible text (the wordmark) for an accessible name. */
export function Logo({ size = 28, className }: LogoProps) {
  return <Image src={logo} alt="" aria-hidden width={size} height={size} priority className={className} />;
}
