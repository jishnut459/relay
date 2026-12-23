/** The days of a month, and the empty cells before the 1st in a Monday-first grid. */
export function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const length = new Date(year, month + 1, 0).getDate();
  return {
    blanks: (first.getDay() + 6) % 7,
    days: Array.from({ length }, (_, i) => new Date(year, month, i + 1)),
  };
}

const two = (n: number) => String(n).padStart(2, "0");

/** A local calendar day as YYYY-MM-DD. */
export const dayKey = (day: Date) =>
  `${day.getFullYear()}-${two(day.getMonth() + 1)}-${two(day.getDate())}`;

export function keyDate(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day);
}
