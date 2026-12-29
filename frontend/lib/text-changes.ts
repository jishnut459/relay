/** Plain text, or a change with the words before and after it. */
export type Part = { text: string; change?: { to: string; used: boolean } };

/** The text as it reads with the changes in use. */
export const partText = (part: Part) =>
  part.change?.used ? part.change.to : part.text;

/** Marks what changed between two texts, word by word. */
export function textChanges(before: string, after: string): Part[] {
  const a = before.match(/\s+|\S+/g) ?? [],
    b = after.match(/\s+|\S+/g) ?? [];
  const n = a.length,
    m = b.length;
  const lcs = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      lcs[i][j] =
        a[i] === b[j]
          ? lcs[i + 1][j + 1] + 1
          : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const parts: Part[] = [];
  let i = 0,
    j = 0,
    was = "",
    now = "";
  const flush = () => {
    if (was !== now) parts.push({ text: was, change: { to: now, used: true } });
    was = now = "";
  };
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      // A space between two changed words belongs to the change.
      const joins = /^\s+$/.test(a[i]) && (was || now) && a[i + 1] !== b[j + 1];
      if (joins) {
        was += a[i];
        now += b[j];
      } else {
        flush();
        parts.push({ text: a[i] });
      }
      i++;
      j++;
    } else if (j >= m || (i < n && lcs[i + 1][j] >= lcs[i][j + 1]))
      was += a[i++];
    else now += b[j++];
  }
  flush();
  return parts;
}
