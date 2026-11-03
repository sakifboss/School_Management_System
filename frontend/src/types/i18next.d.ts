import 'i18next'

import type en from '@/locales/en.json'

// Makes t('...') keys type-checked against en.json: a typo or a missing key
// is a compile error, not a blank label at runtime.
declare module 'i18next' {
  interface CustomTypeOptions {
    defaultNS: 'translation'
    resources: { translation: typeof en }
  }
}
