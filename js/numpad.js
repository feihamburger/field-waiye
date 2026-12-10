// 自建数字键盘（电脑/平板统一）
(function () {
  'use strict';

  const pad = document.getElementById('numPad');
  if (!pad) return;

  const valEl = document.getElementById('npValue');
  const titleEl = document.getElementById('npTitle');

  let target = null;
  let dec = 4;
  let buf = '';

  // id, 小数位, 标题
  // 注意：门牌号可能是「4号之一」这类汉字，不能走数字键盘
  const INPUTS = [
    { id: 'thick', dec: 0, title: '墙厚 (cm)' },
    { id: 'infoLenInput', dec: 4, title: '长度 (m)' },
    { id: 'infoThick', dec: 0, title: '本段墙厚 (cm)' },
    { id: 'npFloors', dec: 0, title: '层数' },
    { id: 'zhFloors', dec: 0, title: '层数' },
    { id: 'nbrFloors', dec: 0, title: '邻墙层数' },
  ];

  function render() {
    valEl.textContent = buf || '0';
  }

  function open(input, d, title) {
    target = input;
    dec = d;
    buf = input.value == null ? '' : String(input.value);
    if (buf === '0' && d > 0) buf = '';
    titleEl.textContent = title || '输入';
    render();
    pad.classList.add('open');
  }

  function close() {
    pad.classList.remove('open');
    target = null;
  }

  function press(k) {
    if (k === 'cancel') { close(); return; }

    if (k === 'ok') {
      if (target) {
        target.value = buf;
        try {
          target.dispatchEvent(new Event('change', { bubbles: true }));
        } catch (e) {}
      }
      close();
      return;
    }

    if (k === 'clear') { buf = ''; render(); return; }
    if (k === 'back') { buf = buf.slice(0, -1); render(); return; }

    if (k === '.') {
      if (dec === 0) return;
      if (buf.indexOf('.') >= 0) return;
      buf = (buf || '0') + '.';
      render();
      return;
    }

    // 数字
    const dot = buf.indexOf('.');
    if (dot >= 0 && buf.length - dot - 1 >= dec) return; // 小数位已满
    if (buf === '0') buf = '';                            // 去掉前导 0
    buf += k;
    render();
  }

  pad.querySelectorAll('.np-k').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      press(btn.dataset.k);
    });
  });

  INPUTS.forEach(function (cfg) {
    const el = document.getElementById(cfg.id);
    if (!el) return;
    el.setAttribute('readonly', 'readonly');
    el.setAttribute('inputmode', 'none');
    el.addEventListener('click', function (e) {
      e.preventDefault();
      e.stopPropagation();
      open(el, cfg.dec, cfg.title);
    });
  });

  window.NUMPAD = { open: open, close: close };
})();
