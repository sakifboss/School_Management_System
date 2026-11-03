import type { ReactNode } from 'react'

type Props = {
  title: string
  description?: string
  /** Buttons on the right, e.g. "Add student". */
  actions?: ReactNode
}

/** Title row at the top of every dashboard page. */
export function PageHeader({ title, description, actions }: Props) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-4">
      <div className="min-w-0 space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  )
}
