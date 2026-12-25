import { expect, test } from "./blank.js";

/** A list of parts on the page: `show(items)` lists them, `built` counts. */
const withList = (page, run) =>
	page.evaluate(async (source) => {
		const { el, own, part } = await import("/src/ui/dom.js");
		const { flush, view } = await import("/src/ui/view.js");
		let items = [];
		let built = [];
		const field = own(el("input"));
		const { node, refresh } = view(() =>
			el(
				"ul",
				null,
				items.map((item) =>
					part(item.id, [item], () => {
						built.push(item.id);
						return el(
							"li",
							{ title: item.title },
							el("button", null, item.title),
							item.field && field,
							part("nested", [item.note], () => el("i", null, item.note)),
						);
					}),
				),
			),
		);
		document.body.append(node);
		const show = (next) => {
			items = next;
			built = [];
			refresh();
			flush();
			return built;
		};
		return new Function(
			"show",
			"node",
			"field",
			`return (${source})(show, node, field)`,
		)(show, node, field);
	}, run.toString());

test("builds only the entries whose inputs changed", async ({ page }) => {
	const result = await withList(page, (show, node) => {
		const a = { id: "a", title: "A", note: "1" };
		const b = { id: "b", title: "B", note: "2" };
		const first = [...show([a, b])];
		const [rowA, rowB] = node.children;
		const same = [...show([a, b])];
		const changed = [...show([a, { ...b, title: "B2" }])];
		return {
			first,
			same,
			changed,
			reused: node.children[0] === rowA && node.children[1] === rowB,
			html: node.innerHTML,
		};
	});
	expect(result).toEqual({
		first: ["a", "b"],
		same: [],
		changed: ["b"],
		reused: true,
		html:
			'<li title="A"><button>A</button><i>1</i></li><li title="B2"><button>B2</button><i>2</i></li>',
	});
});

test("moves, adds and removes entries without touching the others", async ({
	page,
}) => {
	const result = await withList(page, (show, node) => {
		const [a, b, c] = ["a", "b", "c"].map((id) => ({ id, title: id }));
		show([a, b]);
		const [rowA, rowB] = node.children;
		rowA.querySelector("button").focus();
		const built = [...show([c, b, a])];
		const moved = node.children[2] === rowA && node.children[1] === rowB;
		const focused = document.activeElement === rowA.querySelector("button");
		show([b]);
		return { built, moved, focused, left: node.textContent };
	});
	expect(result).toEqual({
		built: ["c"],
		moved: true,
		focused: true,
		left: "b",
	});
});

test("a kept element survives with what was typed into it", async ({
	page,
}) => {
	const result = await withList(page, (show, node, field) => {
		show([{ id: "a", title: "A", field: true }]);
		field.value = "typed";
		show([{ id: "a", title: "A2", field: true }]);
		const inPlace = node.children[0].contains(field);
		// It goes along to another entry.
		show([{ id: "b", title: "B", field: true }]);
		return { inPlace, value: field.value, html: node.innerHTML };
	});
	expect(result).toEqual({
		inPlace: true,
		value: "typed",
		html: '<li title="B"><button>B</button><input><i></i></li>',
	});
});
