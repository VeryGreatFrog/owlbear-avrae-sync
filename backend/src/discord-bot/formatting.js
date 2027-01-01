/** The labels of the permissions which are missing, as text for a message. Empty when there are none. */
export const describeMissing = (required, permissions) => Object.entries(required).filter(([, flag]) => !permissions.has(flag)).map(([label]) => `**${label}**`).join(" and ");
export const toCodeBlock = (text) => `\`\`\`\n${text}\n\`\`\``;
