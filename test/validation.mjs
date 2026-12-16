import assert from 'node:assert/strict';
import { validate } from '../extension/validation.js';

assert.equal(validate('Use 12 GB for [example](1).', '[예시](1)에 12GB를 사용하세요.', 'ko'), '');
assert.match(validate('Use 12 GB.', '12 MB를 사용하세요.', 'ko'), /단위/);
assert.match(validate('Do not edit `foo`.', '수정하세요.', 'ko'), /코드.*부정/);
assert.match(validate('[Label](1)', '레이블', 'ko'), /링크/);
assert.match(validate('https://a.org', 'https://b.org', 'ko'), /주소/);
assert.throws(() => validate('English', '', 'ko'));

for (const [source, result] of [
  ['Over 1 Million photos', '100만 장 이상'],
  ['1.25 million requests', '125만 건의 요청'],
  ['12,000 records', '1만 2천 건'],
  ['2.5 billion views', '25억 회'],
  ['3 trillion rows', '3조 행'],
  ['A 15 percent discount', '15% 할인'],
  ['The rate is 2.5%', '비율은 2.50퍼센트입니다'],
  ['12 GB and 80 ms', '80ms 및 12GB'],
  ['It uses 12 GB.', '12기가바이트를 사용합니다.'],
  // 아래는 실제 모델이 내놓은 바른 번역이다. 글자와 숫자, 범위와 부호의 표기만 달라졌다.
  ['The update is rolled out to a dozen regions.', '업데이트가 12개 지역으로 배포됩니다.'],
  ['Twenty-five percent of users enabled the feature.', '사용자의 25%가 이 기능을 활성화했습니다.'],
  ['Three out of four customers renew their subscription.', '고객 4명 중 3명이 구독을 갱신합니다.'],
  ['It took four and a half hours.', '4시간 반이 걸렸습니다.'],
  ['The first release shipped in March 2019, and version 2.0 followed 18 months later.', '첫 번째 릴리스는 2019년 3월에 출시되었으며, 18개월 후 버전 2.0이 출시되었습니다.'],
  ['The event runs from May 3 to June 12.', '행사는 5월 3일부터 6월 12일까지 진행됩니다.'],
  ['The setup takes 5-10 minutes.', '설정에는 5~10분이 소요됩니다.'],
  ['The company operated from 2019-2024.', '해당 기업은 2019~2024년 사이에 운영되었습니다.'],
  ['Temperatures can fall below -20 degrees in winter.', '겨울에는 기온이 영하 20도 아래로 떨어질 수 있습니다.'],
  ['The dataset contains 1.2M images and 15K labels.', '데이터셋에는 120만 장의 이미지와 1만 5천 개의 레이블이 포함되어 있습니다.'],
  ['Choose the 2nd option in the list.', '목록에서 두 번째 옵션을 선택하세요.'],
  ['We offer 24/7 support.', '24시간 연중무휴 지원을 제공합니다.'],
  ['It supports up to 4K video at 60 frames per second.', '최대 4K 비디오를 초당 60프레임으로 지원합니다.'],
  ['Do not replace the file.', '파일을 교체하지 마세요.'],
  ['Never open the door.', '문을 열지 마십시오.'],
  ['You do not need to install it.', '설치할 필요가 없습니다.'],
  ['Do not forget to save.', '꼭 저장하세요.'],
  ['Do not change the settings unless requested.', '요청을 받은 경우에만 설정을 변경하세요.'],
  ['If the file is not available, try again.', '파일이 없으면 다시 시도하세요.'],
  ['The setting is not enabled. Save your changes.', '설정이 비활성화되어 있습니다. 변경 사항을 저장하세요.'],
  ['Do not edit. Read only.', '읽기 전용으로 유지하세요.'],
]) assert.equal(validate(source, result, 'ko'), '', source);

for (const [source, result] of [
  ['1 million requests', '10만 건'],
  ['1.25 billion rows', '125만 행'],
  ['Keep 20 copies and 20 backups.', '사본 20개를 보관하세요.'],
  ['The file is 15 MB.', '파일은 15 GB입니다.'],
  ['The dataset contains 1.2M images.', '데이터셋에는 12만 장의 이미지가 있습니다.'],
  ['Use 12345678901234567890', '12345678901234567891 사용'],
  // 실제 모델이 단위를 잘못 옮긴 번역
  ['The model has 0.8 billion parameters and needs about 573 MB of disk space.', '이 모델은 0.8억 개의 파라미터를 가지며 약 573MB의 디스크 공간이 필요합니다.'],
]) assert.match(validate(source, result, 'ko'), /숫자/, source);

for (const [source, result] of [
  ['Do not edit', '수정하세요'],
  ['Please do not delete the folder.', '폴더를 삭제하십시오.'],
  ['Never share the key.', '키를 공유하세요.'],
  ['Do not open it. Do not close it.', '여세요. 닫지 마세요.'],
]) assert.match(validate(source, result, 'ko'), /부정/, source);

assert.equal(validate('Do not edit', '수정하세요', 'ja'), '');
