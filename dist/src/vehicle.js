// 자동차 시세 도우미 — 순수 함수들.
// 매뉴얼 기준은 시중매매가('중' 가격)이므로 조사자가 보험개발원 등에서 조회해 넣는다. 시가표준액(세금 기준)은 자동으로 넣지 않고, 조회할 수 없을 때 단추로 넣는 예비 금액이다.
import { norm } from "./data.js";

export const VEHICLE_SOURCES = ["보험개발원 차량기준가액", "자동차365 중고차 시세", "중고차 매매 시세", "감정서"];
export const VEHICLE_LINKS = [
  { name: "보험개발원", url: "https://www.kidi.or.kr/user/car/carprice.do" },
  { name: "자동차365 시세", url: "https://www.car365.go.kr/ccpt/cmmn/menu/redirectMenu.do?menuId=M630101000" }, // 중고차 시세(로그인 없이 차종·연식으로, 만원 단위). 평균매매가조회는 차량번호가 필요해 쓰지 않는다,
];

// 영문으로만 적힌 제작사를 한글로도 찾게 한다
const ALIAS = [[/BENZ/i, "벤츠"], [/BMW/i, "비엠더블유"], [/AUDI/i, "아우디"], [/VOLKSWAGEN|^VW/i, "폭스바겐"], [/TOYOTA/i, "토요타 도요타"], [/LEXUS/i, "렉서스"], [/HONDA/i, "혼다"],
  [/TESLA/i, "테슬라"], [/VOLVO/i, "볼보"], [/MINI/i, "미니"], [/PORSCHE/i, "포르쉐"], [/FORD/i, "포드"], [/JEEP/i, "지프"], [/LAND ?ROVER/i, "랜드로버"], [/NISSAN/i, "닛산"],
  [/PEUGEOT/i, "푸조"], [/YAMAHA/i, "야마하"], [/SUZUKI/i, "스즈키"], [/KAWASAKI/i, "가와사키"], [/HARLEY/i, "할리데이비슨"]];

export function flattenVehicles(d) {
  const out = [];
  for (const [k, names] of Object.entries(d.makers)) {
    const [type, f, maker] = k.split("|");
    const alias = ALIAS.filter(([re]) => re.test(maker)).map(([, t]) => t).join(" ");
    for (const [name, v] of Object.entries(names))
      for (let i = 0; i < v.length; i += 2) out.push({ type, foreign: f === "1", maker, name, code: v[i], base: v[i + 1], t: norm(`${maker} ${alias} ${name} ${v[i]}`) });
  }
  return out;
}

// 낱말이 모두 들어간 차. 형식이 똑같은 것 → 이름이 짧은 것 순
export function searchVehicles(list, query, type = null) {
  const words = String(query ?? "").split(/\s+/).map(norm).filter(Boolean);
  if (words.join("").length < 2) return [];
  const code = norm(query);
  return list.filter((x) => (!type || x.type === type) && words.every((w) => x.t.includes(w)))
    .sort((a, b) => (norm(b.code) === code) - (norm(a.code) === code) || a.name.length - b.name.length || b.base - a.base);
}

export const yearOf = (s) => { const m = /(19|20)\d\d/.exec(String(s ?? "")); return m ? Number(m[0]) : null; };

// 시가표준액 = 기준가격 × 경과연수별 잔가율 (천원 미만 버림). 표의 마지막 연수를 넘으면 마지막 값.
export function standardPrice(d, car, { year, atYear, business = false }) {
  if (!(year >= 1950) || !(atYear >= year)) return null;
  const key = car.type === "이륜" ? "이륜" : business ? `영업${car.type}` : car.type === "승용" && car.foreign ? "승용외산" : car.type;
  const table = d.rates[key];
  const age = atYear - year;
  const rate = table[Math.min(age, table.length - 1)];
  return { age, rate, amount: Math.floor(Math.round(car.base * rate * 1e6) / 1e6) };
}

// 세금 기준 금액을 넣고 그대로 두었는가(고치거나 시세 근거를 고르면 아님)
export const isTaxPrice = (it) => it.vref?.amount != null && it.price === it.vref.amount && !it.priceSourceType;
export const TAX_NOTE = "세금 기준 금액(시가표준액) — 시세 확인 필요";

// 넣은 시세가 참고 금액과 크게 다르면(만원·원 단위로 넣은 실수 등) 확인을 권한다
export const priceLooksOff = (price, ref) => price > 0 && ref > 0 && (price < ref * 0.4 || price > ref * 10);
