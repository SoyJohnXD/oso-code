export type Sale = Readonly<{ pesos: number; refund: boolean }>;

export type Branch = Readonly<{ id: string; name: string }>;

export const BRANCHES: readonly Branch[] = [
  { id: "b-01", name: "Centro" },
  { id: "b-02", name: "Laureles" },
  { id: "b-03", name: "Envigado" },
];
