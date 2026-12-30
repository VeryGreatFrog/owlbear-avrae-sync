import { isRecord } from "../helper.js";
export const isCommand = (value) => isRecord(value) && isRecord(value.data) && typeof value.data.name === "string" && typeof value.execute === "function";
export const isBotEvent = (value) => isRecord(value) && typeof value.name === "string" && typeof value.execute === "function";
