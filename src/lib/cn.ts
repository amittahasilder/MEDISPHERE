/**
 * Minimal class name composer without adding unnecessary utility dependencies.
 */
export function cn(
  ...classes: readonly (string | false | null | undefined)[]
): string {
  return classes.filter((value): value is string => Boolean(value)).join(" ");
}
