import { createFileRoute, redirect } from '@tanstack/react-router'

// /academics opens the first tab.
export const Route = createFileRoute('/_app/academics/')({
  beforeLoad: () => {
    throw redirect({ to: '/academics/years', replace: true })
  },
})
