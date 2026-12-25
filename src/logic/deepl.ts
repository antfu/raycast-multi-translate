import type { LanguageCode } from '../data/languages'
import type { TranslateResult } from '../types'

const deeplLanguageByCode: Record<string, string> = {
  'en': 'EN-US',
  'pt': 'PT-BR',
  'zh-CN': 'ZH',
  'zh-TW': 'ZH-TW',
}

function toDeeplLanguage(code: LanguageCode, isTarget: boolean) {
  if (code === 'auto')
    return undefined
  const mapped = deeplLanguageByCode[code] || code.toUpperCase()
  // DeepL requires a regional variant for these languages when used as target
  if (isTarget && mapped === 'EN')
    return 'EN-US'
  if (isTarget && mapped === 'PT')
    return 'PT-BR'
  return mapped
}

interface DeeplResponse {
  translations: Array<{
    detected_source_language?: string
    text: string
  }>
}

export async function deeplTranslate(
  text: string,
  from: LanguageCode,
  to: LanguageCode,
  apiKey: string,
  freeApi: boolean,
): Promise<TranslateResult> {
  const host = freeApi ? 'api-free.deepl.com' : 'api.deepl.com'
  const sourceLang = toDeeplLanguage(from, false)
  const targetLang = toDeeplLanguage(to, true)

  const body: Record<string, unknown> = {
    text: [text],
    target_lang: targetLang,
  }
  if (sourceLang)
    body.source_lang = sourceLang

  const response = await fetch(`https://${host}/v2/translate`, {
    method: 'POST',
    headers: {
      'Authorization': `DeepL-Auth-Key ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })

  if (!response.ok) {
    const message = await response.text().catch(() => '')
    throw new Error(`DeepL API error ${response.status}${message ? `: ${message}` : ''}`)
  }

  const data = await response.json() as DeeplResponse
  const translation = data.translations?.[0]
  if (!translation)
    throw new Error('DeepL API returned no translations')

  return {
    original: text,
    translated: translation.text,
    from: (translation.detected_source_language?.toLowerCase() as LanguageCode) || from,
    to,
  }
}
