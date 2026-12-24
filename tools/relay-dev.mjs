// 중계 서버를 PC에서 돌려 보기 — Cloudflare에 올리기 전 시험용
//   모의 자료:  node tools/relay-dev.mjs --mock            (인증키 불필요, 가짜 건물 1곳)
//   실제 API:   node tools/relay-dev.mjs                    (환경변수 JUSO_KEY, DATA_GO_KR_KEY, VWORLD_KEY,
//               사진 인식 ANTHROPIC_API_KEY, 쇼핑 검색 NAVER_CLIENT_ID·NAVER_CLIENT_SECRET — 있는 것만 동작)
//   포트:       --port 8787 (기본)
// 인증키는 명령줄이나 파일에 적지 말고 환경변수로만 넘긴다.
import { createServer } from "node:http";
import { handle } from "../relay/worker.js";
import { mockFetch } from "../relay/mock.js";

const args = process.argv.slice(2);
const mock = args.includes("--mock");
const port = Number(args[args.indexOf("--port") + 1]) || 8787;
const env = mock
  ? { DEV: true, MOCK: true, JUSO_KEY: "mock", DATA_GO_KR_KEY: "mock", VWORLD_KEY: "mock", ANTHROPIC_API_KEY: "mock", NAVER_CLIENT_ID: "mock", NAVER_CLIENT_SECRET: "mock", APP_TOKEN: process.env.APP_TOKEN ?? "" }
  : { DEV: true, JUSO_KEY: process.env.JUSO_KEY, DATA_GO_KR_KEY: process.env.DATA_GO_KR_KEY, VWORLD_KEY: process.env.VWORLD_KEY,
      ANTHROPIC_API_KEY: process.env.ANTHROPIC_API_KEY, AI_MODEL: process.env.AI_MODEL ?? "", AI_EFFORT: process.env.AI_EFFORT ?? "",
      NAVER_CLIENT_ID: process.env.NAVER_CLIENT_ID, NAVER_CLIENT_SECRET: process.env.NAVER_CLIENT_SECRET,
      VWORLD_DOMAIN: process.env.VWORLD_DOMAIN ?? "", APP_TOKEN: process.env.APP_TOKEN ?? "", ALLOWED_ORIGINS: process.env.ALLOWED_ORIGINS ?? "" };
const fetchImpl = mock ? mockFetch : globalThis.fetch.bind(globalThis);

createServer(async (req, res) => {
  const chunks = [];
  for await (const ch of req) chunks.push(ch);
  const body = ["GET", "HEAD", "OPTIONS"].includes(req.method) ? undefined : Buffer.concat(chunks);
  const request = new Request(`http://localhost:${port}${req.url}`, { method: req.method, headers: req.headers, body });
  const r = await handle(request, env, fetchImpl);
  res.writeHead(r.status, Object.fromEntries(r.headers));
  res.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, () => console.log(`중계 서버(${mock ? "모의 자료" : "실제 API"}) http://localhost:${port}  — 앱 설정의 중계 서버 주소에 넣으세요`));
