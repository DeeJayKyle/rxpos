/** A number with its word: count(1, 'batch', 'batches') → "1 batch"; count(1200, 'sale') → "1,200 sales" */
export const count = (n: number, one: string, many = one + 's') => `${Number(n || 0).toLocaleString('en-US')} ${n === 1 ? one : many}`;
