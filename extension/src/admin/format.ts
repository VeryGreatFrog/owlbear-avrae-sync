/* How the admin page writes times and dates */

export const formatTime = (time: number) => new Date(time).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** A date, or a question mark when it is not known */
export const formatDate = (time: number) => time > 0 ? new Date(time).toLocaleDateString(undefined, { dateStyle: "medium" }) : "?";

/** One of the days which the numbers are saved for, which are in UTC */
export const formatDay = (day: number) => new Date(day).toLocaleDateString(undefined, { dateStyle: "medium", timeZone: "UTC" });
