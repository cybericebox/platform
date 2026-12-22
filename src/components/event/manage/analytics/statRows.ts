// How many tiles sit in the row of each tile when at most `max` fit: the tiles spread over the fewest rows as evenly
// as possible (7 by 4 is 4 + 3), so no row is left with one tile while the others are full.
export function statRowSizes(count: number, max: number): number[] {
    const rows = Math.ceil(count / max);
    const base = Math.floor(count / rows), longer = count % rows;
    return Array.from({length: rows}, (_, row) => base + (row < longer ? 1 : 0)).flatMap(size => Array<number>(size).fill(size));
}
