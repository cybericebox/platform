/**
 * The steps of a module: an item with WithPrevious stands on the same step as the one above it. The questions of a step
 * are answered in any order, so none of them waits for another of the same step, and the first item joins nothing.
 */
export type StepItem = { Key: string; Requires: string[]; WithPrevious?: boolean }

/** The step of every item, from 0. */
export function stepsOf(items: readonly { WithPrevious?: boolean }[]): number[] {
  let step = -1
  return items.map((item, index) => (index > 0 && item.WithPrevious ? step : ++step))
}

/** What a list of tasks shows as numbers: the step's number on its first item, null on the items joined to it. */
export function stepNumbers(items: readonly { WithPrevious?: boolean }[]): (number | null)[] {
  return stepsOf(items).map((step, index) => (index > 0 && items[index].WithPrevious ? null : step + 1))
}

/** The same items with the rules of the steps held: what cannot be so is dropped. */
export function tidySteps<T extends StepItem>(items: readonly T[]): T[] {
  const steps = stepsOf(items)
  const stepOfKey = new Map(items.map((item, index) => [item.Key, steps[index]]))
  return items.map((item, index) => {
    const requires = item.Requires.filter((key) => stepOfKey.get(key) !== steps[index])
    return { ...item, WithPrevious: index > 0 && Boolean(item.WithPrevious), Requires: requires.length === item.Requires.length ? item.Requires : requires }
  })
}

/** Without the item at `index`: when it opened a step, the next one of that step opens it. */
export function removeItem<T extends StepItem>(items: readonly T[], index: number): T[] {
  const next = items.filter((_, position) => position !== index)
  if (!(index > 0 && items[index].WithPrevious) && next[index]?.WithPrevious) next[index] = { ...next[index], WithPrevious: false }
  return tidySteps(next)
}

/**
 * One item moved to `to`. Dropped between two items of a step it joins it, anywhere else it opens a step of its own;
 * moved within its own step it stays in it.
 */
export function moveItem<T extends StepItem>(items: readonly T[], from: number, to: number): T[] {
  const steps = stepsOf(items)
  const own = new Set<T>(items.filter((_, position) => position !== from && steps[position] === steps[from]))
  const next = [...removeItem(items, from)]
  // removeItem copies what it changed, so the items of the old step are known by key.
  const keys = new Set([...own].map((item) => item.Key))
  const above = next[to - 1]
  const below = next[to]
  const afterOwn = Boolean(above && keys.has(above.Key))
  const beforeOwn = Boolean(below && keys.has(below.Key))
  const moved = { ...items[from], WithPrevious: afterOwn || Boolean(below?.WithPrevious) }
  next.splice(to, 0, moved)
  // Moved above the first item of its own step: it opens the step now.
  if (!afterOwn && beforeOwn && !below?.WithPrevious) next[to + 1] = { ...below, WithPrevious: true }
  return tidySteps(next)
}

/** The item at `index` joined to the step above it, or set apart with what follows it in that step. */
export function joinItem<T extends StepItem>(items: readonly T[], index: number, joined: boolean): T[] {
  return tidySteps(items.map((item, position) => (position === index ? { ...item, WithPrevious: joined } : item)))
}
