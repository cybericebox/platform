// The server counts an answer in bytes (UTF-8), not in characters.
export const answerBytes = (value: string) => new TextEncoder().encode(value).length;
