const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const PROJECT = 'https://eldiuxxqqxjpwjtrxqfg.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVsZGl1eHhxcXhqcHdqdHJ4cWZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM1ODYwMjcsImV4cCI6MjA4OTE2MjAyN30.HX35eqm_x_Yz83gXEDZ9q8Bq9Qdwt1ZC2CgKh1NWLFA';
const ORIGIN = 'https://app.presentarstudio.com';
const TEMPLATE = path.join(process.cwd(), 'templates', 'tarjeta.html');

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, character =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[character])
  );
}

function publicImage(value) {
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url;
  } catch {
    // Public cards can have an embedded image instead of an HTTPS URL.
  }
  return null;
}

function socialImage(card) {
  const photo = publicImage(card.logo_url);
  if (photo?.origin === PROJECT && photo.pathname.startsWith('/storage/v1/object/public/')) {
    const version = createHash('sha256').update(card.logo_url).digest('hex').slice(0, 16);
    const query = new URLSearchParams({ slug: card.slug, mode: 'icon', size: '512', v: version });
    return { url: ORIGIN + '/api/tarjeta-pwa?' + query, png: true };
  }
  const remote = photo || publicImage(card.cover_url);
  return remote ? { url: remote.href, png: false } : { url: ORIGIN + '/assets/presentar-icon-512.png', png: true };
}

function socialMetadata(card, publicLink) {
  const title = [card.nombre, card.cargo].map(value => String(value || '').trim()).filter(Boolean)
    .join(' · ').slice(0, 140) || 'PresentAR';
  const description = String(card.tagline || card.about || (card.empresa ? 'Tarjeta digital de ' + card.empresa : 'Tarjeta digital PresentAR'))
    .replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim().slice(0, 220) || 'Tarjeta digital PresentAR';
  const preferred = card.alias_publico
    ? '/t/' + encodeURIComponent(card.alias_publico)
    : '/tarjeta.html?' + new URLSearchParams({ slug: card.slug });
  const canonical = ORIGIN + (publicLink ? '/compartir/' + encodeURIComponent(card.slug) : preferred);
  const image = socialImage(card);
  return [
    '<title>' + escapeHtml(title) + '</title>',
    '<meta name="description" content="' + escapeHtml(description) + '">',
    '<meta property="og:type" content="website">',
    '<meta property="og:site_name" content="PresentAR">',
    '<meta property="og:title" content="' + escapeHtml(title) + '">',
    '<meta property="og:description" content="' + escapeHtml(description) + '">',
    '<meta property="og:url" content="' + escapeHtml(canonical) + '">',
    '<meta property="og:image" content="' + escapeHtml(image.url) + '">',
    ...(image.png ? [
      '<meta property="og:image:type" content="image/png">',
      '<meta property="og:image:width" content="512">',
      '<meta property="og:image:height" content="512">',
    ] : []),
    '<meta property="og:image:alt" content="' + escapeHtml(card.nombre || 'PresentAR') + '">',
    '<meta name="twitter:card" content="summary">',
    '<link rel="canonical" href="' + escapeHtml(canonical) + '">',
  ].join('\n');
}

async function findCard(alias, slug) {
  const query = new URLSearchParams({
    activa: 'eq.true',
    select: 'slug,alias_publico,nombre,cargo,empresa,tagline,about,logo_url,cover_url',
    limit: '1',
  });
  query.set(alias ? 'alias_publico' : 'slug', 'eq.' + (alias || slug));
  const headers = { apikey: ANON, Authorization: 'Bearer ' + ANON };
  const signal = AbortSignal.timeout(3000);
  const response = await fetch(PROJECT + '/rest/v1/tarjetas?' + query, {headers,signal});
  if (!response.ok) return null;
  const [card] = await response.json();
  if(card||!alias)return card;
  const previous=await fetch(PROJECT + '/rest/v1/rpc/presentar_resolver_alias_anterior',{
    method:'POST', headers:{...headers,'Content-Type':'application/json'}, signal,
    body:JSON.stringify({p_alias:alias}),
  });
  const oldSlug=previous.ok?await previous.json():null;
  if(typeof oldSlug!=='string')return null;
  query.delete('alias_publico');
  query.set('slug','eq.'+oldSlug);
  const current=await fetch(PROJECT+'/rest/v1/tarjetas?'+query,{headers,signal});
  return current.ok?(await current.json())[0]:null;
}

module.exports = async (req, res) => {
  if (!['GET', 'HEAD'].includes(req.method)) return res.status(405).end();
  const sharing = req.query.share === '1';
  const publicLink = sharing && req.query.publicLink === '1';
  const alias = sharing && !publicLink ? req.query.alias : undefined;
  const slug = req.query.slug ?? (sharing ? 'maf-argentina' : undefined);
  if (alias !== undefined ? typeof alias !== 'string' || !/^[a-z0-9-]{1,120}$/.test(alias)
    : typeof slug !== 'string' || !slug || slug.length > 200 || /[\x00-\x1f/\\]/.test(slug)) {
    return res.status(400).send('Tarjeta inválida');
  }

  let template;
  try {
    template = fs.readFileSync(TEMPLATE, 'utf8');
  } catch {
    return res.status(503).send('No pudimos abrir la tarjeta. Volvé a intentar.');
  }
  if (sharing && req.query.preview !== 'draft') {
    try {
      const card = await findCard(alias, slug);
      if (card) {
        const marker = /<!-- presentar-card-meta -->[\s\S]*?<!-- \/presentar-card-meta -->/;
        template = template.replace(marker, () => socialMetadata(card, publicLink));
      }
    } catch {
      // The public card can still load without crawler metadata.
    }
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  return res.status(200).send(template);
};
