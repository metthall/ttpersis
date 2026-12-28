from decimal import Decimal as D, ROUND_HALF_UP
def r(x): return D(x).quantize(D('0.01'), rounding=ROUND_HALF_UP)

BR=[(D(190000),D('0.15')),(D(400000),D('0.20')),(D(1500000),D('0.27')),(D(5300000),D('0.35')),(D('999999999'),D('0.40'))]
def tax(cum_before, m):
    t=D(0); lo=D(0); rem=m; pos=cum_before
    for lim,rate in BR:
        if pos>=lim: lo=lim; continue
        room=lim-pos; take=min(room,rem); t+=take*rate; pos+=take; rem-=take
        if rem<=0: break
    return t

ASG_BRUT=D('33030'); ASG_NET=D('28075.5'); DAMGA=D('0.00759')
SGK_I=D('0.14'); ISS_I=D('0.01')
DEV=D('468777.79'); DEV_ASG=D('280755.00')

def calc(B, extra_gross=D(0)):
    sgk=r(B*SGK_I); iss=r(B*ISS_I)
    m=B-sgk-iss
    gv_gross=tax(DEV,m)
    ist=tax(DEV_ASG, ASG_NET)
    gv_sal=gv_gross-ist
    dv_sal=(B-ASG_BRUT)*DAMGA
    return sgk,iss,m,gv_sal,dv_sal

# solve brut for net 28076 by bisection
lo,hi=D(30000),D(60000)
for _ in range(100):
    mid=(lo+hi)/2
    sgk,iss,m,gv,dv=calc(mid)
    net=m-gv-dv
    if net<D(28076): lo=mid
    else: hi=mid
B=r((lo+hi)/2); print("brut",B)
sgk,iss,m,gv,dv=calc(B)
print("sgk",sgk,"iss",iss,"matrah",r(m),"gv_sal",r(gv),"dv_sal",r(dv),"net",r(m-gv-dv))
# kasa tazminati net 3500, position after salary
cum=DEV+m
rate=D('0.27')  # 3rd bracket
K=r(D(3500)/(1-rate-DAMGA)); print("kasa brut",K)
gv_k=K*rate; dv_k=K*DAMGA
print("GV toplam",r(gv+gv_k),"DV toplam",r(dv+dv_k))
brut_top=B+K
print("brut toplam",brut_top,"vergi matrahi",r(m+K))
print("net odenecek",r(brut_top-sgk-iss-(gv+gv_k)-(dv+dv_k)))
isv=r(B*D('0.2175')); isv_iss=r(B*D('0.02'))
print("isveren",isv,isv_iss,"toplam prim",sgk+iss+isv+isv_iss,"maliyet",r(brut_top+isv))
