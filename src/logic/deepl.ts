import type { LanguageCode } from '../data/languages'

/**
 * Target languages supported by DeepL, mapped from the language codes used by this extension.
 * @see https://developers.deepl.com/docs/getting-started/supported-languages
 */
const DEEPL_TARGET: Partial<Record<LanguageCode, string>> = {
  'ar': 'AR',
  'bg': 'BG',
  'cs': 'CS',
  'da': 'DA',
  'de': 'DE',
  'el': 'EL',
  'en': 'EN-US',
  'es': 'ES',
  'et': 'ET',
  'fi': 'FI',
  'fr': 'FR',
  'he': 'HE',
  'hu': 'HU',
  'id': 'ID',
  'it': 'IT',
  'ja': 'JA',
  'ko': 'KO',
  'lt': 'LT',
  'lv': 'LV',
  'no': 'NB',
  'nl': 'NL',
  'pl': 'PL',
  'pt': 'PT-BR',
  'ro': 'RO',
  'ru': 'RU',
  'sk': 'SK',
  'sl': 'SL',
  'sv': 'SV',
  'th': 'TH',
  'tr': 'TR',
  'uk': 'UK',
  'vi': 'VI',
  'zh-CN': 'ZH-HANS',
  'zh-TW': 'ZH-HANT',
}

/**
 * Source languages use the base code, without the regional variant.
 */
function toDeepLSource(code: LanguageCode): string | undefined {
  const target = DEEPL_TARGET[code]
  return target?.split('-')[0]
}

const FROM_DEEPL: Record<string, LanguageCode> = {
  NB: 'no',
  ZH: 'zh-CN',
}

function fromDeepLSource(code: string | undefined, fallback: LanguageCode): LanguageCode {
  if (!code)
    return fallback
  const upper = code.toUpperCase()
  if (FROM_DEEPL[upper])
    return FROM_DEEPL[upper]
  return upper.toLowerCase() as LanguageCode
}

/**
 * Whether DeepL can translate between the two languages.
 * `auto` is always accepted as a source.
 */
export function isDeepLSupported(from: LanguageCode, to: LanguageCode) {
  if (!DEEPL_TARGET[to])
    return false
  return from === 'auto' || !!toDeepLSource(from)
}

/**
 * Free API keys end with `:fx` and must use the free endpoint.
 */
export function getDeepLEndpoint(apiKey: string) {
  return apiKey.trim().endsWith(':fx')
    ? 'https://api-free.deepl.com/v2/translate'
    : 'https://api.deepl.com/v2/translate'
}

export class DeepLError extends Error {
  constructor(message: string, name: string) {
    super(message)
    this.name = name
  }
}

interface DeepLResponse {
  translations?: {
    detected_source_language?: string
    text: string
  }[]
}

export async function translateWithDeepL(
  text: string,
  from: LanguageCode,
  to: LanguageCode,
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ text: string, from: LanguageCode }> {
  const targetLang = DEEPL_TARGET[to]
  if (!targetLang)
    throw new DeepLError(`DeepL does not support ${to}`, 'Unsupported language')

  const body: Record<string, unknown> = {
    text: [text],
    target_lang: targetLang,
  }
  if (from !== 'auto') {
    const sourceLang = toDeepLSource(from)
    if (!sourceLang)
      throw new DeepLError(`DeepL does not support ${from}`, 'Unsupported language')
    body.source_lang = sourceLang
  }

  const response = await fetchImpl(getDeepLEndpoint(apiKey), {
    method: 'POST',
    headers: {
      'Authorization': `DeepL-Auth-Key ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    switch (response.status) {
      case 403:
        throw new DeepLError('check your DeepL API key in the extension preferences', 'Invalid DeepL API key')
      case 429:
        throw new DeepLError('please try again later', 'Too many requests')
      case 456:
        throw new DeepLError('your DeepL character quota for this billing period is used up', 'DeepL quota exceeded')
      default:
        throw new DeepLError(`request failed with status ${response.status}`, 'DeepL error')
    }
  }

  const data = await response.json() as DeepLResponse
  const translation = data.translations?.[0]
  if (!translation)
    throw new DeepLError('the response did not contain a translation', 'DeepL error')

  return {
    text: translation.text,
    from: from === 'auto'
      ? fromDeepLSource(translation.detected_source_language, from)
      : from,
  }
}
