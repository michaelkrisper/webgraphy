/** @typedef {{ weight: number, url: string }} FontFile */

/** @param {number} weight @param {string} name @returns {FontFile} */
const face = (weight, name) => ({
	weight,
	url: new URL(
		`../../fonts/${name}-latin-${weight}-normal.woff2`,
		import.meta.url,
	).href,
});

/**
 * The files of each theme font, by family: regular plus the weight bold text
 * resolves to among the ones fonts.css declares. A file that cannot be fetched
 * leaves the export on the theme's fallback fonts (exportFonts.js).
 * @type {Record<string, FontFile[]>}
 */
export const FONT_FILES = {
	"IBM Plex Sans": [face(400, "ibm-plex-sans"), face(700, "ibm-plex-sans")],
	"JetBrains Mono": [face(400, "jetbrains-mono"), face(600, "jetbrains-mono")],
	"Source Serif 4": [face(400, "source-serif-4"), face(600, "source-serif-4")],
	"Comic Neue": [face(400, "comic-neue"), face(700, "comic-neue")],
};
