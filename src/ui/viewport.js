// Which part of the data is on screen.
//
// Moving the view never goes through the store: gestures set the ranges the
// axes are heading for, a frame loop brings the ranges on screen there and
// has them drawn. Only once everything rests are they written to the store,
// which saves them and updates the rest of the page.

import { approach } from "../chart/ranges.js";
import { graphStore } from "../store/graphStore.js";
import {
	applyKeyboardPan,
	applyKeyboardZoom,
	releaseNavigationKeys,
	stepAxisTarget,
} from "../utils/keyboard.js";
import { prefersReducedMotion } from "../utils/reducedMotion.js";
import { registerViewportCommands } from "../utils/viewportCommands.js";
import { createZoomHistory, restoreTargets } from "../utils/zoomHistory.js";
import { plotLayout } from "./plot.js";

/** @import { Range } from "../chart/ranges.js" */
/** @import { AxisStep } from "../utils/keyboard.js" */
/** @typedef {"x" | "y"} Kind */
/** @typedef {Record<string, Range>} Ranges by axis id */
/** @typedef {Record<Kind, Ranges>} View */

/** Share of the remaining way an eased move covers per frame. */
const EASE = 0.35;

/** Where the axes are heading. @type {View} */
const target = { x: {}, y: {} };
/** What is on screen. @type {View} */
const shown = { x: {}, y: {} };

/** Navigation keys held down. @type {Set<string>} */
const heldKeys = new Set();
/** Those let go again before the next frame. @type {Set<string>} */
const letGo = new Set();

const history = createZoomHistory();

let interacting = false;
let eased = false;
/** The store does not have the current ranges yet. */
let unsaved = false;
/** The change is one the user may want to go back from. */
let recorded = false;
let frame = 0;

const axesOf = {
	x: () => graphStore.getState().xAxes,
	y: () => graphStore.getState().yAxes,
};
const KINDS = /** @type {const} */ (["x", "y"]);

function readStore() {
	for (const kind of KINDS) {
		for (const { id, min, max } of axesOf[kind]())
			target[kind][id] = shown[kind][id] = { min, max };
	}
}
readStore();

// Ranges changed elsewhere (a loaded session, a switch to a log scale) apply
// at once; the other axes keep moving.
graphStore.subscribe((state, before) => {
	for (const [kind, axes, old] of /** @type {const} */ ([
		["x", state.xAxes, before.xAxes],
		["y", state.yAxes, before.yAxes],
	])) {
		if (axes === old) continue;
		for (const { id, min, max, scale } of axes) {
			const was = old.find((axis) => axis.id === id);
			if (was?.min !== min || was.max !== max || was.scale !== scale)
				target[kind][id] = shown[kind][id] = { min, max };
		}
	}
});

/** The axes in use with the ranges on screen. */
export function liveAxes() {
	const { xAxes, yAxes } = plotLayout();
	return {
		xAxes: xAxes.map((axis) => ({ ...axis, ...shown.x[axis.id] })),
		yAxes: yAxes.map((axis) => ({ ...axis, ...shown.y[axis.id] })),
	};
}

/** `moving` until everything rests, `interacting` while the user has the plot
 * in hand.
 * @typedef {ReturnType<typeof liveAxes> & { moving: boolean, interacting: boolean }} Frame */
/** @type {((frame: Frame) => void)[]} */
const listeners = [];

/** @param {(frame: Frame) => void} listener */
export const onFrame = (listener) => void listeners.push(listener);

export function requestFrame() {
	frame ||= requestAnimationFrame(drawFrame);
}

/** @param {string} key */
export function holdKey(key) {
	letGo.delete(key);
	heldKeys.add(key);
	requestFrame();
}

/**
 * However short the press and slow the browser, the next frame still sees it.
 * @param {string} key
 */
export function releaseKey(key) {
	if (frame) letGo.add(key);
	else heldKeys.delete(key);
}

export const releaseAllKeys = () => heldKeys.clear();

function drawFrame() {
	frame = 0;
	const { xAxes, yAxes } = plotLayout();
	const zoomed = applyKeyboardZoom(
		{ xAxes, yAxes },
		heldKeys,
		target.x,
		target.y,
	);
	const panned = applyKeyboardPan(
		{ xAxes, yAxes },
		heldKeys,
		target.x,
		target.y,
	);
	if (zoomed || panned) changed({ eased: true });
	for (const key of letGo) heldKeys.delete(key);
	letGo.clear();
	// Without animation a key is a single step, and its repetition the next.
	if (prefersReducedMotion()) releaseNavigationKeys(heldKeys);

	const share = eased && !prefersReducedMotion() ? EASE : 1;
	let arrived = true;
	for (const [kind, axes] of /** @type {const} */ ([
		["x", xAxes],
		["y", yAxes],
	])) {
		for (const { id, scale } of axes) {
			const to = target[kind][id];
			const now = approach(shown[kind][id], to, share, scale === "log");
			shown[kind][id] = now;
			if (now !== to) arrived = false;
		}
	}

	const moving = interacting || !arrived || zoomed || panned;
	const live = { ...liveAxes(), moving, interacting };
	for (const listener of listeners) listener(live);
	if (!arrived || zoomed || panned) requestFrame();
	else if (!moving) save();
}

function save() {
	eased = false;
	if (!unsaved) return;
	unsaved = false;
	const before = graphStore.getState();
	before.batchUpdateAxes(target.x, target.y);
	// The store rejects ranges an axis cannot show.
	readStore();
	const { xAxes, yAxes } = graphStore.getState();
	if (recorded && (xAxes !== before.xAxes || yAxes !== before.yAxes))
		history.record(before, performance.now());
	recorded = false;
	requestFrame();
}

/** @param {{ eased?: boolean, record?: boolean }} [options] */
function changed({ eased: ease = false, record = true } = {}) {
	eased = ease;
	unsaved = true;
	recorded ||= record;
	requestFrame();
}

/**
 * Moves axes to new ranges.
 * @param {Partial<View>} ranges
 * @param {{ eased?: boolean, record?: boolean }} [options] `record` false for
 *   moves that are not the user's and do not belong in the zoom history
 */
export function moveTo({ x, y }, options) {
	Object.assign(target.x, x);
	Object.assign(target.y, y);
	changed(options);
}

/**
 * Where an axis is heading.
 * @param {Kind} kind
 * @param {string} id
 */
export const targetOf = (kind, id) => target[kind][id];

/** Stops every movement where it is. */
export function halt() {
	Object.assign(target.x, shown.x);
	Object.assign(target.y, shown.y);
}

/**
 * While the user has the plot in hand nothing is saved and it is drawn faster.
 * @param {boolean} active
 */
export function setInteracting(active) {
	interacting = active;
	requestFrame();
}

/**
 * One key press on a focused axis.
 * @param {Kind} kind
 * @param {string} id
 * @param {AxisStep} step
 */
export function stepAxis(kind, id, step) {
	const axis = axesOf[kind]().find((a) => a.id === id);
	if (!axis) return;
	stepAxisTarget(target[kind], axis, step);
	changed({ eased: true });
}

/** Ends a move still under way at its goal. */
function arrive() {
	Object.assign(shown.x, target.x);
	Object.assign(shown.y, target.y);
	save();
}

/** @param {"back" | "forward"} direction in the zoom history */
export function revisit(direction) {
	arrive();
	const current = graphStore.getState();
	const view = history[direction](current);
	if (!view) return;
	restoreTargets(view, current, target.x, target.y);
	changed({ eased: true, record: false });
}

/** Commands from outside find their result in the store right away.
 * @param {() => void} fitAll */
export const acceptCommands = (fitAll) =>
	registerViewportCommands({
		applyRange: (kind, id, range) => {
			moveTo({ [kind]: { [id]: range } });
			arrive();
		},
		fitAll: () => {
			fitAll();
			arrive();
		},
	});
