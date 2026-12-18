import assert from "node:assert/strict";
import { test } from "node:test";
import { visibleWidth } from "@earendil-works/pi-tui";
import { getKit } from "../src/ui/design.ts";
import { installNoticeHook, noticeView, NoticeRow, statusTone } from "../src/ui/notices.ts";
import { fakeTheme } from "./fixtures.ts";

const plain = (s: string) => s.replace(/\x1b\[[0-9;]*m/g, "");
const kit = getKit(fakeTheme(), "nova", "unicode");
const markdownTheme = { heading: (t: string) => t, link: (t: string) => t, linkUrl: (t: string) => t, code: (t: string) => t, codeBlock: (t: string) => t, codeBlockBorder: (t: string) => t, quote: (t: string) => t, quoteBorder: (t: string) => t, hr: (t: string) => t, listBullet: (t: string) => t, bold: (t: string) => t, italic: (t: string) => t, strikethrough: (t: string) => t, underline: (t: string) => t };
const view = { kind: "attention", headline: ["worker ", { status: "needs attention" }], body: "The worker asks which branch to use." };

test("a pi-subagents block's view is read, anything else is left alone", () => {
	assert.deepEqual(noticeView({ view }), view);
	assert.equal(noticeView({}), undefined);
	assert.equal(noticeView({ view: { kind: "x", headline: "not a list" } }), undefined);
	assert.equal(noticeView({ view: { kind: "x", headline: [{ nope: 1 }] } }), undefined);
	assert.equal(noticeView(undefined), undefined);
});

test("status words take the tone pi-subagents gives them", () => {
	assert.equal(statusTone("completed"), "success");
	assert.equal(statusTone("failed"), "error");
	assert.equal(statusTone("partial"), "error");
	assert.equal(statusTone("save failed"), "error");
	assert.equal(statusTone("needs attention"), "warning");
	assert.equal(statusTone("paused"), "warning");
});

test("a notice is one compact row, like a tool row; expanded, its text hangs under it", () => {
	const source = {};
	const row = new NoticeRow(view, () => kit, false, source, markdownTheme as never, "ctrl+o");
	const [line, ...rest] = row.render(80).map(plain);
	assert.equal(rest.length, 0);
	assert.match(line!, /^ \S+ +worker needs attention +ctrl\+o$/);
	assert.equal(visibleWidth(line!), 79, "one cell free on the right, like tool rows");
	const styled = row.render(80)[0]!;
	assert.ok(styled.includes(kit.paint.warning("needs attention")), "the status word keeps its tone");
	assert.ok(!/[\ue000\ue001]/.test(styled));
	const open = new NoticeRow(view, () => kit, true, {}, markdownTheme as never, "ctrl+o").render(80).map(plain);
	assert.ok(!/ctrl\+o/.test(open[0]!), "no hint once open");
	assert.ok(open.some((l) => /│ +The worker asks which branch to use\./.test(l)), open.join("\n"));
	// A click opens and closes it.
	assert.deepEqual(row.handleMouse({ type: "click", button: "left", y: 0 }), { handled: true });
	assert.ok(row.render(80).length > 1);
	row.handleMouse({ type: "click", button: "left", y: 0 });
	assert.equal(row.render(80).length, 1);
});

test("the hook restyles only pi-subagents' types, and falls back to their block on any surprise", () => {
	class Runner {
		getMessageRenderer(type: string) {
			return (message: unknown) => ({ view, type, message });
		}
		getEntryRenderer(_type: string) {
			return (entry: unknown) => ({ view, entry });
		}
	}
	const hook = installNoticeHook(Runner.prototype as never);
	const runner = new Runner();
	const call = (type: string) => (runner.getMessageRenderer(type) as (m: unknown, o: { expanded: boolean }, t: unknown) => unknown)({}, { expanded: false }, {});
	assert.equal((call("subagent-notify") as { type: string }).type, "subagent-notify", "no style set: pi-subagents' own block");
	hook.current = () => "tau row" as never;
	assert.equal(call("subagent-notify"), "tau row");
	assert.equal(call("subagent_control_notice"), "tau row");
	assert.equal((call("background-task-notification") as { type: string }).type, "background-task-notification", "other extensions' messages are not touched");
	hook.current = () => {
		throw new Error("boom");
	};
	assert.equal((call("subagent-notify") as { type: string }).type, "subagent-notify", "a failing style shows the original");
	hook.current = () => undefined;
	assert.equal((call("subagent-notify") as { type: string }).type, "subagent-notify");
	assert.equal(installNoticeHook(Runner.prototype as never), hook, "a prototype is wrapped once, even after /reload");
	const missing = {};
	installNoticeHook(missing as never);
	assert.deepEqual(Object.keys(missing), [], "pi changed: nothing is wrapped");
});
