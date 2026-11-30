// ============================================================
//  Китайский — Письменная часть КР: Диктант + Диалоги
// ============================================================

const TONE_MAP = {
  'a': ['a', 'ā', 'á', 'ǎ', 'à'],
  'e': ['e', 'ē', 'é', 'ě', 'è'],
  'i': ['i', 'ī', 'í', 'ǐ', 'ì'],
  'o': ['o', 'ō', 'ó', 'ǒ', 'ò'],
  'u': ['u', 'ū', 'ú', 'ǔ', 'ù'],
  'ü': ['ü', 'ǖ', 'ǘ', 'ǚ', 'ǜ'],
  'A': ['A', 'Ā', 'Á', 'Ǎ', 'À'],
  'E': ['E', 'Ē', 'É', 'Ě', 'È'],
  'I': ['I', 'Ī', 'Í', 'Ǐ', 'Ì'],
  'O': ['O', 'Ō', 'Ó', 'Ǒ', 'Ò'],
  'U': ['U', 'Ū', 'Ú', 'Ǔ', 'Ù'],
  'Ü': ['Ü', 'Ǖ', 'Ǘ', 'Ǚ', 'Ǜ']
};

const DIACRITIC_TO_BASE = {};
const DIACRITIC_TO_TONE = {};
Object.entries(TONE_MAP).forEach(([base, arr]) => {
  arr.forEach((ch, tone) => {
    DIACRITIC_TO_BASE[ch] = base;
    if (tone > 0) DIACRITIC_TO_TONE[ch] = tone;
  });
});

function stripTones(str) {
  return [...str].map(ch => DIACRITIC_TO_BASE[ch] || ch).join('');
}

function applyToneToText(rawSyllable, toneNum) {
  if (!toneNum || toneNum < 1 || toneNum > 4) return stripTones(rawSyllable);
  let s = stripTones(rawSyllable).replace(/v/g, 'ü').replace(/V/g, 'Ü');
  // Pinyin tone placement rule: a > o > e > last vowel (covers iu, ui, i, u, ü)
  const lower = s.toLowerCase();
  let targetIdx = -1;
  if (lower.includes('a')) targetIdx = lower.indexOf('a');
  else if (lower.includes('o')) targetIdx = lower.indexOf('o');
  else if (lower.includes('e')) targetIdx = lower.indexOf('e');
  else {
    for (let i = lower.length - 1; i >= 0; i--) {
      if ('iuü'.includes(lower[i])) {
        targetIdx = i;
        break;
      }
    }
  }
  if (targetIdx === -1) return s;
  const ch = s[targetIdx];
  const mapped = TONE_MAP[ch] ? TONE_MAP[ch][toneNum] : ch;
  return s.slice(0, targetIdx) + mapped + s.slice(targetIdx + 1);
}

// Converts e.g. "ni3 hao3" or "en3" or "qu4" as user types
function convertNumberedPinyin(text) {
  return text.replace(/([a-zA-ZüÜvV:]+)([1-4])/g, (match, syl, num) => {
    const cleaned = syl.replace(/u:/gi, 'ü').replace(/v/g, 'ü').replace(/V/g, 'Ü');
    return applyToneToText(cleaned, parseInt(num, 10));
  });
}

function normalizeForLooseCompare(str) {
  return stripTones(str)
    .toLowerCase()
    .replace(/ü/g, 'u')
    .replace(/[.,!?;:，。！？、\s]+/g, ' ')
    .trim();
}

function normalizeForStrictCompare(str) {
  return str
    .toLowerCase()
    .replace(/[.,!?;:，。！？、\s]+/g, ' ')
    .trim();
}

// ============================================================
//  AUDIO ENGINE (Exact MP3 Clips + SpeechSynthesis)
// ============================================================
const AudioEngine = {
  speed: 1.0,
  ctx: null,
  buffers: {},
  loadingBuffers: {},
  fallbackAudio: new Audio(),
  stopTimer: null,
  activeBtn: null,

  getCtx() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  },

  async preloadBuffer(variantId, url) {
    if (this.buffers[variantId]) return this.buffers[variantId];
    if (this.loadingBuffers[variantId]) return this.loadingBuffers[variantId];
    if (location.protocol === 'file:') return null; // Avoid CORS error on file://
    const ctx = this.getCtx();
    if (!ctx) return null;

    this.loadingBuffers[variantId] = fetch(url)
      .then(r => {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.arrayBuffer();
      })
      .then(arr => ctx.decodeAudioData(arr))
      .then(buf => {
        this.buffers[variantId] = buf;
        return buf;
      })
      .catch(() => null);

    return this.loadingBuffers[variantId];
  },

  stopClip() {
    if (this.stopTimer) {
      clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.currentSource) {
      try { this.currentSource.stop(); } catch (e) {}
      this.currentSource = null;
    }
    this.fallbackAudio.pause();
    if (this.activeBtn) {
      this.activeBtn.classList.remove('playing');
      this.activeBtn = null;
    }
  },

  pauseAllHtmlAudio(exceptEl = null) {
    document.querySelectorAll('audio').forEach(a => {
      if (a !== exceptEl && !a.paused) a.pause();
    });
  },

  async playClip(variantId, url, range, btnEl = null) {
    this.stopClip();
    this.pauseAllHtmlAudio();

    if (btnEl) {
      this.activeBtn = btnEl;
      btnEl.classList.add('playing');
    }

    const [start, end] = range;
    const duration = Math.max(0.2, end - start);
    const buf = await this.preloadBuffer(variantId, url);

    if (buf && this.ctx) {
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.playbackRate.value = this.speed;
      src.connect(this.ctx.destination);
      this.currentSource = src;
      src.onended = () => {
        if (this.activeBtn === btnEl && btnEl) btnEl.classList.remove('playing');
      };
      src.start(0, start, duration);
      return;
    }

    // Fallback via <audio> element (works on file://)
    if (!this.fallbackAudio.src.endsWith(url)) {
      this.fallbackAudio.src = url;
    }
    this.fallbackAudio.playbackRate = this.speed;
    const playFromStart = () => {
      this.fallbackAudio.currentTime = start;
      this.fallbackAudio.play().catch(() => {});
      this.stopTimer = setTimeout(() => {
        this.fallbackAudio.pause();
        if (btnEl) btnEl.classList.remove('playing');
      }, (duration / this.speed) * 1000 + 80);
    };

    if (this.fallbackAudio.readyState >= 1) {
      playFromStart();
    } else {
      this.fallbackAudio.onloadedmetadata = () => {
        this.fallbackAudio.onloadedmetadata = null;
        playFromStart();
      };
    }
  },

  speakZh(text) {
    if (!('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'zh-CN';
    u.rate = this.speed === 1.0 ? 0.9 : 0.72;
    const voices = window.speechSynthesis.getVoices();
    const zhVoice = voices.find(v => v.lang.toLowerCase().startsWith('zh'));
    if (zhVoice) u.voice = zhVoice;
    window.speechSynthesis.speak(u);
  }
};

// ============================================================
//  STATE & ERROR BANK
// ============================================================
const STORAGE_KEY = 'cn_written_prep_errors_v1';
const State = {
  currentVariantId: 'v1',
  dictationAnswers: {}, // itemId -> value
  dictationChecked: false,
  dialoguePageFilter: 'all',
  dialogueMode: 'type', // 'type' | 'chips'
  dialogueAnswers: {}, // `${dialogueId}_${turnIdx}` -> string
  dialogueChips: {}, // `${dialogueId}_${turnIdx}` -> array of indices
  vocabFilter: 'p52',
  focusedInput: null,
  errors: JSON.parse(localStorage.getItem(STORAGE_KEY) || '{"dictation":{},"dialogues":{}}'),
  exam: null // { variant, dialogues, answers, startTime, timerId, finished }
};

function saveErrors() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(State.errors));
  updateErrorBadge();
}

function updateErrorBadge() {
  const count = Object.keys(State.errors.dictation).length + Object.keys(State.errors.dialogues).length;
  const badge = document.getElementById('errorCountBadge');
  if (badge) badge.textContent = `❌ Ошибок: ${count}`;
}

function recordDictationError(variantId, taskType, item, userVal) {
  State.errors.dictation[item.id] = {
    variantId,
    taskType,
    prompt: item.prompt,
    answer: item.answer,
    full: item.full,
    audio: item.audio,
    userVal: userVal || '—'
  };
  saveErrors();
}

function recordDialogueError(dlgId, turnIdx, dlgTitle, page, promptText, expected, userVal) {
  const key = `${dlgId}_${turnIdx}`;
  State.errors.dialogues[key] = {
    key, dlgId, turnIdx, dlgTitle, page, promptText, expected, userVal: userVal || '—'
  };
  saveErrors();
}

// ============================================================
//  FLOATING PINYIN HELPER BAR
// ============================================================
function initPinyinHelperBar() {
  const container = document.getElementById('pinyinVowelButtons');
  const groups = [
    ['ā', 'á', 'ǎ', 'à'],
    ['ē', 'é', 'ě', 'è'],
    ['ī', 'í', 'ǐ', 'ì'],
    ['ō', 'ó', 'ǒ', 'ò'],
    ['ū', 'ú', 'ǔ', 'ù'],
    ['ǖ', 'ǘ', 'ǚ', 'ǜ']
  ];
  container.innerHTML = groups.map(g =>
    `<div class="vowel-group">${g.map(ch =>
      `<button type="button" class="vowel-btn" data-ch="${ch}">${ch}</button>`
    ).join('')}</div>`
  ).join('');

  container.addEventListener('mousedown', e => {
    const btn = e.target.closest('.vowel-btn');
    if (!btn) return;
    e.preventDefault(); // keep focus in input
    const ch = btn.dataset.ch;
    const inp = State.focusedInput;
    if (inp && document.body.contains(inp)) {
      const start = inp.selectionStart ?? inp.value.length;
      const end = inp.selectionEnd ?? inp.value.length;
      inp.value = inp.value.slice(0, start) + ch + inp.value.slice(end);
      inp.setSelectionRange(start + ch.length, start + ch.length);
      inp.dispatchEvent(new Event('input', { bubbles: true }));
    }
  });

  document.addEventListener('focusin', e => {
    if (e.target.matches('.pinyin-smart-input')) {
      State.focusedInput = e.target;
    }
  });

  const bar = document.getElementById('pinyinHelperBar');
  const toggleBtn = document.getElementById('pinyinBarToggleBtn');
  toggleBtn.addEventListener('click', () => {
    bar.classList.toggle('hidden');
    toggleBtn.classList.toggle('active', !bar.classList.contains('hidden'));
  });
  document.getElementById('closePinyinBarBtn').addEventListener('click', () => {
    bar.classList.add('hidden');
    toggleBtn.classList.remove('active');
  });
}

function attachSmartPinyinInput(inputEl, onChange) {
  inputEl.classList.add('pinyin-smart-input');
  inputEl.addEventListener('input', () => {
    const pos = inputEl.selectionStart;
    const before = inputEl.value;
    const converted = convertNumberedPinyin(before);
    if (converted !== before) {
      inputEl.value = converted;
      const diff = before.length - converted.length;
      const newPos = Math.max(0, (pos || converted.length) - diff);
      try { inputEl.setSelectionRange(newPos, newPos); } catch (e) {}
    }
    if (onChange) onChange(inputEl.value);
  });
}

// ============================================================
//  TAB 1: DICTATION ENGINE (Shared for Tab 1 & Exam)
// ============================================================
function renderVariantPills() {
  const pillsEl = document.getElementById('variantPills');
  pillsEl.innerHTML = DICTATIONS.map(d => `
    <button class="variant-pill ${d.id === State.currentVariantId ? 'active' : ''}" data-vid="${d.id}">
      ${d.title}
    </button>
  `).join('');
  pillsEl.querySelectorAll('.variant-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      State.currentVariantId = btn.dataset.vid;
      State.dictationChecked = false;
      renderDictationView();
    });
  });
}

function renderDictationView() {
  renderVariantPills();
  const variant = DICTATIONS.find(d => d.id === State.currentVariantId);
  document.getElementById('dictTitle').textContent = variant.title;
  document.getElementById('dictSubtitle').textContent = variant.subtitle;
  document.getElementById('dictAudioNote').textContent = variant.durationNote;
  document.getElementById('sheetPreviewImg').src = variant.sheetImage;

  const audio = document.getElementById('mainDictAudio');
  if (!audio.src.endsWith(variant.audioFile)) {
    audio.src = variant.audioFile;
    audio.playbackRate = AudioEngine.speed;
  }
  AudioEngine.preloadBuffer(variant.id, variant.audioFile);

  // Auto-stop listener
  audio.ontimeupdate = () => {
    const autoStop = document.getElementById('autoStopCheck').checked;
    if (autoStop && !audio.paused && audio.currentTime >= variant.endAt) {
      audio.pause();
    }
  };

  // Jump buttons
  const jumpRow = document.getElementById('audioJumpRow');
  jumpRow.innerHTML = `<button class="jump-btn" data-t="0">▶ С самого начала</button>` +
    variant.tasks.map(t => `<button class="jump-btn" data-t="${t.jumpTime}">▶ Задание ${t.num}</button>`).join('');
  jumpRow.querySelectorAll('.jump-btn').forEach(b => {
    b.addEventListener('click', () => {
      AudioEngine.stopClip();
      audio.currentTime = parseFloat(b.dataset.t);
      audio.playbackRate = AudioEngine.speed;
      audio.play().catch(() => {});
    });
  });

  const container = document.getElementById('dictationTasksContainer');
  renderTasksInto(container, variant, State.dictationAnswers, false);

  const banner = document.getElementById('dictationResultBanner');
  banner.classList.add('hidden');
}

function renderTasksInto(container, variant, answersStore, isExamMode) {
  container.innerHTML = '';

  variant.tasks.forEach(task => {
    const card = document.createElement('div');
    card.className = 'task-card';
    card.innerHTML = `
      <div class="task-header">
        <div>
          <h3>${task.title}</h3>
          <p class="task-instruction">${task.instruction}</p>
        </div>
      </div>
      ${task.audioFile ? `
        <div class="task-audio-bar">
          <span class="task-audio-label">🎧 Аудио Задания ${task.num} (отдельно):</span>
          <audio controls preload="metadata" class="task-audio-player" src="${task.audioFile}"></audio>
        </div>
      ` : ''}
      <div class="task-grid cols-${task.cols}" id="grid_${task.id}"></div>
    `;

    const taskAudioEl = card.querySelector('.task-audio-player');
    if (taskAudioEl) {
      taskAudioEl.playbackRate = AudioEngine.speed;
      taskAudioEl.addEventListener('play', () => {
        AudioEngine.stopClip();
        AudioEngine.pauseAllHtmlAudio(taskAudioEl);
        taskAudioEl.playbackRate = AudioEngine.speed;
      });
    }

    const grid = card.querySelector(`#grid_${task.id}`);

    if (task.type === 'repeat') {
      task.items.forEach(item => {
        const cell = document.createElement('div');
        cell.className = 'repeat-cell';
        cell.innerHTML = `${item.syllable} <span style="font-size:0.75rem;color:#93c5fd">🔊</span>`;
        cell.addEventListener('click', () => {
          AudioEngine.playClip(variant.id, variant.audioFile, item.audio, cell);
        });
        grid.appendChild(cell);
      });
    } else {
      task.items.forEach((item, idx) => {
        const cell = document.createElement('div');
        cell.className = 'dict-item';
        cell.dataset.itemId = item.id;

        const topHtml = `
          <div class="dict-item-top">
            <span>#${idx + 1}</span>
            <button type="button" class="clip-play-btn" title="Прослушать этот слог из записи">🔊 Слог</button>
          </div>
        `;

        if (task.type === 'initials' || task.type === 'finals') {
          const savedVal = answersStore[item.id] || '';
          const blankHtml = task.type === 'initials'
            ? `<div class="dict-blank-row">
                 <input type="text" class="dict-input" maxlength="4" placeholder="?" value="${savedVal}" autocomplete="off" autocapitalize="none" spellcheck="false">
                 <span class="dict-prompt-txt">${item.prompt}</span>
               </div>`
            : `<div class="dict-blank-row">
                 <span class="dict-prompt-txt">${item.prompt}</span>
                 <input type="text" class="dict-input" maxlength="6" placeholder="?" value="${savedVal}" autocomplete="off" autocapitalize="none" spellcheck="false">
               </div>`;

          cell.innerHTML = `${topHtml}${blankHtml}<div class="item-feedback"></div>`;
          const inp = cell.querySelector('.dict-input');
          if (task.type === 'finals') {
            attachSmartPinyinInput(inp, val => { answersStore[item.id] = val.trim(); });
          } else {
            inp.addEventListener('input', () => { answersStore[item.id] = inp.value.trim().toLowerCase(); });
          }
        } else if (task.type === 'tones') {
          const selTone = answersStore[item.id] || 0;
          const displaySyl = selTone ? applyToneToText(item.prompt, selTone) : item.prompt;
          cell.innerHTML = `
            ${topHtml}
            <div class="tone-word-display">${displaySyl}</div>
            <div class="tone-btns-row">
              <button type="button" class="tone-pick-btn ${selTone === 1 ? 'selected' : ''}" data-t="1">1 ˉ</button>
              <button type="button" class="tone-pick-btn ${selTone === 2 ? 'selected' : ''}" data-t="2">2 ˊ</button>
              <button type="button" class="tone-pick-btn ${selTone === 3 ? 'selected' : ''}" data-t="3">3 ˇ</button>
              <button type="button" class="tone-pick-btn ${selTone === 4 ? 'selected' : ''}" data-t="4">4 ˋ</button>
            </div>
            <div class="item-feedback"></div>
          `;
          const disp = cell.querySelector('.tone-word-display');
          cell.querySelectorAll('.tone-pick-btn').forEach(tBtn => {
            tBtn.addEventListener('click', () => {
              const t = parseInt(tBtn.dataset.t, 10);
              answersStore[item.id] = t;
              cell.querySelectorAll('.tone-pick-btn').forEach(b => b.classList.remove('selected'));
              tBtn.classList.add('selected');
              disp.textContent = applyToneToText(item.prompt, t);
            });
          });
        }

        const playBtn = cell.querySelector('.clip-play-btn');
        playBtn.addEventListener('click', () => {
          AudioEngine.playClip(variant.id, variant.audioFile, item.audio, playBtn);
        });

        grid.appendChild(cell);
      });
    }

    container.appendChild(card);
  });
}

function checkDictationAnswers(container, variant, answersStore, logErrors = true) {
  let total = 0;
  let correct = 0;

  variant.tasks.forEach(task => {
    if (task.type === 'repeat') return;
    task.items.forEach(item => {
      total++;
      const cell = container.querySelector(`.dict-item[data-item-id="${item.id}"]`);
      const fb = cell.querySelector('.item-feedback');
      cell.classList.remove('correct', 'wrong');

      const userVal = answersStore[item.id];
      let isOk = false;

      if (task.type === 'initials') {
        const cleaned = (userVal || '').trim().toLowerCase();
        isOk = cleaned === item.answer;
      } else if (task.type === 'finals') {
        const cleaned = (userVal || '').trim().toLowerCase();
        const accepted = [item.answer.toLowerCase(), ...(item.alt || []).map(a => a.toLowerCase())];
        isOk = accepted.includes(cleaned);
      } else if (task.type === 'tones') {
        isOk = parseInt(userVal, 10) === item.answer;
      }

      if (isOk) {
        correct++;
        cell.classList.add('correct');
        fb.className = 'item-feedback ok';
        fb.innerHTML = `✅ <strong>${item.full}</strong>`;
      } else {
        cell.classList.add('wrong');
        fb.className = 'item-feedback err';
        const expectedDisp = task.type === 'tones' ? `${item.answer}-й тон (${item.full})` : `${item.answer} (${item.full})`;
        fb.innerHTML = `❌ Верно: <strong>${expectedDisp}</strong>`;
        if (item.note) fb.innerHTML += `<div class="item-note">${item.note}</div>`;
        if (logErrors) recordDictationError(variant.id, task.type, item, userVal);
      }
    });
  });

  return { correct, total };
}

function revealDictationAnswers(container, variant, answersStore) {
  variant.tasks.forEach(task => {
    if (task.type === 'repeat') return;
    task.items.forEach(item => {
      answersStore[item.id] = item.answer;
      const cell = container.querySelector(`.dict-item[data-item-id="${item.id}"]`);
      if (!cell) return;
      cell.classList.remove('wrong');
      cell.classList.add('correct');
      const fb = cell.querySelector('.item-feedback');
      fb.className = 'item-feedback ok';
      fb.innerHTML = `👁️ <strong>${item.full}</strong>` + (item.note ? `<div class="item-note">${item.note}</div>` : '');

      if (task.type === 'initials' || task.type === 'finals') {
        cell.querySelector('.dict-input').value = item.answer;
      } else if (task.type === 'tones') {
        cell.querySelector('.tone-word-display').textContent = item.full;
        cell.querySelectorAll('.tone-pick-btn').forEach(b => {
          b.classList.toggle('selected', parseInt(b.dataset.t, 10) === item.answer);
        });
      }
    });
  });
}

// ============================================================
//  TAB 2: KONDRASHEVSKY DIALOGUES
// ============================================================
function checkDialogueTurn(turn, userRaw) {
  const userTrim = (userRaw || '').trim();
  if (!userTrim) return { ok: false, toneWarn: false };

  const userStrict = normalizeForStrictCompare(userTrim);
  const userLoose = normalizeForLooseCompare(userTrim);

  // Check exact with tones against accepted
  for (const acc of turn.accepted) {
    if (normalizeForStrictCompare(acc) === userStrict) {
      return { ok: true, toneWarn: false };
    }
  }
  // Check without tones (words match, tones may be missing or slightly off)
  for (const acc of turn.accepted) {
    if (normalizeForLooseCompare(acc) === userLoose) {
      return { ok: true, toneWarn: true };
    }
  }
  return { ok: false, toneWarn: false };
}

function renderDialogueCard(dlg, options = {}) {
  const { isExam = false, answersMap = State.dialogueAnswers, chipsMap = State.dialogueChips, mode = State.dialogueMode } = options;
  const showRu = isExam ? false : document.getElementById('showRuToggle').checked;
  const showHanzi = isExam ? false : document.getElementById('showHanziToggle').checked;

  const card = document.createElement('div');
  card.className = 'dialogue-card';
  card.dataset.dlgId = dlg.id;

  card.innerHTML = `
    <div class="dialogue-head">
      <div>
        <h3>${dlg.title}</h3>
        <p class="muted">${dlg.description}</p>
      </div>
      <span class="page-tag">Стр. ${dlg.page} • Урок ${dlg.lesson}</span>
    </div>
    <div class="dialogue-turns"></div>
    ${!isExam ? `
      <div class="dialogue-footer-actions">
        <button type="button" class="btn-primary btn-check-dlg">✅ Проверить диалог</button>
        <button type="button" class="btn-ghost btn-reveal-dlg">👁️ Показать ответы</button>
        <button type="button" class="btn-ghost btn-clear-dlg">🔄 Очистить</button>
      </div>
    ` : ''}
  `;

  const turnsEl = card.querySelector('.dialogue-turns');

  dlg.turns.forEach((turn, idx) => {
    const key = `${dlg.id}_${idx}`;
    const row = document.createElement('div');

    if (!turn.isBlank) {
      row.className = 'turn-row turn-static';
      row.innerHTML = `
        <div>
          <div>
            <span class="speaker-badge">${turn.speaker}:</span>
            <span class="turn-pinyin">${turn.text}</span>
            ${showHanzi && turn.hanzi ? `<span class="turn-hanzi">${turn.hanzi}</span>` : ''}
          </div>
          ${showRu && turn.ru ? `<div class="turn-ru">${turn.ru}</div>` : ''}
        </div>
        <button type="button" class="clip-play-btn speak-turn-btn" title="Озвучить">🔊</button>
      `;
      row.querySelector('.speak-turn-btn').addEventListener('click', () => {
        AudioEngine.speakZh(turn.hanzi || turn.text);
      });
    } else {
      row.className = 'turn-row turn-blank';
      row.dataset.turnKey = key;

      const labelHtml = turn.label ? `<div class="blank-label">${turn.label}</div>` : '';
      const savedVal = answersMap[key] || '';

      if (mode === 'type' || isExam) {
        row.innerHTML = `
          ${labelHtml}
          <div class="dialogue-input-wrap">
            <span class="speaker-badge">${turn.speaker}:</span>
            <input type="text" class="dialogue-text-input" placeholder="Введите ответ на пиньине (напр. wo3 hen3 hao3)..." value="${savedVal}" autocomplete="off" spellcheck="false">
            ${!isExam ? `<button type="button" class="btn-tiny btn-hint-turn" title="Показать подсказку">💡 Подсказка</button>` : ''}
          </div>
          <div class="turn-feedback-box hidden"></div>
        `;
        const inp = row.querySelector('.dialogue-text-input');
        attachSmartPinyinInput(inp, val => { answersMap[key] = val; });
      } else {
        // Chips builder mode
        if (!chipsMap[key]) chipsMap[key] = [];
        row.innerHTML = `
          ${labelHtml}
          <div class="chips-builder">
            <div style="display:flex;align-items:center;gap:8px;justify-content:space-between;">
              <span class="speaker-badge">${turn.speaker}:</span>
              <button type="button" class="btn-tiny btn-hint-turn">💡 Подсказка</button>
            </div>
            <div class="chips-answer-zone"></div>
            <div class="chips-pool"></div>
          </div>
          <div class="turn-feedback-box hidden"></div>
        `;
        const renderChipsUI = () => {
          const pickedIdx = chipsMap[key];
          const zone = row.querySelector('.chips-answer-zone');
          const pool = row.querySelector('.chips-pool');

          if (pickedIdx.length === 0) {
            zone.innerHTML = `<span class="muted" style="font-size:0.82rem">Нажимайте на слова ниже, чтобы собрать реплику...</span>`;
          } else {
            zone.innerHTML = pickedIdx.map((ci, pos) =>
              `<button type="button" class="word-chip picked" data-pos="${pos}">${turn.chips[ci]}</button>`
            ).join('');
          }

          pool.innerHTML = turn.chips.map((w, ci) =>
            `<button type="button" class="word-chip ${pickedIdx.includes(ci) ? 'used' : ''}" data-ci="${ci}">${w}</button>`
          ).join('');

          answersMap[key] = pickedIdx.map(ci => turn.chips[ci]).join(' ');

          zone.querySelectorAll('.word-chip').forEach(b => {
            b.addEventListener('click', () => {
              chipsMap[key].splice(parseInt(b.dataset.pos, 10), 1);
              renderChipsUI();
            });
          });
          pool.querySelectorAll('.word-chip').forEach(b => {
            b.addEventListener('click', () => {
              chipsMap[key].push(parseInt(b.dataset.ci, 10));
              renderChipsUI();
            });
          });
        };
        renderChipsUI();
      }

      if (!isExam) {
        const hintBtn = row.querySelector('.btn-hint-turn');
        if (hintBtn) {
          hintBtn.addEventListener('click', () => {
            const fb = row.querySelector('.turn-feedback-box');
            fb.classList.remove('hidden');
            fb.innerHTML = `💡 <strong>Подсказка:</strong> ${turn.hint}`;
          });
        }
      }
    }

    turnsEl.appendChild(row);
  });

  if (!isExam) {
    card.querySelector('.btn-check-dlg').addEventListener('click', () => {
      gradeDialogueCard(card, dlg, answersMap, true);
    });
    card.querySelector('.btn-reveal-dlg').addEventListener('click', () => {
      dlg.turns.forEach((turn, idx) => {
        if (!turn.isBlank) return;
        const key = `${dlg.id}_${idx}`;
        const row = card.querySelector(`.turn-row[data-turn-key="${key}"]`);
        const fb = row.querySelector('.turn-feedback-box');
        fb.classList.remove('hidden');
        const hanziSpan = showHanzi && turn.hanzi ? `<span class="turn-hanzi">${turn.hanzi}</span>` : '';
        fb.innerHTML = `
          <div>👁️ <strong>Эталон:</strong> ${turn.answer} ${hanziSpan}
            <button type="button" class="clip-play-btn" style="margin-left:6px" onclick="AudioEngine.speakZh('${turn.hanzi.replace(/'/g, "\\'")}')">🔊</button>
          </div>
          <div class="muted" style="font-size:0.8rem">${turn.ru}</div>
        `;
      });
    });
    card.querySelector('.btn-clear-dlg').addEventListener('click', () => {
      dlg.turns.forEach((turn, idx) => {
        if (!turn.isBlank) return;
        const key = `${dlg.id}_${idx}`;
        delete answersMap[key];
        delete chipsMap[key];
      });
      renderDialoguesList();
    });
  }

  return card;
}

function gradeDialogueCard(card, dlg, answersMap, logErrors = true) {
  let total = 0;
  let correct = 0;

  dlg.turns.forEach((turn, idx) => {
    if (!turn.isBlank) return;
    total++;
    const key = `${dlg.id}_${idx}`;
    const row = card.querySelector(`.turn-row[data-turn-key="${key}"]`);
    const fb = row.querySelector('.turn-feedback-box');
    row.classList.remove('correct', 'wrong');

    const userVal = answersMap[key] || '';
    const res = checkDialogueTurn(turn, userVal);

    const showHanzi = document.getElementById('showHanziToggle')?.checked;
    const hanziHint = showHanzi && turn.hanzi ? ` (${turn.hanzi})` : '';

    fb.classList.remove('hidden');
    if (res.ok) {
      correct++;
      row.classList.add('correct');
      fb.innerHTML = res.toneWarn
        ? `✅ Слова верные! Обратите внимание на тоны эталона: <strong>${turn.answer}</strong>${hanziHint}`
        : `✅ Отлично! <strong>${turn.answer}</strong>${hanziHint}`;
    } else {
      row.classList.add('wrong');
      fb.innerHTML = `❌ Неточно. Эталон: <strong>${turn.answer}</strong>${hanziHint} — <em>${turn.ru}</em>
        <div class="muted" style="font-size:0.78rem;margin-top:2px">💡 ${turn.hint}</div>`;
      if (logErrors) {
        // Find preceding speaker line as context
        const prev = idx > 0 && !dlg.turns[idx - 1].isBlank ? dlg.turns[idx - 1].text : dlg.title;
        recordDialogueError(dlg.id, idx, dlg.title, dlg.page, prev, turn.answer, userVal);
      }
    }
  });
  return { correct, total };
}

function renderDialoguesList() {
  const container = document.getElementById('dialoguesListContainer');
  container.innerHTML = '';

  const filtered = DIALOGUES.filter(d => {
    if (State.dialoguePageFilter === 'all') return true;
    if (State.dialoguePageFilter === '15') return d.lesson === 1;
    if (State.dialoguePageFilter === '35') return d.lesson === 3;
    if (State.dialoguePageFilter === '44') return d.lesson === 4;
    if (State.dialoguePageFilter === '54') return d.lesson === 5;
    return true;
  });

  filtered.forEach(dlg => {
    container.appendChild(renderDialogueCard(dlg));
  });
}

// ============================================================
//  TAB 3: WRITTEN EXAM SIMULATOR
// ============================================================
function startExam() {
  const variant = DICTATIONS[Math.floor(Math.random() * DICTATIONS.length)];
  const shuffledDlgs = [...DIALOGUES].sort(() => Math.random() - 0.5);
  const pickedDlgs = shuffledDlgs.slice(0, 2);

  if (State.exam && State.exam.timerId) clearInterval(State.exam.timerId);

  State.exam = {
    variant,
    dialogues: pickedDlgs,
    dictAnswers: {},
    dlgAnswers: {},
    secondsLeft: 15 * 60,
    finished: false,
    timerId: null
  };

  document.getElementById('examIntroCard').classList.add('hidden');
  document.getElementById('examActiveArea').classList.remove('hidden');
  document.getElementById('examResultBox').classList.add('hidden');
  document.getElementById('examLabel').textContent = `${variant.title} + 2 диалога (стр. ${pickedDlgs[0].page} и ${pickedDlgs[1].page})`;

  const content = document.getElementById('examContent');
  content.innerHTML = `
    <div class="card">
      <div class="audio-master-top">
        <div>
          <h2>Часть 1. Фонетический диктант — ${variant.title}</h2>
          <p class="muted">${variant.subtitle}</p>
        </div>
      </div>
      <div class="audio-player-row">
        <audio id="examDictAudio" controls preload="metadata" src="${variant.audioFile}"></audio>
      </div>
      <div class="audio-jump-row" id="examJumpRow"></div>
    </div>
    <div id="examDictTasks"></div>
    <div class="card" style="margin-top:20px;">
      <h2>Часть 2. Закончите два диалога из учебника Кондрашевского</h2>
      <p class="muted">Стр. ${pickedDlgs[0].page} и стр. ${pickedDlgs[1].page}. Пишите ответ на пиньине (цифры тонов 1–4 конвертируются автоматически).</p>
    </div>
    <div id="examDialoguesBox" class="dialogues-stack"></div>
  `;

  const examAudio = document.getElementById('examDictAudio');
  examAudio.playbackRate = AudioEngine.speed;
  AudioEngine.preloadBuffer(variant.id, variant.audioFile);
  examAudio.ontimeupdate = () => {
    if (!examAudio.paused && examAudio.currentTime >= variant.endAt) examAudio.pause();
  };

  const jumpRow = document.getElementById('examJumpRow');
  jumpRow.innerHTML = `<button class="jump-btn" data-t="0">▶ С начала</button>` +
    variant.tasks.map(t => `<button class="jump-btn" data-t="${t.jumpTime}">▶ Задание ${t.num}</button>`).join('');
  jumpRow.querySelectorAll('.jump-btn').forEach(b => {
    b.addEventListener('click', () => {
      AudioEngine.stopClip();
      examAudio.currentTime = parseFloat(b.dataset.t);
      examAudio.play().catch(() => {});
    });
  });

  renderTasksInto(document.getElementById('examDictTasks'), variant, State.exam.dictAnswers, true);

  const dlgsBox = document.getElementById('examDialoguesBox');
  pickedDlgs.forEach(dlg => {
    dlgsBox.appendChild(renderDialogueCard(dlg, {
      isExam: true,
      answersMap: State.exam.dlgAnswers,
      mode: 'type'
    }));
  });

  const timerEl = document.getElementById('examTimer');
  const updateTimerText = () => {
    const m = String(Math.floor(State.exam.secondsLeft / 60)).padStart(2, '0');
    const s = String(State.exam.secondsLeft % 60).padStart(2, '0');
    timerEl.textContent = `⏱️ ${m}:${s}`;
  };
  updateTimerText();

  State.exam.timerId = setInterval(() => {
    if (State.exam.secondsLeft > 0) {
      State.exam.secondsLeft--;
      updateTimerText();
    } else {
      finishExam();
    }
  }, 1000);
}

function finishExam() {
  if (!State.exam || State.exam.finished) return;
  State.exam.finished = true;
  clearInterval(State.exam.timerId);

  const dictRes = checkDictationAnswers(
    document.getElementById('examDictTasks'),
    State.exam.variant,
    State.exam.dictAnswers,
    true
  );

  let dlgCorrect = 0;
  let dlgTotal = 0;
  const dlgCards = document.querySelectorAll('#examDialoguesBox .dialogue-card');
  State.exam.dialogues.forEach((dlg, i) => {
    const r = gradeDialogueCard(dlgCards[i], dlg, State.exam.dlgAnswers, true);
    dlgCorrect += r.correct;
    dlgTotal += r.total;
  });

  const totalScore = dictRes.correct + dlgCorrect;
  const maxScore = dictRes.total + dlgTotal;
  const pct = maxScore ? Math.round((totalScore / maxScore) * 100) : 0;
  let grade = '2 (Нужно подучить)';
  let cls = 'warn';
  if (pct >= 88) { grade = '5 (Отлично!)'; cls = 'good'; }
  else if (pct >= 72) { grade = '4 (Хорошо)'; cls = 'good'; }
  else if (pct >= 55) { grade = '3 (Удовлетворительно)'; cls = 'warn'; }

  const box = document.getElementById('examResultBox');
  box.className = `result-banner ${cls}`;
  box.classList.remove('hidden');
  box.innerHTML = `
    <h3>🏁 Результат письменной работы: ${totalScore} / ${maxScore} (${pct}%) — Оценка: ${grade}</h3>
    <p style="margin-top:6px">
      🎧 Фонетический диктант: <strong>${dictRes.correct} / ${dictRes.total}</strong> •
      💬 Диалоги (2 шт.): <strong>${dlgCorrect} / ${dlgTotal}</strong>
    </p>
    <div style="margin-top:12px; display:flex; gap:10px; flex-wrap:wrap;">
      <button class="btn-primary" onclick="startExam()">🔄 Пройти новый случайный вариант</button>
      <button class="btn-ghost" onclick="switchTab('errors')">❌ Перейти к работе над ошибками</button>
    </div>
  `;
  box.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

// ============================================================
//  TAB 4: VOCAB (P. 52) & MINI QUIZ
// ============================================================
function renderVocabGrid() {
  const grid = document.getElementById('vocabGrid');
  const list = VOCAB.filter(v => State.vocabFilter === 'p52' ? v.page52 : true);
  grid.innerHTML = list.map(v => `
    <div class="vocab-card ${v.page52 ? 'p52-highlight' : ''}">
      <div class="vocab-top">
        <span class="vocab-pinyin-big">${v.pinyin}</span>
        <button type="button" class="clip-play-btn" onclick="AudioEngine.speakZh('${v.hanzi}')">🔊</button>
      </div>
      <div class="vocab-pos">${v.pos} • Урок ${v.lesson}</div>
      <div class="vocab-ru">${v.ru}</div>
      ${v.note ? `<div class="vocab-note">${v.note}</div>` : ''}
    </div>
  `).join('');
}

function startVocabQuiz() {
  const p52Words = VOCAB.filter(v => v.page52);
  const questions = [...p52Words].sort(() => Math.random() - 0.5).slice(0, 8);
  let idx = 0;
  let score = 0;

  const box = document.getElementById('vocabQuizContainer');
  box.classList.remove('hidden');

  const renderQ = () => {
    if (idx >= questions.length) {
      box.innerHTML = `
        <div class="card" style="border-color:var(--green);margin-bottom:16px;">
          <h3>⚡ Блиц завершён: ${score} / ${questions.length}</h3>
          <button class="btn-sm" style="margin-top:8px" onclick="startVocabQuiz()">🔄 Пройти ещё раз</button>
        </div>
      `;
      return;
    }
    const q = questions[idx];
    const distractors = p52Words.filter(w => w.pinyin !== q.pinyin).sort(() => Math.random() - 0.5).slice(0, 3);
    const opts = [q, ...distractors].sort(() => Math.random() - 0.5);
    const reverseMode = idx % 2 === 1;

    box.innerHTML = `
      <div class="card" style="border-color:var(--blue);margin-bottom:16px;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <span class="muted">Вопрос ${idx + 1} из ${questions.length} (стр. 52, только пиньинь)</span>
          <button type="button" class="btn-tiny" onclick="document.getElementById('vocabQuizContainer').classList.add('hidden')">Закрыть ✕</button>
        </div>
        ${reverseMode
          ? `<h3 style="margin-top:8px;font-size:1.25rem;">Как на пиньине переводится: <span style="color:#fcd34d">«${q.ru}»</span>?</h3>`
          : `<h3 style="margin-top:8px;font-size:1.25rem;">Что значит слово: <span style="color:#93c5fd">${q.pinyin}</span>?
              <button type="button" class="clip-play-btn" style="margin-left:8px" onclick="AudioEngine.speakZh('${q.hanzi}')">🔊</button>
            </h3>`
        }
        <div class="quiz-options-grid">
          ${opts.map(o => `<button type="button" class="quiz-opt-btn" data-ok="${o.pinyin === q.pinyin}">${reverseMode ? o.pinyin : o.ru}</button>`).join('')}
        </div>
      </div>
    `;
    box.querySelectorAll('.quiz-opt-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const isOk = btn.dataset.ok === 'true';
        if (isOk) {
          score++;
          btn.classList.add('correct');
        } else {
          btn.classList.add('wrong');
          box.querySelector('.quiz-opt-btn[data-ok="true"]').classList.add('correct');
        }
        setTimeout(() => { idx++; renderQ(); }, 750);
      });
    });
  };
  renderQ();
}

// ============================================================
//  TAB 5: ERROR BANK
// ============================================================
function renderErrorBank() {
  const container = document.getElementById('errorBankContainer');
  const dictErrs = Object.values(State.errors.dictation);
  const dlgErrs = Object.values(State.errors.dialogues);

  if (dictErrs.length === 0 && dlgErrs.length === 0) {
    container.innerHTML = `<p class="muted" style="padding:18px 0">Пока ошибок нет! Пройдите фонетический диктант, диалоги или симулятор КР — все сложные места появятся здесь.</p>`;
    return;
  }

  let html = '';
  if (dictErrs.length > 0) {
    html += `<h3 style="margin:12px 0 10px;">🎧 Ошибки в фонетическом диктанте (${dictErrs.length})</h3><div class="task-grid cols-4">`;
    dictErrs.forEach(err => {
      const v = DICTATIONS.find(d => d.id === err.variantId);
      const label = err.taskType === 'initials' ? `___ ${err.prompt}`
                  : err.taskType === 'finals' ? `${err.prompt} ___`
                  : `${err.prompt} (тон ${err.answer})`;
      html += `
        <div class="dict-item wrong">
          <div class="dict-item-top">
            <span>${err.variantId.toUpperCase()}</span>
            <button type="button" class="clip-play-btn err-play-btn" data-vid="${err.variantId}" data-id="${err.audio[0]},${err.audio[1]}">🔊 Слог</button>
          </div>
          <div style="text-align:center;font-weight:700;font-size:1.1rem">${label}</div>
          <div class="item-feedback ok">Ответ: <strong>${err.answer}</strong> (${err.full})</div>
          <div style="text-align:center;font-size:0.75rem;color:#94a3b8">Ваш ответ: ${err.userVal}</div>
        </div>
      `;
    });
    html += `</div>`;
  }

  if (dlgErrs.length > 0) {
    html += `<h3 style="margin:20px 0 10px;">💬 Ошибки в диалогах (${dlgErrs.length})</h3><div class="dialogues-stack">`;
    dlgErrs.forEach(err => {
      html += `
        <div class="turn-row turn-blank wrong">
          <div class="blank-label">${err.dlgTitle} (стр. ${err.page})</div>
          <div class="muted">Контекст / Вопрос: <strong>${err.promptText}</strong></div>
          <div style="margin-top:6px">Ваш ответ: <span style="color:#fca5a5">${err.userVal}</span></div>
          <div style="margin-top:4px;color:#6ee7b7">Эталон: <strong>${err.expected}</strong></div>
        </div>
      `;
    });
    html += `</div>`;
  }

  container.innerHTML = html;

  container.querySelectorAll('.err-play-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const v = DICTATIONS.find(d => d.id === btn.dataset.vid);
      const range = btn.dataset.id.split(',').map(Number);
      AudioEngine.playClip(v.id, v.audioFile, range, btn);
    });
  });
}

// ============================================================
//  NAVIGATION & INIT
// ============================================================
function switchTab(target) {
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.toggle('active', b.dataset.target === target));
  document.querySelectorAll('.view-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${target}`));
  if (target === 'errors') renderErrorBank();
}

document.addEventListener('DOMContentLoaded', () => {
  initPinyinHelperBar();
  updateErrorBadge();

  // Tabs
  document.querySelectorAll('.tab-btn').forEach(btn => {
    btn.addEventListener('click', () => switchTab(btn.dataset.target));
  });
  document.getElementById('errorCountBadge').addEventListener('click', () => switchTab('errors'));

  // Speed toggle
  const speedBtn = document.getElementById('speedToggleBtn');
  speedBtn.addEventListener('click', () => {
    AudioEngine.speed = AudioEngine.speed === 1.0 ? 0.85 : 1.0;
    speedBtn.textContent = `⚡ Скорость: ${AudioEngine.speed === 1.0 ? '1.0x' : '0.85x'}`;
    document.querySelectorAll('audio').forEach(a => {
      a.playbackRate = AudioEngine.speed;
    });
  });

  // Pause other audio players when main audio plays
  document.getElementById('mainDictAudio').addEventListener('play', e => {
    AudioEngine.stopClip();
    AudioEngine.pauseAllHtmlAudio(e.target);
    e.target.playbackRate = AudioEngine.speed;
  });

  // Tab 1 buttons
  document.getElementById('randomVariantBtn').addEventListener('click', () => {
    const others = DICTATIONS.filter(d => d.id !== State.currentVariantId);
    const pick = others[Math.floor(Math.random() * others.length)];
    State.currentVariantId = pick.id;
    renderDictationView();
  });

  document.getElementById('toggleSheetBtn').addEventListener('click', () => {
    document.getElementById('sheetPreviewBox').classList.toggle('hidden');
  });
  document.getElementById('closeSheetBtn').addEventListener('click', () => {
    document.getElementById('sheetPreviewBox').classList.add('hidden');
  });

  document.getElementById('checkDictationBtn').addEventListener('click', () => {
    const variant = DICTATIONS.find(d => d.id === State.currentVariantId);
    const container = document.getElementById('dictationTasksContainer');
    const res = checkDictationAnswers(container, variant, State.dictationAnswers, true);
    const pct = Math.round((res.correct / res.total) * 100);
    const banner = document.getElementById('dictationResultBanner');
    banner.className = `result-banner ${pct >= 75 ? 'good' : 'warn'}`;
    banner.classList.remove('hidden');
    banner.innerHTML = `<h3>Результат: ${res.correct} из ${res.total} (${pct}%)</h3>
      <p class="muted">Нажмите кнопку 🔊 на любой ошибочной карточке, чтобы переслушать именно этот слог из оригинальной записи.</p>`;
  });

  document.getElementById('revealDictationBtn').addEventListener('click', () => {
    const variant = DICTATIONS.find(d => d.id === State.currentVariantId);
    revealDictationAnswers(document.getElementById('dictationTasksContainer'), variant, State.dictationAnswers);
  });

  document.getElementById('resetDictationBtn').addEventListener('click', () => {
    const variant = DICTATIONS.find(d => d.id === State.currentVariantId);
    variant.tasks.forEach(t => t.items.forEach(it => delete State.dictationAnswers[it.id]));
    renderDictationView();
  });

  // Tab 2 dialogues filters & modes
  document.getElementById('dialoguePageFilters').addEventListener('click', e => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    document.querySelectorAll('#dialoguePageFilters .pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    State.dialoguePageFilter = pill.dataset.page;
    renderDialoguesList();
  });

  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      State.dialogueMode = btn.dataset.dmode;
      renderDialoguesList();
    });
  });

  document.getElementById('showRuToggle').addEventListener('change', renderDialoguesList);
  document.getElementById('showHanziToggle').addEventListener('change', renderDialoguesList);

  // Tab 3 Exam
  document.getElementById('startExamBtn').addEventListener('click', startExam);
  document.getElementById('finishExamBtn').addEventListener('click', finishExam);

  // Tab 4 Vocab
  document.getElementById('vocabFilterPills').addEventListener('click', e => {
    const pill = e.target.closest('.pill');
    if (!pill) return;
    document.querySelectorAll('#vocabFilterPills .pill').forEach(p => p.classList.remove('active'));
    pill.classList.add('active');
    State.vocabFilter = pill.dataset.vfilter;
    renderVocabGrid();
  });
  document.getElementById('startVocabQuizBtn').addEventListener('click', startVocabQuiz);

  // Tab 5 Clear Errors
  document.getElementById('clearErrorsBtn').addEventListener('click', () => {
    State.errors = { dictation: {}, dialogues: {} };
    saveErrors();
    renderErrorBank();
  });

  // Initial render
  renderDictationView();
  renderDialoguesList();
  renderVocabGrid();
});
