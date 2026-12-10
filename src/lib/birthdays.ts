/**
 * Birthdays in the calendars of the tasks module. The Netzwerk stores the whole date (YYYY-MM-DD) on a member's
 * profile; the calendars get month and day only (MM-DD), so the age stays in the profile.
 * No imports, so `node --test` loads it.
 */

/** Month and day (MM-DD) of a stored birthday, or '' when it is no date. */
export function monthDayOf(birthday: string): string {
  return /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(birthday) ? birthday.slice(5) : ''
}

const leapYear = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0

/** Whether a birthday (MM-DD) falls on a day (YYYY-MM-DD). 29 February counts on 28 February outside leap years. */
export function birthdayOn(monthDay: string, day: string): boolean {
  const date = day.slice(5)
  return monthDay === date || (monthDay === '02-29' && date === '02-28' && !leapYear(Number(day.slice(0, 4))))
}
