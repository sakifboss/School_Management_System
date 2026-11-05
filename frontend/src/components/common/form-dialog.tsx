import { Loader2 } from 'lucide-react'
import type { FormEvent, ReactNode } from 'react'
import { useTranslation } from 'react-i18next'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FieldGroup } from '@/components/ui/field'

import { FormAlert } from './form-alert'

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  /** form.handleSubmit(...) from React Hook Form. */
  onSubmit: (e: FormEvent<HTMLFormElement>) => void
  pending: boolean
  /** A form-level error (errors.root.server.message). */
  error?: string
  submitLabel?: string
  children: ReactNode
}

/**
 * A create / edit dialog around a form. Radix moves focus into the dialog,
 * traps it there and returns it on close (CLAUDE.md rule 8); while saving,
 * the dialog can't be closed and the buttons are disabled (rule 6).
 */
export function FormDialog({
  open,
  onOpenChange,
  title,
  description,
  onSubmit,
  pending,
  error,
  submitLabel,
  children,
}: Props) {
  const { t } = useTranslation()
  return (
    <Dialog open={open} onOpenChange={(next) => !pending && onOpenChange(next)}>
      {/* Long forms (staff, student details) are taller than a phone screen:
          cap the height and scroll inside, so Save is always reachable. */}
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-lg">
        <form onSubmit={onSubmit} noValidate>
          <DialogHeader className="mb-4">
            <DialogTitle>{title}</DialogTitle>
            {description && <DialogDescription>{description}</DialogDescription>}
          </DialogHeader>
          <FieldGroup>
            {error && <FormAlert>{error}</FormAlert>}
            {children}
          </FieldGroup>
          <DialogFooter className="mt-6">
            <DialogClose asChild>
              <Button type="button" variant="outline" disabled={pending}>
                {t('common.cancel')}
              </Button>
            </DialogClose>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {pending ? t('common.saving') : (submitLabel ?? t('common.save'))}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
