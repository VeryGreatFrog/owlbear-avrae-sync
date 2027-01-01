import type { PermissionsBitField } from "discord.js";

/** The labels of the permissions which are missing, as text for a message. Empty when there are none. */
export const describeMissing = (required: Record<string, bigint>, permissions: Readonly<PermissionsBitField>) =>
	Object.entries(required).filter(([, flag]) => !permissions.has(flag)).map(([label]) => `**${label}**`).join(" and ");

export const toCodeBlock = (text: string) => `\`\`\`\n${text}\n\`\`\``;
