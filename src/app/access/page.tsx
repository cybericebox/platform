"use client"
import { AccessGate } from "@/components/access/AccessFrame"
import { RolesList } from "@/components/access/RolesList"

export default function Page() {
  return <AccessGate any={["roles.view"]}><RolesList /></AccessGate>
}
