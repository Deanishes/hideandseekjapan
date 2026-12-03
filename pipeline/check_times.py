import json, heapq, sys
from collections import defaultdict
S=json.load(open('web/public/data/stations.json')); D=json.load(open('web/public/data/lines.json'))
L=D['lines']; W=D['walks']
byja=defaultdict(list)
for s in S: byja[s['ja']].append(s['id'])
TR=4
def route(a,b):
    # state: (station, line) ; line=-1 means on foot / at station
    adj=defaultdict(list)  # (st,line)->[(st2,line,cost)]
    for l in L:
        for x,y,m,_ in l['edges']:
            adj[(x,l['id'])].append((y,l['id'],m)); adj[(y,l['id'])].append((x,l['id'],m))
    lines_at=defaultdict(set)
    for l in L:
        for x,y,*_ in l['edges']: lines_at[x].add(l['id']); lines_at[y].add(l['id'])
    walk=defaultdict(list)
    for x,y,m in W: walk[x].append((y,m)); walk[y].append((x,m))
    dist={(a,-1):0}; pq=[(0,a,-1)]; prev={}
    while pq:
        d,s,l=heapq.heappop(pq)
        if d>dist.get((s,l),1e18): continue
        if s==b: 
            # reconstruct
            path=[]; k=(s,l)
            while k in prev: path.append(k); k=prev[k]
            return d, path[::-1]
        nxt=[]
        if l==-1:
            for nl in lines_at[s]: nxt.append((s,nl,L[nl]['wait']))
            for t,m in walk[s]: nxt.append((t,-1,m))
        else:
            nxt.append((s,-1,TR))
            for nl in lines_at[s]:
                if nl==l: continue
                la,lb=L[l],L[nl]; sa,sb=la['mode']=='shinkansen',lb['mode']=='shinkansen'
                if (sa and sb) or (not sa and not sb and la['opJa']==lb['opJa']): nxt.append((s,nl,2))
            nxt+=adj[(s,l)]
        for t,nl,c in nxt:
            nd=d+c
            if nd<dist.get((t,nl),1e18): dist[(t,nl)]=nd; prev[(t,nl)]=(s,l); heapq.heappush(pq,(nd,t,nl))
for a,b,real in [('東京','新大阪','2h30'),('東京','博多','5h00'),('東京','札幌','8h00 (Shinkansen+LtdExp)'),('新宿','渋谷','0h07'),('新宿','松本','2h40 (LtdExp)'),('大阪','京都','0h30'),('東京','仙台','1h35'),('名古屋','金沢','3h00'),('上野','日光','2h00'),('岡山','高知','2h30'),('札幌','旭川','1h25'),('博多','鹿児島中央','1h20')]:
    d,p=route(byja[a][0],byja[b][0])
    ls=[]; 
    for s,l in p:
        if l>=0 and (not ls or ls[-1]!=L[l]['en']): ls.append(L[l]['en'])
    print(f"{a}->{b}: model {int(d//60)}h{int(d%60):02d}  real~{real}  via {' > '.join(ls)}")
