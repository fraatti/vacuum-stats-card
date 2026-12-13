import en from "./en.json";
import fi from "./fi.json";

/** Add a language: create `<code>.json` with the same keys as en.json and list it here. */
const LANGUAGES: Record<string, unknown> = { en, fi };

export type Localize = (key: string, vars?: Record<string, string | number>) => string;

function lookup(dict: unknown, key: string): string | undefined {
  let cur: unknown = dict;
  for (const part of key.split(".")) {
    if (cur && typeof cur === "object" && part in (cur as Record<string, unknown>)) {
      cur = (cur as Record<string, unknown>)[part];
    } else return undefined;
  }
  return typeof cur === "string" ? cur : undefined;
}

export function languageOf(lang: string | undefined): string {
  const code = (lang ?? "en").toLowerCase().split(/[-_]/)[0]!;
  return code in LANGUAGES ? code : "en";
}

export function localizer(lang: string | undefined): Localize {
  const dict = LANGUAGES[languageOf(lang)];
  return (key, vars) => {
    let s = lookup(dict, key) ?? lookup(en, key) ?? key;
    if (vars) for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
    return s;
  };
}

export const SUPPORTED_LANGUAGES = Object.keys(LANGUAGES);
