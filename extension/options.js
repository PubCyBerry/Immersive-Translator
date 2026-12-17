import { INSTRUCTION } from './prompt.js';

const form = document.querySelector('form');
const message = document.querySelector('[role="status"]');
const fields = form.querySelectorAll('select, textarea');
form.querySelector('[name="instruction"]').defaultValue = INSTRUCTION;
for (const field of fields) {
  const saved = localStorage.getItem(field.name);
  if (saved !== null) field.value = saved;
}
// 글 입력란은 다른 곳을 누르지 않고 탭을 닫아도 저장되도록 입력할 때마다 저장한다.
form.oninput = ({ target }) => {
  localStorage.setItem(target.name, target.value);
  message.textContent = '저장했습니다.';
};
form.onreset = () => {
  for (const field of fields) localStorage.removeItem(field.name);
  message.textContent = '기본값을 복원했습니다.';
};
