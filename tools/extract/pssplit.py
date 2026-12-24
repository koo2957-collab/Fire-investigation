import sys,io,re,json,collections
sys.stdout=io.TextIOWrapper(sys.stdout.buffer,encoding='utf-8')
S,n=sys.argv[1],int(sys.argv[2])
CATS={8:["계절용기기","농업장비","의료장비","상업장비","차량, 선박‧부품","생활기기","주방기기","사무기기","전기설비","산업장비"],
      9:[],
      10:["계절용 기기","생활기기","주방기기","영상,음향기기","사무기기","상업장비","의료장비","가구","악기","침구, 직물류","자동차용품","기타"]}[n]
CONNECT={"및","또는","&","/"}
r=json.load(open(f'{S}/ps{n}.json',encoding='utf-8'))
cat=None
for x in r:
    t=x['raw']
    for c in CATS:
        if t.startswith(c+" "):
            if c=="기타" and not t.startswith("기타 텐트 "): continue  # 악기 '기타'(guitar)와 구분
            cat=c; t=t[len(c)+1:]; break
    x['cat']=cat; x['rest']=t; x['tok']=t.split(' ')
# runs by first token (and same cat)
runs=[];cur=[]
for x in r:
    if cur and (x['tok'][0]!=cur[-1]['tok'][0] or x['cat']!=cur[-1]['cat']): runs.append(cur);cur=[]
    cur.append(x)
runs.append(cur)
def split_run(run):
    toks=[x['tok'] for x in run]
    k=0
    while all(len(t)>k+1 for t in toks) and len(set(tuple(t[:k+1]) for t in toks))==1: k+=1
    # k = number of shared tokens leaving at least one token for spec
    if k==0: k=1
    if len(run)==1:
        t=toks[0]; cons=[i for i,w in enumerate(t[:-1]) if w in CONNECT and i>0]
        k=min(cons[-1]+2,len(t)-1) if cons else 1
        if k<1: k=1
        return [(run[0],k)]
    while k>1 and toks[0][k-1] in {"-","–"}: k-=1
    if toks[0][k-1] in CONNECT and len(run)>1:
        # 연결어로 끝나면 다음 토큰으로 하위 묶음 나눔
        subs=collections.OrderedDict()
        for x in run: subs.setdefault(x['tok'][k] if len(x['tok'])>k else '',[]).append(x)
        out=[]
        for s in subs.values(): out+=split_run(s)
        return out
    return [(x,k) for x in run]
out=[]
for run in runs:
    single = len(run)==1
    for x,k in split_run(run):
        tk=x['tok']
        if len(tk)==1: name,spec=tk[0],''
        else: name,spec=' '.join(tk[:k]),' '.join(tk[k:])
        out.append({'cat':x['cat'],'name':name,'spec':spec,'item':x['rest'],'price':x['price'],'life':x['life'],
                    'guess': single and len(tk)>2})
json.dump(out,open(f'{S}/ps{n}s.json','w',encoding='utf-8'),ensure_ascii=False)
c=collections.Counter(o['cat'] for o in out); print(n,len(out),dict(c))
print('guess rows',sum(o['guess'] for o in out))
names=collections.Counter(o['name'] for o in out); print('distinct names',len(names))
