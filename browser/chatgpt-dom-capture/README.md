# ChatGPT DOM capture helper

This small Chrome/Edge extension copies the selected, already-rendered ChatGPT
DOM as `text/html`. It does not crawl a shared URL and does not use print/PDF.
It also keeps static dashboard layouts such as KPI grids and percentage bars
when the rendered DOM uses ChatGPT's `data-d-component` attributes.

## Install once

1. Open `chrome://extensions` or `edge://extensions`.
2. Enable **Developer mode**.
3. Choose **Load unpacked** and select this folder.
4. Open or reload ChatGPT.

## Use

Select the answer content in ChatGPT and press `Ctrl+C`/`Cmd+C`. Then paste into
Notes normally. The Notes page still sanitizes the HTML before saving it.

Only static DOM is copied. ChatGPT buttons, maps, scripts, and other interactive
widgets are intentionally not copied as executable components.
