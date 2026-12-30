import { Buffer } from "node:buffer";
import { isRecord } from "../helper.js";
/** The longest name of a combatant or token which is used in a message or picked from a list */
export const maxNameLength = 100;
const isJpeg = (data) => Buffer.isBuffer(data) && data.length > 3 && data[0] === 0xFF && data[1] === 0xD8 && data[2] === 0xFF;
const isText = (value) => typeof value === "string" && value.length <= maxNameLength;
const isDistance = (value) => isRecord(value) && isText(value.name) && isText(value.distance);
/** Read the distances, which come from the tokens in the room. Anything unexpected is left out. */
const parseDistances = (value) => {
    if (typeof value !== "string")
        return undefined;
    const data = JSON.parse(value);
    if (!isRecord(data) || !isText(data.from) || !Array.isArray(data.to))
        return undefined;
    return { from: data.from, to: data.to.filter(isDistance) };
};
/** Read the whole map, the optional close-up and the optional distances. Nothing when one of them is not what it should be. */
export const readUpload = async (req) => {
    try {
        const form = await new Response(req.body, { headers: { "Content-Type": req.get("Content-Type") ?? "" } }).formData();
        const pictures = await Promise.all(["whole", "closeUp"].filter(name => form.has(name)).map(async (name) => {
            const file = form.get(name);
            return file instanceof Blob ? Buffer.from(await file.arrayBuffer()) : undefined;
        }));
        const jpegs = pictures.filter(isJpeg);
        const [whole, closeUp] = jpegs;
        if (!form.has("whole") || !whole || jpegs.length !== pictures.length)
            return undefined;
        const sent = closeUp ? [whole, closeUp] : [whole];
        return { pictures: sent, distances: parseDistances(form.get("distances")), requestId: form.get("requestId") };
    }
    catch {
        return undefined;
    }
};
