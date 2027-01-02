# How Initiative Leap works

This is for people who change the code. To run it, see the [README](../README.md).

- [From Avrae to a token](#from-avrae-to-a-token)
- [Where to find things](#where-to-find-things)
- [What the two parts send each other](#what-the-two-parts-send-each-other)
- [What is saved where](#what-is-saved-where)
- [Catching up](#catching-up)
- [When something fails](#when-something-fails)
- [The map in Discord](#the-map-in-discord)
- [Things that are easy to break](#things-that-are-easy-to-break)
- [Common changes](#common-changes)

## From Avrae to a token

```mermaid
flowchart LR
    avrae[Avrae edits its<br>initiative message] --> bot[Bot reads<br>the message]
    bot --> db[(MongoDB)]
    db -- "initUpdate, by socket" --> ext[Extension of<br>everyone in the room]
    ext -- "GET /api/getInit" --> db
    ext --> gm[One extension<br>draws on the tokens]
```

1. Avrae has one message per combat and edits it at every change. Discord tells the bot, and `discord-bot/events/messageUpdate.ts` decides whether a combat started, changed or ended. This only works for combats that were started with `!start`, see [Text of messages](#things-that-are-easy-to-break).
2. `avrae/message.ts` reads the text of the message. Avrae leaves things out when it gets too long, so `avrae/initiative.ts` fills that in with what earlier versions said.
3. `database/combats.ts` saves the result and sends `initUpdate` with the ID of the channel to every open extension.
4. An extension that is connected to that channel asks for the combat with `/api/getInit`.
5. `managers/combat/TokenManager.ts` compares it with what was drawn last (in `managers/combat/TokenDrawing.ts`), and only changes the tokens that differ. Only one extension draws after an update, as the markers would otherwise be added more than once. That is the one of a GM, or of a player while there is no GM (`managers/combat/Drawer.ts`). The others see them because Owlbear shares the scene.

Nothing is sent back to Avrae.

## Where to find things

### `backend/src`

| Place | What it does |
| --- | --- |
| `contract.ts` | The types of everything the backend and the extension send each other |
| `avrae/` | Everything that depends on Avrae: reading its messages, and the `!start` alias |
| `app/` | The web server: routes and the socket |
| `app/status.ts` | Whether the database and Discord can be reached |
| `app/map/` | Everything for the map in Discord |
| `app/admin/overview.ts` | The data of the admin page. How to sign in is only in `app/admin/session.ts`. |
| `app/admin/reports.ts` | What open extensions tell about their room, what is used in it and what failed |
| `app/admin/alerts.ts` | Sends the owner of the bot a direct message about new problems and long outages |
| `database/` | Reading and saving combats, and the links for the map |
| `database/admin/growth.ts` | The numbers of each day, and which servers added or removed the bot |
| `database/admin/problems.ts` | Remembers every error and warning that is logged |
| `discord-bot/` | The bot: logging in, catching up and registering commands |
| `discord-bot/events/`, `discord-bot/commands/` | One file per Discord event or slash command, which `client.ts` loads by itself |

### `extension/src`

| Place | What it does |
| --- | --- |
| `main.ts` | Starts every part, so that the others still work when one fails |
| `socket.ts` | The connection to the backend |
| `storage.ts` | What the extension remembers in the browser |
| `components/` | The parts of the extension window |
| `composables/` | What those parts use to stay up to date, like the connected server or whether someone is a GM |
| `admin/` | The admin page, which is a page of its own (`admin.html`) and does not run in Owlbear |
| `managers/room/RoomSettings.ts` | The Discord server and channel that the room is connected to, and the other choices of the GM for the whole room |
| `managers/room/Reports.ts` | Tells the backend which room this is, what is used in it and what failed. Other files say so with `noteUse` in `managers/room/Uses.ts`. |
| `managers/combat/TokenManager.ts` | Decides when to load the combat and when to update the tokens |
| `managers/combat/TokenDrawing.ts` | Updates the tokens in the open scene |
| `managers/combat/TokenChanges.ts` | Notices tokens that were added, renamed or resized, or lost their markers |
| `managers/combat/MonsterHealth.ts` | Decides whose health players see. The tokens, the list of players and so the map in Discord all follow it. |
| `managers/combat/Drawer.ts` | Decides whose extension draws on the tokens and saves the moves |
| `managers/markers/TokenMarkers.ts` | Decides which markers on a token have to change |
| The other files in `managers/markers/` | Drawing those markers |
| `managers/markers/MarkerPlaces.ts` | Finds markers which stayed behind when their token was moved, so that they are drawn again |
| `managers/markers/EffectIcons.ts` | Which icon an effect gets, and which effects are on the token with the setting of the GM. The others get an invisible marker, for the menu of the token. |
| `managers/markers/EffectMenu.ts`, `effects/` | The list of effects in the menu of a token, which is a page of its own (`token-effects.html`) |
| `managers/tokens/NameLinks.ts` | Matching combatants to tokens |
| `managers/movement/` | The moves of the current turn: `Moves.ts` reads and saves them, `Movement.ts` shows them and `MoveUndo.ts` takes them back |
| `managers/tokens/TokenPlacing.ts`, `TokenImages.ts`, `FreeSpots.ts` | Placing tokens for combatants without one |
| `managers/tokens/DeadTokens.ts` | Deleting the tokens of dead creatures |
| `managers/map/` | Drawing the map and sending it to Discord |

### `extension/public`

These files are served as they are.

| Place | What it is |
| --- | --- |
| `manifest.json` | What people install in Owlbear |
| `help.html` | The Help page, with its pictures in `screenshots`. Replace those when the extension looks different. |
| `conditions`, `effects`, `util` | The images that are drawn on tokens |
| `tokens` | The images of new tokens, when the GM did not choose one |

## What the two parts send each other

The types are in `backend/src/contract.ts`, except for those of the map routes.

| Route | What it does |
| --- | --- |
| `GET /api/bot` | The ID of the bot and the command that adds `!start`, for the help page |
| `GET /api/getInit/:id` | The combat in a channel, that it ended, or that there is none |
| `POST /api/map/link` | Trades a code from `/map link` for a token |
| `DELETE /api/map/link/:channelId` | Removes the link of this browser |
| `POST /api/map/picture/:channelId` | Posts a picture of the map |
| `POST /api/admin/session` | Signs in to the admin page with a code from Discord, and sets a cookie. `DELETE` signs out. |
| `GET /api/admin/overview` | Everything on the admin page |
| `DELETE /api/admin/problems/:key` | Clears a problem |
| `POST /api/admin/message` | Sends the owner of the bot a test message |

The last three need that cookie, and also answer during an outage. The two before the admin routes need the token as `Authorization: Bearer <token>`. During an outage of the database, every route except `/api/bot` and the admin routes answers with status 503 and `{ "error": "database" }`. `/api/bot` does that with `"discord"` until the bot has logged in.

| Socket event | From | What it says |
| --- | --- | --- |
| `status` | Backend | What can't be reached, or `ok`. Sent at every connection and every change. |
| `initUpdate` | Backend | The combat in a channel changed |
| `updateGuild` | Backend | The channels of a server may have changed |
| `drawMap` | Backend | Asks a tab for a picture of the map |
| `getChannels` | Extension | Asks for the channels of a server |
| `reportRoom` | Extension | Which room this is and what it is connected to, to count the rooms |
| `reportUse` | Extension | A feature was used in this room |
| `reportProblem` | Extension | Something failed |
| `mapSharing` | Extension | Which channel this tab can draw the map for |

Anyone can connect to the backend, so it has to check everything it receives.

## What is saved where

In the database `avraesync`:

| Collection | What is in it |
| --- | --- |
| `activeInits` | The last combat of each channel, which is kept after it ended until the next one |
| `mapLinks` | Which browsers may post the map in a channel. It only has a hash of each token. |
| `rooms` | When each room with the extension was last open, and what it is connected to and when each feature was last used in it. It only has a hash of the ID, as anyone with the ID can open the room. MongoDB removes it after a year. |
| `days` | How many servers and rooms there were on each day, in UTC |
| `servers` | When each server added the bot, and when it was removed. MongoDB removes it a year after that. |
| `problems` | What went wrong and how often. MongoDB removes it after 30 days. |
| `mapPictures` | The messages with the last picture and notice in a channel, to replace them |

In Owlbear and the browser:

| Place | What is in it |
| --- | --- |
| The room | The connected server and channel, name links, whether movement is shown, what players see of the health of monsters, and the address of the room |
| The scene | Which combat its tokens show with who already got a skull, and the moves of the current turn |
| The items in a scene | Which markers belong to this extension, and the last move that was taken back |
| The browser of the GM | The token and choices for the map in Discord, and the images for new tokens |

Players can read what is saved in the room and the scene, so secrets belong in the browser of the GM.

## Catching up

Discord does not repeat every change that the bot missed, and nobody has to keep the room open. So both parts look for what they missed.

**The backend** compares its combats with the messages in Discord (`discord-bot/catchUp.ts`):

- For every running combat, when the bot starts and after an outage.
- For one channel, when an extension asks for it and nobody did so for 5 minutes. This also finds a combat that the backend did not know about yet.

It looks in the last 100 messages, and in the pinned ones as Avrae may have pinned a combat that is further back. It ignores combats that did not change for 7 days, as most likely nobody ended those.

**The extension** asks for the combat when a room or scene opens, and when the connection is back. The scene remembers which combat its tokens show (`managers/combat/FollowedCombat.ts`). When that is another one now, the old markers are removed first. Creatures that died in the meantime still get their skull, but a skull that the GM removed does not come back.

This works the same for a player when there is no GM in the room, unless the room does not let players create and delete attachments and text. A GM who comes in takes over and draws everything again.

The moves of the current turn (`managers/movement/`) are saved in the scene by the same person, also when the room does not let players change markers. If Owlbear does not let a player save them, everyone goes by what their own extension saw.

One case is not covered: when a combat ended and a new one started in the meantime, creatures that died in the old one get no skull.

## When something fails

- An outage of the database or Discord counts after 10 seconds. The backend then sends `status` to every extension, which shows it at the top of its window.
- The backend keeps trying to connect to both. It only gives up when a setting is wrong or Discord closes the connection for good. The log then says what to check, and it needs a restart.
- When the extension can't load a combat, the tokens keep their last state. It tries again after 5 seconds, and then waits longer each time, up to a minute.
- A part of the extension that did not start is listed in the window (`managers/room/Failures.ts`). A click that fails gives a notification in Owlbear.

## The map in Discord

Owlbear can't make a picture of the map, so the GM's extension draws the scene again (`managers/map/MapImage.ts`).

1. `/map link` gives a code that works once, for 10 minutes. The GM enters it in the extension, and that browser gets a token for the channel.
2. The extension posts a picture at every turn and after visible tokens moved, or only when someone uses `/map show`. The GM chooses which.
3. The bot replaces its last picture in the channel with the new one.

For `/map show`, the backend asks the open tabs one by one until one of them sends a picture (`app/map/commands.ts`). It says so in Discord when no tab is open.

The picture must never show more than players see in Owlbear. When that is not certain, like in a scene with dynamic fog, there is no picture at all (`managers/map/MapFog.ts`).

## Things that are easy to break

- **Plugin ID.** `getPluginId` in `extension/src/helper.ts` still has the old name of the project. Existing rooms use it for everything they saved, so a new name would lose all of that.
- **Addresses.** People install `manifest.json` and open `help.html` by their address. Scenes save the addresses of the images on tokens, so moving those files, or the whole site, breaks what is already drawn.
- **Avrae's texts.** The backend recognizes a combat and its end by the exact text of Avrae's messages. When Avrae changes those, look at `isInitiative`, `isEnded` and `endedText` in `avrae/message.ts`.
- **Text of messages.** Without the Message Content intent, Discord leaves out the text of every message that does not mention the bot. So a combat has to be started with the `!start` alias (`avrae/startAlias.ts`), which puts a mention in its name, outside of the code block. `/setup` and the extension both show it. A combat without that mention looks like an empty message. When Avrae pinned that, `discord-bot/unreadable.ts` notices it and the extension says so.
- **Player characters.** Avrae does not say who is one. `isLikelyPlayer` in `avrae/initiative.ts` guesses it, and only they get their armor class sent to the extension.
- **`contract.ts`.** The extension only imports its types, so it can't have code that runs.

## Common changes

**Add an icon for an effect.** Put the SVG in `extension/public/effects`, and add its file name with the names of the effect to `effectNames` in `managers/markers/EffectIcons.ts`. Write those names in lowercase without punctuation. The icons are from [Game-icons.net](https://game-icons.net), so credit a new author in `help.html`.

**Add a slash command.** Add a file to `backend/src/discord-bot/commands` with a default export that fits `Command` in `modules.ts`. The bot registers it for every server when it starts.

**Listen to another Discord event.** Do the same in `events`, with `BotEvent`. The bot only gets the events of the intents in `client.ts`.

**Send something new between the two parts.** Add its type to `contract.ts`, then run `npm run typecheck` in both folders. For data from the extension, also check it in the backend.
