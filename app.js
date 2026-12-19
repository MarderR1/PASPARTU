(() => {
  'use strict';

  const PADDING = 1000;
  const FRAME = 6;
  const MAX_CANVAS_PIXELS = 120_000_000;
  const ACCEPTED_EXTENSIONS = new Set([
    'jpg', 'jpeg', 'png', 'webp', 'avif', 'bmp', 'gif', 'heic', 'heif'
  ]);
  const CANVAS_MIME_BY_EXTENSION = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    avif: 'image/avif'
  };
  const EXTENSION_BY_MIME = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif'
  };
  const JPEG_QUALITY = 0.95;

  const elements = {
    input: document.getElementById('file-input'),
    dropzone: document.getElementById('dropzone'),
    chooseButton: document.getElementById('choose-button'),
    addMoreButton: document.getElementById('add-more-button'),
    fileStatus: document.getElementById('file-status'),
    workspace: document.getElementById('workspace'),
    fileCount: document.getElementById('file-count'),
    fileList: document.getElementById('file-list'),
    previewDialog: document.getElementById('preview-dialog'),
    previewImage: document.getElementById('preview-image'),
    previewName: document.getElementById('preview-name'),
    previewClose: document.getElementById('preview-close'),
    processButton: document.getElementById('process-button'),
    downloadResultsButton: document.getElementById('download-results-button'),
    processingPanel: document.getElementById('processing-panel'),
    progressLabel: document.getElementById('progress-label'),
    progressCount: document.getElementById('progress-count'),
    progressBar: document.getElementById('progress-bar'),
    progressFill: document.getElementById('progress-fill'),
    progressDetail: document.getElementById('progress-detail')
  };

  if (Object.values(elements).some(element => !element)) return;

  const files = [];
  let nextId = 1;
  let isProcessing = false;
  let isZipping = false;

  const defaultStatus = 'JPG, PNG, WEBP И ДРУГИЕ ФОРМАТЫ';
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent)
    || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function getExtension(name) {
    const dot = name.lastIndexOf('.');
    return dot >= 0 ? name.slice(dot + 1).toLowerCase() : '';
  }

  function isSupportedFile(file) {
    return file.type.startsWith('image/') || ACCEPTED_EXTENSIONS.has(getExtension(file.name));
  }

  function formatBytes(bytes) {
    if (!Number.isFinite(bytes) || bytes < 0) return '';
    if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
    return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} МБ`;
  }

  function safeBaseName(name) {
    return name.replace(/\.[^.]+$/, '')
      .replace(/[\\/:*?"<>|]/g, '_')
      .replace(/[\s.]+$/g, '') || 'photo';
  }

  function getOutputFormat(file) {
    const extension = getExtension(file.name);
    const mimeType = CANVAS_MIME_BY_EXTENSION[extension] || 'image/jpeg';
    return {
      mimeType,
      extension: CANVAS_MIME_BY_EXTENSION[extension] ? extension : 'jpg'
    };
  }

  function pluralPhotos(count) {
    const mod10 = count % 10;
    const mod100 = count % 100;
    if (mod10 === 1 && mod100 !== 11) return 'ФОТОГРАФИЯ';
    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'ФОТОГРАФИИ';
    return 'ФОТОГРАФИЙ';
  }

  function singleDownloadLabel() {
    return isIOS ? 'СОХРАНИТЬ В ФОТО' : 'СКАЧАТЬ ФОТОГРАФИЮ';
  }

  function setFileStatus() {
    const count = files.length;
    if (!count) {
      elements.fileStatus.textContent = defaultStatus;
      return;
    }
    elements.fileStatus.textContent = `ДОБАВЛЕНО ${count} ${pluralPhotos(count)} · ГОТОВО К ОБРАБОТКЕ`;
  }

  function releaseUrl(url) {
    if (url) URL.revokeObjectURL(url);
  }

  function createFileRecord(file) {
    return {
      id: nextId++,
      file,
      sourceUrl: URL.createObjectURL(file),
      outputUrl: null,
      outputBlob: null,
      outputName: null,
      width: null,
      height: null,
      outputSide: null,
      status: 'waiting',
      error: ''
    };
  }

  function addFiles(fileList) {
    if (isProcessing || isZipping) return;
    const wasEmpty = files.length === 0;
    const incoming = Array.from(fileList || []);
    const accepted = incoming.filter(isSupportedFile);
    const rejected = incoming.length - accepted.length;

    accepted.forEach(file => files.push(createFileRecord(file)));
    renderFileList();
    setFileStatus();

    if (rejected > 0 && accepted.length === 0) {
      elements.fileStatus.textContent = 'НЕ НАЙДЕНЫ ПОДДЕРЖИВАЕМЫЕ ФАЙЛЫ ИЗОБРАЖЕНИЙ';
    } else if (rejected > 0) {
      elements.fileStatus.textContent += ` · ПРОПУЩЕНО ФАЙЛОВ: ${rejected}`;
    }

    elements.input.value = '';

    if (wasEmpty && accepted.length) revealWorkspace();
  }

  function revealWorkspace() {
    window.requestAnimationFrame(() => {
      const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      elements.workspace.scrollIntoView({
        behavior: reducedMotion ? 'auto' : 'smooth',
        block: 'start'
      });
    });
  }

  function createElement(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function makeButton(className, text, action, ariaLabel) {
    const button = createElement('button', className, text);
    button.type = 'button';
    if (ariaLabel) button.setAttribute('aria-label', ariaLabel);
    button.addEventListener('click', action);
    return button;
  }

  function renderFileList() {
    elements.fileList.replaceChildren();
    elements.workspace.hidden = files.length === 0;
    elements.fileCount.textContent = String(files.length);

    const isBusy = isProcessing || isZipping;

    files.forEach(record => {
      const row = createElement('article', `file-row${record.status === 'done' ? ' is-done' : ''}${record.status === 'error' ? ' has-error' : ''}`);
      row.dataset.fileId = String(record.id);

      const preview = createElement('div', 'file-preview');
      const thumbnail = document.createElement('img');
      thumbnail.src = record.outputUrl || record.sourceUrl;
      thumbnail.alt = '';
      thumbnail.loading = 'lazy';
      preview.append(thumbnail);

      const info = createElement('div', 'file-information');
      const name = createElement('p', 'file-name', record.outputName || record.file.name);
      const metaText = record.width && record.height
        ? `${record.width} × ${record.height} PX · ${formatBytes(record.file.size)}`
        : formatBytes(record.file.size);
      const meta = createElement('p', 'file-meta', metaText);
      info.append(name, meta);

      const state = createElement('div', 'file-state');
      const stateText = {
        waiting: 'ОЖИДАЕТ',
        processing: 'ОБРАБОТКА',
        done: 'ГОТОВО',
        error: 'ОШИБКА'
      }[record.status];
      state.append(createElement('span', `status-label status-${record.status}`, stateText));
      if (record.status === 'error') {
        state.append(createElement('span', 'file-error', record.error));
      } else if (record.status === 'done') {
        state.append(createElement('span', 'file-meta', `${record.outputSide} × ${record.outputSide} PX`));
      }

      const actions = createElement('div', 'file-actions');
      if (record.status === 'done' && record.outputBlob) {
        actions.append(makeButton('small-action', 'ПРЕВЬЮ', () => openPreview(record)));
        actions.append(makeButton('small-action', isIOS ? 'В ФОТО' : 'СКАЧАТЬ', () => downloadRecord(record)));
      }
      if (!isBusy) {
        actions.append(makeButton('remove-action', '×', () => removeRecord(record.id), `Удалить ${record.file.name}`));
      }

      row.append(preview, info, state, actions);
      elements.fileList.append(row);
    });

    const hasWaiting = files.some(record => record.status === 'waiting' || record.status === 'error');
    const hasDone = files.some(record => record.status === 'done');
    elements.processButton.disabled = isBusy || files.length === 0 || !hasWaiting;
    elements.processButton.textContent = hasDone && hasWaiting ? 'ОБРАБОТАТЬ ОСТАЛЬНЫЕ' : 'СОЗДАТЬ ПАСПАРТУ';
    const ready = files.filter(record => record.status === 'done' && record.outputBlob);
    elements.downloadResultsButton.disabled = isBusy || !hasDone;
    elements.downloadResultsButton.textContent = ready.length === 1 ? singleDownloadLabel() : 'СКАЧАТЬ ВСЁ ZIP';
    elements.addMoreButton.disabled = isBusy;
    elements.chooseButton.disabled = isBusy;
  }

  function removeRecord(id) {
    if (isProcessing || isZipping) return;
    const index = files.findIndex(record => record.id === id);
    if (index < 0) return;
    const [record] = files.splice(index, 1);
    releaseUrl(record.sourceUrl);
    releaseUrl(record.outputUrl);
    renderFileList();
    setFileStatus();
  }

  function updateProgress(done, total, label, detail) {
    const percent = total ? Math.round((done / total) * 100) : 0;
    elements.progressLabel.textContent = label;
    elements.progressCount.textContent = `${done} / ${total}`;
    elements.progressFill.style.width = `${percent}%`;
    elements.progressBar.setAttribute('aria-valuenow', String(percent));
    elements.progressDetail.textContent = detail;
  }

  async function decodeImage(file) {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
        return {
          image: bitmap,
          width: bitmap.width,
          height: bitmap.height,
          cleanup: () => bitmap.close()
        };
      } catch (error) {
        // Fall through to HTMLImageElement for browsers with partial ImageBitmap support.
      }
    }

    const url = URL.createObjectURL(file);
    try {
      const image = await new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => {
          const extension = getExtension(file.name);
          if (extension === 'heic' || extension === 'heif') {
            reject(new Error('Этот браузер не поддерживает HEIC/HEIF. Пересохраните файл в JPEG или PNG.'));
          } else {
            reject(new Error('Браузер не смог открыть изображение. Возможно, формат не поддерживается.'));
          }
        };
        img.src = url;
      });
      return {
        image,
        width: image.naturalWidth,
        height: image.naturalHeight,
        cleanup: () => { image.src = ''; }
      };
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function canvasToBlob(canvas, mimeType, quality) {
    return new Promise((resolve, reject) => {
      canvas.toBlob(blob => {
        if (!blob) {
          reject(new Error('Не удалось создать файл. Возможно, изображение слишком большое для памяти устройства.'));
          return;
        }
        resolve(blob);
      }, mimeType, quality);
    });
  }

  async function createPaspartu(record) {
    let decoded;
    let canvas;
    try {
      decoded = await decodeImage(record.file);
      const { width, height } = decoded;
      if (!width || !height) throw new Error('У изображения некорректные размеры.');

      const longestSide = Math.max(width, height);
      const side = longestSide + (PADDING * 2) + (FRAME * 2);
      if (!Number.isSafeInteger(side) || side > 16384 || side * side > MAX_CANVAS_PIXELS) {
        throw new Error(`Итоговый холст ${side} × ${side} px слишком велик для безопасной обработки в браузере. Попробуйте уменьшить исходное изображение.`);
      }

      record.width = width;
      record.height = height;
      record.outputSide = side;
      renderFileList();

      canvas = document.createElement('canvas');
      canvas.width = side;
      canvas.height = side;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('Браузер не смог создать холст Canvas.');

      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, side, side);

      const x = Math.round((side - width) / 2);
      const y = Math.round((side - height) / 2);

      context.fillStyle = '#000000';
      context.fillRect(x - FRAME, y - FRAME, width + FRAME * 2, height + FRAME * 2);
      context.drawImage(decoded.image, x, y, width, height);

      const requestedFormat = getOutputFormat(record.file);
      const blob = await canvasToBlob(canvas, requestedFormat.mimeType, JPEG_QUALITY);
      const extension = EXTENSION_BY_MIME[blob.type] || requestedFormat.extension;
      const outputName = `${safeBaseName(record.file.name)}_paspartu.${extension}`;

      releaseUrl(record.outputUrl);
      record.outputBlob = blob;
      record.outputUrl = URL.createObjectURL(blob);
      record.outputName = outputName;
      record.status = 'done';
      record.error = '';
    } catch (error) {
      record.status = 'error';
      record.error = error && error.message ? error.message : 'Не удалось обработать этот файл.';
    } finally {
      if (decoded && decoded.cleanup) decoded.cleanup();
      if (canvas) {
        canvas.width = 1;
        canvas.height = 1;
      }
    }
  }

  async function processFiles() {
    if (isProcessing) return;
    const queue = files.filter(record => record.status === 'waiting' || record.status === 'error');
    if (!queue.length) return;

    isProcessing = true;
    elements.processingPanel.hidden = false;
    renderFileList();
    const total = queue.length;
    let completed = 0;
    updateProgress(0, total, 'ОБРАБОТКА', 'Фотографии обрабатываются по одной, прямо в браузере.');

    for (const record of queue) {
      record.status = 'processing';
      record.error = '';
      renderFileList();
      updateProgress(completed, total, 'ОБРАБОТКА', `Сейчас: ${record.file.name}`);
      await new Promise(resolve => requestAnimationFrame(() => resolve()));
      await createPaspartu(record);
      completed += 1;
      updateProgress(completed, total, 'ОБРАБОТКА', record.status === 'done' ? `Готово: ${record.file.name}` : `Ошибка: ${record.file.name}`);
      renderFileList();
    }

    isProcessing = false;
    const successes = queue.filter(record => record.status === 'done').length;
    const failures = total - successes;
    updateProgress(total, total, failures ? 'ЗАВЕРШЕНО С ОШИБКАМИ' : 'ОБРАБОТКА ЗАВЕРШЕНА', failures
      ? `Готово: ${successes}. Не удалось обработать: ${failures}. Подробности указаны напротив файлов.`
      : `Готово ${successes} ${pluralPhotos(successes).toLowerCase()}. Можно скачать результаты.`);
    renderFileList();
    setFileStatus();
  }

  function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.style.display = 'none';
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30000);
  }

  async function downloadRecord(record) {
    if (!record.outputBlob || !record.outputName) return;

    if (isIOS) {
      const shared = await shareRecordOnIOS(record);
      if (shared) return;
    }

    triggerDownload(record.outputBlob, record.outputName);
  }

  async function shareRecordOnIOS(record) {
    const file = new File([record.outputBlob], record.outputName, { type: record.outputBlob.type });
    const shareData = {
      files: [file],
      title: 'PASPARTU'
    };

    if (navigator.share && (!navigator.canShare || navigator.canShare(shareData))) {
      try {
        await navigator.share(shareData);
        return true;
      } catch (error) {
        if (error && error.name === 'AbortError') return true;
      }
    }

    window.open(record.outputUrl, '_blank', 'noopener');
    return true;
  }

  function openPreview(record) {
    if (!record.outputUrl) return;
    elements.previewImage.src = record.outputUrl;
    elements.previewName.textContent = record.outputName || record.file.name;
    if (typeof elements.previewDialog.showModal === 'function') {
      elements.previewDialog.showModal();
    } else {
      window.open(record.outputUrl, '_blank', 'noopener');
    }
  }

  async function downloadZip() {
    if (isZipping || isProcessing) return;
    const ready = files.filter(record => record.status === 'done' && record.outputBlob);
    if (!ready.length) return;
    if (!window.JSZip) {
      elements.progressDetail.textContent = 'Не удалось загрузить модуль ZIP. Обновите страницу и попробуйте ещё раз.';
      return;
    }

    isZipping = true;
    elements.downloadResultsButton.disabled = true;
    elements.downloadResultsButton.textContent = 'СОЗДАЁМ ZIP…';
    renderFileList();
    elements.processingPanel.hidden = false;
    updateProgress(0, ready.length, 'СОЗДАНИЕ АРХИВА', 'Собираем обработанные фотографии в один архив.');

    try {
      const zip = new window.JSZip();
      const usedNames = new Map();
      ready.forEach(record => {
        let name = record.outputName;
        const count = (usedNames.get(name) || 0) + 1;
        usedNames.set(name, count);
        if (count > 1) {
          const dot = name.lastIndexOf('.');
          name = `${name.slice(0, dot)}_${count}${name.slice(dot)}`;
        }
        // JPEG and PNG are already compressed; STORE avoids spending time recompressing them.
        zip.file(name, record.outputBlob, { compression: 'STORE' });
      });

      const blob = await zip.generateAsync({ type: 'blob' }, metadata => {
        const percent = Math.round(metadata.percent);
        elements.progressLabel.textContent = 'СОЗДАНИЕ АРХИВА';
        elements.progressCount.textContent = `${percent}%`;
        elements.progressFill.style.width = `${percent}%`;
        elements.progressBar.setAttribute('aria-valuenow', String(percent));
        elements.progressDetail.textContent = 'Архив собирается на вашем устройстве.';
      });
      triggerDownload(blob, 'PASPARTU_photos.zip');
      updateProgress(ready.length, ready.length, 'АРХИВ ГОТОВ', 'ZIP-архив сформирован и отправлен на скачивание.');
    } catch (error) {
      updateProgress(0, ready.length, 'ОШИБКА АРХИВА', 'Не удалось собрать ZIP. Попробуйте скачать фотографии по отдельности.');
    } finally {
      isZipping = false;
      renderFileList();
    }
  }

  function downloadResults() {
    const ready = files.filter(record => record.status === 'done' && record.outputBlob);
    if (ready.length === 1) {
      downloadRecord(ready[0]);
      return;
    }
    downloadZip();
  }

  function openPicker() {
    if (!isProcessing && !isZipping) elements.input.click();
  }

  elements.chooseButton.addEventListener('click', event => {
    event.stopPropagation();
    openPicker();
  });
  elements.addMoreButton.addEventListener('click', openPicker);
  elements.dropzone.addEventListener('click', event => {
    if (!event.target.closest('button')) openPicker();
  });
  elements.dropzone.addEventListener('keydown', event => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      openPicker();
    }
  });
  elements.input.addEventListener('change', () => addFiles(elements.input.files));

  ['dragenter', 'dragover'].forEach(type => {
    elements.dropzone.addEventListener(type, event => {
      event.preventDefault();
      if (!isProcessing && !isZipping) elements.dropzone.classList.add('is-dragging');
    });
  });
  ['dragleave', 'dragend'].forEach(type => {
    elements.dropzone.addEventListener(type, event => {
      event.preventDefault();
      if (!elements.dropzone.contains(event.relatedTarget)) elements.dropzone.classList.remove('is-dragging');
    });
  });
  elements.dropzone.addEventListener('drop', event => {
    event.preventDefault();
    elements.dropzone.classList.remove('is-dragging');
    if (!isProcessing && !isZipping) addFiles(event.dataTransfer.files);
  });

  elements.processButton.addEventListener('click', processFiles);
  elements.downloadResultsButton.addEventListener('click', downloadResults);
  elements.previewClose.addEventListener('click', () => elements.previewDialog.close());
  elements.previewDialog.addEventListener('click', event => {
    if (event.target === elements.previewDialog) elements.previewDialog.close();
  });

  window.addEventListener('beforeunload', () => {
    files.forEach(record => {
      releaseUrl(record.sourceUrl);
      releaseUrl(record.outputUrl);
    });
  });

  renderFileList();
})();
