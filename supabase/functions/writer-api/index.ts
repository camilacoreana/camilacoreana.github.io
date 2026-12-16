// 복숭아숲 글쓰기 공방 — 서버 기능 (writer-api)
// 필요한 비밀값(Edge Function Secrets):
//   GEMINI_API_KEY    : 구글 Gemini API 키 (사진 글자 인식에 사용, 있으면 우선 사용)
//   ANTHROPIC_API_KEY : Claude API 키 (선택, AI 기능)
//   TEACHER_PIN       : 선생님 화면 비밀번호 (필수, 6자 이상 권장)
//   DAILY_AI_LIMIT    : 하루 AI 사용 횟수 한도 (선택, 기본 800)
//   AI_MODEL          : 사용할 모델 (선택, 기본 claude-sonnet-5-5)
//   ALLOWED_ORIGINS   : 쉼표로 구분한 허용 주소 (선택, 기본 https://camilacoreana.github.io)
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "https://camilacoreana.github.io")
  .split(",").map((s) => s.trim()).filter(Boolean);
const MODEL = Deno.env.get("AI_MODEL") || "claude-sonnet-5-5";
const DAILY_LIMIT = parseInt(Deno.env.get("DAILY_AI_LIMIT") || "800", 10);

const GENRES: Record<string, { label: string; desc: string; book: boolean; crit: [string, string, string][] }> = {
  review: { label: "서평", desc: "책을 소개하고 평가하며 추천하는 글", book: true,
    crit: [["author", "작가 소개 + 수상", "작가가 어느 나라 사람인지, 어떤 책을 썼는지 쓰기. 수상 이력이 있다면 쓰기"], ["coverintro", "표지와 내용 소개", "표지와 제목을 보고 떠오르는 질문 쓰고, 누가 누구랑 무엇을 하는 이야기인지 쓰기"], ["scene", "인상 깊은 장면", "가장 기억에 남는 장면이나 문장을 골라 쓰고, 어떤 생각을 할 수 있게 되는지 쓰기"], ["regret", "아쉬운 점", "책의 내용 또는 구성, 가격 등 아쉬운 점이 있다면 쓰기"], ["rating", "별점, 추천", "5점 만점에 몇 점인지 쓰고, 어떤 사람에게 추천하는지, 이 책을 읽으면 어떤 점이 좋은지 쓰기"]] },
  reading: { label: "독서감상문", desc: "책을 읽고 느낀 점을 쓰는 글", book: true,
    crit: [["firstimp", "첫인상", "제목과 표지를 보고 떠오르는 질문이나 생각 쓰기"], ["plot", "배경과 줄거리", "배경(장소, 시대)을 쓰고, 누가 누구랑 무엇을 하는 이야기인지 간단히 쓰기"], ["scene", "기억에 남는 장면", "가장 기억에 남는 장면을 고르고, 왜 인상 깊었는지 이유 쓰기"], ["thoughts", "책 읽고 드는 생각", "책을 읽고 나서 떠오르는 나의 경험이나 세상일을 쓰고, 읽기 전과 달라진 생각이나 앞으로의 다짐 쓰기"], ["stars", "별점", "별점(5개 만점)과 추천할 친구를 이유와 함께 쓰기"]] },
  life: { label: "생활문", desc: "내가 겪은 일과 그때의 마음을 쓰는 글", book: false,
    crit: [["event", "겪은 일", "언제, 어디서, 누구와 무슨 일이 있었는지 쓰기"], ["detail", "생생한 장면", "눈으로 본 것, 소리를 들은 것 등 장면을 자세히 쓰기"], ["feeling", "그때의 마음", "그때의 마음이나 기분이 어땠는지 쓰기"], ["meaning", "깨달은 점", "그 일로 깨달은 점이나 달라진 생각 쓰기"]] },
  opinion: { label: "주장하는 글", desc: "내 의견을 까닭과 함께 밝히는 글", book: false,
    crit: [["issue", "문제 상황", "최근 이 문제 상황이 드러나는 세상일 쓰기"], ["claim", "나의 주장", "주장이 분명하게 드러나게 쓰기"], ["reason1", "근거 1", "주장을 뒷받침하는 근거를 나의 경험 또는 구체적 자료와 함께 쓰기"], ["reason2", "근거 2", "주장을 뒷받침하는 근거를 나의 경험 또는 구체적 자료와 함께 쓰기"], ["conclusion", "마무리", "주장을 다시 강조하고, 개인이나 사회가 실천해야 할 일 쓰기"]] },
  explain: { label: "설명하는 글", desc: "어떤 대상을 알기 쉽게 알려 주는 글", book: false,
    crit: [["subject", "대상 소개", "무엇을 설명하는지 처음에 소개했나"], ["info", "정확한 내용", "내용이 정확하고 읽는 사람이 궁금할 점을 담았나"], ["structure", "짜임", "처음-가운데-끝으로 나누어 차례대로 설명했나"], ["example", "예시·비교", "예를 들거나 비교해서 이해하기 쉽게 했나"]] },
  letter: { label: "편지", desc: "마음을 전하고 싶은 사람에게 쓰는 글", book: false,
    crit: [["greeting", "받는 사람과 첫인사", "받는 사람을 부르고 첫 인사말 쓰기"], ["purpose", "쓰는 까닭", "편지를 왜 쓰는지 이유 쓰기"], ["body", "전하고 싶은 이야기", "전하고 싶은 마음과 이야기를 자세히 쓰기"], ["closing", "끝인사", "끝인사, 날짜, 쓴 사람 쓰기"]] },
  free: { label: "자유 글", desc: "정해진 틀 없이 자유롭게 쓰는 글", book: false,
    crit: [["content", "내용", "하고 싶은 말이 분명하고 내용이 알찬가"], ["structure", "짜임", "처음-가운데-끝이 자연스럽게 이어지나"], ["expression", "표현", "생생한 표현이나 꾸며 주는 말을 썼나"], ["voice", "나만의 생각", "나만의 생각이나 느낌이 드러나나"]] },
};
const gOf = (k: unknown) => GENRES[String(k || "review")] || GENRES.review;

class HttpErr extends Error { constructor(public status: number, public code: string, msg: string) { super(msg); } }
const str = (v: unknown, max: number) => String(v ?? "").slice(0, max);
const int = (v: unknown) => { const n = parseInt(String(v), 10); return Number.isFinite(n) ? n : 0; };

function cors(req: Request) {
  const o = req.headers.get("origin") || "";
  const allow = ORIGINS.includes(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : ORIGINS[0];
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "content-type, authorization, apikey, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

/* ---------------- AI ---------------- */
async function claude(content: unknown[], maxTokens = 4096): Promise<string> {
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) throw new HttpErr(503, "no_ai", "AI 키가 아직 설정되지 않았어요.");
  const { data: ok, error } = await sb.rpc("bump_writing_ai_usage", { p_limit: DAILY_LIMIT });
  if (error) throw new HttpErr(500, "server", "사용량 확인 실패");
  if (!ok) throw new HttpErr(429, "daily_limit", "오늘 AI 사용 횟수를 다 썼어요.");
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages: [{ role: "user", content }] }),
  });
  if (r.status === 429 || r.status === 529) throw new HttpErr(429, "rate_limited", "AI가 바빠요.");
  if (!r.ok) { console.error("anthropic", r.status, await r.text()); throw new HttpErr(502, "ai_failed", "AI 응답 실패"); }
  const j = await r.json();
  return (j.content || []).filter((c: { type: string }) => c.type === "text").map((c: { text: string }) => c.text).join("");
}
type GM = { name: string; thinking?: boolean };
function geminiModels(): GM[] {
  const o = Deno.env.get("GEMINI_MODEL");
  return [...(o ? [{ name: o }] : []), { name: "gemini-2.5-flash", thinking: false }, { name: "gemini-2.5-flash-lite" }, { name: "gemini-flash-lite-latest" }, { name: "gemini-flash-latest" }];
}
async function gemini(parts: unknown[]): Promise<string> {
  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) throw new HttpErr(503, "no_ai", "AI 키가 아직 설정되지 않았어요.");
  const { data: ok, error } = await sb.rpc("bump_writing_ai_usage", { p_limit: DAILY_LIMIT });
  if (error) throw new HttpErr(500, "server", "사용량 확인 실패");
  if (!ok) throw new HttpErr(429, "daily_limit", "오늘 AI 사용 횟수를 다 썼어요.");
  const start = Date.now(); let busy = false;
  for (const m of geminiModels()) {
    const left = 110_000 - (Date.now() - start);
    if (left < 5000) break;
    const gen: Record<string, unknown> = { responseMimeType: "application/json", temperature: 0.1 };
    if (m.thinking === false) gen.thinkingConfig = { thinkingBudget: 0 };
    const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), Math.min(50_000, left));
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${m.name}:generateContent`, {
        method: "POST", signal: ctrl.signal,
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: gen }),
      });
      clearTimeout(timer);
      if (r.ok) {
        const j = await r.json();
        return (j?.candidates?.[0]?.content?.parts || []).map((p: { text?: string }) => p.text ?? "").join("");
      }
      console.error("gemini", m.name, r.status, (await r.text()).slice(0, 300));
      if (r.status === 429 || r.status >= 500) busy = true;
    } catch (_e) { clearTimeout(timer); busy = true; console.error("gemini timeout", m.name); }
  }
  throw busy ? new HttpErr(429, "rate_limited", "AI가 바빠요.") : new HttpErr(502, "ai_failed", "AI 응답 실패");
}
function parseJSON(t: string) {
  let s = String(t || "").trim();
  const m = s.match(/```(?:json)?\s*([\s\S]*?)```/); if (m) s = m[1];
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a < 0 || b < 0) throw new HttpErr(502, "ai_failed", "AI 응답 형식 오류");
  return JSON.parse(s.slice(a, b + 1));
}

async function doOcr(p: Record<string, unknown>) {
  const imgs = Array.isArray(p.images) ? p.images.slice(0, 4) : [];
  if (!imgs.length) throw new HttpErr(400, "bad", "사진이 없어요.");
  const g = gOf(p.genre); const about = str(p.about, 200);
  const datas = imgs.map((d) => {
    const s = String(d);
    if (s.length > 2_500_000) throw new HttpErr(413, "too_big", "사진이 너무 커요.");
    return s;
  });
  const prompt = `너는 초등학생이 종이에 손으로 쓴 ${g.label} 원고를 글자로 옮겨 적는 도우미야.
첨부한 사진 ${imgs.length}장(여러 장이면 1쪽부터 순서대로 이어지는 글)의 손글씨를 옮겨 적어.
글 종류: ${g.label}${about ? "\n참고: " + about : ""}

규칙:
1. 학생이 쓴 그대로 옮겨. 맞춤법, 띄어쓰기, 문장부호가 틀려도 절대 고치지 마. 낱말을 더하거나 빼지도 마.
2. 원고지나 줄 공책의 줄바꿈은 무시하고 이어서 적어. 학생이 문단을 바꾼 곳(들여쓰기, 줄을 비움)만 빈 줄(\\n\\n)로 나눠.
3. 줄을 그어 지운 글자는 빼고, 끼워 넣은 글자(∨ 표시 등)는 그 자리에 넣어.
4. 글씨가 흐리거나 모양이 애매해서 확실하지 않은 낱말은 네가 가장 그럴듯하게 읽은 글자로 적고 [[ ]]로 감싸. 예: 나는 [[주인공]]이 부러웠다. 확실하지 않으면 망설이지 말고 표시해.
5. 학년·반·이름 같은 머리글은 빼고 본문만 적어. (편지의 받는 사람, 끝인사, 날짜, 쓴 사람은 본문이니 그대로 적어. 편지의 끝인사, 날짜, 쓴 사람은 줄바꿈 한 번(\\n)으로 한 줄씩 나눠.) 학생이 손으로 쓴 글 제목이 있으면 본문에 넣지 말고 title에 따로 적어. 책 제목이나 인쇄된 글자는 title이 아니야. 제목이 없으면 빈 문자열로 둬.
6. 사진이 표로 된 활동지라면, 인쇄된 글자(칸 이름, '~쓰기' 같은 안내 문구, 도서명·지은이·출판사 칸)는 모두 빼고 학생이 손으로 쓴 글만 옮겨.
7. 옮긴 글을 아래 ${["","한","두","세","네","다섯","여섯","일곱","여덟"][g.crit.length] || g.crit.length} 칸에 나눠 담아.
${g.crit.map((c) => "- " + c[0] + " (" + c[1] + "): " + c[2]).join("\n")}
   - 활동지라면 칸 이름이 같거나 비슷한 칸에 쓴 손글씨를 그 칸에 담아.
   - 활동지가 아니면 글의 차례를 지키면서 내용에 가장 알맞은 칸에 문단을 나눠 담아. 맞는 칸이 없는 문장은 바로 앞 문장과 같은 칸에 넣어.
   - 글을 고치거나 줄이거나 보태지 마. 쓴 글이 하나도 빠지지 않게 해. 내용이 없는 칸은 빈 문자열로 둬.

JSON 하나만 출력해: {"readable": true 또는 false, "title": "학생이 쓴 글 제목", "sections": {${g.crit.map((c) => '"' + c[0] + '": "그 칸에 담은 글"').join(", ")}}, "note": "사진에 대한 짧은 안내(문제가 없으면 빈 문자열)"}
글을 읽을 수 없는 사진(너무 흐림, 글이 없음 등)이면 readable을 false로, note에 초등학생이 이해할 말로 이유를 적어.`;
  const r = Deno.env.get("GEMINI_API_KEY")
    ? parseJSON(await gemini([...datas.map((d) => ({ inline_data: { mime_type: "image/jpeg", data: d } })), { text: prompt }]))
    : parseJSON(await claude([...datas.map((d) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: d } })), { type: "text", text: prompt }], 6000));
  const sections: Record<string, string> = {};
  const src = (r.sections && typeof r.sections === "object") ? r.sections as Record<string, unknown> : {};
  for (const c of g.crit) sections[c[0]] = str(src[c[0]], 8000);
  const text = str(r.text, 20000) || g.crit.map((c) => sections[c[0]]).filter(Boolean).join("\n\n");
  return { readable: !!r.readable, title: str(r.title, 60).trim(), sections, text, note: str(r.note, 300) };
}

async function doSpell(p: Record<string, unknown>) {
  const g = gOf(p.genre); const text = str(p.text, 12000);
  if (!text.trim()) throw new HttpErr(400, "bad", "글이 없어요.");
  const r = parseJSON(await claude([{ type: "text", text: `너는 초등학교 4~6학년 학생이 쓴 ${g.label}에서 맞춤법을 고쳐 주는 국어 선생님이야.
아래 <글>에서 맞춤법, 띄어쓰기, 문장부호(마침표 빠짐 등)만 고쳐. 표준 한국어 맞춤법 기준으로.
낱말 고르기, 문장 순서, 내용, 표현, 말투는 절대 바꾸지 마. 문장을 새로 만들거나 다듬지 마. 줄바꿈은 그대로 둬.

출력은 JSON 하나만: {"segments":[ ... ]}
segments는 원문을 앞에서부터 순서대로 나눈 조각의 배열이야. 조각은 두 종류:
- 고치지 않은 부분: {"t":"원문 그대로"}
- 고친 부분: {"b":"원래 쓴 글자","a":"고친 글자","why":"초등학생이 이해할 수 있는 짧은 이유"}
중요한 규칙:
1. 모든 조각의 t와 b를 순서대로 이으면 원문과 글자 하나, 띄어쓰기 하나, 줄바꿈 하나까지 똑같아야 해.
2. 고친 부분은 낱말 하나나 어절 두어 개 정도로 짧게. 띄어쓰기를 고칠 때는 앞뒤 낱말을 함께 넣어서 b와 a가 공백만으로 되지 않게 해. 예: {"b":"먹었다그리고","a":"먹었다. 그리고","why":"문장이 끝나면 마침표를 찍고 띄어 써요."}
3. why는 한 문장, 다정한 말투로. 예: "'안'과 '않'은 달라요. '아니하'로 바꿀 수 있으면 '않'이에요."
4. 틀린 곳이 없으면 {"segments":[{"t":"원문 전체"}]}.

<글>
${text}
</글>` }], 8000));
  return { segments: Array.isArray(r.segments) ? r.segments : [] };
}

async function doCoach(p: Record<string, unknown>) {
  const g = gOf(p.genre); const grade = int(p.grade) || 5;
  const text = str(p.text, 12000); const about = str(p.about, 200);
  const round = Math.max(1, Math.min(10, int(p.round) || 1));
  const prevQ = (Array.isArray(p.prevQuestions) ? p.prevQuestions : []).slice(0, 3).map((q) => "- " + str(q, 300));
  const prevText = str(p.prevText, 12000);
  const prev = prevText ? `\n<지난번에 준 질문>\n${prevQ.join("\n")}\n</지난번에 준 질문>\n<지난번 글>\n${prevText}\n</지난번 글>\n` : "";
  const r = parseJSON(await claude([{ type: "text", text: `너는 초등학교 도서관에서 ${grade}학년 학생의 글쓰기를 돕는 다정한 선생님이야. 학생이 쓴 글은 '${g.label}'(${g.desc})이야.
가장 중요한 규칙: 학생의 글을 대신 써 주지 마. 고친 문장, 예시 문장, 바꿀 낱말을 절대 제시하지 마. 학생이 스스로 생각하고 고칠 수 있도록 질문만 해.

${about ? (g.book ? "읽은 책: " : "글감: ") + about : ""}
이번이 ${round}번째로 보여 주는 거야.
${prev}
<지금 글>
${text}
</지금 글>

${g.label}의 ${["","한","두","세","네","다섯","여섯","일곱","여덟"][g.crit.length] || g.crit.length} 가지 요소로 살펴봐:
${g.crit.map((c) => "- " + c[0] + "(" + c[1] + "): " + c[2]).join("\n")}
그리고 flow(글의 흐름): 문단 나눔, 같은 말 되풀이, 앞뒤 연결.

JSON 하나만 출력해:
{"praise":"이 글에서 구체적으로 잘한 점 1~2문장(지난번보다 나아진 점이 있으면 꼭 알아봐 줘)",
 "checks":{${g.crit.map((c) => '"' + c[0] + '":0').join(",")}},
 "questions":[{"area":"${g.crit.map((c) => c[0]).join("|")}|flow","q":"학생이 생각해 볼 질문 한 문장","hint":"생각의 실마리가 되는 짧은 힌트(답이나 예시 문장은 주지 말 것)"}],
 "done": false}
checks 값: 0=없음, 1=조금 있음, 2=충분함.
questions는 가장 부족한 요소부터 최대 3개. 맞춤법 지적은 하지 마. 모든 요소가 2라면 questions는 0~1개로 하고 done을 true로.
${grade}학년이 바로 이해할 쉬운 말로, 다정한 반말(예: "~는 어땠어?", "~를 써 보면 어떨까?")로 써.` }], 2000));
  return r;
}

/* ---------------- 저장 ---------------- */
type Who = { grade: number; cls: number; num: number; name: string };
function who(p: Record<string, unknown>): Who {
  const w = { grade: int(p.grade), cls: int(p.cls), num: int(p.num), name: str(p.name, 20).trim() };
  if (!w.grade || !w.cls || !w.num || !w.name) throw new HttpErr(400, "bad", "학생 정보가 없어요.");
  return w;
}
const sameWho = (row: Who, w: Who) => row.grade === w.grade && row.cls === w.cls && row.num === w.num && row.name === w.name;

async function doSave(p: Record<string, unknown>) {
  const id = str(p.id, 40);
  if (!/^[a-z0-9]{6,40}$/.test(id)) throw new HttpErr(400, "bad", "잘못된 글 번호");
  const doc = (p.doc && typeof p.doc === "object") ? p.doc as Record<string, unknown> : null;
  if (!doc) throw new HttpErr(400, "bad", "글이 없어요.");
  const w = who(doc);
  const body = JSON.stringify(doc);
  if (body.length > 200_000) throw new HttpErr(413, "too_big", "글이 너무 길어요.");
  const { data: ex } = await sb.from("writings").select("grade,cls,num,name").eq("id", id).maybeSingle();
  if (ex && !sameWho(ex as Who, w)) throw new HttpErr(403, "not_yours", "다른 친구의 글이에요.");
  const { error } = await sb.from("writings").upsert({
    id, ...w, genre: str(doc.genre, 20), status: str(doc.status, 20), data: doc, updated_at: new Date().toISOString(),
  });
  if (error) { console.error(error); throw new HttpErr(500, "server", "저장 실패"); }
  return { ok: true };
}
async function doFind(p: Record<string, unknown>) {
  const w = who(p);
  const { data, error } = await sb.from("writings").select("id,data,updated_at")
    .eq("grade", w.grade).eq("cls", w.cls).eq("num", w.num).eq("name", w.name)
    .order("updated_at", { ascending: false }).limit(8);
  if (error) throw new HttpErr(500, "server", "불러오기 실패");
  return { items: (data || []).map((r) => ({ id: r.id, data: r.data })) };
}

/* ---------------- 선생님 ---------------- */
async function checkPin(p: Record<string, unknown>) {
  const pin = Deno.env.get("TEACHER_PIN");
  if (!pin) throw new HttpErr(503, "no_pin", "선생님 비밀번호가 아직 설정되지 않았어요.");
  const given = str(p.pin, 100);
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(pin);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  if (diff !== 0) { await new Promise((r) => setTimeout(r, 1200)); throw new HttpErr(401, "bad_pin", "비밀번호가 달라요."); }
}
async function doTList(p: Record<string, unknown>) {
  await checkPin(p);
  const { data, error } = await sb.from("writings").select("id,data,updated_at").order("updated_at", { ascending: false }).limit(1000);
  if (error) throw new HttpErr(500, "server", "불러오기 실패");
  return { items: (data || []).map((r) => ({ id: r.id, ...(r.data as Record<string, unknown>) })) };
}
async function doTDelete(p: Record<string, unknown>) {
  await checkPin(p);
  const id = str(p.id, 40);
  const { error } = await sb.from("writings").delete().eq("id", id);
  if (error) throw new HttpErr(500, "server", "삭제 실패");
  return { ok: true };
}

async function doTUpdate(p: Record<string, unknown>) {
  await checkPin(p);
  const id = str(p.id, 40);
  const title = str(p.finalTitle, 200).trim(), text = str(p.finalText, 20000).trim();
  if (!text) throw new HttpErr(400, "bad", "본문이 비어 있어요");
  const { data: row, error: e1 } = await sb.from("writings").select("data").eq("id", id).maybeSingle();
  if (e1) throw new HttpErr(500, "server", "불러오기 실패");
  if (!row) throw new HttpErr(404, "not_found", "글이 없어요");
  const d = { ...(row.data || {}) } as Record<string, unknown>;
  if (d.finalTextOriginal === undefined) { d.finalTextOriginal = d.finalText ?? ""; d.finalTitleOriginal = d.finalTitle ?? ""; }
  d.finalTitle = title; d.finalText = text; d.teacherEditedAt = Date.now();
  const { error } = await sb.from("writings").update({ data: d }).eq("id", id);
  if (error) throw new HttpErr(500, "server", "저장 실패");
  return { ok: true, finalTitle: title, finalText: text };
}

/* ---------------- '나도 읽어볼래!' 반응 ---------------- */
async function doWantRead(p: Record<string, unknown>) {
  const id = str(p.id, 40), delta = Number(p.delta) === -1 ? -1 : 1;
  const { data: row } = await sb.from("writings").select("status,data").eq("id", id).maybeSingle();
  const g = row && (row.data as Record<string, unknown>)?.genre || "review";
  if (!row || row.status !== "submitted" || !["review", "reading"].includes(String(g))) throw new HttpErr(404, "not_found", "글이 없어요");
  const { data, error } = await sb.rpc("bump_want_read", { p_id: id, p_delta: delta });
  if (error) throw new HttpErr(500, "server", "저장 실패");
  return { wantRead: data };
}

/* ---------------- 책 표지 (예스24 Open API) ---------------- */
const norm = (s: unknown) => String(s ?? "").toLowerCase().replace(/[\s\p{P}\p{S}]/gu, "");
const coverKey = (title: unknown, author: unknown) => norm(title) + "|" + norm(author);
async function yesLookup(title: string, author: string, publisher: string): Promise<{ cover: string; link: string; itemId: number } | null> {
  const key = Deno.env.get("YES24_API_KEY");
  if (!key || !title) return null;
  const tryQuery = async (q: string) => {
    const u = new URL("https://apis.yes24.com/v1/goods/itemList");
    u.searchParams.set("query", q); u.searchParams.set("category", "BOOK"); u.searchParams.set("pageSize", "10");
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 6000);
    try {
      const r = await fetch(u, { headers: { "X-Api-Key": key }, signal: ctl.signal });
      if (!r.ok) return [];
      const j = await r.json();
      return Array.isArray(j?.data?.items) ? j.data.items as Record<string, unknown>[] : [];
    } catch { return []; } finally { clearTimeout(tm); }
  };
  const nt = norm(title), na = norm(author), np = norm(publisher);
  const score = (it: Record<string, unknown>) => {
    const t = norm(it.title), a = norm(it.author), p = norm(it.publisher);
    let s = 0;
    if (t === nt) s += 10; else if (t.startsWith(nt) || nt.startsWith(t)) s += 6; else if (t.includes(nt) || nt.includes(t)) s += 3; else return -1;
    if (na && a && (a.includes(na) || na.includes(a))) s += 5;
    if (np && p && (p.includes(np) || np.includes(p))) s += 2;
    if (String(it.adultYn) === "Y") return -1;
    return s;
  };
  let items = await tryQuery([title, author].filter(Boolean).join(" "));
  if (!items.length && author) items = await tryQuery(title);
  let best: Record<string, unknown> | null = null, bs = -1;
  for (const it of items) { const s = score(it); if (s > bs) { bs = s; best = it; } }
  if (!best || bs < 3 || !best.cover) return null;
  return { cover: String(best.cover), link: String(best.link || ""), itemId: Number(best.itemId) || 0 };
}
async function coversFor(books: { title: string; author: string; publisher: string }[]) {
  const out = new Map<string, { cover: string; link: string } | null>();
  const keys = [...new Set(books.map((b) => coverKey(b.title, b.author)))].filter((k) => k !== "|");
  if (!keys.length) return out;
  const { data } = await sb.from("book_covers").select("key,cover,link,found,updated_at").in("key", keys);
  const now = Date.now();
  for (const r of data || []) {
    const fresh = r.found || (now - Date.parse(String(r.updated_at)) < 3 * 86400_000); // 못 찾은 책은 3일 뒤 다시 찾기
    if (fresh) out.set(r.key, r.found ? { cover: r.cover, link: r.link } : null);
  }
  if (!Deno.env.get("YES24_API_KEY")) return out;
  const missing = keys.filter((k) => !out.has(k)).slice(0, 8);
  await Promise.all(missing.map(async (k) => {
    const b = books.find((x) => coverKey(x.title, x.author) === k)!;
    const f = await yesLookup(b.title, b.author, b.publisher);
    out.set(k, f ? { cover: f.cover, link: f.link } : null);
    await sb.from("book_covers").upsert({ key: k, cover: f?.cover ?? null, link: f?.link ?? null, item_id: f?.itemId ?? null, found: !!f, updated_at: new Date().toISOString() });
  }));
  return out;
}

/* ---------------- 친구들의 글 (공개 갤러리) ---------------- */
async function doGallery() {
  const { data, error } = await sb.from("writings").select("id,data,updated_at").eq("status", "submitted")
    .order("updated_at", { ascending: false }).limit(500);
  if (error) throw new HttpErr(500, "server", "불러오기 실패");
  const items = (data || []).map((r) => {
    const d = (r.data || {}) as Record<string, unknown>;
    const b = (d.book && typeof d.book === "object") ? d.book as Record<string, unknown> : null;
    return {
      id: r.id, grade: d.grade, cls: d.cls, name: d.name, genre: d.genre,
      book: b ? { title: str(b.title, 200), author: str(b.author, 200), publisher: str(b.publisher, 200) } : null, topic: d.topic,
      finalTitle: d.finalTitle, finalText: d.finalText, stars: d.stars, recommendTo: d.recommendTo,
      updatedAt: d.updatedAt || Date.parse(String(r.updated_at)),
    } as Record<string, unknown> & { book: { title: string; author: string; publisher: string } | null };
  });
  try {
    const ids = items.map((x) => x.id as string);
    if (ids.length) {
      const { data: rx } = await sb.from("writing_reactions").select("writing_id,want_read").in("writing_id", ids);
      const m = new Map((rx || []).map((r: { writing_id: string; want_read: number }) => [r.writing_id, r.want_read]));
      for (const x of items) x.wantRead = m.get(x.id as string) || 0;
    }
  } catch (e) { console.error("reactions", e); }
  try {
    const books = items.map((x) => x.book).filter((b): b is { title: string; author: string; publisher: string } => !!(b && b.title));
    const cv = await coversFor(books);
    for (const x of items) if (x.book && x.book.title) { const c = cv.get(coverKey(x.book.title, x.book.author)); if (c) { x.cover = c.cover; x.coverLink = c.link; } }
  } catch (e) { console.error("covers", e); }
  return { items };
}

const ACTIONS: Record<string, (p: Record<string, unknown>) => Promise<unknown>> = {
  ocr: doOcr, spell: doSpell, coach: doCoach, save: doSave, find: doFind, gallery: doGallery, want_read: doWantRead,
  t_check: async (p) => { await checkPin(p); return { ok: true }; }, t_list: doTList, t_delete: doTDelete, t_update: doTUpdate,
};

Deno.serve(async (req) => {
  const h = cors(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: h });
  const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...h, "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ code: "bad", message: "POST only" }, 405);
  try {
    const p = await req.json();
    const fn = ACTIONS[String(p?.action)];
    if (!fn) throw new HttpErr(400, "bad", "알 수 없는 요청");
    return json(await fn(p));
  } catch (e) {
    if (e instanceof HttpErr) return json({ code: e.code, message: e.message }, e.status);
    console.error(e);
    return json({ code: "server", message: "서버 오류" }, 500);
  }
});
