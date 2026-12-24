// Built from parts: the en-GB short month varies between ICU versions ("Sep" or "Sept"); the boards use three letters.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const partsFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

function parts(iso: string) {
  const values = Object.fromEntries(partsFormat.formatToParts(new Date(iso)).map((part) => [part.type, part.value]));
  return { day: Number(values.day), month: MONTHS[Number(values.month) - 1], year: values.year, time: `${values.hour}:${values.minute}` };
}

/** "12 Nov 2026", as on the boards, in the reader's time zone. */
export function formatDate(iso: string): string {
  const { day, month, year } = parts(iso);
  return `${day} ${month} ${year}`;
}

/** "21 Dec 2026, 18:00", as on the boards, in the reader's time zone. */
export function formatDateTime(iso: string): string {
  return `${formatDate(iso)}, ${parts(iso).time}`;
}

/** "18:42", as on the boards, in the reader's time zone. */
export function formatTime(iso: string): string {
  return parts(iso).time;
}

/** "1 authority", "6 authorities". */
export function countOf(count: number, singular: string, plural: string): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/** Joins phrases as a sentence: the first capitalised, the rest lower case ("Publisher identity, endpoint control"). */
export function sentenceList(phrases: string[]): string {
  return phrases.map((phrase, index) => (index === 0 ? phrase : phrase.charAt(0).toLowerCase() + phrase.slice(1))).join(", ");
}

/** "MCP 2026-07-28, 2025-11-25". */
export function versionList(protocol: string, versions: string[]): string {
  return `${protocol} ${versions.join(", ")}`;
}
