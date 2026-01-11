// Date utilities for sports data ingestion

export function formatYYYYMMDD(d: Date): string {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}${mm}${dd}`;
}

export function addDays(d: Date, days: number): Date {
  const copy = new Date(d);
  copy.setDate(copy.getDate() + days);
  return copy;
}

export function dateRangeDays(back: number, ahead: number): string[] {
  const today = new Date();
  const dates: string[] = [];

  for (let i = -back; i <= ahead; i++) {
    dates.push(formatYYYYMMDD(addDays(today, i)));
  }
  return dates;
}
