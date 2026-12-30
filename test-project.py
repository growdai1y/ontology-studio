"""End-to-end persistent TDB2 and local Fuseki regression. Uses disposable review folders."""
from pathlib import Path
import tempfile, subprocess, json, shutil, os, hashlib, urllib.request, urllib.error, sys
from contextlib import contextmanager

JAR=os.environ.get('ONTO_JAR','java/launcher/target/ontology.jar')

@contextmanager
def studio(folder):
    p=subprocess.Popen(['java','-Xmx4g','-jar',JAR,'ui','--review',str(folder),'--port','0'],stdout=subprocess.PIPE,text=True)
    try:
        url=p.stdout.readline().strip()
        assert url.startswith('http://127.0.0.1:'),url
        def api(route,body=None,fail=False,token=None):
            if route=='session': return json.load(urllib.request.urlopen(url+'api/session'))
            req=urllib.request.Request(url+'api/index/'+route,json.dumps(body or {}).encode(),headers={'Origin':url[:-1],'Content-Type':'application/json'})
            if token:req.add_header('X-Studio-Import',token)
            try:
                data=json.load(urllib.request.urlopen(req,timeout=400))
            except urllib.error.HTTPError as e:
                error=json.load(e)
                if fail: return error['error']
                raise AssertionError((route,error)) from e
            assert not fail,(route,data)
            return data
        yield api
    finally:
        p.terminate()
        p.wait(timeout=30)

if len(sys.argv)>1:
    with studio(Path(sys.argv[1])) as api:
        rev=api('stats')['revision']
        res=api('view',dict(revision=rev,graph='data',offset=50000))
        assert len(res['rows'])==100
        print('paged',res['count'],flush=True)
        print(api('check',dict(revision=rev)),flush=True)
    sys.exit()

with tempfile.TemporaryDirectory() as tmp:
    folder=Path(tmp)/'demo'
    shutil.copytree('examples/cafe-review',folder)
    cache=folder/'project-kg.sqlite'
    kg=json.loads(Path('examples/practice/cafe-kg.json').read_text())
    with studio(folder) as api:
        facts=api('session')['facts']
        for f in facts:f['selected']=True
        plan=api('prepare',{'facts':facts})
        assert api('import',kg,token=plan['token'])['nodes']==96
        stats=api('stats')
        rev=stats['revision']
        label='테스트 회원'
        edit=dict(part='nodes',seq=1,rev=0,label=label,revision=rev)
        rev=api('edit',edit)['revision']
        assert api('edit',edit,True)
        assert api('page',dict(id=stats['first']))['nodes'][0]['label']==label
        print('import, edits, stale writes OK',flush=True)
    cache.unlink()
    with studio(folder) as api:
        assert api('session')['indexed']
        assert api('page',dict(id=stats['first']))['nodes'][0]['label']==label
        assert api('stats')['revision']==rev
        assert '위반' in api('check',dict(revision=rev,shapes='@prefix sh: <http://www.w3.org/ns/shacl#> . [] a sh:NodeShape; sh:targetClass <http://www.w3.org/2002/07/owl#NamedIndividual>; sh:property [sh:path <urn:missing>;sh:minCount 1].'),True)
        assert api('check',dict(revision=rev,ask='ASK { ?s <urn:missing> ?o }',release=True),True)
        assert not (folder/'releases').exists()
        report=api('check',dict(revision=rev,release=True))
        release=Path(report['path'])
        manifest=json.loads((release/'manifest.json').read_text())
        assert manifest['version']==2
        for name,h in manifest['sha256'].items():assert hashlib.sha256((release/name).read_bytes()).hexdigest()==h
        assert label in (release/'model.ttl').read_text()
        page=api('view',dict(graph='data',offset=100,revision=rev))
        assert len(page['rows'])==100 and page['count']==514
        print('cache recovery, SHACL, ASK, pagination and release OK',flush=True)
        changed=json.loads(json.dumps(facts,ensure_ascii=False).replace('"회원"', '"고객"'))
        body=dict(facts=changed,revision=rev)
        assert api('sync',body)['pending']
        rev=api('sync',dict(**body,confirm=True))['revision']
        assert api('stats')['types']['고객']==8
        assert '고객' in (folder/api('export')['file']).read_text()
        removed=[dict(f,selected=False) if f['name']=='생성' else f for f in changed]
        assert api('sync',dict(facts=removed,revision=rev,confirm=True),True)
        assert api('stats')['revision']==rev
        assert api('restore',dict(revision=rev))['types']['회원']==8
        rev=api('stats')['revision']
        plan=api('prepare',dict(revision=rev,facts=facts))
        api('import',dict(nodes=kg['nodes'][:1],edges=[],values=[]),token=plan['token'])
        assert api('stats')['nodes']==1
        rev=api('stats')['revision']
        assert api('restore',dict(revision=rev))['nodes']==96
        print('rename, incompatible schema rollback, replace, snapshots OK',flush=True)
