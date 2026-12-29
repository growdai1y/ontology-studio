"""Run with the release JAR against a copy of examples/cafe-review. No third-party modules."""
import argparse, http.client, json, math, os, random, shutil, sqlite3, statistics, subprocess, time
from pathlib import Path
from urllib.parse import urlsplit
from time import perf_counter as now

def start():
    global process,origin,port
    before=now()
    process=subprocess.Popen(['java','-Xmx384m','-jar',str(args.jar.resolve()),'ui','--review',str(folder.resolve()),'--port','0'],stdout=subprocess.PIPE,text=True)
    origin=process.stdout.readline().strip().rstrip('/')
    assert origin.startswith('http://127.0.0.1:'),origin
    port=urlsplit(origin).port
    return round(now()-before,3)

def stop():
    process.terminate()
    process.wait(timeout=20)

def memory():
    status=Path('/proc')/str(process.pid)/'status'
    if status.exists():
        return round(int(next(s for s in status.read_text().splitlines() if s.startswith('VmHWM:')).split()[1])/1024,1)

def post(route, body, expected=200):
    conn=http.client.HTTPConnection('127.0.0.1',port,timeout=300)
    headers={'Origin':origin,'Content-Type':'application/json'}
    if hasattr(body,'read'):
        headers.update({'Content-Length':str(os.fstat(body.fileno()).st_size),'X-KG-Name':Path(body.name).name})
    else: body=json.dumps(body).encode()
    try:
        conn.request('POST','/api/index/'+route,body,headers)
        res=conn.getresponse()
        raw=res.read()
        assert res.status==expected,(res.status,raw[:700].decode(errors='replace'))
        return json.loads(raw),len(raw)
    finally:conn.close()

def series(name,count,op):
    times=[]; sizes=[]
    for i in range(count):
        start=now()
        length=op(i)
        times.append(1000*(now()-start))
        sizes.append(length)
    times.sort()
    data=dict(n=count,p50_ms=round(statistics.median(times),3),p95_ms=round(times[math.ceil(count*.95)-1],3),max_ms=round(times[-1],3),max_bytes=max(sizes))
    results[name]=data
    print(name,data,flush=True)

def search(i):
    j=ids[i]
    value='주문 '+str(j).zfill(6)[:4]
    res,b=post('search',dict(q=value,type='주문',limit=12))
    assert len(res['items'])==12 and res['more'] and all(n['label'].startswith(value) for n in res['items'])
    return b

def single(i):
    res,b=post('page',dict(id='o'+str(ids[i]),limit=12))
    assert len(res['edges'])==5 and len(res['values'])==2 and len(res['nodes'])==6
    return b

def depth(i):
    res,n=post('page',dict(id='o'+str(ids[i])))
    for item in res['nodes']:
        if item['type']=='주문항목':
            result,b=post('page',dict(id=item['id'],direction='out'))
            assert len(result['edges'])==1 and result['edges'][0]['property']=='참조'
            n+=b
    return n

def hub(i):
    global cursor
    res,b=post('page',dict(id='m0',direction='in',limit=12,after=cursor))
    assert len(res['edges'])==12 and res['more'] and res['edges'][0]['seq']>cursor
    cursor=res['edges'][-1]['seq']
    return b

def late(i):
    j=119700+i
    res,b=post('search',dict(q='주문 ',type='주문',after=f'주문 {j:06}',last=f'o{j}',limit=12))
    assert res['items'][0]['id']=='o'+str(j+1) and len(res['items'])==12
    return b

def update(i):
    res,b=post('edit',dict(part='nodes',seq=record['seq'],rev=record['rev']+i,label='성능시험 '+str(i)))
    assert res['rev']==record['rev']+i+1
    return b

parser=argparse.ArgumentParser()
parser.add_argument('file',type=Path)
parser.add_argument('output',type=Path)
parser.add_argument('--review',type=Path,default=Path('examples/cafe-review'))
parser.add_argument('--jar',type=Path,default=Path('.agents/skills/ontology-studio/ontology.jar'))
args=parser.parse_args()
args.output.mkdir(parents=True,exist_ok=False)
folder=args.output/'review'
shutil.copytree(args.review,folder,ignore=shutil.ignore_patterns('project-kg.sqlite*','edited-*','project-*.ttl'))
db=folder/'project-kg.sqlite'
ids=random.Random(2026).sample(range(120000),300)
results=dict(java_heap_limit_mib=384,input_bytes=args.file.stat().st_size,seed=2026,java=subprocess.check_output(['java','--version'],text=True).splitlines()[0])
try:
    results['startup_s']=start()
    t=now()
    with args.file.open('rb') as f: stats,_=post('import',f)
    results['import_s']=round(now()-t,3)
    results['import_peak_rss_mib']=memory()
    results['index_bytes']=db.stat().st_size
    assert [stats[k] for k in ('nodes','edges','values')]==[501200,840000,601200]
    results['counts']={k:stats[k] for k in ('nodes','edges','values')}
    print('ingested',results,flush=True)
    stop()
    results['reopen_s']=start()
    t=now();single(0);results['first_page_ms']=round((now()-t)*1000,3)
    for i in range(12): single(i);search(i)
    series('prefix',300,search)
    series('order_page',300,single)
    series('order_two_levels',100,depth)
    cursor=0
    series('hub_incoming',200,hub)
    series('deep_search_page',100,late)
    order=post('page',dict(id='o0'))[0]
    payment=post('page',dict(id='p0'))[0]['values'][0]
    link=order['edges'][0]
    post('edit',dict(part='edges',seq=link['seq'],rev=0,target='m0'),422)
    post('edit',dict(part='values',seq=payment['seq'],rev=0,value='oops'),422)
    assert post('page',dict(id='p0'))[0]['values'][0]==payment
    record=post('page',{'id':'c0'})[0]['nodes'][0]
    series('durable_edit',50,update)
    post('edit',dict(part='nodes',seq=record['seq'],rev=0,label='충돌'),422)
    results['query_peak_rss_mib']=memory()
    stop()
    start()
    assert post('page',{'id':'c0'})[0]['nodes'][0]['label']=='성능시험 49'
    with sqlite3.connect(db) as check:
        assert check.execute('pragma quick_check').fetchone()==('ok',)
        assert check.execute('select count(*) from history').fetchone()==(50,)
        results['hub_degree']=check.execute("select count(*) from edges where dst='m0'").fetchone()[0]
    t=now();out,_=post('export',{})
    results['export_s']=round(now()-t,3)
    results['export_bytes']=out['bytes']
    results['export_peak_rss_mib']=memory()
    with (folder/out['file']).open('rb') as f:
        lines=sum(line.startswith(b'<') and b'#Individual_' in line for line in f)
    assert lines==sum(results['counts'].values()),lines
    results['export_rows']=lines
    print(json.dumps(results,ensure_ascii=False,indent=2),flush=True)
    (args.output/'results.json').write_text(json.dumps(results,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
finally:
    if 'process' in globals() and process.poll() is None:stop()
