const { createHash, createPrivateKey, createPublicKey, sign, verify } = require('node:crypto');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const base = '/demo-empresas';
const cookieName = 'presentar_demo_session';
const cookieScope = `Path=${base}; HttpOnly; Secure; SameSite=Strict`;
const lifetime = 8 * 60 * 60;
const username = 'gerencia@horizonte.example';
const publicKey = createPublicKey({
  key: Buffer.from('MCowBQYDK2VwAyEAmzvkTeYr6oWWooX9XZfAfy6OykDLDJWo0A6kyhmRP1M', 'base64url'), type: 'spki', format: 'der'
});

const company = 'Horizonte Proyectos';
const team = [
  { id: 'camila', nombre: 'Camila Torres', cargo: 'Desarrollo comercial', initials: 'CT' },
  { id: 'martin', nombre: 'Martín Ríos', cargo: 'Asesor comercial', initials: 'MR' },
  { id: 'lucia', nombre: 'Lucía Vega', cargo: 'Ejecutiva de cuentas', initials: 'LV' },
  { id: 'nicolas', nombre: 'Nicolás Costa', cargo: 'Atención a empresas', initials: 'NC' }
];

function demoPrivateKey(password) {
  const seed = createHash('sha256').update('PresentAR demo empresas v1\0').update(password).digest();
  return createPrivateKey({
    key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]),
    type: 'pkcs8', format: 'der'
  });
}

function sessionCookie(password) {
  const key = demoPrivateKey(password);
  if (!createPublicKey(key).equals(publicKey)) return null;
  const expires = String(Math.floor(Date.now() / 1000) + lifetime);
  const signature = sign(null, Buffer.from(expires), key).toString('base64url');
  return `${cookieName}=${expires}.${signature}; Max-Age=${lifetime}; ${cookieScope}`;
}

function hasDemoSession(request) {
  const token = (request.headers.cookie || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1) || '';
  if (!/^\d{10,11}\.[\w-]{86}$/.test(token)) return false;
  const [expires, signature] = token.split('.');
  if (Number(expires) <= Math.floor(Date.now() / 1000)) return false;
  return verify(null, Buffer.from(expires), publicKey, Buffer.from(signature, 'base64url'));
}

const chevrons = '<svg width="34" height="18" viewBox="0 0 34 18" aria-hidden="true"><path d="M2 2l7 7-7 7M13 2l7 7-7 7M24 2l7 7-7 7" fill="none" stroke="#a8d400" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const logo = '<div class="logo">' + chevrons + '<span>Present<b>AR</b></span></div>';

function shell(title, content) {
  return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} · PresentAR</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=DM+Sans:wght@400;500;700;800&display=swap">
<link rel="stylesheet" href="/css/empresas.css">
<style>
.demo-page{display:grid;min-height:100vh;place-items:center;padding:24px}
.demo-card{width:min(100%,470px);padding:clamp(24px,6vw,42px);gap:20px}
.demo-card form{display:grid;gap:14px;margin:0}
.demo-card .h1{font-size:32px}
.demo-card .logo{margin-bottom:3px}
.demo-card p{line-height:1.5}
.demo-error{color:#9b1c10}
.demo-person{margin-top:8px;gap:14px}
.demo-person .avatar{background:#e9e4ff;width:56px;height:56px}
</style>
</head>
<body class="demo-page">
${content}
</body>
</html>`;
}

function loginPage(showError) {
  return shell('Demo de Empresas', `<main class="card demo-card">
  ${logo}
  <header><p class="eyebrow">Demo de PresentAR Empresas</p><h1 class="h1">${company}</h1></header>
  <p class="lead">Recorré el panel de una empresa ficticia, con su equipo, cartera y agenda comercial.</p>
  <form method="post" action="${base}">
    <label class="field">Usuario<input type="email" name="usuario" autocomplete="username" maxlength="120" required></label>
    <label class="field">Contraseña<input type="password" name="clave" autocomplete="current-password" maxlength="128" required></label>
    ${showError ? '<p role="alert" class="demo-error">Revisá el usuario y la contraseña de la demo.</p>' : ''}
    <button class="btn btn-dark" type="submit">Entrar a la demo</button>
  </form>
</main>`);
}

function cardPage(person) {
  return shell('Tarjeta de demostración', `<main class="card demo-card">
  ${logo}
  <div class="person demo-person">
    <div class="avatar" aria-hidden="true">${person.initials}</div>
    <div><h1 class="h2">${person.nombre}</h1><p class="lead">${person.cargo}</p></div>
  </div>
  <p>${company} · Tarjeta de demostración</p>
  <a class="btn btn-dark" href="${base}/panel#vendedor/${person.id}">Ver perfil comercial</a>
</main>`);
}

function demoPanel() {
  const html = readFileSync(join(process.cwd(), 'empresas.html'), 'utf8');
  return html
    .replace('<title>', '<title>Demo · ')
    .replace('href="css/empresas.css"', 'href="/css/empresas.css"')
    .replace('<button class="btn btn-outline btn-sm" type="button" data-action="logout" style="margin-top:auto">Cerrar sesión</button>', '')
    .replace('    <!-- ===== RESUMEN ===== -->', '<div class="row-between" style="padding:10px 14px;background:#f1edff;border-radius:12px"><p class="small" style="color:#4a2fd6">Demostración · Los datos y los cambios son ficticios.</p><button class="btn btn-outline btn-sm" type="button" data-action="logout">Salir de la demo</button></div>')
    .replace('<a class="btn btn-sm" style="background:#fff;color:var(--ink)" data-bind-href="vEditUrl" href="#">Editar tarjeta</a>', '<a data-bind-href="vEditUrl" hidden></a>')
    .replace('<script src="supabase.js"></script>', '')
    .replace('<script src="js/config.js"></script>', '')
    .replace('<script src="js/api.js"></script>', `<script id="demo-equipo" type="application/json">${JSON.stringify({ company, team })}</script>\n<script src="/js/demo-empresas.js"></script>`)
    .replace('src="js/app.js"', 'src="/js/app.js"')
    .replace('src="js/seguimiento.js"', 'src="/js/seguimiento.js"');
}

function redirect(response, path) {
  return response.status(303).setHeader('Location', path).end();
}

function render(response, page, status = 200) {
  return response.status(status).setHeader('Content-Type', 'text/html; charset=utf-8').send(page);
}

module.exports = (request, response) => {
  response.setHeader('Cache-Control', 'private, no-store');
  response.setHeader('X-Robots-Tag', 'noindex, nofollow');
  response.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
  const view = request.query.view || 'login';

  if (request.method === 'POST' && (view === 'login' || view === 'salir')) {
    const origin = request.headers.origin;
    if (origin && origin !== 'https://' + request.headers.host) return response.status(403).end();
    if (view === 'salir') {
      response.setHeader('Set-Cookie', `${cookieName}=; Max-Age=0; ${cookieScope}`);
      return redirect(response, base);
    }
    const body = typeof request.body === 'string'
      ? Object.fromEntries(new URLSearchParams(request.body)) : request.body;
    const password = body?.clave;
    const cookie = typeof body?.usuario === 'string' && body.usuario.toLowerCase() === username && typeof password === 'string'
      && password.length <= 128 ? sessionCookie(password) : null;
    if (!cookie) return render(response, loginPage(true), 401);
    response.setHeader('Set-Cookie', cookie);
    return redirect(response, base + '/panel');
  }

  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return response.status(405).setHeader('Allow', 'GET, HEAD, POST').end();
  }
  if (view === 'login') {
    return hasDemoSession(request) ? redirect(response, base + '/panel') : render(response, loginPage(false));
  }
  if (!hasDemoSession(request)) return redirect(response, base);
  if (view === 'panel') return render(response, demoPanel());
  if (view === 'tarjeta') {
    const person = team.find(member => member.id === request.query.perfil);
    if (person) return render(response, cardPage(person));
  }
  return response.status(404).end();
};
