import { Home, Wallet, ListChecks, Users, User, type LucideIcon } from 'lucide-react'

export interface NavItem {
  to: string
  label: string
  icon: LucideIcon
}

export const NAV_ITEMS: NavItem[] = [
  { to: '/home', label: 'Home', icon: Home },
  { to: '/finance', label: 'Finance', icon: Wallet },
  { to: '/chores', label: 'Chores', icon: ListChecks },
  { to: '/household', label: 'Household', icon: Users },
  { to: '/profile', label: 'Profile', icon: User },
]
