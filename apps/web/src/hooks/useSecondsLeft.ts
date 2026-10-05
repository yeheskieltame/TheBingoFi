"use client";

import { useEffect, useState } from "react";
import { secondsLeft } from "@/lib/countdown";

/** Live countdown to a server deadline (epoch ms); null when there is none. */
export function useSecondsLeft(deadline: number | undefined): number | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (deadline === undefined) return;
    const timer = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(timer);
  }, [deadline]);
  return secondsLeft(deadline, now);
}
