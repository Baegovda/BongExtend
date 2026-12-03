import test from "node:test";
import assert from "node:assert/strict";
import {drawRingIcon, ICON_BG, ICON_DOT, ICON_TRACK} from "../toolbar-progress.js";

function fakeCtx() {
    const ops = [];
    const ctx = {ops, lineCap: "butt", clearRect() {}, beginPath() {},
    arc(x, y, r, a, b) { ops.push({r, a, b, stroke: ctx.strokeStyle, fill: ctx.fillStyle, cap: ctx.lineCap}); },
    fill() { ops[ops.length - 1].did = "fill"; }, stroke() { ops[ops.length - 1].did = "stroke"; }};
    return ctx;
}

test("drawRingIcon: fills the whole slot: dark circle, track ring, blue dot", () => {
    const ctx = fakeCtx();
    drawRingIcon(ctx, 16);
    assert.deepEqual(ctx.ops.map((op) => op.did), ["fill", "stroke", "fill"]);
    assert.equal(ctx.ops[0].fill, ICON_BG);
    assert.ok(Math.abs(ctx.ops[0].r - (7.75)) < 1e-6);
    assert.equal(ctx.ops[1].stroke, ICON_TRACK);
    assert.equal(ctx.ops[2].fill, ICON_DOT);
});
test("drawRingIcon: draws the coloured arc from 12 o'clock for the given sweep", () => {
    const ctx = fakeCtx();
    drawRingIcon(ctx, 32, {color: "#5ee08a", sweep: Math.PI});
    const arc = ctx.ops[2];
    assert.equal(arc.stroke, "#5ee08a");
    assert.ok(Math.abs(arc.a - (-Math.PI / 2)) < 1e-6);
    assert.ok(Math.abs(arc.b - (Math.PI / 2)) < 1e-6);
    assert.equal(arc.cap, "round");
});
test("drawRingIcon: uses flat ends when the ring is full", () => {
    const ctx = fakeCtx();
    drawRingIcon(ctx, 32, {sweep: Math.PI * 2});
    assert.equal(ctx.ops[2].cap, "butt");
});

