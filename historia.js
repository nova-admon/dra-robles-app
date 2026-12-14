/* Generación de la historia clínica (Word + PDF) en el propio dispositivo.
   Formato v2 (Historia_Clinica_FORMATO_v2): hoja 1 del tutor + historia oftalmológica. Ningún dato clínico sale del celular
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

  /* ---------------- Contenido común (formato v2: 4 hojas) ----------------
     Hoja 1: datos del tutor y de la mascota + aviso de privacidad + firma del tutor.
     Hoja 2 en adelante: historia clínica oftalmológica (la llena la Dra.). */
  const ENC = { nombre: 'MVZ MC Asseneth Robles Avilés', esp: 'Oftalmología Veterinaria',
    ced: 'UNAM · Céd. Prof. 2794452', hosp: 'Hospital Veterinario Pedregal · Atención médica 24 hrs.' };
  const PIE = ['Periférico Sur 4020, Local 1-B, Centro Comercial Pedregal Santa Teresa · Pedernal 231, Jardines del Pedregal',
    'Tels. 55 5568-9998 · 55 5135-1239 · 55 5652-6536 · Urgencias móvil 55 2365-5490 · hvetp@hotmail.com'];
  const AVISO = [
    'Sus datos personales y los de su mascota se recaban únicamente para elaborar y mantener su historia clínica, brindar la atención médica veterinaria, dar seguimiento a sus citas y comunicarnos con usted sobre el tratamiento.',
    'Estos datos se tratan de forma estrictamente confidencial y con medidas de seguridad para protegerlos. No se venden ni se comparten con terceros sin su consentimiento, salvo que la ley lo exija o que sea necesario para la atención de su mascota (por ejemplo, la referencia a otro especialista).',
    'De acuerdo con la Ley Federal de Protección de Datos Personales en Posesión de los Particulares, usted puede acceder a sus datos, rectificarlos, cancelarlos u oponerse a su uso (derechos ARCO) en cualquier momento, solicitándolo a la Dra. Asseneth Robles Avilés en el domicilio o los teléfonos que aparecen al pie de esta hoja.',
    'Al firmar, confirma que leyó este aviso y autoriza el tratamiento de sus datos para los fines descritos.'];
  const LINE = 540;           // alto de cada renglón de escritura (twips) = 27 pt
  const AREA_LINES = 4;       // motivo, diagnóstico, tratamiento oral, plan (1.5 veces el espacio anterior)
  const OBS_LINES = 5;        // observaciones (se queda como estaba)

  /* ---------------- WORD ---------------- */
  function buildDocx(D, h, assets) {
    const { Document, Paragraph, TextRun, Table, TableRow, TableCell, WidthType, ShadingType, AlignmentType,
      BorderStyle, Header, Footer, ImageRun, VerticalAlign, HeightRule, TableLayoutType } = D;
    assets = assets || {};
    const W = 10200; // ancho útil (twips): Carta con márgenes de 1020
    const b1 = { style: BorderStyle.SINGLE, size: 4, color: '000000' };
    const borders = { top: b1, bottom: b1, left: b1, right: b1 };
    const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    const noBorders = { top: none, bottom: none, left: none, right: none };

    const run = (t, o = {}) => new TextRun({ text: t, font: 'Calibri', size: 20, ...o });
    const cellP = (t, o) => s(t).split('\n').map((x) => new Paragraph({ spacing: { before: 0, after: 0 },
      children: [run(x, { bold: o.bold, color: o.color })] }));
    const cell = (t, w, o = {}) => new TableCell({
      width: { size: w, type: WidthType.DXA }, borders, verticalAlign: VerticalAlign.CENTER,
      columnSpan: o.span,
      shading: o.fill ? { type: ShadingType.CLEAR, fill: o.fill, color: 'auto' } : undefined,
      children: cellP(t, o),
    });
    const row = (cells, hgt = 450) => new TableRow({ cantSplit: true, height: { value: hgt, rule: HeightRule.ATLEAST }, children: cells });
    const table = (rows, widths) => new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: widths,
      layout: TableLayoutType.FIXED, rows });
    const title = (t, pageBreak) => new Paragraph({ alignment: AlignmentType.CENTER, pageBreakBefore: !!pageBreak,
      spacing: { before: 120, after: 120 }, children: [run(t, { bold: true, size: 32, color: NAVY })] });
    const section = (t, pb) => new Paragraph({ keepNext: true, pageBreakBefore: !!pb, spacing: { before: 140, after: 60 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 6, space: 1, color: NAVY } },
      children: [run(t, { bold: true, size: 22, color: NAVY })] });
    // Espacio para escribir con renglones; si hay texto, se escribe y se completan renglones hasta el mínimo
    const area = (v, minLines) => {
      const ls = lines(v), out = [];
      let used = 0;
      ls.forEach((x) => {
        out.push(new Paragraph({ spacing: { before: 40, after: 40, line: 300 }, keepNext: true, children: [run(x)] }));
        used += Math.ceil(x.length / 95) * 300 + 80;
      });
      const pad = Math.max(ls.length ? 1 : minLines, minLines - Math.ceil(used / LINE));
      // Renglones: una fila por línea (Word junta los bordes de párrafos consecutivos, las filas no)
      const lb = { style: BorderStyle.SINGLE, size: 4, color: 'BBBBBB' };
      const cb = { top: none, left: none, right: none, bottom: lb };
      const rows = [];
      for (let i = 0; i < pad; i++) rows.push(new TableRow({ cantSplit: true, height: { value: LINE, rule: HeightRule.EXACT },
        children: [new TableCell({ width: { size: W, type: WidthType.DXA }, borders: cb, children: [new Paragraph({ children: [] })] })] }));
      out.push(new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [W], layout: TableLayoutType.FIXED, rows }));
      return out;
    };
    const G = [2300, 2800, 2300, 2800];
    const kv = (rows) => table(rows.map((r) => row([cell(r[0], 2300, { fill: LIGHT, bold: true }), cell(r[1], 2800),
      cell(r[2], 2300, { fill: LIGHT, bold: true }), cell(r[3], 2800)])), G);

    const t = h.tutor || {}, p = h.paciente || {}, ex = h.examen || {};
    const examRows = EXAM_ROWS.map(([k, label, ref]) => {
      const e = ex[k] || {};
      return [label, s(e.od), s(e.os), s((e.ref !== undefined && e.ref !== '') ? e.ref : ref)];
    });
    const EW = [3300, 2300, 2300, 2300];
    const examTable = table([row(['Prueba', 'Ojo derecho (OD)', 'Ojo izquierdo (OS)', 'Referencia'].map((x, i) =>
      cell(x, EW[i], { fill: LIGHT, bold: true }))),
      ...examRows.map((r) => row(r.map((x, i) => cell(x, EW[i], i === 0 ? { fill: LIGHT, bold: true } : {}))))], EW);
    const TW = [4000, 1200, 3200, 1800];
    const meds = (h.tratamiento || []).map((m) => [s(m.medicamento), s(m.ojo), s(m.dosis), s(m.duracion)]);
    while (meds.length < 12) meds.push(['', '', '', '']);
    const tratTable = table([row(['Medicamento', 'Ojo', 'Dosis y frecuencia', 'Duración'].map((x, i) => cell(x, TW[i], { fill: LIGHT, bold: true }))),
      ...meds.map((r) => row(r.map((x, i) => cell(x, TW[i]))))], TW);

    const children = [
      title('DATOS DEL TUTOR Y DEL PACIENTE'),
      section('DATOS DEL TUTOR'),
      table([
        row([cell('Nombre', 2300, { fill: LIGHT, bold: true }), cell(t.nombre, 7900, { span: 3 })]),
        row([cell('Teléfono', 2300, { fill: LIGHT, bold: true }), cell(t.telefono, 2800), cell('Correo electrónico', 2300, { fill: LIGHT, bold: true }), cell(t.correo, 2800)]),
        row([cell('Dirección', 2300, { fill: LIGHT, bold: true }), cell(t.direccion, 7900, { span: 3 })], 1440),
      ], G),
      section('DATOS DEL PACIENTE (MASCOTA)'),
      kv([['Nombre', s(p.nombre), 'Especie', s(p.especie)], ['Raza', s(p.raza), 'Edad', s(p.edad)],
        ['Sexo', s(p.sexo), 'Estado reproductivo', s(p.estado_reproductivo)], ['Peso', s(p.peso), 'Color / señas', s(p.color)]]),
      section('AVISO DE PRIVACIDAD'),
      ...AVISO.map((x) => new Paragraph({ alignment: AlignmentType.JUSTIFIED, spacing: { before: 0, after: 80 }, children: [run(x, { size: 19 })] })),
      new Paragraph({ spacing: { before: 0, after: 0 }, children: [] }),
      table([row([cell('Nombre y firma del tutor', 2300, { fill: LIGHT, bold: true }), cell('', 7900)], 1000)], [2300, 7900]),

      title('HISTORIA CLÍNICA OFTALMOLÓGICA', true),
      section('DATOS DE LA CONSULTA'),
      kv([['Fecha de consulta', fechaLarga(h.fecha), 'Paciente', `${s(p.nombre)} ${apellidoTutor(h)}`.trim()],
        ['Tipo de consulta', s(h.tipo), 'Médico tratante', 'Dra. Asseneth Robles Avilés']]),
      section('MOTIVO DE CONSULTA Y ANAMNESIS'), ...area(h.anamnesis, AREA_LINES),
      section('EXAMEN OFTALMOLÓGICO'), examTable,
      section('DIAGNÓSTICO', true), ...area(h.diagnostico, AREA_LINES),
      section('TRATAMIENTO'), tratTable,
      section('TRATAMIENTO ORAL'), ...area(h.tratamiento_oral, AREA_LINES),
      section('PLAN Y SEGUIMIENTO', true), ...area(h.plan, AREA_LINES),
      section('OBSERVACIONES'), ...area(h.observaciones, OBS_LINES),
      new Paragraph({ keepNext: true, spacing: { before: 600, after: 0 }, alignment: AlignmentType.CENTER, children: [run('________________________________________')] }),
      new Paragraph({ keepNext: true, alignment: AlignmentType.CENTER, children: [run(ENC.nombre.replace(' Asseneth', ' Asseneth'), { bold: true, color: NAVY })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, children: [run('Oftalmología Veterinaria · Céd. Prof. 2794452', { color: NAVY })] }),
    ];

    const tx = (t, o) => new Paragraph({ alignment: AlignmentType.RIGHT, spacing: { before: 0, after: 0 }, children: [run(t, o)] });
    const logo = assets.logo ? new Paragraph({ children: [new ImageRun({ data: assets.logo, transformation: { width: 159, height: 93 } })] }) : new Paragraph({ children: [] });
    const header = new Header({ children: [
      new Table({ width: { size: W, type: WidthType.DXA }, columnWidths: [3000, 7200], layout: TableLayoutType.FIXED, rows: [new TableRow({ children: [
        new TableCell({ width: { size: 3000, type: WidthType.DXA }, borders: noBorders, children: [logo] }),
        new TableCell({ width: { size: 7200, type: WidthType.DXA }, borders: noBorders, verticalAlign: VerticalAlign.CENTER, children: [
          tx(ENC.nombre, { bold: true, size: 30, color: NAVY }), tx(ENC.esp, { bold: true, size: 22, color: NAVY }),
          tx(ENC.ced, { size: 18, color: '555555' }), tx(ENC.hosp, { size: 18, color: '555555' })] }),
      ] })] }),
      new Paragraph({ spacing: { before: 0, after: 0 }, border: { bottom: { style: BorderStyle.SINGLE, size: 12, space: 1, color: NAVY } }, children: [] }),
    ] });
    const footer = new Footer({ children: [
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 0 }, border: { top: { style: BorderStyle.SINGLE, size: 4, space: 1, color: 'BBBBBB' } },
        children: [run(PIE[0], { size: 16, color: '555555' })] }),
      new Paragraph({ alignment: AlignmentType.CENTER, spacing: { before: 0, after: 0 }, children: [run(PIE[1], { size: 16, color: '555555' })] }),
    ] });
    const doc = new Document({
      sections: [{ properties: { page: { size: { width: 12240, height: 15840 },
        margin: { top: 680, bottom: 850, left: 1020, right: 1020, header: 340, footer: 340 } } },
        headers: { default: header }, footers: { default: footer }, children }],
    });
    return doc; // el llamador usa Packer.toBlob(doc) (navegador) o Packer.toBuffer(doc) (Node)
  }

  /* ---------------- PDF ---------------- */
  function b64(buf) {
    const u = new Uint8Array(buf); let b = ''; const n = 0x8000;
    for (let i = 0; i < u.length; i += n) b += String.fromCharCode.apply(null, u.subarray(i, i + n));
    return (typeof btoa === 'function') ? btoa(b) : Buffer.from(b, 'binary').toString('base64');
  }
  function buildPdf(jsPDFctor, fonts, h, assets) {
    assets = assets || {};
    const doc = new jsPDFctor({ unit: 'pt', format: 'letter' });
    doc.addFileToVFS('DejaVuSans.ttf', b64(fonts.regular)); doc.addFont('DejaVuSans.ttf', 'DV', 'normal');
    doc.addFileToVFS('DejaVuSans-Bold.ttf', b64(fonts.bold)); doc.addFont('DejaVuSans-Bold.ttf', 'DV', 'bold');
    const PW = 612, PH = 792, M = 51, CW = PW - 2 * M, TOP = 118, BOT = 738;
    let y = TOP;
    const hex = (x) => [parseInt(x.slice(0, 2), 16), parseInt(x.slice(2, 4), 16), parseInt(x.slice(4, 6), 16)];
    const logoB64 = assets.logo ? b64(assets.logo) : null;
    const marcas = (page) => { // encabezado y pie de cada hoja
      doc.setPage(page);
      if (logoB64) doc.addImage('data:image/png;base64,' + logoB64, 'PNG', M, 17, 119, 70);
      doc.setFont('DV', 'bold'); doc.setFontSize(14); doc.setTextColor(...hex(NAVY)); doc.text(ENC.nombre, PW - M, 37, { align: 'right' });
      doc.setFontSize(10); doc.text(ENC.esp, PW - M, 52, { align: 'right' });
      doc.setFont('DV', 'normal'); doc.setFontSize(8); doc.setTextColor(85, 85, 85);
      doc.text(ENC.ced, PW - M, 65, { align: 'right' }); doc.text(ENC.hosp, PW - M, 76, { align: 'right' });
      doc.setDrawColor(...hex(NAVY)); doc.setLineWidth(1.2); doc.line(M, 100, PW - M, 100);
      doc.setDrawColor(187, 187, 187); doc.setLineWidth(0.5); doc.line(M, 742, PW - M, 742);
      doc.setFontSize(6.6); doc.text(PIE[0], PW / 2, 751, { align: 'center' }); doc.text(PIE[1], PW / 2, 760, { align: 'center' });
    };
    const need = (n) => { if (y + n > BOT) { doc.addPage(); y = TOP; } };
    const wrap = (t, w, size, bold) => { doc.setFont('DV', bold ? 'bold' : 'normal'); doc.setFontSize(size); return doc.splitTextToSize(s(t) || ' ', w); };

    const title = (t, newPage) => {
      if (newPage) { doc.addPage(); y = TOP; }
      doc.setFont('DV', 'bold'); doc.setFontSize(15); doc.setTextColor(...hex(NAVY));
      doc.text(t, PW / 2, y + 12, { align: 'center' }); y += 28;
    };
    const section = (t, need2 = 60) => {
      need(need2 + 24); y += 6;
      doc.setFont('DV', 'bold'); doc.setFontSize(9); doc.setTextColor(...hex(NAVY)); doc.text(t, M, y + 9);
      doc.setDrawColor(...hex(NAVY)); doc.setLineWidth(0.8); doc.line(M, y + 13, PW - M, y + 13); y += 19;
      doc.setTextColor(0, 0, 0);
    };
    const row = (cells, widths, o = {}) => { // o: head, labelCols, minH, spans
      const size = 8.5, pad = 4, lh = size + 2.5;
      const wrapped = cells.map((c, i) => wrap(c, widths[i] - 2 * pad, size, o.head || (o.labelCols && o.labelCols.includes(i))));
      const hgt = Math.max(o.minH || 22.5, Math.max(...wrapped.map((l) => l.length)) * lh + 2 * pad);
      need(hgt);
      let x = M;
      cells.forEach((c, i) => {
        const shade = o.head || (o.labelCols && o.labelCols.includes(i));
        if (shade) doc.setFillColor(...hex(LIGHT));
        doc.setDrawColor(0, 0, 0); doc.setLineWidth(0.5);
        doc.rect(x, y, widths[i], hgt, shade ? 'FD' : 'S');
        doc.setFont('DV', shade ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(0, 0, 0);
        const top = o.topAlign ? y + pad + size : y + (hgt - wrapped[i].length * lh) / 2 + size;
        doc.text(wrapped[i], x + pad, top, { lineHeightFactor: lh / size });
        x += widths[i];
      });
      y += hgt;
    };
    const KV = [115, 140, 115, 143];
    const kv = (rows) => rows.forEach((r) => row(r, KV, { labelCols: [0, 2] }));
    // Espacio con renglones (27 pt); el texto dictado se escribe y se completan los renglones hasta el mínimo
    const area = (v, minLines) => {
      const ls = lines(v); let used = 0; const L = 27;
      doc.setFont('DV', 'normal'); doc.setFontSize(9); doc.setTextColor(0, 0, 0);
      ls.forEach((l) => { const w = wrap(l, CW, 9); const hh = w.length * 12 + 5; need(hh);
        doc.text(w, M, y + 11, { lineHeightFactor: 1.33 }); y += hh; used += hh; });
      const pad = Math.max(ls.length ? 1 : minLines, minLines - Math.ceil(used / L));
      doc.setDrawColor(187, 187, 187); doc.setLineWidth(0.5);
      for (let i = 0; i < pad; i++) { need(L); y += L; doc.line(M, y, PW - M, y); }
    };

    const t = h.tutor || {}, p = h.paciente || {}, ex = h.examen || {};
    // Hoja 1
    title('DATOS DEL TUTOR Y DEL PACIENTE');
    section('DATOS DEL TUTOR', 30);
    row(['Nombre', s(t.nombre)], [115, 398], { labelCols: [0] });
    row(['Teléfono', s(t.telefono), 'Correo electrónico', s(t.correo)], KV, { labelCols: [0, 2] });
    row(['Dirección', s(t.direccion)], [115, 398], { labelCols: [0], minH: 72 });
    section('DATOS DEL PACIENTE (MASCOTA)', 30);
    kv([['Nombre', s(p.nombre), 'Especie', s(p.especie)], ['Raza', s(p.raza), 'Edad', s(p.edad)],
      ['Sexo', s(p.sexo), 'Estado reproductivo', s(p.estado_reproductivo)], ['Peso', s(p.peso), 'Color / señas', s(p.color)]]);
    section('AVISO DE PRIVACIDAD', 30);
    doc.setFont('DV', 'normal'); doc.setFontSize(8); doc.setTextColor(0, 0, 0);
    AVISO.forEach((x) => { const w = doc.splitTextToSize(x, CW); doc.text(w, M, y + 8, { lineHeightFactor: 1.3 }); y += w.length * 10.4 + 5; });
    y += 14;
    row(['Nombre y firma del tutor', ''], [115, 398], { labelCols: [0], minH: 50 });
    // Hoja 2 en adelante
    title('HISTORIA CLÍNICA OFTALMOLÓGICA', true);
    section('DATOS DE LA CONSULTA', 30);
    kv([['Fecha de consulta', fechaLarga(h.fecha), 'Paciente', `${s(p.nombre)} ${apellidoTutor(h)}`.trim()],
      ['Tipo de consulta', s(h.tipo), 'Médico tratante', 'Dra. Asseneth Robles Avilés']]);
    section('MOTIVO DE CONSULTA Y ANAMNESIS'); area(h.anamnesis, AREA_LINES);
    section('EXAMEN OFTALMOLÓGICO', 50);
    const EWd = [165, 115, 115, 118];
    row(['Prueba', 'Ojo derecho (OD)', 'Ojo izquierdo (OS)', 'Referencia'], EWd, { head: true });
    EXAM_ROWS.forEach(([k, label, ref]) => { const e = ex[k] || {};
      row([label, s(e.od), s(e.os), s((e.ref !== undefined && e.ref !== '') ? e.ref : ref)], EWd, { labelCols: [0] }); });
    if (y > TOP + 1) { doc.addPage(); y = TOP; }
    section('DIAGNÓSTICO'); area(h.diagnostico, AREA_LINES);
    section('TRATAMIENTO', 50);
    const TWd = [200, 60, 160, 93];
    row(['Medicamento', 'Ojo', 'Dosis y frecuencia', 'Duración'], TWd, { head: true });
    const meds = (h.tratamiento || []).map((m) => [s(m.medicamento), s(m.ojo), s(m.dosis), s(m.duracion)]);
    while (meds.length < 12) meds.push(['', '', '', '']);
    meds.forEach((r) => row(r, TWd, {}));
    section('TRATAMIENTO ORAL'); area(h.tratamiento_oral, AREA_LINES);
    if (y > TOP + 1) { doc.addPage(); y = TOP; }
    section('PLAN Y SEGUIMIENTO'); area(h.plan, AREA_LINES);
    section('OBSERVACIONES'); area(h.observaciones, OBS_LINES);
    need(70); y += 30; doc.setFont('DV', 'normal'); doc.setFontSize(9); doc.setTextColor(0, 0, 0);
    doc.text('________________________________________', PW / 2, y, { align: 'center' }); y += 13;
    doc.setFont('DV', 'bold'); doc.setTextColor(...hex(NAVY)); doc.text(ENC.nombre, PW / 2, y, { align: 'center' }); y += 12;
    doc.setFont('DV', 'normal'); doc.setFontSize(8); doc.text('Oftalmología Veterinaria · Céd. Prof. 2794452', PW / 2, y, { align: 'center' });
    const n = doc.getNumberOfPages(); for (let i = 1; i <= n; i++) marcas(i);
    return doc.output('arraybuffer');
  }

  const api = { EXAM_ROWS, buildDocx, buildPdf, carpetaNombre, baseNombre, primerNombre, apellidoTutor, fechaLarga };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Historia = api;
})(typeof window !== 'undefined' ? window : globalThis);
