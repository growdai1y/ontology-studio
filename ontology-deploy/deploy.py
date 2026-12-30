"""Plan, apply or reverse one named graph update against transactional Fuseki."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
from urllib.parse import urlsplit
from urllib.request import Request, build_opener, HTTPRedirectHandler, ProxyHandler

import rdflib
from rdflib import Graph, BNode, URIRef, Literal
from rdflib.plugins.serializers.nt import _quoteLiteral

rdflib.NORMALIZE_LITERALS = False
LIMIT = 10 * 1024 * 1024


def require(ok, msg):
    if not ok:
        raise ValueError(msg)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def rdf(data):
    require(len(data) <= LIMIT, 'Graph exceeds 10 MiB')
    g = Graph().parse(data=data, format='nt')
    require(len(g) <= 5000, 'Use a dedicated migration for graphs above 5000 triples')
    for triple in g:
        for term in triple:
            require(not isinstance(term, BNode), 'Blank nodes need a separate migration')
            iri = term.datatype if isinstance(term, Literal) else term
            if iri:
                require(not re.search(r'[\s<>"{}|^\\\x00-\x1f]', str(iri)), 'Invalid IRI')
            if isinstance(term, Literal) and term.language:
                require(re.fullmatch(r'[A-Za-z]+(?:-[a-zA-Z0-9]+)*',term.language),'Invalid language')
    return set(g)


def release(folder, fingerprint, graph):
    data = (folder/'manifest.json').read_bytes()
    require(digest(data)==fingerprint,'Manifest fingerprint changed')
    manifest = json.loads(data)
    require(manifest['graph']==graph and manifest['version']==1,'Wrong graph or manifest')
    files = {}
    for name in ('model.ttl','shapes.ttl','test.rq','validation-report.json'):
        files[name] = (folder/name).read_bytes()
        require(digest(files[name])==manifest['sha256'][name],name+' changed')
    report = json.loads(files['validation-report.json'])
    require(all(report[k] is True for k in ('consistent','shacl','ask')),'Failed validation')
    triples = rdf(files['model.ttl'])
    require(len(triples)==report['triples']>0,'Invalid triple count')
    return triples


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self,*args):
        raise ValueError('Redirect refused')


def request(base, operation, query):
    url = urlsplit(base)
    require(url.scheme=='https' or (url.scheme=='http' and url.hostname in ('127.0.0.1','::1')),
            'Use HTTPS or a loopback test dataset')
    require(url.hostname and not url.username and not url.password and not url.query and not url.fragment
            and url.path.strip('/') and '@' not in url.netloc,'Invalid dataset URL')
    headers={'Content-Type':'application/sparql-'+operation}
    if operation=='query':
        headers['Accept']='application/n-triples'
    if url.scheme=='https':
        token=os.getenv('FUSEKI_TOKEN')
        require(token,'Set FUSEKI_TOKEN only in the deployment environment')
        headers['Authorization']='Bearer '+token
    req=Request(base+'/'+operation,query.encode(),headers)
    with build_opener(ProxyHandler({}),NoRedirect()).open(req,timeout=45) as res:
        if operation=='query':
            require(res.headers.get_content_type()=='application/n-triples','Expected N-Triples')
        return res.read(LIMIT+1)


def row(t):
    return ' '.join(_quoteLiteral(n) if isinstance(n,Literal) else n.n3() for n in t)


def lines(triples):
    return ''.join(r+' .\n' for r in sorted(map(row,triples)))


def update(graph, before, after):
    # One TDB2 write transaction. The guard requires set equality, including removals.
    values = '\n'.join('('+row(t)+')' for t in before)
    guard = (f'FILTER NOT EXISTS {{ VALUES (?a ?b ?c) {{ {values} }} '
             f'FILTER NOT EXISTS {{ GRAPH <{graph}> {{ ?a ?b ?c }} }} }}') if before else ''
    return f'''DELETE {{ GRAPH <{graph}> {{ {lines(before-after)} }} }}
INSERT {{ GRAPH <{graph}> {{ {lines(after-before)} }} }}
WHERE {{
  {{ SELECT (COUNT(*) AS ?n) WHERE {{ GRAPH <{graph}> {{ ?s ?p ?o }} }} }}
  FILTER (?n = {len(before)})
  {guard}
}}'''


def main():
    p=argparse.ArgumentParser()
    p.add_argument('release',type=Path)
    p.add_argument('--manifest',required=True)
    p.add_argument('--rollback',type=Path,help='Backup directory from an approved apply')
    p.add_argument('--approve',help='Exact digest of the reviewed plan')
    args=p.parse_args()
    base=os.environ['FUSEKI_DATASET'].rstrip('/')
    graph=os.environ['FUSEKI_GRAPH']
    require(re.fullmatch(r"(https?://|urn:)[a-zA-Z0-9._~:/?#@!$&'()*+,;=%-]{1,512}",graph),'Invalid graph')
    require(not graph.lower().startswith('urn:x-arq:'),'Reserved graph')
    target=release(args.release,args.manifest,graph)
    def current():
        return rdf(request(base,'query',f'CONSTRUCT {{?s ?p ?o}} WHERE {{GRAPH <{graph}> {{?s ?p ?o}}}}'))
    before=current()
    info={'dataset':base,'graph':graph,'manifest':args.manifest,'mode':'apply'}
    if args.rollback:
        meta=json.loads((args.rollback/'receipt.json').read_bytes())
        raw=(args.rollback/'before.nt').read_bytes()
        require(before==target and meta['target']==info and meta['before']==digest(raw),
                'Backup mismatch or live graph changed')
        target=rdf(raw)
        info['mode']='rollback'
    plan={**info,'before':digest(lines(before).encode()),'after':digest(lines(target).encode()),
          'added':len(target-before),'removed':len(before-target)}
    approval=digest(json.dumps(plan,sort_keys=True).encode())
    if args.approve:
        require(args.approve==approval,'Plan changed. Review again.')
    path=Path(tempfile.mkdtemp(prefix='fuseki-',dir=Path.cwd()))
    (path/'add.nt').write_bytes(lines(target-before).encode())
    (path/'remove.nt').write_bytes(lines(before-target).encode())
    print(json.dumps(plan,indent=2),path,approval,sep='\n',flush=True)
    if not args.approve or before==target:
        return
    (path/'before.nt').write_bytes(lines(before).encode())
    (path/'receipt.json').write_text(json.dumps({'target':info,'before':plan['before']}),encoding='utf8')
    request(base,'update',update(graph,before,target))
    require(current()==target,'Verification failed or concurrent update. Inspect backup and live graph.')
    print('Graph verified')


if __name__=='__main__':
    main()
