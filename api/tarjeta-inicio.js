const fs = require('node:fs');
const path = require('node:path');
const {html,webUrl} = require('../assets/presentar-card-settings.js');
const PROJECT = 'https://eldiuxxqqxjpwjtrxqfg.supabase.co';
const ANON = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImVsZGl1eHhxcXhqcHdqdHJ4cWZnIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzM1ODYwMjcsImV4cCI6MjA4OTE2MjAyN30.HX35eqm_x_Yz83gXEDZ9q8Bq9Qdwt1ZC2CgKh1NWLFA';
const ORIGIN = 'https://app.presentarstudio.com';

function previewMetadata(card) {
  const title = [card.nombre,card.cargo].map(value=>String(value||'').trim()).filter(Boolean).join(' · ').slice(0,140) || 'PresentAR';
  const description = String(card.tagline || card.about || (card.empresa ? 'Tarjeta digital de '+card.empresa : 'Tarjeta digital PresentAR'))
    .replace(/<[^>]*>/g,'').replace(/\s+/g,' ').trim().slice(0,220);
  const image = [card.logo_url,card.cover_url].map(value=>webUrl(value)).find(url=>url.startsWith('https://')) || ORIGIN+'/assets/presentar-icon-512.png';
  const canonical = card.alias_publico
    ? ORIGIN+'/t/'+encodeURIComponent(card.alias_publico)
    : ORIGIN+'/tarjeta.html?'+new URLSearchParams({slug:card.slug});
  return [
    '<title>'+html(title)+'</title>',
    '<meta name="description" content="'+html(description)+'">',
    '<meta property="og:type" content="website">',
    '<meta property="og:title" content="'+html(title)+'">',
    '<meta property="og:description" content="'+html(description)+'">',
    '<meta property="og:url" content="'+html(canonical)+'">',
    '<meta property="og:image" content="'+html(image)+'">',
    '<meta property="og:image:alt" content="'+html(card.nombre || 'PresentAR')+'">',
    '<meta name="twitter:card" content="summary_large_image">',
    '<link rel="canonical" href="'+html(canonical)+'">'
  ].join('\n');
}

module.exports = async (req,res) => {
  if (!['GET','HEAD'].includes(req.method)) return res.status(405).end();
  const alias=req.query.alias;
  const slug=req.query.slug ?? 'maf-argentina';
  if ((alias!==undefined && (typeof alias!=='string' || !/^[a-z0-9-]{1,120}$/.test(alias))) ||
      (alias===undefined && (typeof slug!=='string' || !slug || slug.length>200 || /[\x00-\x1f/\\]/.test(slug)))) {
    return res.status(400).send('Tarjeta inválida');
  }
  let template;
  try {
    template=fs.readFileSync(path.join(process.cwd(),'tarjeta.html'),'utf8');
  } catch {
    return res.status(503).send('No pudimos abrir la tarjeta. Volvé a intentar.');
  }
  if(req.query.preview!=='draft'){
    try{
      const query=new URLSearchParams({activa:'eq.true',select:'slug,alias_publico,nombre,cargo,empresa,tagline,about,logo_url,cover_url',limit:'1'});
      query.set(alias?'alias_publico':'slug','eq.'+(alias||slug));
      const lookup=await fetch(PROJECT+'/rest/v1/tarjetas?'+query,{
        headers:{apikey:ANON,Authorization:'Bearer '+ANON},signal:AbortSignal.timeout(2500)
      });
      const [card]=lookup.ok?await lookup.json():[];
      if(card)template=template.replace(/<!-- presentar-card-meta -->[\s\S]*?<!-- \/presentar-card-meta -->/,()=>previewMetadata(card));
    }catch{
      // The browser can still load the card if preview metadata is temporarily unavailable.
    }
  }
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  return req.method==='HEAD'?res.status(200).end():res.status(200).send(template);
};
