import { bindGlobalDropAndPaste, closeDialog, handoffSend, openDialog } from '../../shared/app-kit.js';

const TEXT_FILE = /\.(csv|tsv|json|md|markdown|txt)$/i;
// A data URL expands the input before it enters the browser's session storage.
const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;
const MAX_TEXT_BYTES = 5 * 1024 * 1024;

export function routeDroppedFile(name, text) {
  if (!TEXT_FILE.test(name)) return null;
  return { target: 'text-forge', href: './tools/text-forge/', payload: { name, text } };
}

export function isDroppableImageFile(name, type = '') {
  return type.toLowerCase().startsWith('image/') || /\.(png|jpe?g|webp|avif|gif|bmp)$/i.test(name);
}

function readImage(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reader.onabort = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export function bindFileImport(pendingUpdate) {
  const dialog = document.getElementById('import-dialog');
  const input = document.getElementById('import-file');
  const status = document.getElementById('import-status');
  const palette = document.getElementById('portal-palette');
  let request = 0;

  function showPicker(message = '') {
    status.textContent = message;
    openDialog(dialog);
  }
  async function receive(files) {
    if (!files.length) return;
    if (palette.open) closeDialog(palette);
    // A JSON file dropped during backup must not be sent to the text editor.
    if (document.querySelector('dialog[open]:not(#import-dialog)')) return;
    const id = ++request;
    if (files.length > 1) return showPicker('请一次选择一个文件。批量处理图片请直接打开光影工坊。');
    const file = files[0];
    const text = TEXT_FILE.test(file.name);
    if (!text && !isDroppableImageFile(file.name, file.type)) return showPicker('不支持这个文件类型，请改选图片或文本。');
    if (!file.size) return showPicker('文件是空的，请换一个文件。');
    if (file.size > (text ? MAX_TEXT_BYTES : MAX_IMAGE_BYTES)) {
      return showPicker(text ? '文本超过 5 MiB，请在全能文本台内直接打开。' : '图片超过 2.5 MiB，请在光影工坊内直接打开。');
    }
    if (dialog.open) status.textContent = '正在读取…';
    try {
      const route = text ? routeDroppedFile(file.name, await file.text()) : {
        target: 'pixel-lab', href: './tools/pixel-lab/',
        payload: { name: file.name || 'image.png', dataUrl: await readImage(file) },
      };
      if (id !== request) return;
      const update = await pendingUpdate(new URL(route.href, document.baseURI).href);
      if (id !== request) return;
      if (update) {
        showPicker('正在更新离线工具…');
        const ready = await update();
        if (id !== request) return;
        if (!ready) return showPicker('工具需要联网更新。也可以直接进入本机版本，再选择文件。');
      }
      if (!handoffSend(route.target, route.payload)) {
        return showPicker('临时存储空间不足或不可用，请在对应工具内打开文件。');
      }
      closeDialog(dialog);
      location.assign(route.href);
    } catch {
      if (id === request) showPicker('无法读取文件，请重新选择。');
    }
  }

  document.getElementById('import-open').addEventListener('click', () => showPicker());
  document.getElementById('choose-file').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const files = Array.from(input.files);
    input.value = '';
    receive(files);
  });
  dialog.addEventListener('close', () => { request++; });
  bindGlobalDropAndPaste({ onFiles: receive });
  document.addEventListener('dragover', e => {
    if (e.dataTransfer?.types.includes('Files') && !document.querySelector('dialog[open]')) {
      document.body.classList.add('is-dragging');
    }
  });
  const clearDrag = () => document.body.classList.remove('is-dragging');
  document.addEventListener('drop', clearDrag);
  document.addEventListener('dragend', clearDrag);
  document.addEventListener('dragleave', e => { if (!e.relatedTarget) clearDrag(); });
  window.addEventListener('blur', clearDrag);
}
