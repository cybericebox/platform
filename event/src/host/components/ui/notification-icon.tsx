import {NotificationIcon as EventNotificationIcon} from "@/components/event/NotificationIcon"

/** The picture of a notification in the shared components, as the event site draws it. */
export function NotificationIcon({icon, tone, accentColor, size = "md"}: {icon: string; tone: string; accentColor: string; size?: "sm" | "md"}) {
  return <EventNotificationIcon icon={icon} tone={tone} accentColor={accentColor} compact={size === "sm"} />
}
