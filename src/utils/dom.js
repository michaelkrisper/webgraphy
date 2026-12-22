/**
 * Escapes special characters in a string to prevent XSS when using innerHTML.
 * Handles common HTML special characters and also '=' which can be relevant in some contexts.
 * @param {string | undefined | null} str
 * @returns {string}
 */
export function escapeHTML(str) {
	if (!str) return "";
	return String(str)
		.replace(/&/g, "&amp;")
		.replace(/</g, "&lt;")
		.replace(/>/g, "&gt;")
		.replace(/"/g, "&quot;")
		.replace(/'/g, "&#039;")
		.replace(/=/g, "&#061;")
		.replace(/`/g, "&#x60;");
}
