import sys,io,re,json
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding='utf-8')
L=open(sys.argv[1],encoding='utf-8').read().split('\n')
def line(n): return L[n-1].strip()
NUM=re.compile(r'^-?[0-9][0-9,]*(\.[0-9]+)?$')
def num(t): return float(t.replace(',','')) if '.' in t else int(t.replace(',',''))
def grouped(a,b,groups,size=3):
    rows=[];
    for n in range(a,b+1):
        s=line(n)
        if not s or re.fullmatch(r'[0-9]{3}',s): continue
        tk=s.split(' '); i=0
        while i<len(tk) and not (tk[i]=='-' or NUM.match(tk[i])): i+=1
        name=' '.join(tk[:i]); vals=tk[i:]
        if not name: raise SystemExit(f'no name at {n}: {s}')
        g=[];j=0
        while j<len(vals):
            if vals[j]=='-': g.append(None); j+=1
            else:
                trip=vals[j:j+size]
                if len(trip)<size or not all(NUM.match(x) for x in trip): raise SystemExit(f'bad triple {n}: {s}')
                g.append([num(x) for x in trip]); j+=size
        amb=len(g)!=len(groups)
        while len(g)<len(groups): g.append(None)
        row={'use':name}
        for k,v in zip(groups,g): row[k]=v
        if amb: row['ambiguous']=True
        rows.append(row)
    return rows
LMH='[下, 中, 上]'
out={'_source':'2026 화재피해액 산정매뉴얼 부록 [별표 5] 부대설비 재설비비 단가표 (출전: 한국화재보험협회 특수건물 보험가액 평가기준표 내 부대설비, 한국감정원 건물신축단가표)',
 '_note':'표마다 (예시) 표기. 값은 [下, 中, 上]. null은 원문 "-"(해당 없음). ambiguous=true는 원문 행의 칸 수가 모자라 어느 열이 비었는지 불분명한 행 — 화면에서 직접 입력하게 한다',
 '_usage':'실질적·구체적 방식: 단위당 단가 × 피해단위 × [1-(0.8×경과연수/내용연수)] × 손해율(표3-6). 내용연수는 별표4 건물 내용연수. 품질·규격·제작사에 따라 보정',
 'electric':{
  'fireDetectionBroadcastTV':{'_title':'1) P형 화재탐지설비, 방송설비, TV공시청 설비','_unit':'천원/㎡','columns':['pTypeFireDetection','broadcast','tvAntenna'],
     'rows':grouped(6589,6616,['pTypeFireDetection','broadcast','tvAntenna'])},
  'lightningDataHA':{'_title':'2) 피뢰침설비, DATA설비, H/A설비','_unit':'천원/㎡','columns':['lightningRod','data','homeAutomation'],
     'rows':grouped(6623,6650,['lightningRod','data','homeAutomation'])},
  'rTypeFireDetection':{'_title':'R형 화재탐지설비','_unit':'천원/㎡',
     '_note':'원문 머리글은 下·中·上이나 값은 P형 화재탐지설비 中 단가의 2배(간이형)·3배(일체복합형)·4배(외국제품)임을 확인(예: 아파트 P형 中 9.5 → 19/28.5/38). 원문 단위 표기는 (천원)이나 P형과 같은 ㎡당 단가',
     'rows':[{'use':r['use'],'simple2x':(r['v'] or [None]*3)[0],'integrated3x':(r['v'] or [None]*3)[1],'foreign4x':(r['v'] or [None]*3)[2]} for r in grouped(6707,6734,['v'])]},
  'substationEtc':{'_title':'3) 변전설비, 발전설비, 전화교환대설비, 주차관제설비, 플로어닥트, System Box','_unit':'천원','items':[
     {'group':'변전설비','name':'특고압 정식(1)','per':'KVA','values':[150,200,250]},
     {'group':'변전설비','name':'특고압 정식(2)','per':'KVA','values':[80,140,200]},
     {'group':'변전설비','name':'특고압 약식, 고압(6.6KV, 3.3KV)','per':'KVA','values':[80,130,180]},
     {'group':'발전설비','name':'디젤엔진 발전기','per':'Kw','values':[120,160,200]},
     {'group':'발전설비','name':'가스 발전기','per':'Kw','values':[500,625,750]},
     {'group':'전화교환대설비','name':'기계식','per':'회선','values':[235,263,290]},
     {'group':'전화교환대설비','name':'자동전자식','per':'회선','values':[150,225,300]},
     {'group':'주차관제설비','name':'유인계산','per':'SET','values':[3000,4500,6000]},
     {'group':'주차관제설비','name':'무인계산','per':'SET','values':[22000,29500,35000]},
     {'group':'주차관제설비','name':'신호설비시(주차바닥면적기준)','per':'㎡','values':[5,6,7]},
     {'group':'플로어닥트설비','name':'전화, 전열설비, 플로어닥트 배선 시(설치바닥면적기준)','per':'㎡','values':[30,39,48]},
     {'group':'System Box설비','name':'전화, 전열설비, System Box 설치배선 시(설치바닥면적 기준)','per':'㎡','values':[25,28.5,32]}]},
  'notes':['전자식 피뢰침 4,500,000~8,000,000원/set, XIT/DAD 접지봉 5,000,000~6,000,000원/set 보정 가능',
           'CATV HEAD END 14,000,000~21,000,000원/set, 위성안테나 400,000~600,000원/set 보정 가능',
           '중고품 설치 시 감가하여 보정']},
 'fireSuppression':{'_title':'2. 소화설비','_unit':'천원','items':[
     {'name':'옥내소화전설비','per':'개소','values':[3000,3500,4000]},
     {'name':'스프링클러설비','per':'헤드','values':[140,155,170]},
     {'name':'연결살수설비','per':'헤드','values':[220,250,280]},
     {'name':'포소화설비(분말 포함)','per':'헤드','values':[200,235,270]},
     {'name':'하론가스소화설비 용기(68ℓ/50kg)','per':'병','values':[2700,3050,3400]},
     {'name':'청정약제소화설비','per':'병','values':[2400,2800,3200]},
     {'name':'CO₂ 가스소화설비 용기(68ℓ/45kg)','per':'병','values':[500,550,600]},
     {'name':'FE-13(200Lb/50kg)','per':'병','values':[3100,3500,3900]},
     {'name':'FM-200(68Lb/50kg)','per':'병','values':[4000,5000,6000]},
     {'name':'INERGEN(90L)','per':'병','values':[2500,2750,3000]},
     {'name':'NAFS-Ⅲ(68L/50kg)','per':'병','values':[2500,3000,3500]}]},
 'sanitary':{'_title':'3. 위생설비, 급배수, 급탕설비','_unit':'천원/㎡',
   '_note':'① 급탕 설치(급배수+급탕), ② 급탕 미설치. 위생기구·위생배관·장비 포함, 품질에 따라 차등',
   'rows':[]},
 'sanitaryByFixtureUnit':{'_title':'위생기구 단위수에 의한 산정 (바닥면적 산정이 곤란한 경미한 설비)',
   '_unit':'원문 표기 천원/㎡ (위생기구 단위당 단가로 보임 — 확인 필요)',
   'appliesTo':'일반주택, 고급주택, 아파트, 연립주택, 점포 및 상가, 창고, 공장, 저온 및 냉동창고, 냉동공장, 아파트형 공장, 사무실(5층 이하), 주유소 등',
   'items':[{'material':'SPP(백강관)','range':[350,500]},{'material':'동관','range':[400,550]},{'material':'STS(스텐레스스틸관)','range':[500,600]}],
   'unitCount':{'supplyOnly':{'세면기·소변기·대변기·싱크·욕조(샤워부착 포함)·샤워·비데':1,'수전류':0.5},
                'supplyAndHot':{'세면기·싱크·욕조(샤워부착 포함)·샤워·비데':2,'혼합수전류':1},
                '_note':'위생기구에 부착된 수전은 별도 계산하지 않음'}},
 'hvac':{'_title':'4. 냉·난방설비','_unit':'천원/㎡',
   'coolingHeating':{'_title':'1) 냉난방설비','columns':['fanCoil','duct','ductAndFanCoil'],
       'rows':grouped(6925,6937,['fanCoil','duct','ductAndFanCoil'])},
   'heating':{'_title':'난방시설','columns':['hotWaterOil','steamOil'],'rows':grouped(6942,6956,['hotWaterOil','steamOil'])},
   'solarElectric':{'_title':'2) 태양열(급탕) 및 전기난방설비 — 급탕(태양열) 450ℓ 기준, 난방(축열식 전기온돌)','values':[70,80,90]},
   'heatPump':{'_title':'3) 히트펌프설비','columns':['EHP','GHP'],'_note':'원문 열 이름 CHP(가스식)는 본문의 GHP',
       'rows':grouped(6972,6976,['EHP','GHP'])},
   'notes':['단독주택 및 고급주택의 개별난방 가스보일러는 40,000~70,000원/㎡ 보정',
            '건물에 정착되지 않은 냉난방 설비(Window·Package Type 에어컨, 공기청정기 등)는 제외',
            '간이난방시설(합성수지호스, 약식 아궁이 보일러)은 보정하지 않음']},
}
# 위생 단가표: '이름' 줄 뒤에 ①/② 줄
san=[];cur=None
a=[i for i in range(6796,6873) if line(i).startswith('일반주택')][0]
for n in range(a,6873):
    s=line(n)
    if not s or re.fullmatch(r'[0-9]{3}',s): continue
    m=re.match(r'^(?:(.+?) )?([①②]) ([0-9]+) ([0-9]+) ([0-9]+)',s)
    if m:
        if m.group(1) and not m.group(1).startswith('급배수'): cur={'use':m.group(1)}; san.append(cur)
        cur['withHotWater' if m.group(2)=='①' else 'withoutHotWater']=[int(m.group(3)),int(m.group(4)),int(m.group(5))]
    elif not s.startswith(('◦','※','①을','급탕','②를','포함','따라','기준','차등','급배수')):
        cur={'use':s}; san.append(cur)
out['sanitary']['rows']=san
json.dump(out,sys.stdout,ensure_ascii=False,indent=1)
