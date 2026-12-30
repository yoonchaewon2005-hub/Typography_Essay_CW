// 피그마 프로토타입의 상태 전환(클릭 · 호버 · 시간 지연)을 재현합니다.
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPRING = 'cubic-bezier(.3, 1.5, .5, 1)';
const layers = el => [...el.querySelectorAll('[data-n]')].filter(c => c.parentElement.closest('[data-n], .v') === el);
const matrix = el => el.transform.baseVal.consolidate()?.matrix ?? new DOMMatrix();
const css = m => `matrix(${m.a},${m.b},${m.c},${m.d},${m.e},${m.f})`;
const size = el => el.dataset.s.split(',').map(Number);
const fills = el => [...el.querySelectorAll('path[fill]')];
const glyphs = el => [...el.querySelectorAll(':scope > .gl')];
const alpha = el => +(el.getAttribute('opacity') ?? 1);

// 색만 다른 도형은 색을 자연스럽게 바꿉니다.
function recolor(a, b, opt, out) {
  const fa = fills(a);
  fills(b).forEach((p, i) => {
    const c = fa[i]?.getAttribute('fill'), d = p.getAttribute('fill');
    if (c && c !== d && c[0] === '#' && d[0] === '#') out.push(p.animate({ fill: [c, d] }, opt));
  });
}

// 자간 · 행간이 바뀌는 글자는 한 글자씩 움직입니다.
function moveGlyphs(a, b, opt, out) {
  const ga = glyphs(a), gb = glyphs(b);
  if (!ga.length || ga.length !== gb.length || a.getAttribute('aria-label') !== b.getAttribute('aria-label')) return false;
  gb.forEach((g, i) => {
    const m = matrix(ga[i]), k = ga[i].dataset.z / g.dataset.z;
    out.push(g.animate({ transform: [`matrix(${k},0,0,${k},${m.e},${m.f})`, css(matrix(g))] }, opt));
  });
  recolor(a, b, opt, out);
  out.push(b.animate({ transform: [css(matrix(a)), css(matrix(b))], opacity: [alpha(a), alpha(b)] }, opt));
  out.push(a.animate({ opacity: [0, 0] }, opt));
  return true;
}

// 이름이 같은 레이어끼리 짝지어 위치 · 크기 · 투명도를 이어 줍니다. (Smart Animate)
function morph(from, to, opt, out) {
  const pool = layers(from);
  for (const b of layers(to)) {
    const i = pool.findIndex(a => a.dataset.n === b.dataset.n);
    if (i < 0) { out.push(b.animate({ opacity: [0, alpha(b)] }, opt)); continue; }
    const a = pool.splice(i, 1)[0];
    if (moveGlyphs(a, b, opt, out)) continue;
    const [aw, ah] = size(a), [bw, bh] = size(b);
    const ma = matrix(a), mb = matrix(b);
    const sx = bw ? aw / bw : 1, sy = bh ? ah / bh : 1;
    const start = DOMMatrix.fromMatrix(ma).scale(sx || 1, sy || 1);
    const end = DOMMatrix.fromMatrix(mb).scale(sx ? 1 / sx : 1, sy ? 1 / sy : 1);
    const same = a.dataset.k === b.dataset.k;
    if (same) recolor(a, b, opt, out);
    out.push(b.animate({ transform: [css(start), css(mb)], opacity: [same ? alpha(a) : 0, alpha(b)] }, opt));
    out.push(a.animate(same ? { opacity: [0, 0] } : { transform: [css(ma), css(end)], opacity: [alpha(a), 0] }, opt));
  }
  for (const a of pool) out.push(a.animate({ opacity: [alpha(a), 0] }, opt));
}

function setup(cmp) {
  const states = [...cmp.querySelectorAll(':scope > .v')];
  const byId = Object.fromEntries(states.map(s => [s.dataset.v, s]));
  const rules = s => s.dataset.on ? JSON.parse(s.dataset.on) : {};
  const first = states[0];
  let now = first, timer = 0, running = [], visible = false, started = false;

  function settle() {
    running.forEach(a => a.cancel());
    running = [];
    states.forEach(s => s.toggleAttribute('hidden', s !== now));
  }
  function go(rule) {
    const next = byId[rule.to];
    if (!next || next === now) return;
    clearTimeout(timer);
    settle();
    const prev = now;
    now = next;
    if (reduced || rule.t === 'cut' || !rule.d) { settle(); wait(); return; }
    next.removeAttribute('hidden');
    const opt = { duration: rule.d, easing: rule.e === 'spring' ? SPRING : rule.e, fill: 'both' };
    if (rule.t === 'smart') morph(prev, next, opt, running);
    else running.push(next.animate({ opacity: [0, 1] }, opt), prev.animate({ opacity: [1, 0] }, opt));
    const mine = running;
    Promise.all(mine.map(a => a.finished)).then(() => {
      if (mine !== running) return;
      settle();
      wait();
    }, () => {});
  }
  function wait() {
    const { delay } = rules(now);
    if (delay && visible) timer = setTimeout(go, delay.w, delay);
  }
  const back = d => ({ to: first.dataset.v, t: 'smart', d, e: 'ease-out' });

  const start = rules(first);
  if ('auto' in cmp.dataset) { autoplay(); return; }
  if ('once' in cmp.dataset) { playOnce(); return; }
  if ('replay' in cmp.dataset) { replay(); return; }
  if ('step' in cmp.dataset) { // 여러 개가 순서대로 재생되는 묶음 (아래 sequence)
    cmp.addEventListener('step-play', () => { visible = true; go(start.click); });
    cmp.addEventListener('step-reset', () => { visible = false; clearTimeout(timer); now = first; settle(); });
    return;
  }

  // 스크롤로 화면에 들어올 때마다 재생하고, 보이는 동안 마지막 장면을 유지합니다.
  function replay() {
    const part = +cmp.dataset.replay || 0.9; // 이만큼 보이면 시작
    let played = false;
    new IntersectionObserver(([e]) => {
      if (e.intersectionRatio < part || played) return;
      played = visible = true;
      timer = setTimeout(go, 200, start.click);
    }, { threshold: part, rootMargin: '-7% 0px -12%' }).observe(cmp);
    // 화면에서 완전히 사라진 뒤에만 처음 장면으로 되돌립니다.
    new IntersectionObserver(([e]) => {
      if (e.isIntersecting || !played) return;
      played = visible = false;
      clearTimeout(timer);
      now = first;
      settle();
    }).observe(cmp);
  }

  // 화면에 들어오면 0.5초 뒤 한 번 재생하고 마지막 장면을 유지합니다.
  function playOnce() {
    const seen = new IntersectionObserver(([e]) => {
      if (e.intersectionRatio < 0.6) return;
      seen.disconnect();
      visible = true; // 도중에 스크롤해도 끝까지 재생
      timer = setTimeout(go, 500, start.click);
    }, { threshold: 0.6 });
    seen.observe(cmp);
    // 브라우저의 뒤로 가기로 돌아와도 처음부터 다시 재생합니다.
    addEventListener('pageshow', e => {
      if (!e.persisted) return;
      clearTimeout(timer);
      now = first;
      settle();
      seen.disconnect();
      seen.observe(cmp);
    });
  }

  // 타이틀: 화면에 들어오면 재생하고, 벗어나면 처음 장면으로 되돌립니다.
  function autoplay() {
    const rewind = () => { clearTimeout(timer); now = first; settle(); };
    const play = () => { rewind(); timer = setTimeout(go, 400, start.click); };
    new IntersectionObserver(([e]) => {
      if (e.intersectionRatio >= 0.2 && !visible) { visible = true; play(); }
      else if (e.intersectionRatio < 0.02 && visible) { visible = false; rewind(); }
    }, { threshold: [0, 0.02, 0.2], rootMargin: '-7% 0px 0px' }).observe(cmp);
    // 타이틀이 조금 보이는 상태에서 TOP을 눌러도 처음부터 재생합니다.
    document.querySelector('.top')?.addEventListener('click', () => { if (visible) play(); });
  }
  if (start.click) {
    const press = () => {
      const r = rules(now);
      if (r.click) go(r.click);
    };
    cmp.addEventListener('click', press);
    cmp.addEventListener('keydown', e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); press(); }
    });
  }
  if (start.hover) {
    cmp.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') go(start.hover); });
    cmp.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') go(back(start.hover.d)); });
    cmp.addEventListener('click', () => {
      if (matchMedia('(hover: none)').matches) go(now === first ? start.hover : back(200));
    });
  }
  // 자동으로 시작하는 애니메이션은 화면에 보일 때 재생합니다.
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && !started) { started = true; wait(); }
    else if (visible && !running.length) { clearTimeout(timer); wait(); }
  }, { threshold: 0.2 }).observe(cmp);
}
document.querySelectorAll('[data-cmp]').forEach(setup);

// 메인 타이틀은 이미지가 준비되면 시작합니다. (늦어도 2초 뒤)
const title = document.querySelector('.title');
if (title) {
  const ready = Promise.all([...title.querySelectorAll('img')].map(i => i.decode().catch(() => {})));
  Promise.race([ready, new Promise(r => setTimeout(r, 2000))]).then(() => title.classList.add('play'));
}

// 스크롤 다운: 스크롤한 만큼 화살표가 내려가며 사라지고, 맨 위로 오면 다시 나타납니다.
const cue = document.querySelector('.cue');
if (cue) {
  let queued = false;
  const update = () => {
    queued = false;
    const p = Math.min(1, Math.max(0, scrollY / (innerHeight * 0.3)));
    cue.style.setProperty('--p', p.toFixed(3));
    cue.classList.toggle('gone', p === 1);
  };
  addEventListener('scroll', () => { if (!queued) { queued = true; requestAnimationFrame(update); } }, { passive: true });
  update();
  cue.addEventListener('click', e => {
    e.preventDefault();
    document.getElementById('menu').scrollIntoView({ behavior: reduced ? 'auto' : 'smooth' });
  });
}

// 자간·행간(영문) 도입부: 좁게 → 넓게 → 알맞게. 글자, 막대, 숫자가 같은 값으로 움직입니다.
const hero = document.querySelector('.hero');
if (hero) {
  const SIZE = 300, LINE = 68, FIRST = 606;
  const letters = [...hero.querySelectorAll('.letter')], info = JSON.parse(hero.dataset.letters);
  const digits = JSON.parse(hero.dataset.digits);
  const gaps = hero.querySelectorAll('.gap'), bands = hero.querySelectorAll('.band'), lines = hero.querySelectorAll('.line');
  const ruler = hero.querySelector('.ruler');
  const u = v => (v / 19.2).toFixed(4) + 'cqw';
  const ease = t => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
  const part = (t, from, length) => ease(Math.min(1, Math.max(0, (t - from) / length)));
  const wave = (t, start, [tight, loose, best]) =>
    tight + (loose - tight) * part(t, start, 1150) + (best - loose) * part(t, start + 1250, 1000);

  const shown = new Map();
  function readout(name, text, state) {
    const key = text + state;
    if (shown.get(name) === key) return;
    shown.set(name, key);
    const box = hero.querySelector('.readout.' + name);
    let x = 0;
    box.querySelector('.num').innerHTML = [...text].map(c => {
      const [d, w] = digits[c], g = `<path d="${d}" transform="translate(${x})"/>`;
      x += w;
      return g;
    }).join('');
    box.querySelectorAll('.state').forEach(s => s.classList.toggle('on', s.classList.contains(state)));
  }

  function draw(tracking, leading, bars) {
    const last = info.length - 1, step = tracking * SIZE;
    const left = info[0][1], right = info[last][0] + last * step + info[last][2];
    const shift = 960 - (left + right) / 2;
    const at = info.map(([x], i) => shift + x + i * step);
    letters.forEach((el, i) => { el.style.transform = `translate3d(${u(at[i])}, 0, 0)`; });
    gaps.forEach((el, i) => {
      const from = at[i] + info[i][2], width = Math.max(0, at[i + 1] + info[i + 1][1] - from);
      el.style.transform = `translate3d(${u(from)}, 0, 0) scaleX(${(width / 192).toFixed(5)})`;
      el.style.opacity = bars;
    });
    ruler.style.transform = `translate3d(${u(shift + left)}, 0, 0) scaleX(${((right - left) / 192).toFixed(5)})`;
    lines.forEach((el, i) => { el.style.transform = `translate3d(0, ${u(FIRST + i * leading)}, 0)`; });
    bands.forEach((el, i) => {
      const top = FIRST + i * leading + LINE * 0.05, height = Math.max(0, leading - LINE * 0.77);
      el.style.transform = `translate3d(0, ${u(top)}, 0) scaleY(${(height / 96).toFixed(5)})`;
      el.style.opacity = 0.75 * bars;
    });
  }
  function frame(t) {
    const s = wave(t, 450, [-0.09, 0.1, 0.03]), l = wave(t, 1500, [42, 112, 84]);
    draw(s, l, 1);
    const word = (v, low, high) => (v < low ? 'tight' : v > high ? 'loose' : 'optimal');
    readout('spacing', Math.round(s * 100) + '%', word(s, 0.015, 0.045));
    readout('leading', String(Math.round(l)), word(l, 74, 94));
  }
  let raf = 0;
  const END = 3900;
  function play() {
    cancelAnimationFrame(raf);
    let begin;
    const tick = now => {
      begin ??= now;
      const t = now - begin;
      frame(Math.min(t, END));
      if (t < END) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
  }
  frame(reduced ? END : 0);
  if (!reduced) {
    let on = false;
    new IntersectionObserver(([e]) => {
      if (e.intersectionRatio >= 0.35 && !on) { on = true; play(); }
      else if (e.intersectionRatio < 0.02 && on) { on = false; cancelAnimationFrame(raf); frame(0); }
    }, { threshold: [0, 0.02, 0.35], rootMargin: '-7% 0px 0px' }).observe(hero);
    document.querySelector('.top')?.addEventListener('click', () => { if (on) play(); });
  }
  hero.frame = frame; // 화면 확인용
}

// 묶음이 화면에 들어오면 play, 모두 벗어나면 reset을 부릅니다.
function sequence(items, needed, play, reset) {
  const seen = new Map();
  let on = false;
  const io = new IntersectionObserver(list => {
    list.forEach(e => seen.set(e.target, e.intersectionRatio));
    if (!on && needed.every(el => (seen.get(el) ?? 0) >= 0.5)) { on = true; play(); }
    else if (on && items.every(el => !seen.get(el))) { on = false; reset(); }
  }, { threshold: [0, 0.01, 0.5] });
  items.forEach(el => io.observe(el));
}

// 비교 연구: 윤고딕과 노토산스를 번갈아 하나씩 보여 줍니다.
const steps = [...document.querySelectorAll('[data-step]')].sort((a, b) => a.dataset.step - b.dataset.step);
if (steps.length) {
  let timers = [];
  sequence(steps, steps.slice(0, 2),
    () => { timers = steps.map((el, i) => setTimeout(() => el.dispatchEvent(new Event('step-play')), 350 + i * 280)); },
    () => { timers.forEach(clearTimeout); steps.forEach(el => el.dispatchEvent(new Event('step-reset'))); });
}

// 설명글 네 개를 1번부터 빠르게 이어서 보여 줍니다.
const cascade = [...document.querySelectorAll('.cascade')];
if (cascade.length) {
  sequence(cascade, cascade.slice(0, 1),
    () => cascade.forEach(el => el.classList.add('play')),
    () => cascade.forEach(el => el.classList.remove('play')));
}

// 한 번 재생하고 유지하는 그래픽. 다른 페이지에 다녀오면 처음부터 다시 재생합니다.
const once = document.querySelectorAll('.once');
if (once.length) {
  const watch = new IntersectionObserver(list => list.forEach(e => {
    if (e.intersectionRatio < 0.35) return;
    e.target.classList.add('play');
    watch.unobserve(e.target);
  }), { threshold: 0.35 });
  const begin = () => once.forEach(el => { el.classList.remove('play'); watch.observe(el); });
  begin();
  // 사진이 열릴 때 끊기지 않도록 미리 풀어 둡니다.
  document.querySelectorAll('.process image').forEach(i => {
    const pre = new Image();
    pre.src = i.getAttribute('href');
    pre.decode().catch(() => {});
  });
  addEventListener('pageshow', e => { if (e.persisted) begin(); });
}

// 케이크는 화면에 들어오면 재생하고, 완전히 벗어나면 처음으로 되돌립니다.
const cake = document.querySelector('.cake');
if (cake) {
  new IntersectionObserver(([e]) => {
    if (e.intersectionRatio >= 0.6) cake.classList.add('play');
    else if (!e.isIntersecting) cake.classList.remove('play');
  }, { threshold: [0, 0.6] }).observe(cake);
}

// 타이핑: 커서가 깜빡이며 한 글자씩 입력됩니다.
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function type(el) {
  if (reduced) return;
  const text = el.querySelector('[aria-label]');
  const gl = glyphs(text), chars = [...text.getAttribute('aria-label')];
  const korean = /[가-힣]/.test(text.getAttribute('aria-label'));
  const dim = el.dataset.dim, full = gl[0].getAttribute('fill');
  const boxes = gl.map(g => ({ x: matrix(g).e + g.getBBox().x, w: g.getBBox().width }));
  const z = +gl[0].dataset.z, base = matrix(gl[0]).f;
  const cursor = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
  for (const [k, v] of Object.entries({ width: z * .045, height: z * .95, y: base - z * .8, x: boxes[0].x, fill: full, class: 'cursor' })) cursor.setAttribute(k, v);
  text.append(cursor);
  gl.forEach(g => { g.style.visibility = 'hidden'; g.style.transition = 'fill .35s'; });
  await new Promise(done => new IntersectionObserver((e, o) => {
    if (e.some(x => x.isIntersecting)) { o.disconnect(); done(); }
  }).observe(text));
  await sleep(700);
  let i = 0;
  for (const c of chars) {
    cursor.classList.add('busy');
    if (c === ' ') { // 단어가 끝나면 잠깐 숨을 고릅니다.
      cursor.setAttribute('x', boxes[i].x - z * .08);
      cursor.classList.remove('busy');
      await sleep(korean ? 420 : 240);
      if (dim) gl.slice(0, i).forEach(g => { g.style.fill = dim; });
      continue;
    }
    gl[i].style.visibility = '';
    cursor.setAttribute('x', boxes[i].x + boxes[i].w + z * .08);
    i++;
    await sleep((korean ? 190 : 75) + Math.random() * (korean ? 110 : 70));
  }
  cursor.classList.remove('busy');
  await sleep(350);
  gl.forEach(g => { g.style.fill = ''; });
  await sleep(2400);
  cursor.classList.add('gone');
}
document.querySelectorAll('[data-type]').forEach(type);

document.querySelectorAll('[data-poster]').forEach(el => {
  const box = document.getElementById(el.dataset.poster);
  const open = () => box.showModal();
  el.addEventListener('click', open);
  el.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); }
  });
  box.addEventListener('click', e => { if (!e.target.closest('svg')) box.close(); });
});

document.querySelector('.top')?.addEventListener('click', () => {
  scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
});
