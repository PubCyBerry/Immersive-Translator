# Immersive Translator

웹페이지의 **원문과 번역문을 함께 보여주는 크롬 확장 프로그램**입니다. 경량 AI 모델이 브라우저에서 직접 실행되며 한국어, 영어, 일본어 등 53개 언어를 지원합니다.

<p align="center">
  <img src="docs/images/translation.gif" width="800" alt="GitHub의 영어 README에서 우클릭 메뉴로 번역하고 원문 보기로 돌아간 뒤, 드래그한 문단만 번역하는 모습"><br>
  <em>실행 예시</em>
</p>

## 설치 방법

1. [설치용 ZIP](https://github.com/PubCyBerry/Immersive-Translator/releases/latest/download/Immersive-Translator.zip)을 내려받아 압축을 풉니다.
2. 크롬 주소창에 `chrome://extensions`를 입력하고 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다** 버튼을 누르고 `manifest.json`이 있는 폴더를 선택합니다.
4. 번역할 웹페이지에서 우클릭하고 **번역**을 누릅니다. 글을 드래그한 뒤 우클릭하면 선택 영역만 번역합니다.
5. 브라우저의 선호 언어 중 지원하는 첫 언어가 대상 언어로 지정됩니다. 원본 언어는 모델이 문단별로 판단하며, 화면에 보이는 본문의 언어를 팝업에 표시합니다. 언어와 설정은 **Immersive Translator** 팝업에서 바꿉니다.

## 성능과 자원 사용량

### 번역 품질

사용 모델: [PLaMo 3 Translate 0.8B GGUF Q4_K_M](https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF) (Built with PLaMo, [PLaMo Community License](https://plamo.preferredai.jp/info/plamo-community-license-en))

![영어와 일본어 간 번역 및 다국어 번역에서 세 모델의 점수를 비교한 그래프](docs/images/translation-quality.svg)

| 번역 방향 | 평가 지표 | [PLaMo 3 Translate 0.8B](https://huggingface.co/pfnet/plamo-3-translate-0.8b#08b) | [Hy-MT2 1.8B](https://huggingface.co/pfnet/plamo-3-translate-0.8b#benchmarks "PFN 그래프에서 읽은 추정치") | [TranslateGemma 4B](https://huggingface.co/pfnet/plamo-3-translate-0.8b#benchmarks "PFN 그래프에서 읽은 추정치") |
|---|---|---:|---:|---:|
| 영어 ↔ 일본어 | PFTB, SaaS, WMT24++ COMET-22 평균 | **0.6666** | 0.6 | 0.56 |
| 영어 ↔ 14개 언어 | FLORES+ chrF++ 평균 | **54.47** | 52.5 | 51.4 |
| 일본어 ↔ 14개 언어 | FLORES+ chrF++ 평균 | **35.9** | 33 | 32.1 |

### 평균 메모리 사용량

| VRAM | RAM |
|---:|---:|
| 약 0.71 GB | 약 1.17 GB |

## 구성 요소

| 구성 요소 | 기술 스택 | 역할 |
|---|---|---|
| 번역 모델 | [PLaMo 3 Translate 0.8B](https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF) | 4비트 양자화 모델로 다국어 번역 |
| 추론 엔진 | [wllama](extension/vendor/wllama), WebAssembly, WebGPU | 브라우저에서 모델 실행과 문단 병렬 처리 |
| 브라우저 확장 | Manifest V3, Service Worker, Offscreen API | 현재 탭과 번역 엔진 연결 |
| 사용자 화면 | JavaScript, HTML, CSS | 본문 추출, 원문과 번역문 표시, 언어 설정 |

## 개발 및 테스트

[extension](extension) 폴더를 빌드 없이 로드할 수 있습니다. 자동 테스트는 Node.js와 Playwright로 Microsoft Edge에서 실행합니다.

```sh
npm ci
npm test
```
