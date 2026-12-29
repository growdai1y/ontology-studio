"""Small correctness fixtures for the public Java CLI, run from the ZIP root."""
from pathlib import Path
from tempfile import TemporaryDirectory
import argparse, json, shutil, subprocess, sqlite3

def save(name, item):
    file = folder / name
    file.write_text(json.dumps(item, ensure_ascii=False), encoding='utf8')
    return file

def call(*args, ok=True):
    p=subprocess.run(['java','-jar',options.jar,*args],capture_output=True)
    assert (p.returncode==0)==ok, (args,p.stdout[:400],p.stderr[:400])

parser = argparse.ArgumentParser()
parser.add_argument('--jar',default='.agents/skills/ontology-studio/ontology.jar')
parser.add_argument('--review',type=Path,default=Path('examples/cafe-review'))
options=parser.parse_args()
with TemporaryDirectory() as tmp:
    folder=Path(tmp)
    review=folder/'review'
    shutil.copytree(options.review,review,ignore=shutil.ignore_patterns('project-*'))
    sample=json.loads(Path('examples/practice/cafe-kg.json').read_text(encoding='utf8'))
    db=review/'project-kg.sqlite'
    for part,key,value in [('edges','target','absent'),('nodes','type','bad'),('nodes','id',sample['nodes'][1]['id']),('edges','property','bad'),('values','source','missing')]:
        item=sample[part][0]
        previous=item[key]
        item[key]=value
        call('kg-import',review,save('sample.json',sample),ok=False)
        assert not db.exists() and not list(review.glob('kg-build-*'))
        item[key]=previous
    call('kg-import',review,save('sample.json',sample))
    call('kg-import',review,folder/'sample.json',ok=False)
    output=folder/'kg.ttl'
    call('kg-export',review,output)
    call('kg-export',review,output,ok=False)
    assert 'Individual_' in output.read_text(encoding='utf8')
    rows=folder/'example.txt'
    labels=[f'회원{i:04}' for i in range(1001)]
    rows.write_text('회원은 서비스를 사용한다.\n'+'\n'.join(t+' 등록' for t in labels),encoding='utf8')
    proposal={'facts':[dict(kind='class',row=0,name='회원')],'kg':dict(nodes=[dict(row=i+1,id=f'u{i}',type='회원',label=t) for i,t in enumerate(labels)],edges=[],values=[])}
    call('prepare',folder/'large','--facts',save('ai.json',proposal),rows)
    with sqlite3.connect(folder/'large'/'project-kg.sqlite') as conn:
        assert conn.execute('select count(*) from nodes').fetchone()==(1001,)
    proposal['kg']['nodes'][-1]['label']='없는 이름'
    call('prepare',folder/'invalid','--facts',save('ai.json',proposal),rows,ok=False)
    assert not (folder/'invalid').exists()
    print('Schema, invalid references, duplicates, cleanup, export, indexed AI and source checks passed')
