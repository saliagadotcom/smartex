import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import { useMemo } from "react";
import { createTranslator, detectLocale, type Locale, type Translator } from "./locale.ts";

export * from "./locale.ts";

/** Read once when the page loads. A language change reloads the tab. */
export const localeAtom: Atom.Atom<Locale> = Atom.make(() => detectLocale());

export function useI18n(): { readonly locale: Locale; readonly t: Translator } {
  const locale = useAtomValue(localeAtom);
  const t = useMemo(() => createTranslator(locale), [locale]);
  return { locale, t };
}
