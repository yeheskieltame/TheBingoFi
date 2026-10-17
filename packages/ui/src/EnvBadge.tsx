/**
 * "STAGING" pinned to the top of every non-production Vercel deployment (staging and PR previews, which all talk to
 * the staging API), so nobody takes test data for the live game. Vercel sets NEXT_PUBLIC_VERCEL_ENV; unset locally.
 */
// Next inlines NEXT_PUBLIC_* at build time; this package has no Node types.
declare const process: { readonly env: Readonly<Record<string, string | undefined>> };

export function EnvBadge() {
  if (process.env.NEXT_PUBLIC_VERCEL_ENV !== "preview") return null;
  return (
    <div
      style={{
        position: "fixed",
        top: 0,
        left: "50%",
        transform: "translateX(-50%)",
        zIndex: 2147483647,
        pointerEvents: "none",
        padding: "2px 10px",
        borderRadius: "0 0 6px 6px",
        background: "#f59e0b",
        color: "#1a1206",
        font: "700 11px/1.4 system-ui, sans-serif",
        letterSpacing: "0.12em",
      }}
    >
      STAGING
    </div>
  );
}
