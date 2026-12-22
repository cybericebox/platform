import {z} from "zod";

// The server sends a Go nil slice as null. A list that arrives as null is an empty list, never a broken page.
export const list = <T extends z.ZodType>(item: T) => z.array(item).nullish().transform(value => value ?? []);
