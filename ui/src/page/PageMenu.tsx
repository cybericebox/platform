"use client"

import * as Menu from "@radix-ui/react-dropdown-menu"
import { MoreHorizontal, type LucideIcon } from "lucide-react"
import { HoverTooltip } from "../controls/hover-tooltip"

export type PageMenuItem = { key: string; label: string; onSelect?: () => void; href?: string; /** The link opens in a new tab. */ external?: boolean; disabled?: boolean; danger?: boolean; icon?: LucideIcon; /** Why a disabled item is grey: said in a bubble; the item stays reachable by keyboard. */ hint?: string }

// The rest of what a page can do: everything that is not its one main button. No items, no button.
export function PageMenu({ label, items }: { label: string; items: PageMenuItem[] }) {
  if (!items.length) return null
  return (
    <Menu.Root modal={false}>
      <Menu.Trigger asChild><button type="button" className="ib-page-menu__trigger" aria-label={label}><MoreHorizontal size={16} aria-hidden="true" /></button></Menu.Trigger>
      <Menu.Portal>
        <Menu.Content className="ib-page-menu" align="end" sideOffset={4} collisionPadding={8}>
          {items.map((item) => item.disabled && item.hint ? <HoverTooltip key={item.key} text={item.hint} describe="always" className="ib-page-menu__hint">
            <Menu.Item className="ib-page-menu__item" aria-disabled="true" data-disabled="" onSelect={(event) => event.preventDefault()}>{item.icon && <item.icon size={16} aria-hidden="true" />}{item.label}</Menu.Item>
          </HoverTooltip> : <Menu.Item key={item.key} className="ib-page-menu__item" disabled={item.disabled} data-danger={item.danger || undefined} onSelect={item.onSelect} asChild={!!item.href}>
            {item.href ? <a href={item.href} {...(item.external && { target: "_blank", rel: "noreferrer" })}>{item.icon && <item.icon size={16} aria-hidden="true" />}{item.label}</a> : <>{item.icon && <item.icon size={16} aria-hidden="true" />}{item.label}</>}
          </Menu.Item>)}
        </Menu.Content>
      </Menu.Portal>
    </Menu.Root>
  )
}
