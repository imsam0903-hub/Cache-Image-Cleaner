# Cache Image & File Cleaner / 캐시 이미지·파일 정리기

Chrome and Edge browser extension (Manifest V3), version 3.1.3.

## Features
- Automatic cache cleaning every 1, 3, 6, 12, 24 or 168 hours; manual, keyboard shortcut (`Alt+Shift+C`), and current-site cleaning.
- One-click current-site exclusion toggle in popup, time ranges, site-origin exclusions (up to 100), pause/resume with icon badge feedback, and clearable history of the latest 100 cleanup results.
- 13 interface languages: English, Korean, Japanese, Romanian, Spanish, French, German, Italian, Simplified Chinese, Brazilian Portuguese, Russian, Vietnamese, Indonesian.

## Installation
For normal use, install from the Chrome Web Store: https://chromewebstore.google.com/detail/jhfaoinjkclpdnhohhmkbmmlgjdcpgnh . For development, clone or extract this repository, open chrome://extensions (or edge://extensions), enable Developer mode, and load the folder containing manifest.json.

## Privacy / 개인정보 보호
Settings, user-entered excluded origins, and cleanup history are stored locally. Only web cache is deleted. See [Privacy Policy](docs/privacy.html).

## Support / 지원
Report issues at https://github.com/imsam0903-hub/Cache-Image-Cleaner/issues . Do not include personal information or private URLs in reports.

## 한국어 안내
자동·수동·단축키(`Alt+Shift+C`) 웹 캐시 정리, 현재 사이트 정리 및 원클릭 제외 토글, 정리 기간 설정, 정리 이력 조회·초기화, 13개 언어를 지원합니다. 쿠키, 방문 기록, 저장된 비밀번호 및 다운로드 파일은 삭제하지 않습니다.

## 3.1.3 changes / 변경 사항
- Clarified the English name and summary. Settings explains why cleared bytes are not reported and that current-site cleanup is by exact web origin, not a private cache per tab.
- After four successful manual/current-site cleanups, Settings can show a single optional Chrome Web Store link. It never opens on its own, requests a specific score, or offers an incentive. The capped count and one-time flag are local.
- The existing cleanup implementation and permissions are unchanged.

## 3.1.2 changes / 변경 사항
- Shows the last attempt independently of the last successful cleanup. Slow requests show a progress message; if Chrome disconnects, the extension reports the result as unconfirmed instead of assuming failure or retrying cleanup.
- The popup can copy a fixed diagnostic code and version, never the active URL or raw Chrome error. No new permissions.
- Current-site cleanup matches the exact HTTP(S) origin; third-party content on that page is not included. Cookies and other browsing data are not selected. Browser API completion does not report the amount of space freed.
- Tests: `node tests/startup.cjs`, `node tests/regression.cjs`. Optional isolated integration with Playwright: `CHROMIUM=/path/to/chromium node tests/chromium.cjs`.

## 3.1.1 changes / 변경 사항
- Opens the controls without waiting for the language preference, keeps manual cleanup available when the scheduling API is temporarily delayed, and retries read-only status automatically after disconnects. No new permissions.

## 3.1.0 changes / 변경 사항
- Improved service worker cold-start resilience (`250ms`/`500ms` retries for read requests) and prevented handled connection logs from cluttering `chrome://extensions` Errors.
- Redesigned popup and settings pages with a unified light/dark card UI, modern toggle switch, dynamic manifest version display, and compact footer.
- Added one-click current-site exclusion toggle in popup, `Alt+Shift+C` keyboard shortcut, icon badge feedback (`✓` / `II`), smart URL-to-origin normalization in settings, language selector in settings, and a Clear History button.
- Zero new permissions. Regression test: `node tests/regression.cjs`.
