const form = document.querySelector('form');
const message = document.querySelector('[role="status"]');
for (const select of form.querySelectorAll('select')) {
  const saved = localStorage.getItem(select.name);
  if (saved !== null) select.value = saved;
}
form.onchange = ({ target }) => {
  localStorage.setItem(target.name, target.value);
  message.textContent = '저장했습니다.';
};
form.onreset = () => {
  for (const select of form.querySelectorAll('select')) localStorage.removeItem(select.name);
  message.textContent = '기본값을 복원했습니다.';
};
