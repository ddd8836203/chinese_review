/* =========================================================
   國語六上期末重點自修卡 — 雙引擎語音導讀播放器 (study_guide_tts.js)
   - 優先播放預錄 Edge-TTS 台灣雙聲 MP3 + 毫秒時間軸
   - 無音檔或異常時自動無縫降級為分段 Web Speech API
   - Web Audio API 零檔案合成音效：防雷鐘琴 / 3 秒倒數滴答 / 揭曉和弦
   - 整合 Media Session API（iPad 鎖屏／背景播放）
   - 嚴格遵守零毛玻璃、不干擾 .sg-kw 遮罩點擊、列印自動隱藏
   ========================================================= */
(function (global) {
  'use strict';

  const PREFS_KEY = 'g6_chinese_sg_tts_prefs_v1';
  const RATES = [0.85, 1.0, 1.2, 1.5];

  function loadPrefs() {
    try {
      const p = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
      return {
        rate: RATES.includes(Number(p.rate)) ? Number(p.rate) : 1.0,
        autoScroll: p.autoScroll !== false,
        sfxEnabled: p.sfxEnabled !== false
      };
    } catch (_) {
      return { rate: 1.0, autoScroll: true, sfxEnabled: true };
    }
  }

  function savePrefs(p) {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(p)); } catch (_) {}
  }

  function escHtml(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function formatTime(ms) {
    const totalSec = Math.max(0, Math.floor((ms || 0) / 1000));
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    return `${m}:${String(s).padStart(2, '0')}`;
  }

  // ---------- Web Audio API 零檔案合成音效 ----------
  const SoundFX = {
    ctx: null,
    unlock() {
      try {
        const AudioCtx = global.AudioContext || global.webkitAudioContext;
        if (!AudioCtx) return;
        if (!this.ctx) this.ctx = new AudioCtx();
        if (this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
      } catch (_) {}
    },
    _tone(freq, offset, dur, peak, type, endFreq) {
      if (!this.ctx) this.unlock();
      if (!this.ctx) return;
      try {
        const now = this.ctx.currentTime + offset;
        const osc = this.ctx.createOscillator();
        const gain = this.ctx.createGain();
        osc.type = type || 'sine';
        osc.frequency.setValueAtTime(freq, now);
        if (endFreq) osc.frequency.exponentialRampToValueAtTime(endFreq, now + dur);
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(peak, now + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
        osc.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + dur + 0.02);
      } catch (_) {}
    },
    playTrapDing() {
      this._tone(1046.5, 0.0, 0.16, 0.09, 'sine');
      this._tone(1318.5, 0.12, 0.22, 0.10, 'sine');
    },
    playQuizTick() {
      this._tone(820, 0.0, 0.055, 0.06, 'triangle', 580);
    },
    playQuizReveal() {
      this._tone(784.0, 0.0, 0.11, 0.08, 'sine');
      this._tone(987.8, 0.09, 0.11, 0.08, 'sine');
      this._tone(1174.7, 0.18, 0.22, 0.09, 'sine');
    }
  };

  // ---------- 播放器狀態 ----------
  const prefs = loadPrefs();
  const state = {
    cardId: null,
    mode: 'follow', // 'follow' | 'podcast'
    playing: false,
    engine: 'audio', // 'audio' | 'speech'
    activeCueIdx: -1,
    activeBlockId: null,
    lastTickSec: -1,
    lastTrapKey: '',
    lastRevealKey: '',
    speechIdx: 0,
    speechTimer: null
  };

  let audioEl = null;
  let dockEl = null;

  function getManifestCard(cardId) {
    const man = global.CHINESE_SG_AUDIO_MANIFEST;
    return man && man.cards ? man.cards[cardId] || null : null;
  }

  function getCardMeta(cardId) {
    const d = global.CHINESE_STUDY_GUIDE_DATA;
    return d && Array.isArray(d.CARDS) ? d.CARDS.find(c => c.id === cardId) || null : null;
  }

  function ensureAudio() {
    if (audioEl) return audioEl;
    audioEl = new Audio();
    audioEl.preload = 'metadata';
    audioEl.addEventListener('timeupdate', onAudioTick);
    audioEl.addEventListener('ended', onAudioEnded);
    audioEl.addEventListener('play', () => {
      state.playing = true;
      updateDockUI();
      syncMediaSession();
    });
    audioEl.addEventListener('pause', () => {
      if (state.engine === 'audio') {
        state.playing = false;
        updateDockUI();
        syncMediaSession();
      }
    });
    audioEl.addEventListener('error', () => {
      if (state.playing || state.cardId) {
        startSpeechFallback(state.activeCueIdx >= 0 ? state.activeCueIdx : 0);
      }
    });
    return audioEl;
  }

  function clearHighlights() {
    document.querySelectorAll('.sg-tts-active').forEach(el => el.classList.remove('sg-tts-active'));
  }

  function applyBlockHighlight(blockId) {
    if (!blockId) return;
    clearHighlights();
    const target = document.querySelector(`[data-tts-block="${blockId}"]`);
    if (!target) return;
    target.classList.add('sg-tts-active');
    if (prefs.autoScroll) {
      try {
        target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch (_) {}
    }
  }

  function syncActiveHighlight() {
    if (state.mode === 'follow' && state.activeBlockId) {
      applyBlockHighlight(state.activeBlockId);
    }
  }

  function syncMediaSession() {
    if (!('mediaSession' in navigator) || !state.cardId) return;
    try {
      const meta = getCardMeta(state.cardId);
      const modeText = state.mode === 'podcast' ? '老師講重點與成語故事' : '逐段跟讀';
      navigator.mediaSession.metadata = new MediaMetadata({
        title: meta ? `${meta.title}（${modeText}）` : state.cardId,
        artist: '六上國語重點自修卡',
        album: '南一六上期末 L7～L12＋總表'
      });
      navigator.mediaSession.setActionHandler('play', () => togglePlay());
      navigator.mediaSession.setActionHandler('pause', () => togglePlay());
      navigator.mediaSession.setActionHandler('previoustrack', () => stepCue(-1));
      navigator.mediaSession.setActionHandler('nexttrack', () => stepCue(1));
    } catch (_) {}
  }

  function ensureDock() {
    if (dockEl && document.body.contains(dockEl)) return dockEl;
    dockEl = document.createElement('div');
    dockEl.id = 'sg-tts-dock';
    dockEl.className = 'sg-tts-dock no-print';
    dockEl.innerHTML = `
      <div class="sg-tts-dock-top">
        <div class="sg-tts-dock-meta">
          <div class="sg-tts-dock-modes">
            <button type="button" class="sg-tts-mode-pill" data-sg-tts-mode="follow">📖 跟讀</button>
            <button type="button" class="sg-tts-mode-pill" data-sg-tts-mode="podcast">🎙️ 老師講成語</button>
          </div>
          <span class="sg-tts-dock-title" id="sg-tts-dock-title"></span>
        </div>
        <div class="sg-tts-dock-utils">
          <button type="button" class="sg-tts-icon-btn" id="sg-tts-rate-btn" title="切換語速">1.0x</button>
          <button type="button" class="sg-tts-icon-btn" id="sg-tts-scroll-btn" title="自動捲動跟隨">📌</button>
          <button type="button" class="sg-tts-icon-btn" id="sg-tts-sfx-btn" title="防雷與倒數音效">🔔</button>
          <button type="button" class="sg-tts-icon-btn" id="sg-tts-close-btn" title="關閉播放器">✕</button>
        </div>
      </div>
      <div class="sg-tts-caption-bar">
        <span class="sg-tts-speaker-badge" id="sg-tts-speaker-badge">老師</span>
        <span class="sg-tts-caption-text" id="sg-tts-caption-text">準備播放…</span>
      </div>
      <div class="sg-tts-countdown" id="sg-tts-countdown" style="display:none;">
        <div class="sg-tts-countdown-fill" id="sg-tts-countdown-fill"></div>
      </div>
      <div class="sg-tts-controls">
        <button type="button" class="sg-tts-ctrl-btn" id="sg-tts-prev-btn" title="上一段">⏮</button>
        <button type="button" class="sg-tts-ctrl-btn is-main" id="sg-tts-play-btn" title="播放／暫停">▶</button>
        <button type="button" class="sg-tts-ctrl-btn" id="sg-tts-next-btn" title="下一段">⏭</button>
        <div class="sg-tts-progress-wrap">
          <input type="range" id="sg-tts-seek" min="0" max="100" value="0" aria-label="播放進度">
          <span class="sg-tts-time" id="sg-tts-time">0:00 / 0:00</span>
        </div>
      </div>
    `;
    document.body.appendChild(dockEl);

    dockEl.querySelectorAll('[data-sg-tts-mode]').forEach(btn => {
      btn.onclick = () => {
        const nextMode = btn.getAttribute('data-sg-tts-mode');
        if (nextMode && state.cardId && nextMode !== state.mode) {
          playCard(state.cardId, nextMode, 0);
        }
      };
    });
    dockEl.querySelector('#sg-tts-play-btn').onclick = () => togglePlay();
    dockEl.querySelector('#sg-tts-prev-btn').onclick = () => stepCue(-1);
    dockEl.querySelector('#sg-tts-next-btn').onclick = () => stepCue(1);
    dockEl.querySelector('#sg-tts-rate-btn').onclick = () => {
      const idx = RATES.indexOf(prefs.rate);
      prefs.rate = RATES[(idx + 1) % RATES.length];
      savePrefs(prefs);
      if (audioEl) audioEl.playbackRate = prefs.rate;
      updateDockUI();
    };
    dockEl.querySelector('#sg-tts-scroll-btn').onclick = () => {
      prefs.autoScroll = !prefs.autoScroll;
      savePrefs(prefs);
      updateDockUI();
    };
    dockEl.querySelector('#sg-tts-sfx-btn').onclick = () => {
      prefs.sfxEnabled = !prefs.sfxEnabled;
      savePrefs(prefs);
      updateDockUI();
    };
    dockEl.querySelector('#sg-tts-close-btn').onclick = () => stop();
    dockEl.querySelector('#sg-tts-seek').addEventListener('input', e => {
      if (state.engine !== 'audio' || !audioEl || !isFinite(audioEl.duration) || audioEl.duration <= 0) return;
      const pct = Number(e.target.value) / 100;
      audioEl.currentTime = pct * audioEl.duration;
      onAudioTick();
    });

    return dockEl;
  }

  function chapterBadgeInfo(item, mode) {
    if (mode === 'follow') {
      return { badge: item && item.isTrap ? '⚠️ 防雷' : '📖 跟讀', cls: item && item.isTrap ? 'is-trap' : '' };
    }
    if (!item) return { badge: '老師', cls: '' };
    if (item.type === 'trap') return { badge: '⚠️ 防雷', cls: 'is-trap' };
    if (item.type === 'idiom_story') return { badge: '🐉 成語故事', cls: 'is-story' };
    if (item.type === 'quiz_q') return { badge: '❓ 快問', cls: 'is-quiz' };
    if (item.type === 'quiz_pause') return { badge: '⏳ 思考 3 秒', cls: 'is-pause' };
    if (item.type === 'quiz_a') return { badge: '💡 解答', cls: 'is-answer' };
    return { badge: item.voice === 'helper' ? '🐣 助教' : '👩‍🏫 老師', cls: item.voice === 'helper' ? 'is-helper' : '' };
  }

  function updateDockUI(curMs, totalMs, captionText, activeObj, pauseProgress) {
    if (!dockEl) return;
    const meta = getCardMeta(state.cardId);
    dockEl.classList.toggle('is-open', !!state.cardId);
    dockEl.querySelectorAll('[data-sg-tts-mode]').forEach(btn => {
      btn.classList.toggle('on', btn.getAttribute('data-sg-tts-mode') === state.mode);
    });
    const titleEl = dockEl.querySelector('#sg-tts-dock-title');
    if (titleEl) {
      titleEl.textContent = meta ? `${meta.badge} ${meta.title.replace(/^第[一二三四五六七八九十]+課\s*/, '')}` : '';
    }
    const playBtn = dockEl.querySelector('#sg-tts-play-btn');
    if (playBtn) playBtn.textContent = state.playing ? '⏸' : '▶';

    const rateBtn = dockEl.querySelector('#sg-tts-rate-btn');
    if (rateBtn) rateBtn.textContent = `${prefs.rate}x`;

    const scrollBtn = dockEl.querySelector('#sg-tts-scroll-btn');
    if (scrollBtn) scrollBtn.classList.toggle('off', !prefs.autoScroll);

    const sfxBtn = dockEl.querySelector('#sg-tts-sfx-btn');
    if (sfxBtn) {
      sfxBtn.textContent = prefs.sfxEnabled ? '🔔' : '🔕';
      sfxBtn.classList.toggle('off', !prefs.sfxEnabled);
    }

    const badgeEl = dockEl.querySelector('#sg-tts-speaker-badge');
    const capEl = dockEl.querySelector('#sg-tts-caption-text');
    if (activeObj !== undefined && badgeEl) {
      const info = chapterBadgeInfo(activeObj, state.mode);
      badgeEl.textContent = info.badge;
      badgeEl.className = `sg-tts-speaker-badge ${info.cls}`;
    }
    if (captionText !== undefined && capEl) {
      capEl.textContent = captionText;
    }

    const cdWrap = dockEl.querySelector('#sg-tts-countdown');
    const cdFill = dockEl.querySelector('#sg-tts-countdown-fill');
    if (cdWrap && cdFill) {
      if (typeof pauseProgress === 'number') {
        cdWrap.style.display = 'block';
        cdFill.style.width = `${Math.max(0, Math.min(100, (1 - pauseProgress) * 100))}%`;
      } else {
        cdWrap.style.display = 'none';
      }
    }

    if (typeof curMs === 'number' && typeof totalMs === 'number' && totalMs > 0) {
      const seek = dockEl.querySelector('#sg-tts-seek');
      const timeEl = dockEl.querySelector('#sg-tts-time');
      if (seek) seek.value = String(Math.round((curMs / totalMs) * 100));
      if (timeEl) timeEl.textContent = `${formatTime(curMs)} / ${formatTime(totalMs)}`;
    }
  }

  function getActiveList() {
    const manCard = getManifestCard(state.cardId);
    if (!manCard) return [];
    if (state.mode === 'podcast') return (manCard.podcast && manCard.podcast.chapters) || [];
    return (manCard.follow && manCard.follow.cues) || [];
  }

  function onAudioTick() {
    if (state.engine !== 'audio' || !audioEl) return;
    const ms = (audioEl.currentTime || 0) * 1000;
    const totalMs = (audioEl.duration && isFinite(audioEl.duration)) ? audioEl.duration * 1000 : 0;
    const list = getActiveList();
    if (!list.length) {
      updateDockUI(ms, totalMs);
      return;
    }

    let foundIdx = -1;
    for (let i = 0; i < list.length; i++) {
      if (ms >= list[i].startMs && ms <= list[i].endMs) {
        foundIdx = i;
        break;
      }
      if (ms > list[i].endMs) foundIdx = i;
    }

    const item = list[foundIdx];
    let pauseProg = null;
    if (item && foundIdx !== state.activeCueIdx) {
      state.activeCueIdx = foundIdx;
      state.lastTickSec = -1;
      const key = `${state.cardId}_${state.mode}_${foundIdx}`;
      if (state.mode === 'follow') {
        state.activeBlockId = item.blockId;
        applyBlockHighlight(item.blockId);
        if (item.isTrap && prefs.sfxEnabled && state.lastTrapKey !== key) {
          state.lastTrapKey = key;
          SoundFX.playTrapDing();
        }
      } else {
        clearHighlights();
        if (item.type === 'trap' && prefs.sfxEnabled && state.lastTrapKey !== key) {
          state.lastTrapKey = key;
          SoundFX.playTrapDing();
        }
        if (item.type === 'quiz_a' && prefs.sfxEnabled && state.lastRevealKey !== key) {
          state.lastRevealKey = key;
          SoundFX.playQuizReveal();
        }
      }
    }

    if (item && state.mode === 'podcast' && item.type === 'quiz_pause') {
      const span = Math.max(1, item.endMs - item.startMs);
      pauseProg = (ms - item.startMs) / span;
      const sec = Math.floor((ms - item.startMs) / 1000);
      if (sec !== state.lastTickSec && sec < 3 && prefs.sfxEnabled) {
        state.lastTickSec = sec;
        SoundFX.playQuizTick();
      }
    }

    const caption = item
      ? (state.mode === 'follow' ? item.title : (item.text || item.label))
      : '';
    updateDockUI(ms, totalMs, caption, item, pauseProg);
  }

  function onAudioEnded() {
    state.playing = false;
    clearHighlights();
    updateDockUI(0, audioEl && audioEl.duration ? audioEl.duration * 1000 : 1, '播放完成！可切換模式或點選下一張卡片。', null, null);
  }

  // ---------- Web Speech API 分段無縫降級 ----------
  function cancelSpeech() {
    if (state.speechTimer) {
      clearTimeout(state.speechTimer);
      state.speechTimer = null;
    }
    try { if (global.speechSynthesis) global.speechSynthesis.cancel(); } catch (_) {}
  }

  function startSpeechFallback(startIdx) {
    if (!global.speechSynthesis) return;
    cancelSpeech();
    const meta = getCardMeta(state.cardId);
    if (!meta || !Array.isArray(meta.ttsBlocks) || !meta.ttsBlocks.length) return;
    state.engine = 'speech';
    state.speechIdx = Math.max(0, startIdx || 0);
    state.playing = true;
    ensureDock();
    speakNextBlock();
  }

  function speakNextBlock() {
    if (!state.playing || state.engine !== 'speech') return;
    const meta = getCardMeta(state.cardId);
    if (!meta || state.speechIdx >= meta.ttsBlocks.length) {
      state.playing = false;
      clearHighlights();
      updateDockUI(0, 1, '瀏覽器備援朗讀完成！', null, null);
      return;
    }
    const blk = meta.ttsBlocks[state.speechIdx];
    state.activeCueIdx = state.speechIdx;
    state.activeBlockId = blk.id;
    applyBlockHighlight(blk.id);
    updateDockUI(state.speechIdx + 1, meta.ttsBlocks.length, `${blk.title}：${blk.text}`, { isTrap: false }, null);

    const utter = new SpeechSynthesisUtterance(blk.text);
    utter.lang = 'zh-TW';
    utter.rate = prefs.rate;
    utter.onend = () => {
      if (!state.playing || state.engine !== 'speech') return;
      state.speechIdx += 1;
      state.speechTimer = setTimeout(speakNextBlock, 120);
    };
    utter.onerror = () => {
      state.playing = false;
      updateDockUI();
    };
    try { global.speechSynthesis.speak(utter); } catch (_) {}
  }

  // ---------- 公開 API ----------
  function playCard(cardId, mode, seekMs) {
    SoundFX.unlock();
    cancelSpeech();
    state.cardId = cardId;
    state.mode = mode === 'podcast' ? 'podcast' : 'follow';
    state.activeCueIdx = -1;
    state.activeBlockId = null;
    state.lastTickSec = -1;
    state.lastTrapKey = '';
    state.lastRevealKey = '';

    ensureDock();
    const manCard = getManifestCard(cardId);
    const track = manCard ? manCard[state.mode] : null;
    if (!track || !track.src) {
      startSpeechFallback(0);
      return;
    }

    state.engine = 'audio';
    const el = ensureAudio();
    const targetSrc = track.src;
    const needLoad = !el.dataset.sgSrc || el.dataset.sgSrc !== targetSrc;
    const applySeekAndPlay = () => {
      el.playbackRate = prefs.rate;
      if (typeof seekMs === 'number' && seekMs >= 0) {
        try { el.currentTime = seekMs / 1000; } catch (_) {}
      } else {
        try { el.currentTime = 0; } catch (_) {}
      }
      el.play().then(() => {
        state.playing = true;
        onAudioTick();
      }).catch(() => {
        state.playing = false;
        updateDockUI(seekMs || 0, track.durationMs || 1, '請再點一次播放鍵啟動聲音。', null, null);
      });
    };

    if (needLoad) {
      el.dataset.sgSrc = targetSrc;
      el.src = targetSrc;
      el.load();
      el.onloadedmetadata = () => {
        el.onloadedmetadata = null;
        applySeekAndPlay();
      };
    } else {
      applySeekAndPlay();
    }
    updateDockUI(seekMs || 0, track.durationMs || 1, '載入語音中…', null, null);
    syncMediaSession();
  }

  function playBlock(cardId, blockId) {
    const manCard = getManifestCard(cardId);
    if (!manCard || !manCard.follow || !Array.isArray(manCard.follow.cues)) {
      playCard(cardId, 'follow', 0);
      return;
    }
    const cue = manCard.follow.cues.find(c => c.blockId === blockId);
    const seekMs = cue ? cue.startMs : 0;
    if (state.cardId === cardId && state.mode === 'follow' && state.engine === 'audio' && audioEl && audioEl.dataset.sgSrc) {
      SoundFX.unlock();
      audioEl.currentTime = seekMs / 1000;
      audioEl.playbackRate = prefs.rate;
      audioEl.play().catch(() => {});
      state.activeCueIdx = -1;
      onAudioTick();
    } else {
      playCard(cardId, 'follow', seekMs);
    }
  }

  function togglePlay() {
    if (!state.cardId) return;
    SoundFX.unlock();
    if (state.engine === 'speech') {
      if (state.playing) {
        state.playing = false;
        cancelSpeech();
      } else {
        startSpeechFallback(state.speechIdx);
      }
      updateDockUI();
      return;
    }
    const el = ensureAudio();
    if (el.paused) {
      el.playbackRate = prefs.rate;
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }

  function stepCue(delta) {
    if (!state.cardId) return;
    if (state.engine === 'speech') {
      const next = Math.max(0, state.speechIdx + delta);
      startSpeechFallback(next);
      return;
    }
    const list = getActiveList();
    if (!list.length || !audioEl) return;
    const nextIdx = Math.max(0, Math.min(list.length - 1, (state.activeCueIdx < 0 ? 0 : state.activeCueIdx) + delta));
    audioEl.currentTime = list[nextIdx].startMs / 1000;
    state.activeCueIdx = -1;
    onAudioTick();
  }

  function stop() {
    cancelSpeech();
    if (audioEl) {
      try { audioEl.pause(); } catch (_) {}
    }
    state.playing = false;
    state.cardId = null;
    state.activeCueIdx = -1;
    state.activeBlockId = null;
    clearHighlights();
    if (dockEl) dockEl.classList.remove('is-open');
  }

  function getState() {
    return Object.assign({}, state, { prefs: Object.assign({}, prefs) });
  }

  global.ChineseStudyGuideTTS = {
    playCard,
    playBlock,
    togglePlay,
    stepCue,
    stop,
    syncActiveHighlight,
    getState,
    SoundFX
  };
})(typeof window !== 'undefined' ? window : globalThis);
