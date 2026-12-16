# PLaMo Translator

웹페이지의 **원문과 번역문을 함께 보여주는 크롬 확장 프로그램**입니다. 경량 AI 모델이 브라우저에서 직접 실행되며 한국어, 영어, 일본어 등 53개 언어를 지원합니다.

<p align="center">
  <img src="docs/images/translation.gif" width="766" alt="영어 문단 아래에 한국어 번역문이 나타나고 원문 보기로 돌아가는 모습"><br>
  <em>실행 예시</em>
</p>

## 설치 방법

1. [설치용 ZIP](https://github.com/PubCyBerry/PLaMo-Translator/releases/latest/download/PLaMo-Translator.zip)을 내려받아 압축을 풉니다.
2. 크롬 주소창에 `chrome://extensions`를 입력하고 **개발자 모드**를 켭니다.
3. **압축해제된 확장 프로그램을 로드합니다** 버튼을 누르고 `manifest.json`이 있는 폴더를 선택합니다.
4. 번역할 웹페이지에서 **PLaMo Translator**를 열고 대상 언어를 선택한 뒤 **번역**을 누릅니다.

## 성능과 자원 사용량

### 번역 품질

사용 모델: [PLaMo 3 Translate 0.8B GGUF Q4_K_M](https://huggingface.co/pfnet/plamo-3-translate-0.8b-GGUF)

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

### 실행 장치별 번역 시간

Chrome 또는 Edge 137 이상에서 실행합니다. WebGPU를 쓸 수 있는 GPU가 있으면 GPU로, 없으면 CPU로 실행하며 설정에서 CPU만 쓰도록 고를 수 있습니다.

| 실행 장치 | 문서 18문단 번역 시간 (모델 로드 포함) |
|---|---:|
| 외장 GPU (RTX A6000) | 약 6초 |
| CPU 8코어 16스레드 | 약 28초 |
| CPU 4코어 4스레드 | 약 40초 |
| CPU 2코어 4스레드 | 약 57초 |

CPU 4코어와 2코어는 8코어 PC에서 Edge가 쓰는 코어 수를 제한해 측정한 값입니다. 내장 GPU는 측정하지 못했습니다.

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
