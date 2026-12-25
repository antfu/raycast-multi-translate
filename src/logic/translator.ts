import googleTranslate from "@iamtraction/google-translate"
import { getPreferenceValues } from "@raycast/api"
import { LRUCache } from "lru-cache"
import type { LanguageCode } from "../data/languages"
import type { TranslateResult } from "../types"

export const AUTO_DETECT = "auto"

const cache = new LRUCache<string, TranslateResult>({
  max: 1000,
})

export class TranslateError extends Error {
  constructor(message?: string | Error, name?: string) {
    if (message instanceof Error) {
      super(message.message)
      this.name = name || message.name
    } else {
      super(message)
      this.name = name || this.name
    }
  }
}

const DEEPL_TARGET_LANG_MAP: Partial<Record<LanguageCode, string>> = {
  "en": "EN-US",
  "pt": "PT-PT",
  "zh-CN": "ZH-HANS",
  "zh-TW": "ZH-HANT",
  "no": "NB",
}

const DEEPL_SOURCE_LANG_MAP: Partial<Record<LanguageCode, string>> = {
  "zh-CN": "ZH",
  "zh-TW": "ZH",
  "no": "NB",
}

const DEEPL_TO_APP_LANG: Record<string, LanguageCode> = {
  EN: "en",
  ZH: "zh-CN",
  PT: "pt",
  NB: "no",
}

function mapToDeepLSource(code: LanguageCode): string {
  return DEEPL_SOURCE_LANG_MAP[code] || code.split("-")[0].toUpperCase()
}

function mapToDeepLTarget(code: LanguageCode): string {
  return DEEPL_TARGET_LANG_MAP[code] || code.split("-")[0].toUpperCase()
}

function mapFromDeepLDetected(detected: string | undefined, fallback: LanguageCode): LanguageCode {
  if (!detected)
    return fallback
  const upper = detected.toUpperCase()
  if (DEEPL_TO_APP_LANG[upper])
    return DEEPL_TO_APP_LANG[upper]
  return upper.toLowerCase() as LanguageCode
}

async function deeplTranslate(
  text: string,
  from: LanguageCode,
  to: LanguageCode,
  apiKey: string,
): Promise<TranslateResult> {
  const trimmedKey = apiKey.trim()
  if (!trimmedKey) {
    throw new TranslateError("Please configure your DeepL API key in extension preferences.", "Missing DeepL API Key")
  }

  const endpoint = trimmedKey.endsWith(":fx")
    ? "https://api-free.deepl.com/v2/translate"
    : "https://api.deepl.com/v2/translate"

  const body: Record<string, unknown> = {
    text: [text],
    target_lang: mapToDeepLTarget(to),
  }
  if (from !== AUTO_DETECT) {
    body.source_lang = mapToDeepLSource(from)
  }

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Authorization": `DeepL-Auth-Key ${trimmedKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    if (response.status === 403) {
      throw new TranslateError("Invalid DeepL API key. Please check your key in preferences.", "DeepL Auth Error")
    }
    if (response.status === 456) {
      throw new TranslateError("DeepL character quota exceeded.", "DeepL Quota Exceeded")
    }
    if (response.status === 429) {
      throw new TranslateError("Please try again later.", "Too many requests")
    }
    throw new TranslateError(`DeepL API error (${response.status}): ${response.statusText}`, "DeepL Error")
  }

  const data = await response.json() as {
    translations?: Array<{ text: string; detected_source_language?: string }>
  }
  const first = data.translations?.[0]
  if (!first) {
    throw new TranslateError("Empty response from DeepL API.", "DeepL Error")
  }

  return {
    original: text,
    translated: first.text,
    from: from === AUTO_DETECT ? mapFromDeepLDetected(first.detected_source_language, from) : from,
    to,
  }
}

export async function translate(text: string, from: LanguageCode, to: LanguageCode): Promise<TranslateResult> {
  if (!text) {
    return {
      original: text,
      translated: "",
      from,
      to,
    }
  }

  const prefs = getPreferenceValues<{ provider?: string; deeplApiKey?: string }>()
  const provider = prefs.provider || (prefs.deeplApiKey?.trim() ? "deepl" : "google")
  const key = `${provider}:${from}:${to}:${text}`
  const cached = cache.get(key)
  if (cached)
    return cached

  try {
    let result: TranslateResult
    if (provider === "deepl") {
      result = await deeplTranslate(text, from, to, prefs.deeplApiKey || "")
    } else {
      const translated = await googleTranslate(text, {
        from,
        to,
      })

      result = {
        original: text,
        translated: translated.text,
        from: translated?.from?.language?.didYouMean
          ? from
          : translated?.from?.language?.iso as LanguageCode,
        to,
      }
    }
    cache.set(key, result)
    return result
  } catch (err) {
    if (err instanceof TranslateError)
      throw err
    if (err instanceof Error) {
      switch (err.name) {
        case "TooManyRequestsError":
          throw new TranslateError("Please try again later.", "Too many requests")
        default:
          throw new TranslateError(err)
      }
    }
    throw err
  }
}

export async function translateAll(text: string, from: LanguageCode = "auto", languages: LanguageCode[]) {
  if (!text)
    return []

  const result = (await Promise.all(languages.map(async to => translate(text, from, to)))).filter(i => i.translated)

  const fromLangs = new Set(result.map(i => i.from))
  const singleSource = fromLangs.size === 1
  if (singleSource)
    return result.filter(i => i.from !== i.to && i.translated.trim().toLowerCase() !== i.original.trim().toLowerCase())
  return result
}
