import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'

import bn from '@/locales/bn.json'
import en from '@/locales/en.json'

export const LANGUAGES = ['bn', 'en'] as const
export type Language = (typeof LANGUAGES)[number]

const STORAGE_KEY = 'lang'

// The language choice is a per-device preference (not a secret), so
// localStorage is fine here. Bangla is the default for Bangladeshi schools.
function savedLanguage(): Language {
  try {
    const v = localStorage.getItem(STORAGE_KEY)
    if (v === 'bn' || v === 'en') return v
  } catch {
    // storage blocked (private mode): use the default
  }
  return 'bn'
}

void i18n.use(initReactI18next).init({
  resources: { bn: { translation: bn }, en: { translation: en } },
  lng: savedLanguage(),
  fallbackLng: 'en',
  interpolation: { escapeValue: false }, // React already escapes
})

function applyLanguage(lng: string) {
  document.documentElement.lang = lng
  try {
    localStorage.setItem(STORAGE_KEY, lng)
  } catch {
    // ignore
  }
}

applyLanguage(i18n.language)
i18n.on('languageChanged', applyLanguage)

export function setLanguage(lng: Language) {
  void i18n.changeLanguage(lng)
}

export function currentLanguage(): Language {
  return i18n.language === 'en' ? 'en' : 'bn'
}

export default i18n
