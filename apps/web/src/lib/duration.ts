/** Minutes as hours and minutes: "45 min", "1 h", "1 h 30 min". */
export function formatMinutes(minutes: number) {
  const hours = Math.floor(minutes / 60), rest = minutes % 60;
  if (!hours) return `${rest} min`;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

/** Typed minutes as a whole number from min to max; null when it is not one. */
export function parseMinutes(text: string, min: number, max: number) {
  if (!text.trim()) return null;
  const value = Number(text);
  return Number.isInteger(value) && value >= min && value <= max ? value : null;
}
