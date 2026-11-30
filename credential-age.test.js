// Run with: npm test (plain node + assert, works on Node 16)
import assert from "assert";
import { evaluate, buildItems, isBlocked, RULES } from "./credential-age.js";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-11-30T12:00:00Z");
const ago = days => new Date(now.getTime() - days * DAY);

const cases = {
    "ok with 6 days left": () => {
        const r = evaluate(ago(84), now);
        assert.strictEqual(r.state, "ok");
        assert.strictEqual(r.daysLeft, 6);
    },
    "warn with exactly 5 days left": () => {
        const r = evaluate(ago(85), now);
        assert.strictEqual(r.state, "warn");
        assert.strictEqual(r.daysLeft, 5);
    },
    "warn one minute before 90 days": () => {
        const r = evaluate(new Date(ago(90).getTime() + 60 * 1000), now);
        assert.strictEqual(r.state, "warn");
        assert.strictEqual(r.daysLeft, 1);
    },
    "expired at exactly 90 days, no grace": () => {
        const r = evaluate(ago(90), now);
        assert.strictEqual(r.state, "expired");
        assert.strictEqual(r.daysOverdue, 0);
    },
    "expired 8 days ago at 98 days": () => {
        const r = evaluate(ago(98), now);
        assert.strictEqual(r.state, "expired");
        assert.strictEqual(r.daysOverdue, 8);
    },
    "current key: rotation only, blocked when old": () => {
        const items = buildItems({
            keys: [{ AccessKeyId: "AKIAAAAAAAAAAAAARDT5", Status: "Active", CreateDate: ago(98) }],
            password: null,
            currentKeyId: "AKIAAAAAAAAAAAAARDT5"
        }, now);
        assert.strictEqual(items.length, 1);
        assert.strictEqual(items[0].rule, RULES.rotated);
        assert.ok(isBlocked({ items }));
    },
    "other active key never used counts from its creation": () => {
        const items = buildItems({
            keys: [
                { AccessKeyId: "AKIACURRENT000000001", Status: "Active", CreateDate: ago(10) },
                { AccessKeyId: "AKIAOTHER00000000002", Status: "Active", CreateDate: ago(91), LastUsedDate: null }
            ],
            password: null,
            currentKeyId: "AKIACURRENT000000001"
        }, now);
        const unused = items.find(i => i.rule === RULES.unused);
        assert.strictEqual(unused.state, "expired");
        assert.ok(unused.label.includes("never used"));
        assert.ok(isBlocked({ items }));
    },
    "inactive keys are ignored": () => {
        const items = buildItems({
            keys: [{ AccessKeyId: "AKIAOLD0000000000003", Status: "Inactive", CreateDate: ago(400) }],
            password: null
        }, now);
        assert.strictEqual(items.length, 0);
    },
    "last use unreadable: no unused line, not blocked": () => {
        const items = buildItems({
            keys: [{ AccessKeyId: "AKIAOTHER00000000002", Status: "Active", CreateDate: ago(30) }],
            password: null,
            currentKeyId: "AKIACURRENT000000001"
        }, now);
        assert.strictEqual(items.length, 1);
        assert.ok(!isBlocked({ items }));
    },
    "no login profile: no password line": () => {
        assert.strictEqual(buildItems({ keys: [], password: null }, now).length, 0);
    },
    "password counts from last sign-in, or creation if never used": () => {
        const [used] = buildItems({ keys: [], password: { createDate: ago(300), lastUsed: ago(3) } }, now);
        assert.strictEqual(used.state, "ok");
        const [never] = buildItems({ keys: [], password: { createDate: ago(88), lastUsed: null } }, now);
        assert.strictEqual(never.state, "warn");
    }
};

let failed = 0;
for (const [name, run] of Object.entries(cases)) {
    try {
        run();
        console.log(`ok   ${name}`);
    } catch (err) {
        failed++;
        console.log(`FAIL ${name}\n     ${err.message}`);
    }
}
if (failed) process.exit(1);
