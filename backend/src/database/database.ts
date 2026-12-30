import type { Collection } from "mongodb";
import type { InitData } from "./combats.js";
import type { MapCharacter } from "./mapCharacters.js";
import type { MapLink, MapPicture } from "./mapLinks.js";
import { MongoClient, ServerApiVersion } from "mongodb";
import { setWorking } from "../app/status.js";

const retryDelayMs = 10_000;

/** Not set until the database was reached for the first time */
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

/** Remember which messages to watch */
const loadMessageCache = async () => {
	const inits = await collections.activeInits?.find(activeOnly, { projection: { _id: 0, messageId: 1 } }).toArray() ?? [];
	for (const { messageId } of inits)
		trackedMessageCache.add(messageId);
	console.info(`MongoDB: Loaded ${trackedMessageCache.size} messages to the cache to watch.`);
};

const createClient = () => new MongoClient(process.env.MONGO_DB_CONNECTION ?? "", {
	// Set the Stable API version
	serverApi: {
		version: ServerApiVersion.v1,
		strict: true,
		deprecationErrors: false
	},
	// Say soon that the database can't be reached, instead of letting everything wait for it
	serverSelectionTimeoutMS: 10_000,
	monitorCommands: true
});

/** Connect to the database, and keep trying while it can't be reached. Once connected, the client reconnects by itself. */
export const startDatabase = async () => {
	let client: MongoClient;
	try {
		client = createClient();
	}
	catch (error) {
		console.error("The address of the database is not valid. Check MONGO_DB_CONNECTION in backend/.env, and restart. ", error);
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
		await loadMessageCache();

		client.on("topologyDescriptionChanged", ({ newDescription }) =>
			setWorking("database", [...newDescription.servers.values()].some(({ isWritable }) => isWritable)));
		setWorking("database", true);
		console.info(`MongoDB: Established connection with ${database.databaseName}.`);
	}
	catch (error) {
		console.error(`Could not connect to the database, trying again in ${retryDelayMs / 1000} seconds: `, error);
		await client.close().catch(() => {});
		setTimeout(() => void startDatabase(), retryDelayMs);
	}
};
