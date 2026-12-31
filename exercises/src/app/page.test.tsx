/**
 * The catalog list: the modules on the common table (components/table), its page actions and the background imports.
 * The table itself (filters, columns, sorting mechanics) and the strips have tests of their own.
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const h = vi.hoisted(() => ({ canWrite: true, canExport: true, brain: false, access: null as unknown, labs: [] as unknown[] }))

vi.mock('@/i18n/t', () => ({ t: (key: string, vars?: { name?: string }) => vars?.name ? `${key}: ${vars.name}` : key }))
vi.mock('@/i18n/tRich', () => import('@/test/tRichMock'))
vi.mock('@/lib/useRole', () => ({
  useRole: () => ({
    me: { ID: 'editor-1' }, role: 'admin', isLoading: false,
    can: (p: string) => (p === 'exercises.write' ? h.canWrite : p === 'exercises.export' ? h.canExport : true),
  }),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => '/', useSearchParams: () => null }))
vi.mock('@/components/shell/MyLabs', () => ({ useMyLabs: () => ({ may: true, items: h.labs, count: h.labs.length, open: () => {} }) }))
vi.mock('@/lib/useBrainUse', () => ({ useBrainUse: () => h.brain }))
vi.mock('@/components/exercises/ModuleWizard', () => ({
  ModuleWizard: ({ eventId, brain, canImport, onImport, onClose }: { eventId: string | null; brain: boolean; canImport: boolean; onImport: () => void; onClose: () => void }) =>
    <div data-testid="module-wizard" data-event={eventId ?? ''} data-brain={String(brain)} data-import={String(canImport)}>
      <button type="button" onClick={onImport}>wizard import</button><button type="button" onClick={onClose}>wizard close</button>
    </div>,
}))
vi.mock('@/api/tablePrefs', () => ({ getTablePrefs: vi.fn().mockResolvedValue(null), putTablePrefs: vi.fn().mockResolvedValue({}), deleteTablePrefs: vi.fn().mockResolvedValue(undefined) }))
vi.mock('@/api/exercises/catalog', () => ({ listExercisesPage: vi.fn(), listExerciseTags: vi.fn(), listExerciseAuthors: vi.fn(), getExercise: vi.fn() }))
vi.mock('@/api/exercises/archive', () => ({ EXPORT_LIMIT: 100 }))
vi.mock('@/api/events/list', () => ({ listEventOptions: vi.fn().mockResolvedValue([]) }))
vi.mock('@/components/shell/AccessContext', () => ({ useExerciseAccess: () => ({ access: h.access, loading: false }) }))
vi.mock('@/components/exercises/ExportDialog', () => ({
  ExportDialog: ({ exerciseIds }: { exerciseIds: string[] }) => <div data-testid="export-dialog">{exerciseIds.join(',')}</div>,
}))
vi.mock('@/components/exercises/DuplicateDialog', () => ({
  DuplicateDialog: ({ module }: { module: { ID: string } }) => <div data-testid="duplicate-dialog">{module.ID}</div>,
}))
vi.mock('@/components/exercises/ImportDialog', () => ({
  ImportDialog: ({ jobId, targets, initialTarget }: { jobId?: string; targets?: { value: string }[]; initialTarget?: string | null }) =>
    <div data-testid="import-dialog" data-targets={(targets ?? []).map((target) => target.value || 'catalog').join(',')} data-initial={initialTarget ?? ''}>{jobId ?? ''}</div>,
}))
vi.mock('@/api/exercises/archiveJobs', () => ({ getImportJob: vi.fn(), listRunningImports: vi.fn().mockResolvedValue([]), JOB_POLL_MS: 5, isPassing: () => false }))
vi.mock('@/components/ui/toast', () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }))
// Storage of the functional category is allowed here.
vi.mock('@/lib/consent', async importOriginal => ({ ...await importOriginal<typeof import('@/lib/consent')>(), functionalAllowed: () => true }))

import { listExerciseAuthors, listExercisesPage, listExerciseTags, type ExerciseListItem } from '@/api/exercises/catalog'
import { getImportJob } from '@/api/exercises/archiveJobs'
import { IMPORT_JOBS_KEY, resetImportJobsForTests } from '@/lib/importJobs'
import { LIST_EXTRAS, OWNERSHIP } from '@/test/exerciseFixtures'
import Page from './page'

const mockList = vi.mocked(listExercisesPage)

const item: ExerciseListItem = {
  ...OWNERSHIP,
  ...LIST_EXTRAS,
  ID: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
  Name: 'SQLi basics',
  Description: 'Intro to SQL injection',
  Tags: ['web', 'sql'],
  HasDraft: true,
  HasPublished: false,
  Status: null,
  ArchivedAt: null,
  CreatedAt: '2026-01-01T00:00:00Z',
  UpdatedAt: '2026-01-02T00:00:00Z',
}
const page = (Items: ExerciseListItem[], Total = Items.length) => ({ Items, Total, Page: 1, PageSize: 50 })

const manager = { IsAdmin: false, CanCreateCatalog: false, CanPublish: false, CanDelete: false, CanExport: true, CanImport: true, HasModuleGrants: false, Events: [{ ID: 'ev1', Name: 'CTF', Tag: 'ctf', CanWrite: true, InfrastructureAllowed: true }] }
const viewer = { ...manager, CanExport: false, CanImport: false, Events: [{ ...manager.Events[0], CanWrite: false }] }
const admin = { ...manager, IsAdmin: true, CanCreateCatalog: true }

/** The header labels in order ('' for the selection box). */
const headers = () => screen.getAllByRole('columnheader').map((node) => node.textContent ?? '')

const openImport = async () => {
  fireEvent.keyDown(screen.getByRole('button', { name: 'ui.pageMenu' }), { key: 'ArrowDown' })
  fireEvent.click(await screen.findByRole('menuitem', { name: 'exercises.catalog.importTip' }))
}

beforeEach(() => {
  vi.clearAllMocks()
  resetImportJobsForTests()
  window.history.replaceState(null, '', '/')
  const storage = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', { configurable: true, value: {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => { storage.set(key, String(value)) },
    removeItem: (key: string) => { storage.delete(key) },
    clear: () => { storage.clear() },
  } })
  h.access = null
  h.brain = false
  h.canWrite = true
  h.canExport = true
  vi.mocked(listExerciseTags).mockResolvedValue([{ Tag: 'crypto', Count: 3 }])
  vi.mocked(listExerciseAuthors).mockResolvedValue([{ ID: 'u1', Name: 'Ада Лавлейс', Count: 2 }])
  mockList.mockReset().mockResolvedValue(page([item]))
})
afterEach(() => vi.unstubAllGlobals())

describe('catalog table', () => {
  it('asks the server for the modules by whom they are open to', async () => {
    window.history.replaceState(null, '', '/?f.openTo=in:none')
    render(<Page />)
    await screen.findByText('SQLi basics')
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ openTo: ['none'] }))
  })

  it('marks only what is open widely, and leaves the cell of the rest empty', async () => {
    mockList.mockResolvedValue(page([item, { ...item, ID: 'open', Name: 'Open one', OpenTo: ['events'], PendingProposalID: null }, { ...item, ID: 'waits', Name: 'Waits', PendingProposalID: 'p1' }]))
    render(<Page />)
    await screen.findByText('Open one')
    expect(screen.getAllByText('exercises.sharing.allEvents')).toHaveLength(1)
    expect(within(screen.getByText('Open one').closest('tr')!).getByText('exercises.sharing.allEvents')).toBeInTheDocument()
  })

  it('shows the default columns, with difficulty and tags off until switched on', async () => {
    render(<Page />)
    await screen.findByText('SQLi basics')
    expect(headers()).toEqual(['', 'admin.ex.col.name', 'admin.ex.col.status', 'exercises.open.label', 'admin.ex.col.subtasks', 'admin.ex.col.variants', 'admin.ex.col.author', 'admin.ex.col.updated', 'exercises.catalog.moreActions'])
    fireEvent.click(screen.getByRole('button', { name: 'ui.table.columns' }))
    fireEvent.click(await screen.findByRole('checkbox', { name: 'admin.ex.col.tags' }))
    expect(headers()).toContain('admin.ex.col.tags')
    expect(screen.getByText('web, sql')).toBeInTheDocument()
  })

  it('shows a row with its name as the link to the module, the status and the update day, under the one h1', async () => {
    render(<Page />)
    expect(await screen.findByRole('link', { name: 'SQLi basics' })).toHaveAttribute('href', `/detail?id=${item.ID}`)
    expect(screen.getByText('exercises.status.short.draft')).toBeInTheDocument()
    expect(document.querySelector('tbody time')).toHaveAttribute('datetime', item.UpdatedAt)
    expect(screen.getByRole('heading', { level: 1, name: 'exercises.nav.catalog' })).toBeInTheDocument()
  })

  it('marks a module once a lab of it appears, after the list is shown', async () => {
    mockList.mockResolvedValue(page([item]))
    const view = render(<Page />)
    await screen.findByText('SQLi basics')
    expect(view.container.querySelector('[data-stand-mark]')).toBeNull()
    h.labs = [{ ExerciseID: item.ID, DeployID: 'lab-1' }]
    view.rerender(<Page />)
    expect(view.container.querySelector('[data-stand-mark]')).not.toBeNull()
    h.labs = []
  })

  it('keeps the header while the first page loads', () => {
    mockList.mockReturnValue(new Promise(() => undefined))
    render(<Page />)
    expect(screen.getByRole('columnheader', { name: /admin\.ex\.col\.name/ })).toBeInTheDocument()
    expect(document.querySelector('tbody.ib-table__state')).toBeInTheDocument()
  })

  it('says there is nothing yet, in words that fit what the person may do', async () => {
    mockList.mockResolvedValue(page([]))
    const first = render(<Page />)
    expect(await screen.findByText('admin.ex.empty')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ui.table.resetFilters' })).not.toBeInTheDocument()
    first.unmount()
    h.access = viewer
    render(<Page />)
    expect(await screen.findByText('admin.ex.emptyReadonly')).toBeInTheDocument()
  })

  it('offers a way back to every module when the filters found nothing', async () => {
    mockList.mockResolvedValue(page([]))
    window.history.replaceState(null, '', '/?q=zzz&f.status=in:draft')
    render(<Page />)
    expect(await screen.findByText('admin.ex.emptyFiltered')).toBeInTheDocument()
    fireEvent.click(screen.getAllByRole('button', { name: 'ui.table.resetFilters' })[0])
    await waitFor(() => expect(window.location.search).toBe(''))
  })

  it('offers a retry after the list fails', async () => {
    mockList.mockRejectedValueOnce(new Error('offline'))
    render(<Page />)
    expect(await screen.findByText('admin.ex.loadError')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'error.load.retry' }))
    expect(await screen.findByText('SQLi basics')).toBeInTheDocument()
  })

  it('debounces the search and passes it to the list', async () => {
    render(<Page />)
    await screen.findByText('SQLi basics')
    fireEvent.change(screen.getByRole('searchbox', { name: 'admin.ex.search' }), { target: { value: 'sql' } })
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'sql', page: 1 })))
    expect(window.location.search).toBe('?q=sql')
  })

  it('sorts through the API, keeping the old rows meanwhile', async () => {
    let answer!: (value: ReturnType<typeof page>) => void
    mockList.mockImplementation((filter) => filter.sortBy === 'name' ? new Promise((resolve) => { answer = resolve }) : Promise.resolve(page([item])))
    render(<Page />)
    await screen.findByText('SQLi basics')
    fireEvent.click(screen.getByRole('button', { name: 'admin.ex.col.name' }))
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ sortBy: 'name', sortDir: 'asc' })))
    expect(screen.getByText('SQLi basics')).toBeInTheDocument()
    await act(async () => answer(page([{ ...item, ID: 'sorted', Name: 'Crypto basics' }])))
    expect(screen.getByText('Crypto basics')).toBeInTheDocument()
    expect(screen.getByRole('columnheader', { name: /admin\.ex\.col\.name/ })).toHaveAttribute('aria-sort', 'ascending')
  })

  it('pages with the arrows', async () => {
    mockList.mockResolvedValue(page([item], 75))
    render(<Page />)
    await screen.findByText('SQLi basics')
    expect(screen.getByRole('button', { name: 'ui.table.previous' })).toBeDisabled()
    fireEvent.click(screen.getByRole('button', { name: 'ui.table.next' }))
    await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })))
  })

  it('asks for the filters of the address', async () => {
    window.history.replaceState(null, '', '/?f.tag=in:crypto&f.author=in:u1')
    render(<Page />)
    await screen.findByText('SQLi basics')
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ tags: ['crypto'], authors: ['u1'] }))
  })
})

describe('catalog rights', () => {
  it('asks for every module only for whoever sees beyond their events, and offers no storage filter', async () => {
    h.access = manager
    const first = render(<Page />)
    await screen.findByText('SQLi basics')
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'event' }))
    fireEvent.click(screen.getByRole('button', { name: 'ui.table.addFilter' }))
    expect(await screen.findByRole('button', { name: /^exercises\.filter\.events\.event/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^exercises\.catalog\.storage/ })).not.toBeInTheDocument()
    first.unmount()

    h.access = { ...manager, HasModuleGrants: true }
    render(<Page />)
    await screen.findByText('SQLi basics')
    expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({ scope: '' }))
    fireEvent.click(screen.getByRole('button', { name: 'ui.table.addFilter' }))
    expect(await screen.findByRole('button', { name: /^exercises\.filter\.events\.event/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^exercises\.catalog\.storage/ })).not.toBeInTheDocument()
  })

  it('creates and imports for the one writable event the filter names', async () => {
    h.access = manager
    window.history.replaceState(null, '', '/?f.event=in:ev1')
    render(<Page />)
    await screen.findByText('SQLi basics')
    fireEvent.click(screen.getByRole('button', { name: 'exercises.catalog.create' }))
    expect(screen.getByTestId('module-wizard')).toHaveAttribute('data-event', 'ev1')
    fireEvent.click(screen.getByRole('button', { name: 'wizard close' }))
    expect(screen.queryByTestId('module-wizard')).not.toBeInTheDocument()
    await openImport()
    expect(screen.getByTestId('import-dialog')).toHaveAttribute('data-targets', 'ev1')
    expect(screen.getByTestId('import-dialog')).toHaveAttribute('data-initial', 'ev1')
  })

  it('gives admins the catalog and their events as import targets', async () => {
    h.access = admin
    render(<Page />)
    await screen.findByText('SQLi basics')
    fireEvent.click(screen.getByRole('button', { name: 'exercises.catalog.create' }))
    expect(screen.getByTestId('module-wizard')).toHaveAttribute('data-event', '')
    expect(screen.getByTestId('module-wizard')).toHaveAttribute('data-import', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'wizard close' }))
    await openImport()
    expect(screen.getByTestId('import-dialog')).toHaveAttribute('data-targets', 'catalog,ev1')
    expect(screen.getByTestId('import-dialog')).toHaveAttribute('data-initial', '')
  })

  it('tells the wizard about Cyber Brain and hands over to the import from it', async () => {
    h.brain = true
    render(<Page />)
    await screen.findByText('SQLi basics')
    fireEvent.click(screen.getByRole('button', { name: 'exercises.catalog.create' }))
    expect(screen.getByTestId('module-wizard')).toHaveAttribute('data-brain', 'true')
    fireEvent.click(screen.getByRole('button', { name: 'wizard import' }))
    expect(screen.queryByTestId('module-wizard')).not.toBeInTheDocument()
    expect(screen.getByTestId('import-dialog')).toBeInTheDocument()
  })

  it('hides create, import and selection from event viewers', async () => {
    h.access = viewer
    render(<Page />)
    await screen.findByText('SQLi basics')
    expect(screen.queryByRole('button', { name: 'exercises.catalog.create' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'ui.pageMenu' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()
  })

  it('selects for the bulk actions only the rows the server lets export or archive', async () => {
    const rights = (CanExport: boolean) => ({ CanRead: true, CanViewFlags: false, CanCopy: false, CanArchive: false, CanTest: false, CanViewUsage: false, CanUse: true, CanRequestResources: false, CanDownloadFiles: false, CanEdit: false, CanPublish: false, CanDelete: false, CanManageAccess: false, CanPropose: false, CanExport })
    h.access = manager
    mockList.mockResolvedValue(page([{ ...item, ID: 'own', Name: 'Own', Permissions: rights(true) }, { ...item, ID: 'other', Name: 'Other', Permissions: rights(false) }]))
    render(<Page />)
    await screen.findByText('Own')
    expect(screen.getByRole('checkbox', { name: 'ui.table.selectRow: Other' })).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: 'ui.table.selectAll' }))
    fireEvent.click(await screen.findByRole('button', { name: 'admin.ex.selection.export' }))
    expect(screen.getByTestId('export-dialog').textContent).toBe('own')
  })

  it('copies a module from its row, for whoever may create modules there', async () => {
    const first = render(<Page />)
    fireEvent.click(await screen.findByRole('button', { name: 'exercises.duplicate.actionNamed: SQLi basics' }))
    expect(screen.getByTestId('duplicate-dialog')).toHaveTextContent(item.ID)
    first.unmount()
    h.access = viewer
    render(<Page />)
    await screen.findByText('SQLi basics')
    expect(screen.queryByRole('button', { name: /exercises\.duplicate/ })).not.toBeInTheDocument()
  })
})

describe('catalog background imports', () => {
  const running = { state: 'running' as const, stage: 'tasks' as const, imagesDone: 0, imagesTotal: 0, tasksDone: 5, tasksTotal: 12, bytesPushed: 0, bytesTotal: 0, exercises: [] }

  it('shows the strip above the table, whatever the list holds', async () => {
    mockList.mockResolvedValue(page([]))
    window.localStorage.setItem(IMPORT_JOBS_KEY, JSON.stringify(['j1']))
    vi.mocked(getImportJob).mockResolvedValue(running)
    render(<Page />)
    await screen.findByText('admin.ex.empty')
    const strip = await waitFor(() => {
      const found = document.querySelector('[data-import-job="running"]')
      expect(found).not.toBeNull()
      return found as HTMLElement
    })
    expect(within(strip).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42')
    expect(strip.compareDocumentPosition(screen.getByRole('table')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('reads the list again, keeping its rows, when an import ends', async () => {
    window.localStorage.setItem(IMPORT_JOBS_KEY, JSON.stringify(['j1']))
    vi.mocked(getImportJob).mockResolvedValue({ ...running, state: 'done', stage: 'done', exercises: [] })
    render(<Page />)
    await waitFor(() => expect(mockList).toHaveBeenCalledTimes(2))
    expect(screen.getByText('SQLi basics')).toBeInTheDocument()
  })

  it('shows no strip to somebody who cannot import', async () => {
    h.access = viewer
    window.localStorage.setItem(IMPORT_JOBS_KEY, JSON.stringify(['j1']))
    vi.mocked(getImportJob).mockResolvedValue(running)
    render(<Page />)
    await screen.findByText('SQLi basics')
    expect(document.querySelector('[data-import-job]')).toBeNull()
  })
})
