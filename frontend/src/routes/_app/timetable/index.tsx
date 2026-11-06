import { createFileRoute } from '@tanstack/react-router'
import { z } from 'zod'

import { TimetablePage } from '@/features/timetable/components/timetable-page'

const id = z.string().uuid().optional().catch(undefined)

export const Route = createFileRoute('/_app/timetable/')({
  // ?section_id= | staff_id= | room_id= (one routine; none = your own week or first section)
  validateSearch: z.object({ section_id: id, staff_id: id, room_id: id }),
  component: TimetablePage,
})
