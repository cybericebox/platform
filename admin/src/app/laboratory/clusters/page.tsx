"use client"

import Link from "next/link"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { useT } from "@/i18n/useT"
import { AgentsPage } from "@/components/agents/AgentsPage"
import { NoAccess } from "@/components/rbac/NoAccess"
import { NodeProfilesCard } from "@/components/settings/NodeProfilesCard"
import { PageHeader } from "@/components/ui/page-header"
import { LoadingArea } from "@/components/ui/spinner"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useAccess } from "@/lib/access"
import { verdict } from "@/lib/pageGates"
import { useRole } from "@/lib/useRole"

type View = "clusters" | "profiles"
const TITLE: Record<View, string> = { clusters: "admin.nav.clusters", profiles: "admin.nodeProfiles.title" }

/** «Кластери»: where the laboratories run, and the node profiles the platform promises. A closed tab is not drawn. */
function Clusters() {
  const t = useT()
  const tab = useSearchParams()?.get("tab")
  const { can } = useRole()
  const access = useAccess()
  const clusters = verdict([{ right: "infra.view", perm: "infrastructure.read" }], access, can) === "open"
  const profiles = verdict([{ right: "settings.view", perm: "platform.settings.read" }], access, can) === "open"
  if (!clusters && !profiles) return <NoAccess message={t("admin.labs.noAccess")} />
  const views: View[] = [...(clusters ? ["clusters"] as const : []), ...(profiles ? ["profiles"] as const : [])]
  const shown = views.find((view) => view === tab) ?? views[0]
  // The shared tabs, each one an address of its own.
  const slices = views.length > 1 ? <Tabs value={shown} className="min-w-0 max-w-full">
    <TabsList aria-label={t("admin.clusters.slices")}>
      {views.map((view) => <TabsTrigger key={view} value={view} asChild><Link href={view === "clusters" ? "/laboratory/clusters" : `/laboratory/clusters?tab=${view}`}>{t(TITLE[view])}</Link></TabsTrigger>)}
    </TabsList>
  </Tabs> : null
  if (shown === "clusters") return <AgentsPage slices={slices} />
  return <div className="ib-index">
    <PageHeader title={t("admin.nav.clusters")} onTitleLine="always" />
    {slices}
    <NodeProfilesCard />
  </div>
}

export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Clusters /></Suspense>
}
