import { Link } from '@tanstack/react-router'
import { KeyRound, LogOut, UserRound } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'

import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { initials } from '@/lib/format/initials'
import { isPortalOnly } from '@/lib/auth/permissions'

import { useLogout, useMe } from '../api'

/** Topbar menu: who is signed in, my profile (staff), change password, sign out. */
export function UserMenu() {
  const { t } = useTranslation()
  const { data: me } = useMe()
  const logout = useLogout()
  if (!me) return null

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="rounded-full" aria-label={t('auth.userMenu')}>
          <Avatar className="size-8">
            <AvatarFallback className="text-xs">{initials(me.user.full_name)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-60">
        <DropdownMenuLabel className="font-normal">
          <p className="truncate font-medium">{me.user.full_name}</p>
          <p className="truncate text-xs text-muted-foreground">{me.user.email}</p>
          {me.school && <p className="truncate text-xs text-muted-foreground">{me.school.name}</p>}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {!isPortalOnly(me) && (
          <DropdownMenuItem asChild>
            <Link to="/profile">
              <UserRound className="size-4" aria-hidden />
              {t('profile.title')}
            </Link>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem asChild>
          <Link to="/account/password">
            <KeyRound className="size-4" aria-hidden />
            {t('auth.changeTitle')}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={logout.isPending}
          onSelect={async () => {
            // mutateAsync, not mutate(..., { onSuccess }): signing out navigates
            // to /login and unmounts this menu, and TanStack Query skips
            // per-call callbacks of unmounted components. The promise still
            // resolves, and the toast lives in the root layout.
            await logout.mutateAsync()
            toast.success(t('auth.signedOut'))
          }}
        >
          <LogOut className="size-4" aria-hidden />
          {t('auth.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
