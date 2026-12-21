import type { Branch, Sale } from "./branches.ts";

export type ReadSales = (branch: Branch, date: string) => readonly Sale[];

export function reportCsv(branches: readonly Branch[], date: string, read: ReadSales): string {
  const rows = branches.map((branch) => {
    const total = read(branch, date).reduce((sum, sale) => sum + (sale.refund ? -sale.pesos : sale.pesos), 0);
    return `${branch.name},${total}`;
  });
  return ["branch,total", ...rows].join("\n");
}
