import {
  Ambulance,
  Flame,
  Headset,
  Hospital,
  Phone,
  PhoneCall,
  School,
  Shield,
  Siren,
  type LucideIcon,
} from 'lucide-react'
import { useId } from 'react'
import { useTranslation } from 'react-i18next'

import { Skeleton } from '@/components/ui/skeleton'
import { localizeDigits } from '@/lib/format/numerals'
import { cn } from '@/lib/utils'

import { contactName, telHref, type EmergencyCategory, type EmergencyList, type NationalContact } from '../api'

const ICONS: Record<EmergencyCategory, LucideIcon> = {
  emergency: Siren,
  school: School,
  police: Shield,
  fire: Flame,
  hospital: Hospital,
  ambulance: Ambulance,
  helpline: Headset,
  other: Phone,
}

type Row = Pick<NationalContact, 'name' | 'name_bn' | 'phone' | 'category' | 'notes'> & { id?: string }

/**
 * One number: icon, name, notes and a big "call" link. A tel: link opens
 * the phone's dialer on mobiles (and the calling app on desktops).
 */
export function ContactRow({ c, prominent }: { c: Row; prominent?: boolean }) {
  const { t, i18n } = useTranslation()
  const Icon = ICONS[c.category] ?? Phone
  const name = contactName(c, i18n.language)
  const phone = localizeDigits(c.phone, i18n.language)
  return (
    <li className="flex items-center gap-3 py-2.5">
      <span
        className={cn(
          'flex size-9 shrink-0 items-center justify-center rounded-full',
          prominent ? 'bg-destructive/10 text-destructive' : 'bg-muted text-muted-foreground',
        )}
        aria-hidden
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm leading-snug font-medium break-words">{name}</p>
        {c.notes && <p className="text-xs break-words text-muted-foreground">{c.notes}</p>}
      </div>
      <a
        href={telHref(c.phone)}
        aria-label={t('emergency.callLabel', { name, phone })}
        className={cn(
          'inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border px-3 text-sm font-semibold tabular-nums outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50',
          prominent && 'border-destructive/40 text-destructive hover:bg-destructive/10',
        )}
      >
        <PhoneCall className="size-4" aria-hidden />
        {phone}
      </a>
    </li>
  )
}

/** The national numbers, then the school's own (school ones capped at `schoolLimit`). */
export function EmergencyNumbers({ list, schoolLimit }: { list: EmergencyList; schoolLimit?: number }) {
  const { t } = useTranslation()
  const id = useId() // the card and the sheet can be on one page
  const school = schoolLimit === undefined ? list.school : list.school.slice(0, schoolLimit)
  return (
    <div className="space-y-4">
      <section aria-labelledby={`${id}-national`}>
        <h3 id={`${id}-national`} className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t('emergency.national')}
        </h3>
        <ul className="divide-y">
          {list.national.map((c, i) => (
            <ContactRow key={c.phone} c={c} prominent={i === 0} />
          ))}
        </ul>
      </section>
      <section aria-labelledby={`${id}-school`}>
        <h3 id={`${id}-school`} className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
          {t('emergency.school')}
        </h3>
        {school.length === 0 ? (
          <p className="py-2 text-sm text-muted-foreground">{t('emergency.noSchoolNumbers')}</p>
        ) : (
          <ul className="divide-y">
            {school.map((c) => (
              <ContactRow key={c.id} c={c} />
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

export function EmergencySkeleton() {
  return (
    <div className="space-y-2" aria-busy="true">
      {[0, 1, 2, 3].map((i) => (
        <Skeleton key={i} className="h-12 w-full" />
      ))}
    </div>
  )
}
