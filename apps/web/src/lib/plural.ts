/**
 * A count's two dictionary forms. English inflects ("1 win" / "2 wins");
 * Korean counters do not, so ko.ts repeats the same template in both.
 */
export interface CountForms {
  readonly one: string;
  readonly other: string;
}

/** The template for `count`, with every `{count}` filled in; other placeholders are left for the caller. */
export function countText(forms: CountForms, count: number): string {
  return (count === 1 ? forms.one : forms.other).replaceAll("{count}", String(count));
}
