import type { Collection } from "mongodb";
import type { InitData } from "./api.js";
import type { MapCharacter } from "./mapCharacters.js";
import type { MapLink, MapPicture } from "./mapLinks.js";
import { MongoClient, ServerApiVersion } from "mongodb";

/** Not set while there is no database */
export const collections: {
	activeInits?: Collection<InitData>;
	mapLinks?: Collection<MapLink>;
	mapPictures?: Collection<MapPicture>;
	mapCharacters?: Collection<MapCharacter>;
} = {};

/** The filter for combats which did not end */
export const activeOnly = { endedAt: { $exists: false } };

/** The IDs of the initiative messages of all active combats */
export const trackedMessageCache = new Set<string>();

export const startDatabase = async () => {
	let client;
	try {
		// Create a MongoClient with a MongoClientOptions object to set the Stable API version
		client = new MongoClient(process.env.MONGO_DB_CONNECTION ?? "", {
			serverApi: {
				version: ServerApiVersion.v1,
				strict: true,
				deprecationErrors: false
			},
			monitorCommands: true
		});
	}
	catch (error) {
		console.error(`Invalid mongodb connection url. ${error}`);
		return;
	}

	try {
		await client.connect();
		const database = client.db("avraesync");
		// Leave out undefined values, as they would come back as null
		collections.activeInits = database.collection("activeInits", { ignoreUndefined: true });
		collections.mapLinks = database.collection("mapLinks");
		collections.mapPictures = database.collection("mapPictures");
		collections.mapCharacters = database.collection("mapCharacters");

		console.info(`MongoDB: Established connection ${database.databaseName} with ${(await database.collections()).length} collections.`);
	}
	catch (error) {
		console.error("Could not connect to the database: ", error);
		await client.close();
	}
};

/** Remember which messages to watch. Has to run after the bot is logged in. */
export const loadMessageCache = async () => {
	if (!collections.activeInits)
		return;
	const inits = await collections.activeInits.find(activeOnly, { projection: { _id: 0, messageId: 1 } }).toArray();
	for (const { messageId } of inits)
		trackedMessageCache.add(messageId);
	console.info(`MongoDB: Loaded ${trackedMessageCache.size} messages to the cache to watch.`);
};
