import googleTranslate from '@iamtraction/google-translate'
import { LRUCache } from 'lru-cache'
import type { LanguageCode } from '../data/languages'
import type { TranslatePreferences, TranslateResult } from '../types'
import { deeplTranslate } from './deepl'
import { preferences } from './hooks'

export const AUTO_DETECT = 'auto'

const cache = new LRUCache<string, TranslateResult>({
  max: 1000,
})

export class TranslateError extends Error {
  constructor(message?: string | Error, name?: string) {
    if (message instanceof Error) {
      super(message.message)
      this.name = name || message.name
    }
    else {
      super(message)
      this.name = name || this.name
    }
  }
}

export async function translate(text: string, from: LanguageCode, to: LanguageCode, preferences?: TranslatePreferences): Promise<TranslateResult> {
  if (!text) {
    return {
      original: text,
      translated: '',
      from,
      to,
    }
  }

  const service = preferences?.translationService || 'google'
  const key = `${service}:${from}:${to}:${text}`
  const cached = cache.get(key)
  if (cached)
    return cached

  try {
    let translated: string
    let detectedFrom: LanguageCode = from

    if (service === 'deepl') {
      const apiKey = preferences?.deeplApiKey
      if (!apiKey)
        throw new TranslateError('DeepL API key is not set, add it in the extension preferences', 'DeepL API key missing')

      const result = await deeplTranslate(
        text,
        from,
        to,
        apiKey,
        preferences?.deeplFreeApi !== false,
      )
      translated = result.translated
      detectedFrom = result.from
    }
    else {
      const result = await googleTranslate(text, {
        from,
        to,
      })
      translated = result.text
      if (!result?.from?.language?.didYouMean && result?.from?.language?.iso)
        detectedFrom = result.from.language.iso as LanguageCode
    }

    const result = {
      original: text,
      translated,
      from: detectedFrom,
      to,
    }
    cache.set(key, result)
    return result
  }
  catch (err) {
    if (err instanceof Error) {
      switch (err.name) {
        case 'TooManyRequestsError':
          throw new TranslateError('please try again later', 'Too many requests')
        default:
          throw new TranslateError(err)
      }
    }

    throw err
  }
}

export async function translateAll(text: string, from: LanguageCode = 'auto', languages: LanguageCode[]) {
  if (!text)
    return []

  const prefs = preferences as TranslatePreferences
  const result = (await Promise.all(languages.map(async to => translate(text, from, to, prefs)))).filter(i => i.translated)

  const fromLangs = new Set(result?.map(i => i.from))
  const singleSource = fromLangs.size === 1
  if (singleSource)
    return result.filter(i => i.from !== i.to && i.translated.trim().toLowerCase() !== i.original.trim().toLowerCase())
  return result
}
