import type { Request } from "express";
import { Buffer } from "node:buffer";

/** The longest name of a combatant or token which is used in a message or picked from a list */
export const maxNameLength = 100;

export /** How far tokens are from the one whose turn it is, from near to far */
interface Distances {
	from: string;
	to: { name: string; distance: string }[];
}

const isJpeg = (data: unknown): data is Buffer => Buffer.isBuffer(data) && data.length > 3 && data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF;

const isText = (value: unknown): value is string => typeof value === "string" && value.length <= maxNameLength;

/** Read the distances, which come from the tokens in the room. Anything unexpected is left out. */
const parseDistances = (value: unknown): Distances | undefined => {
	if (typeof value !== "string")
		return undefined;
	const data = JSON.parse(value);
	if (!isText(data?.from) || !Array.isArray(data.to))
		return undefined;
	return { from: data.from, to: data.to.filter((entry: any) => isText(entry?.name) && isText(entry.distance)) };
};

/** Read the whole map, the optional close-up and the optional distances. Nothing when one of them is not what it should be. */
export const readUpload = async (req: Request) => {
	try {
		const form = await new Response(req.body, { headers: { "Content-Type": req.get("Content-Type") ?? "" } }).formData();
		const pictures = await Promise.all(["whole", "closeUp"].filter(name => form.has(name)).map(async (name): Promise<Buffer | undefined> => {
			const file = form.get(name);
			return file instanceof Blob ? Buffer.from(await file.arrayBuffer()) : undefined;
		}));
		const jpegs = pictures.filter(isJpeg);
		if (!form.has("whole") || jpegs.length !== pictures.length)
			return undefined;
		return { pictures: jpegs, distances: parseDistances(form.get("distances")), requestId: form.get("requestId") };
	}
	catch {
		return undefined;
	}
};
