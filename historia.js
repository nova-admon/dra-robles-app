/* Generación de la historia clínica (Word + PDF) en el propio dispositivo.
   Formato basado en Historia_Clinica_FORMATO.docx. Ningún dato clínico sale del celular
   excepto el texto que se manda al asistente y los archivos que se guardan en Drive. */
(function (root) {
  const NAVY = '1F2A44', LIGHT = 'E8ECF3';

  const EXAM_ROWS = [
    ['schirmer', 'Prueba lagrimal de Schirmer (mm/min)', '≥ 15 mm/min'],
    ['fluoresceina', 'Tinción con fluoresceína', 'Negativa'],
    ['pio', 'Presión intraocular (mmHg)', '10–20 mmHg (aprox.)'],
    ['amenaza', 'Reflejo de amenaza', 'Presente'],
    ['pupilares', 'Reflejos pupilares (directo / consensual)', 'Presentes'],
    ['parpados', 'Párpados y anexos', 'Normales'],
    ['conjuntiva', 'Conjuntiva', 'Rosada, sin secreción'],
    ['cornea', 'Córnea', 'Transparente'],
    ['camara', 'Cámara anterior', 'Transparente'],
    ['iris', 'Iris / pupila', 'Sin alteraciones'],
    ['cristalino', 'Cristalino', 'Transparente'],
    ['fondo', 'Fondo de ojo', 'Sin alteraciones'],
  ];

  const s = (v) => (v === undefined || v === null ? '' : String(v));
  const lines = (v) => s(v).split('\n').map((x) => x.trim()).filter(Boolean);

  function fechaLarga(iso) { // 2026-12-05 -> 05/12/2026
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s(iso));
    return m ? `${m[3]}/${m[2]}/${m[1]}` : s(iso);
  }
  function primerNombre(h) { return s(h.paciente && h.paciente.nombre).trim().split(/\s+/)[0] || 'Paciente'; }
  function apellidoTutor(h) { // el asistente da apellido_tutor; si no, último token del nombre
    if (s(h.apellido_tutor).trim()) return s(h.apellido_tutor).trim();
    const p = s(h.tutor && h.tutor.nombre).trim().split(/\s+/);
    return p.length > 1 ? p[p.length - 1] : (p[0] || 'SinApellido');
  }
  function limpiar(x) { return s(x).normalize('NFC').replace(/[\\/:*?"<>|]/g, '').trim(); }
  function carpetaNombre(h) { return limpiar(`${primerNombre(h)} ${apellidoTutor(h)}`); }
  function baseNombre(h) { return `${s(h.fecha)}_${limpiar(primerNombre(h))}_Historia_Clinica`; }

  /* ---------------- WORD ---------------- */
  function buildDocx(D, h) {
    const { Document, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType,
      AlignmentType, BorderStyle } = D;
    const border = { style: BorderStyle.SINGLE, size: 4, color: 'B8C0CF' };
    const borders = { top: border, bottom: border, left: border, right: border };
    const W = 10260; // ancho útil en twips (Carta, márgenes ~1.8 cm)

    const run = (t, o = {}) => new TextRun({ text: t, font: 'Calibri', size: 20, ...o });
    const cell = (t, w, o = {}) => new TableCell({
      width: { size: w, type: WidthType.DXA }, borders,
      margins: { top: 50, bottom: 50, left: 90, right: 90 },
      shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: 'auto' } : undefined,
      children: s(t).split('\n').map((x) => new Paragraph({ children: [run(x, { bold: o.bold, color: o.color })] })),
    });
    const section = (t) => new Paragraph({
      spacing: { before: 200, after: 80 },
      shading: { type: ShadingType.CLEAR, fill: NAVY, color: 'auto' },
      children: [run(` ${t}`, { bold: true, color: 'FFFFFF' })],
    });
    const body = (v) => {
      const ls = lines(v);
      return (ls.length ? ls : ['—']).map((x) => new Paragraph({ spacing: { after: 60 }, children: [run(x)] }));
    };
    const kv = (rows) => new Table({
      width: { size: W, type: WidthType.DXA }, columnWidths: [1900, 3230, 1900, 3230],
      rows: rows.map((r) => new TableRow({ children: [
        cell(r[0], 1900, { fill: LIGHT, bold: true }), cell(r[1], 3230),
        cell(r[2], 1900, { fill: LIGHT, bold: true }), cell(r[3], 3230)] })),
    });
    const grid = (head, rows, widths) => new Table({
      width: { size: W, type: WidthType.DXA }, columnWidths: widths,
      rows: [new TableRow({ tableHeader: true, children: head.map((t, i) => cell(t, widths[i], { fill: NAVY, bold: true, color: 'FFFFFF' })) }),
        ...rows.map((r) => new TableRow({ children: r.map((t, i) => cell(t, widths[i], i === 0 ? { bold: true, fill: LIGHT } : {})) }))],
    });

    const t = h.tutor || {}, p = h.paciente || {}, ex = h.examen || {};
    const examRows = EXAM_ROWS.map(([k, label, ref]) => {
      const e = ex[k] || {};
      return [label, s(e.od), s(e.os), s((e.ref !== undefined && e.ref !== '') ? e.ref : ref)];
    });
    const trat = (h.tratamiento || []).map((m) => [s(m.medicamento), s(m.ojo), s(m.dosis), s(m.duracion)]);
    if (!trat.length) trat.push(['', '', '', '']);

    const children = [
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 120 },
        children: [run('HISTORIA CLÍNICA OFTALMOLÓGICA', { bold: true, size: 32, color: NAVY })] }),
      section('DATOS DE LA CONSULTA'),
      kv([['Fecha de consulta', fechaLarga(h.fecha), 'Paciente', `${s(p.nombre)} ${apellidoTutor(h)}`.trim()],
        ['Tipo de consulta', s(h.tipo), 'Médico tratante', 'Dra. Asseneth Robles Avilés']]),
      section('DATOS DEL TUTOR'),
      kv([['Nombre', s(t.nombre), 'Teléfono', s(t.telefono)], ['Correo electrónico', s(t.correo), 'Dirección', s(t.direccion)]]),
      section('DATOS DEL PACIENTE'),
      kv([['Nombre', s(p.nombre), 'Especie', s(p.especie)], ['Raza', s(p.raza), 'Edad', s(p.edad)],
        ['Sexo', s(p.sexo), 'Estado reproductivo', s(p.estado_reproductivo)], ['Peso', s(p.peso), 'Color / señas', s(p.color)]]),
      section('MOTIVO DE CONSULTA Y ANAMNESIS'), ...body(h.anamnesis),
      section('EXAMEN OFTALMOLÓGICO'),
      grid(['Prueba', 'Ojo derecho (OD)', 'Ojo izquierdo (OS)', 'Referencia'], examRows, [2900, 2600, 2600, 2160]),
      section('DIAGNÓSTICO'), ...body(h.diagnostico),
      section('TRATAMIENTO'), grid(['Medicamento', 'Ojo', 'Dosis y frecuencia', 'Duración'], trat, [3000, 1000, 4000, 2260]),
      section('PLAN Y SEGUIMIENTO'), ...body(h.plan),
      section('OBSERVACIONES'), ...body(h.observaciones),
      new Paragraph({ spacing: { before: 400 }, alignment: AlignmentType.CENTER, children: [run('________________________________________')] }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [run('M.V.Z. M.C. Asseneth Robles Avilés', { bold: true })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [run('Oftalmología Veterinaria · Céd. Prof. 2794452', { size: 18 })] }),
    ];
    const doc = new Document({
      sections: [{ properties: { page: { size: { width: 12240, height: 15840 },
        margin: { top: 680, bottom: 680, left: 1020, right: 1020 } } }, children }],
    });
    return doc; // el llamador usa Packer.toBlob(doc) (navegador) o Packer.toBuffer(doc) (Node)
  }

  /* ---------------- PDF ---------------- */
  function b64(buf) {
    const u = new Uint8Array(buf); let b = ''; const n = 0x8000;
    for (let i = 0; i < u.length; i += n) b += String.fromCharCode.apply(null, u.subarray(i, i + n));
    return (typeof btoa === 'function') ? btoa(b) : Buffer.from(b, 'binary').toString('base64');
  }
  function buildPdf(jsPDFctor, fonts, h) {
    const doc = new jsPDFctor({ unit: 'pt', format: 'letter' });
    doc.addFileToVFS('DejaVuSans.ttf', b64(fonts.regular)); doc.addFont('DejaVuSans.ttf', 'DV', 'normal');
    doc.addFileToVFS('DejaVuSans-Bold.ttf', b64(fonts.bold)); doc.addFont('DejaVuSans-Bold.ttf', 'DV', 'bold');
    const PW = 612, PH = 792, M = 50, CW = PW - 2 * M;
    let y = 46;
    const hex = (x) => [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16)];
    const need = (n) => { if (y + n > PH - 50) { doc.addPage(); y = 46; } };
    const wrap = (t, w, size) => { doc.setFontSize(size); return doc.splitTextToSize(s(t) || ' ', w); };

    doc.setFont('DV', 'bold'); doc.setFontSize(15); doc.setTextColor(...hex(NAVY));
    doc.text('HISTORIA CLÍNICA OFTALMOLÓGICA', PW / 2, y, { align: 'center' }); y += 20;

    const section = (t) => {
      need(40); doc.setFillColor(...hex(NAVY)); doc.rect(M, y, CW, 15, 'F');
      doc.setFont('DV', 'bold'); doc.setFontSize(9); doc.setTextColor(255, 255, 255); doc.text(t, M + 5, y + 10.5); y += 20;
      doc.setTextColor(0, 0, 0);
    };
    // fila genérica de celdas con ancho fijo
    const row = (cells, widths, o = {}) => {
      const size = 8.5, pad = 4;
      const wrapped = cells.map((c, i) => wrap(c, widths[i] - 2 * pad, size));
      const hgt = Math.max(...wrapped.map((l) => l.length)) * (size + 2.5) + 2 * pad;
      need(hgt);
      let x = M;
      cells.forEach((c, i) => {
        const dark = o.head, light = o.labelCols && o.labelCols.includes(i);
        if (dark) doc.setFillColor(...hex(NAVY)); else if (light) doc.setFillColor(...hex(LIGHT));
        doc.setDrawColor(184, 192, 207);
        doc.rect(x, y, widths[i], hgt, (dark || light) ? 'FD' : 'S');
        doc.setFont('DV', (dark || light) ? 'bold' : 'normal'); doc.setFontSize(size);
        doc.setTextColor(...(dark ? [255, 255, 255] : [0, 0, 0]));
        doc.text(wrapped[i], x + pad, y + pad + size, { lineHeightFactor: 1.25 });
        x += widths[i];
      });
      y += hgt;
    };
    const para = (v) => {
      const ls = lines(v); doc.setFont('DV', 'normal'); doc.setTextColor(0, 0, 0);
      (ls.length ? ls : ['—']).forEach((l) => {
        const w = wrap(l, CW, 9); need(w.length * 12 + 3); doc.setFontSize(9);
        doc.text(w, M, y + 9, { lineHeightFactor: 1.25 }); y += w.length * 12 + 3;
      });
      y += 4;
    };
    const kv = (rows) => rows.forEach((r) => row(r, [110, 145, 115, 140], { labelCols: [0, 2] }));

    const t = h.tutor || {}, p = h.paciente || {}, ex = h.examen || {};
    section('DATOS DE LA CONSULTA');
    kv([['Fecha de consulta', fechaLarga(h.fecha), 'Paciente', `${s(p.nombre)} ${apellidoTutor(h)}`.trim()],
      ['Tipo de consulta', s(h.tipo), 'Médico tratante', 'Dra. Asseneth Robles Avilés']]); y += 8;
    section('DATOS DEL TUTOR');
    kv([['Nombre', s(t.nombre), 'Teléfono', s(t.telefono)], ['Correo electrónico', s(t.correo), 'Dirección', s(t.direccion)]]); y += 8;
    section('DATOS DEL PACIENTE');
    kv([['Nombre', s(p.nombre), 'Especie', s(p.especie)], ['Raza', s(p.raza), 'Edad', s(p.edad)],
      ['Sexo', s(p.sexo), 'Estado reproductivo', s(p.estado_reproductivo)], ['Peso', s(p.peso), 'Color / señas', s(p.color)]]); y += 8;
    section('MOTIVO DE CONSULTA Y ANAMNESIS'); para(h.anamnesis);
    section('EXAMEN OFTALMOLÓGICO');
    const ew = [150, 125, 125, 112];
    row(['Prueba', 'Ojo derecho (OD)', 'Ojo izquierdo (OS)', 'Referencia'], ew, { head: true });
    EXAM_ROWS.forEach(([k, label, ref]) => { const e = ex[k] || {};
      row([label, s(e.od), s(e.os), s((e.ref !== undefined && e.ref !== '') ? e.ref : ref)], ew, { labelCols: [0] }); });
    y += 8;
    section('DIAGNÓSTICO'); para(h.diagnostico);
    section('TRATAMIENTO');
    const tw = [150, 50, 200, 112];
    row(['Medicamento', 'Ojo', 'Dosis y frecuencia', 'Duración'], tw, { head: true });
    const trat = (h.tratamiento || []); (trat.length ? trat : [{}]).forEach((m) =>
      row([s(m.medicamento), s(m.ojo), s(m.dosis), s(m.duracion)], tw, { labelCols: [0] }));
    y += 8;
    section('PLAN Y SEGUIMIENTO'); para(h.plan);
    section('OBSERVACIONES'); para(h.observaciones);
    need(60); y += 24; doc.setFont('DV', 'normal'); doc.setFontSize(9);
    doc.text('________________________________________', PW / 2, y, { align: 'center' }); y += 13;
    doc.setFont('DV', 'bold'); doc.text('M.V.Z. M.C. Asseneth Robles Avilés', PW / 2, y, { align: 'center' }); y += 12;
    doc.setFont('DV', 'normal'); doc.setFontSize(8); doc.text('Oftalmología Veterinaria · Céd. Prof. 2794452', PW / 2, y, { align: 'center' });
    return doc.output('arraybuffer');
  }

  const api = { EXAM_ROWS, buildDocx, buildPdf, carpetaNombre, baseNombre, primerNombre, apellidoTutor, fechaLarga };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Historia = api;
})(typeof window !== 'undefined' ? window : globalThis);
