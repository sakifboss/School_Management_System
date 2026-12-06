import { useQuery } from '@tanstack/react-query'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { initials } from '@/lib/format/initials'
import { cn } from '@/lib/utils'

import { staffPhotoQuery } from '../api'

type Props = {
  staffId: string
  name: string
  /** From the staff record: only then is the photo fetched. */
  hasPhoto: boolean
  className?: string
  fallbackClassName?: string
}

/** A staff member's photo, or their initials while it loads / when there is none. */
export function StaffAvatar({ staffId, name, hasPhoto, className, fallbackClassName }: Props) {
  const photo = useQuery({ ...staffPhotoQuery(staffId), enabled: hasPhoto })
  const url = hasPhoto ? photo.data : undefined
  return (
    <Avatar className={className}>
      {url && <AvatarImage src={url} alt={name} className="object-cover" />}
      <AvatarFallback className={cn('font-medium', fallbackClassName)}>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
