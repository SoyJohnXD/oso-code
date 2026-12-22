const CENTS_PER_LETTER = 250;

export function letterPriceOf(text: string): number {
  return text.trim().length * CENTS_PER_LETTER;
}
