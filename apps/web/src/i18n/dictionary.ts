/**
 * A locale dictionary is keyed by the English source text.
 *
 * A missing entry falls back to the key itself, so a partly translated locale
 * still shows English instead of breaking. Placeholders use `{name}` and are
 * filled by `translate`.
 */
export type Dictionary = Readonly<Record<string, string>>;
