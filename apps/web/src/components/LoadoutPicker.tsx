import { useLocale } from "@thebingofi/i18n/react";
import type { SkillCatalogEntry } from "@/hooks/useSkillCatalog";
import { strings } from "@/i18n";

const MAX_LOADOUT_SIZE = 2;

export interface LoadoutPickerProps {
  readonly catalog: readonly SkillCatalogEntry[];
  readonly ownedSkillIds: ReadonlySet<number>;
  /** In-progress selection (before onSave commits it via loadout:set) - see /play/match's page.tsx. */
  readonly selected: readonly number[];
  /** Already-saved loadout for the viewer, from LobbyView.players[].loadout, if any. */
  readonly savedLoadout: readonly number[] | undefined;
  readonly catalogLoading: boolean;
  readonly catalogError: string | null;
  /** The first ownership read is still in flight. */
  readonly ownershipLoading: boolean;
  readonly ownershipError: string | null;
  readonly saving: boolean;
  readonly onToggle: (skillId: number) => void;
  readonly onSave: () => void;
  readonly onRetryCatalog: () => void;
  readonly onRetryOwnership: () => void;
}

/**
 * Dumb: on-chain skill catalog + ownership as a togglable picker (max 2,
 * owned-only), plus the current saved loadout. Catalog/ownership are read
 * on-chain by /play/match's page.tsx via hooks/useSkillCatalog.ts +
 * hooks/useSkillOwnership.ts; this component only renders + toggles/saves.
 */
export default function LoadoutPicker({
  catalog,
  ownedSkillIds,
  selected,
  savedLoadout,
  catalogLoading,
  catalogError,
  ownershipLoading,
  ownershipError,
  saving,
  onToggle,
  onSave,
  onRetryCatalog,
  onRetryOwnership,
}: LoadoutPickerProps) {
  const locale = useLocale();
  const t = strings[locale].play.lobby;
  // Typed as Record<string, string> (rather than the literal 5-key object
  // TS would otherwise infer) so it can be indexed by an arbitrary
  // effectType string below.
  const effectNames: Record<string, string> = strings[locale].play.skills.effectNames;

  if (catalogLoading) return <p className="text-sm text-ice/55">{t.loadoutCatalogLoading}</p>;
  if (catalogError) {
    return (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className="text-sm text-red-300">
          {t.loadoutCatalogError}
        </p>
        <RetryButton label={t.loadoutRetry} onClick={onRetryCatalog} />
      </div>
    );
  }

  const owned = catalog.filter((entry) => ownedSkillIds.has(entry.skillId));

  return (
    <div className="space-y-3 rounded-2xl border border-white/10 bg-night/50 p-3">
      <h3 className="font-display text-sm font-bold text-frost">
        {t.loadoutPickerTitle} ({selected.length}/{MAX_LOADOUT_SIZE})
      </h3>

      {savedLoadout && savedLoadout.length > 0 && (
        <p className="text-xs text-frost/70">
          {t.loadoutSaved}:{" "}
          {savedLoadout
            .map((id) => effectNames[catalog.find((c) => c.skillId === id)?.effectType ?? ""] ?? id)
            .join(", ")}
        </p>
      )}

      {/* "You own nothing" only once ownership has actually been read. */}
      {owned.length === 0 && ownershipError ? (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-xs text-red-300">
            {t.loadoutOwnershipError}
          </p>
          <RetryButton label={t.loadoutRetry} onClick={onRetryOwnership} />
        </div>
      ) : owned.length === 0 && ownershipLoading ? (
        <p className="text-xs text-ice/55">{t.loadoutOwnershipLoading}</p>
      ) : owned.length === 0 ? (
        <p className="text-xs text-ice/55">{t.loadoutNoneOwned}</p>
      ) : (
        <ul className="flex flex-wrap gap-2">
          {owned.map((entry) => {
            const isSelected = selected.includes(entry.skillId);
            const disabled = !entry.active || (!isSelected && selected.length >= MAX_LOADOUT_SIZE);
            return (
              <li key={entry.skillId}>
                <button
                  type="button"
                  aria-pressed={isSelected}
                  disabled={disabled || saving}
                  onClick={() => onToggle(entry.skillId)}
                  className={`rounded-xl border px-3 py-2 text-left text-xs transition-all ${
                    isSelected
                      ? "-translate-y-0.5 border-frost bg-frost text-glacier-ink shadow-lg shadow-frost/20"
                      : "border-white/12 bg-white/6 text-frost/85 hover:border-white/30 hover:bg-white/12"
                  } disabled:cursor-not-allowed disabled:opacity-30`}
                >
                  <div className="font-display font-bold">{effectNames[entry.effectType] ?? entry.effectType}</div>
                  <div className="opacity-60">
                    #{entry.skillId} · {entry.charges}x · rarity {entry.rarity}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <button
        type="button"
        onClick={onSave}
        disabled={saving}
        className="rounded-full bg-glacier-deep px-5 py-2 font-display text-sm font-bold text-frost transition-colors hover:bg-glacier disabled:cursor-not-allowed disabled:opacity-30"
      >
        {saving ? t.loadoutSaving : t.loadoutSave}
      </button>
    </div>
  );
}

function RetryButton({ label, onClick }: { readonly label: string; readonly onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-full border border-white/15 px-3 py-1 font-display text-xs font-bold text-frost transition-colors hover:border-white/30 hover:bg-white/10"
    >
      {label}
    </button>
  );
}
