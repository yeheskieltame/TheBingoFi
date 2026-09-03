/**
 * Time-of-day bucket for the Home greeting row ("Good evening, NAME" - the
 * launcher reference's opening line). Pure so it is testable without a DOM
 * or a fake clock: the caller passes the LOCAL hour it read
 * (`new Date().getHours()`), which also keeps the greeting honest for a
 * player whose timezone is nothing like the server's.

 */
export function greetingKeyFor(hour: number): "morning" | "afternoon" | "evening" {
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 18) return "afternoon";
  return "evening";
}
