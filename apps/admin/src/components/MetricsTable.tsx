import type { AdminMetricsResponse } from "@thebingofi/protocol";

import { TableWrap } from "@/components/ui";
import { METRICS_COLUMNS } from "@/lib/metricsTable";

/** One row per UTC day (newest first) and the window total. Hover a header for its definition. */
export function MetricsTable({ data }: { readonly data: AdminMetricsResponse }) {
  return (
    <TableWrap>
      <table className="tbl">
        <thead>
          <tr>
            <th scope="col">Day (UTC)</th>
            {METRICS_COLUMNS.map((column) => (
              <th key={column.label} scope="col" className="num" title={column.title}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.rows.map((row) => (
            <tr key={row.day}>
              <td className="font-mono whitespace-nowrap">{row.day}</td>
              {METRICS_COLUMNS.map((column) => {
                const value = column.cell(row);
                return (
                  <td key={column.label} className={`num whitespace-nowrap ${value === "not yet" ? "text-ink-2" : ""}`}>
                    {value}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="font-semibold *:border-t-2 *:border-line">
            <th scope="row">Window</th>
            {METRICS_COLUMNS.map((column) => (
              <td key={column.label} className="num whitespace-nowrap">
                {column.total ? column.total(data.totals) : ""}
              </td>
            ))}
          </tr>
        </tfoot>
      </table>
    </TableWrap>
  );
}
