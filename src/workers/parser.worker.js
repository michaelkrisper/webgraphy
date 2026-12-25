// Reads data files.

import { parseData } from "../utils/data-parser.js";
import { previewJSON } from "../utils/json-parser.js";
import { serve } from "./calls.js";

const functions = { parseData, previewJSON };
serve(functions);

/** @typedef {typeof functions} ParserFunctions */
