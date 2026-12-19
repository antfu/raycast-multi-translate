import googleTranslate from '@iamtraction/google-translate'
import { LRUCache } from 'lru-cache'
import type { LanguageCode } from '../data/languages'
import type { TranslateResult } from '../types'
import { isDeepLSupported, translateWithDeepL } from './deepl'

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

export interface TranslateOptions {
  /**
   * Translation service to use.
   * @default 'google'
   */
  translator?: 'google' | 'deepl'
  /**
   * DeepL API key, required when `translator` is `deepl`.
   */
  deeplApiKey?: string
}

export async function translate(text: string, from: LanguageCode, to: LanguageCode, options: TranslateOptions = {}): Promise<TranslateResult> {
  if (!text) {
    return {
      original: text,
      translated: '',
      from,
      to,
    }
  }

  const deeplApiKey = options.deeplApiKey?.trim()
  // Languages that DeepL does not support keep using Google Translate.
  const useDeepL = options.translator === 'deepl' && isDeepLSupported(from, to)
  if (useDeepL && !deeplApiKey)
    throw new TranslateError('add your DeepL API key in the extension preferences', 'Missing DeepL API key')

  const key = `${useDeepL ? 'deepl' : 'google'}:${from}:${to}:${text}`
  const cached = cache.get(key)
  if (cached)
    return cached

  if (useDeepL) {
    const translated = await translateWithDeepL(text, from, to, deeplApiKey!)
    const result = {
      original: text,
      translated: translated.text,
      from: translated.from,
      to,
    }
    cache.set(key, result)
    return result
  }

  try {
    const translated = await googleTranslate(text, {
      from,
      to,
    })

    const result = {
      original: text,
      translated: translated.text,
      from: translated?.from?.language?.didYouMean
        ? from
        : translated?.from?.language?.iso as LanguageCode,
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

export async function translateAll(text: string, from: LanguageCode = 'auto', languages: LanguageCode[], options: TranslateOptions = {}) {
  if (!text)
    return []

  const result = (await Promise.all(languages.map(async to => translate(text, from, to, options)))).filter(i => i.translated)

  const fromLangs = new Set(result?.map(i => i.from))
  const singleSource = fromLangs.size === 1
  if (singleSource)
    return result.filter(i => i.from !== i.to && i.translated.trim().toLowerCase() !== i.original.trim().toLowerCase())
  return result
}
