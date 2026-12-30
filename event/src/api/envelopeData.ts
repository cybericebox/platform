import type {z} from "zod";

/**
 * The «Data» of a successful answer. A write with nothing to return answers `Data: null` (or none): that is «nothing»
 * for a schema that takes no null, and stays null for one that does.
 */
export function envelopeData<T>(schema: z.ZodType<T>, body: unknown): T {
    const data = (body as {Data?: unknown}).Data;
    return schema.parse(data === null && !schema.safeParse(null).success ? undefined : data);
}
