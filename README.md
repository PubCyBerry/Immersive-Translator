# PLaMo Translator

Microsoft Edge에서 **원문과 번역문을 함께 읽는** 확장 프로그램입니다. [PLaMo 3 Translate 0.8B](https://huggingface.co/pfnet/plamo-3-translate-0.8b)를 브라우저 안에서 실행합니다. 번역 API 키가 필요 없고, 확장 프로그램이 번역할 텍스트를 외부 서버로 보내지 않습니다.

**[설치용 ZIP 다운로드](https://github.com/PubCyBerry/PLaMo-Translator/releases/latest/download/PLaMo-Translator.zip)**  |  [설치 방법](#설치-방법)  |  [성능과 자원 사용량](#성능과-자원-사용량)  |  [모델 관리](#모델-관리)

<p align="center">
  <img src="docs/images/translation.gif" width="766" alt="Edge에서 영어 README의 문단 아래에 한국어가 순차적으로 나타나고 원문 보기로 복원되는 실제 녹화">
</p>

[WebLLM README](https://github.com/mlc-ai/web-llm)를 영어에서 한국어로 번역하는 실제 화면입니다. 원문 링크와 코드 블록은 제자리에 남습니다. 녹화에서는 화면에 보이는 부분이 번역된 뒤 **원문 보기**를 눌렀습니다.

## 설치 방법

1. [최신 릴리스](https://github.com/PubCyBerry/PLaMo-Translator/releases/latest)에서 **PLaMo-Translator.zip**을 내려받아 계속 사용할 폴더에 압축을 풉니다.
2. Edge 주소창에 `edge://extensions`를 입력하고 **개발자 모드**를 켭니다.
3. **압축 풀린 확장 프로그램 로드**를 누르고 `manifest.json`이 바로 보이는 폴더를 선택합니다. 소스 코드를 내려받았다면 저장소의 [extension](extension) 폴더를 선택합니다.
4. 웹페이지를 열고 확장 메뉴에서 **PLaMo Translator**를 실행합니다. 원본 언어와 대상 언어를 선택한 뒤 **번역**을 누릅니다.

> [!NOTE]
> 첫 번역에는 인터넷 연결이 필요합니다. Hugging Face에서 모델을 약 **573 MB** 내려받습니다. 설치용 ZIP에는 모델 가중치가 포함되어 있지 않습니다.

업데이트할 때는 같은 폴더에 새 버전을 풀고 `edge://extensions`에서 확장 프로그램을 다시 로드합니다. 열어 둔 웹페이지도 새로고침하세요.

## 읽기 화면과 설정

| 번역 팝업 | 세부 설정 |
|:---:|:---:|
| <img src="docs/images/popup.png" width="310" alt="영어를 한국어로 번역하도록 선택한 팝업"> | <img src="docs/images/settings.png" width="360" alt="모델 준비와 번역 범위, 번역문 표시를 조절하는 설정 화면"> |
| **번역**으로 시작하고 **원문 보기**로 중단하거나 복원합니다. | 변경 내용은 자동 저장되며 다음 번역부터 적용됩니다. |

| 설정 | 동작 |
|---|---|
| 원본 언어 | 자동 감지 또는 직접 선택. 여러 언어가 섞인 페이지에서는 자동 감지를 권장합니다. |
| 본문 우선 | 문서 본문을 찾아 메뉴와 사이드바를 제외합니다. GitHub 저장소의 파일 목록 화면에서는 README만 번역합니다. |
| 주변 영역 포함 | 목차와 사이드바까지 범위를 넓힙니다. 탐색 메뉴, 버튼, 코드 블록은 계속 제외합니다. |
| 표와 제목 | 표를 제외하거나 제목을 원문 옆 또는 아래에 표시할 수 있습니다. 제목 번역만 끌 수도 있습니다. |
| 번역문 표시 | 원문 대비 글자 크기를 85%에서 120%까지, 문단 간격을 세 단계로 조정합니다. |

![Supabase 문서에서 양쪽 메뉴를 유지하고 본문의 경고문, 목록, 제목만 번역한 모습](docs/images/supabase.png)

[Supabase 문서](https://supabase.com/docs/guides/self-hosting/enable-mcp)에서 짧은 제목은 원문 옆에, 한 줄에 들어가지 않는 긴 제목은 아래에 표시됩니다. 공간이 부족한 고정 높이 영역에서는 겹칠 수 있는 번역문을 숨깁니다.

## 성능과 자원 사용량

Windows의 Microsoft Edge와 NVIDIA RTX A6000에서 영어 문서를 한국어로 번역했습니다. 아래 수치는 모델을 미리 준비한 상태에서 측정한 개별 실행 결과입니다. 기기, 페이지 구성, 문장 길이에 따라 달라집니다.

| 테스트 페이지 | 측정 구간 | 이전 버전 | 개선 버전 |
|---|---|---:|---:|
| [PLaMo 모델 카드](https://huggingface.co/pfnet/plamo-3-translate-0.8b) | 385개 항목의 중복을 제외한 276개 요청 처리 | 19.51초 (0.3.2) | **12.68초 (0.3.3)** |
| [Supabase 문서](https://supabase.com/docs/guides/self-hosting/enable-mcp) | 클릭부터 첫 번역문 표시까지 | 1.19초 (0.3.1) | **0.30초 (0.3.2)** |
| 같은 Supabase 문서 | 클릭부터 36개 항목 완료까지 | 9.19초 (0.3.1) | **2.84초 (0.3.2)** |

0.3.3은 하나의 모델로 WebGPU에서 최대 24개 문단을 병렬 처리합니다. 긴 문단은 동시 처리 수를 줄이고 CPU에서는 한 번에 한 문단씩 처리합니다. 실행 장치와 진행률은 페이지 오른쪽 아래에 표시됩니다.

### 메모리와 연산 사용량

0.3.3에서 PLaMo 모델 카드를 번역하며 별도의 Edge 테스트 프로필을 관찰했습니다. 메모리는 같은 페이지를 열고 모델을 올리기 전과 비교한 증가량입니다. **관측 최대치는 시스템 요구 사양이나 사용량 상한이 아닙니다.**

| 항목 | 모델 준비 후 대기 평균 | 번역 중 관측 최대 |
|---|---:|---:|
| 전용 GPU 메모리 | 692 MiB | 705 MiB |
| RAM 작업 집합 | 약 1.0 GiB | 약 1.12 GiB |
| GPU 엔진 사용률 | 약 0% | 80% |
| CPU 사용률 | 약 0% | 36% |

초기화는 별도입니다. 0.3.0 측정에서 디스크에 저장된 모델을 불러오는 데 약 3.07초, GPU 예열까지 약 3.44초가 걸렸습니다. 0.3.3에서는 공유 컨텍스트를 16,384토큰으로 늘렸습니다.

## 모델 관리

모델 파일은 `plamo-3-translate-0.8b-Q4_K_M.gguf`입니다. Edge가 프로필마다 관리하는 [비공개 파일 시스템(OPFS)](https://developer.mozilla.org/en-US/docs/Web/API/File_System_API/Origin_private_file_system)에 저장합니다. 브라우저 내부의 숫자 파일명은 프로필마다 다를 수 있습니다.

| 동작 | 메모리와 저장 파일 |
|---|---|
| 시작할 때 미리 로드 (기본) | 첫 다운로드 이후 Edge가 시작될 때 미리 준비합니다. 사용하지 않을 때도 모델이 메모리에 남습니다. |
| 번역할 때 로드 | 요청 시 모델을 준비합니다. 10분 동안 사용하지 않으면 모델을 메모리에서 해제하고 디스크 파일은 유지합니다. |
| Edge 종료 또는 확장 비활성화 | 내려받은 모델은 해당 프로필에 남습니다. |
| [확장 프로그램 제거](https://support.microsoft.com/en-us/edge/add-turn-off-or-remove-extensions-in-microsoft-edge) | 테스트한 Edge에서는 해당 확장의 OPFS 파일도 삭제됐습니다. 별도 프로필의 파일과 직접 압축을 푼 폴더는 남습니다. |

<details>
<summary>확장을 유지하고 모델 파일만 지우기</summary>

진행 중인 번역을 중단한 후 팝업의 **설정**을 엽니다. 확장 설정 탭에서 F12를 누르고 개발자 도구의 **Console**에서 다음 코드를 실행합니다.

```js
const directory = await navigator.storage.getDirectory()
await directory.removeEntry('plamo-3-translate-0.8b-Q4_K_M.gguf')
```

`edge://extensions`에서 확장 프로그램을 다시 로드해 메모리에 남은 모델도 해제합니다. 다음 번역 시 모델을 다시 내려받습니다.

</details>

## 사용 시 주의사항

- 번역을 시작한 시점의 기본 문서를 처리합니다. 이후 추가된 콘텐츠는 다시 번역해야 합니다. iframe, Shadow DOM, 편집 영역, 브라우저 내부 페이지는 지원하지 않습니다.
- 번역문도 웹페이지의 DOM에 추가되므로 해당 페이지의 스크립트가 읽을 수 있습니다.
- 고유명사의 원문 표기를 유지하라는 지침을 모델에 전달합니다. 실제 표기와 번역 품질은 문맥에 따라 달라집니다. 특히 기술 문서의 명령과 설정은 적용하기 전에 원문을 확인하세요.

## 개발 및 테스트

확장 자체는 빌드 없이 실행됩니다. 자동 테스트에는 Node.js 22 이상과 Microsoft Edge, WebGPU를 사용할 수 있는 환경을 권장합니다.

```sh
npm ci
npm test
```

테스트는 별도 Edge 프로필에서 실제 모델과 팝업을 사용합니다. 테스트 사본에만 로컬 페이지 접근 권한을 추가합니다. 개인 프로필과 별도로 모델을 내려받을 수 있으며 다음 실행을 위해 임시 디렉터리의 `plamo-translator-e2e-profile`에 보관합니다.

| 파일 | 역할 |
|---|---|
| [manifest.json](extension/manifest.json) | Manifest V3 권한과 보안 정책 |
| [popup.js](extension/popup.js), [options.js](extension/options.js) | 언어 선택과 사용자 설정 |
| [content.js](extension/content.js) | 본문 수집, 번역문 배치, 원문 복원 |
| [background.js](extension/background.js), [offscreen.js](extension/offscreen.js) | 모델 준비, 저장, 병렬 추론 |
| [test/e2e.mjs](test/e2e.mjs) | 번역, 복원, 레이아웃, 설정, 취소 및 재실행 검증 |

## 모델과 런타임

- **모델**은 PFN의 [PLaMo 3 Translate 0.8B GGUF](https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF) Q4_K_M입니다. 사용 전에 [PLaMo Community License와 상업적 이용 조건](https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF#license)을 확인하세요.
- **런타임**은 [Sakutto](https://github.com/jammaru/sakutto)의 `@sakutto/runtime-wllama` 1.15.1에서 가져온 WebGPU 빌드입니다. [빌드 정보](extension/vendor/wllama/wllama-build.json)와 [제3자 라이선스](extension/vendor/wllama/licenses/)를 포함합니다.

Built with PLaMo.
