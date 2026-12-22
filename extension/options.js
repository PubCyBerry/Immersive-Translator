import { INSTRUCTION } from './prompt.js';

const form = document.querySelector('form');
const message = document.querySelector('[role="status"]');
const save = document.getElementById('save');
const fields = [...form.querySelectorAll('select, textarea')];
form.querySelector('[name="instruction"]').defaultValue = INSTRUCTION;

const initial = field => field.tagName === 'SELECT'
  ? ([...field.options].find(option => option.defaultSelected) ?? field.options[0]).value
  : field.defaultValue;
const values = () => fields.map(field => field.value);

for (const field of fields) field.value = localStorage.getItem(field.name) ?? initial(field);
let saved = values();

// 저장한 값과 다른 항목이 있으면 저장 단추를 강조한다.
function update() {
  const changed = fields.some((field, i) => field.value !== saved[i]);
  save.classList.toggle('primary', changed);
  if (changed) message.textContent = '';
}

form.oninput = update;
form.onreset = event => {
  event.preventDefault();
  for (const field of fields) field.value = initial(field);
  update();
};
// 기본값과 같은 항목은 지워 두어 기본값이 바뀌면 그 값을 따른다.
form.onsubmit = async event => {
  event.preventDefault();
  for (const field of fields) {
    if (field.value === initial(field)) localStorage.removeItem(field.name);
    else localStorage.setItem(field.name, field.value);
  }
  saved = values();
  update();
  message.textContent = '저장했습니다.';
  if (form.elements.keepTranslation.value === 'off') {
    const keys = await chrome.storage.session.getKeys();
    await chrome.storage.session.remove(keys.filter(key => key.startsWith('translate-tab:')));
  }
};
