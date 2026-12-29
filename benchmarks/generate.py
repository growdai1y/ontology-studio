"""Deterministic synthetic cafe KG, streamed with no dependencies. Python 3.9+."""
import argparse, datetime, gzip, json
from pathlib import Path

def menu(i):
    return (0 if i%4==0 else (i*137)%800,800+(i*31)%200)

def price(i):
    return 3200 + i%37 * 100

def nodes(n):
    for i in range(n):
        yield f'o{i}', '주문', f'주문 {i:06}'
        yield f'l{i}a', '주문항목', f'항목 {i:06}-1'
        yield f'l{i}b', '주문항목', f'항목 {i:06}-2'
        yield f'p{i}', '결제', f'결제 {i:06}'
    for i in range(20000):
        yield f'c{i}', '회원', f'회원 {i:05}'
    for i in range(200):
        yield f's{i}', '매장', f'매장 {i:03}'
    for i in range(1000):
        yield f'm{i}', '음료' if i<800 else '디저트', ('음료' if i<800 else '디저트')+f' {i:03}'

def edges(n):
    for i in range(n):
        o=f'o{i}'
        yield f'c{(i*79)%20000}', '생성', o
        yield f'p{i}', '정산', o
        yield o, '지정', f's{(i*11+i//200)%200}'
        for suffix,m in zip('ab',menu(i)):
            key=f'l{i}{suffix}'
            yield o,'포함',key
            yield key,'참조',f'm{m}'

def values(n):
    start=datetime.datetime(2026,1,1,7,0)
    for i in range(n):
        a,b=menu(i)
        q=1+i%3
        yield f'o{i}','주문번호', f'{i:06}'
        yield f'o{i}','주문시각',(start+datetime.timedelta(seconds=i*11)).isoformat()
        yield f'p{i}','결제금액',str(q*price(a)+price(b))
        yield f'l{i}a','수량',str(q)
        yield f'l{i}b','수량','1'
    for i in range(200):
        yield f's{i}','매장명',f'매장 {i:03}'
    for i in range(1000):
        yield f'm{i}','판매가격',str(price(i))

def generate(output,n):
    counts={}
    with (gzip.open(output,'xt',encoding='utf8',compresslevel=3) if output.suffix=='.gz' else output.open('x',encoding='utf8')) as f:
        for k,(section,keys) in enumerate([(nodes,'id type label'),(edges,'source property target'),(values,'source property value')]):
            f.write((',' if k else '{')+'"'+section.__name__+'":[\n')
            fields=keys.split()
            row=0
            for row,record in enumerate(section(n),1):
                item=dict(zip(fields,record),row=row)
                f.write((',' if row>1 else '')+json.dumps(item,ensure_ascii=False,separators=(',',':'))+'\n')
            f.write(']')
            counts[section.__name__]=row
        f.write('}\n')
    print(json.dumps(dict(orders=n,**counts,bytes=output.stat().st_size)))

if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('output',type=Path)
    parser.add_argument('--orders',type=int,default=120000)
    opt=parser.parse_args()
    if opt.orders<=0: parser.error('orders must be positive')
    generate(opt.output,opt.orders)
