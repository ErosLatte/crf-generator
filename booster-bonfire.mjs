let arcade;

export function openGame(trigger) {
  arcade ??= createGame(trigger);
  arcade();
}

function createGame(trigger) {
  const dialog = document.createElement('dialog');
  dialog.className = 'bonfire';
  dialog.setAttribute('aria-labelledby', 'bonfire-title');
  dialog.innerHTML = `
    <div class="bonfire-bar">
      <span class="bonfire-score"></span>
      <button type="button" class="bonfire-close" aria-label="Close game">×</button>
    </div>
    <div class="bonfire-stage">
      <canvas width="320" height="210" aria-label="Booster Bonfire playfield"></canvas>
      <div class="bonfire-splash">
        <h2 id="bonfire-title">Booster Bonfire</h2>
        <p>By Robert Crowley</p>
        <p class="bonfire-result" aria-live="polite"></p>
        <button type="button" class="bonfire-start">Draw!</button>
      </div>
    </div>
    <div class="bonfire-controls">
      <button type="button" data-action="left" aria-label="Move left">◀</button>
      <button type="button" data-action="fire">Fire</button>
      <button type="button" data-action="right" aria-label="Move right">▶</button>
    </div>
    <p class="bonfire-help">A / D or ← / → to move · Space to fire</p>`;
  document.body.append(dialog);

  const find = selector => dialog.querySelector(selector);
  const canvas = find('canvas');
  const ctx = canvas.getContext('2d');
  const scoreText = find('.bonfire-score');
  const splash = find('.bonfire-splash');
  const start = find('.bonfire-start');
  const result = find('.bonfire-result');
  const close = find('.bonfire-close');
  const width = canvas.width;
  const line = 180;
  const keys = new Set();
  const buttons = new Map();
  const actions = {ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', Space: 'fire'};
  const colors = ['#60bdac', '#b88bed', '#e4a65b'];
  const scoreKey = 'rep72-booster-bonfire-best';
  let cards, shots, embers, x, score, lives, spawn, cooldown, frame, last;
  let best = 0;
  try { best = Number(localStorage.getItem(scoreKey)) || 0; } catch {}

  function draw(color, x, y, width, height) {
    ctx.fillStyle = color;
    ctx.fillRect(Math.floor(x), Math.floor(y), width, height);
  }

  function paint() {
    draw('#2f2028', 0, 0, width, canvas.height);
    draw('#ffbb73', 257, 20, 22, 22);
    draw('#513039', 0, 98, width, 86);
    for (let i = 0; i < 8; i++) {
      const left = i * 45 - 12;
      draw('#513039', left, 82 + (i % 3) * 5, 29, 20);
      draw('#513039', left + 4, 76 + (i % 3) * 5, 20, 9);
    }
    draw('#734336', 0, 144, width, 66);
    for (let i = 0; i < 18; i++) draw('#955d42', (i * 53) % width, 149 + (i * 7) % 56, 9, 1);
    draw('#d48b56', 0, line, width, 1);

    for (const {x, y, color} of cards) {
      draw('#1e1621', x - 7, y - 8, 16, 20);
      draw('#f0d5a9', x - 8, y - 10, 15, 19);
      draw(color, x - 6, y - 8, 11, 10);
      draw('#fff0c7', x - 3, y - 7, 5, 7);
      draw('#482f3f', x - 5, y + 4, 8, 2);
    }
    for (const shot of shots) draw('#fff1ad', shot.x - 1, shot.y - 4, 2, 7);
    for (const ember of embers) draw(ember.color, ember.x, ember.y, 2, 2);

    draw('#241724', x - 7, 201, 14, 5);
    draw('#44292c', x - 7, 192, 14, 11);
    draw('#ecbd88', x - 4, 187, 8, 8);
    draw('#cc894b', x - 10, 186, 20, 3);
    draw('#b06a37', x - 6, 181, 12, 5);
    draw('#bc493c', x - 6, 195, 12, 3);
    draw('#ffdaa0', x + 6, 192, 8, 3);
    draw('#3d303e', x + 12, 186, 3, 8);
  }

  function showScore() {
    const label = `Score ${score}  ·  Lives ${lives}  ·  Best ${best}`;
    if (scoreText.textContent !== label) scoreText.textContent = label;
  }

  function clearControls() {
    keys.clear();
    buttons.clear();
  }

  function reset() {
    cards = [];
    shots = [];
    embers = [];
    x = width / 2;
    score = 0;
    lives = 3;
    spawn = .25;
    cooldown = 0;
    clearControls();
    showScore();
    paint();
  }

  function burst(card) {
    for (let i = 0; i < 12; i++) {
      const angle = i * Math.PI / 6;
      embers.push({x: card.x, y: card.y, vx: Math.cos(angle) * 56, vy: Math.sin(angle) * 56,
        life: .24 + Math.random() * .2, color: i % 2 ? '#ffcf72' : '#ff6e44'});
    }
  }

  function finish() {
    if (score > best) {
      best = score;
      try { localStorage.setItem(scoreKey, String(best)); } catch {}
    }
    showScore();
    result.textContent = `Score ${score} · Best ${best}`;
    start.textContent = 'Play again';
    splash.hidden = false;
    start.focus();
  }

  function tick(time) {
    if (!dialog.open || !splash.hidden) return;
    const dt = Math.min(.04, (time - last) / 1000);
    last = time;
    const pressed = new Set([...keys].map(key => actions[key]).concat([...buttons.values()]));
    const move = Number(pressed.has('right')) - Number(pressed.has('left'));
    x = Math.max(14, Math.min(width - 16, x + move * 170 * dt));
    cooldown -= dt;
    if (pressed.has('fire') && cooldown <= 0) {
      shots.push({x: x + 13, y: 182});
      cooldown = .19;
    }
    spawn -= dt;
    if (spawn <= 0) {
      cards.push({x: 16 + Math.random() * (width - 32), y: -12, color: colors[score % colors.length]});
      spawn = Math.max(.3, 1.03 - score * .025);
    }
    for (const card of cards) card.y += (32 + Math.min(88, score * 2.3)) * dt;
    for (const shot of shots) {
      shot.y -= 260 * dt;
      const hit = cards.find(card => !card.burned && Math.abs(card.x - shot.x) < 9 && Math.abs(card.y - shot.y) < 12);
      if (hit) {
        hit.burned = true;
        shot.spent = true;
        score++;
        burst(hit);
      }
    }
    shots = shots.filter(shot => !shot.spent && shot.y > -5);
    cards = cards.filter(card => {
      if (card.burned) return false;
      if (card.y + 9 < line) return true;
      lives--;
      return false;
    });
    lives = Math.max(0, lives);
    for (const ember of embers) {
      ember.x += ember.vx * dt;
      ember.y += ember.vy * dt;
      ember.life -= dt;
    }
    embers = embers.filter(ember => ember.life > 0);
    showScore();
    paint();
    if (lives === 0) finish();
    else frame = requestAnimationFrame(tick);
  }

  start.addEventListener('click', () => {
    if (splash.hidden) return;
    reset();
    splash.hidden = true;
    close.focus();
    last = performance.now();
    frame = requestAnimationFrame(tick);
  });
  close.addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    cancelAnimationFrame(frame);
    clearControls();
    trigger.focus();
  });
  dialog.addEventListener('keydown', event => {
    if (!splash.hidden || !actions[event.code]) return;
    event.preventDefault();
    keys.add(event.code);
  });
  dialog.addEventListener('keyup', event => keys.delete(event.code));
  window.addEventListener('blur', clearControls);
  for (const button of dialog.querySelectorAll('[data-action]')) {
    button.addEventListener('pointerdown', event => {
      button.setPointerCapture(event.pointerId);
      buttons.set(event.pointerId, button.dataset.action);
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
      button.addEventListener(type, event => buttons.delete(event.pointerId));
    }
  }

  return () => {
    if (dialog.open) return;
    reset();
    result.textContent = 'Burn the cards before they cross the line.';
    start.textContent = 'Draw!';
    splash.hidden = false;
    dialog.showModal();
    start.focus();
  };
}
