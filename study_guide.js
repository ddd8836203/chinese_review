/* =========================================================
   國小六年級國語期末重點自修卡 控制器 (study_guide.js)
   - 支援 L7～L12＋B1 總表單選／全選／只印總表
   - 支援網頁互動遮罩背誦（點擊單顆揭曉／全部遮住／全部顯示）
   - 支援 4 列印模式：full 完整彩版 / quiz 挖空底線 / redmask 紅膜挖空 / duplex 雙面配對
   - 支援 ★ 私中／國一銜接欄開關、彩色／省墨黑白、一鍵跳轉本課測驗
   ========================================================= */
(function (global) {
  'use strict';

  const DEFAULT_IDS = ['sg-l7', 'sg-l8', 'sg-l9', 'sg-l10', 'sg-l11', 'sg-l12', 'sg-b1'];
  const PANEL_COLLAPSED_KEY = 'g6_chinese_sg_panel_collapsed';
  const SG_FONT_SCALE_KEY = 'g6_chinese_sg_font_scale';
  const SG_FONT_SCALES = [0.9, 1.0, 1.15, 1.3, 1.45, 1.65, 1.85];

  function loadInitialCollapsed() {
    try {
      const saved = localStorage.getItem(PANEL_COLLAPSED_KEY);
      if (saved === '1') return true;
      if (saved === '0') return false;
    } catch (_) {}
    return typeof window !== 'undefined' && window.innerWidth <= 1024;
  }

  function savePanelCollapsed(flag) {
    try {
      localStorage.setItem(PANEL_COLLAPSED_KEY, flag ? '1' : '0');
    } catch (_) {}
  }

  function closestFontScale(num) {
    let best = SG_FONT_SCALES[1];
    let diff = Math.abs(best - num);
    for (const s of SG_FONT_SCALES) {
      const d = Math.abs(s - num);
      if (d < diff) {
        best = s;
        diff = d;
      }
    }
    return best;
  }

  function loadInitialFontScale() {
    try {
      const saved = parseFloat(localStorage.getItem(SG_FONT_SCALE_KEY));
      if (Number.isFinite(saved) && saved >= 0.8 && saved <= 2.0) return closestFontScale(saved);
    } catch (_) {}
    try {
      if (typeof document !== 'undefined' && typeof getComputedStyle === 'function') {
        const rootVar = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--font-scale'));
        if (Number.isFinite(rootVar) && rootVar >= 0.8 && rootVar <= 2.0) return closestFontScale(rootVar);
      }
    } catch (_) {}
    return 1.0;
  }

  function saveFontScale(scale) {
    try {
      localStorage.setItem(SG_FONT_SCALE_KEY, String(scale));
    } catch (_) {}
  }

  const state = {
    selectedIds: [...DEFAULT_IDS],
    mode: 'full', // 'full' | 'quiz' | 'redmask' | 'duplex'
    showStars: true,
    colorMode: 'color', // 'color' | 'mono'
    maskMode: false,
    screenFlow: true, // 全裝置預設開啟螢幕舒適大字閱讀（列印仍為嚴格 A4）
    panelCollapsed: loadInitialCollapsed(),
    fontScale: loadInitialFontScale(),
    userName: 'Rex'
  };

  let mountedRootEl = null;

  let callbacks = {
    onBack: null,
    onStartQuiz: null
  };

  function getCards() {
    const data = global.CHINESE_STUDY_GUIDE_DATA;
    return data && Array.isArray(data.CARDS) ? data.CARDS : [];
  }

  function findCardIdByLesson(lessonId) {
    if (!lessonId) return null;
    const hit = getCards().find(c => c.lessonId === lessonId || c.id === lessonId);
    return hit ? hit.id : null;
  }

  function buildSingleSideHtml(card, side, opts) {
    const mode = opts.mode || 'full'; // 'full' | 'quiz' | 'redmask'
    const isRed = mode === 'redmask';
    const isQuiz = mode === 'quiz';
    const userName = opts.userName || state.userName || 'Rex';
    const sideObj = side === 'back' ? card.back : card.front;
    const sideNum = side === 'back' ? 2 : 1;
    const modeLabel = isRed ? '紅膜挖空版' : (isQuiz ? '挖空自測版' : '完整速查版');
    const modeCls = isRed ? 'is-redmask' : (isQuiz ? 'is-quiz' : '');

    // 紅膜模式完全去除紅橘色裝飾，emoji 火焰亦轉文字標記防色偏
    const cleanBodyHtml = isRed
      ? String(sideObj.html || '').replace(/🔥/g, '●').replace(/❌/g, '✕').replace(/✅/g, '○').replace(/🐉/g, '◆').replace(/🚦/g, '▲')
      : String(sideObj.html || '');

    const styleVars = `--sg-accent:${card.themeColor};--sg-tint:${card.themeTint};--sg-border:${card.themeBorder};`;

    return `
      <section class="sg-page" data-card-id="${card.id}" data-side="${side}" data-page-mode="${mode}" style="${styleVars}">
        <header class="sg-page-head">
          <div class="sg-head-left">
            <span class="sg-page-badge">${card.badge}</span>
            <div>
              <h2 class="sg-page-title">${card.title}</h2>
              <p class="sg-page-sub">${card.subtitle}</p>
            </div>
          </div>
          <div class="sg-head-right">
            <span class="sg-mode-tag ${modeCls}">${modeLabel}</span>
            <span class="sg-side-tag">${sideObj.label} · ${userName}</span>
          </div>
        </header>
        <div class="sg-body">
          ${cleanBodyHtml}
        </div>
        <footer class="sg-page-foot">
          <span>六上國語期末重點自修卡｜第 ${card.no} 張・${side === 'back' ? '背面' : '正面'}（${sideNum}/2）｜${card.meta || ''}</span>
          <span>${isRed ? '請蓋上紅色透明墊板進行遮蔽記憶練習' : (isQuiz ? '自評：⬜ 全熟 ⬜ 再看一次' : '★＝私中／國一銜接　✕/○＝成語誤用與正解')}</span>
        </footer>
      </section>
    `;
  }

  function buildCardToolbarHtml(card) {
    return `
      <div class="sg-card-toolbar no-print" data-sg-toolbar="${card.id}">
        <span class="sg-card-toolbar-label">🎧 ${card.badge} 語音導讀</span>
        <div class="sg-card-toolbar-btns">
          <button type="button" class="sg-mini-btn sg-tts-launch-btn" data-sg-tts-play="${card.id}" data-sg-tts-m="follow">📖 逐段跟讀</button>
          <button type="button" class="sg-mini-btn sg-tts-launch-btn is-podcast" data-sg-tts-play="${card.id}" data-sg-tts-m="podcast">🎙️ 老師講重點＆成語</button>
        </div>
      </div>
    `;
  }

  function buildPagesHtml(config) {
    const cfg = Object.assign({}, state, config || {});
    const cards = getCards();
    const selSet = new Set(Array.isArray(cfg.selectedIds) && cfg.selectedIds.length > 0 ? cfg.selectedIds : DEFAULT_IDS);
    const chosen = cards.filter(c => selSet.has(c.id));

    const sheets = [];
    chosen.forEach(card => {
      // 工具列置於 .sg-page 外部上方（no-print），絕不佔用 A4 297mm 高度
      sheets.push(buildCardToolbarHtml(card));
      if (cfg.mode === 'duplex') {
        // 正看背考挖空雙面：正面彩版 → 正面挖空 → 背面彩版 → 背面挖空
        sheets.push(buildSingleSideHtml(card, 'front', { mode: 'full', userName: cfg.userName }));
        sheets.push(buildSingleSideHtml(card, 'front', { mode: 'quiz', userName: cfg.userName }));
        sheets.push(buildSingleSideHtml(card, 'back', { mode: 'full', userName: cfg.userName }));
        sheets.push(buildSingleSideHtml(card, 'back', { mode: 'quiz', userName: cfg.userName }));
      } else {
        sheets.push(buildSingleSideHtml(card, 'front', { mode: cfg.mode, userName: cfg.userName }));
        sheets.push(buildSingleSideHtml(card, 'back', { mode: cfg.mode, userName: cfg.userName }));
      }
    });

    const classes = ['sg-pages-wrap'];
    if (cfg.mode === 'redmask') classes.push('sg-redmask');
    if (cfg.colorMode === 'mono' && cfg.mode !== 'redmask') classes.push('sg-mono');
    if (!cfg.showStars) classes.push('sg-hide-stars');
    if (cfg.maskMode && cfg.mode === 'full') classes.push('sg-mask-on');
    if (cfg.screenFlow) classes.push('sg-screen-flow');

    const scalePct = Math.round((cfg.fontScale || 1) * 100);
    return `<div class="${classes.join(' ')}" style="--sg-font-scale:${cfg.fontScale || 1};" data-sg-scale="${scalePct}">${sheets.join('')}</div>`;
  }

  function calcTotalSides() {
    const n = state.selectedIds.length;
    return state.mode === 'duplex' ? n * 4 : n * 2;
  }

  function getSingleQuizTargetLesson() {
    if (state.selectedIds.length !== 1) return null;
    const c = getCards().find(x => x.id === state.selectedIds[0]);
    if (!c || !c.lessonId || c.lessonId === 'EXAM_FINAL') return null;
    return c.lessonId;
  }

  function updateSummaryAndQuizBtn(rootEl) {
    const sumEl = rootEl.querySelector('#sg-summary-line');
    if (sumEl) {
      const sheets = calcTotalSides();
      sumEl.textContent = `已選 ${state.selectedIds.length} 張卡（列印共 ${sheets} 面 A4 / 約 ${Math.ceil(sheets / 2)} 張雙面紙）`;
    }
    const quizBtn = rootEl.querySelector('#sg-btn-start-quiz');
    if (quizBtn) {
      const lid = getSingleQuizTargetLesson();
      if (lid) {
        quizBtn.style.display = 'inline-flex';
        quizBtn.textContent = `🎯 寫 ${lid} 本課測驗`;
        quizBtn.dataset.lessonId = lid;
      } else {
        quizBtn.style.display = 'none';
      }
    }
  }

  function renderPreview(rootEl) {
    const stage = rootEl.querySelector('#sg-preview-stage');
    if (!stage) return;
    stage.innerHTML = buildPagesHtml(state);
    updateSummaryAndQuizBtn(rootEl);

    // 注入每個 [data-tts-block] 小節的精巧點讀鈕（no-print，絕不佔列印版面）
    stage.querySelectorAll('.sg-page').forEach(pageEl => {
      const cardId = pageEl.getAttribute('data-card-id');
      pageEl.querySelectorAll('[data-tts-block]').forEach(blkEl => {
        const blockId = blkEl.getAttribute('data-tts-block');
        const headEl = blkEl.querySelector('.sg-sec-head, .sg-star-head');
        if (!headEl || headEl.querySelector('.sg-tts-block-btn')) return;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'sg-tts-block-btn no-print';
        btn.setAttribute('data-sg-tts-block-btn', blockId);
        btn.title = '從這一段開始朗讀';
        btn.textContent = '🔊';
        btn.addEventListener('click', e => {
          e.stopPropagation();
          if (global.ChineseStudyGuideTTS) {
            global.ChineseStudyGuideTTS.playBlock(cardId, blockId);
          }
        });
        headEl.appendChild(btn);
      });
    });

    // 綁定每張卡片外置語音導讀條
    stage.querySelectorAll('[data-sg-tts-play]').forEach(btn => {
      btn.addEventListener('click', () => {
        const cid = btn.getAttribute('data-sg-tts-play');
        const m = btn.getAttribute('data-sg-tts-m') || 'follow';
        if (global.ChineseStudyGuideTTS) {
          global.ChineseStudyGuideTTS.playCard(cid, m, 0);
        }
      });
    });

    // 綁定網頁互動遮罩背誦：點擊單顆 .sg-kw 翻開 / 蓋回（stopPropagation 防誤觸點讀）
    stage.querySelectorAll('.sg-kw').forEach(el => {
      el.addEventListener('click', e => {
        if (!state.maskMode || state.mode !== 'full') return;
        e.stopPropagation();
        el.classList.toggle('is-revealed');
      });
    });

    if (global.ChineseStudyGuideTTS && typeof global.ChineseStudyGuideTTS.syncActiveHighlight === 'function') {
      global.ChineseStudyGuideTTS.syncActiveHighlight();
    }
  }

  function mount(container, opts) {
    if (!container) return;
    mountedRootEl = container;
    const options = opts || {};
    if (options.userName) state.userName = options.userName;
    callbacks.onBack = typeof options.onBack === 'function' ? options.onBack : null;
    callbacks.onStartQuiz = typeof options.onStartQuiz === 'function' ? options.onStartQuiz : null;

    if (options.targetLessonId) {
      const cid = findCardIdByLesson(options.targetLessonId);
      if (cid) state.selectedIds = [cid];
    }

    const cards = getCards();
    const isAllSelected = state.selectedIds.length === cards.length;
    const quickPillsHtml = [
      `<button type="button" class="sg-quick-pill ${isAllSelected ? 'on' : ''}" data-sg-quick-id="ALL">全部</button>`,
      ...cards.map(c => {
        const isSingle = state.selectedIds.length === 1 && state.selectedIds[0] === c.id;
        return `<button type="button" class="sg-quick-pill ${isSingle ? 'on' : ''}" data-sg-quick-id="${c.id}">${c.badge}</button>`;
      })
    ].join('');

    const checklistHtml = cards.map(c => {
      const checked = state.selectedIds.includes(c.id) ? 'checked' : '';
      return `
        <label class="sg-page-chk">
          <input type="checkbox" value="${c.id}" ${checked} data-sg-chk>
          <span class="sg-dot" style="background:${c.themeColor};"></span>
          <span>${c.badge} ${c.title.replace(/^第[一二三四五六七八九十]+課\s*/, '').replace(/^B1\s*/, '')}</span>
        </label>
      `;
    }).join('');

    container.innerHTML = `
      <div class="sg-layout ${state.panelCollapsed ? 'is-panel-collapsed' : ''}" id="sg-layout">
        <aside class="sg-panel no-print">
          <div class="sg-panel-head">
            <h3>📚 期末重點自修卡</h3>
            <button type="button" class="sg-mini-btn sg-collapse-btn" id="sg-panel-collapse" title="收合左側欄，釋放更多閱讀空間">◀ 收合</button>
          </div>

          <div class="sg-field">
            <div class="sg-field-head">
              <span class="sg-field-label">1. 選擇課次／總表（共 ${cards.length} 張）</span>
              <div class="sg-mini-actions">
                <button type="button" class="sg-mini-btn" id="sg-pick-all">全選</button>
                <button type="button" class="sg-mini-btn" id="sg-pick-bonus">只印總表</button>
              </div>
            </div>
            <div class="sg-checklist">${checklistHtml}</div>
          </div>

          <div class="sg-field">
            <span class="sg-field-label">2. 輸出／列印模式：</span>
            <div class="sg-seg-grid">
              <button type="button" class="sg-seg-btn ${state.mode === 'full' ? 'on' : ''}" data-sg-mode="full">📖 完整彩版</button>
              <button type="button" class="sg-seg-btn ${state.mode === 'quiz' ? 'on' : ''}" data-sg-mode="quiz">✍️ 挖空底線版</button>
              <button type="button" class="sg-seg-btn is-redmask ${state.mode === 'redmask' ? 'on' : ''}" data-sg-mode="redmask">🔴 紅膜挖空版</button>
              <button type="button" class="sg-seg-btn ${state.mode === 'duplex' ? 'on' : ''}" data-sg-mode="duplex">🔄 雙面配對印</button>
            </div>
            <div class="sg-redmask-tip" id="sg-redmask-tip" style="display:${state.mode === 'redmask' ? 'block' : 'none'};">
              🔴 紅膜光學模式已啟用：僅關鍵答案維持 <b>#f2502c</b> 橘紅字，其餘結構一律轉為深藍／墨綠。蓋上文具店紅色透明墊板後，只有答案隱形！
            </div>
          </div>

          <div class="sg-field">
            <span class="sg-field-label">3. 顯示與互動背誦：</span>
            <label class="sg-toggle-row">
              <input type="checkbox" id="sg-toggle-stars" ${state.showStars ? 'checked' : ''}>
              <span>顯示 ★ 私中／國一銜接欄</span>
            </label>
            <label class="sg-toggle-row">
              <input type="checkbox" id="sg-toggle-mono" ${state.colorMode === 'mono' ? 'checked' : ''}>
              <span>省墨黑白列印（紅膜模式停用）</span>
            </label>
            <label class="sg-toggle-row">
              <input type="checkbox" id="sg-toggle-mask" ${state.maskMode ? 'checked' : ''}>
              <span>🫣 網頁遮罩背誦（點擊關鍵字揭曉）</span>
            </label>
            <div class="sg-panel-font-row">
              <span style="font-size:12.5px;font-weight:700;color:#1e293b;">🔠 閱讀字體大小</span>
              <div class="sg-font-ctrl" aria-label="重點卡字體大小">
                <button type="button" class="sg-font-btn" data-sg-font-step="-1" title="縮小字體">A-</button>
                <button type="button" class="sg-font-btn sg-font-val" data-sg-font-reset title="重設回 100%">${Math.round(state.fontScale * 100)}%</button>
                <button type="button" class="sg-font-btn" data-sg-font-step="1" title="放大字體">A+</button>
              </div>
            </div>
            <label class="sg-toggle-row">
              <input type="checkbox" id="sg-toggle-flow" ${state.screenFlow ? 'checked' : ''}>
              <span>📱 適合螢幕大字閱讀（取消可看 A4 分頁）</span>
            </label>
            <div class="sg-mask-bar" id="sg-mask-bar" style="display:${state.maskMode && state.mode === 'full' ? 'flex' : 'none'};">
              <button type="button" class="sg-mini-btn" id="sg-mask-hide-all">全部遮住</button>
              <button type="button" class="sg-mini-btn" id="sg-mask-show-all">全部顯示</button>
            </div>
          </div>

          <div class="sg-summary-line" id="sg-summary-line"></div>

          <div class="sg-field sg-panel-tts-field">
            <span class="sg-field-label">🎧 語音導讀（目前首張卡）：</span>
            <div class="sg-seg-grid">
              <button type="button" class="sg-seg-btn" id="sg-panel-tts-follow">📖 逐段跟讀</button>
              <button type="button" class="sg-seg-btn" id="sg-panel-tts-podcast">🎙️ 老師講成語</button>
            </div>
          </div>

          <div class="sg-actions">
            <button type="button" class="btn btn-primary" id="sg-btn-print">🖨️ 列印重點自修卡</button>
            <button type="button" class="btn btn-ghost" id="sg-btn-start-quiz" style="display:none;">🎯 寫本課測驗</button>
            <button type="button" class="btn btn-ghost" id="sg-btn-back">← 回首頁</button>
          </div>
        </aside>

        <div class="sg-stage-col">
          <div class="sg-collapsed-bar no-print" id="sg-collapsed-bar">
            <button type="button" class="sg-expand-btn" id="sg-panel-expand">☰ 展開課次與列印設定</button>
            <div class="sg-quick-pills" aria-label="快速切換課次">${quickPillsHtml}</div>
            <div class="sg-collapsed-actions">
              <div class="sg-font-ctrl" aria-label="快速調整重點卡字體大小">
                <button type="button" class="sg-font-btn" data-sg-font-step="-1" title="縮小字體">A-</button>
                <button type="button" class="sg-font-btn sg-font-val" data-sg-font-reset title="重設回 100%">${Math.round(state.fontScale * 100)}%</button>
                <button type="button" class="sg-font-btn" data-sg-font-step="1" title="放大字體">A+</button>
              </div>
              <button type="button" class="sg-mini-btn sg-quick-mask-btn ${state.maskMode && state.mode === 'full' ? 'on' : ''}" id="sg-quick-mask">🫣 遮罩</button>
              <button type="button" class="sg-mini-btn sg-quick-print-btn" id="sg-quick-print">🖨️ 列印</button>
            </div>
          </div>
          <div class="sg-preview-stage" id="sg-preview-stage"></div>
        </div>
      </div>
    `;

    // 同步左側勾選與收合後快捷膠囊
    const syncQuickBar = () => {
      const allOn = state.selectedIds.length === cards.length;
      container.querySelectorAll('[data-sg-quick-id]').forEach(btn => {
        const qid = btn.getAttribute('data-sg-quick-id');
        if (qid === 'ALL') btn.classList.toggle('on', allOn);
        else btn.classList.toggle('on', state.selectedIds.length === 1 && state.selectedIds[0] === qid);
      });
      const qMaskBtn = container.querySelector('#sg-quick-mask');
      if (qMaskBtn) qMaskBtn.classList.toggle('on', !!(state.maskMode && state.mode === 'full'));
    };

    const setPanelCollapsed = flag => {
      state.panelCollapsed = !!flag;
      savePanelCollapsed(state.panelCollapsed);
      const layoutEl = container.querySelector('#sg-layout');
      if (layoutEl) layoutEl.classList.toggle('is-panel-collapsed', state.panelCollapsed);
    };

    const collapseBtn = container.querySelector('#sg-panel-collapse');
    if (collapseBtn) collapseBtn.onclick = () => setPanelCollapsed(true);
    const expandBtn = container.querySelector('#sg-panel-expand');
    if (expandBtn) expandBtn.onclick = () => setPanelCollapsed(false);

    // 綁定勾選
    const syncChecks = () => {
      container.querySelectorAll('[data-sg-chk]').forEach(chk => {
        chk.checked = state.selectedIds.includes(chk.value);
      });
      syncQuickBar();
    };

    container.querySelectorAll('[data-sg-quick-id]').forEach(btn => {
      btn.addEventListener('click', () => {
        const qid = btn.getAttribute('data-sg-quick-id');
        if (qid === 'ALL') state.selectedIds = [...DEFAULT_IDS];
        else state.selectedIds = [qid];
        syncChecks();
        renderPreview(container);
      });
    });

    const quickMaskBtn = container.querySelector('#sg-quick-mask');
    if (quickMaskBtn) {
      quickMaskBtn.onclick = () => {
        const maskChk = container.querySelector('#sg-toggle-mask');
        state.maskMode = !state.maskMode;
        if (maskChk) maskChk.checked = state.maskMode;
        if (state.maskMode && state.mode !== 'full') {
          state.mode = 'full';
          container.querySelectorAll('[data-sg-mode]').forEach(b => {
            b.classList.toggle('on', b.getAttribute('data-sg-mode') === 'full');
          });
          const tip = container.querySelector('#sg-redmask-tip');
          if (tip) tip.style.display = 'none';
        }
        const bar = container.querySelector('#sg-mask-bar');
        if (bar) bar.style.display = (state.maskMode && state.mode === 'full') ? 'flex' : 'none';
        syncQuickBar();
        renderPreview(container);
      };
    }

    const quickPrintBtn = container.querySelector('#sg-quick-print');
    if (quickPrintBtn) quickPrintBtn.onclick = () => window.print();

    const syncFontUI = () => {
      const pct = Math.round(state.fontScale * 100) + '%';
      const idx = SG_FONT_SCALES.indexOf(closestFontScale(state.fontScale));
      container.querySelectorAll('[data-sg-font-reset]').forEach(el => { el.textContent = pct; });
      container.querySelectorAll('[data-sg-font-step="-1"]').forEach(el => { el.disabled = idx <= 0; });
      container.querySelectorAll('[data-sg-font-step="1"]').forEach(el => { el.disabled = idx >= SG_FONT_SCALES.length - 1; });
      const wrap = container.querySelector('.sg-pages-wrap');
      if (wrap) {
        wrap.style.setProperty('--sg-font-scale', String(state.fontScale));
        wrap.dataset.sgScale = String(Math.round(state.fontScale * 100));
        wrap.classList.toggle('sg-screen-flow', !!state.screenFlow);
      }
      const flowChk = container.querySelector('#sg-toggle-flow');
      if (flowChk) flowChk.checked = !!state.screenFlow;
    };

    container.querySelectorAll('[data-sg-font-step]').forEach(btn => {
      btn.addEventListener('click', () => {
        const delta = parseInt(btn.getAttribute('data-sg-font-step'), 10) || 0;
        const curIdx = SG_FONT_SCALES.indexOf(closestFontScale(state.fontScale));
        const nextIdx = Math.max(0, Math.min(SG_FONT_SCALES.length - 1, curIdx + delta));
        state.fontScale = SG_FONT_SCALES[nextIdx];
        saveFontScale(state.fontScale);
        // 調整字體時自動開啟螢幕舒適大字閱讀，確保變化立刻可見
        state.screenFlow = true;
        syncFontUI();
      });
    });

    container.querySelectorAll('[data-sg-font-reset]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.fontScale = 1.0;
        saveFontScale(1.0);
        state.screenFlow = true;
        syncFontUI();
      });
    });

    syncFontUI();

    container.querySelectorAll('[data-sg-chk]').forEach(chk => {
      chk.addEventListener('change', () => {
        const id = chk.value;
        if (chk.checked) {
          if (!state.selectedIds.includes(id)) state.selectedIds.push(id);
        } else {
          state.selectedIds = state.selectedIds.filter(x => x !== id);
        }
        if (state.selectedIds.length === 0) {
          state.selectedIds = [id];
          chk.checked = true;
        }
        syncQuickBar();
        renderPreview(container);
      });
    });

    container.querySelector('#sg-pick-all').onclick = () => {
      state.selectedIds = [...DEFAULT_IDS];
      syncChecks();
      renderPreview(container);
    };

    container.querySelector('#sg-pick-bonus').onclick = () => {
      state.selectedIds = ['sg-b1'];
      syncChecks();
      renderPreview(container);
    };

    // 模式切換
    container.querySelectorAll('[data-sg-mode]').forEach(btn => {
      btn.onclick = () => {
        state.mode = btn.getAttribute('data-sg-mode') || 'full';
        container.querySelectorAll('[data-sg-mode]').forEach(b => b.classList.remove('on'));
        btn.classList.add('on');
        const tip = container.querySelector('#sg-redmask-tip');
        if (tip) tip.style.display = state.mode === 'redmask' ? 'block' : 'none';
        const bar = container.querySelector('#sg-mask-bar');
        if (bar) bar.style.display = (state.maskMode && state.mode === 'full') ? 'flex' : 'none';
        syncQuickBar();
        renderPreview(container);
      };
    });

    // 開關
    container.querySelector('#sg-toggle-stars').onchange = e => {
      state.showStars = !!e.target.checked;
      renderPreview(container);
    };

    container.querySelector('#sg-toggle-mono').onchange = e => {
      state.colorMode = e.target.checked ? 'mono' : 'color';
      renderPreview(container);
    };

    container.querySelector('#sg-toggle-mask').onchange = e => {
      state.maskMode = !!e.target.checked;
      if (state.maskMode && state.mode !== 'full') {
        state.mode = 'full';
        container.querySelectorAll('[data-sg-mode]').forEach(b => {
          b.classList.toggle('on', b.getAttribute('data-sg-mode') === 'full');
        });
        const tip = container.querySelector('#sg-redmask-tip');
        if (tip) tip.style.display = 'none';
      }
      const bar = container.querySelector('#sg-mask-bar');
      if (bar) bar.style.display = (state.maskMode && state.mode === 'full') ? 'flex' : 'none';
      syncQuickBar();
      renderPreview(container);
    };

    container.querySelector('#sg-toggle-flow').onchange = e => {
      state.screenFlow = !!e.target.checked;
      renderPreview(container);
    };

    container.querySelector('#sg-mask-hide-all').onclick = () => {
      container.querySelectorAll('#sg-preview-stage .sg-kw').forEach(el => el.classList.remove('is-revealed'));
    };

    container.querySelector('#sg-mask-show-all').onclick = () => {
      container.querySelectorAll('#sg-preview-stage .sg-kw').forEach(el => el.classList.add('is-revealed'));
    };

    container.querySelector('#sg-btn-print').onclick = () => {
      window.print();
    };

    const panelFollow = container.querySelector('#sg-panel-tts-follow');
    if (panelFollow) {
      panelFollow.onclick = () => {
        const cid = state.selectedIds[0] || DEFAULT_IDS[0];
        if (global.ChineseStudyGuideTTS) global.ChineseStudyGuideTTS.playCard(cid, 'follow', 0);
      };
    }
    const panelPod = container.querySelector('#sg-panel-tts-podcast');
    if (panelPod) {
      panelPod.onclick = () => {
        const cid = state.selectedIds[0] || DEFAULT_IDS[0];
        if (global.ChineseStudyGuideTTS) global.ChineseStudyGuideTTS.playCard(cid, 'podcast', 0);
      };
    }

    container.querySelector('#sg-btn-start-quiz').onclick = () => {
      if (global.ChineseStudyGuideTTS) global.ChineseStudyGuideTTS.stop();
      const lid = getSingleQuizTargetLesson();
      if (lid && callbacks.onStartQuiz) {
        callbacks.onStartQuiz(lid);
      }
    };

    container.querySelector('#sg-btn-back').onclick = () => {
      if (global.ChineseStudyGuideTTS) global.ChineseStudyGuideTTS.stop();
      if (callbacks.onBack) callbacks.onBack();
    };

    renderPreview(container);
  }

  function openCard(lessonId) {
    const cid = findCardIdByLesson(lessonId);
    if (cid) state.selectedIds = [cid];
  }

  function syncExternalFontScale(scale) {
    const num = Number(scale);
    if (!Number.isFinite(num) || num <= 0) return;
    state.fontScale = closestFontScale(num);
    saveFontScale(state.fontScale);
    if (!mountedRootEl || !document.body.contains(mountedRootEl)) return;
    // Topbar 切換字級時同步切回螢幕大字閱讀，避免鎖在 A4 固定尺寸無反應
    state.screenFlow = true;
    const pct = Math.round(state.fontScale * 100) + '%';
    const idx = SG_FONT_SCALES.indexOf(state.fontScale);
    mountedRootEl.querySelectorAll('[data-sg-font-reset]').forEach(el => { el.textContent = pct; });
    mountedRootEl.querySelectorAll('[data-sg-font-step="-1"]').forEach(el => { el.disabled = idx <= 0; });
    mountedRootEl.querySelectorAll('[data-sg-font-step="1"]').forEach(el => { el.disabled = idx >= SG_FONT_SCALES.length - 1; });
    const wrap = mountedRootEl.querySelector('.sg-pages-wrap');
    if (wrap) {
      wrap.style.setProperty('--sg-font-scale', String(state.fontScale));
      wrap.dataset.sgScale = String(Math.round(state.fontScale * 100));
      wrap.classList.add('sg-screen-flow');
    }
    const flowChk = mountedRootEl.querySelector('#sg-toggle-flow');
    if (flowChk) flowChk.checked = true;
  }

  function getState() {
    return Object.assign({}, state, { selectedIds: [...state.selectedIds] });
  }

  global.ChineseStudyGuide = {
    mount,
    buildPagesHtml,
    openCard,
    syncExternalFontScale,
    getState
  };
})(typeof window !== 'undefined' ? window : globalThis);
