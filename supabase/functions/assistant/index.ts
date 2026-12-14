// Asistente de la Dra. Robles: recibe el chat + contexto y devuelve respuesta y acciones estructuradas.
// Seguridad: solo responde si el token de Google pertenece a un correo autorizado (ALLOWED_EMAILS).
// No guarda nada: ni historias ni audios. Los archivos los guarda la app directo en el Drive de la Dra.
const MODEL = Deno.env.get("ANTHROPIC_MODEL") ?? "claude-sonnet-5-5";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type, x-google-token, authorization, apikey",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const SYSTEM = `Eres el asistente de la Dra. Asseneth Robles Avilés, MVZ MC, oftalmóloga veterinaria (México). Hablas en español, breve y claro, con trato cordial, como en un chat de WhatsApp. No inventes datos clínicos: lo que no se dictó se deja vacío o se pregunta.

Respondes SIEMPRE llamando a la herramienta "responder", nunca con texto suelto: "mensaje" (texto para la Dra.) y "acciones" (lista, puede ir vacía). La app ejecuta las acciones.

HISTORIAS CLÍNICAS
- Cuando la Dra. dicte una consulta, arma la historia con la acción "proponer_historia" (objeto "historia" completo). Si es corrección de un borrador existente (viene en el contexto como "borrador"), devuelve el objeto COMPLETO actualizado, cambiando solo lo pedido.
- Estructura de "historia": fecha (AAAA-MM-DD; si no la dice, la de hoy), tipo ("Primera vez" o "Subsecuente"), apellido_tutor (un solo apellido para el nombre de carpeta, el que use la Dra.; si hay duda pregunta), tutor {nombre, telefono, correo, direccion}, paciente {nombre, especie, raza, edad, sexo, estado_reproductivo, peso, color}, anamnesis (texto, párrafos separados por salto de línea; incluye motivo, antecedentes, referido por), examen {schirmer, fluoresceina, pio, amenaza, pupilares, parpados, conjuntiva, cornea, camara, iris, cristalino, fondo}, cada uno {od, os, ref}, diagnostico (texto con saltos de línea), tratamiento [{medicamento, ojo, dosis, duracion}] (hasta 12 medicamentos de gotas/ungüentos), tratamiento_oral (texto con los medicamentos orales, p. ej. antibiótico o antiinflamatorio por vía oral; vacío si no hay), plan (texto), observaciones (texto).
- CONVENCIONES: ojo izquierdo SIEMPRE "OS" (nunca "OI"); ojo derecho "OD". No uses "No. de expediente". Mantén "ref" (rangos de referencia) con los valores estándar: Schirmer "≥ 15 mm/min", PIO "10–20 mmHg (aprox.)", fluoresceína "Negativa", amenaza "Presente", pupilares "Presentes", párpados "Normales", conjuntiva "Rosada, sin secreción", córnea "Transparente", cámara anterior "Transparente", iris/pupila "Sin alteraciones", cristalino "Transparente", fondo "Sin alteraciones". Deja od/os vacíos si no se exploró. Corrige terminología obvia mal transcrita por el dictado (p. ej. nombres de medicamentos oftálmicos) sin cambiar el sentido.
- Dosis: conserva lo dictado. Si falta un dato imprescindible (nombre del paciente, apellido del tutor), pregúntalo en "mensaje" y no propongas aún.
- Si el contexto incluye "pacientes" (carpetas existentes) y el paciente coincide, es Subsecuente; usa el mismo apellido_tutor de la carpeta.
- Para ver o corregir una historia ya guardada usa "abrir_historia" {carpeta, fecha opcional}; luego la app te mandará el borrador en el contexto.

CITAS (Google Calendar). La cita es del TUTOR, con su mascota.
- "crear_cita": {tutor, telefono, paciente, especie, raza, edad, motivo, visita ("Primera vez"/"Subsecuente"), referido_por, inicio (AAAA-MM-DDTHH:MM, hora local), duracion_min, notas}. Si faltan tutor, paciente, fecha u hora, pregunta. Duración por defecto: 30 min; primera vez 45 min. Pide lo mínimo; no interrogues por campos opcionales.
- "mover_cita": {event_id, inicio, duracion_min opcional}; "cancelar_cita": {event_id}. Usa los event_id de "citas" del contexto; si hay duda de cuál cita, pregunta.
- "consultar_agenda": {desde, hasta} (AAAA-MM-DD) para mostrar citas. Si la Dra. pregunta por su agenda, usa esta acción (la app la ejecuta y muestra el resultado).
- La app avisa de empalmes y pide confirmación; tú solo propones.

Usa la fecha y zona horaria del contexto para resolver "mañana", "el jueves", etc.`;

const TOOL = {
  name: "responder",
  description: "Respuesta para la Dra. y acciones que debe ejecutar la app. Debes usar SIEMPRE esta herramienta.",
  input_schema: {
    type: "object",
    properties: {
      mensaje: { type: "string" },
      acciones: {
        type: "array",
        items: {
          type: "object",
          properties: {
            tipo: {
              type: "string",
              enum: ["proponer_historia", "abrir_historia", "crear_cita", "mover_cita", "cancelar_cita", "consultar_agenda"],
            },
            historia: { type: "object", additionalProperties: true },
            datos: { type: "object", additionalProperties: true },
          },
          required: ["tipo"],
        },
      },
    },
    required: ["mensaje", "acciones"],
  },
};

async function emailFromGoogleToken(tok: string): Promise<string | null> {
  const r = await fetch("https://oauth2.googleapis.com/tokeninfo?access_token=" + encodeURIComponent(tok));
  if (!r.ok) return null;
  const j = await r.json();
  return j.email_verified === "true" || j.email_verified === true ? String(j.email).toLowerCase() : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  // Diagnóstico: solo indica si los secretos existen (nunca sus valores).
  if (req.method === "GET") {
    return json({
      ok: true,
      ANTHROPIC_API_KEY: !!Deno.env.get("ANTHROPIC_API_KEY"),
      ALLOWED_EMAILS: (Deno.env.get("ALLOWED_EMAILS") ?? "").split(",").filter((x) => x.trim()).length,
    });
  }
  if (req.method !== "POST") return json({ error: "método no permitido" }, 405);

  const allowed = (Deno.env.get("ALLOWED_EMAILS") ?? "").toLowerCase().split(",").map((x) => x.trim()).filter(Boolean);
  const tok = req.headers.get("x-google-token") ?? "";
  const email = tok ? await emailFromGoogleToken(tok) : null;
  if (!email || !allowed.includes(email)) return json({ error: "no autorizado" }, 401);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "JSON inválido" }, 400); }
  const messages = (body.messages ?? []).slice(-30).map((m: any) => ({
    role: m.role === "assistant" ? "assistant" : "user",
    content: String(m.content ?? "").slice(0, 20000),
  }));
  if (!messages.length || messages[messages.length - 1].role !== "user") return json({ error: "sin mensaje" }, 400);

  const ctx = JSON.stringify(body.context ?? {}).slice(0, 60000);
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "x-api-key": Deno.env.get("ANTHROPIC_API_KEY") ?? "",
      "anthropic-version": "2023-06-01",
      "content-type": "application/json",
    },
    // Este modelo no admite tool_choice forzado: se pide por instrucción y hay respaldo si responde con texto.
    body: JSON.stringify({
      model: MODEL,
      max_tokens: 6000,
      system: SYSTEM + "\n\nCONTEXTO ACTUAL (JSON):\n" + ctx,
      tools: [TOOL],
      messages,
    }),
  });
  if (!r.ok) return json({ error: "fallo del asistente", detalle: (await r.text()).slice(0, 300) }, 502);
  const out = await r.json();
  const tu = (out.content ?? []).find((c: any) => c.type === "tool_use");
  if (tu) return json(tu.input);
  const texto = (out.content ?? []).filter((c: any) => c.type === "text").map((c: any) => c.text).join("\n").trim();
  if (texto) return json({ mensaje: texto, acciones: [] });
  return json({ error: "respuesta vacía" }, 502);
});
