/**
 * Structural key parity between two translation objects: same keys, same
 * nesting, string leaves (or same-length string-array leaves, e.g. a codex
 * entry's `howTo`/`strengths` steps) in the same places. Tests call it in
 * both directions (missing keys one way are extra keys the other) so a new
 * English string cannot ship without its Korean twin, and a stale Korean key
 * cannot linger after the English one is deleted.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isStringArray(value: unknown): value is readonly string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function collect(base: Record<string, unknown>, other: Record<string, unknown>, path: string): string[] {
  const problems: string[] = [];
  const at = (key: string) => (path ? `${path}.${key}` : key);

  for (const [key, baseValue] of Object.entries(base)) {
    if (!(key in other)) {
      problems.push(`missing: ${at(key)}`);
      continue;
    }
    const otherValue = other[key];
    if (typeof baseValue === "string") {
      if (typeof otherValue !== "string") problems.push(`type mismatch: ${at(key)} (expected a string)`);
      continue;
    }
    if (isStringArray(baseValue)) {
      if (!isStringArray(otherValue)) {
        problems.push(`type mismatch: ${at(key)} (expected an array of strings)`);
      } else if (otherValue.length !== baseValue.length) {
        problems.push(`array length mismatch: ${at(key)} (expected ${baseValue.length}, got ${otherValue.length})`);
      }
      continue;
    }
    if (isRecord(baseValue)) {
      if (!isRecord(otherValue)) {
        problems.push(`type mismatch: ${at(key)} (expected an object)`);
        continue;
      }
      problems.push(...collect(baseValue, otherValue, at(key)));
      continue;
    }
    problems.push(`unsupported value: ${at(key)} (only strings, string arrays, and plain objects are translatable)`);
  }

  for (const key of Object.keys(other)) {
    if (!(key in base)) problems.push(`extra: ${at(key)}`);
  }

  return problems;
}

export function assertKeyParity(base: object, other: object, path = ""): void {
  const problems = collect(base as Record<string, unknown>, other as Record<string, unknown>, path);
  if (problems.length > 0) {
    throw new Error(`translation key parity failed (${problems.length}):\n  ${problems.join("\n  ")}`);
  }
}
