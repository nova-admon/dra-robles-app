/* Asistente Dra. Robles — chat tipo WhatsApp. Habla con: Google Drive, Google Calendar y el asistente (Claude). */
(() => {
  'use strict';
  const C = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);
  const SCOPES = 'https://www.googleapis.com/auth/drive https://www.googleapis.com/auth/calendar email';
  const LS = { chat: 'dr_chat', queue: 'dr_queue', draft: 'dr_draft', tok: 'dr_tok', dict: 'dr_dict' };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  let chat = load(LS.chat, []);          // mensajes visibles
  let queue = load(LS.queue, []);        // historias pendientes de guardar en Drive
  let draft = load(LS.draft, null);      // {historia, saved:{folderId,ids}|null}
  let dictado = load(LS.dict, []);       // textos dictados desde el último guardado (respaldo)
  let token = null, tokenExp = 0, tokenClient = null, userEmail = '';
  let cache = { folders: null, foldersAt: 0, events: null, eventsAt: 0 };

  window.addEventListener('error', (e) => { try { add('sys', 'Error: ' + e.message); } catch { } });
  window.addEventListener('unhandledrejection', (e) => { try { add('sys', 'Error: ' + ((e.reason && e.reason.message) || e.reason)); } catch { } });

  /* ---------- UI ---------- */
  const fmtT = (ts) => new Date(ts).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
  function persistChat() { chat = chat.slice(-200); save(LS.chat, chat); }
  function add(role, text, extra = {}) {
    const m = { id: uid(), role, text, ts: Date.now(), ...extra };
    chat.push(m); persistChat(); render(m); return m;
  }
  function el(m) {
    const d = document.createElement('div'); d.id = 'm' + m.id;
    d.className = 'm ' + (m.role === 'card' ? 'card' : m.role);
    if (m.role === 'card') { d.innerHTML = cardHtml(m); }
    else d.innerHTML = esc(m.text) + (m.role === 'sys' ? '' : `<span class="t">${fmtT(m.ts)}${m.failed ? ' ⚠️ no enviado' : ''}</span>`);
    return d;
  }
  function render(m) { const c = $('chat'); c.appendChild(el(m)); c.scrollTop = c.scrollHeight; wire(m); }
  function rerender(m) { const old = $('m' + m.id); if (old) { old.replaceWith(el(m)); wire(m); } persistChat(); }
  function renderAll() { $('chat').innerHTML = ''; chat.forEach((m) => { $('chat').appendChild(el(m)); wire(m); }); $('chat').scrollTop = 1e9; }
  function setPend() { const n = queue.length; $('btnPend').classList.toggle('hidden', !n); $('pendN').textContent = n; }

  /* ---------- Tarjetas ---------- */
  function histPreview(h) {
    const t = h.tutor || {}, p = h.paciente || {}, ex = h.examen || {};
    const rows = Historia.EXAM_ROWS.filter(([k]) => ex[k] && (ex[k].od || ex[k].os))
      .map(([k, l]) => `<tr><td>${esc(l)}</td><td>${esc(ex[k].od)}</td><td>${esc(ex[k].os)}</td></tr>`).join('');
    const meds = (h.tratamiento || []).map((x) => `<li>${esc(x.medicamento)} — ${esc(x.ojo)} — ${esc(x.dosis)} — ${esc(x.duracion)}</li>`).join('');
    return `<p><b>${esc(p.nombre)} ${esc(Historia.apellidoTutor(h))}</b> · ${esc(p.especie)} ${esc(p.raza)} ${esc(p.edad)}</p>
      <p>Tutor: ${esc(t.nombre)} ${t.telefono ? '· ' + esc(t.telefono) : ''}</p><p>${esc(h.tipo)} · ${esc(Historia.fechaLarga(h.fecha))}</p>
      <details><summary>Ver historia completa</summary>
      <p><b>Anamnesis</b><br>${esc(h.anamnesis).replace(/\n/g, '<br>')}</p>
      <table><tr><th>Prueba</th><th>OD</th><th>OS</th></tr>${rows}</table>
      <p><b>Diagnóstico</b><br>${esc(h.diagnostico).replace(/\n/g, '<br>')}</p><p><b>Tratamiento</b></p><ul>${meds}</ul>
      ${h.tratamiento_oral ? `<p><b>Tratamiento oral</b><br>${esc(h.tratamiento_oral).replace(/\n/g, '<br>')}</p>` : ''}<p><b>Plan</b><br>${esc(h.plan).replace(/\n/g, '<br>')}</p><p><b>Observaciones</b><br>${esc(h.observaciones).replace(/\n/g, '<br>')}</p></details>`;
  }
  function citaResumen(d) {
    return `<p><b>${esc(d.tutor)}</b> · ${esc(d.paciente)} (${esc(d.especie)} ${esc(d.raza)} ${esc(d.edad)})</p>
      <p>${esc(d.inicio ? fmtLarga(d.inicio) : '')} · ${esc(d.duracion_min || 30)} min</p><p>${esc(d.visita || '')} ${d.motivo ? '· ' + esc(d.motivo) : ''}</p>`;
  }
  function cardHtml(m) {
    const done = m.done ? `<p><b>${esc(m.done)}</b></p>` : '';
    const b = (a, label, cls = '') => `<button data-a="${a}" data-id="${m.id}" class="${cls}" ${m.done ? 'disabled' : ''}>${label}</button>`;
    if (m.kind === 'historia') return `<h4>📄 Historia clínica (borrador)</h4>${histPreview(m.data)}${done}
      <div class="btns">${b('guardar', '💾 Guardar en Drive')}${b('cancelarCard', 'Descartar', 'sec')}</div>`;
    if (m.kind === 'crear') return `<h4>📅 Nueva cita</h4>${citaResumen(m.data)}${m.warn ? `<p>⚠️ ${esc(m.warn)}</p>` : ''}${done}
      <div class="btns">${b('confirmar', m.warn ? 'Agendar de todos modos' : '✅ Confirmar', m.warn ? 'warn' : '')}${b('cancelarCard', 'No', 'sec')}</div>`;
    if (m.kind === 'mover') return `<h4>🔄 Mover cita</h4><p>${esc(m.data.titulo)}</p><p>Nuevo horario: ${esc(fmtLarga(m.data.inicio))}</p>${m.warn ? `<p>⚠️ ${esc(m.warn)}</p>` : ''}${done}
      <div class="btns">${b('confirmar', m.warn ? 'Mover de todos modos' : '✅ Mover', m.warn ? 'warn' : '')}${b('cancelarCard', 'No', 'sec')}</div>`;
    if (m.kind === 'cancelar') return `<h4>🗑️ Cancelar cita</h4><p>${esc(m.data.titulo)}</p><p>${esc(fmtLarga(m.data.inicio))}</p>${done}
      <div class="btns">${b('confirmar', 'Sí, cancelar', 'warn')}${b('cancelarCard', 'No', 'sec')}</div>`;
    return esc(m.text || '');
  }
  function wire(m) {
    if (m.role !== 'card') return;
    document.querySelectorAll(`#m${m.id} button[data-a]`).forEach((btn) => {
      btn.onclick = async () => {
        if (m.done) return; btn.disabled = true;
        try {
          if (btn.dataset.a === 'cancelarCard') { m.done = 'Descartado'; rerender(m); return; }
          if (btn.dataset.a === 'guardar') await saveHistoria(m);
          if (btn.dataset.a === 'confirmar') await confirmCita(m);
        } catch (e) { add('sys', 'No pude completarlo: ' + (e.message || e)); btn.disabled = false; }
      };
    });
  }
  const fmtLarga = (iso) => new Date(iso).toLocaleString('es-MX', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

  /* ---------- Autenticación Google ---------- */
  function haveToken() { return token && Date.now() < tokenExp - 60000; }
  function initAuth() {
    if (!window.google || !google.accounts) return false;
    tokenClient = google.accounts.oauth2.initTokenClient({ client_id: C.GOOGLE_CLIENT_ID, scope: SCOPES, callback: () => {} });
    return true;
  }
  function getToken(interactive) {
    return new Promise((resolve0, reject0) => {
      let done = false; const tm = setTimeout(() => { if (!done) { done = true; reject0(new Error('Google no respondió')); } }, 20000);
      const resolve = (v) => { if (!done) { done = true; clearTimeout(tm); resolve0(v); } };
      const reject = (e) => { if (!done) { done = true; clearTimeout(tm); reject0(e); } };
      if (haveToken()) return resolve(token);
      if (!tokenClient && !initAuth()) return reject(new Error('Sin conexión con Google'));
      tokenClient.callback = (r) => {
        if (r.error) return reject(new Error(r.error));
        token = r.access_token; tokenExp = Date.now() + (r.expires_in || 3600) * 1000;
        save(LS.tok, { token, tokenExp }); localStorage.setItem('dr_signed', '1'); resolve(token);
      };
      tokenClient.error_callback = (e) => reject(new Error(e.type || 'cancelado'));
      tokenClient.requestAccessToken({ prompt: interactive ? 'select_account' : '' });
    });
  }
  async function gfetch(url, opts = {}, tries = 4) {
    let last;
    for (let i = 0; i < tries; i++) {
      try {
        const t = await getToken(false);
        const r = await fetch(url, { ...opts, headers: { ...(opts.headers || {}), Authorization: 'Bearer ' + t } });
        if (r.status === 401) { token = null; tokenExp = 0; last = new Error('sesión expirada'); continue; }
        if (r.status === 429 || r.status >= 500) { last = new Error('Google ' + r.status); await sleep(800 * 2 ** i); continue; }
        if (!r.ok) throw Object.assign(new Error('Google ' + r.status + ': ' + (await r.text()).slice(0, 200)), { fatal: true });
        return r;
      } catch (e) { if (e.fatal) throw e; last = e; await sleep(800 * 2 ** i); }
    }
    throw last || new Error('sin conexión');
  }

  /* ---------- Drive ---------- */
  const DRV = 'https://www.googleapis.com/drive/v3/files';
  const q = (s) => s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
  async function dlist(query, fields = 'files(id,name,size,mimeType,modifiedTime)') {
    const r = await gfetch(`${DRV}?q=${encodeURIComponent(query)}&fields=${encodeURIComponent(fields)}&pageSize=200&orderBy=name`);
    return (await r.json()).files || [];
  }
  async function listFolders(force) {
    if (!force && cache.folders && Date.now() - cache.foldersAt < 60000) return cache.folders;
    const f = await dlist(`'${C.ROOT_FOLDER_ID}' in parents and mimeType='application/vnd.google-apps.folder' and trashed=false`);
    cache.folders = f; cache.foldersAt = Date.now(); return f;
  }
  async function ensureFolder(name) {
    const norm = (s) => s.normalize('NFC').toLowerCase();
    const ex = (await listFolders(true)).find((f) => norm(f.name) === norm(name));
    if (ex) return ex.id;
    const r = await gfetch(DRV + '?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [C.ROOT_FOLDER_ID] }) });
    const id = (await r.json()).id; cache.folders = null; return id;
  }
  async function upsertFile(folderId, name, blob, mime, knownId) {
    let id = knownId;
    if (!id) { const ex = await dlist(`'${folderId}' in parents and name='${q(name)}' and trashed=false`); id = ex[0] && ex[0].id; }
    const meta = id ? {} : { name, parents: [folderId] };
    const bd = 'b' + uid(); const enc = new TextEncoder();
    const body = new Blob([enc.encode(`--${bd}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(meta)}\r\n--${bd}\r\nContent-Type: ${mime}\r\n\r\n`),
      blob, enc.encode(`\r\n--${bd}--`)]);
    const url = id ? `https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=multipart&fields=id,size`
      : 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,size';
    const r = await gfetch(url, { method: id ? 'PATCH' : 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body });
    const out = await r.json();
    // Verificación: el archivo existe en la carpeta correcta, no está en la papelera y pesa lo mismo
    const v = await (await gfetch(`${DRV}/${out.id}?fields=id,size,trashed,parents`)).json();
    if (v.trashed || Number(v.size) !== blob.size || !(v.parents || []).includes(folderId))
      throw new Error('Verificación fallida de ' + name);
    return out.id;
  }
  async function fontBuf(n) { return (await fetch('vendor/' + n)).arrayBuffer(); }
  async function logoBuf() { return new Uint8Array(await (await fetch('logo.png')).arrayBuffer()); }

  // Guarda Word + PDF + datos. Idempotente: se puede reintentar sin duplicar.
  async function runJob(job) {
    const h = job.historia;
    job.folderId = job.folderId || await ensureFolder(Historia.carpetaNombre(h));
    if (!job.base) {
      let base = Historia.baseNombre(h), n = 1;
      const ex = await dlist(`'${job.folderId}' in parents and trashed=false`, 'files(name)');
      const names = new Set(ex.map((f) => f.name));
      while (names.has(base + '.docx')) { n++; base = Historia.baseNombre(h) + '_' + n; }
      job.base = base; // consulta consecutiva en la misma carpeta
      save(LS.queue, queue);
    }
    job.ids = job.ids || {};
    const keep = () => save(LS.queue, queue);
    const docxBlob = await docx.Packer.toBlob(Historia.buildDocx(docx, h, { logo: await logoBuf() }));
    if (!job.ids.docx) job.ids.docx = await upsertFile(job.folderId, job.base + '.docx', docxBlob,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document', job.knownIds && job.knownIds.docx), keep();
    const pdfBuf = Historia.buildPdf(window.jspdf.jsPDF, { regular: await fontBuf('DejaVuSans.ttf'), bold: await fontBuf('DejaVuSans-Bold.ttf') }, h, { logo: (await logoBuf()).buffer });
    if (!job.ids.pdf) job.ids.pdf = await upsertFile(job.folderId, job.base + '.pdf', new Blob([pdfBuf], { type: 'application/pdf' }), 'application/pdf', job.knownIds && job.knownIds.pdf), keep();
    const data = new Blob([JSON.stringify(h, null, 1)], { type: 'application/json' });
    if (!job.ids.json) job.ids.json = await upsertFile(job.folderId, job.base + '_datos.json', data, 'application/json', job.knownIds && job.knownIds.json), keep();
    return job;
  }
  async function processQueue(silent) {
    if (processQueue.busy) return; processQueue.busy = true;
    try {
      for (const job of [...queue]) {
        try {
          await runJob(job); save(LS.queue, queue);
          queue = queue.filter((j) => j.id !== job.id); save(LS.queue, queue);
          if (draft && draft.jobId === job.id) { draft.saved = { folderId: job.folderId, base: job.base, ids: job.ids }; save(LS.draft, draft); }
          const card = chat.find((m) => m.id === job.cardId); if (card) { card.done = '✅ Guardada y verificada en Drive'; rerender(card); }
          add('bot', `✅ Guardé y verifiqué en Drive la historia de ${job.historia.paciente.nombre} ${Historia.apellidoTutor(job.historia)}:\n• ${job.base}.docx\n• ${job.base}.pdf`);
          dictado = []; save(LS.dict, dictado);
        } catch (e) {
          save(LS.queue, queue);
          if (!silent) add('sys', 'No pude guardar todavía (' + (e.message || e) + '). Quedó pendiente y se reintentará sola; no se pierde nada.');
          break;
        }
      }
    } finally { processQueue.busy = false; setPend(); }
  }
  async function saveHistoria(m) {
    const h = JSON.parse(JSON.stringify(m.data)); h._dictado = dictado.join('\n---\n').slice(-20000);
    const job = { id: uid(), historia: h, cardId: m.id, createdAt: Date.now() };
    if (m.saved) { job.folderId = m.saved.folderId; job.base = m.saved.base; job.knownIds = m.saved.ids; } // edición: sobrescribe las mismas
    queue.push(job); save(LS.queue, queue); setPend();
    draft = { historia: h, jobId: job.id, saved: null }; save(LS.draft, draft);
    add('sys', 'Guardando en Drive…'); await processQueue(false);
  }
  async function openHistoria(carpeta) {
    const folders = await listFolders(true);
    const f = folders.find((x) => x.name.toLowerCase() === String(carpeta).toLowerCase()) ||
      folders.find((x) => x.name.toLowerCase().includes(String(carpeta).toLowerCase()));
    if (!f) return add('bot', `No encontré la carpeta "${carpeta}" en el Drive.`);
    const files = await dlist(`'${f.id}' in parents and trashed=false and name contains '_datos.json'`, 'files(id,name)');
    if (!files.length) return add('bot', `La carpeta ${f.name} no tiene historias creadas con esta app (no hay datos para editar). Puedo hacer una nueva a partir de un dictado.`);
    const last = files.sort((a, b) => a.name.localeCompare(b.name)).pop();
    const h = await (await gfetch(`${DRV}/${last.id}?alt=media`)).json();
    const base = last.name.replace('_datos.json', '');
    const sib = await dlist(`'${f.id}' in parents and trashed=false and name contains '${q(base)}'`, 'files(id,name)');
    const ids = { json: last.id, docx: (sib.find((x) => x.name === base + '.docx') || {}).id, pdf: (sib.find((x) => x.name === base + '.pdf') || {}).id };
    draft = { historia: h, saved: { folderId: f.id, base, ids } }; save(LS.draft, draft);
    add('bot', `Abrí la historia ${base}. Dime qué corregir.`);
  }

  /* ---------- Calendar ---------- */
  const CAL = `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(C.CALENDAR_ID)}/events`;
  const pad = (n) => String(n).padStart(2, '0');
  function addMin(local, min) { // "2026-12-10T10:00" -> sumar minutos, devuelve local sin zona
    const [d, t] = local.split('T'); const [Y, M, D] = d.split('-').map(Number); const [h, mi] = t.split(':').map(Number);
    const x = new Date(Date.UTC(Y, M - 1, D, h, mi + min));
    return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}T${pad(x.getUTCHours())}:${pad(x.getUTCMinutes())}:00`;
  }
  const norm16 = (s) => (s.length === 16 ? s + ':00' : s);
  async function listEvents(from, to) {
    const p = new URLSearchParams({ timeMin: from, timeMax: to, singleEvents: 'true', orderBy: 'startTime', maxResults: '100', timeZone: C.TZ });
    return (await (await gfetch(CAL + '?' + p)).json()).items || [];
  }
  function tzOffsetIso(local) { // local en TZ de la clínica -> ISO con offset, para consultas
    const guess = new Date(local + 'Z'); const parts = new Intl.DateTimeFormat('en-US', { timeZone: C.TZ, timeZoneName: 'longOffset' }).formatToParts(guess);
    const off = (parts.find((p) => p.type === 'timeZoneName') || {}).value.replace('GMT', '') || '+00:00';
    return local + (off === '' ? 'Z' : off);
  }
  async function conflicts(inicio, dur, excludeId) {
    const s = tzOffsetIso(norm16(inicio)), e = tzOffsetIso(addMin(inicio, dur));
    const ev = await listEvents(new Date(new Date(s).getTime() - 1).toISOString(), new Date(new Date(e).getTime() + 1).toISOString());
    return ev.filter((x) => x.id !== excludeId && x.status !== 'cancelled' && x.transparency !== 'transparent' &&
      new Date(x.start.dateTime || x.start.date) < new Date(e) && new Date(x.end.dateTime || x.end.date) > new Date(s));
  }
  const warnText = (cs) => 'Ya hay una cita en ese horario: ' + cs.map((x) => `${x.summary || '(sin título)'} (${new Date(x.start.dateTime || x.start.date).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: C.TZ })})`).join(', ');
  function eventBody(d) {
    const desc = [['Tutor', d.tutor], ['Teléfono', d.telefono], ['Paciente', d.paciente], ['Especie', d.especie], ['Raza', d.raza], ['Edad', d.edad],
      ['Motivo', d.motivo], ['Visita', d.visita], ['Referido por', d.referido_por], ['Notas', d.notas]].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`).join('\n');
    return { summary: `${d.tutor} — ${d.paciente}${d.especie ? ' (' + d.especie + ')' : ''}${d.visita ? ' · ' + d.visita : ''}`, description: desc,
      start: { dateTime: norm16(d.inicio), timeZone: C.TZ }, end: { dateTime: addMin(d.inicio, d.duracion_min || 30), timeZone: C.TZ },
      extendedProperties: { private: { app: 'dra-robles', telefono: d.telefono || '' } } };
  }
  async function confirmCita(m) {
    if (m.kind === 'crear') {
      const r = await gfetch(CAL, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(eventBody(m.data)) });
      const ev = await r.json(); if (!ev.id) throw new Error('No se creó la cita');
      m.done = '✅ Cita agendada en Google Calendar';
    } else if (m.kind === 'mover') {
      const dur = m.data.duracion_min || 30;
      const r = await gfetch(`${CAL}/${m.data.event_id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ start: { dateTime: norm16(m.data.inicio), timeZone: C.TZ }, end: { dateTime: addMin(m.data.inicio, dur), timeZone: C.TZ } }) });
      if (!(await r.json()).id) throw new Error('No se movió'); m.done = '✅ Cita movida';
    } else if (m.kind === 'cancelar') {
      await gfetch(`${CAL}/${m.data.event_id}`, { method: 'DELETE' }); m.done = '✅ Cita cancelada';
    }
    cache.events = null; rerender(m);
  }
  async function upcoming() {
    if (cache.events && Date.now() - cache.eventsAt < 60000) return cache.events;
    const now = new Date(); const end = new Date(now.getTime() + 60 * 864e5);
    const ev = await listEvents(now.toISOString(), end.toISOString());
    cache.events = ev.filter((x) => x.status !== 'cancelled').slice(0, 80).map((x) => ({ id: x.id, titulo: x.summary || '', inicio: x.start.dateTime || x.start.date, fin: x.end.dateTime || x.end.date }));
    cache.eventsAt = Date.now(); return cache.events;
  }
  function evById(id) { return (cache.events || []).find((e) => e.id === id); }

  /* ---------- Acciones del asistente ---------- */
  async function runAction(a) {
    const d = a.datos || a;
    if (a.tipo === 'proponer_historia' && a.historia) {
      const h = a.historia; h.examen = h.examen || {}; h.tratamiento = h.tratamiento || [];
      // ¿Es edición de una historia ya guardada? Entonces se sobrescriben los mismos archivos (Drive conserva versiones previas).
      const same = draft && draft.saved && draft.historia && draft.historia.fecha === h.fecha &&
        Historia.carpetaNombre(draft.historia) === Historia.carpetaNombre(h);
      const folders = await listFolders().catch(() => []);
      if (!same && folders.some((f) => f.name.toLowerCase() === Historia.carpetaNombre(h).toLowerCase())) h.tipo = 'Subsecuente';
      draft = { historia: h, saved: same ? draft.saved : null }; save(LS.draft, draft);
      add('card', '', { kind: 'historia', data: h, saved: same ? draft.saved : null });
    } else if (a.tipo === 'abrir_historia') { await openHistoria(d.carpeta);
    } else if (a.tipo === 'crear_cita') {
      d.duracion_min = Number(d.duracion_min) || 30; const cs = await conflicts(d.inicio, d.duracion_min);
      add('card', '', { kind: 'crear', data: d, warn: cs.length ? warnText(cs) : '' });
    } else if (a.tipo === 'mover_cita') {
      await upcoming(); const ev = evById(d.event_id); if (!ev) return add('bot', 'No encuentro esa cita en la agenda. ¿Cuál es?');
      const dur = Number(d.duracion_min) || Math.round((new Date(ev.fin) - new Date(ev.inicio)) / 60000) || 30;
      const cs = await conflicts(d.inicio, dur, d.event_id);
      add('card', '', { kind: 'mover', data: { event_id: d.event_id, titulo: ev.titulo, inicio: d.inicio, duracion_min: dur }, warn: cs.length ? warnText(cs) : '' });
    } else if (a.tipo === 'cancelar_cita') {
      await upcoming(); const ev = evById(d.event_id); if (!ev) return add('bot', 'No encuentro esa cita en la agenda. ¿Cuál es?');
      add('card', '', { kind: 'cancelar', data: { event_id: d.event_id, titulo: ev.titulo, inicio: ev.inicio } });
    } else if (a.tipo === 'consultar_agenda') {
      const desde = (d.desde || '').slice(0, 10), hasta = (d.hasta || d.desde || '').slice(0, 10);
      const ev = await listEvents(tzOffsetIso(desde + 'T00:00:00'), tzOffsetIso(addMin(hasta + 'T00:00', 1440)));
      add('bot', ev.length ? ev.map((x) => `• ${new Date(x.start.dateTime || x.start.date).toLocaleString('es-MX', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: C.TZ })} — ${x.summary || '(sin título)'}`).join('\n') : 'No hay citas en ese periodo.');
    }
  }

  /* ---------- Conversación ---------- */
  async function ask(userMsg) {
    const hoy = new Date();
    const [folders, citas] = await Promise.all([listFolders().catch(() => []), upcoming().catch(() => [])]);
    const context = { hoy: hoy.toLocaleDateString('sv-SE', { timeZone: C.TZ }), hora: hoy.toLocaleTimeString('es-MX', { timeZone: C.TZ }), zona: C.TZ,
      dia_semana: hoy.toLocaleDateString('es-MX', { weekday: 'long', timeZone: C.TZ }), pacientes: folders.map((f) => f.name), citas, borrador: draft ? draft.historia : null };
    const hist = chat.filter((m) => m.role === 'me' || m.role === 'bot').slice(-14).map((m) => ({ role: m.role === 'me' ? 'user' : 'assistant', content: m.text }));
    const t = await getToken(false);
    const r = await fetch(C.API_URL, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Google-Token': t }, body: JSON.stringify({ messages: hist, context }) });
    if (r.status === 401) throw new Error('Esta cuenta de Google no está autorizada para usar el asistente.');
    if (!r.ok) { let d = ''; try { d = (await r.json()).detalle || ''; } catch { } throw new Error('El asistente no respondió (' + r.status + ')' + (d ? ': ' + d.slice(0, 160) : '')); }
    return r.json();
  }
  let sending = false;
  async function send(text, retryMsg) {
    text = (text || '').trim(); if (!text || sending) return; sending = true;
    let m = retryMsg;
    if (!m) m = add('me', text);
    $('status').textContent = 'escribiendo…';
    try {
      const out = await ask(m);
      m.failed = false; rerender(m);
      if (out.mensaje) add('bot', out.mensaje);
      for (const a of out.acciones || []) { try { await runAction(a); } catch (e) { add('sys', 'No pude ejecutar una acción: ' + (e.message || e)); } }
    } catch (e) {
      m.failed = true; rerender(m); add('sys', (e.message || e) + '. Tu mensaje quedó guardado.');
      if (/Google|sesión|cancelado|popup/i.test(String(e.message || e))) reconnectBubble();
      window.__retry = () => send(m.text, m);
    } finally { sending = false; $('status').textContent = 'en línea · v3'; }
  }

  function reconnectBubble() {
    const m = add('sys', 'Hay que volver a conectar con Google.'); const d = document.getElementById('m' + m.id);
    const b = document.createElement('button'); b.className = 'primary'; b.style.marginTop = '8px'; b.textContent = 'Reconectar con Google';
    b.onclick = async () => { try { await getToken(true); add('sys', '✅ Conectado. Vuelva a enviar su mensaje.'); if (window.__retry) window.__retry(); } catch (e) { add('sys', 'No se pudo conectar: ' + (e.message || e)); } };
    d.appendChild(document.createElement('br')); d.appendChild(b);
  }

  /* ---------- Dictado (reconocimiento de voz de Android/Chrome) ---------- */
  let rec = null, recOn = false, baseText = '';
  function micToggle() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return add('sys', 'Este navegador no permite dictado. Usa Chrome en Android, o el micrófono del teclado.');
    if (recOn) { recOn = false; rec && rec.stop(); $('btnMic').classList.remove('rec'); return; }
    recOn = true; $('btnMic').classList.add('rec'); baseText = $('txt').value ? $('txt').value.trimEnd() + ' ' : '';
    const start = () => {
      rec = new SR(); rec.lang = 'es-MX'; rec.continuous = true; rec.interimResults = true;
      let finals = '';
      rec.onresult = (ev) => {
        let interim = ''; finals = '';
        for (let i = 0; i < ev.results.length; i++) { const r = ev.results[i]; if (r.isFinal) finals += r[0].transcript + ' '; else interim += r[0].transcript; }
        $('txt').value = baseText + finals + interim; autosize(); toggleBtn();
      };
      rec.onend = () => { baseText = $('txt').value.trimEnd() + ' '; if (recOn) { try { start(); } catch { } } else $('btnMic').classList.remove('rec'); };
      rec.onerror = (e) => { if (e.error === 'not-allowed') { recOn = false; add('sys', 'Permite el micrófono en Chrome para dictar.'); } };
      rec.start();
    };
    start();
  }
  function autosize() { const t = $('txt'); t.style.height = 'auto'; t.style.height = Math.min(t.scrollHeight, 140) + 'px'; }
  function toggleBtn() { const has = $('txt').value.trim().length > 0; $('btnSend').classList.toggle('hidden', !has); $('btnMic').classList.toggle('hidden', has && !recOn); }
  function submit() {
    const t = $('txt').value; if (!t.trim()) return;
    const wasVoice = recOn || $('txt').dataset.voice === '1';
    if (recOn) micToggle(); $('txt').value = ''; $('txt').dataset.voice = ''; autosize(); toggleBtn();
    if (t.length > 200 || wasVoice) { dictado.push(t); save(LS.dict, dictado); } // respaldo del dictado original
    send(t);
  }

  /* ---------- Arranque ---------- */
  function showApp() { $('login').classList.add('hidden'); $('app').classList.remove('hidden'); renderAll(); setPend();
    if (!chat.length) add('bot', '¡Hola, Dra. Robles! 👋 Puedo hacer su historia clínica con lo que me dicte (toque 🎤) y manejar su agenda: crear, mover o cancelar citas. ¿Qué hacemos?');
    processQueue(true); }
  function boot() {
    const s = load(LS.tok, null); if (s && Date.now() < s.tokenExp - 60000) { token = s.token; tokenExp = s.tokenExp; }
    $('btnLogin').onclick = async () => { $('loginMsg').textContent = ''; try { await getToken(true); showApp(); } catch (e) { $('loginMsg').textContent = 'No se pudo entrar: ' + (e.message || e); } };
    $('btnSend').onclick = submit; $('btnMic').onclick = micToggle;
    $('txt').addEventListener('input', () => { autosize(); toggleBtn(); });
    $('btnPend').onclick = () => { processQueue(false); if (window.__retry) window.__retry(); };
    document.querySelectorAll('#chips button').forEach((b) => { b.onclick = () => {
      if (b.dataset.t === 'Nueva cita') { add('bot', 'Claro. Dígame: tutor y teléfono, mascota (especie, raza, edad), motivo, si es primera vez o subsecuente, quién la refiere, y fecha, hora y duración. Puede dictarlo con 🎤 o escribirlo.'); return; }
      if (/dictar/i.test(b.dataset.t)) { add('sys', '🎤 Escuchando… dicte la consulta completa. Al terminar toque ➤ para enviar.'); if (!recOn) micToggle(); return; }
      $('txt').value = b.dataset.t; toggleBtn(); submit();
    }; });
    window.addEventListener('online', () => processQueue(true));
    document.addEventListener('visibilitychange', () => { if (!document.hidden && queue.length) processQueue(true); });
    setInterval(() => { if (queue.length && navigator.onLine) processQueue(true); }, 60000);
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    const go = () => { if (localStorage.getItem('dr_signed') === '1') { if (haveToken()) showApp(); else { initAuth(); showApp(); } } else $('login').classList.remove('hidden'); };
    if (window.google && google.accounts) { initAuth(); go(); } else { let n = 0; const iv = setInterval(() => { if ((window.google && google.accounts) || ++n > 40) { clearInterval(iv); initAuth(); go(); } }, 250); }
  }
  boot();
})();
