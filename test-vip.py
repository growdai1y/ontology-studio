"""Integration test for the cafe lesson. Supply a clean review folder."""
import sys, json, subprocess, os, urllib.request, urllib.error, copy, zipfile
from pathlib import Path
review=Path(sys.argv[1])
p=subprocess.Popen(['java','-jar',os.getenv('ONTO_JAR','java/launcher/target/ontology.jar'),'ui','--review',review,'--port','0'], stdout=subprocess.PIPE,text=True)
try:
    url=p.stdout.readline().strip()
    session=json.load(urllib.request.urlopen(url+'api/session'))
    facts=[dict(f,selected=True) for f in session['facts']]
    def post(kg,mode='cafe'):
        req=urllib.request.Request(url+'api/'+mode,json.dumps(dict(facts=facts,kg=kg)).encode(),headers={'Origin':url[:-1],'Content-Type':'application/json'})
        try:
            return json.load(urllib.request.urlopen(req,timeout=90))
        except urllib.error.HTTPError as ex:
            raise RuntimeError(ex.read()[:1200])
    kg=session['kg']
    data=post(kg)
    if 'vip' not in data:raise ValueError(data.get('vipError'))
    vip=data['vip']
    def rows(data,m):
        return {r['id']:(r['total'],r['vip']) for r in next(x for x in data['vip']['months'] if x['month']==m)['customers']}
    may=rows(data,'2026-05')
    june=rows(data,'2026-06')
    print(may,june,flush=True)
    assert may['guest1']==('100000',True) and may['guest7']==('101400',True) and may['guest8']==('99900',False)
    assert sum(yes for _,yes in may.values())==2 and june=={'guest8':('4000',False),'guest1':('4000',False)}
    assert 'greaterThanOrEqual' in vip['swrl'] and '100000' in vip['swrl'] and 'subClassOf' in vip['swrl']
    assert 'urn:cafe:monthlyVIP' not in vip['swrl']  # OWL API requires an anonymous swrl:Imp
    assert not {'rule', 'swrl', 'inferred', 'inferredTtl'}.intersection(data)
    assert data['checked']==68 and data['conforms']
    if len(sys.argv)>2:
        with zipfile.ZipFile(sys.argv[2],'w',zipfile.ZIP_DEFLATED) as z:
            z.writestr('cafe-model.ttl',post(kg,'merge')['ttl'])
            z.writestr('vip-rule.ttl',vip['swrl'])
            for period in vip['months']:
                for key in ('input','inferred'):
                    z.writestr(period['month']+'/'+key+'.ttl',period[key])
                z.writestr(period['month']+'/purchases.json',json.dumps(period['customers'],ensure_ascii=False,indent=2))
            z.writestr('README.md','카페 VIP고객 예시\n\ncafe-model.ttl은 카페 온톨로지와 가상 거래 내역입니다. vip-rule.ttl은 회원, 월구매액, VIP고객과 판정 규칙입니다. 월별로 독립된 그래프를 사용하세요. 같은 달의 input.ttl을 규칙과 함께 로드한 후 swrlb:greaterThanOrEqual을 지원하는 엔진에서 실행하세요. input.ttl은 거래 내역을 회원별로 미리 합산한 입력입니다. inferred.ttl은 정답이며 purchases.json은 판정 근거입니다. 5월에는 김하늘과 한나래가 대상이고 6월에는 해당자가 없습니다.\n')
    def edit(src,prop,value):
        changed=copy.deepcopy(kg)
        next(v for v in changed['values'] if v['source']==src and v['property']==prop)['value']=value
        return post(changed)
    assert rows(edit('pay13','결제금액','77699'),'2026-05')['guest1']==('99999',False)
    assert rows(edit('pay13','결제금액','77701'),'2026-05')['guest1']==('100001',True)
    shifted=edit('order16','주문시각','2026-05-31T15:00:00Z')
    assert rows(shifted,'2026-06')==june
    assert rows(edit('order16','주문시각','2026-05-31T14:59:59Z'),'2026-05')['guest8']==('103900',True)
    ambiguous=copy.deepcopy(kg)
    next(e for e in ambiguous['edges'] if e['source']=='guest8' and e['target']=='order16')['target']='order1'
    assert 'vipError' in post(ambiguous)
    print('VIP rule, OWL hierarchy, boundary edits, month isolation and ambiguous ownership OK')
finally:
    p.terminate()
    p.wait(timeout=12)
