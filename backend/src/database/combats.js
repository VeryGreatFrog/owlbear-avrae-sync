import { broadcastInit, getIO } from "../app/socket.js";
import { createQueue } from "../helper.js";
import { activeOnly, collections, trackedMessageCache } from "./database.js";
import { isLikelyPlayer, readInitiative, toResponse, updateDead } from "./initiative.js";
// Changes build on the state before them, so they have to run one at a time
const queueChange = createQueue();
const enqueue = async (change) => queueChange(async () => {
    if (!collections.activeInits)
        throw new Error("There is no database yet");
    await change();
}).catch(error => console.error("Could not change the initiative: ", error));
const turnListeners = [];
/** Run something when the turn changes in a combat */
export const onTurn = (listener) => {
    turnListeners.push(listener);
};
/** Initiatives which were saved before the state, or the round in it, was tracked are read from their message */
const getState = ({ content, state }) => state?.round !== undefined ? state : readInitiative(content, state);
const getCombatId = ({ combatId, messageId }) => combatId ?? messageId;
const getCurrentNames = ({ combatants }) => combatants.filter(({ isCurrentTurn }) => isCurrentTurn).map(({ name }) => name);
/** The round and whose turn it is, as text which can be compared. Empty when it is nobody's turn. */
const describeTurn = (state) => {
    const names = getCurrentNames(state);
    return names.length > 0 ? JSON.stringify([state.round, ...names]) : "";
};
/** Start tracking a pinned initiative message, in place of the one before it in this channel */
export const insertInit = async (init) => enqueue(async () => {
    const { channelId, messageId, content } = init;
    const known = await collections.activeInits?.find({ channelId }).toArray() ?? [];
    // A channel has one combat at a time, so an older message, or one which already ended, was only pinned again
    if (known.some(other => BigInt(other.messageId) > BigInt(messageId) || (other.messageId === messageId && other.endedAt !== undefined)))
        return;
    // Avrae moves a running combat to a new message when the initiative is rerolled
    const previous = known.find(({ endedAt }) => endedAt === undefined);
    const state = readInitiative(content, previous ? getState(previous) : undefined);
    await collections.activeInits?.insertOne({
        ...init,
        lastUpdated: Date.now(),
        state,
        combatId: previous ? getCombatId(previous) : messageId,
        dead: updateDead(previous?.dead ?? [], state),
        controllers: previous?.controllers
    });
    trackedMessageCache.add(messageId);
    await collections.activeInits?.deleteMany({ _id: { $in: known.map(({ _id }) => _id) } });
    known.filter(other => other.messageId !== messageId).forEach(other => trackedMessageCache.delete(other.messageId));
    broadcastInit(channelId);
});
/** Read a new version of a tracked message */
export const updateInit = async (messageId, content) => enqueue(async () => {
    const active = { messageId, ...activeOnly };
    const current = await collections.activeInits?.findOne(active);
    if (!current)
        return;
    const before = getState(current);
    const state = readInitiative(content, before);
    await collections.activeInits?.updateMany(active, { $set: { content, state, dead: updateDead(current.dead ?? [], state) } });
    broadcastInit(current.channelId);
    const turn = describeTurn(state);
    if (turn !== "" && turn !== describeTurn(before))
        turnListeners.forEach(listener => listener(current.channelId));
});
/**
 * Remember that the combat in a channel ended, so that the extension also finds out when it was not open at the time.
 * Only for combats which certainly ended, as this clears the tokens.
 * @param channelId The channel of the combat
 * @param saidInId The message which says so. A combat which started after it is another one.
 */
export const endInit = async (channelId, saidInId) => enqueue(async () => {
    const current = await collections.activeInits?.findOne({ channelId, ...activeOnly });
    if (!current || BigInt(current.messageId) > BigInt(saidInId))
        return;
    await collections.activeInits?.updateMany({ messageId: current.messageId }, { $set: { endedAt: Date.now(), content: "" }, $unset: { state: "", controllers: "" } });
    trackedMessageCache.delete(current.messageId);
    broadcastInit(channelId);
    getIO().emit("updateGuild", current.guildId);
});
/** Remember who has which combatant, until the combat ends */
export const learnControllers = async (channelId, controllers) => enqueue(async () => {
    const active = { channelId, ...activeOnly };
    const known = (await collections.activeInits?.findOne(active))?.controllers ?? [];
    const names = controllers.map(({ name }) => name);
    await collections.activeInits?.updateOne(active, { $set: { controllers: [...known.filter(({ name }) => !names.includes(name)), ...controllers] } });
});
/** Stop tracking a message which was unpinned. That does not mean the combat ended, so the tokens stay as they are. */
export const untrackInit = async (messageId) => enqueue(async () => {
    await collections.activeInits?.deleteMany({ messageId, ...activeOnly });
    trackedMessageCache.delete(messageId);
});
/** The round and whose turn it is in the combat of a channel, or nothing when there is no combat */
export const getActiveTurn = async (channelId) => {
    const current = await collections.activeInits?.findOne({ channelId, ...activeOnly });
    if (!current)
        return undefined;
    const state = getState(current);
    const { round = 0, combatants } = state;
    return {
        round,
        names: getCurrentNames(state),
        guildId: current.guildId,
        messageId: current.messageId,
        // Only who is listed by name in the message, which everyone in the channel can read
        combatants: combatants
            .filter(({ groupSize, isHidden }) => groupSize === undefined && !isHidden)
            .map(combatant => ({ name: combatant.name, isPlayer: isLikelyPlayer(combatant) })),
        controllers: current.controllers ?? []
    };
};
/** What the extension gets to know about a channel */
export const getInitiativeAnswer = async (channelId) => {
    const init = await collections.activeInits?.findOne({ channelId, channelName: { $ne: "" } });
    if (!init)
        return { error: "No initiative for that channel found" };
    const history = { combatId: getCombatId(init), dead: init.dead ?? [] };
    return init.endedAt !== undefined
        ? { ended: true, ...history }
        : { ...toResponse(getState(init)), ...history };
};
