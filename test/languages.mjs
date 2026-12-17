import assert from 'node:assert/strict';
import { defaultTarget, supportedLanguage, pageLanguage } from '../extension/languages.js';

assert.equal(defaultTarget(undefined, ['ko-KR', 'en']), 'ko');
assert.equal(defaultTarget(undefined, ['fi', 'fr-CA']), 'fr');
assert.equal(defaultTarget('ja', ['de']), 'ja');
assert.equal(defaultTarget(undefined, [], 'pt-BR'), 'en');
assert.equal(defaultTarget(undefined, [], 'zh-TW'), 'zh-hant');
assert.equal(defaultTarget(undefined, ['zh-Hans-HK']), 'zh-hans');
assert.equal(supportedLanguage('zh-HK'), 'zh-hant');
assert.equal(supportedLanguage('fil-PH'), 'tl');
assert.equal(supportedLanguage('und'), '');
assert.equal(supportedLanguage('not_a_locale'), '');

globalThis.chrome = { scripting: { executeScript: async ({ target }) => {
  assert.equal(target.tabId, 42);
  return [{ result: 'ja' }];
} } };
assert.equal(await pageLanguage(42), 'ja');
chrome.scripting.executeScript = async () => { throw new Error('restricted'); };
assert.equal(await pageLanguage(42), '');
