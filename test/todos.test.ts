import assert from "node:assert/strict";
import { test } from "node:test";
import { replayTodos, todosFromDetails, todoView, type Todo } from "../src/integrations/todos.ts";

const details = (tasks: unknown[]) => ({ action: "update", params: {}, tasks, nextId: tasks.length + 1 });
const t = (id: number, status: Todo["status"], subject = `task ${id}`): Todo => ({ id, subject, status });

test("todosFromDetails accepts rpiv-todo's details and rejects anything else", () => {
	assert.deepEqual(todosFromDetails(details([{ id: 1, subject: "a", status: "pending", activeForm: "doing a" }])), [
		{ id: 1, subject: "a", status: "pending", activeForm: "doing a" },
	]);
	assert.deepEqual(todosFromDetails(details([{ id: 2, subject: "b", status: "completed" }])), [{ id: 2, subject: "b", status: "completed" }]);
	assert.equal(todosFromDetails(undefined), undefined);
	assert.equal(todosFromDetails({ tasks: "nope" }), undefined);
	assert.equal(todosFromDetails(details([{ id: 1, subject: "a", status: "weird" }])), undefined);
});

test("replayTodos: state entries win; otherwise the last todo result", () => {
	const result = (tasks: unknown[]) => ({ type: "message", message: { role: "toolResult", toolName: "todo", details: details(tasks) } });
	const state = (tasks: unknown[]) => ({ type: "custom", customType: "rpiv-todo-state", data: details(tasks) });
	assert.equal(replayTodos([]), undefined);
	assert.equal(replayTodos([result([t(1, "pending")])])?.length, 1);
	assert.deepEqual(replayTodos([state([t(1, "completed")]), result([t(1, "pending"), t(2, "pending")])]), [t(1, "completed")]);
	// Other tools' results are ignored.
	assert.equal(replayTodos([{ type: "message", message: { role: "toolResult", toolName: "bash", details: details([t(1, "pending")]) } }]), undefined);
});

test("todoView: progress, in-progress first, next three pending, the rest counted", () => {
	const view = todoView([t(1, "completed"), t(2, "in_progress"), t(3, "pending"), t(4, "pending"), t(5, "pending"), t(6, "pending"), t(7, "deleted")]);
	assert.ok(view);
	assert.equal(view.done, 1);
	assert.equal(view.total, 6);
	assert.deepEqual(view.active.map((x) => x.id), [2]);
	assert.deepEqual(view.next.map((x) => x.id), [3, 4, 5]);
	assert.equal(view.more, 1);
	assert.equal(todoView([t(1, "deleted")]), undefined);
});
