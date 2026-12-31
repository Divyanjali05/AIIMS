/**
 * "1 record" / "2 records": a count with the right form of its noun (QA BUG-019).
 * Pass the plural when it is not just the singular plus "s" (for example quiz → quizzes).
 */
export function pluralize(
  count: number,
  singular: string,
  plural: string = `${singular}s`
): string {
  return `${count} ${count === 1 ? singular : plural}`;
}
