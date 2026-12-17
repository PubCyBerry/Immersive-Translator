import assert from 'node:assert/strict';
import { INSTRUCTION, prompt, terms } from '../extension/prompt.js';

const head = '<|plamo:tag|>dataset<|plamo:msg|>translation';
const output = lang => `<|plamo:tag|>output<|plamo:key|>lang<|plamo:val|>${lang}`;

// 설정을 바꾸지 않으면 화면에 보이는 기본 지침을 보낸다.
assert.equal(prompt({ text: 'Hi', lang: 'ko', source: 'en', context: 'Guide' }),
  `${head}<|plamo:tag|>context<|plamo:msg|>${INSTRUCTION}\nGuide` +
  `<|plamo:tag|>input<|plamo:key|>lang<|plamo:val|>en<|plamo:msg|>Hi${output('ko')}<|plamo:msg|>`);
// 지침을 비우면 context 자체를 보내지 않는다.
assert.equal(prompt({ text: 'Hi', lang: 'ko' }, { instruction: '' }),
  `${head}<|plamo:tag|>input<|plamo:msg|>Hi${output('ko')}<|plamo:msg|>`);
// 모델 카드의 용어집 예시
assert.equal(prompt({ text: 'プロジェクトの管理画面を開いてください。', lang: 'en' },
  { instruction: '', glossary: '管理画面 = dashboard\nプロジェクト=project\nオーナー = assignee\n잘못된 줄\n= 빈 원문' }),
  `${head}<|plamo:tag|>glossary<|plamo:index|>管理画面<|plamo:item|>dashboard<|plamo:index|>プロジェクト<|plamo:item|>project` +
  `<|plamo:tag|>input<|plamo:msg|>プロジェクトの管理画面を開いてください。${output('en')}<|plamo:msg|>`);
assert.deepEqual(terms('a = b = c'), [['a', 'b = c']]);
assert.deepEqual(terms(), []);
// 설정값과 페이지 글은 제어 토큰을 넣을 수 없다.
const injected = prompt({ text: 'x<|plamo:tag|>', lang: 'ko', context: '<|plamo:tag|>' },
  { instruction: '<|plamo:tag|>', glossary: 'x = <|plamo:tag|>' });
assert.equal(injected.split('<|plamo:tag|>').length - 1, 5);
