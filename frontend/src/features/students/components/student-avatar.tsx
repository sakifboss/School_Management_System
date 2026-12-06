import { useQuery } from '@tanstack/react-query'

import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { initials } from '@/lib/format/initials'
import { cn } from '@/lib/utils'

import { studentPhotoQuery } from '../api'

type Props = {
  studentId: string
  name: string
  /** From the student record: only then is the photo fetched. */
  hasPhoto: boolean
  className?: string
  fallbackClassName?: string
}

/** A student's photo, or their initials while it loads / when there is none. */
export function StudentAvatar({ studentId, name, hasPhoto, className, fallbackClassName }: Props) {
  const photo = useQuery({ ...studentPhotoQuery(studentId), enabled: hasPhoto })
  const url = hasPhoto ? photo.data : undefined
  return (
    <Avatar className={className}>
      {url && <AvatarImage src={url} alt={name} className="object-cover" />}
      <AvatarFallback className={cn('font-medium', fallbackClassName)}>{initials(name)}</AvatarFallback>
    </Avatar>
  )
}
