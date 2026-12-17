export function pluralize(count: number, word: string): string {
  return count > 1 ? `${count} ${word}s` : `${count} ${word}`;
}

export function slugify(text: string): string {
  return text.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-");
}
