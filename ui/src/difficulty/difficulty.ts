// The word of a difficulty level agrees with what it describes: «завдання» is neuter («Легке»), «модуль» masculine
// («Легкий», the average of its tasks). A site takes the key here and gives it to its own t().
export const taskDifficultyKey = <Level extends string>(level: Level) => `ui.difficulty.task.${level}` as const;
export const moduleDifficultyKey = <Level extends string>(level: Level) => `ui.difficulty.module.${level}` as const;
