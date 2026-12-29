# Initiative Leap

A project to sync Avrae Initiative State with the Owlbear map.

The backend is a simple node application running an `express` API. It communicates with a mongodb database and starts a discord bot using `discord.js`.

The extension is a micro-frontend using `Vue` and the `Owlbear` SDK. It communicates with the backend using `socket.io`.

The files in `extension/public` are served as they are. `manifest.json` and `help.html` have to stay at the top level, because people install and open them by their address. `conditions`, `effects` and `util` have the images which are drawn on tokens. Scenes save the addresses of those, so moving them breaks what is already drawn.

The GM's extension can also draw the map as players see it (`extension/src/managers/MapImage.ts`), which the bot posts in the combat channel. It does so at every turn and after visible tokens move, or only when someone uses `/map show`, depending on what the GM chose. `/map me` shows someone the map around their own character, which only they can see. The backend knows which tabs can draw the map (`backend/src/app/mapTabs.ts`) and says so in Discord when none is open. `/map link` gives a code that allows one browser to post there.

The bot registers its slash commands for every server when it starts, and they also work in servers it is added to later. `DISCORD_CLIENT_ID` and `DISCORD_GUILD_ID` are not used.

To run the backend while developing, use `npm install` and then `nodemon` in `backend`. It restarts after every change. `backend/nodemon.json` starts it with `node --import tsx` instead of `npx tsx`, because on Windows nodemon could leave an old copy running behind `npx`.
