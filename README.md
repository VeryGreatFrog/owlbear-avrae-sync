# Initiative Leap

A project to sync Avrae Initiative State with the Owlbear map.

The backend is a simple node application running an `express` API. It communicates with a mongodb database and starts a discord bot using `discord.js`.

The extension is a micro-frontend using `Vue` and the `Owlbear` SDK. It communicates with the backend using `socket.io`.

The GM's extension can also draw the map as players see it (`extension/src/managers/MapImage.ts`), which the bot posts in the combat channel at every turn and after visible tokens move. `/map link` gives a code that allows one browser to post there.

The bot registers its slash commands when the backend starts. With `DISCORD_GUILD_ID` in `backend/.env` they only exist in that server, which is meant for testing. Leave it out to register them for every server the bot is in.
