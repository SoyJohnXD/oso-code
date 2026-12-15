export const SLUG_SEPARATOR = "-";

export function slugify(text: string): string {
  if (typeof text !== "string") throw new TypeError("slugify: expected a string");
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, SLUG_SEPARATOR)
    .replace(/^-+|-+$/g, "");
}
