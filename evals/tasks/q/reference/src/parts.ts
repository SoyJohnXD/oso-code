export type Part = Readonly<{
  name: string;
  supplier: string;
  quantity: number;
  unitCents?: number;
}>;
