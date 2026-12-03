import test from "node:test";
import assert from "node:assert/strict";
import {drawRingIcon, ICON_DOT, ICON_TRACK} from "../toolbar-progress.js";

function fakeCtx() {
    const ops = [];
    const ctx = {ops, clearRect() {}, beginPath() {}, moveTo() { ctx.wedge = true; }, closePath() {},
        arc(x, y, r, a, b) { ops.push({r, a, b}); },
        fill() { ops[ops.length - 1].fill = ctx.fillStyle; ops[ops.length - 1].wedge = !!ctx.wedge; ctx.wedge = false; },
        fillText(text) { ops.push({text, fill: ctx.fillStyle}); }};
    return ctx;
}

test("drawRingIcon: white circle, purple centre, white B fill the whole slot", () => {
    const ctx = fakeCtx();
    drawRingIcon(ctx, 16);
    assert.equal(ctx.ops[0].fill, ICON_TRACK);
    assert.ok(Math.abs(ctx.ops[0].r - 7.75) < 1e-6);
    assert.equal(ctx.ops[1].fill, ICON_DOT);
    assert.equal(ctx.ops[2].text, "B");
});
test("drawRingIcon: fills a wedge from 12 o'clock for the given sweep", () => {
    const ctx = fakeCtx();
    drawRingIcon(ctx, 32, {color: "#5ee08a", sweep: Math.PI});
    const wedge = ctx.ops[1];
    assert.equal(wedge.fill, "#5ee08a");
    assert.equal(wedge.wedge, true);
    assert.ok(Math.abs(wedge.a - (-Math.PI / 2)) < 1e-6);
    assert.ok(Math.abs(wedge.b - (Math.PI / 2)) < 1e-6);
});
test("drawRingIcon: a full sweep paints the whole circle", () => {
    const ctx = fakeCtx();
    drawRingIcon(ctx, 32, {color: "#ff5d5d", sweep: Math.PI * 2});
    assert.equal(ctx.ops[1].fill, "#ff5d5d");
    assert.equal(ctx.ops[1].wedge, false);
});
