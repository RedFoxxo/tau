// Text that came from somewhere else (a subagent's output, a tool name, a command
// line) can carry terminal control codes: escape sequences that move the cursor,
// clear the screen, set the window title or recolour what follows. Anything such
// text passes through before Tau draws it.

/** CSI and OSC sequences, other ESC sequences, C0 controls (except newline), DEL and C1 controls. */
const CONTROL = /\x1b\[[0-?]*[ -/]*[@-~]|\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)?|\x1b[@-_]?|[\x00-\x08\x0b-\x1f\x7f-\x9f]/g;

/** Removes control codes; keeps newlines; a tab becomes two spaces. */
export function stripControl(text: string): string {
	return text.replace(/\t/g, "  ").replace(CONTROL, "");
}

/** Control codes removed and all whitespace (newlines too) folded into single spaces, for one-line cells. */
export function oneLine(text: string): string {
	return stripControl(text).replace(/\s+/g, " ").trim();
}
