export const $ = id => document.getElementById(id);
export function el(tag, className = '', text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
export function btn(text, fn, cls = 'soft') {
  const b = el('button', cls, text);
  b.type = 'button'; b.onclick = fn; return b;
}
let timer;
export function toast(message) {
  $('toast').textContent = message; $('toast').hidden = false;
  clearTimeout(timer); timer = setTimeout(() => $('toast').hidden = true, 4000);
}
export async function api(path, method = 'GET', data, headers = {}) {
  const options = { method, headers: { ...headers }, credentials: 'same-origin' };
  if (data !== undefined) {
    if (data instanceof Blob) options.body = data;
    else { options.headers['Content-Type'] = 'application/json'; options.body = JSON.stringify(data); }
  }
  const r = await fetch('/api/' + path, options);
  const json = await r.json();
  if (!r.ok) throw new Error(json.error || 'تعذر إكمال الطلب.');
  return json;
}
export const safe = fn => async (...args) => {
  try { return await fn(...args); } catch (e) { toast(e.message || 'حدث خطأ.'); }
};
export function download(blob, name) {
  const url = URL.createObjectURL(blob), a = el('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
export function modal(title, fields, onSave, saveText = 'حفظ') {
  const dialog = $('modal'), container = $('modalFields');
  if (dialog.open) dialog.close();
  $('modalTitle').textContent = title; $('modalSave').textContent = saveText;
  $('modalError').textContent = ''; container.replaceChildren();
  const values = {};
  for (const f of fields) {
    const label = el('label', '', f.label);
    label.style.marginBottom = '10px';
    let input;
    if (f.options) {
      input = el('select');
      for (const [value, text] of f.options) {
        const option = el('option', '', text); option.value = value; input.append(option);
      }
    } else { input = el('input'); input.type = f.type || 'text'; }
    if (f.value !== undefined) input.value = f.value;
    if (f.placeholder) input.placeholder = f.placeholder;
    if (f.max) input.maxLength = f.max;
    if (f.required) input.required = true;
    if (f.type === 'url') input.dir = 'ltr';
    label.append(input); container.append(label); values[f.key] = input;
  }
  $('modalForm').onsubmit = async e => {
    e.preventDefault(); $('modalSave').disabled = true;
    try {
      await onSave(Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.value.trim()])));
      dialog.close();
    } catch (err) { $('modalError').textContent = err.message; }
    finally { $('modalSave').disabled = false; }
  };
  $('modalClose').onclick = $('modalCancel').onclick = () => dialog.close();
  dialog.showModal();
}
export function drawer(label, title) {
  $('drawerLabel').textContent = label; $('drawerTitle').textContent = title;
  $('drawerBody').replaceChildren(); $('drawer').hidden = false; $('scrim').hidden = false;
  return $('drawerBody');
}
export function closeDrawer() {
  $('drawer').hidden = true; $('scrim').hidden = true;
  document.dispatchEvent(new Event('studio:drawer-close'));
}
$('closeDrawer').onclick = $('scrim').onclick = closeDrawer;
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('modal').open) closeDrawer(); });
