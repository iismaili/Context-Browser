import { ipcRenderer } from 'electron';
import { SETUP_ACTION, SETUP_STATE, type SetupState, type SetupAction } from '../shared/setup';

// Isolated world only. No API is exposed to page scripts.
window.addEventListener('DOMContentLoaded', () => {
  const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!;
  const start = button('start'),
    later = button('later'),
    guide = button('guide');
  const list = document.querySelector('ul')!,
    meter = document.querySelector('progress')!;
  const send = (action: SetupAction) => ipcRenderer.send(SETUP_ACTION, action);
  const bytes = (n: number) =>
    n >= 1e9
      ? (n / 1e9).toFixed(2) + ' GB'
      : n >= 1e6
        ? (n / 1e6).toFixed(1) + ' MB'
        : n >= 1000
          ? (n / 1000).toFixed(1) + ' KB'
          : n + ' B';
  let working = false,
    ready = false;
  start.onclick = () => send(ready ? 'close' : 'start');
  guide.onclick = () => send('guide');
  later.onclick = () => send(working ? 'cancel' : 'close');
  ipcRenderer.on(SETUP_STATE, (_, state: SetupState) => {
    const { stage, items, message, total, done } = state;
    document.body.dataset['stage'] = stage;
    ready = stage === 'ready';
    working = stage === 'working';
    const failed = stage === 'error';
    document.querySelector('h1')!.textContent = ready
      ? 'Araştırmaya hazırsın'
      : working
        ? 'Kurulum devam ediyor'
        : failed
          ? 'Kurulum tamamlanmadı'
          : 'Context Browser’a hoş geldin';
    const active = working ? items.find((i) => !i.ready) : undefined;
    if (active) active.status = 'İşleniyor';
    if (!working || list.textContent !== items.map((i) => i.name + i.status).join(''))
      list.replaceChildren(
        ...items.map((i) => {
          const li = document.createElement('li'),
            badge = document.createElement('span');
          li.classList.toggle('ready', i.ready);
          li.textContent = i.name;
          badge.textContent = i.status;
          li.append(badge);
          return li;
        }),
      );
    document.querySelector('strong')!.textContent = message;
    meter.hidden = !working;
    const percent = document.querySelector('b')!,
      note = document.querySelector('small')!;
    percent.textContent = '';
    note.textContent = '';
    if (total && done !== undefined) {
      meter.max = total;
      meter.value = done;
      percent.textContent = '%' + Math.min(100, Math.floor((100 * done) / total));
      note.textContent = (bytes(done) + ' / ' + bytes(total)).replaceAll('.', ',');
    } else {
      meter.removeAttribute('value');
      if (!ready && !working && !failed)
        note.textContent = items.some((i) => i.name.startsWith('Ollama') && !i.ready)
          ? 'Tam kurulum için yaklaşık 6,5 GB indirme ve 11 GB boş alan gerekebilir.'
          : items.some((i) => i.name.startsWith('Qwen') && !i.ready)
            ? 'Model için en az 5 GB boş alan ayır.'
            : 'Arama kurulumu için en az 600 MB boş alan ayır.';
    }
    start.disabled = false;
    start.hidden = working;
    start.textContent = ready ? 'Başla' : failed ? 'Tekrar dene' : 'İndir ve kur';
    later.hidden = ready;
    later.textContent = working ? 'Durdur' : 'Şimdilik geç';
    guide.hidden = working || ready;
  });
});
