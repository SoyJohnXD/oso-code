export const max_len = 80;

export function pluralize(word: string): string {
  return word.endsWith("s") ? word : word + "s";
}
