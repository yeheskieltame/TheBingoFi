"use client";

export interface AmountStepperProps {
  readonly id: string;
  readonly label: string;
  readonly value: number;
  readonly max: number;
  readonly disabled?: boolean;
  readonly onChange: (amount: number) => void;
}

/**
 * Dumb: purchase-amount picker. The native `input[type=number]` spinner is
 * too small to tap and looks different in every browser, so the −/+ buttons
 * are custom-built; the input stays `type=number` so the numeric keyboard on
 * phones and manual typing both keep working.
 *
 * Clamping lives here (1..max) so callers don't have to repeat the same rule
 * in /market and in the detail dialog.
 */
export default function AmountStepper({ id, label, value, max, disabled, onChange }: AmountStepperProps) {
  const clamp = (next: number) => Math.min(Math.max(1, next), Math.max(1, max));

  return (
    /* A WELL, not a bordered box: the stepper insets into the card it sits on
       (spec 2026-09-04 §1), same as NicknameField's input. */
    <div className="flex items-center overflow-hidden rounded-full bg-hall-deep">
      <button
        type="button"
        aria-label={`${label} −`}
        disabled={disabled || value <= 1}
        onClick={() => onChange(clamp(value - 1))}
        className="grid size-8 place-items-center font-display text-base font-bold text-cream-muted transition-colors hover:text-cream disabled:cursor-not-allowed disabled:opacity-25"
      >
        −
      </button>

      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="numeric"
        min={1}
        max={Math.max(1, max)}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(clamp(Number(event.target.value) || 1))}
        /* appearance-none: the native spinner is disabled, the −/+ buttons above are used instead. */
        className="w-9 [appearance:textfield] bg-transparent text-center font-display text-sm font-bold text-cream outline-none disabled:opacity-40 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
      />

      <button
        type="button"
        aria-label={`${label} +`}
        disabled={disabled || value >= max}
        onClick={() => onChange(clamp(value + 1))}
        className="grid size-8 place-items-center font-display text-base font-bold text-cream-muted transition-colors hover:text-cream disabled:cursor-not-allowed disabled:opacity-25"
      >
        +
      </button>
    </div>
  );
}
