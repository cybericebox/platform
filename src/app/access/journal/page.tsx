"use client"
import { AccessGate } from "@/components/access/AccessFrame"
import { Journal } from "@/components/access/Journal"

export default function Page() {
  return <AccessGate any={["audit.view"]}><Journal /></AccessGate>
}
