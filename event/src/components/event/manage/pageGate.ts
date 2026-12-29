// An agreement closes one thing: the tasks, until the person agrees (answers, hints and stands with them). Blocks of
// other kinds (set elsewhere) are left as they are.
export const GATE_TASKS = "challenge.view";
const UNDER_TASKS = [GATE_TASKS, "challenge.submit", "lab.access"];

export const closedBlocks = (blocks: string[]) => [...blocks.filter(block => !UNDER_TASKS.includes(block)), GATE_TASKS];

export const pageGateKey = (eventID: string, pageID: string) => ["event-management-page-gate", eventID, pageID];
