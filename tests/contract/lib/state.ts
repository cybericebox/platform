// What one scenario leaves for the next one in the same run.
export const state: {
    start?: Date; finish?: Date;
    partOne?: string; partTwo?: string;
    form?: {ID: string}; ruleID?: string;
    challenges: Record<string, {ID: string; EventChallengeID: string; Hints: {ID: string}[]}>;
    corrected: string; withdrawalID?: string;
    reviewedName?: string; textName?: string;
} = {challenges: {}, corrected: ""};
export const flagFor = (name: string) => "ICE{seed_" + name.toLowerCase().replace(/ /g, "_") + "}";
