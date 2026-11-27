# Cache Image & File Cleaner / 캐시 이미지·파일 정리기

Chrome and Edge browser extension (Manifest V3), version 3.0.3.

## Features
- Automatic cache cleaning every 1, 3, 6, 12, 24 or 168 hours; manual and current-site cleaning.
- Time ranges, site-origin exclusions (up to 100), pause and resume, and the latest 100 cleanup results.
- 13 interface languages: English, Korean, Japanese, Romanian, Spanish, French, German, Italian, Simplified Chinese, Brazilian Portuguese, Russian, Vietnamese, Indonesian.

## Installation
For normal use, install from the Chrome Web Store: https://chromewebstore.google.com/detail/jhfaoinjkclpdnhohhmkbmmlgjdcpgnh . For development, clone or extract this repository, open chrome://extensions (or edge://extensions), enable Developer mode, and load the folder containing manifest.json.

## Privacy / 개인정보 보호
Settings, user-entered excluded origins, and cleanup history are stored locally. Only web cache is deleted. See [Privacy Policy](docs/privacy.html).

## Support / 지원
Report issues at https://github.com/imsam0903-hub/Cache-Image-Cleaner/issues . Do not include personal information or private URLs in reports.

## 한국어 안내
자동·수동 웹 캐시 정리, 사이트별 정리, 제외 목록, 정리 기간 및 이력, 13개 언어를 지원합니다. 쿠키, 방문 기록, 저장된 비밀번호 및 다운로드 파일은 삭제하지 않습니다. 개발용 설치는 manifest.json이 있는 폴더를 압축해제된 확장 프로그램으로 로드하세요. 자세한 내용은 README.txt를 참고하세요.

## 3.0.3 changes / 변경 사항
- Read-only requests retry once; reconnect control and diagnostic error codes are shown on failure.
- Status remains available if the alarm lookup fails; missing alarms can be repaired. Existing preferences and history are preserved.
- No new permissions. Cache deletion requests are never automatically retried.
- Regression test: `node tests/regression.cjs` (mock Chrome APIs). Live Chrome/Edge verification is still required.

## License
Licensed under the MIT License. See [LICENSE](LICENSE).
