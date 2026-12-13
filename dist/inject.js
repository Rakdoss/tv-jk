// Generado por scripts/build.js: no editar.
(function () {
// TizenBrew puede registrar el script varias veces: solo debe actuar una.
if (window.__jkTv) return;
window.__jkTv = true;
var module; // evita que core.js exporte en el navegador
// Lógica pura (sin DOM): se prueba con node. ES5 porque las teles viejas usan Chromium 47.
var SITE_HOST = /^(www\.)?jkanime\.net$/i;
var LOCAL_HOST = /^(127\.0\.0\.1|localhost)?$/i;

// Lista blanca: la web mete anuncios desde dominios que cambian cada semana.
var SCRIPT_CDNS = ['https://cdn.jkdesa.com', 'https://cdnjs.cloudflare.com', 'https://cdn.jsdelivr.net',
  // los del reproductor de reserva (MP4Upload)
  'https://ssl.p.jwpcdn.com', 'https://content.jwplatform.com', 'https://cdn.jwplayer.com'];

function pageKind(hostname) {
  if (LOCAL_HOST.test(hostname)) return 'tizenbrew';
  return SITE_HOST.test(hostname) ? 'site' : 'player';
}

function buildCsp(kind) {
  // En la web sobran todos los iframes: el vídeo es nuestro y el resto son anuncios.
  var frames = kind === 'site' ? "; frame-src 'none'" : '';
  return "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob: " + SCRIPT_CDNS.join(' ') +
    "; object-src 'none'" + frames;
}

// Quita la orden `debugger` sin romper `x.debugger` ni `{debugger: 1}`.
function stripDebugger(code) {
  return code.replace(/(^|[^.\w$])debugger\b(?!\s*:)/g, '$1');
}

// rects: {left, top, width, height}. Devuelve el índice del mejor vecino en esa dirección, o -1.
function pickNext(current, rects, dir) {
  var horizontal = dir === 'left' || dir === 'right';
  var sign = dir === 'left' || dir === 'up' ? -1 : 1;
  var best = -1;
  var bestScore = Infinity;
  var cx = current.left + current.width / 2;
  var cy = current.top + current.height / 2;
  for (var i = 0; i < rects.length; i++) {
    var r = rects[i];
    var dx = r.left + r.width / 2 - cx;
    var dy = r.top + r.height / 2 - cy;
    var main = (horizontal ? dx : dy) * sign;
    if (main <= 1) continue;
    // Hueco lateral entre bordes: 0 si se solapan en la otra dirección.
    var gap = horizontal
      ? Math.max(0, r.top - (current.top + current.height), current.top - (r.top + r.height))
      : Math.max(0, r.left - (current.left + current.width), current.left - (r.left + r.width));
    var off = Math.abs(horizontal ? dy : dx);
    var score = main + gap * 5 + off * 0.3;
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

function formatTime(seconds) {
  if (!isFinite(seconds) || seconds < 0) return '--:--';
  var s = Math.floor(seconds);
  var h = Math.floor(s / 3600);
  var m = Math.floor((s % 3600) / 60);
  var two = function (n) { return (n < 10 ? '0' : '') + n; };
  return (h ? h + ':' + two(m) : m) + ':' + two(s % 60);
}

// Lo corto no cuenta como episodio (anuncios o vídeos rotos).
var MIN_EPISODE = 120;

// Minuto en el que retomar: ni el principio ni los créditos finales.
function resumeAt(saved, duration) {
  if (!(saved > 30)) return 0;
  if (isFinite(duration) && duration - saved < 90) return 0;
  return saved;
}

// Qué guardar mientras se ve: el minuto, 0 para olvidarlo (créditos) o null para no tocar lo guardado.
function positionToSave(time, duration) {
  if (!(duration >= MIN_EPISODE) || !(time > 30)) return null;
  return resumeAt(time, duration);
}

// video[i] de la página: '<iframe ... src="https://jkanime.net/jkplayer/um?e=...">'.
// Devuelve la dirección del reproductor propio de la web (Desu o Magi), o ''.
function desuPlayerUrl(html) {
  var m = /src="(https:\/\/jkanime\.net\/jkplayer\/umv?\?[^"]+)"/.exec(html || '');
  return m ? m[1] : '';
}

// La dirección del vídeo escrita en la página del reproductor.
function streamUrl(html) {
  var m = /https:\/\/[^"'\s<>\\]+\.m3u8(\?[^"'\s<>\\]*)?/.exec(html || '');
  return m ? m[0] : '';
}

// Entradas de `var servers`: la dirección va en base64 (se decodifica fuera).
function isMp4upload(url) {
  return /^https:\/\/(www\.)?mp4upload\.com\/embed-[a-z0-9]+\.html$/i.test(url || '');
}

// Lo que se puede ofrecer, mejor primero. players: [{lang, html}]; servers: [{lang, name, url}].
// Por idioma: Desu (la mayor resolución de la web) y MP4Upload de reserva.
function pickSources(players, servers) {
  var langs = [];
  var desu = {};
  var mp4 = {};
  var seen = function (lang) { if (langs.indexOf(lang) === -1) langs.push(lang); };
  players.forEach(function (p) {
    var url = desuPlayerUrl(p.html);
    if (!url || desu[p.lang]) return;
    desu[p.lang] = url;
    seen(p.lang);
  });
  servers.forEach(function (s) {
    if (!isMp4upload(s.url) || mp4[s.lang]) return;
    mp4[s.lang] = s.url;
    seen(s.lang);
  });
  // 1 es japonés subtitulado: va primero.
  langs.sort(function (a, b) { return a - b; });
  var out = [];
  langs.forEach(function (lang) {
    if (desu[lang]) out.push({ lang: lang, type: 'desu', url: desu[lang] });
  });
  langs.forEach(function (lang) {
    if (mp4[lang]) out.push({ lang: lang, type: 'mp4upload', url: mp4[lang] });
  });
  return out;
}

var EPISODE_URL = /^https:\/\/(?:www\.)?jkanime\.net\/([a-z0-9._-]+)\/(\d+)\/?$/i;

// '.../naruto/12/' -> {anime: 'naruto', number: 12}
function parseEpisode(url) {
  var m = EPISODE_URL.exec(String(url || '').split(/[?#]/)[0]);
  return m ? { anime: m[1], number: Number(m[2]) } : null;
}

function nextEpisodeUrl(url) {
  var episode = parseEpisode(url);
  return episode ? 'https://jkanime.net/' + episode.anime + '/' + (episode.number + 1) + '/' : '';
}

// Lo leído del almacén puede estar corrupto: solo episodios de la web.
function cleanRecent(list) {
  if (!Array.isArray(list)) return [];
  return list.filter(function (e) { return e && parseEpisode(e.url); });
}

// Lista de "Seguir viendo": una entrada por serie, la más reciente delante.
function addRecent(list, entry, max) {
  return [entry].concat(list.filter(function (e) { return e && e.anime !== entry.anime; })).slice(0, max);
}

if (typeof module !== 'undefined') {
  module.exports = {
    pageKind: pageKind, buildCsp: buildCsp, pickNext: pickNext, formatTime: formatTime,
    resumeAt: resumeAt, positionToSave: positionToSave, parseEpisode: parseEpisode,
    nextEpisodeUrl: nextEpisodeUrl, addRecent: addRecent, cleanRecent: cleanRecent,
    desuPlayerUrl: desuPlayerUrl, streamUrl: streamUrl, isMp4upload: isMp4upload,
    pickSources: pickSources, stripDebugger: stripDebugger, MIN_EPISODE: MIN_EPISODE
  };
}

// Anti-anuncios. Debe ejecutarse antes que los scripts de la página.
function whenExists(selector, callback) {
  var found = document.querySelector(selector);
  if (found) return callback(found);
  var observer = new MutationObserver(function () {
    var node = document.querySelector(selector);
    if (!node) return;
    observer.disconnect();
    callback(node);
  });
  observer.observe(document, { childList: true, subtree: true });
}

function addStyle(css) {
  whenExists('head', function (head) {
    var style = document.createElement('style');
    style.textContent = css;
    head.appendChild(style);
  });
}

function opensWindow(link) {
  var target = link && link.getAttribute('target');
  return !!target && !/^_(self|top|parent)$/i.test(target);
}

function blockPopups() {
  // Devolver un objeto falso evita errores en los scripts que usan la ventana abierta.
  var fakeOpen = function () {
    return { closed: false, focus: function () {}, blur: function () {}, close: function () {}, location: {} };
  };
  // Con getter y setter vacío la página no puede recuperarlo, y asignarlo no da error.
  var lockOpen = function (win) {
    var own = Object.getOwnPropertyDescriptor(win, 'open');
    if (own && own.get && !own.configurable) return; // ya bloqueada
    Object.defineProperty(win, 'open', { get: function () { return fakeOpen; }, set: function () {} });
  };
  lockOpen(window);
  // Un marco vacío recién creado trae su propio `open` sin tocar: se bloquea al pedir su ventana.
  var frameWindow = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'contentWindow');
  if (frameWindow && frameWindow.configurable) {
    Object.defineProperty(HTMLIFrameElement.prototype, 'contentWindow', {
      configurable: true,
      get: function () {
        var win = frameWindow.get.call(this);
        try {
          if (win) lockOpen(win);
        } catch (e) { /* de otro dominio o ya bloqueada */ }
        return win;
      }
    });
  }
  window.alert = function () {};
  window.confirm = function () { return false; };
  document.addEventListener('click', function (e) {
    if (e.target && e.target.closest && opensWindow(e.target.closest('a[target]'))) e.preventDefault();
  }, true);
  // Un enlace que no está en el documento no pasa por el listener anterior.
  var click = HTMLElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (!opensWindow(this)) click.call(this);
  };
  var dispatch = EventTarget.prototype.dispatchEvent;
  HTMLAnchorElement.prototype.dispatchEvent = function (event) {
    if (event && event.type === 'click' && opensWindow(this)) return false;
    return dispatch.call(this, event);
  };
}

// Los marcos visibles de la web son anuncios (alguno tapa la pantalla y se muestra con !important, así
// que ocultarlo no basta). Los escondidos se dejan: la web usa uno para cargar la lista de episodios.
function removeFrames() {
  var sweep = function () {
    var frames = document.querySelectorAll('iframe');
    for (var i = frames.length - 1; i >= 0; i--) {
      if (frames[i].style.display !== 'none') frames[i].parentNode.removeChild(frames[i]);
    }
  };
  new MutationObserver(sweep).observe(document, { childList: true, subtree: true });
  sweep();
}

function enforceCsp(kind) {
  whenExists('head', function (head) {
    var meta = document.createElement('meta');
    meta.httpEquiv = 'Content-Security-Policy';
    meta.content = buildCsp(kind);
    head.insertBefore(meta, head.firstChild);
  });
}

// Algunos reproductores llevan un script que ejecuta `debugger` cada 100 ms. TizenBrew tiene el depurador activo y
// no reanuda: la tele se quedaría congelada.
function removeDebugger(node) {
  var clean = stripDebugger(node.textContent);
  if (clean !== node.textContent) node.textContent = clean;
}

// node: lo que se va a meter en parent (un script, un trozo con scripts o el texto de un script).
function cleanScripts(parent, node) {
  if (!node) return;
  if (parent && parent.nodeName === 'SCRIPT') return removeDebugger(node);
  if (node.nodeName === 'SCRIPT') {
    if (!node.src) removeDebugger(node);
  } else if (node.querySelectorAll) {
    var scripts = node.querySelectorAll('script');
    for (var i = 0; i < scripts.length; i++) if (!scripts[i].src) removeDebugger(scripts[i]);
  }
}

function defuseDebuggerTraps() {
  // Un script añadido con código se ejecuta dentro de la propia llamada: hay que limpiarlo antes.
  ['appendChild', 'insertBefore', 'replaceChild'].forEach(function (name) {
    var insert = Node.prototype[name];
    Node.prototype[name] = function (node) {
      cleanScripts(this, node);
      return insert.apply(this, arguments);
    };
  });
  // Los escritos en el HTML: el navegador avisa al observador antes de ejecutar cada uno.
  new MutationObserver(function (records) {
    for (var i = 0; i < records.length; i++) {
      for (var j = 0; j < records[i].addedNodes.length; j++) {
        var node = records[i].addedNodes[j];
        var script = node.nodeName === 'SCRIPT' ? node : node.parentNode;
        if (script && script.nodeName === 'SCRIPT' && !script.src) removeDebugger(script);
      }
    }
  }).observe(document, { childList: true, subtree: true });
}

// Lo que se recuerda entre visitas. Cada dominio tiene su propio almacén: el minuto lo guarda el
// reproductor (por vídeo) y la web guarda qué episodios se han abierto.
function load(key, fallback) {
  try {
    var value = JSON.parse(window.localStorage.getItem(key));
    return value === null ? fallback : value;
  } catch (e) {
    return fallback;
  }
}

function save(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (e) { /* sin sitio o almacén bloqueado: se sigue sin recordar */ }
}

// Mando a distancia: mover el foco con las flechas (el navegador de la tele no lo hace solo).
var KEY = {
  LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13, BACK: 10009, ESC: 27,
  PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412
};
var ARROWS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
var FOCUSABLE = 'a[href], button, input:not([type=hidden]), select, textarea, [data-tv]';

function isShown(el) {
  var r = el.getBoundingClientRect();
  if (r.width < 4 || r.height < 4) return false;
  var middle = r.left + r.width / 2; // las diapositivas apartadas asoman por un borde
  if (middle < 0 || middle > window.innerWidth) return false;
  // Menús y avisos cerrados siguen en la página, transparentes por un contenedor.
  for (var box = el.parentNode; box && box !== document.body; box = box.parentNode) {
    if (box.nodeType === 1 && window.getComputedStyle(box).opacity === '0') return false;
  }
  var style = window.getComputedStyle(el);
  return style.visibility !== 'hidden' && style.opacity !== '0';
}

function focusEl(el) {
  el.focus();
  var r = el.getBoundingClientRect();
  if (r.top < 120 || r.bottom > window.innerHeight - 60) {
    window.scrollBy(0, r.top + r.height / 2 - window.innerHeight / 2);
  }
}

// Marco sobre el elemento seleccionado.
function drawRing() {
  var el = document.activeElement;
  var ring = document.getElementById('tv-ring');
  if (!el || el === document.body || el === document.documentElement) {
    if (ring) ring.style.display = 'none';
    return;
  }
  if (!ring) {
    if (!document.body) return;
    ring = document.createElement('div');
    ring.id = 'tv-ring';
    document.body.appendChild(ring);
  }
  var r = el.getBoundingClientRect();
  ring.style.cssText = 'display:block;left:' + (r.left - 6) + 'px;top:' + (r.top - 6) + 'px;width:' +
    (r.width + 12) + 'px;height:' + (r.height + 12) + 'px';
}

function followFocus() {
  // En el turno siguiente: durante focusout todavía no hay nuevo elemento activo.
  var later = function () { setTimeout(drawRing, 0); };
  document.addEventListener('focusin', later, true);
  document.addEventListener('focusout', later, true);
  window.addEventListener('scroll', drawRing, true);
  window.addEventListener('resize', drawRing);
  window.addEventListener('load', later);
  // Las imágenes que cargan y el texto que aparece mueven lo seleccionado sin avisar.
  setInterval(drawRing, 500);
  later();
}

// Las tarjetas de la página, sea cual sea: ahí se quiere estar, no en los menús.
var CONTENT = '#tv-recent a, .dir1 .card a, .anime__item a, .custom_item2 a, #episodes-content a';

function focusContent() {
  var first = Array.prototype.filter.call(document.querySelectorAll(CONTENT), isShown)[0];
  if (first) focusEl(first);
  return !!first;
}

// Al abrir una página se marca la primera tarjeta, para ver desde el principio dónde se está.
function focusContentSoon() {
  var tries = 10; // algunas listas las pinta la web más tarde
  var timer = setInterval(function () {
    var idle = !document.activeElement || document.activeElement === document.body;
    if (!idle || focusContent() || !--tries) clearInterval(timer);
  }, 500);
}

function moveFocus(dir) {
  // El menú lateral está pegado al borde: desde él, derecha entra en el contenido.
  var here = document.activeElement;
  if (dir === 'right' && here && here.closest && here.closest('.mobile-bottom-nav') && focusContent()) return;
  var all = Array.prototype.filter.call(document.querySelectorAll(FOCUSABLE), isShown);
  var active = document.activeElement;
  if (!active || all.indexOf(active) === -1) {
    var first = document.querySelector('[data-tv-first]') || all[0];
    if (first) focusEl(first);
    return;
  }
  var others = all.filter(function (el) { return el !== active; });
  var index = pickNext(active.getBoundingClientRect(), others.map(function (el) {
    return el.getBoundingClientRect();
  }), dir);
  if (index >= 0) focusEl(others[index]);
  else if (dir === 'up' || dir === 'down') window.scrollBy(0, dir === 'up' ? -300 : 300);
}

function onSiteKey(e) {
  if (stageOpen()) return onStageKey(e);
  var active = document.activeElement;
  var typing = active && active.tagName === 'INPUT';
  // Cualquier tecla detiene la cuenta atrás; Atrás no hace nada más.
  if (cancelAutoPlay) {
    cancelAutoPlay();
    if (e.keyCode === KEY.BACK) return e.preventDefault();
  }
  if (e.keyCode === KEY.BACK) {
    e.preventDefault();
    if (typing) active.blur();
    else window.history.back();
    return;
  }
  if (e.keyCode === KEY.PLAY || e.keyCode === KEY.PLAYPAUSE) {
    // ▶ del mando en un episodio: el servidor elegido o, si no, el primero.
    var play = document.querySelector('#tv-play button:focus') || document.querySelector('#tv-play button');
    if (play) {
      e.preventDefault();
      play.click();
    }
    return;
  }
  var dir = ARROWS[e.keyCode];
  if (dir) {
    // Dentro de un campo con texto, izquierda/derecha mueven el cursor.
    if (typing && active.value && (dir === 'left' || dir === 'right')) return;
    e.preventDefault();
    e.stopPropagation();
    moveFocus(dir);
  } else if (e.keyCode === KEY.ENTER && active && active.hasAttribute('data-tv')) {
    e.preventDefault();
    active.click();
  }
}

// El vídeo: mando, aviso en pantalla y minuto. Vale para nuestro <video> (Desu) y para la
// página de MP4Upload.
var PLAYER_CSS = [
  'html,body{background:#000 !important;overflow:hidden !important}',
  'video{position:fixed !important;top:0 !important;left:0 !important;width:100vw !important;height:100vh !important;max-width:none !important;max-height:none !important;object-fit:contain;background:#000;z-index:2147483646 !important;visibility:visible !important;opacity:1 !important;display:block !important}'
].join('\n');
var HUD_CSS = '#tv-hud{position:fixed;left:4%;right:4%;bottom:6%;padding:18px 28px;font:28px sans-serif;color:#fff;background:rgba(0,0,0,.75);border-radius:10px;z-index:2147483647;text-align:center}';
// En orden de preferencia: querySelector con comas elegiría el primero del documento (en JW, "retroceder").
var PLAY_BUTTONS = ['.vjs-big-play-button', '.jw-display-icon-display', '.plyr__control--overlaid',
  'button[aria-label*="Play"]', 'button[aria-label*="play"]'];
var HELP = 'OK: pausa · ◀▶ 10 s · ▲▼ 85 s · Atrás: salir';

var hudTimer;
function showHud(text) {
  var hud = document.getElementById('tv-hud');
  if (!hud) {
    hud = document.createElement('div');
    hud.id = 'tv-hud';
    (document.getElementById('tv-stage') || document.body || document.documentElement).appendChild(hud);
  }
  hud.textContent = text;
  hud.style.display = 'block';
  clearTimeout(hudTimer);
  hudTimer = setTimeout(function () { hud.style.display = 'none'; }, 4000);
}

function mainVideo() {
  return document.querySelector('#tv-stage video') || document.querySelector('video');
}

function status(video) {
  return (video.paused ? '❚❚  ' : '▶  ') + formatTime(video.currentTime) + ' / ' + formatTime(video.duration);
}

function playVideo(video) {
  var promise = video.play();
  if (promise && promise.catch) promise.catch(function () {});
}

function tryPlay() {
  var video = mainVideo();
  if (video && video.currentSrc) return playVideo(video);
  // Muchos reproductores no cargan el vídeo hasta que se pulsa su botón.
  for (var i = 0; i < PLAY_BUTTONS.length; i++) {
    var button = document.querySelector(PLAY_BUTTONS[i]);
    if (button) return button.click();
  }
}

// key: la dirección del episodio (Desu) o la ruta del vídeo (MP4Upload).
function positionKey(key) {
  return 'tv-pos:' + key;
}

function rememberPosition(video, key) {
  return setInterval(function () {
    var at = positionToSave(video.currentTime, video.duration);
    if (!video.paused && at !== null) save(positionKey(key), at);
  }, 5000);
}

function seek(video, delta) {
  var end = isFinite(video.duration) ? video.duration : video.currentTime + delta;
  video.currentTime = Math.max(0, Math.min(end, video.currentTime + delta));
}

// Teclas comunes mientras hay vídeo. Atrás lo trata quien llama.
function videoKey(video, code) {
  if (code === KEY.ENTER || code === KEY.PLAYPAUSE) {
    if (video.paused) playVideo(video);
    else video.pause();
  } else if (code === KEY.PLAY) playVideo(video);
  else if (code === KEY.PAUSE) video.pause();
  else if (code === KEY.LEFT) seek(video, -10);
  else if (code === KEY.RIGHT) seek(video, 10);
  else if (code === KEY.RW || code === KEY.DOWN) seek(video, -85);
  else if (code === KEY.FF || code === KEY.UP) seek(video, 85); // 85 s = un opening
  showHud(status(video));
}

// Se guarda antes de que la página pueda sustituirlo.
var nativeBack = typeof window !== 'undefined' && window.history.back.bind(window.history);

// Página de reserva (MP4Upload): solo el vídeo.
function startPlayerPage() {
  addStyle(PLAYER_CSS + '\n' + HUD_CSS);
  window.addEventListener('keydown', function (e) {
    e.preventDefault();
    e.stopPropagation();
    if (e.keyCode === KEY.BACK || e.keyCode === KEY.STOP) return nativeBack();
    var video = mainVideo();
    if (!video || !video.currentSrc) return tryPlay();
    videoKey(video, e.keyCode);
  }, true);
  var attempts = 0;
  var timer = setInterval(function () {
    var video = mainVideo();
    if (video && !video.paused && video.currentTime > 0) {
      clearInterval(timer);
      showHud(video.videoHeight + 'p · ' + HELP);
      return;
    }
    if (++attempts > 20) {
      clearInterval(timer);
      if (video || window === window.top) showHud('No arranca: pulsa OK, o Atrás y elige otra opción');
      return;
    }
    tryPlay();
  }, 1000);
}

// El vídeo de Desu a pantalla completa, encima de la ficha del episodio (ADR 0001).
var STAGE_CSS = [
  '#tv-stage{position:fixed;top:0;left:0;width:100vw;height:100vh;background:#000;z-index:2147483646}',
  '#tv-stage video{width:100%;height:100%;object-fit:contain;background:#000}',
  HUD_CSS
].join('\n');

var stage = null; // {root, url, key, onEnded, onFail, resume, watchdog, saver, retried, playing}

function stageOpen() {
  return !!stage;
}

function newVideo() {
  var s = stage;
  var video = document.createElement('video');
  video.autoplay = true;
  // Los trozos vienen de otros dominios: Chromium actual solo los une pidiéndolos con CORS (el CDN
  // lo admite). El segundo intento va sin él, por si el reproductor de la tele no lo quiere así.
  if (!s.retried) video.crossOrigin = 'anonymous';
  // Nada de saltar ni reproducir antes de tener datos: la tele se queda en negro.
  video.addEventListener('loadedmetadata', function () { if (stage === s) playVideo(video); });
  video.addEventListener('playing', function () {
    if (stage !== s || s.playing) return;
    s.playing = true;
    clearTimeout(s.watchdog);
    showHud(video.videoHeight + 'p · ' + (s.resume ? 'Sigues en ' + formatTime(s.resume) + ' · ' : '') + HELP);
    // Solo si se eligió "Seguir desde".
    if (s.resume) video.currentTime = s.resume;
    s.saver = rememberPosition(video, s.key);
  });
  video.addEventListener('ended', function () {
    if (stage !== s || !(video.duration >= MIN_EPISODE)) return;
    save(positionKey(s.key), 0);
    closeStage();
    s.onEnded();
  });
  video.addEventListener('error', function () { if (stage === s && !s.playing) retryStage(); });
  video.src = s.url;
  return video;
}

// Un segundo intento con un <video> nuevo; luego se avisa y se ofrece otra cosa.
function retryStage() {
  var s = stage;
  clearTimeout(s.watchdog);
  if (s.retried) {
    closeStage();
    s.onFail();
    return;
  }
  s.retried = true;
  dropVideo(s.root.querySelector('video'));
  s.root.insertBefore(newVideo(), s.root.firstChild);
  s.watchdog = setTimeout(retryStage, 20000);
}

function dropVideo(video) {
  if (!video) return;
  video.pause();
  video.removeAttribute('src');
  video.load();
  video.parentNode.removeChild(video);
}

// options: {key, resume, onEnded, onFail}. La dirección llega después con startStage.
function openStage(options) {
  var root = document.createElement('div');
  root.id = 'tv-stage';
  document.body.appendChild(root);
  stage = {
    root: root, key: options.key, resume: options.resume, onEnded: options.onEnded,
    onFail: options.onFail, retried: false, playing: false
  };
  var old = document.getElementById('tv-hud');
  if (old) old.parentNode.removeChild(old);
  showHud('Cargando…  ·  Atrás: cancelar');
  clearTimeout(hudTimer); // se queda en pantalla hasta que haya vídeo
  // Si la dirección del vídeo no llega nunca, no dejar la pantalla en negro.
  var s = stage;
  s.watchdog = setTimeout(function () {
    closeStage();
    s.onFail();
  }, 20000);
  return stage;
}

function startStage(s, url) {
  if (stage !== s) return; // se cerró mientras se pedía la dirección
  clearTimeout(s.watchdog);
  s.url = url;
  s.root.insertBefore(newVideo(), s.root.firstChild);
  s.watchdog = setTimeout(retryStage, 20000);
}

function closeStage() {
  var s = stage;
  if (!s) return;
  stage = null;
  clearTimeout(s.watchdog);
  clearInterval(s.saver);
  dropVideo(s.root.querySelector('video'));
  document.body.removeChild(s.root);
}

function onStageKey(e) {
  e.preventDefault();
  e.stopPropagation();
  if (e.keyCode === KEY.BACK || e.keyCode === KEY.STOP) return closeStage();
  var video = stage.root.querySelector('video');
  if (video && stage.playing) videoKey(video, e.keyCode);
}

// jkanime.net: limpiar, hacer manejable desde el sofá y ver a la máxima resolución.
var SITE_CSS = [
  // El contorno del navegador no se ve en las tarjetas: el marco lo dibuja #tv-ring.
  '*:focus{outline:none !important}',
  '#tv-ring{position:fixed;display:none;pointer-events:none;border:5px solid #ffb300;border-radius:10px;box-sizing:border-box;box-shadow:0 0 0 2px #000,0 0 18px 4px rgba(255,179,0,.7);z-index:2147483645}',
  'iframe,ins,.adsbygoogle,#jk_thread,.download,#adangle-pop-iframe-container{display:none !important}',
  '#tv-play{display:flex;flex-wrap:wrap;justify-content:center;padding:40px 10px;background:#111;margin-bottom:16px}',
  '#tv-play button,#tv-play a,.tv-pages button{margin:10px;padding:22px 34px;font-size:24px;color:#fff;background:#24282d;border:0;border-radius:8px;cursor:pointer}',
  '#tv-play button[data-tv-first]{background:#c2410c;font-weight:bold}',
  '.tv-pages{display:flex;flex-wrap:wrap;width:100%}',
  '.tv-pages button{padding:14px 22px;font-size:20px}',
  '#tv-recent{margin:20px auto;max-width:1200px;padding:0 15px}',
  '#tv-recent h2{font-size:26px;color:#fff;background:#24282d;padding:8px 12px;border-radius:8px;display:inline-block}',
  '#tv-recent div{display:flex;flex-wrap:wrap}',
  '#tv-recent a{display:block;width:220px;margin:0 16px 16px 0;padding:8px;background:#24282d;border-radius:8px;color:#fff;font-size:18px}',
  '#tv-recent img{display:block;width:100%;height:124px;object-fit:cover;border-radius:6px;margin-bottom:8px}',
  '#tv-note{width:100%;text-align:center;font-size:26px;color:#fff;padding:10px 0}'
].join('\n');

var LANGS = { 2: 'Latino' };

// `video` y `servers` son las variables globales de la página de episodio.
function pageSources() {
  var frames = window.video || [];
  var anchors = document.querySelectorAll('.bg-servers a[data-id]');
  var players = Array.prototype.map.call(anchors, function (a) {
    var lang = /lg_(\d+)/.exec(a.className);
    return { lang: lang ? Number(lang[1]) : 1, html: String(frames[Number(a.getAttribute('data-id'))] || '') };
  });
  var servers = (window.servers || []).map(function (s) {
    var url = '';
    try {
      url = window.atob(s.remote).trim();
    } catch (e) { /* entrada rara: se ignora */ }
    return { lang: Number(s.lang) || 1, url: url };
  });
  return pickSources(players, servers);
}

function episodeUrl() {
  return window.location.href.split(/[?#]/)[0];
}

function say(panel, text) {
  var note = document.getElementById('tv-note');
  if (!note) {
    note = document.createElement('div');
    note.id = 'tv-note';
    panel.appendChild(note);
  }
  note.textContent = text;
}

function playDesu(source, panel, resume) {
  var fail = function () {
    say(panel, 'Desu no arranca. Prueba otra vez o elige MP4Upload.');
  };
  var s = openStage({ key: window.location.pathname, resume: resume, onFail: fail, onEnded: goToNext });
  window.fetch(source.url, { credentials: 'include' })
    .then(function (response) { return response.ok ? response.text() : ''; })
    .then(function (html) {
      var url = streamUrl(html);
      if (url) return startStage(s, url);
      if (stage !== s) return;
      closeStage();
      fail();
    })
    .catch(function () {
      if (stage !== s) return;
      closeStage();
      fail();
    });
}

function addButton(panel, text, onClick) {
  var button = document.createElement('button');
  button.type = 'button';
  button.textContent = text;
  button.setAttribute('data-tv', ''); // OK lo pulsa nuestro código, no el navegador de la tele
  button.addEventListener('click', function () {
    if (cancelAutoPlay) cancelAutoPlay();
    rememberEpisode();
    onClick();
  });
  panel.appendChild(button);
  return button;
}

function buildPlayPanel(box, sources) {
  var panel = document.createElement('div');
  panel.id = 'tv-play';
  var resume = resumeAt(load(positionKey(window.location.pathname), 0), NaN);
  var first = null;
  var chosen = null;
  sources.forEach(function (source) {
    var label = (LANGS[source.lang] ? LANGS[source.lang] + ' · ' : '') +
      (source.type === 'desu' ? 'máxima calidad' : 'reserva MP4Upload');
    var button = addButton(panel, '▶ ' + (first ? '' : 'Reproducir · ') + label, function () {
      if (source.type === 'desu') playDesu(source, panel, 0);
      else window.location.href = source.url;
    });
    if (first) return;
    first = chosen = button;
    if (resume && source.type === 'desu') {
      chosen = addButton(panel, '⏵ Seguir desde ' + formatTime(resume), function () { playDesu(source, panel, resume); });
    }
  });
  box.parentNode.insertBefore(panel, box);
  chosen.setAttribute('data-tv-first', '');
  focusEl(chosen);
  findNext(function (url) {
    var link = document.createElement('a');
    link.href = url;
    link.textContent = 'Siguiente episodio ▶▶';
    link.setAttribute('data-tv', '');
    panel.appendChild(link);
  });
  return panel;
}

// El hueco donde la web carga su reproductor (sus marcos ya los borra removeFrames).
function hideSitePlayers(box) {
  box.style.display = 'none';
  var tabs = document.querySelector('.bg-servers');
  var toggle = document.querySelector('.btnservers');
  if (tabs) tabs.parentNode.style.display = 'none';
  if (toggle) toggle.style.display = 'none';
}

function meta(property) {
  var tag = document.querySelector('meta[property="' + property + '"]');
  return tag ? tag.content : '';
}

function rememberEpisode() {
  var url = episodeUrl();
  var episode = parseEpisode(url);
  if (!episode) return;
  var title = meta('og:title').replace(/\s+\d+\s+Sub Español.*$/i, '');
  save('tv-recent', addRecent(cleanRecent(load('tv-recent', [])), {
    anime: episode.anime, number: episode.number, url: url,
    title: title || episode.anime, image: meta('og:image'), when: Date.now()
  }, 12));
}

var nextPromise;
// El siguiente puede no existir todavía (último emitido): la web responde 404.
function findNext(callback) {
  var url = nextEpisodeUrl(episodeUrl());
  if (!nextPromise) {
    nextPromise = url && window.fetch
      ? window.fetch(url).then(function (r) { return r.ok ? url : ''; }).catch(function () { return ''; })
      : window.Promise.resolve('');
  }
  nextPromise.then(function (found) { if (found) callback(found); });
}

var cancelAutoPlay;
// Al acabar: cuenta atrás en la misma página y se abre el siguiente, que arranca solo.
function goToNext() {
  var panel = document.getElementById('tv-play');
  findNext(function (url) {
    var left = 8;
    var tick = function () {
      say(panel, 'Siguiente episodio en ' + left + ' s · cualquier tecla: cancelar');
      if (left-- <= 0) {
        cancelAutoPlay();
        window.location.replace(url + '#tv-auto');
      }
    };
    var timer = setInterval(tick, 1000);
    cancelAutoPlay = function () {
      clearInterval(timer);
      say(panel, '');
      cancelAutoPlay = null;
    };
    tick();
  });
}

function autoPlay(panel, sources) {
  if (window.location.hash !== '#tv-auto') return;
  // Sin la marca, volver atrás a esta página no vuelve a arrancar el vídeo.
  window.history.replaceState(null, '', window.location.pathname);
  if (sources[0].type !== 'desu') return;
  rememberEpisode();
  playDesu(sources[0], panel, 0);
}

function showRecent() {
  var list = cleanRecent(load('tv-recent', []));
  var header = document.querySelector('header');
  if (!list.length || !header || document.getElementById('tv-recent')) return;
  var section = document.createElement('section');
  section.id = 'tv-recent';
  var heading = document.createElement('h2');
  heading.textContent = 'Seguir viendo';
  var row = document.createElement('div');
  list.slice(0, 5).forEach(function (entry) {
    var link = document.createElement('a');
    link.href = entry.url;
    if (/^https:\/\//.test(entry.image || '')) {
      var image = document.createElement('img');
      image.src = entry.image;
      image.alt = '';
      link.appendChild(image);
    }
    link.appendChild(document.createTextNode(entry.title + ' · Episodio ' + entry.number));
    row.appendChild(link);
  });
  section.appendChild(heading);
  section.appendChild(row);
  // Dentro del contenido, que ya deja sitio a la cabecera fija y al menú lateral.
  var content = document.querySelector('.page-content');
  if (content) content.insertBefore(section, content.firstChild);
  else header.parentNode.insertBefore(section, header.nextSibling);
  if (row.firstChild) row.firstChild.setAttribute('data-tv-first', '');
}

// El desplegable de tramos de episodios no se puede manejar con el mando: se ponen botones.
function episodePages() {
  var select = document.querySelector('select.anime__pagination');
  if (!select) return;
  var row;
  var build = function () {
    if (select.options.length < 2 || row) return;
    row = document.createElement('div');
    row.className = 'tv-pages';
    Array.prototype.forEach.call(select.options, function (option) {
      var button = document.createElement('button');
      button.type = 'button';
      button.textContent = option.textContent.trim();
      button.setAttribute('data-tv', '');
      button.addEventListener('click', function () {
        select.value = option.value;
        if (window.jQuery) window.jQuery(select).trigger('change');
      });
      row.appendChild(button);
    });
    select.parentNode.insertBefore(row, select);
    select.style.display = 'none';
    var fancy = select.parentNode.querySelector('.nice-select');
    if (fancy) fancy.style.display = 'none';
  };
  new MutationObserver(build).observe(select, { childList: true });
  build();
}

function startSite() {
  addStyle(SITE_CSS + '\n' + STAGE_CSS);
  document.addEventListener('keydown', onSiteKey, true);
  followFocus();
  var ready = function () {
    if (window.location.pathname === '/') showRecent();
    episodePages();
    var box = document.getElementById('video_box');
    if (!box || !parseEpisode(episodeUrl())) return focusContentSoon();
    var sources = pageSources();
    if (!sources.length) return; // sin nada nuestro que ofrecer: se deja la página como está
    hideSitePlayers(box);
    autoPlay(buildPlayPanel(box, sources), sources);
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ready);
  else ready();
}

(function start() {
  var kind = pageKind(window.location.hostname);
  if (kind === 'tizenbrew') {
    // Un iframe sin dominio (about:blank) también puede abrir ventanas.
    if (window !== window.top && !window.location.hostname) blockPopups();
    return;
  }
  blockPopups();
  enforceCsp(kind);
  if (kind === 'site') {
    if (window !== window.top) return;
    removeFrames();
    startSite();
  } else {
    defuseDebuggerTraps();
    startPlayerPage(); // también en iframes: ahí puede estar el vídeo
  }
})();

})();
