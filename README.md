# Initiative Leap

Shows the initiative of [Avrae](https://avrae.io/) in Discord on the tokens in an [Owlbear Rodeo](https://www.owlbear.rodeo/) room: health, conditions, whose turn it is and more. It can also post the map in Discord.

> [!WARNING]
> **Start every combat with `!start`, not with `!init begin`.** Otherwise Initiative Leap can't see it. [Add `!start` to Avrae](#add-start-to-avrae) first.

It has two parts:

- **`backend`** is a Node.js server. It runs a Discord bot that reads the initiative messages of Avrae, saves them in MongoDB and tells the extension about changes.
- **`extension`** is the Owlbear Rodeo extension, made with Vue and Vite. It draws the initiative on the tokens.

| To read about | See |
| --- | --- |
| Using it in a game | [`extension/public/help.html`](extension/public/help.html), which is the Help page in the extension |
| Running it on your own computer | [Run it locally](#run-it-locally) |
| Putting it online | [Build and host it](#build-and-host-it) |
| How the code works | [`docs/architecture.md`](docs/architecture.md) |

## Run it locally

You need:

- Node.js 22.22.2 or newer in version 22, or 24.15.0 or newer. The linter needs these.
- A MongoDB database.
- A Discord server where you can add bots, with Avrae in it.
- An Owlbear Rodeo account.

### 1. Make a Discord bot

1. Make an application in the [Discord developer portal](https://discord.com/developers/applications). The Help page calls it the Initiative Leap bot, so name it Initiative Leap if other people will use it.
2. On its **Bot** page, copy the token. You can leave **Message Content Intent** off.
3. Fill in the application ID in this link, open it, and add the bot to your server:

   ```
   https://discord.com/oauth2/authorize?client_id=APPLICATION_ID&scope=bot%20applications.commands&permissions=274878008320
   ```

The link asks for these permissions:

| Permission | What it is for |
| --- | --- |
| View Channel, Read Message History | Reading the initiative |
| Send Messages, Send Messages in Threads, Attach Files | Posting the map, so only needed for that |

#### Add `!start` to Avrae

> [!WARNING]
> **Every combat has to be started with `!start`.** The bot can't see a combat that was started with `!init begin`.

Discord only shows the bot messages that mention it. `!start` is an alias that puts that mention in the name of the combat. Type `/setup` in Discord to get it, or copy it from the extension, and paste it once in your server. In a combat that already runs, `!start` changes the name, and the combat shows up at its next change.

The bot misses the end of a combat when Avrae can't send a DM to whoever ends it, as it can't read the other message about that. The next combat then takes its place.

### 2. Start a database

Any MongoDB works. With Docker, this starts one that only your own computer can reach:

```
docker run -d --name initiative-leap-mongo -p 127.0.0.1:27017:27017 mongo
```

The backend makes the database `avraesync` and its collections by itself.

### 3. Start the backend

Copy `backend/.env.example` to `backend/.env` and fill in the [settings](#settings). Then:

```
cd backend
npm install
npx nodemon
```

It restarts after every change. It is ready when it says `Status: everything is connected.`

### 4. Start the extension

In another terminal:

```
cd extension
npm install
npm run dev
```

While developing, the extension expects the backend on port 3000.

### 5. Add it to Owlbear Rodeo

1. In your Owlbear Rodeo profile, choose **Add Extension** and enter `http://localhost:5173/manifest.json`.
2. Open a room where you are the GM, and turn on Initiative Leap in the extensions menu.
3. Continue with [the Help page](http://localhost:5173/help.html), from connecting your Discord server.

### When it doesn't work

| Problem | What to check |
| --- | --- |
| Owlbear says `Failed to fetch` when adding the extension | Use `localhost` and not `127.0.0.1`, and allow owlbear.rodeo to reach your local network in the site permissions of your browser. |
| The backend says it can't connect to the database | Whether MongoDB runs, and `MONGO_DB_CONNECTION`. It keeps trying every 10 seconds. |
| `Discord does not accept the bot token` | `DISCORD_BOT_TOKEN`, and restart the backend after changing it. |
| `Could not listen to port 3000` | Another program, or another copy of the backend, uses that port. |
| A combat does not show up | Whether it was started with `!start` instead of `!init begin`, and whether `/setup` says that the bot can't see that channel. |

## Settings

The backend reads these from `backend/.env`. Environment variables with the same name win over that file. Never commit `.env`, as it has the bot token.

| Name | Required | What it is |
| --- | --- | --- |
| `MONGO_DB_CONNECTION` | Yes | The address of the database, like `mongodb://127.0.0.1:27017` |
| `DISCORD_BOT_TOKEN` | Yes | The token of the bot |
| `DISCORD_CLIENT_SECRET` | No | The client secret of the same application. Only signing in to the [admin page](#admin-page) needs it. |
| `PORT` | No | The port of the server, which is 3000 without it. Leave the line out instead of leaving it empty. |
| `frontendPath` | No | The folder with the built extension, seen from where the backend is started. This is `../extension` without it, which is right for the [build](#build-and-host-it). |

Older `.env` files can also have `DISCORD_CLIENT_ID` and `DISCORD_GUILD_ID`. Those are not used.

## Admin page

`/admin.html` shows how many servers have the bot, how many rooms use the extension, and what goes wrong. While developing, that is `http://localhost:5173/admin.html`.

You sign in with Discord, and only the owner of the bot's application gets in. For an application of a team, that is the owner of the team. To set it up, open your application in the [Discord developer portal](https://discord.com/developers/applications) and go to **OAuth2**:

1. Under **Redirects**, add `http://localhost:5173/admin.html`. Online, also add `https://your-domain/admin.html`.
2. Copy the **Client Secret** to `DISCORD_CLIENT_SECRET` in `backend/.env`, and restart the backend.

Signing in lasts 30 days in that browser, also while Discord can't be reached. A new bot token signs everyone out.

- **Rooms** are the ones that were opened with the extension turned on. Owlbear doesn't say who installed it, and a room only counts from when it is opened with this version. Anyone can connect to the backend, so it is an estimate.
- **Problems** are the errors and warnings of the backend, and what failed in the extension of someone who had a room open. The same problem is counted instead of listed again, and goes away 30 days after the last time.

## Check your changes

These work in both `backend` and `extension`:

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Checks the types. In the extension, that includes the templates in the Vue files. |
| `npm run lint` | Checks the code style. Add `-- --fix` to repair what can be repaired automatically. |
| `npm run build` | Checks the types and builds to the `build` folder |

There are no automated tests, so also try your change in a real room. The types of everything the two parts send each other are in `backend/src/contract.ts`. After changing those, check both folders.

## Build and host it

`npm run build` in both folders gives `build/backend` and `build/extension`. The backend serves the extension too, so only the backend has to run:

```
cp backend/package.json build/backend/
cd build/backend
npm install --omit=dev
node index.js
```

Put a `.env` file in `build/backend` first, or set the environment variables another way. Start it from that folder, because it looks for `.env` and `../extension` from there.

Online, the extension needs an `https` address, with a proxy in front of the backend that also passes on WebSockets. People then install `https://your-domain/manifest.json`.

At every push to `main`, [a GitHub workflow](.github/workflows/main.yml) builds both parts and puts the result, with `package.json`, in the `output` branch. It does not start anything on a server.

## Questions and support

Join the [Discord server](https://discord.gg/YS7BfGGzDv) for questions, ideas and bugs. It is the server of Bestiary Builder, and Initiative Leap has its own channel there.
