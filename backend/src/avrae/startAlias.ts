/**
 * The Avrae alias which starts a combat, or renames the one in the channel, so that its name mentions the bot.
 * Without the Message Content intent, Discord only shows the bot messages which mention it. Mentions do not count in
 * a code block, so the name closes the block of Avrae and opens another one. Avrae makes the three backticks itself,
 * as a code block in Discord can not contain them.
 * It runs "!init" through "multiline", as that is the form which was seen to work in Discord. Options after "!start"
 * end up behind the name, so that has to stay the last thing in it.
 * Only the name has double quotes around it. Avrae refuses the command when there are more of them inside.
 */
export const buildStartAlias = (botId: string) =>
	`!servalias start multiline\n!init {{'meta' if combat() else 'begin'}} -name "Combat{{'\`'*3}} <@${botId}> {{'\`'*3}}md\nInitiative"`;
