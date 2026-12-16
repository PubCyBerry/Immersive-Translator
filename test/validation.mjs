import assert from 'node:assert/strict';
import { validate } from '../extension/validation.js';

assert.equal(validate('Use 12 GB for [example](1).', '[예시](1)에 12GB를 사용하세요.', 'ko'), '');
assert.match(validate('Use 12 GB.', '12 MB를 사용하세요.', 'ko'), /단위/);
assert.match(validate('Do not edit `foo`.', '수정하세요.', 'ko'), /코드.*부정/);
assert.match(validate('[Label](1)', '레이블', 'ko'), /링크/);
assert.match(validate('https://a.org', 'https://b.org', 'ko'), /주소/);
assert.throws(() => validate('English', '', 'ko'));
