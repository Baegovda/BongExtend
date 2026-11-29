import assert from "node:assert/strict";
import test from "node:test";
import {installNagBlock, isSecurityNag} from "../nag.js";

test("security-program install prompts are recognised, other messages are not", () => {
    assert.equal(isSecurityNag("보안프로그램을 설치하셔야 이용이 가능한 서비스입니다. [확인]을 선택하시면 설치페이지로 연결됩니다."), true);
    assert.equal(isSecurityNag("키보드 보안 프로그램 설치가 필요합니다."), true);
    assert.equal(isSecurityNag("보안 모듈을 설치해 주세요"), true);
    assert.equal(isSecurityNag("결제를 진행하시겠습니까?"), false);
    assert.equal(isSecurityNag("보안카드 번호를 입력하세요"), false);
    assert.equal(isSecurityNag(undefined), false);
});

test("the prompt is answered with cancel without showing; other dialogs still show", () => {
    const shown = [];
    const win = {confirm: m => { shown.push(m); return true; }, alert: m => { shown.push(m); }, console: {info() {}}};
    assert.equal(installNagBlock(win), true);
    assert.equal(win.confirm("보안프로그램을 설치하셔야 이용이 가능한 서비스입니다."), false);
    win.alert("보안프로그램 설치가 필요합니다.");
    assert.deepEqual(shown, []);
    assert.equal(win.confirm("결제할까요?"), true);
    win.alert("완료");
    assert.deepEqual(shown, ["결제할까요?", "완료"]);
    assert.equal(installNagBlock(win), false);
});
