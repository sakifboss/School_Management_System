import { Camera, Trash2 } from 'lucide-react'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { ConfirmDialog } from '@/components/common/confirm-dialog'
import { Button } from '@/components/ui/button'

import { MAX_PHOTO_BYTES, PHOTO_TYPES } from '../api'
import { useStaffError } from '../errors'

type Props = {
  hasPhoto: boolean
  /** Whose photo, for the remove confirmation. */
  name: string
  upload: (file: File) => Promise<unknown>
  remove: () => Promise<unknown>
  pending: boolean
  /** Icon-sized buttons (under a small avatar). */
  compact?: boolean
}

/**
 * "Change photo" (a hidden file input: JPEG, PNG or WebP up to 2 MB) and
 * "Remove photo" with a confirmation. Type and size are checked here to
 * save a round trip; the API checks the bytes again.
 */
export function PhotoControls({ hasPhoto, name, upload, remove, pending, compact }: Props) {
  const { t } = useTranslation()
  const errs = useStaffError()
  const input = useRef<HTMLInputElement>(null)
  const [confirming, setConfirming] = useState(false)

  const onFile = async (file: File | undefined) => {
    if (!file) return
    if (!(PHOTO_TYPES as readonly string[]).includes(file.type)) {
      toast.error(t('profile.photo.badType'))
      return
    }
    if (file.size > MAX_PHOTO_BYTES) {
      toast.error(t('profile.photo.tooLarge'))
      return
    }
    try {
      await upload(file)
      toast.success(t('profile.photo.saved'))
    } catch (err) {
      toast.error(errs.message(err))
    }
  }

  const size = compact ? 'sm' : 'default'
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input
        ref={input}
        type="file"
        accept={PHOTO_TYPES.join(',')}
        className="sr-only"
        tabIndex={-1}
        aria-label={t('profile.photo.choose')}
        onChange={(e) => {
          void onFile(e.target.files?.[0])
          e.target.value = '' // choosing the same file again still fires onChange
        }}
      />
      <Button type="button" variant="outline" size={size} disabled={pending} onClick={() => input.current?.click()}>
        <Camera className="size-4" aria-hidden />
        {hasPhoto ? t('profile.photo.change') : t('profile.photo.add')}
      </Button>
      {hasPhoto && (
        <Button
          type="button"
          variant="ghost"
          size={size}
          className="text-destructive"
          disabled={pending}
          onClick={() => setConfirming(true)}
        >
          <Trash2 className="size-4" aria-hidden />
          {t('profile.photo.remove')}
        </Button>
      )}
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('profile.photo.removeTitle')}
        description={t('profile.photo.removeHint', { name })}
        confirmLabel={t('profile.photo.remove')}
        destructive
        onConfirm={async () => {
          try {
            await remove()
            toast.success(t('profile.photo.removed'))
          } catch (err) {
            toast.error(errs.message(err))
            throw err
          }
        }}
      />
    </div>
  )
}
