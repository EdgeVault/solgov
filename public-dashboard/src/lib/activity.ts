// Fallback for an event type with no label yet: "SomeNewEvent" or "SOME_EVENT" becomes "Some new event",
// so a raw code name never reaches the public feed.
export function humaniseEventType(t: string): string {
  const words = t.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').trim().toLowerCase();
  return words ? words[0].toUpperCase() + words.slice(1) : t;
}
