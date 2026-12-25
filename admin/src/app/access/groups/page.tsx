"use client"
import { AccessGate } from "@/components/access/AccessFrame"
import { GroupsList } from "@/components/access/GroupsList"

export default function Page() {
  return <AccessGate any={["groups.manage"]}><GroupsList /></AccessGate>
}
