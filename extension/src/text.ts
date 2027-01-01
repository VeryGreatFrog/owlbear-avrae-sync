/* Changes texts for the user. The admin page uses this too, so it can't need a room. */

export const capitalizeFirstLetter = (string: string) => string.charAt(0).toUpperCase() + string.slice(1);

/** Like "1 token" or "3 tokens" */
export const countOf = (amount: number, one: string, more = `${one}s`) => `${amount} ${amount === 1 ? one : more}`;

/** An effect without its duration, which Avrae puts behind it in square brackets */
export const removeDuration = (effect: string) => effect.replace(/\s*\[[^\]]*(?:\]|$)/g, "");
