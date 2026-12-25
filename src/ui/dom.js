// Building DOM trees from code and bringing a live tree up to date with a
// freshly built one, so a view can describe its whole view each time
// while focus, selection and scroll positions survive.

/** @typedef {Node | string | number | boolean | null | undefined} Leaf */
/** @typedef {Leaf | readonly (Leaf | readonly unknown[])[]} Child lists may be nested */
/**
 * Attribute names as in HTML (`class`, `aria-label`), plus:
 * `onclick` etc. are handlers, `style` is an object of CSS properties,
 * `value` and `checked` set the live property, `key` names an entry of a list.
 * `null`, `undefined` and `false` leave an attribute out, but `aria-*` and
 * `data-*` spell `false` out.
 * @typedef {Record<string, unknown>} Props
 */

/** @type {Props} */
const NO_PROPS = {};
/** The props an element was last given. @type {WeakMap<Element, Props>} */
const propsOf = new WeakMap();
/**
 * A piece of the tree that is only built when its inputs changed.
 * @typedef {{ key: unknown, inputs: readonly unknown[], build: () => Element }} Part
 */
/** The part a node on the page was built from, or a comment stands in for.
 * @type {WeakMap<Node, Part>} */
const partOf = new WeakMap();

/**
 * @template {keyof HTMLElementTagNameMap} T
 * @param {T} tag
 * @param {Props | null} [props]
 * @param {...Child} children
 * @returns {HTMLElementTagNameMap[T]}
 */
export function el(tag, props, ...children) {
	return build(document.createElement(tag), props, children);
}

/**
 * @template {keyof SVGElementTagNameMap} T
 * @param {T} tag
 * @param {Props | null} [props]
 * @param {...Child} children
 * @returns {SVGElementTagNameMap[T]}
 */
export function svg(tag, props, ...children) {
	return build(
		document.createElementNS("http://www.w3.org/2000/svg", tag),
		props,
		children,
	);
}

/**
 * @template {HTMLElement | SVGElement} E
 * @param {E} element
 * @param {Props | null | undefined} props
 * @param {readonly Child[]} children
 */
function build(element, props, children) {
	element.append(...toNodes(children));
	// After the children: a select only accepts the value of an option it has.
	setProps(element, NO_PROPS, props ?? NO_PROPS);
	return element;
}

/**
 * An absent child leaves an empty text node behind, so the ones after it keep
 * their position and are matched with themselves on the next patch.
 * @param {readonly Child[]} children
 * @returns {Node[]}
 */
function toNodes(children) {
	return /** @type {Leaf[]} */ (children.flat(Infinity)).map((child) => {
		if (!(child instanceof Node))
			return new Text(
				child == null || typeof child === "boolean" ? "" : `${child}`,
			);
		// A kept node may be on the page: building a new version of its
		// surroundings must not tear it out.
		const kept = partOf.get(child);
		return kept && !(child instanceof Comment) ? standInFor(kept) : child;
	});
}

/** @param {Part} part */
function standInFor(part) {
	const standIn = new Comment();
	partOf.set(standIn, part);
	return standIn;
}

/**
 * An entry of a list, only built again when one of the inputs is not the same
 * as before. Everything `build` reads and that can change belongs to them.
 * Only inside of a `view`.
 * @param {unknown} key
 * @param {readonly unknown[]} inputs
 * @param {() => Element} build
 * @returns {Node}
 */
export const part = (key, inputs, build) => standInFor({ key, inputs, build });

/** @param {Part} part */
function built(part) {
	const node = part.build();
	partOf.set(node, part);
	return node;
}

/** @param {Part | undefined} before @param {Part} after */
const isCurrent = (before, after) =>
	before?.inputs.length === after.inputs.length &&
	after.inputs.every((input, i) => Object.is(input, before.inputs[i]));

/**
 * A subtree that is taken over as built, with its parts put in place.
 * @template {Node} N
 * @param {N} node
 * @returns {N}
 */
export function settled(node) {
	const comments = document.createTreeWalker(node, NodeFilter.SHOW_COMMENT);
	/** @type {Comment[]} */
	const found = [];
	while (comments.nextNode())
		found.push(/** @type {Comment} */ (comments.currentNode));
	for (const comment of found) {
		const part = partOf.get(comment);
		if (part) comment.replaceWith(settled(built(part)));
	}
	return node;
}

/**
 * Marks a node as kept by its creator: patches of the surrounding tree move it
 * around but leave its attributes and content alone. Only inside of a `view`.
 * @template {Element} N
 * @param {N} node
 * @returns {N}
 */
export function own(node) {
	partOf.set(node, { key: node, inputs: [], build: () => node });
	return node;
}

/**
 * @param {HTMLElement | SVGElement} element
 * @param {Props} before
 * @param {Props} after
 */
function setProps(element, before, after) {
	for (const name in before)
		if (!(name in after)) setProp(element, name, before[name], undefined);
	for (const name in after) setProp(element, name, before[name], after[name]);
	propsOf.set(element, after);
}

/**
 * @param {HTMLElement | SVGElement} element
 * @param {string} name
 * @param {unknown} before
 * @param {unknown} after
 */
function setProp(element, name, before, after) {
	if (name === "key") return;
	// Checked against the live element: the user may have changed it since.
	if (name === "value" || name === "checked") {
		const field = /** @type {HTMLInputElement} */ (element);
		const wanted = name === "value" ? `${after ?? ""}` : after === true;
		if (after !== undefined && field[name] !== wanted)
			Object.assign(field, { [name]: wanted });
		return;
	}
	if (name === "style") {
		setStyle(
			element.style,
			/** @type {Record<string, string>} */ (before ?? NO_PROPS),
			/** @type {Record<string, string>} */ (after ?? NO_PROPS),
		);
		return;
	}
	if (Object.is(before, after)) return;
	if (name.startsWith("on")) {
		Object.assign(element, { [name]: after ?? null });
		return;
	}
	const spelledOut = name.startsWith("aria-") || name.startsWith("data-");
	if (after == null || (after === false && !spelledOut))
		element.removeAttribute(name);
	else
		element.setAttribute(name, after === true && !spelledOut ? "" : `${after}`);
}

/**
 * Through the style object, never the attribute: the page's content security
 * policy forbids inline style attributes.
 * @param {CSSStyleDeclaration} style
 * @param {Record<string, string | number | undefined>} before
 * @param {Record<string, string | number | undefined>} after
 */
function setStyle(style, before, after) {
	for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
		if (before[name] === after[name]) continue;
		const value = `${after[name] ?? ""}`;
		if (name.startsWith("--")) style.setProperty(name, value);
		else Object.assign(style, { [name]: value });
	}
}

/**
 * Makes `live` look and behave like `next`, reusing its elements.
 * @param {HTMLElement | SVGElement} live
 * @param {HTMLElement | SVGElement} next
 */
export function patch(live, next) {
	patchChildren(live, [...next.childNodes]);
	setProps(live, propsOf.get(live) ?? NO_PROPS, propsOf.get(next) ?? NO_PROPS);
}

/** @param {Node} node */
const keyOf = (node) =>
	partOf.get(node)?.key ??
	(node instanceof Element ? propsOf.get(node)?.key : undefined);

/**
 * An open popover sits in the page wherever its opener is, and is not part of
 * what is described there.
 * @param {Node} node
 */
const isGuest = (node) => node instanceof HTMLElement && node.popover !== null;

/**
 * @param {Element} parent
 * @param {Node[]} wanted
 */
function patchChildren(parent, wanted) {
	/** @type {Map<unknown, Node>} */
	const keyed = new Map();
	/** @type {Node[]} */
	const inOrder = [];
	for (const node of parent.childNodes) {
		if (isGuest(node)) continue;
		const key = keyOf(node);
		if (key === undefined) inOrder.push(node);
		else keyed.set(key, node);
	}

	let position = 0;
	const result = wanted.map((next) => {
		const key = keyOf(next);
		const live = key === undefined ? inOrder[position++] : keyed.get(key);
		const part = partOf.get(next);
		if (part) {
			if (live && isCurrent(partOf.get(live), part)) return live;
			next = built(part);
		}
		if (live?.nodeName !== next.nodeName) return settled(next);
		if (part) partOf.set(live, part);
		if (live instanceof Text) {
			const text = /** @type {Text} */ (next).data;
			if (live.data !== text) live.data = text;
		} else {
			patch(/** @type {HTMLElement} */ (live), /** @type {HTMLElement} */ (next));
		}
		return live;
	});

	// Removing first spares the others most moves.
	const kept = new Set(result);
	for (const node of [...parent.childNodes])
		if (!kept.has(node) && !isGuest(node)) node.remove();
	let cursor = parent.firstChild;
	for (const node of result) {
		if (node === cursor) cursor = cursor.nextSibling;
		else place(parent, node, cursor);
	}
}

/**
 * Where the browser can, elements move without being taken out of the page in
 * between, so they keep focus, scroll position and running animations.
 * @param {Element} parent
 * @param {Node} node
 * @param {Node | null} before
 */
function place(parent, node, before) {
	if ("moveBefore" in parent && parent.isConnected && node.isConnected)
		/** @type {{ moveBefore: (node: Node, before: Node | null) => void }} */ (
			parent
		).moveBefore(node, before);
	else parent.insertBefore(node, before);
}
