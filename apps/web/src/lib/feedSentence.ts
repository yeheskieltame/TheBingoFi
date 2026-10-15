export type TemplateValues = Readonly<Record<string, string | number>>;

/** Fills `{key}` placeholders in one pass; unknown ones (like `{name}`) stay, and a filled-in value is never read as a placeholder. */
export function fill(template: string, values: TemplateValues): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

/**
 * A feed card's sentence, split around its `{name}` link (components/clubhouse/ActivityFeed.tsx).
 * The template is split BEFORE it is filled, so an opponent or club literally named "{name}"
 * can't cut the sentence short.
 */
export function aroundName(template: string, values: TemplateValues): readonly [before: string, after: string] {
  const at = template.indexOf("{name}");
  if (at < 0) return [fill(template, values), ""];
  return [fill(template.slice(0, at), values), fill(template.slice(at + "{name}".length), values)];
}
