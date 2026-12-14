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

// Las pantallas de nuestra interfaz (van en el hash: no se recarga nada al moverse).
function appRoute(hash) {
  var parts = String(hash || '').replace(/^#\/?/, '').split('/');
  if (parts[0] === 'buscar' && parts[1]) {
    var query = parts[1];
    try { query = decodeURIComponent(query); } catch (e) { /* se busca tal cual */ }
    return { view: 'search', query: query };
  }
  var slug = /^[a-z0-9][a-z0-9._-]*$/i.test(parts[1] || '') ? parts[1] : '';
  if (parts[0] === 'anime' && slug) return { view: 'anime', anime: slug };
  if (parts[0] === 'ver' && slug && /^\d+$/.test(parts[2] || '')) {
    return { view: 'episode', anime: slug, number: Number(parts[2]), auto: parts[3] === 'auto' };
  }
  return { view: 'home' };
}

// Servidores de un episodio, leídos del texto de la página (sus scripts no se ejecutan nunca).
function episodeSources(html, decode) {
  var frames = {};
  var re = /video\[(\d+)\]\s*=\s*'([^']*)'/g;
  var m;
  while ((m = re.exec(html))) frames[m[1]] = m[2];
  var players = [];
  (html.match(/<a\b[^>]*>/g) || []).forEach(function (tag) {
    var id = /data-id="(\d+)"/.exec(tag);
    var lang = /\blg_(\d+)/.exec(tag);
    if (id && lang) players.push({ lang: Number(lang[1]), html: frames[id[1]] || '' });
  });
  var servers = [];
  var list = /var servers\s*=\s*(\[[\s\S]*?\]);/.exec(html);
  try {
    JSON.parse(list[1]).forEach(function (s) {
      try {
        servers.push({ lang: Number(s.lang) || 1, url: String(decode(s.remote)).trim() });
      } catch (e) { /* entrada rara: se ignora */ }
    });
  } catch (e) { /* sin lista de servidores */ }
  return pickSources(players, servers);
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
    pickSources: pickSources, appRoute: appRoute, episodeSources: episodeSources, stripDebugger: stripDebugger, MIN_EPISODE: MIN_EPISODE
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
  DONE: 65376, CANCEL: 65385, PLAYPAUSE: 10252, PLAY: 415, PAUSE: 19, STOP: 413, FF: 417, RW: 412
};
var ARROWS = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };

function isShown(el) {
  var r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
}

function focusEl(el) {
  el.focus();
  // El marco va en una clase: no depende de que la ventana tenga el foco.
  var old = document.querySelector('.tv-on');
  if (old) old.classList.remove('tv-on');
  el.classList.add('tv-on');
  var href = el.getAttribute('href');
  if (href && !el.closest('.tv-bar')) focused[shownHash] = href; // «Inicio» no es donde se estaba
  var r = el.getBoundingClientRect();
  if (r.top < 40 || r.bottom > window.innerHeight - 40) {
    window.scrollBy(0, r.top + r.height / 2 - window.innerHeight / 2);
  }
}

function moveFocus(dir) {
  var all = Array.prototype.filter.call(document.querySelectorAll('#tv-app [data-tv]'), isShown);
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

// El teclado solo sale o se va si el campo recibe el foco otra vez.
function openKeyboard(input) {
  input.blur();
  input.readOnly = false;
  input.focus();
}

function closeKeyboard(input) {
  input.blur();
  input.focus();
}

function onSiteKey(e) {
  if (stageOpen()) return onStageKey(e);
  var active = document.activeElement;
  // El buscador es de solo lectura hasta que se pulsa OK: si no, la tele abre el teclado al pasar por él.
  var box = active && active.tagName === 'INPUT';
  var typing = box && !active.readOnly;
  // Cualquier tecla detiene la cuenta atrás; Atrás no hace nada más.
  if (cancelAutoPlay) {
    cancelAutoPlay();
    if (e.keyCode === KEY.BACK) return e.preventDefault();
  }
  if (e.keyCode === KEY.BACK || (typing && e.keyCode === KEY.CANCEL)) {
    e.preventDefault();
    if (typing) closeKeyboard(active);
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
  if (typing && (e.keyCode === KEY.ENTER || e.keyCode === KEY.DONE)) {
    e.preventDefault();
    search(active.value);
  } else if (box && !typing && e.keyCode === KEY.ENTER) {
    e.preventDefault();
    openKeyboard(active);
  } else if (dir) {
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
// Se reproduce con hls.js, como en la web de Desu: el reproductor HLS de la tele no lo arrancaba (ADR 0004).
// Versión fija y con huella: si cdnjs sirviera otra cosa, no se ejecuta.
var HLS_URL = 'https://cdnjs.cloudflare.com/ajax/libs/hls.js/1.5.20/hls.light.min.js';
var HLS_SRI = 'sha384-GMRZjjumhWPywgLYrubnh5qVhHY0BpD+pxIL57uwAenrOEYDLZ/z+8s/rFIjS+yO';
// La tele tiene poca memoria: se guarda poco vídeo por delante y por detrás.
var HLS_CONFIG = { maxBufferLength: 30, maxMaxBufferLength: 60, backBufferLength: 30, maxBufferSize: 40 * 1000 * 1000 };
var STAGE_CSS = [
  '#tv-stage{position:fixed;top:0;left:0;width:100vw;height:100vh;background:#000;z-index:2147483646}',
  '#tv-stage video{width:100%;height:100%;object-fit:contain;background:#000}',
  HUD_CSS
].join('\n');

var stage = null; // {root, url, key, onEnded, onFail, resume, watchdog, saver, retried, playing, video, hls, why, recoveries, lastError}

var hlsLoading;
// Siempre se resuelve: sin hls.js queda el reproductor del navegador.
function loadHls() {
  if (window.Hls) return window.Promise.resolve();
  if (!hlsLoading) {
    hlsLoading = new window.Promise(function (done) {
      var script = document.createElement('script');
      script.src = HLS_URL;
      script.integrity = HLS_SRI;
      script.crossOrigin = 'anonymous';
      script.onload = done;
      script.onerror = function () {
        hlsLoading = null; // la próxima vez se intenta de nuevo
        script.remove();
        done();
      };
      document.head.appendChild(script);
    });
  }
  return hlsLoading;
}

function stageOpen() {
  return !!stage;
}

function newVideo() {
  var s = stage;
  var video = document.createElement('video');
  // El segundo intento es un hls.js nuevo: el reproductor de la tele solo queda para cuando no hay hls.js.
  var useHls = !!window.Hls && window.Hls.isSupported();
  s.video = video;
  video.autoplay = true;
  // Los trozos vienen de otros dominios: Chromium actual solo los une pidiéndolos con CORS (el CDN
  // lo admite). El segundo intento va sin él, por si el reproductor de la tele no lo quiere así.
  if (!useHls && !s.retried) video.crossOrigin = 'anonymous';
  // Nada de saltar ni reproducir antes de tener datos: la tele se queda en negro.
  video.addEventListener('loadedmetadata', function () { if (stage === s) playVideo(video); });
  video.addEventListener('playing', function () {
    if (stage !== s || s.playing) return;
    s.playing = true;
    clearTimeout(s.watchdog);
    showHud(video.videoHeight + 'p · ' + (s.resume ? 'Sigues en ' + formatTime(s.resume) + ' · ' : '') + HELP);
    // Solo si se eligió "Seguir desde".
    if (s.resume && !useHls) video.currentTime = s.resume; // hls.js ya empieza ahí
    s.saver = rememberPosition(video, s.key);
  });
  video.addEventListener('ended', function () {
    if (stage !== s || !(video.duration >= MIN_EPISODE)) return;
    save(positionKey(s.key), 0);
    closeStage();
    s.onEnded();
  });
  video.addEventListener('error', function () {
    if (stage !== s || s.video !== video) return;
    addReason(s, (useHls ? 'hls' : 'tele') + ': error ' + (video.error ? video.error.code : '?'));
    // hls.js no escucha este error: sin recuperarlo, la imagen se quedaría congelada.
    if (s.playing) recoverStage(s, false);
    else retryStage();
  });
  if (useHls) attachHls(s, video);
  else video.src = s.url;
  return video;
}

function addReason(s, reason) {
  if (s.why.indexOf(reason) === -1) s.why.push(reason);
}

function attachHls(s, video) {
  var Hls = window.Hls;
  var config = { startPosition: s.resume || -1 };
  Object.keys(HLS_CONFIG).forEach(function (key) { config[key] = HLS_CONFIG[key]; });
  var hls = new Hls(config);
  s.hls = hls;
  hls.on(Hls.Events.ERROR, function (event, data) {
    if (stage !== s || s.hls !== hls || !data.fatal) return;
    addReason(s, 'hls: ' + data.details + (data.response && data.response.code ? ' ' + data.response.code : ''));
    if (!s.playing) return retryStage();
    // Ya se estaba viendo: un corte de red o un tropiezo del descodificador se recuperan solos.
    if (data.type === Hls.ErrorTypes.NETWORK_ERROR) return recoverStage(s, true);
    if (data.type === Hls.ErrorTypes.MEDIA_ERROR) return recoverStage(s, false);
    failStage(s);
  });
  hls.loadSource(s.url);
  hls.attachMedia(video);
}

// Hasta tres seguidos; tras medio minuto sin errores se vuelve a contar.
function recoverStage(s, network) {
  var now = Date.now();
  if (now - s.lastError > 30000) s.recoveries = 0;
  s.lastError = now;
  if (!s.hls || ++s.recoveries > 3) return failStage(s);
  if (network) return s.hls.startLoad();
  if (s.recoveries > 1) s.hls.swapAudioCodec(); // lo que aconseja hls.js si el primero no basta
  s.hls.recoverMediaError();
}

function failStage(s) {
  var why = s.why.join(' · ');
  closeStage();
  s.onFail(why);
}

// Un segundo intento con un <video> nuevo; luego se avisa y se ofrece otra cosa.
function retryStage() {
  var s = stage;
  clearTimeout(s.watchdog);
  if (s.retried) return failStage(s);
  s.retried = true;
  dropVideo(s);
  s.root.insertBefore(newVideo(), s.root.firstChild);
  s.watchdog = setTimeout(onStuck, 20000);
}

function onStuck() {
  addReason(stage, 'sin vídeo en 20 s');
  retryStage();
}

function dropVideo(s) {
  if (s.hls) {
    s.hls.destroy();
    s.hls = null;
  }
  var video = s.root.querySelector('video');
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
    onFail: options.onFail, retried: false, playing: false, why: [], recoveries: 0, lastError: 0
  };
  var old = document.getElementById('tv-hud');
  if (old) old.parentNode.removeChild(old);
  showHud('Cargando…  ·  Atrás: cancelar');
  clearTimeout(hudTimer); // se queda en pantalla hasta que haya vídeo
  // Si la dirección del vídeo no llega nunca, no dejar la pantalla en negro.
  var s = stage;
  s.watchdog = setTimeout(function () {
    addReason(s, 'Desu o hls.js no responden');
    failStage(s);
  }, 20000);
  return stage;
}

function startStage(s, url) {
  if (stage !== s) return; // se cerró mientras se pedía la dirección
  clearTimeout(s.watchdog);
  s.url = url;
  s.root.insertBefore(newVideo(), s.root.firstChild);
  s.watchdog = setTimeout(onStuck, 20000);
}

function closeStage() {
  var s = stage;
  if (!s) return;
  stage = null;
  clearTimeout(s.watchdog);
  clearInterval(s.saver);
  dropVideo(s);
  document.body.removeChild(s.root);
}

function onStageKey(e) {
  e.preventDefault();
  e.stopPropagation();
  if (e.keyCode === KEY.BACK || e.keyCode === KEY.STOP) return closeStage();
  var video = stage.root.querySelector('video');
  if (video && stage.playing) videoKey(video, e.keyCode);
}

// Nuestra interfaz para jkanime.net. Vive en una página de texto del mismo sitio (robots.txt), así que
// no se ejecuta ni un script de la web: ni anuncios ni trampas contra el depurador (ADR 0003).
var SITE = 'https://jkanime.net/';
var APP_PATH = '/robots.txt';
var THUMBS = 'https://cdn.jkdesa.com/assets/images/animes/video/image/';
var PER_PAGE = 16; // episodios por tramo, como los entrega la web

var SITE_CSS = [
  'html,body{margin:0;padding:0;background:#15171a;color:#fff;font-family:sans-serif}',
  '#tv-app{padding:24px 56px 80px}',
  '#tv-app h1{font-size:34px;margin:0 0 16px}',
  '#tv-app h2{font-size:26px;margin:24px 0 12px}',
  '#tv-app p{font-size:22px;line-height:1.4;max-width:1300px;color:#ccd}',
  '#tv-app a,#tv-app button,#tv-app input{font-size:22px;color:#fff;background:#24282d;border:0;border-radius:10px;outline:none;text-decoration:none;cursor:pointer}',
  '#tv-app .tv-on{box-shadow:0 0 0 5px #ffb300}',
  '#tv-app input{width:600px;padding:16px 22px;margin:0 16px 8px 0}',
  '.tv-bar a,.tv-bar button{display:inline-block;margin:0 16px 8px 0;padding:16px 26px}',
  '.tv-grid{display:flex;flex-wrap:wrap}',
  '.tv-grid a{display:block;width:420px;margin:0 22px 22px 0;padding:8px}',
  '.tv-grid img{display:block;width:100%;height:236px;object-fit:cover;border-radius:8px;margin-bottom:8px;background:#000}',
  '.tv-grid span{display:block;height:54px;overflow:hidden;line-height:27px}',
  '.tv-tall a{width:250px}',
  '.tv-tall img{height:352px}',
  '#tv-play,.tv-pages{display:flex;flex-wrap:wrap;margin:12px 0}',
  '#tv-play button,#tv-play a,.tv-pages button{margin:0 18px 18px 0;padding:22px 34px}',
  '#tv-play button[data-tv-first]{background:#c2410c;font-weight:bold}',
  '#tv-note{width:100%;font-size:26px;padding:10px 0}'
].join('\n');

var LANGS = { 2: 'Latino' };

var current = null; // episodio en pantalla: {anime, number, url, title, image}
var render = 0;     // cambia con cada pantalla: lo que llegue tarde de la anterior se descarta
var cache = {};
var focused = {};   // qué tarjeta estaba marcada en cada pantalla, para volver a ella
var shownHash = '';

function request(url, options) {
  options = options || {};
  options.credentials = 'same-origin';
  return window.fetch(url, options).then(function (r) {
    if (!r.ok) throw new Error(String(r.status));
    return r.text();
  });
}

function getPage(url) {
  if (cache[url]) return window.Promise.resolve(cache[url]);
  return request(url).then(function (html) {
    cache[url] = html;
    return html;
  });
}

function parse(html) {
  return new window.DOMParser().parseFromString(html, 'text/html');
}

function meta(doc, property) {
  var tag = doc.querySelector('meta[property="' + property + '"]');
  return tag ? tag.content : '';
}

function text(node) {
  return node ? node.textContent.trim() : '';
}

function el(tag, parent, content, className) {
  var node = document.createElement(tag);
  if (content) node.textContent = content;
  if (className) node.className = className;
  if (parent) parent.appendChild(node);
  return node;
}

function item(tag, parent, content) {
  var node = el(tag, parent, content);
  node.setAttribute('data-tv', ''); // OK lo pulsa nuestro código, no el navegador de la tele
  return node;
}

function card(parent, hash, image, label) {
  var link = item('a', parent);
  link.href = hash;
  if (/^https:\/\//.test(image || '')) {
    var img = el('img', link);
    img.alt = '';
    img.src = image;
  }
  el('span', link, label);
  return link;
}

function watchHash(anime, number) {
  return '#/ver/' + anime + '/' + number;
}

// Marca la tarjeta en la que se estaba o, si no, la primera.
// `leaveBar`: la lista acaba de llegar y el marco sigue en la barra de arriba solo porque no había otra cosa.
function focusStart(app, leaveBar) {
  var active = document.activeElement;
  if (active && active !== app && app.contains(active) && !(leaveBar && active.closest('.tv-bar'))) return;
  var wanted = focused[shownHash];
  var target = wanted && app.querySelector('a[href="' + wanted + '"]');
  target = target || app.querySelector('[data-tv-first]') || app.querySelector('.tv-grid a, #tv-play button') ||
    app.querySelector('[data-tv]');
  if (target) focusEl(target);
}

function searchBar(app, query) {
  var bar = el('div', app, '', 'tv-bar');
  if (window.location.hash.length > 2) item('a', bar, '⌂ Inicio').href = '#/';
  var input = item('input', bar);
  input.id = 'tv-search';
  input.placeholder = 'Buscar anime…';
  input.value = query || '';
  input.readOnly = true;
  input.onblur = function () { input.readOnly = true; };
}

function search(value) {
  var query = value.trim();
  if (query) window.location.hash = '#/buscar/' + encodeURIComponent(query);
}

function showRecent(app) {
  var list = cleanRecent(load('tv-recent', [])).slice(0, 4);
  if (!list.length) return;
  el('h2', app, 'Seguir viendo');
  var row = el('div', app, '', 'tv-grid');
  row.id = 'tv-recent';
  list.forEach(function (entry) {
    var episode = parseEpisode(entry.url);
    card(row, watchHash(episode.anime, episode.number), entry.image, entry.title + ' · Episodio ' + entry.number);
  });
}

function homeView(app) {
  searchBar(app);
  showRecent(app);
  el('h2', app, 'Últimos episodios');
  return getPage(SITE).then(function (html) {
    return function () {
      var grid = el('div', app, '', 'tv-grid');
      var links = parse(html).querySelectorAll('.dir1 a[href]');
      var count = 0;
      for (var i = 0; i < links.length && count < 24; i++) {
        var episode = parseEpisode(links[i].getAttribute('href'));
        if (!episode) continue;
        var img = links[i].querySelector('img');
        card(grid, watchHash(episode.anime, episode.number), img && img.getAttribute('src'),
          text(links[i].querySelector('h5')) + ' · ' + episode.number);
        count++;
      }
      if (!count) el('p', grid, 'No se han podido leer los episodios. Usa el buscador.');
    };
  });
}

function searchView(app, query) {
  searchBar(app, query);
  el('h2', app, 'Resultados de «' + query + '»');
  return getPage(SITE + 'buscar/' + encodeURIComponent(query.replace(/\s+/g, '_'))).then(function (html) {
    return function () {
      var grid = el('div', app, '', 'tv-grid tv-tall');
      var results = parse(html).querySelectorAll('.anime__item');
      for (var i = 0; i < results.length; i++) {
        var link = results[i].querySelector('a[href]');
        var slug = link && /jkanime\.net\/([a-z0-9._-]+)\/?$/i.exec(link.getAttribute('href'));
        if (!slug) continue;
        var pic = results[i].querySelector('[data-setbg]');
        card(grid, '#/anime/' + slug[1], pic && pic.getAttribute('data-setbg'), text(results[i].querySelector('h5')));
      }
      if (!grid.firstChild) el('p', grid, 'Sin resultados.');
    };
  });
}

function loadEpisodes(anime, id, token, page) {
  return request(SITE + 'ajax/episodes/' + id + '/' + page, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'X-Requested-With': 'XMLHttpRequest' },
    body: '_token=' + encodeURIComponent(token)
  }).then(JSON.parse);
}

function animeView(app, anime) {
  searchBar(app);
  // Sin caché: la clave de la página caduca con la sesión.
  return request(SITE + anime + '/').then(function (html) {
    return function () {
      var doc = parse(html);
      var id = /ajax\/episodes\/(\d+)/.exec(html);
      var token = doc.querySelector('meta[name="csrf-token"]');
      el('h1', app, text(doc.querySelector('.anime_info h3')) || anime);
      el('p', app, text(doc.querySelector('.anime_info p.scroll')).slice(0, 320));
      var pages = el('div', app, '', 'tv-pages');
      var grid = el('div', app, '', 'tv-grid');
      grid.id = 'tv-episodes';
      if (!id || !token) return el('p', grid, 'No se ha podido leer la lista de episodios.');
      var seen = cleanRecent(load('tv-recent', [])).filter(function (e) { return e.anime === anime; })[0];
      var wanted = 0;
      var first = true;
      var show = function (page) {
        var mine = wanted = page;
        var screen = render;
        return loadEpisodes(anime, id[1], token.content, page).then(function (result) {
          if (screen !== render || mine !== wanted) return;
          grid.textContent = '';
          result.data.forEach(function (e) {
            card(grid, watchHash(anime, e.number), e.image ? THUMBS + e.image : '', 'Episodio ' + e.number);
          });
          if (!pages.firstChild && result.total > PER_PAGE) {
            var add = function (n) {
              var last = Math.min(n * PER_PAGE, result.total);
              item('button', pages, ((n - 1) * PER_PAGE + 1) + ' - ' + last).onclick = function () { show(n); };
            };
            for (var n = 1; n <= Math.ceil(result.total / PER_PAGE); n++) add(n);
          }
          focusStart(app, first);
          first = false;
        }).catch(function () {
          if (screen === render) grid.textContent = 'No se ha podido cargar. Vuelve atrás y entra otra vez.';
        });
      };
      show(seen ? Math.ceil(seen.number / PER_PAGE) : 1);
    };
  });
}

function episodeView(app, route) {
  var url = SITE + route.anime + '/' + route.number + '/';
  searchBar(app);
  return getPage(url).then(function (html) {
    return function () {
      var doc = parse(html);
      current = {
        anime: route.anime, number: route.number, url: url, image: meta(doc, 'og:image'),
        title: meta(doc, 'og:title').replace(/\s+\d+\s+Sub Español.*$/i, '') || route.anime
      };
      nextPromise = null;
      el('h1', app, current.title + ' · Episodio ' + current.number);
      var sources = episodeSources(html, function (value) { return window.atob(value); });
      var panel = buildPlayPanel(app, sources);
      var list = item('a', panel, '☰ Todos los episodios');
      list.href = '#/anime/' + current.anime;
      if (!sources.length) say(panel, 'Este episodio no tiene ningún servidor que funcione aquí.');
      else if (route.auto) autoPlay(panel, sources);
    };
  });
}

function show() {
  var hash = window.location.hash;
  var route = appRoute(hash);
  var app = document.getElementById('tv-app');
  var screen = ++render;
  if (cancelAutoPlay) cancelAutoPlay();
  closeStage();
  current = null;
  shownHash = hash.replace(/\/auto$/, '');
  app.textContent = '';
  window.scrollTo(0, 0);
  var pending = el('p', null, 'Cargando…');
  var loading = route.view === 'search' ? searchView(app, route.query)
    : route.view === 'anime' ? animeView(app, route.anime)
      : route.view === 'episode' ? episodeView(app, route) : homeView(app);
  app.appendChild(pending);
  loading.then(function (fill) {
    if (screen !== render) return;
    app.removeChild(pending);
    fill();
    focusStart(app);
  }).catch(function () {
    if (screen !== render) return;
    pending.textContent = 'No se ha podido cargar. ';
    item('button', pending, 'Reintentar').onclick = show;
    focusStart(app);
  });
}

function say(panel, message) {
  var note = document.getElementById('tv-note');
  if (!note) note = el('div', panel);
  note.id = 'tv-note';
  note.textContent = message;
}

function playDesu(source, panel, resume) {
  // El motivo va en pantalla: en la tele no hay otra forma de saberlo (basta una foto).
  var fail = function (why) {
    say(panel, 'Desu no arranca (' + why + '). Prueba otra vez o elige MP4Upload.');
  };
  var s = openStage({ key: '/' + current.anime + '/' + current.number + '/', resume: resume, onFail: fail, onEnded: goToNext });
  var page = window.fetch(source.url, { credentials: 'include' }).then(function (response) {
    if (!response.ok) throw new Error('página de Desu: error ' + response.status);
    return response.text();
  });
  window.Promise.all([page, loadHls()])
    .then(function (results) {
      var url = streamUrl(results[0]);
      if (!url) throw new Error('página de Desu sin vídeo');
      if (!window.Hls) addReason(s, 'hls.js no carga');
      startStage(s, url);
    })
    .catch(function (error) {
      if (stage !== s) return;
      addReason(s, error.message);
      failStage(s);
    });
}

function addButton(panel, label, onClick) {
  var button = item('button', panel, label);
  button.type = 'button';
  button.addEventListener('click', function () {
    if (cancelAutoPlay) cancelAutoPlay();
    rememberEpisode();
    onClick();
  });
  return button;
}

function buildPlayPanel(app, sources) {
  var panel = el('div', app);
  panel.id = 'tv-play';
  var resume = resumeAt(load(positionKey('/' + current.anime + '/' + current.number + '/'), 0), NaN);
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
  if (chosen) chosen.setAttribute('data-tv-first', '');
  var screen = render;
  findNext(function (url) {
    if (screen !== render) return;
    var next = parseEpisode(url);
    item('a', panel, 'Siguiente episodio ▶▶').href = watchHash(next.anime, next.number);
  });
  return panel;
}

function rememberEpisode() {
  save('tv-recent', addRecent(cleanRecent(load('tv-recent', [])), {
    anime: current.anime, number: current.number, url: current.url,
    title: current.title, image: current.image, when: Date.now()
  }, 12));
}

var nextPromise;
// El siguiente puede no existir todavía (último emitido): la web responde 404.
function findNext(callback) {
  var url = nextEpisodeUrl(current.url);
  if (!nextPromise) {
    nextPromise = getPage(url).then(function () { return url; }).catch(function () { return ''; });
  }
  nextPromise.then(function (found) { if (found) callback(found); });
}

var cancelAutoPlay;
// Al acabar: cuenta atrás en la misma página y se abre el siguiente, que arranca solo.
function goToNext() {
  var panel = document.getElementById('tv-play');
  var screen = render;
  findNext(function (url) {
    if (screen !== render) return;
    var next = parseEpisode(url);
    var left = 8;
    var tick = function () {
      say(panel, 'Siguiente episodio en ' + left + ' s · cualquier tecla: cancelar');
      if (left-- <= 0) {
        cancelAutoPlay();
        window.location.replace(watchHash(next.anime, next.number) + '/auto');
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
  // Sin la marca, volver atrás a esta pantalla no arranca otra vez el vídeo.
  window.history.replaceState(null, '', watchHash(current.anime, current.number));
  if (sources[0].type !== 'desu') return;
  rememberEpisode();
  playDesu(sources[0], panel, 0);
}


function startSite() {
  // Cualquier otra página de la web ejecutaría sus anuncios: se corta y se va a la nuestra.
  if (window.location.pathname !== APP_PATH) {
    window.stop();
    window.location.replace(APP_PATH);
    return;
  }
  addStyle(SITE_CSS + '\n' + STAGE_CSS);
  document.addEventListener('keydown', onSiteKey, true);
  var ready = function () {
    document.body.textContent = '';
    el('div', document.body).id = 'tv-app';
    window.addEventListener('hashchange', show);
    show();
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
    startSite();
  } else {
    defuseDebuggerTraps();
    startPlayerPage(); // también en iframes: ahí puede estar el vídeo
  }
})();

})();
