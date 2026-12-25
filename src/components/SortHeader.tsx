import { useState } from "react";

export interface Sort<C extends string> {
  by: C;
  down: boolean;
}

/** Which column a table is sorted by. `largestFirst` are the columns that start from the top. */
export function useSort<C extends string>(start: Sort<C>, largestFirst: C[]) {
  const [sort, setSort] = useState(start);
  const header = (by: C, label: string) => (
    <th scope="col" className="sortable" aria-sort={sort.by !== by ? "none" : sort.down ? "descending" : "ascending"}>
      <button type="button" onClick={() => setSort({ by, down: sort.by === by ? !sort.down : largestFirst.includes(by) })}>{label}</button>
    </th>
  );
  /** Sorts by what `order` says for an ascending column. */
  const sorted = <T,>(items: T[], order: (by: C, a: T, b: T) => number) =>
    [...items].sort((a, b) => (sort.down ? -1 : 1) * order(sort.by, a, b));
  return { header, sorted };
}
