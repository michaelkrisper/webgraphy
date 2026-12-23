import { setDisplayLocale } from "../utils/displayFormat.js";

// Display formatting follows the machine's locale; pin it so formatted-label
// assertions hold on any machine. Locale-specific tests set their own.
setDisplayLocale("en-US");
