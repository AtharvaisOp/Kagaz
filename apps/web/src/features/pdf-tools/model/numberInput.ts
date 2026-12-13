/** Parse a number input, treating blank as invalid (NaN). */
export function numberFrom(value: string): number {
  return value.trim() === '' ? Number.NaN : Number(value);
}
