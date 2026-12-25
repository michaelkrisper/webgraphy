// Computes calculated columns.

import { evaluateFormulaSync } from "../utils/formula.js";
import { serve } from "./calls.js";

const functions = { evaluateFormulaSync };
serve(functions);

/** @typedef {typeof functions} FormulaFunctions */
