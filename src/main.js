import "./ui/base.css";
import "./ui/app.css";
import { installGlobalErrorHandlers } from "./services/globalErrors.js";
import { start } from "./ui/app.js";

installGlobalErrorHandlers();
void start();
void import("./deferredStartup.js").then((m) => m.runDeferredStartup());
