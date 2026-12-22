import "./ui/base.css";
import "./ui/app.css";
import { installGlobalErrorHandlers } from "./services/globalErrors";
import { start } from "./ui/app.js";

installGlobalErrorHandlers();
void start();
void import("./deferredStartup").then((m) => m.runDeferredStartup());
