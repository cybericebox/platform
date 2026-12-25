"use client";

import { useLang, useT } from "@/i18n/useT"
import type {TaskResources} from "@/api/manageChallenges";
import {formatCpu, formatMemory, hasResources, resourcesText} from "./resourceModel";

// An approved resource elevation: the task is heavier than the platform frame.
export function ResourceHeavyTag({show}: {show: boolean}) {
    const t = useT()
    return show ? <span className="ib-tag ib-tag--sm ib-tag--warn" data-resource-heavy>{t("manage.resources.heavy")}</span> : null;
}

// No laboratory that is used can run the set (no laboratory is named).
export function NoAgentFitsTag({show}: {show: boolean}) {
    const t = useT()
    return show ? <span className="ib-tag ib-tag--sm ib-tag--danger" data-no-agent-fits>{t("manage.resources.noAgentFits")}</span> : null;
}

// The total resources of a set of tasks (CPU, memory, devices).
export function ResourcesLine({resources, className = "event-resources-line"}: {resources: TaskResources | null; className?: string}) {
    useLang()
    return hasResources(resources) ? <span className={className} data-resources-total>{resourcesText(resources)}</span> : null;
}

// The largest variant in short form for a one-line header: “1 vCPU · 1 GiB · devices: 3”.
export function ResourcesShort({resources, className = "event-resources-short"}: {resources: TaskResources | null; className?: string}) {
    const t = useT()
    if (!hasResources(resources)) return null;
    const max = resources.Max;
    return <span className={className} data-resources-short>{t("manage.exercises.resourcesShort", {cpu: formatCpu(max.CPUMillicores), memory: formatMemory(max.MemoryBytes), devices: max.Devices})}</span>;
}
