const MODAL_ID = 'action-modal';

function el(id) {
  return document.getElementById(id);
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}

let activeResolve = null;

function closeModal(result = null) {
  const modal = el(MODAL_ID);
  if (modal) modal.hidden = true;
  const resolve = activeResolve;
  activeResolve = null;
  if (resolve) resolve(result);
}

function openModal({ title, message = '', fields = [], confirmText = 'Lanjutkan', cancelText = 'Batal', danger = false, onConfirm }) {
  return new Promise((resolve) => {
    const modal = el(MODAL_ID);
    if (!modal) {
      resolve(null);
      return;
    }
    if (activeResolve) closeModal(null);
    activeResolve = resolve;
    el('action-modal-title').textContent = title || 'Konfirmasi';
    el('action-modal-message').textContent = message || '';
    el('action-modal-message').hidden = !message;
    const fieldsEl = el('action-modal-fields');
    fieldsEl.innerHTML = (fields || []).map((field) => {
      const id = `action-field-${field.name}`;
      const hint = field.hint ? `<small class="field-hint">${escapeHtml(field.hint)}</small>` : '';
      if (field.type === 'select') {
        const options = (field.options || []).map((option) => `<option value="${escapeHtml(option.value)}"${String(option.value) === String(field.value ?? '') ? ' selected' : ''}>${escapeHtml(option.label)}</option>`).join('');
        return `<label class="field" for="${id}"><span>${escapeHtml(field.label)}</span><select id="${id}" name="${escapeHtml(field.name)}" class="select-input">${options}</select>${hint}</label>`;
      }
      if (field.type === 'textarea') {
        return `<label class="field" for="${id}"><span>${escapeHtml(field.label)}</span><textarea id="${id}" name="${escapeHtml(field.name)}" rows="${Number(field.rows || 3)}" maxlength="${Number(field.maxlength || 1000)}" placeholder="${escapeHtml(field.placeholder || '')}">${escapeHtml(field.value ?? '')}</textarea>${hint}</label>`;
      }
      const attrs = [
        `id="${id}"`,
        `name="${escapeHtml(field.name)}"`,
        `type="${escapeHtml(field.type || 'text')}"`,
        `value="${escapeHtml(field.value ?? '')}"`,
      ];
      if (field.placeholder) attrs.push(`placeholder="${escapeHtml(field.placeholder)}"`);
      if (field.min !== undefined) attrs.push(`min="${escapeHtml(field.min)}"`);
      if (field.max !== undefined) attrs.push(`max="${escapeHtml(field.max)}"`);
      if (field.step !== undefined) attrs.push(`step="${escapeHtml(field.step)}"`);
      if (field.required) attrs.push('required');
      if (field.inputmode) attrs.push(`inputmode="${escapeHtml(field.inputmode)}"`);
      return `<label class="field" for="${id}"><span>${escapeHtml(field.label)}</span><input ${attrs.join(' ')} />${hint}</label>`;
    }).join('');
    const errorEl = el('action-modal-error');
    errorEl.hidden = true;
    errorEl.textContent = '';
    const confirmBtn = el('action-modal-confirm');
    confirmBtn.textContent = confirmText;
    confirmBtn.className = `button ${danger ? 'button-danger' : 'button-primary'}`;
    el('action-modal-cancel').textContent = cancelText;
    const state = { fields, onConfirm, resolve: activeResolve, danger };
    modal.dataset.mode = fields.length ? 'form' : 'confirm';
    modal.hidden = false;
    const firstInput = fieldsEl.querySelector('input, select, textarea');
    (firstInput || confirmBtn).focus();
    const submit = async () => {
      const values = {};
      for (const field of fields) {
        const input = el(`action-field-${field.name}`);
        let value = input ? input.value : '';
        if (field.type === 'number') value = value === '' ? '' : Number(value);
        if (field.required && (value === '' || value === null || value === undefined)) {
          errorEl.textContent = `${field.label} wajib diisi.`;
          errorEl.hidden = false;
          input?.focus();
          return;
        }
        if (typeof field.validate === 'function') {
          const message = field.validate(value);
          if (message) {
            errorEl.textContent = message;
            errorEl.hidden = false;
            input?.focus();
            return;
          }
        }
        values[field.name] = value;
      }
      if (typeof onConfirm === 'function') {
        confirmBtn.disabled = true;
        try {
          const result = await onConfirm(values);
          confirmBtn.disabled = false;
          closeModal(result === undefined ? values : result);
        } catch (error) {
          confirmBtn.disabled = false;
          errorEl.textContent = error.message || 'Gagal melanjutkan.';
          errorEl.hidden = false;
        }
        return;
      }
      closeModal(fields.length ? values : true);
    };
    state.submit = submit;
    modal._actionState = state;
    confirmBtn.onclick = (event) => {
      event.preventDefault();
      submit();
    };
    const form = fieldsEl;
    form.onkeydown = (event) => {
      if (event.key === 'Enter' && event.target.tagName === 'INPUT') {
        event.preventDefault();
        submit();
      }
    };
    el('action-modal-cancel').onclick = () => closeModal(null);
    el('action-modal-close').onclick = () => closeModal(null);
    modal.onclick = (event) => {
      if (event.target === modal) closeModal(null);
    };
  });
}

export function uiConfirm({ title = 'Konfirmasi', message = '', confirmText = 'Lanjutkan', cancelText = 'Batal', danger = false } = {}) {
  return openModal({ title, message, confirmText, cancelText, danger }).then((value) => Boolean(value));
}

export function uiPrompt({ title, message = '', label = '', value = '', type = 'text', placeholder = '', min, max, step, inputmode, hint = '', confirmText = 'Simpan', validate } = {}) {
  return openModal({
    title,
    message,
    confirmText,
    fields: [{ name: 'value', label: label || title, type, value, placeholder, min, max, step, inputmode, hint, required: true, validate }],
  }).then((result) => (result && result.value !== undefined ? result.value : null));
}

export function uiForm(options) {
  return openModal(options);
}

export function toast(message, type = 'info', { duration = 3200 } = {}) {
  const stack = el('toast-stack');
  if (!stack || !message) return;
  const item = document.createElement('div');
  item.className = `toast toast-${type}`;
  item.setAttribute('role', type === 'error' ? 'alert' : 'status');
  item.textContent = String(message);
  stack.appendChild(item);
  const remove = () => {
    item.classList.add('toast-leaving');
    setTimeout(() => item.remove(), 220);
  };
  setTimeout(remove, duration);
  item.addEventListener('click', remove);
}

export function decorateTables(root = document) {
  root.querySelectorAll('table').forEach((table) => {
    const heads = [...table.querySelectorAll('thead th')].map((th) => th.textContent.trim());
    if (!heads.length) return;
    table.querySelectorAll('tbody tr').forEach((row) => {
      [...row.children].forEach((cell, index) => {
        if (cell.tagName !== 'TD') return;
        if (!cell.dataset.label && heads[index]) cell.dataset.label = heads[index];
      });
    });
  });
}

document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape') return;
  const modal = el(MODAL_ID);
  if (modal && !modal.hidden) {
    event.preventDefault();
    closeModal(null);
  }
});

window.addEventListener('pos-toast', (event) => {
  const detail = event.detail || {};
  toast(detail.message || '', detail.type || 'info');
});

let decorateTimer = null;
function scheduleDecorate() {
  clearTimeout(decorateTimer);
  decorateTimer = setTimeout(() => decorateTables(document), 30);
}

const shell = el('dashboard-shell');
if (shell && typeof MutationObserver !== 'undefined') {
  const observer = new MutationObserver(scheduleDecorate);
  observer.observe(shell, { childList: true, subtree: true });
}
scheduleDecorate();
