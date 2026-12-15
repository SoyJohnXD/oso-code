export function titleCase(text: string): string {
  if (typeof text !== "string") throw new TypeError("titleCase: expected a string");
  return text
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase())
    .join(" ");
}
