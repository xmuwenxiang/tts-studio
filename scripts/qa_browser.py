#!/usr/bin/env python3
"""Headless Chromium QA script for dual-engine VoxCPM2 & OmniVoice Studio web workbench."""

from __future__ import annotations

import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

CHROMIUM_PATH = (
    "/Users/zwx/Library/Caches/ms-playwright/chromium-1255/"
    "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing"
)


def main() -> None:
    base_url = sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8000"
    out_dir = Path(sys.argv[2]) if len(sys.argv) > 2 else Path("qa_screenshots")
    out_dir.mkdir(parents=True, exist_ok=True)

    console_errors: list[str] = []
    page_errors: list[str] = []
    failed_requests: list[str] = []

    with sync_playwright() as p:
        launch_kwargs = {"headless": True}
        if Path(CHROMIUM_PATH).exists():
            launch_kwargs["executable_path"] = CHROMIUM_PATH
        browser = p.chromium.launch(**launch_kwargs)
        context = browser.new_context(viewport={"width": 1440, "height": 960}, locale="zh-CN")
        page = context.new_page()

        page.on(
            "console",
            lambda msg: console_errors.append(f"[{msg.type}] {msg.text}")
            if msg.type == "error"
            else None,
        )
        page.on("pageerror", lambda err: page_errors.append(str(err)))
        page.on(
            "response",
            lambda resp: failed_requests.append(f"{resp.status} {resp.url}")
            if resp.status >= 400
            else None,
        )
        page.on(
            "requestfailed",
            lambda req: failed_requests.append(f"FAILED {req.url} ({req.failure})"),
        )

        # 1. Open Workbench & verify Dual-Engine Cards
        page.goto(base_url, wait_until="networkidle", timeout=30000)
        page.wait_for_selector("text=选择语音合成引擎", timeout=15000)
        page.wait_for_selector("text=24kHz · 600+语种", timeout=15000)

        # Switch to OmniVoice engine and run a real synthesis in UI
        page.locator("text=24kHz · 600+语种").click()
        page.wait_for_selector("text=非语言表情标签", timeout=10000)
        page.wait_for_selector("text=目标语种", timeout=10000)
        page.wait_for_selector("text=OmniVoice 结构化音色属性", timeout=10000)

        # Pick quick example & 16-step fast mode, then generate
        page.get_by_role("button", name="非语言笑声").click()
        page.get_by_role("button", name="16 极速").click()
        page.get_by_role("button", name="开始语音合成 (OmniVoice)").click()
        page.wait_for_selector("text=保存为克隆音色", timeout=60000)
        page.evaluate("window.scrollTo(0, 0)")
        page.wait_for_timeout(600)
        omni_shot = out_dir / "01_workbench_omnivoice.png"
        page.screenshot(path=str(omni_shot), full_page=True)

        # 2. Switch to Voices Library Tab
        page.get_by_role("button", name="音色库", exact=True).click()
        page.wait_for_selector("text=新建自定义克隆音色", timeout=10000)
        page.wait_for_selector("text=内置音色设计预设", timeout=10000)
        page.wait_for_timeout(400)
        voices_shot = out_dir / "02_voices.png"
        page.screenshot(path=str(voices_shot), full_page=True)

        # 3. Switch to Generation History Tab (verify OmniVoice badge)
        page.get_by_role("button", name="生成历史", exact=True).click()
        page.wait_for_selector("text=全部引擎", timeout=10000)
        page.wait_for_timeout(400)
        history_shot = out_dir / "03_history.png"
        page.screenshot(path=str(history_shot), full_page=True)

        # 4. Switch to API Docs Center Tab (verify Dual-Engine status & OmniVoice snippet)
        page.get_by_role("button", name="API 文档中心", exact=True).click()
        page.wait_for_selector("text=双引擎实时运行状态与内存管理", timeout=10000)
        page.wait_for_selector("text=一键复制 API 调用示例", timeout=10000)
        page.wait_for_timeout(400)
        docs_shot = out_dir / "04_api_docs.png"
        page.screenshot(path=str(docs_shot), full_page=True)

        browser.close()

    report = {
        "base_url": base_url,
        "screenshots": [
            str(omni_shot.resolve()),
            str(voices_shot.resolve()),
            str(history_shot.resolve()),
            str(docs_shot.resolve()),
        ],
        "console_errors": console_errors,
        "page_errors": page_errors,
        "failed_requests": failed_requests,
    }
    print(json.dumps(report, ensure_ascii=False, indent=2))
    if console_errors or page_errors or failed_requests:
        sys.exit(1)


if __name__ == "__main__":
    main()
