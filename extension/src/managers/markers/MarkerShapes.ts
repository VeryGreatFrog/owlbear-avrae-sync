/* The outlines of what is drawn on tokens */
import type { PathCommand, Vector2 } from "@owlbear-rodeo/sdk";
import { Command } from "@owlbear-rodeo/sdk";

/** The outline of a rectangle, with separate corner radii for its left and right side */
export const roundedRect = (x: number, y: number, width: number, height: number, left: number, right: number): PathCommand[] => {
	const maxX = x + width;
	const maxY = y + height;
	// The weight which makes a conic a quarter circle
	const arc = Math.SQRT1_2;
	return [
		[Command.MOVE, x + left, y],
		[Command.LINE, maxX - right, y],
		[Command.CONIC, maxX, y, maxX, y + right, arc],
		[Command.LINE, maxX, maxY - right],
		[Command.CONIC, maxX, maxY, maxX - right, maxY, arc],
		[Command.LINE, x + left, maxY],
		[Command.CONIC, x, maxY, x, maxY - left, arc],
		[Command.LINE, x, y + left],
		[Command.CONIC, x, y, x + left, y, arc],
		[Command.CLOSE]
	];
};

/** The outline of a heart with the given width and height, centered on 0,0 */
export const heartCommands = (size: number): PathCommand[] => {
	const at = (value: number) => value * size;
	return [
		[Command.MOVE, 0, at(0.5)],
		[Command.CUBIC, at(-0.2), at(0.32), at(-0.5), at(0.12), at(-0.5), at(-0.18)],
		[Command.CUBIC, at(-0.5), at(-0.52), at(-0.12), at(-0.56), 0, at(-0.26)],
		[Command.CUBIC, at(0.12), at(-0.56), at(0.5), at(-0.52), at(0.5), at(-0.18)],
		[Command.CUBIC, at(0.5), at(0.12), at(0.2), at(0.32), 0, at(0.5)],
		[Command.CLOSE]
	];
};

const heartbeat: Vector2[] = [
	{ x: -0.5, y: 0 },
	{ x: -0.18, y: 0 },
	{ x: -0.07, y: -0.2 },
	{ x: 0.07, y: 0.2 },
	{ x: 0.18, y: 0 },
	{ x: 0.5, y: 0 }
];

/** The line of a heartbeat across a heart of the same size */
export const heartbeatCommands = (size: number): PathCommand[] =>
	heartbeat.map(({ x, y }, index): PathCommand =>
		[index === 0 ? Command.MOVE : Command.LINE, x * size, y * size - size * 0.04]);

/** The outline of a skull with the given width and height, centered on 0,0. The eyes and nose are holes when it is filled by the even-odd rule. */
export const skullCommands = (size: number): PathCommand[] => {
	const at = (value: number) => value * size;
	const eye = (x: number) => roundedRect(at(x - 0.125), at(-0.14), at(0.25), at(0.25), at(0.125), at(0.125));
	return [
		[Command.MOVE, at(-0.24), at(0.25)],
		[Command.CUBIC, at(-0.42), at(0.21), at(-0.47), at(0.06), at(-0.47), at(-0.07)],
		[Command.CUBIC, at(-0.47), at(-0.33), at(-0.27), at(-0.5), 0, at(-0.5)],
		[Command.CUBIC, at(0.27), at(-0.5), at(0.47), at(-0.33), at(0.47), at(-0.07)],
		[Command.CUBIC, at(0.47), at(0.06), at(0.42), at(0.21), at(0.24), at(0.25)],
		[Command.LINE, at(0.24), at(0.42)],
		[Command.QUAD, at(0.24), at(0.5), at(0.16), at(0.5)],
		[Command.LINE, at(-0.16), at(0.5)],
		[Command.QUAD, at(-0.24), at(0.5), at(-0.24), at(0.42)],
		[Command.CLOSE],
		...eye(-0.2),
		...eye(0.2),
		[Command.MOVE, 0, at(0.11)],
		[Command.LINE, at(0.06), at(0.22)],
		[Command.LINE, at(-0.06), at(0.22)],
		[Command.CLOSE]
	];
};

/** The lines between the teeth of a skull of the same size */
export const teethCommands = (size: number): PathCommand[] =>
	[-0.08, 0.08].flatMap((x): PathCommand[] => [
		[Command.MOVE, x * size, size * 0.34],
		[Command.LINE, x * size, size * 0.5]
	]);

/** The outline of a shield, with its top left corner at 0,0 */
export const shieldCommands = (width: number, height: number): PathCommand[] => [
	[Command.MOVE, 0, height * 0.12],
	[Command.QUAD, width * 0.3, height * 0.12, width / 2, 0],
	[Command.QUAD, width * 0.7, height * 0.12, width, height * 0.12],
	[Command.LINE, width, height * 0.5],
	[Command.QUAD, width, height * 0.82, width / 2, height],
	[Command.QUAD, 0, height * 0.82, 0, height * 0.5],
	[Command.CLOSE]
];
