"""Run against a disposable installation's local Studio review server."""
from pathlib import Path
import sys
import json
import hashlib
from urllib.request import Request, urlopen
from urllib.error import HTTPError

base = 'http://127.0.0.1:'+str(int(sys.argv[1]))
body = dict(text='<urn:test:C> a <http://www.w3.org/2002/07/owl#Class> . <urn:test:a> a <urn:test:C> .',
            shapes='@prefix sh: <http://www.w3.org/ns/shacl#> . [] a sh:NodeShape ; sh:targetClass <urn:test:C> ; sh:nodeKind sh:IRI .',
            graph='urn:studio:test',ask='ASK { ?s a <urn:test:C> }',release=True)


def check(status, **fields):
    req = Request(base+'/api/local-validation',json.dumps({**body, **fields}).encode(),
                  {'Origin':base, 'Content-Type':'application/json'})
    try:
        with urlopen(req,timeout=130) as res:
            code,data = res.status,json.load(res)
    except HTTPError as exc:
        code,data = exc.code,json.load(exc)
    print(code,data)
    assert code==status
    return data


check(422, graph='urn:x-arq:DefaultGraph')
check(422, shapes=body['shapes'].replace('test:C','test:missing'))
check(422, shapes=body['shapes'].replace('sh:IRI','sh:Literal'))
check(422, ask='ASK { SERVICE <https://example.invalid/> { ?s ?p ?o } }')
check(422, ask='ASK { ?s <urn:test:missing> ?o }')
check(422, text=body['text']+' <urn:test:a> a <http://www.w3.org/2002/07/owl#Nothing> .')
snapshot = check(200)
folder = Path(snapshot['path'])
manifest = (folder/'manifest.json').read_bytes()
assert hashlib.sha256(manifest).hexdigest()==snapshot['manifest']
for name,h in json.loads(manifest)['sha256'].items():
    assert hashlib.sha256((folder/name).read_bytes()).hexdigest()==h

check(422,view=True,release=True)
rows=check(200,view=True,release=False,shapes='',ask='',
    text='''<urn:test:a> <urn:test:p> "성수점"@ko .
<urn:test:a> <urn:test:p> "성수점"@ko .
<urn:test:a> <urn:test:q> "14000"^^<http://www.w3.org/2001/XMLSchema#integer> .
<urn:test:a> <urn:test:r> <urn:test:b> .''')['rows']
assert len(rows)==3
objects={row['p']['value']:row['o'] for row in rows}
assert objects['urn:test:p']['xml:lang']=='ko'
assert objects['urn:test:q']['datatype'].endswith('#integer')
assert objects['urn:test:r']['type']=='uri'
